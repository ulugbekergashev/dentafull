// DentaCRM'ning o'z Instagram'i (Zernio orqali) sinovlari: npm run test:instagram
// Haqiqiy SQL (SQLite taqlidi) va haqiqiy HTTP yo'llari; soxta Zernio API va soxta AI.

import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { after, beforeEach, describe, test } from 'node:test';
import express from 'express';
import { validStandardWebhook } from '../signing';
import { salesProfile, salesSystemPrompt } from '../sales';
import { SALES_INSTAGRAM_ID, SALES_SETTING_KEY, createSalesInstagram, type SalesInstagram, type SalesInstagramDeps } from '../salesInstagram';
import { registerSalesInstagramRoutes } from '../salesRoutes';
import { createInstagramStore } from '../store';
import { sqliteClient } from './sqlite';

const API = 'https://zernio.test/v2';
const ACCOUNT = 'acc-denta';
const PROFILE = 'prof-denta';
const PUBLIC_URL = 'https://api.dentacrm.test';
const AZIZ = 'igsid-aziz';
const EGASI = 'igsid-egasi';
const HOUR = 3_600_000;

type Sent = { to: string; accountId: string; text: string; key: string };

const fakeZernio = () => {
    const sent: Sent[] = [];
    let webhooks: any[] = [];
    let accounts: any[] = [
        { id: 'acc-x', platform: 'facebook', profileId: PROFILE, username: 'denta_crm', status: 'connected' },
        { id: ACCOUNT, platform: 'instagram', profileId: PROFILE, username: 'denta_crm', status: 'connected' },
    ];
    let sendFail: { status: number; code: string; times: number } | null = null;
    let seq = 0;
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    const err = (status: number, code: string) => json(status, { error: { code, type: 'x', message: `xato: ${code}` } });
    const fetchFn = (async (input: any, init: any = {}) => {
        const url = new URL(String(input));
        const path = url.pathname.replace('/v2', '');
        const method = init.method || 'GET';
        const body = init.body ? JSON.parse(String(init.body)) : null;
        if (init.headers?.authorization !== 'Bearer zk_good') return err(401, 'invalid_credentials');
        if (path === '/accounts') return json(200, { data: accounts, pagination: { hasMore: false } });
        if (path === '/webhooks' && method === 'GET') return json(200, { data: webhooks.map(({ secret, ...w }) => w), pagination: { hasMore: false } });
        if (path === '/webhooks' && method === 'POST') {
            assert.ok(init.headers['idempotency-key']);
            const w = { id: `wh-${++seq}`, ...body };
            webhooks.push(w);
            return json(201, w);
        }
        if (path.startsWith('/webhooks/') && method === 'DELETE') {
            webhooks = webhooks.filter(w => w.id !== path.split('/')[2]);
            return json(200, { id: path.split('/')[2], deleted: true });
        }
        if (path.startsWith('/conversations/')) return json(200, { id: path.split('/')[2], participantName: 'Aziz Karimov', participantUsername: 'aziz_dent' });
        if (path === '/messages' && method === 'POST') {
            assert.ok(init.headers['idempotency-key']);
            if (sendFail && sendFail.times-- > 0) return err(sendFail.status, sendFail.code);
            sent.push({ to: body.conversationId, accountId: body.accountId, text: body.message, key: init.headers['idempotency-key'] });
            return json(200, { messageId: `mid-out-${sent.length}`, conversationId: 'conv-1' });
        }
        return err(404, 'not_found');
    }) as typeof fetch;
    return {
        fetchFn, sent,
        webhooks: () => webhooks,
        setAccounts: (a: any[]) => { accounts = a; },
        failSend: (status: number, code: string, times = 1) => { sendFail = { status, code, times }; },
    };
};

let seq = 0;
const event = (type: string, object: Record<string, unknown>, extra: Record<string, unknown> = {}, peer = AZIZ) => ({
    id: `evt-${++seq}`, type, apiVersion: 2, createdAt: new Date().toISOString(),
    data: {
        zernioMessageId: `z-${seq}`,
        conversation: { id: `conv-${peer}`, platformConversationId: peer, participantId: peer, contactId: null },
        attribution: {},
        object: { id: `mid-${seq}`, type: 'message', conversationId: `conv-${peer}`, accountId: ACCOUNT, platform: 'instagram', sentVia: null, sentAt: new Date().toISOString(), attachments: [], ...object },
    },
    ...extra,
});
const incoming = (message: string | null, peer = AZIZ, more: Record<string, unknown> = {}) => event('message.received', { direction: 'incoming', message, senderId: peer, ...more }, {}, peer);
const outgoing = (message: string, sentVia: string | null, peer = AZIZ, more: Record<string, unknown> = {}) => event('message.sent', { direction: 'outgoing', message, sentVia, ...more }, {}, peer);

describe('Standard Webhooks imzosi', () => {
    // standardwebhooks.com hujjatidagi rasmiy misol
    const secret = 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw';
    const body = Buffer.from('{"test": 2432232314}');
    const h = { id: 'msg_p5jXN8AQM9LWM0D4loKWxJek', timestamp: '1614265330', signature: 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=' };
    const at = 1614265330_000;

    test('rasmiy misol o\'tadi; buzilgan tana, begona kalit, eski vaqt va bo\'sh sarlavha — yo\'q', () => {
        assert.equal(validStandardWebhook(body, h, secret, at), true);
        assert.equal(validStandardWebhook(body, { ...h, signature: `v1,xato ${h.signature}` }, secret, at), true);
        assert.equal(validStandardWebhook(Buffer.from('{"test": 1}'), h, secret, at), false);
        assert.equal(validStandardWebhook(body, h, 'whsec_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', at), false);
        assert.equal(validStandardWebhook(body, h, secret, at + 301_000), false);
        assert.equal(validStandardWebhook(body, { ...h, timestamp: 'abc' }, secret, at), false);
        assert.equal(validStandardWebhook(body, {}, secret, at), false);
        assert.equal(validStandardWebhook(body, h, '', at), false);
        assert.equal(validStandardWebhook(body, h, 'whsec_', at), false);
    });
});

describe('sotuv Instagram\'i (Zernio)', () => {
    let db: ReturnType<typeof sqliteClient>;
    let zr: ReturnType<typeof fakeZernio>;
    let settings: Map<string, string>;
    let aiCalls: any[][];
    let leads: any[];
    let clock: number | null;
    const servers: { close(): void }[] = [];
    const aiReply = "Assalomu alaykum! Klinikangizda nechta shifokor bor?";

    after(() => servers.forEach(s => s.close()));

    const make = (over: Partial<SalesInstagramDeps> = {}) => {
        const store = createInstagramStore(db);
        const sales = createSalesInstagram({
            store,
            getSetting: async k => settings.get(k) ?? null,
            setSetting: async (k, v) => { if (v === null) settings.delete(k); else settings.set(k, v); },
            ai: { chat: async (messages) => { aiCalls.push(messages); return aiReply; } },
            systemPrompt: salesSystemPrompt,
            profile: async () => salesProfile([{ name: 'START', price: 290000, maxDoctors: 3 }]),
            onLead: async (_id, lead) => { leads.push(lead); },
            publicApiUrl: PUBLIC_URL,
            fetchFn: zr.fetchFn,
            apiBase: API,
            debounceMs: 10,
            retryDelayMs: 1,
            now: () => clock ?? Date.now(),
            ...over,
        });
        return { store, sales };
    };

    /** Haqiqiy HTTP server: server.ts dagi kabi umumiy JSON o'quvchi webhook yo'lini chetlab o'tadi */
    const serve = async (sales: SalesInstagram): Promise<string> => {
        const app = express();
        app.use((req, res, next) => (/^\/api\/instagram\/zernio\/?$/i.test(req.path) ? next() : express.json()(req, res, next)));
        const guard: express.RequestHandler = (req, res, next) => (req.header('authorization') === 'Bearer super' ? next() : void res.sendStatus(401));
        registerSalesInstagramRoutes(app, sales, [guard]);
        const server = await new Promise<any>(r => { const s = app.listen(0, () => r(s)); });
        servers.push(server);
        return `http://127.0.0.1:${server.address().port}`;
    };
    const secretOf = () => JSON.parse(settings.get(SALES_SETTING_KEY)!).webhookSecret as string;
    const post = (base: string, body: unknown, secret = secretOf()) => {
        const raw = JSON.stringify(body);
        const id = String((body as any).id);
        const ts = String(Math.floor(Date.now() / 1000));
        const key = Buffer.from(secret.replace('whsec_', ''), 'base64');
        return fetch(`${base}/api/instagram/zernio`, {
            method: 'POST', body: raw,
            headers: { 'content-type': 'application/json', 'webhook-id': id, 'webhook-timestamp': ts, 'webhook-signature': `v1,${createHmac('sha256', key).update(`${id}.${ts}.${raw}`).digest('base64')}` },
        });
    };

    beforeEach(() => {
        db = sqliteClient();
        zr = fakeZernio();
        settings = new Map();
        aiCalls = [];
        leads = [];
        clock = null;
    });

    test('ulash: yaroqsiz kalit rad; to\'g\'risi akkauntni topadi, webhook ochadi va SINOV rejimida boshlanadi', async () => {
        const { sales } = make();
        await assert.rejects(sales.connect('zk_bad'), /Zernio kaliti/);
        assert.equal((await sales.status()).connected, false);
        const st = await sales.connect(' zk_good ');
        assert.equal(st.connected, true);
        assert.equal(st.username, 'denta_crm');
        assert.equal(st.mode, 'test');
        const [w] = zr.webhooks();
        assert.equal(zr.webhooks().length, 1);
        assert.equal(w.url, `${PUBLIC_URL}/api/instagram/zernio`);
        assert.deepEqual(w.profileIds, [PROFILE]);
        assert.deepEqual([...w.events].sort(), ['account.connected', 'account.disconnected', 'message.received', 'message.sent']);
        assert.match(w.secret, /^whsec_/);
        // Kalit va imzo siri holatda ko'rinmaydi
        assert.doesNotMatch(JSON.stringify(st), /zk_good|whsec_/);
    });

    test('qayta ulash: eski webhook o\'chadi (ikki marta kelmasin), rejim va sir saqlanadi', async () => {
        const { sales } = make();
        await sales.connect('zk_good');
        await sales.setMode('all');
        const secret = secretOf();
        await sales.connect('zk_good');
        assert.equal(zr.webhooks().length, 1);
        assert.equal(secretOf(), secret);
        assert.equal((await sales.status()).mode, 'all');
    });

    test('Instagram ulanmagan bo\'lsa yoki ochiq manzil yo\'q bo\'lsa — tushunarli xato', async () => {
        zr.setAccounts([]);
        await assert.rejects(make().sales.connect('zk_good'), /Instagram akkaunti topilmadi/);
        await assert.rejects(make({ publicApiUrl: '' }).sales.connect('zk_good'), /ochiq manzili/);
    });

    test('hammaga rejimi: mijoz yozdi → sotuvchi AI javobi aynan shu suhbatga ketdi', async () => {
        const { store, sales } = make();
        await sales.connect('zk_good');
        await sales.setMode('all');
        const base = await serve(sales);
        const e = incoming('Salom, dasturingiz qancha turadi?');
        assert.equal((await post(base, e)).status, 200);
        // Zernio shu xabarni qayta yuborsa ham ikkinchi javob ketmaydi
        assert.equal((await post(base, e)).status, 200);
        await sales.inbox.idle();
        assert.deepEqual(zr.sent.map(({ key, ...s }) => s), [{ to: AZIZ, accountId: ACCOUNT, text: aiReply }]);
        assert.equal(aiCalls.length, 1);
        assert.match(aiCalls[0][0].content, /sotuv menejeri/);
        assert.match(aiCalls[0][0].content, /290 000/);
        assert.deepEqual((await store.thread(SALES_INSTAGRAM_ID, AZIZ)).map(m => m.direction), ['in', 'ai']);
        assert.ok((await sales.status()).lastEventAt);
    });

    test('sinov rejimi: mijozga jim (xabar saqlanadi), «test» deb yozgan suhbatga javob beradi', async () => {
        const { store, sales } = make();
        await sales.connect('zk_good');
        await sales.handleEvent(incoming('Bepul test bormi, narxi qancha?', AZIZ));
        await sales.inbox.idle();
        assert.equal(zr.sent.length, 0);
        assert.equal(aiCalls.length, 0);
        assert.equal((await store.thread(SALES_INSTAGRAM_ID, AZIZ)).length, 1);

        await sales.handleEvent(incoming(' Test! ', EGASI));
        await sales.inbox.idle();
        await sales.handleEvent(incoming('Umrlik tarif qancha?', EGASI));
        await sales.inbox.idle();
        await sales.handleEvent(incoming('Kimdir bormi?', AZIZ));
        await sales.inbox.idle();
        assert.deepEqual(zr.sent.map(s => s.to), [EGASI, EGASI]);
        assert.equal((await sales.status()).testChats, 1);
    });

    test('o\'chiq rejim: javob yo\'q, lekin raqam baribir lidga tushadi (ism va @username bilan)', async () => {
        const { sales } = make();
        await sales.connect('zk_good');
        await sales.setMode('off');
        await sales.handleEvent(incoming('raqamim 90 123 45 67'));
        await sales.inbox.idle();
        assert.equal(zr.sent.length, 0);
        assert.deepEqual(leads.map(l => [l.phone, l.name, l.username]), [['+998901234567', 'Aziz Karimov', 'aziz_dent']]);
    });

    test('egasi telefondan o\'zi yozsa — AI jim; bizning API aks-sadomiz esa «egasi» emas', async () => {
        const { store, sales } = make();
        await sales.connect('zk_good');
        await sales.setMode('all');
        await sales.handleEvent(incoming('salom'));
        await sales.inbox.idle();
        assert.equal(zr.sent.length, 1);
        // Aks-sado: odatda sentVia=api, ba'zan Zernio yozib ulgurmay null bo'lib keladi
        await sales.handleEvent(outgoing(aiReply, 'api', AZIZ, { id: 'mid-out-1' }));
        await sales.handleEvent(outgoing(aiReply, null, AZIZ, { id: 'mid-out-1' }));
        await sales.handleEvent(incoming('ikkinchi savol'));
        await sales.inbox.idle();
        assert.equal(zr.sent.length, 2);
        await sales.handleEvent(outgoing("Salom, men Ulug'bek", null));
        await sales.handleEvent(incoming('narxi qancha?'));
        await sales.inbox.idle();
        assert.equal(zr.sent.length, 2);
        assert.deepEqual((await store.thread(SALES_INSTAGRAM_ID, AZIZ)).map(m => m.direction), ['in', 'ai', 'in', 'ai', 'owner', 'in']);
    });

    test('server qayta ishga tushsa ham o\'z javobimizning kechikkan aks-sadosi «egasi yozdi» bo\'lmaydi', async () => {
        const first = make();
        await first.sales.connect('zk_good');
        await first.sales.setMode('all');
        await first.sales.handleEvent(incoming('salom'));
        await first.sales.inbox.idle();
        const { sales } = make();
        await sales.handleEvent(outgoing(aiReply, null, AZIZ, { id: 'mid-out-1' }));
        await sales.handleEvent(incoming('narxi qancha?'));
        await sales.inbox.idle();
        assert.equal(zr.sent.length, 2);
    });

    test('AI javobidan sal oldin yozilib, keyin yetib kelgan savol ham javobsiz qolmaydi', async () => {
        const { sales } = make();
        await sales.connect('zk_good');
        await sales.setMode('all');
        const sentAt = new Date().toISOString();
        await sales.handleEvent(incoming('salom', AZIZ, { sentAt }));
        await sales.inbox.idle();
        await sales.handleEvent(incoming('narxi qancha?', AZIZ, { sentAt }));
        await sales.inbox.idle();
        assert.equal(zr.sent.length, 2);
    });

    test('kechikib kelgan (server o\'chiq bo\'lgan) xabar o\'z vaqti bilan yoziladi, 24 soatdan eskisiga javob yo\'q', async () => {
        const { store, sales } = make();
        await sales.connect('zk_good');
        settings.set(SALES_SETTING_KEY, JSON.stringify({ ...JSON.parse(settings.get(SALES_SETTING_KEY)!), connectedAt: new Date(Date.now() - 72 * HOUR).toISOString(), modeAt: new Date(Date.now() - 72 * HOUR).toISOString(), mode: 'all' }));
        const late = new Date(Date.now() - 3 * HOUR);
        await sales.handleEvent(incoming('uch soat oldin', AZIZ, { sentAt: late.toISOString() }));
        await sales.handleEvent(incoming('kecha', EGASI, { sentAt: new Date(Date.now() - 27 * HOUR).toISOString() }));
        await sales.inbox.idle();
        assert.deepEqual(zr.sent.map(s => s.to), [AZIZ]);
        assert.equal((await store.thread(SALES_INSTAGRAM_ID, AZIZ))[0].createdAt.getTime(), late.getTime());
    });

    test('e\'tiborsiz: ulashdan oldingi, boshqa akkaunt, boshqa ilova yuritayotgan, story belgisi, bo\'sh va sinov hodisalari', async () => {
        const { store, sales } = make();
        await sales.connect('zk_good');
        await sales.setMode('all');
        await sales.handleEvent(incoming('eski', AZIZ, { sentAt: new Date(Date.now() - HOUR).toISOString() }));
        await sales.handleEvent(incoming('begona', AZIZ, { accountId: 'acc-other' }));
        const standby = incoming('standby');
        (standby.data as any).metadata = { standby: true };
        await sales.handleEvent(standby);
        await sales.handleEvent(incoming(null, AZIZ, { isStoryMention: true, attachments: [{ type: 'share' }] }));
        await sales.handleEvent(incoming(null, AZIZ, { noRenderableContent: true }));
        await sales.handleEvent({ ...incoming('namuna'), test: true });
        await sales.handleEvent({ id: 'x', type: 'webhook.test', data: { object: {} } });
        await sales.handleEvent(null);
        await sales.handleEvent({ id: 'y', type: 'message.received' });
        await sales.inbox.idle();
        assert.equal((await store.thread(SALES_INSTAGRAM_ID, AZIZ)).length, 0);
        assert.equal(zr.sent.length, 0);
    });

    test('rasm yoki ovoz — matn o\'rnida belgi bilan yoziladi', async () => {
        const { store, sales } = make();
        await sales.connect('zk_good');
        await sales.handleEvent(incoming(null, AZIZ, { attachments: [{ type: 'image', url: 'https://cdn' }] }));
        assert.equal((await store.thread(SALES_INSTAGRAM_ID, AZIZ))[0].text, '[rasm yoki fayl]');
        await sales.inbox.idle();
    });

    test('vaqtinchalik xato — bir marta qayta urinadi (o\'sha kalit bilan, ikki xabar ketmasin)', async () => {
        const { sales } = make();
        await sales.connect('zk_good');
        await sales.setMode('all');
        zr.failSend(503, 'platform_api_error');
        await sales.handleEvent(incoming('salom'));
        await sales.inbox.idle();
        assert.equal(zr.sent.length, 1);
    });

    test('Instagram ulanishi uzilsa — muammo ko\'rinadi, AI to\'xtaydi; qayta ulangach davom etadi', async () => {
        const { sales } = make();
        await sales.connect('zk_good');
        await sales.setMode('all');
        zr.failSend(401, 'reconnect_required', 5);
        await sales.handleEvent(incoming('salom'));
        await sales.inbox.idle();
        assert.match(String((await sales.status()).problem), /uzilgan/);
        await sales.handleEvent(incoming('hey'));
        await sales.inbox.idle();
        assert.equal(aiCalls.length, 1);

        // Qayta ulanganda Zernio akkauntga yangi id berishi mumkin
        zr.failSend(200, '', 0);
        await sales.handleEvent({ id: 'e1', type: 'account.connected', data: { object: { id: 'acc-new', platform: 'instagram', profileId: PROFILE, username: 'denta_crm' } } });
        assert.equal((await sales.status()).problem, null);
        await sales.handleEvent(incoming('yana savol', AZIZ, { accountId: 'acc-new' }));
        await sales.inbox.idle();
        assert.equal(zr.sent[0].accountId, 'acc-new');
    });

    test('Zernio «uzildi» deb xabar qilsa — muammo yoziladi; boshqa akkaunt hodisasi ta\'sir qilmaydi', async () => {
        const { sales } = make();
        await sales.connect('zk_good');
        await sales.handleEvent({ id: 'e1', type: 'account.disconnected', data: { reason: { type: 'unintentional' }, object: { id: 'acc-other', platform: 'instagram' } } });
        assert.equal((await sales.status()).problem, null);
        await sales.handleEvent({ id: 'e2', type: 'account.connected', data: { object: { id: 'acc-klinika', platform: 'instagram', profileId: PROFILE, username: 'boshqa_klinika' } } });
        await sales.handleEvent({ id: 'e3', type: 'account.disconnected', data: { reason: { type: 'unintentional' }, object: { id: ACCOUNT, platform: 'instagram' } } });
        assert.match(String((await sales.status()).problem), /uzilgan/);
    });

    test('tiklash: «hammaga» yoqilishidan oldin yozilganlarga kechikib javob ketmaydi', async () => {
        const { sales } = make();
        await sales.connect('zk_good');
        await sales.handleEvent(incoming('sinov paytidagi savol'));
        await sales.inbox.idle();
        clock = Date.now() + HOUR;
        await sales.setMode('all');
        clock += 10 * 60_000;
        assert.equal(await sales.inbox.recover(), 0);
        assert.equal(zr.sent.length, 0);
    });

    test('AI o\'ylayotganda «O\'chiq» bosilsa — tayyor javob ham ketmaydi', async () => {
        let release: (v: string) => void = () => undefined;
        const thinking = new Promise<string>(r => { release = r; });
        let started: () => void = () => undefined;
        const aiStarted = new Promise<void>(r => { started = r; });
        const { sales } = make({ ai: { chat: async () => { started(); return thinking; } } });
        await sales.connect('zk_good');
        await sales.setMode('all');
        await sales.handleEvent(incoming('salom'));
        await aiStarted;
        await sales.setMode('off');
        release(aiReply);
        await sales.inbox.idle();
        assert.equal(zr.sent.length, 0);
    });

    test('«hammaga»dan oldin yozilib, kechikib yetib kelgan xabarga javob ketmaydi, keyingisiga ketadi', async () => {
        const { store, sales } = make();
        await sales.connect('zk_good');
        settings.set(SALES_SETTING_KEY, JSON.stringify({ ...JSON.parse(settings.get(SALES_SETTING_KEY)!), connectedAt: new Date(Date.now() - 2 * HOUR).toISOString() }));
        await sales.setMode('all');
        await sales.handleEvent(incoming('eski savol', AZIZ, { sentAt: new Date(Date.now() - 16 * 60_000).toISOString() }));
        await sales.inbox.idle();
        assert.equal((await store.thread(SALES_INSTAGRAM_ID, AZIZ)).length, 1);
        assert.equal(zr.sent.length, 0);
        await sales.handleEvent(incoming('yangi savol'));
        await sales.inbox.idle();
        assert.equal(zr.sent.length, 1);
    });

    test('Zernio akkaunt id\'sini almashtirsa — «ulandi» xabarisiz ham mijoz xabari yo\'qolmaydi', async () => {
        const { sales } = make();
        await sales.connect('zk_good');
        await sales.setMode('all');
        zr.setAccounts([{ id: 'acc-new', platform: 'instagram', profileId: PROFILE, username: 'denta_crm' }]);
        await sales.handleEvent(incoming('salom', AZIZ, { accountId: 'acc-new' }));
        await sales.inbox.idle();
        assert.equal(zr.sent[0].accountId, 'acc-new');
    });

    test('yuborilgan javob bazaga yozilmay qolgan bo\'lsa — aks-sadodan yoziladi, tiklash qayta javob bermaydi', async () => {
        const { store, sales } = make();
        await sales.connect('zk_good');
        await sales.setMode('all');
        await sales.handleEvent(incoming('salom'));
        await sales.inbox.idle();
        await db.$executeRaw`DELETE FROM "InstagramMessage" WHERE "direction" = 'ai'`;
        await sales.handleEvent(outgoing(aiReply, 'api', AZIZ, { id: 'mid-out-1' }));
        assert.deepEqual((await store.thread(SALES_INSTAGRAM_ID, AZIZ)).map(m => m.direction), ['in', 'ai']);
    });

    test('bir vaqtda kelgan ikki «test» — ikkalasi ham sinov suhbatiga kiradi', async () => {
        const { sales } = make();
        await sales.connect('zk_good');
        await Promise.all([sales.handleEvent(incoming('test', AZIZ)), sales.handleEvent(incoming('test', EGASI))]);
        await sales.inbox.idle();
        assert.equal((await sales.status()).testChats, 2);
    });

    test('HTTP: ulanmagan — 503 (Zernio qayta yuboradi), begona imzo — 401, buzuq JSON — 400, baza xatosi — 500', async () => {
        const { store, sales } = make();
        const base = await serve(sales);
        assert.equal((await post(base, incoming('salom'), 'whsec_AAAA')).status, 503);
        await sales.connect('zk_good');
        assert.equal((await post(base, incoming('salom'), 'whsec_AAAA')).status, 401);
        assert.equal((await fetch(`${base}/api/instagram/zernio`, { method: 'POST', body: '{}' })).status, 401);
        const key = Buffer.from(secretOf().replace('whsec_', ''), 'base64');
        const ts = String(Math.floor(Date.now() / 1000));
        const bad = await fetch(`${base}/api/instagram/zernio`, { method: 'POST', body: '{buzuq', headers: { 'webhook-id': 'i', 'webhook-timestamp': ts, 'webhook-signature': `v1,${createHmac('sha256', key).update(`i.${ts}.{buzuq`).digest('base64')}` } });
        assert.equal(bad.status, 400);
        db.close();
        assert.equal((await post(base, incoming('salom'))).status, 500);
        assert.ok(store);
    });

    test('HTTP: boshqaruv faqat SuperAdmin\'ga; rejim tekshiriladi; uzish webhook\'ni ham o\'chiradi', async () => {
        const { sales } = make();
        const base = await serve(sales);
        const url = `${base}/api/admin/instagram-sales`;
        const admin = (method: string, body?: unknown) => fetch(url, { method, headers: { authorization: 'Bearer super', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
        assert.equal((await fetch(url)).status, 401);
        assert.equal((await fetch(url, { method: 'DELETE' })).status, 401);
        assert.equal((await admin('PUT', { apiKey: 'zk_bad' })).status, 400);
        assert.equal((await (await admin('PUT', { apiKey: 'zk_good' })).json()).connected, true);
        assert.equal((await admin('PUT', { mode: 'hammasi' })).status, 400);
        assert.equal((await (await admin('PUT', { mode: 'all' })).json()).mode, 'all');
        const st = await (await admin('DELETE')).json();
        assert.equal(st.connected, false);
        assert.equal(zr.webhooks().length, 0);
    });
});
