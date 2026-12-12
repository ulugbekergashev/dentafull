// Instagram Direct moduli sinovlari: npm run test:instagram
// Haqiqiy SQL (SQLite taqlidi), soxta Instagram API va soxta AI bilan.

import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { after, beforeEach, describe, test } from 'node:test';
import express from 'express';
import type { AddressInfo } from 'node:net';
import type { InstagramConfig } from '../config';
import { createGraph, splitForInstagram } from '../graph';
import { createInbox } from '../inbox';
import { createInstagram, registerInstagramRoutes } from '../index';
import { cleanReply, extractUzPhone, publicProfile, toChatTurns } from '../reply';
import { createStateSigner, readSignedRequest, validWebhookSignature } from '../signing';
import { createInstagramStore } from '../store';
import { sqliteClient } from './sqlite';

const SECRET = 'app-secret-test';
const cfg: InstagramConfig = {
    appId: '123', appSecret: SECRET, verifyToken: 'verify-me', publicApiUrl: 'https://api.test', appUrl: 'https://app.test',
    authUrl: 'https://ig.test/oauth/authorize', tokenUrl: 'https://ig.test/oauth/access_token', graphUrl: 'https://graph.test', graphVersion: 'v25.0',
};

// ─── Soxta Instagram API ─────────────────────────────────────────────────────
interface Sent { recipient: string; text: string; token: string }
const fakeInstagram = () => {
    const sent: Sent[] = [];
    let seq = 0;
    let failSend: { code: number; message: string } | null = null;
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    const fetchFn = (async (input: any, init: any = {}) => {
        const url = new URL(String(input));
        const token = String(init.headers?.authorization || '').replace('Bearer ', '');
        if (url.href === cfg.tokenUrl) {
            const body = new URLSearchParams(String(init.body));
            return body.get('code') === 'good-code' ? json(200, { access_token: 'short-token', user_id: 777 }) : json(400, { error_message: 'bad code' });
        }
        if (url.pathname === '/access_token') return json(200, { access_token: 'long-token', expires_in: 5_184_000 });
        if (url.pathname === '/refresh_access_token') return json(200, { access_token: 'refreshed-token', expires_in: 5_184_000 });
        if (url.pathname === '/v25.0/me') return json(200, { user_id: 'IG_BIZ', username: 'dentacrm' });
        if (url.pathname === '/v25.0/me/subscribed_apps') return json(200, { success: true });
        if (url.pathname === '/v25.0/me/messages') {
            if (failSend) return json(400, { error: failSend });
            const body = JSON.parse(String(init.body));
            sent.push({ recipient: body.recipient.id, text: body.message.text, token });
            return json(200, { recipient_id: body.recipient.id, message_id: `out-${++seq}` });
        }
        if (url.pathname.startsWith('/v25.0/')) return json(200, { name: 'Aziz', username: 'aziz_uz' });
        return json(404, { error: { message: 'not found' } });
    }) as typeof fetch;
    return { fetchFn, sent, setFailSend: (f: typeof failSend) => { failSend = f; } };
};

const incoming = (mid: string, text: string, from = 'CUST1', at = Date.now()) => ({
    object: 'instagram',
    entry: [{ id: 'IG_BIZ', messaging: [{ sender: { id: from }, recipient: { id: 'IG_BIZ' }, timestamp: at, message: { mid, text } }] }],
});
const echo = (mid: string, text: string, to = 'CUST1') => ({
    object: 'instagram',
    entry: [{ id: 'IG_BIZ', messaging: [{ sender: { id: 'IG_BIZ' }, recipient: { id: to }, timestamp: Date.now(), message: { mid, text, is_echo: true } }] }],
});

// ─── Sof funksiyalar ─────────────────────────────────────────────────────────
describe('reply helpers', () => {
    test("O'zbekiston raqamini har xil yozuvdan topadi", () => {
        assert.equal(extractUzPhone('raqamim +998 90 123 45 67'), '+998901234567');
        assert.equal(extractUzPhone('998901234567 ga qo\'ng\'iroq qiling'), '+998901234567');
        assert.equal(extractUzPhone('90-123-45-67'), '+998901234567');
        assert.equal(extractUzPhone('(90) 123 45 67'), '+998901234567');
        assert.equal(extractUzPhone('901234567'), '+998901234567');
        assert.equal(extractUzPhone('narxi 150 000 so\'m'), null);
        assert.equal(extractUzPhone('salom'), null);
    });

    test('ketma-ket xabarlarni bitta navbatga birlashtiradi va mijozdan boshlaydi', () => {
        const t = (direction: 'in' | 'ai' | 'owner', text: string) => ({ direction, text, createdAt: new Date() });
        const turns = toChatTurns([t('ai', 'oldingi'), t('in', 'salom'), t('in', 'narx?'), t('ai', 'javob'), t('owner', 'xodim')]);
        assert.deepEqual(turns, [{ role: 'user', content: 'salom\nnarx?' }, { role: 'assistant', content: 'javob\nxodim' }]);
    });

    test('uzun matnni 1000 baytdan oshirmay bo\'ladi', () => {
        const parts = splitForInstagram('салом '.repeat(400));
        assert.ok(parts.length > 1);
        for (const p of parts) assert.ok(Buffer.byteLength(p, 'utf8') <= 1000);
        assert.equal(parts.join(' ').replace(/\s+/g, ' ').trim(), 'салом '.repeat(400).trim());
    });

    test('mijozga ko\'rinadigan profilda faol bemorlar soni yo\'q', () => {
        assert.equal(publicProfile('Klinika: Smile.\nFaol bemorlar: 812 ta.\nIsh vaqti: 9:00 — 18:00.'), 'Klinika: Smile.\nIsh vaqti: 9:00 — 18:00.');
    });

    test('model qo\'shgan «Administrator:» boshlanishini olib tashlaydi', () => {
        assert.equal(cleanReply('Administrator: Salom!'), 'Salom!');
    });
});

describe('signing', () => {
    test('OAuth holati: to\'g\'ri, buzilgan va eskirgan', () => {
        const s = createStateSigner('jwt');
        const state = s.sign('clinic-1', 'user-1');
        assert.deepEqual(s.read(state), { clinicId: 'clinic-1', userId: 'user-1' });
        assert.equal(s.read(state.replace(/^./, 'x')), null);
        assert.equal(createStateSigner('boshqa').read(state), null);
        assert.equal(s.read(state, Date.now() + 16 * 60_000), null);
    });

    test('webhook imzosi va signed_request', () => {
        const raw = Buffer.from('{"a":1}');
        const sig = `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}`;
        assert.ok(validWebhookSignature(raw, sig, SECRET));
        assert.ok(!validWebhookSignature(raw, sig, 'boshqa'));
        assert.ok(!validWebhookSignature(raw, undefined, SECRET));
        const payload = Buffer.from(JSON.stringify({ user_id: 'IG_BIZ', algorithm: 'HMAC-SHA256' })).toString('base64url');
        const signed = `${createHmac('sha256', SECRET).update(payload).digest('base64url')}.${payload}`;
        assert.equal(readSignedRequest(signed, SECRET)?.user_id, 'IG_BIZ');
        assert.equal(readSignedRequest(signed, 'boshqa'), null);
    });
});

// ─── Baza ────────────────────────────────────────────────────────────────────
describe('store (haqiqiy SQL)', () => {
    test('akkaunt: saqlash, boshqa klinikaga ko\'chish, token yangilash', async () => {
        const db = sqliteClient();
        const store = createInstagramStore(db);
        const exp = new Date(Date.now() + 86_400_000);
        await store.saveAccount({ clinicId: 'c1', igUserId: 'IG1', username: 'a', accessToken: 't1', tokenExpiresAt: exp });
        assert.equal((await store.accountByIgUser('IG1'))?.clinicId, 'c1');
        assert.equal((await store.accountByClinic('c1'))?.autoReply, true);
        // Shu akkaunt boshqa klinikaga ulandi — eskisidan olinadi
        await store.saveAccount({ clinicId: 'c2', igUserId: 'IG1', username: 'a', accessToken: 't2', tokenExpiresAt: exp });
        assert.equal(await store.accountByClinic('c1'), null);
        assert.equal((await store.accountByIgUser('IG1'))?.clinicId, 'c2');
        // Qayta ulash (o'sha klinika) — yozuv yangilanadi, muammo tozalanadi
        await store.setProblem('c2', 'eski muammo');
        await store.saveAccount({ clinicId: 'c2', igUserId: 'IG1', username: 'b', accessToken: 't2b', tokenExpiresAt: exp });
        assert.equal((await store.accountByClinic('c2'))?.username, 'b');
        assert.equal((await store.accountByClinic('c2'))?.problem, null);
        await store.setAutoReply('c2', false);
        assert.equal((await store.accountByClinic('c2'))?.autoReply, false);
        assert.equal((await store.expiringBefore(new Date(Date.now() + 2 * 86_400_000))).length, 1);
        await store.updateToken('c2', 't3', new Date(Date.now() + 60 * 86_400_000));
        assert.equal((await store.accountByClinic('c2'))?.accessToken, 't3');
        assert.equal((await store.expiringBefore(new Date(Date.now() + 2 * 86_400_000))).length, 0);
        db.close();
    });

    test('xabar: mid takrori yozilmaydi, suhbat tartibi, sanash', async () => {
        const db = sqliteClient();
        const store = createInstagramStore(db);
        const t0 = Date.now() - 10_000;
        assert.equal(await store.addMessage({ clinicId: 'c1', igsid: 'u', direction: 'in', text: 'bir', mid: 'm1', at: new Date(t0) }), true);
        assert.equal(await store.addMessage({ clinicId: 'c1', igsid: 'u', direction: 'in', text: 'bir', mid: 'm1', at: new Date(t0) }), false);
        await store.addMessage({ clinicId: 'c1', igsid: 'u', direction: 'ai', text: 'ikki', mid: 'm2', at: new Date(t0 + 1000) });
        await store.addMessage({ clinicId: 'c1', igsid: 'u', direction: 'ai', text: 'mid yo\'q', mid: null, at: new Date(t0 + 2000) });
        await store.addMessage({ clinicId: 'c1', igsid: 'u', direction: 'ai', text: 'mid yo\'q 2', mid: null, at: new Date(t0 + 3000) });
        const thread = await store.thread('c1', 'u');
        assert.deepEqual(thread.map(m => m.text), ['bir', 'ikki', "mid yo'q", "mid yo'q 2"]);
        assert.equal(await store.countSince('c1', 'u', 'ai', new Date(t0)), 3);
        assert.ok(await store.hasMessage('m2'));
        await store.deleteMessagesOfClinic('c1');
        assert.equal((await store.thread('c1', 'u')).length, 0);
        db.close();
    });
});

// ─── Kelgan xabarlarga ishlov ────────────────────────────────────────────────
describe('inbox', () => {
    let db: ReturnType<typeof sqliteClient>;
    let ig: ReturnType<typeof fakeInstagram>;
    let aiCalls: any[][];
    let aiReply: string;
    let leads: any[];

    const makeInbox = () => {
        const store = createInstagramStore(db);
        const inbox = createInbox({
            store,
            graph: createGraph(cfg, ig.fetchFn),
            ai: { chat: async (messages) => { aiCalls.push(messages); return aiReply; } },
            clinicName: async () => 'Smile Dent',
            clinicProfile: async () => 'Tish oqartirish — 500 000 so\'m',
            clinicKey: async () => null,
            onLead: async (_c, lead) => { leads.push(lead); },
            debounceMs: 10,
        });
        return { store, inbox };
    };

    beforeEach(async () => {
        db = sqliteClient();
        ig = fakeInstagram();
        aiCalls = [];
        aiReply = 'Assalomu alaykum! Qabulga yozilish uchun raqamingizni qoldiring.';
        leads = [];
        await createInstagramStore(db).saveAccount({ clinicId: 'c1', igUserId: 'IG_BIZ', username: 'dentacrm', accessToken: 'tok', tokenExpiresAt: new Date(Date.now() + 86_400_000) });
    });

    test('mijoz yozdi → AI javobi Direct\'ga ketdi va bazaga yozildi', async () => {
        const { store, inbox } = makeInbox();
        await inbox.handleWebhook(incoming('m1', 'Salom, tish oqartirish qancha?'));
        await inbox.idle();
        assert.equal(ig.sent.length, 1);
        assert.deepEqual(ig.sent[0], { recipient: 'CUST1', text: aiReply, token: 'tok' });
        const sys = aiCalls[0][0];
        assert.equal(sys.role, 'system');
        assert.match(sys.content, /Smile Dent/);
        assert.match(sys.content, /500 000/);
        assert.deepEqual(aiCalls[0].slice(1), [{ role: 'user', content: 'Salom, tish oqartirish qancha?' }]);
        assert.deepEqual((await store.thread('c1', 'CUST1')).map(m => m.direction), ['in', 'ai']);
    });

    test('bo\'lib-bo\'lib yozilgan xabarlarga bitta javob', async () => {
        const { inbox } = makeInbox();
        await inbox.handleWebhook(incoming('m1', 'Salom'));
        await inbox.handleWebhook(incoming('m2', 'narxlar qanaqa?'));
        await inbox.idle();
        assert.equal(aiCalls.length, 1);
        assert.equal(ig.sent.length, 1);
        assert.equal(aiCalls[0][1].content, 'Salom\nnarxlar qanaqa?');
    });

    test('Meta bir xabarni ikki marta yuborsa — bitta javob', async () => {
        const { inbox } = makeInbox();
        await inbox.handleWebhook(incoming('m1', 'Salom'));
        await inbox.idle();
        await inbox.handleWebhook(incoming('m1', 'Salom'));
        await inbox.idle();
        assert.equal(ig.sent.length, 1);
    });

    test('o\'z javobimizning aks-sadosi xodim yozgani deb olinmaydi', async () => {
        const { store, inbox } = makeInbox();
        await inbox.handleWebhook(incoming('m1', 'Salom'));
        await inbox.idle();
        await inbox.handleWebhook(echo('out-1', aiReply));
        assert.deepEqual((await store.thread('c1', 'CUST1')).map(m => m.direction), ['in', 'ai']);
    });

    test('xodim telefondan o\'zi javob yozsa — AI shu suhbatda jim', async () => {
        const { store, inbox } = makeInbox();
        await inbox.handleWebhook(incoming('m1', 'Salom'));
        await inbox.idle();
        await inbox.handleWebhook(echo('owner-1', 'Men administrator, ertaga keling'));
        await inbox.handleWebhook(incoming('m2', 'Rahmat, soat nechada?'));
        await inbox.idle();
        assert.equal(ig.sent.length, 1, 'ikkinchi javob yuborilmasligi kerak');
        assert.deepEqual((await store.thread('c1', 'CUST1')).map(m => m.direction), ['in', 'ai', 'owner', 'in']);
    });

    test('telefon raqami yozilsa — lid, javob ham ketadi', async () => {
        const { inbox } = makeInbox();
        await inbox.handleWebhook(incoming('m1', 'Ismim Aziz, raqamim 90 123 45 67'));
        await inbox.idle();
        assert.equal(leads.length, 1);
        assert.equal(leads[0].phone, '+998901234567');
        assert.equal(leads[0].name, 'Aziz');
        assert.equal(leads[0].username, 'aziz_uz');
        assert.equal(ig.sent.length, 1);
    });

    test('avto-javob o\'chiq bo\'lsa — xabar saqlanadi, javob yo\'q', async () => {
        const { store, inbox } = makeInbox();
        await store.setAutoReply('c1', false);
        await inbox.handleWebhook(incoming('m1', 'Salom'));
        await inbox.idle();
        assert.equal(ig.sent.length, 0);
        assert.equal((await store.thread('c1', 'CUST1')).length, 1);
    });

    test('24 soatdan eski xabarga javob berilmaydi (Instagram qoidasi)', async () => {
        const { inbox } = makeInbox();
        await inbox.handleWebhook(incoming('m1', 'Salom', 'CUST1', Date.now() - 25 * 3_600_000));
        await inbox.idle();
        assert.equal(ig.sent.length, 0);
    });

    test('ulanmagan akkauntga kelgan xabar e\'tiborsiz', async () => {
        const { store, inbox } = makeInbox();
        await inbox.handleWebhook({ entry: [{ id: 'BEGONA', messaging: [{ sender: { id: 'x' }, message: { mid: 'z', text: 'hi' } }] }] });
        await inbox.idle();
        assert.equal(ig.sent.length, 0);
        assert.equal((await store.thread('c1', 'x')).length, 0);
    });

    test('uzun javob bir necha xabarga bo\'linsa — aks-sadolar xodim yozgani deb olinmaydi, AI jim qolmaydi', async () => {
        const { store, inbox } = makeInbox();
        aiReply = 'Здравствуйте! '.repeat(120);
        await inbox.handleWebhook(incoming('m1', 'Привет'));
        await inbox.idle();
        assert.ok(ig.sent.length >= 2, 'javob bo\'linishi kerak edi');
        for (const [i, s] of ig.sent.entries()) await inbox.handleWebhook(echo(`out-${i + 1}`, s.text));
        assert.ok((await store.thread('c1', 'CUST1', 50)).every(m => m.direction !== 'owner'));
        aiReply = 'Qisqa javob';
        await inbox.handleWebhook(incoming('m2', 'Ещё вопрос'));
        await inbox.idle();
        assert.equal(ig.sent[ig.sent.length - 1].text, 'Qisqa javob');
    });

    test('klinika bo\'yicha soatlik chegara: ko\'p akkauntdan yozilsa ham AI to\'xtaydi', async () => {
        const { store, inbox } = makeInbox();
        for (let i = 0; i < 200; i++) await store.addMessage({ clinicId: 'c1', igsid: `spam${i}`, direction: 'ai', text: 'x', mid: `ai-${i}` });
        await inbox.handleWebhook(incoming('m1', 'Salom'));
        await inbox.idle();
        assert.equal(ig.sent.length, 0);
    });

    test('Meta vaqtni soniyada yuborsa ham 24 soat qoidasi to\'g\'ri ishlaydi', async () => {
        const { inbox } = makeInbox();
        await inbox.handleWebhook(incoming('m1', 'Salom', 'CUST1', Math.floor(Date.now() / 1000)));
        await inbox.idle();
        assert.equal(ig.sent.length, 1);
    });

    test('server qayta ishga tushsa — javobsiz qolgan suhbat tiklanadi', async () => {
        const { store, inbox } = makeInbox();
        // Taymer yo'qolgan holat: xabar bazada, javob yo'q (5 daqiqa oldin yozilgan)
        await store.addMessage({ clinicId: 'c1', igsid: 'LOST', direction: 'in', text: 'Salom?', mid: 'lost-1', at: new Date(Date.now() - 5 * 60_000) });
        // Javob berilgani va yangisi (taymeri hali ishlayotgan) — tiklanmaydi
        await store.addMessage({ clinicId: 'c1', igsid: 'DONE', direction: 'in', text: 'a', mid: 'done-1', at: new Date(Date.now() - 6 * 60_000) });
        await store.addMessage({ clinicId: 'c1', igsid: 'DONE', direction: 'ai', text: 'b', mid: 'done-2', at: new Date(Date.now() - 5 * 60_000) });
        await store.addMessage({ clinicId: 'c1', igsid: 'FRESH', direction: 'in', text: 'c', mid: 'fresh-1', at: new Date() });
        assert.equal(await inbox.recover(), 1);
        await inbox.idle();
        assert.deepEqual(ig.sent.map(s => s.recipient), ['LOST']);
        assert.equal(await inbox.recover(), 0, 'javob berilgach qayta navbatga qo\'yilmaydi');
    });

    test('token yaroqsiz bo\'lgach AI chaqirilmaydi (bekorga xarajat yo\'q)', async () => {
        const { store, inbox } = makeInbox();
        await store.setProblem('c1', 'Instagram ulanishi uzilgan — qayta ulang');
        await inbox.handleWebhook(incoming('m1', 'Salom'));
        await inbox.idle();
        assert.equal(aiCalls.length, 0);
    });

    test('token yaroqsiz (190) — klinikada muammo yoziladi', async () => {
        const { store, inbox } = makeInbox();
        ig.setFailSend({ code: 190, message: 'Invalid OAuth access token' });
        await inbox.handleWebhook(incoming('m1', 'Salom'));
        await inbox.idle();
        assert.match(String((await store.accountByClinic('c1'))?.problem), /qayta ulang/);
    });
});

// ─── HTTP yo'llari ───────────────────────────────────────────────────────────
describe('routes', () => {
    const servers: { close(): void }[] = [];
    after(() => { for (const s of servers) s.close(); });

    const start = async (opts: { cfgOverride?: InstagramConfig | null } = {}) => {
        const db = sqliteClient();
        const ig = fakeInstagram();
        const mod = createInstagram(db, {
            ai: { chat: async () => 'Javob' },
            clinicName: async () => 'Smile', clinicProfile: async () => '', clinicKey: async () => null,
            onLead: async () => undefined, debounceMs: 10,
        }, { cfg: opts.cfgOverride === undefined ? cfg : opts.cfgOverride, fetchFn: ig.fetchFn });
        const connected: string[] = [];
        const app = express();
        app.use((req, res, next) => (req.path === '/api/instagram/webhook' ? next() : express.json()(req, res, next)));
        app.use(express.urlencoded({ extended: true }));
        const auth: express.RequestHandler = (req, res, next) => {
            if (req.header('authorization') !== 'Bearer ok') return res.sendStatus(401);
            (req as any).user = { id: 'u1', clinicId: 'c1', role: 'CLINIC_ADMIN' };
            next();
        };
        registerInstagramRoutes(app, {
            cfg: mod.cfg, store: mod.store, graph: mod.graph, inbox: mod.inbox, stateSecret: 'jwt', authenticateToken: auth,
            canEditSettings: async () => true, clinicIdOf: (req: any) => req.user?.clinicId ?? null,
            onConnected: async (_c, u) => { connected.push(u); },
        });
        const server = app.listen(0);
        servers.push(server);
        const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        return { base, mod, ig, connected };
    };

    test('ulash: havola → Instagram qaytaradi → akkaunt saqlanadi va obuna bo\'ladi', async () => {
        const { base, mod, connected } = await start();
        const r = await fetch(`${base}/api/instagram/connect`, { method: 'POST', headers: { authorization: 'Bearer ok' } });
        const { url } = await r.json() as { url: string };
        const u = new URL(url);
        assert.equal(u.searchParams.get('client_id'), '123');
        assert.equal(u.searchParams.get('redirect_uri'), 'https://api.test/api/instagram/callback');
        assert.match(String(u.searchParams.get('scope')), /instagram_business_manage_messages/);
        const cb = await fetch(`${base}/api/instagram/callback?code=good-code&state=${encodeURIComponent(String(u.searchParams.get('state')))}`);
        assert.equal(cb.status, 200);
        assert.match(await cb.text(), /@dentacrm/);
        const acc = await mod.store.accountByClinic('c1');
        assert.equal(acc?.igUserId, 'IG_BIZ');
        assert.equal(acc?.accessToken, 'long-token');
        assert.deepEqual(connected, ['dentacrm']);
        const st = await (await fetch(`${base}/api/instagram/status`, { headers: { authorization: 'Bearer ok' } })).json() as any;
        assert.equal(st.connected, true);
        assert.equal(st.username, 'dentacrm');
    });

    test('soxta holat bilan qaytish rad etiladi', async () => {
        const { base, mod } = await start();
        const cb = await fetch(`${base}/api/instagram/callback?code=good-code&state=soxta.imzo`);
        assert.equal(cb.status, 400);
        assert.equal(await mod.store.accountByClinic('c1'), null);
    });

    test('kirishsiz ulash havolasi berilmaydi', async () => {
        const { base } = await start();
        assert.equal((await fetch(`${base}/api/instagram/connect`, { method: 'POST' })).status, 401);
    });

    test('webhook: tasdiqlash, imzosiz rad, imzoli qabul va javob', async () => {
        const { base, mod, ig } = await start();
        const v = await fetch(`${base}/api/instagram/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42`);
        assert.equal(await v.text(), '42');
        assert.equal((await fetch(`${base}/api/instagram/webhook?hub.mode=subscribe&hub.verify_token=xato&hub.challenge=42`)).status, 403);

        await mod.store.saveAccount({ clinicId: 'c1', igUserId: 'IG_BIZ', username: 'dentacrm', accessToken: 'tok', tokenExpiresAt: new Date(Date.now() + 86_400_000) });
        const body = JSON.stringify(incoming('m1', 'Salom'));
        const bad = await fetch(`${base}/api/instagram/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=00' }, body });
        assert.equal(bad.status, 401);
        const sig = `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`;
        const ok = await fetch(`${base}/api/instagram/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig }, body });
        assert.equal(ok.status, 200);
        await new Promise(r => setTimeout(r, 30));
        await mod.inbox!.idle();
        assert.equal(ig.sent.length, 1);
        assert.equal(ig.sent[0].text, 'Javob');
    });

    test('Meta ma\'lumotni o\'chirish so\'rovi: akkaunt va yozishma o\'chadi', async () => {
        const { base, mod } = await start();
        await mod.store.saveAccount({ clinicId: 'c1', igUserId: 'IG_BIZ', username: 'dentacrm', accessToken: 'tok', tokenExpiresAt: new Date() });
        await mod.store.addMessage({ clinicId: 'c1', igsid: 'u', direction: 'in', text: 'x', mid: 'm1' });
        const payload = Buffer.from(JSON.stringify({ user_id: 'IG_BIZ' })).toString('base64url');
        const signed = `${createHmac('sha256', SECRET).update(payload).digest('base64url')}.${payload}`;
        const r = await fetch(`${base}/api/instagram/data-deletion`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ signed_request: signed }) });
        const j = await r.json() as any;
        assert.equal(r.status, 200);
        assert.ok(j.confirmation_code);
        assert.match(j.url, /^https:\/\/api\.test\/api\/instagram\/deletion\?code=/);
        assert.equal(await mod.store.accountByClinic('c1'), null);
        assert.equal((await mod.store.thread('c1', 'u')).length, 0);
        const bad = await fetch(`${base}/api/instagram/data-deletion`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ signed_request: 'x.y' }) });
        assert.equal(bad.status, 400);
    });

    test('Meta ilovasi sozlanmagan bo\'lsa — ulash 503, holat "mavjud emas"', async () => {
        const { base } = await start({ cfgOverride: null });
        assert.equal((await fetch(`${base}/api/instagram/connect`, { method: 'POST', headers: { authorization: 'Bearer ok' } })).status, 503);
        const st = await (await fetch(`${base}/api/instagram/status`, { headers: { authorization: 'Bearer ok' } })).json() as any;
        assert.equal(st.available, false);
    });

    test('token yangilash: 24 soatdan yosh token tegilmaydi, eskisi uzaytiriladi', async () => {
        const { mod } = await start();
        await mod.store.saveAccount({ clinicId: 'c1', igUserId: 'IG_BIZ', username: 'd', accessToken: 'old', tokenExpiresAt: new Date(Date.now() + 86_400_000) });
        assert.deepEqual(await mod.refreshTokens(), { refreshed: 0, failed: 0 });
        assert.deepEqual(await mod.refreshTokens(Date.now() + 2 * 86_400_000), { refreshed: 1, failed: 0 });
        assert.equal((await mod.store.accountByClinic('c1'))?.accessToken, 'refreshed-token');
    });
});
