// ─── Instagram Graph API: kichik mijoz ───────────────────────────────────────
// Faqat bizga kerakli chaqiruvlar: OAuth kodini tokenga almashtirish, token
// yangilash, akkaunt ma'lumoti, xabarlarga obuna va Direct'ga javob yozish.

import type { InstagramConfig } from './config';

export class InstagramApiError extends Error {
    constructor(message: string, readonly code?: number) {
        super(message);
    }
}

const TIMEOUT_MS = 20_000;
/** Instagram bitta xabarga 1000 baytgacha ruxsat beradi */
const MAX_MESSAGE_BYTES = 1000;

type Json = Record<string, any>;

const readJson = async (r: Response): Promise<Json> => {
    const j = (await r.json().catch(() => ({}))) as Json;
    if (!r.ok) {
        const err = j.error || {};
        throw new InstagramApiError(String(err.message || j.error_message || `HTTP ${r.status}`), err.code);
    }
    return j;
};

/** Uzun matnni Instagram chegarasiga sig'adigan bo'laklarga — so'z o'rtasidan kesmasdan */
export const splitForInstagram = (text: string, maxBytes = MAX_MESSAGE_BYTES): string[] => {
    const parts: string[] = [];
    let current = '';
    for (const word of text.split(/(\s+)/)) {
        const next = current + word;
        if (Buffer.byteLength(next, 'utf8') <= maxBytes) {
            current = next;
            continue;
        }
        if (current.trim()) parts.push(current.trim());
        current = word.trimStart();
        // Bitta "so'z" chegaradan uzun bo'lsa (havola) — belgilab bo'linadi
        while (Buffer.byteLength(current, 'utf8') > maxBytes) {
            let cut = current.length;
            while (Buffer.byteLength(current.slice(0, cut), 'utf8') > maxBytes) cut--;
            parts.push(current.slice(0, cut));
            current = current.slice(cut);
        }
    }
    if (current.trim()) parts.push(current.trim());
    return parts;
};

export interface LongToken { token: string; expiresInSec: number }
export interface IgProfile { igUserId: string; username: string }

export const createGraph = (cfg: InstagramConfig, fetchFn: typeof fetch = fetch) => {
    const call = async (url: string, init: RequestInit = {}, token?: string): Promise<Json> => {
        const headers: Record<string, string> = { ...(init.headers as Record<string, string> | undefined) };
        if (token) headers.authorization = `Bearer ${token}`;
        return readJson(await fetchFn(url, { ...init, headers, signal: AbortSignal.timeout(TIMEOUT_MS) }));
    };
    const api = (path: string) => `${cfg.graphUrl}/${cfg.graphVersion}${path}`;

    return {
        /** OAuth kodi → qisqa token → 60 kunlik token */
        async exchangeCode(code: string, redirectUri: string): Promise<LongToken> {
            const short = await call(cfg.tokenUrl, {
                method: 'POST',
                body: new URLSearchParams({
                    client_id: cfg.appId,
                    client_secret: cfg.appSecret,
                    grant_type: 'authorization_code',
                    redirect_uri: redirectUri,
                    code,
                }),
            });
            const first = Array.isArray(short.data) ? short.data[0] : short;
            if (!first?.access_token) throw new InstagramApiError('Instagram token bermadi');
            const long = await call(`${cfg.graphUrl}/access_token?${new URLSearchParams({
                grant_type: 'ig_exchange_token',
                client_secret: cfg.appSecret,
                access_token: String(first.access_token),
            })}`);
            return { token: String(long.access_token), expiresInSec: Number(long.expires_in) || 60 * 86_400 };
        },

        /** 60 kunlik tokenni yana 60 kunga uzaytiradi (kamida 24 soatlik token bo'lishi kerak) */
        async refresh(token: string): Promise<LongToken> {
            const j = await call(`${cfg.graphUrl}/refresh_access_token?${new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: token })}`);
            if (!j.access_token) throw new InstagramApiError('Token yangilanmadi');
            return { token: String(j.access_token), expiresInSec: Number(j.expires_in) || 60 * 86_400 };
        },

        /** Webhook'dagi entry.id — professional akkaunt id'si (user_id) */
        async me(token: string): Promise<IgProfile> {
            const j = await call(api('/me?fields=user_id,username'), {}, token);
            return { igUserId: String(j.user_id ?? j.id), username: String(j.username ?? '') };
        },

        async subscribeMessages(token: string): Promise<void> {
            await call(api('/me/subscribed_apps?subscribed_fields=messages'), { method: 'POST' }, token);
        },

        /** Yozgan odamning ismi va username'i — Instagram bermasa bo'sh */
        async profile(token: string, igsid: string): Promise<{ name: string | null; username: string | null }> {
            try {
                const j = await call(api(`/${encodeURIComponent(igsid)}?fields=name,username`), {}, token);
                return { name: j.name ? String(j.name).slice(0, 80) : null, username: j.username ? String(j.username).slice(0, 40) : null };
            } catch {
                return { name: null, username: null };
            }
        },

        /** Direct'ga javob; uzun bo'lsa bir nechta xabar. Har bir qism: matni va Instagram id'si */
        async sendText(token: string, recipientId: string, text: string): Promise<{ text: string; mid: string | null }[]> {
            const sent: { text: string; mid: string | null }[] = [];
            for (const part of splitForInstagram(text)) {
                const j = await call(api('/me/messages'), {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ recipient: { id: recipientId }, message: { text: part } }),
                }, token);
                sent.push({ text: part, mid: j.message_id ? String(j.message_id) : null });
            }
            return sent;
        },
    };
};

export type InstagramGraph = ReturnType<typeof createGraph>;
