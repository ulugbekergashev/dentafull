// ─── Imzolar: OAuth holati va Meta signed_request ────────────────────────────

import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

const STATE_TTL_MS = 15 * 60_000;

const sameText = (a: string, b: string): boolean => {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * OAuth "state": qaysi klinika ulanayotgani imzolangan holda Instagram'ga ketadi va
 * qaytib keladi. Imzosiz bo'lsa, begona odam o'z Instagram'ini boshqa klinikaga
 * (yoki aksincha) ulab qo'yishi mumkin edi.
 */
export const createStateSigner = (secret: string) => {
    const key = createHmac('sha256', secret).update('instagram-oauth-state').digest();
    const sign = (body: string) => createHmac('sha256', key).update(body).digest('base64url');
    return {
        sign(clinicId: string, userId: string, now = Date.now()): string {
            const body = Buffer.from(JSON.stringify({ c: clinicId, u: userId, e: now + STATE_TTL_MS, n: randomBytes(6).toString('hex') })).toString('base64url');
            return `${body}.${sign(body)}`;
        },
        read(state: string, now = Date.now()): { clinicId: string; userId: string } | null {
            const [body, sig] = String(state || '').split('.');
            if (!body || !sig || !sameText(sig, sign(body))) return null;
            try {
                const s = JSON.parse(Buffer.from(body, 'base64url').toString());
                if (typeof s.c !== 'string' || typeof s.e !== 'number' || s.e < now) return null;
                return { clinicId: s.c, userId: String(s.u ?? '') };
            } catch {
                return null;
            }
        },
    };
};

/** Webhook imzosi: X-Hub-Signature-256 = "sha256=" + HMAC(app secret, xom tana) */
export const validWebhookSignature = (rawBody: Buffer, header: string | undefined, appSecret: string): boolean => {
    if (!header || !appSecret) return false;
    const expected = `sha256=${createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
    return sameText(String(header), expected);
};

/** Imzolangan so'rov shundan eski bo'lsa — qabul qilinmaydi (ushlab olib qayta yuborishdan himoya) */
const STANDARD_WEBHOOK_MAX_AGE_SEC = 300;

export interface StandardWebhookHeaders { id?: string; timestamp?: string; signature?: string }

/**
 * Standard Webhooks imzosi (Zernio v2): "v1," + base64 HMAC-SHA256("{id}.{vaqt}.{xom tana}").
 * Kalit — "whsec_" dan keyingi base64 baytlar. Sarlavhada bir nechta imzo bo'lishi mumkin.
 */
export const validStandardWebhook = (rawBody: Buffer, h: StandardWebhookHeaders, secret: string, now = Date.now()): boolean => {
    if (!h.id || !h.timestamp || !h.signature || !secret) return false;
    const age = Math.abs(now / 1000 - Number(h.timestamp));
    if (!Number.isFinite(age) || age > STANDARD_WEBHOOK_MAX_AGE_SEC) return false;
    const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
    if (!key.length) return false;
    const expected = `v1,${createHmac('sha256', key).update(`${h.id}.${h.timestamp}.`).update(rawBody).digest('base64')}`;
    return h.signature.split(' ').some(part => sameText(part, expected));
};

/** Meta signed_request (deauthorize, data deletion): "<imzo>.<payload>", ikkalasi base64url */
export const readSignedRequest = (signed: unknown, appSecret: string): Record<string, any> | null => {
    const [sig, payload] = String(signed || '').split('.');
    if (!sig || !payload || !appSecret) return null;
    const expected = createHmac('sha256', appSecret).update(payload).digest('base64url');
    if (!sameText(sig.replace(/=+$/, ''), expected)) return null;
    try {
        const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
        return data && typeof data === 'object' ? data : null;
    } catch {
        return null;
    }
};
