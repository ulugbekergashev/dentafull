// ─── Zernio API mijozi (api.zernio.com/v2) ───────────────────────────────────
// Zernio — Meta tekshiruvidan o'tgan tayyor servis: Instagram xabarlari webhook
// bilan keladi, javob shu API orqali ketadi. O'z Meta ilovamiz kerak emas.

import { randomUUID } from 'crypto';
import { InstagramApiError } from './graph';

const API_BASE = 'https://api.zernio.com/v2';
const REQUEST_TIMEOUT_MS = 15_000;
/** Webhook'ga 5 soniyada javob berish kerak — ism so'rovi undan oldin tugasin */
const LOOKUP_TIMEOUT_MS = 2_500;
const DEFAULT_RETRY_DELAY_MS = 2_000;
/** Inbox shu kodni «ulanish uzilgan» deb biladi va AI'ni bekorga chaqirmaydi */
const DISCONNECTED_CODE = 190;
/** 401 — kalit yaroqsiz yoki akkaunt qayta ulanishi kerak */
const UNAUTHORIZED = 401;

export interface ZernioAccount { id: string; platform: string; profileId: string; username: string | null }
export interface ZernioWebhook { id: string; url: string }

const isTemporary = (status: number | undefined): boolean => status === undefined || status === 429 || status >= 500;

class ZernioError extends InstagramApiError {
    constructor(message: string, readonly status?: number) {
        super(message, status === UNAUTHORIZED ? DISCONNECTED_CODE : status);
    }
}

export const createZernioClient = (
    apiKey: string,
    opts: { fetchFn?: typeof fetch; base?: string; retryDelayMs?: number } = {},
) => {
    const fetchFn = opts.fetchFn ?? fetch;
    const base = opts.base ?? API_BASE;

    const call = async (method: string, path: string, body?: unknown, extra: { idempotencyKey?: string; timeoutMs?: number } = {}): Promise<any> => {
        let res: Response;
        let text: string;
        try {
            res = await fetchFn(base + path, {
                method,
                headers: {
                    authorization: `Bearer ${apiKey}`,
                    accept: 'application/json',
                    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
                    ...(extra.idempotencyKey ? { 'idempotency-key': extra.idempotencyKey } : {}),
                },
                body: body === undefined ? undefined : JSON.stringify(body),
                signal: AbortSignal.timeout(extra.timeoutMs ?? REQUEST_TIMEOUT_MS),
            });
            text = await res.text();
        } catch (e) {
            throw new ZernioError(`Zernio javob bermadi: ${(e as Error).message}`);
        }
        let json: any = null;
        try { json = JSON.parse(text); } catch { /* JSON emas */ }
        if (!res.ok) {
            const message = String(json?.error?.message || json?.error?.code || res.statusText || 'xato').slice(0, 200);
            throw new ZernioError(`Zernio ${res.status}: ${message}`, res.status);
        }
        return json;
    };

    return {
        async accounts(): Promise<ZernioAccount[]> {
            return (await call('GET', '/accounts?limit=100'))?.data ?? [];
        },

        async webhooks(): Promise<ZernioWebhook[]> {
            return (await call('GET', '/webhooks'))?.data ?? [];
        },

        async createWebhook(w: { name: string; url: string; secret: string; events: string[]; profileIds: string[] }): Promise<ZernioWebhook> {
            return call('POST', '/webhooks', w, { idempotencyKey: randomUUID() });
        },

        async deleteWebhook(id: string): Promise<void> {
            await call('DELETE', `/webhooks/${encodeURIComponent(id)}`);
        },

        async participant(conversationId: string): Promise<{ name: string | null; username: string | null }> {
            const c = await call('GET', `/conversations/${encodeURIComponent(conversationId)}`, undefined, { timeoutMs: LOOKUP_TIMEOUT_MS });
            return { name: c?.participantName || null, username: c?.participantUsername || null };
        },

        /**
         * Javob yuborish. Vaqtinchalik xatoda bir marta qayta urinadi: Idempotency-Key bir xil,
         * shuning uchun birinchi urinish aslida yetib borgan bo'lsa ham mijozga ikki xabar ketmaydi.
         */
        async send(accountId: string, participantId: string, message: string): Promise<string | null> {
            const idempotencyKey = randomUUID();
            const attempt = () => call('POST', '/messages', { accountId, conversationId: participantId, message }, { idempotencyKey });
            let sent: any;
            try {
                sent = await attempt();
            } catch (e) {
                if (!isTemporary((e as ZernioError).status)) throw e;
                await new Promise(r => setTimeout(r, opts.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS));
                sent = await attempt();
            }
            return sent?.messageId ? String(sent.messageId) : null;
        },
    };
};

export type ZernioClient = ReturnType<typeof createZernioClient>;
