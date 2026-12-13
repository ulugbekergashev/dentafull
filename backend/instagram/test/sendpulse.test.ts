// DentaCRM sotuv Instagram'i (SendPulse orqali) sinovlari: npm run test:instagram
// Haqiqiy SQL (SQLite taqlidi), soxta SendPulse API va soxta AI bilan.

import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { formatPlans, lifetimeOffer, salesProfile, salesSystemPrompt } from '../sales';
import { SALES_INSTAGRAM_ID, createSalesInstagram, toIncoming, type SpMessage } from '../sendpulse';
import { createInstagramStore } from '../store';
import { sqliteClient } from './sqlite';

const API = 'https://sp.test';
const BOT = 'bot1';
const CONTACT = { id: 'c-aziz', channel_data: { name: 'Aziz Karimov', user_name: 'aziz_dent' } };

const fakeSendPulse = () => {
    const sent: { contactId: string; texts: string[]; key: string }[] = [];
    const history = new Map<string, SpMessage[]>();
    let seq = 0;
    let unauthorized = false;
    const failing = new Set<string>();
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    const fetchFn = (async (input: any, init: any = {}) => {
        const url = new URL(String(input));
        const key = String(init.headers?.authorization || '').replace('Bearer ', '');
        if (unauthorized || key !== 'sp_apikey_good') return json(401, { success: false, message: 'Unauthorized' });
        if (url.pathname === '/instagram/bots') {
            return json(200, { success: true, data: [{ id: BOT, name: 'DentaCRM', channel_data: { ig_user: { id: 1, username: 'denta_crm' } } }] });
        }
        if (url.pathname === '/instagram/chats') {
            const data = [...history.entries()].map(([contactId, msgs]) => {
                const lastIn = [...msgs].reverse().find(m => m.direction === 1) ?? null;
                return { contact: { ...CONTACT, id: contactId }, inbox_last_message: lastIn };
            });
            return json(200, { success: true, data });
        }
        if (url.pathname === '/instagram/chats/messages') {
            const cid = String(url.searchParams.get('contact_id'));
            if (failing.has(cid)) return json(500, { success: false, message: 'server error' });
            const msgs = history.get(cid) ?? [];
            return json(200, { success: true, data: [...msgs].reverse() });
        }
        if (url.pathname === '/instagram/contacts/send') {
            const body = JSON.parse(String(init.body));
            const texts = body.messages.map((m: any) => m.message.text);
            sent.push({ contactId: body.contact_id, texts, key });
            // SendPulse yuborilganni yozishmaga «api» kanali bilan qo'shadi
            for (const text of texts) add(body.contact_id, { direction: 2, channel: 'api', text });
            return json(200, { success: true });
        }
        return json(404, { success: false, message: 'not found' });
    }) as typeof fetch;
    const add = (contactId: string, m: { direction: number; channel?: string | null; text?: string; type?: string; at?: number }) => {
        const list = history.get(contactId) ?? [];
        list.push({
            id: `msg-${++seq}`, contact_id: contactId, direction: m.direction, channel: m.channel ?? null, type: m.type ?? 'text',
            data: m.text !== undefined ? { text: m.text } : [], created_at: new Date(m.at ?? Date.now()).toISOString(),
        });
        history.set(contactId, list);
    };
    return { fetchFn, sent, add, setUnauthorized: (v: boolean) => { unauthorized = v; }, failContact: (id: string) => failing.add(id) };
};

const PLANS = [
    { name: 'START', price: 290000, maxDoctors: 3 },
    { name: 'Individual', price: 190000, maxDoctors: 1 },
    { name: 'PRO', price: 590000, maxDoctors: 10 },
];

describe('sales prompt', () => {
    test('tariflar narxi va shifokor soni bilan, arzonidan boshlab', () => {
        assert.equal(formatPlans(PLANS), "Tariflar (oylik): Individual — 190 000 so'm/oy (1 tagacha shifokor); START — 290 000 so'm/oy (3 tagacha shifokor); PRO — 590 000 so'm/oy (10 tagacha shifokor).");
    });

    test('AI sotuvchi roli: bemorga javob emas, raqam; sinov 7 kun, o\'zi taklif qilmaydi', () => {
        const p = salesSystemPrompt('DentaCRM', salesProfile(PLANS, new Date('2026-12-13T10:00:00Z')));
        assert.match(p, /sotuv menejeri/);
        assert.match(p, /7 kunlik bepul sinov/);
        assert.doesNotMatch(p, /14 kun/);
        assert.match(p, /Bepul sinovni o'zing birinchi taklif qilma/);
        assert.match(p, /190 000/);
        assert.match(p, /bemor bo'lsa/);
        assert.match(p, /Umrlik tarif/);
    });

    test('umrlik tarif: 31-dekabrgacha $350 chegirma, 1-yanvardan (Toshkent) $600', () => {
        assert.match(lifetimeOffer(new Date('2026-12-31T18:00:00Z')), /\$600, hozir yangi yil chegirmasi bilan \$350/);
        // Toshkentda 1-yanvar 00:30 — UTC'da hali 31-dekabr
        const jan1 = lifetimeOffer(new Date('2026-12-31T19:30:00Z'));
        assert.match(jan1, /Narxi \$600\.$/);
        assert.doesNotMatch(jan1, /350/);
    });
});

describe('SendPulse xabarini o\'girish', () => {
    const msg = (m: Partial<SpMessage>): SpMessage => ({ id: 'x1', direction: 1, type: 'text', data: { text: 'salom' }, created_at: '2026-12-13T10:00:00+05:00', ...m });

    test('mijoz xabari, bizning javobimiz, egasining javobi, rasm, reaksiya', () => {
        assert.equal(toIncoming(msg({}), CONTACT)?.from, 'customer');
        assert.equal(toIncoming(msg({}), CONTACT)?.name, 'Aziz Karimov');
        assert.equal(toIncoming(msg({}), CONTACT)?.username, 'aziz_dent');
        assert.equal(toIncoming(msg({}), CONTACT)?.mid, 'sp:x1');
        assert.equal(toIncoming(msg({ direction: 2, channel: 'api' }), CONTACT), null);
        assert.equal(toIncoming(msg({ direction: 2, channel: 'echo' }), CONTACT)?.from, 'owner');
        assert.equal(toIncoming(msg({ direction: 2, channel: 'ma_chat' }), CONTACT)?.from, 'owner');
        assert.equal(toIncoming(msg({ direction: 2, channel: 'ma' }), CONTACT), null);
        assert.equal(toIncoming(msg({ type: 'image', data: [] }), CONTACT)?.text, '[rasm yoki fayl]');
        assert.equal(toIncoming(msg({ type: 'reaction', data: [] }), CONTACT), null);
    });
});

describe('sotuv Instagram\'i (SendPulse)', () => {
    let db: ReturnType<typeof sqliteClient>;
    let sp: ReturnType<typeof fakeSendPulse>;
    let settings: Map<string, string>;
    let aiCalls: any[][];
    let leads: any[];
    const aiReply = "Assalomu alaykum! DentaCRM'ni 7 kun bepul sinab ko'ring.";

    const make = () => {
        const store = createInstagramStore(db);
        const sales = createSalesInstagram({
            store,
            getSetting: async k => settings.get(k) ?? null,
            setSetting: async (k, v) => { if (v === null) settings.delete(k); else settings.set(k, v); },
            ai: { chat: async (messages) => { aiCalls.push(messages); return aiReply; } },
            systemPrompt: salesSystemPrompt,
            profile: async () => salesProfile(PLANS),
            onLead: async (_id, lead) => { leads.push(lead); },
            fetchFn: sp.fetchFn,
            apiBase: API,
            debounceMs: 10,
        });
        return { store, sales };
    };

    beforeEach(() => {
        db = sqliteClient();
        sp = fakeSendPulse();
        settings = new Map();
        aiCalls = [];
        leads = [];
    });

    test('ulash: yaroqsiz kalit rad, to\'g\'risi Instagram botini topadi', async () => {
        const { sales } = make();
        await assert.rejects(sales.connect('sp_apikey_bad'), /SendPulse 401/);
        assert.equal((await sales.status()).connected, false);
        const st = await sales.connect('sp_apikey_good');
        assert.equal(st.connected, true);
        assert.equal(st.username, 'denta_crm');
        assert.equal(st.autoReply, true);
    });

    test('mijoz yozdi → sotuvchi AI javobi SendPulse orqali ketdi', async () => {
        const { store, sales } = make();
        await sales.connect('sp_apikey_good');
        sp.add(CONTACT.id, { direction: 1, text: 'Salom, dasturingiz qancha turadi?', at: Date.now() + 1000 });
        assert.equal(await sales.poll(), 1);
        await sales.inbox.idle();
        assert.deepEqual(sp.sent, [{ contactId: CONTACT.id, texts: [aiReply], key: 'sp_apikey_good' }]);
        const sys = aiCalls[0][0].content;
        assert.match(sys, /sotuv menejeri/);
        assert.match(sys, /290 000/);
        assert.deepEqual((await store.thread(SALES_INSTAGRAM_ID, CONTACT.id)).map(m => m.direction), ['in', 'ai']);
        // Tiklash ham bu suhbatni javobsiz deb hisoblamaydi (SendPulse soati oldinda bo'lsa ham)
        assert.equal((await store.unansweredThreadsOf(SALES_INSTAGRAM_ID, new Date(0), new Date(Date.now() + 86_400_000))).length, 0);
        // Keyingi so'rov: o'z javobimiz qayta o'qilmaydi, ikkinchi javob ketmaydi
        await sales.poll();
        await sales.inbox.idle();
        assert.equal(sp.sent.length, 1);
        assert.equal(aiCalls.length, 1);
    });

    test('raqam yozilsa — lid (ism va @username bilan)', async () => {
        const { sales } = make();
        await sales.connect('sp_apikey_good');
        sp.add(CONTACT.id, { direction: 1, text: 'raqamim 90 123 45 67, Aziz', at: Date.now() + 1000 });
        await sales.poll();
        await sales.inbox.idle();
        assert.equal(leads.length, 1);
        assert.equal(leads[0].phone, '+998901234567');
        assert.equal(leads[0].name, 'Aziz Karimov');
        assert.equal(leads[0].username, 'aziz_dent');
    });

    test('ulashdan oldingi eski xabarlarga javob berilmaydi', async () => {
        const { sales } = make();
        sp.add(CONTACT.id, { direction: 1, text: 'eski savol', at: Date.now() - 10 * 60_000 });
        await sales.connect('sp_apikey_good');
        assert.equal(await sales.poll(), 0);
        await sales.inbox.idle();
        assert.equal(sp.sent.length, 0);
    });

    test('egasi Instagram\'dan o\'zi javob yozsa — AI jim', async () => {
        const { store, sales } = make();
        await sales.connect('sp_apikey_good');
        const t = Date.now() + 1000;
        sp.add(CONTACT.id, { direction: 1, text: 'salom', at: t });
        sp.add(CONTACT.id, { direction: 2, channel: 'echo', text: 'Salom, men Ulug\'bek', at: t + 1 });
        sp.add(CONTACT.id, { direction: 1, text: 'narxi qancha?', at: t + 2 });
        await sales.poll();
        await sales.inbox.idle();
        assert.equal(sp.sent.length, 0);
        assert.deepEqual((await store.thread(SALES_INSTAGRAM_ID, CONTACT.id)).map(m => m.direction), ['in', 'owner', 'in']);
    });

    test('avto-javob o\'chiq — xabar saqlanadi, javob yo\'q', async () => {
        const { store, sales } = make();
        await sales.connect('sp_apikey_good');
        await sales.setAutoReply(false);
        sp.add(CONTACT.id, { direction: 1, text: 'salom', at: Date.now() + 1000 });
        await sales.poll();
        await sales.inbox.idle();
        assert.equal(sp.sent.length, 0);
        assert.equal((await store.thread(SALES_INSTAGRAM_ID, CONTACT.id)).length, 1);
    });

    test('kalit bekor qilinsa (401) — muammo yoziladi, AI chaqirilmaydi', async () => {
        const { sales } = make();
        await sales.connect('sp_apikey_good');
        sp.setUnauthorized(true);
        await sales.poll();
        const st = await sales.status();
        assert.match(String(st.problem), /kaliti yaroqsiz/);
        assert.match(String(st.lastError), /401/);
        assert.equal(aiCalls.length, 0);
    });

    test('klinikalarning Meta Instagram tiklashi sotuv suhbatlarini olmaydi', async () => {
        const { store, sales } = make();
        await sales.connect('sp_apikey_good');
        sp.add(CONTACT.id, { direction: 1, text: 'salom', at: Date.now() + 1000 });
        await sales.setAutoReply(false);
        await sales.poll();
        const far = new Date(Date.now() + 86_400_000);
        assert.equal((await store.unansweredThreads(new Date(0), far)).length, 0);
        assert.equal((await store.unansweredThreadsOf(SALES_INSTAGRAM_ID, new Date(0), far)).length, 1);
    });

    test('AI javobidan keyin kech o\'qilgan keyingi savol ham javobsiz qolmaydi', async () => {
        const { sales } = make();
        await sales.connect('sp_apikey_good');
        const t0 = Date.now() + 1000;
        sp.add(CONTACT.id, { direction: 1, text: 'salom', at: t0 });
        await sales.poll();
        await sales.inbox.idle();
        // Mijoz ikkinchi savolni AI javobidan OLDIN yozgan, lekin u keyingi so'rovda o'qildi
        sp.add(CONTACT.id, { direction: 1, text: 'narxi qancha?', at: t0 + 1 });
        await sales.poll();
        await sales.inbox.idle();
        assert.equal(sp.sent.length, 2);
    });

    test('egasi javob kutilayotganda o\'zi yozib qo\'ysa — AI javob yubormaydi', async () => {
        const { sales } = make();
        await sales.connect('sp_apikey_good');
        sp.add(CONTACT.id, { direction: 1, text: 'salom', at: Date.now() + 1000 });
        await sales.poll();
        // So'rovdan keyin, AI javobidan oldin egasi Instagram'dan yozdi
        sp.add(CONTACT.id, { direction: 2, channel: 'echo', text: 'Assalomu alaykum, men yordam beraman', at: Date.now() + 1100 });
        await sales.inbox.idle();
        assert.equal(sp.sent.length, 0);
        assert.equal(aiCalls.length, 0);
    });

    test('bitta suhbat xato bersa ham qolganlari o\'qiladi', async () => {
        const { sales } = make();
        await sales.connect('sp_apikey_good');
        sp.add('c-broken', { direction: 1, text: 'salom', at: Date.now() + 1000 });
        sp.add(CONTACT.id, { direction: 1, text: 'salom', at: Date.now() + 1000 });
        sp.failContact('c-broken');
        assert.equal(await sales.poll(), 1);
        await sales.inbox.idle();
        assert.deepEqual(sp.sent.map(x => x.contactId), [CONTACT.id]);
        assert.match(String((await sales.status()).lastError), /500/);
    });

    test('uzish — sozlama o\'chadi', async () => {
        const { sales } = make();
        await sales.connect('sp_apikey_good');
        await sales.disconnect();
        assert.equal((await sales.status()).connected, false);
        assert.equal(await sales.poll(), 0);
    });
});
