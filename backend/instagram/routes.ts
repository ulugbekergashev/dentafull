// ─── Instagram Direct: HTTP yo'llari ─────────────────────────────────────────
//   GET  /api/instagram/status        — ilova: ulanganmi, akkaunt, avto-javob
//   POST /api/instagram/connect       — ilova: Instagram'ga kirish havolasi
//   GET  /api/instagram/callback      — Instagram: egasi ruxsat berdi (ochiq)
//   PUT  /api/instagram/settings      — ilova: avto-javobni yoqish/o'chirish
//   POST /api/instagram/disconnect    — ilova: uzish
//   GET  /api/instagram/webhook       — Meta: manzilni tasdiqlash (ochiq)
//   POST /api/instagram/webhook       — Meta: yangi xabar (ochiq, imzo bilan)
//   POST /api/instagram/deauthorize   — Meta: egasi ilovani olib tashladi (ochiq, imzo bilan)
//   POST /api/instagram/data-deletion — Meta: ma'lumotni o'chirish so'rovi (ochiq, imzo bilan)
//   GET  /api/instagram/deletion      — o'chirish holati sahifasi (ochiq)

import express from 'express';
import { INSTAGRAM_CALLBACK_PATH, INSTAGRAM_SCOPES, INSTAGRAM_WEBHOOK_PATH, type InstagramConfig } from './config';
import type { InstagramGraph } from './graph';
import type { InstagramInbox, WebhookBody } from './inbox';
import { createStateSigner, readSignedRequest, validWebhookSignature } from './signing';
import type { InstagramStore } from './store';

export interface InstagramRouteDeps {
    cfg: InstagramConfig | null;
    store: InstagramStore;
    graph: InstagramGraph | null;
    inbox: InstagramInbox | null;
    stateSecret: string;
    authenticateToken: express.RequestHandler;
    /** Klinika sozlamasini o'zgartirishga ruxsat (yo'q bo'lsa javobni o'zi yuboradi) */
    canEditSettings(req: express.Request, res: express.Response): Promise<boolean>;
    /** So'rov qaysi klinika nomidan (SUPER_ADMIN — ?clinicId bilan) */
    clinicIdOf(req: express.Request): string | null;
    onConnected?(clinicId: string, username: string): Promise<void>;
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/** Instagram'dan qaytgan oyna: natijani ochgan oynaga xabar qiladi va yopiladi */
const resultPage = (ok: boolean, title: string, text: string, appUrl: string, username = '') => `<!doctype html>
<html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} — DentaCRM</title>
<style>body{font-family:system-ui,sans-serif;background:#f5f7fb;margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center}
.card{background:#fff;border-radius:16px;padding:32px;max-width:420px;box-shadow:0 8px 30px rgba(0,0,0,.08);text-align:center}
h1{font-size:22px;margin:0 0 12px;color:${ok ? '#16a34a' : '#dc2626'}}p{color:#475569;line-height:1.5}a{color:#2563eb}</style></head>
<body><div class="card"><h1>${esc(title)}</h1><p>${esc(text)}</p><p><a href="${esc(appUrl)}/settings">DentaCRM'ga qaytish</a></p></div>
<script>try{window.opener&&window.opener.postMessage({type:'IG_CONNECTED',ok:${ok ? 'true' : 'false'},username:${JSON.stringify(username)}},'*');if(window.opener)setTimeout(function(){window.close()},1500)}catch(e){}</script>
</body></html>`;

export const registerInstagramRoutes = (app: express.Express, deps: InstagramRouteDeps) => {
    const { cfg, store, graph, inbox, authenticateToken } = deps;
    const states = createStateSigner(deps.stateSecret);
    const redirectUri = cfg ? `${cfg.publicApiUrl}${INSTAGRAM_CALLBACK_PATH}` : '';
    const notConfigured = (res: express.Response) => res.status(503).json({ error: "Instagram ulanishi hali sozlanmagan (Meta ilovasi)" });

    app.get('/api/instagram/status', authenticateToken, async (req, res) => {
        try {
            const clinicId = deps.clinicIdOf(req);
            if (!clinicId) return res.status(400).json({ error: 'Klinika aniqlanmadi' });
            const acc = await store.accountByClinic(clinicId);
            res.json({
                available: !!cfg,
                connected: !!acc,
                username: acc?.username ?? null,
                autoReply: acc?.autoReply ?? true,
                problem: acc?.problem ?? null,
                tokenExpiresAt: acc?.tokenExpiresAt ?? null,
            });
        } catch (e: any) {
            console.error('[instagram] status:', e?.message);
            res.status(500).json({ error: 'Holatni olib bo\'lmadi' });
        }
    });

    app.post('/api/instagram/connect', authenticateToken, async (req, res) => {
        if (!cfg) return notConfigured(res);
        if (!(await deps.canEditSettings(req, res))) return;
        const clinicId = deps.clinicIdOf(req);
        if (!clinicId) return res.status(400).json({ error: 'Klinika aniqlanmadi' });
        const userId = String((req as any).user?.id ?? (req as any).user?.userId ?? '');
        const q = new URLSearchParams({
            client_id: cfg.appId,
            redirect_uri: redirectUri,
            response_type: 'code',
            scope: INSTAGRAM_SCOPES,
            state: states.sign(clinicId, userId),
        });
        res.json({ url: `${cfg.authUrl}?${q}` });
    });

    app.get(INSTAGRAM_CALLBACK_PATH, async (req, res) => {
        const appUrl = cfg?.appUrl || 'https://dentacrm.uz';
        if (!cfg || !graph) return res.status(503).send(resultPage(false, 'Sozlanmagan', "Instagram ulanishi hali sozlanmagan.", appUrl));
        const state = states.read(String(req.query.state || ''));
        if (!state) return res.status(400).send(resultPage(false, 'Havola eskirgan', "DentaCRM → Sozlamalarga qayting va «Instagram'ni ulash»ni qayta bosing.", appUrl));
        if (req.query.error) return res.send(resultPage(false, 'Ulanmadi', "Ruxsat berilmadi. Qayta urinib ko'ring.", appUrl));
        const code = String(req.query.code || '').replace(/#_$/, '');
        try {
            const long = await graph.exchangeCode(code, redirectUri);
            const me = await graph.me(long.token);
            await store.saveAccount({
                clinicId: state.clinicId,
                igUserId: me.igUserId,
                username: me.username,
                accessToken: long.token,
                tokenExpiresAt: new Date(Date.now() + long.expiresInSec * 1000),
            });
            try {
                await graph.subscribeMessages(long.token);
            } catch (e: any) {
                await store.setProblem(state.clinicId, `Xabarlarga obuna bo'lmadi: ${e?.message}`);
                return res.status(502).send(resultPage(false, 'Qisman ulandi', `@${me.username} ulandi, lekin xabarlarga obuna bo'lmadi: ${e?.message}. Qayta urinib ko'ring.`, appUrl));
            }
            await deps.onConnected?.(state.clinicId, me.username).catch(() => null);
            res.send(resultPage(true, '✓ Instagram ulandi', `@${me.username} — endi Direct xabarlari DentaCRM'ga keladi. Bu oynani yopishingiz mumkin.`, appUrl, me.username));
        } catch (e: any) {
            console.error('[instagram] OAuth:', e?.message);
            res.status(502).send(resultPage(false, 'Ulanmadi', `Instagram javobi: ${String(e?.message || '').slice(0, 200)}. Qayta urinib ko'ring.`, appUrl));
        }
    });

    app.put('/api/instagram/settings', authenticateToken, async (req, res) => {
        if (!(await deps.canEditSettings(req, res))) return;
        const clinicId = deps.clinicIdOf(req);
        if (!clinicId) return res.status(400).json({ error: 'Klinika aniqlanmadi' });
        if (typeof req.body?.autoReply !== 'boolean') return res.status(400).json({ error: 'autoReply (true/false) kerak' });
        await store.setAutoReply(clinicId, req.body.autoReply);
        res.json({ success: true, autoReply: req.body.autoReply });
    });

    app.post('/api/instagram/disconnect', authenticateToken, async (req, res) => {
        if (!(await deps.canEditSettings(req, res))) return;
        const clinicId = deps.clinicIdOf(req);
        if (!clinicId) return res.status(400).json({ error: 'Klinika aniqlanmadi' });
        await store.deleteAccount(clinicId);
        res.json({ success: true });
    });

    app.get(INSTAGRAM_WEBHOOK_PATH, (req, res) => {
        const ok = req.query['hub.mode'] === 'subscribe' && !!cfg?.verifyToken && req.query['hub.verify_token'] === cfg.verifyToken;
        if (!ok) return res.sendStatus(403);
        res.type('text/plain').send(String(req.query['hub.challenge'] ?? ''));
    });

    // Xom tana kerak: imzo aynan Meta yuborgan baytlardan hisoblanadi
    // (server.ts bu yo'lni umumiy express.json() dan chiqarib qo'ygan)
    app.post(INSTAGRAM_WEBHOOK_PATH, express.raw({ type: '*/*', limit: '1mb' }), (req, res) => {
        if (!cfg || !inbox) return res.sendStatus(503);
        const raw: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        if (!validWebhookSignature(raw, req.header('x-hub-signature-256'), cfg.appSecret)) return res.sendStatus(401);
        let body: WebhookBody;
        try {
            body = JSON.parse(raw.toString('utf8'));
        } catch {
            return res.sendStatus(400);
        }
        // Meta tez javob kutadi (aks holda qayta yuboradi) — ishlov javobdan keyin
        res.sendStatus(200);
        inbox.handleWebhook(body).catch(e => console.error('[instagram] webhook:', e?.message));
    });

    const forgetAccount = async (req: express.Request): Promise<string | null> => {
        if (!cfg) return null;
        const data = readSignedRequest(req.body?.signed_request, cfg.appSecret);
        const igUserId = data?.user_id ? String(data.user_id) : '';
        if (!igUserId) return null;
        const clinicId = await store.deleteAccountByIgUser(igUserId);
        if (clinicId) await store.deleteMessagesOfClinic(clinicId);
        return igUserId;
    };

    app.post('/api/instagram/deauthorize', async (req, res) => {
        const id = await forgetAccount(req).catch(() => null);
        res.sendStatus(id ? 200 : 400);
    });

    app.post('/api/instagram/data-deletion', async (req, res) => {
        const id = await forgetAccount(req).catch(() => null);
        if (!id || !cfg) return res.status(400).json({ error: 'signed_request noto\'g\'ri' });
        const code = `ig-${id.slice(-8)}-${Date.now().toString(36)}`;
        res.json({ url: `${cfg.publicApiUrl}/api/instagram/deletion?code=${encodeURIComponent(code)}`, confirmation_code: code });
    });

    app.get('/api/instagram/deletion', (req, res) => {
        const code = String(req.query.code || '').slice(0, 60);
        res.send(resultPage(true, "Ma'lumot o'chirildi", `So'rov ${code ? `(${code}) ` : ''}bajarildi: Instagram ulanishi va Direct yozishmalari DentaCRM'dan o'chirildi.`, cfg?.appUrl || 'https://dentacrm.uz'));
    });
};
