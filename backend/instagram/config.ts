// ─── Instagram Direct: sozlama ───────────────────────────────────────────────
// Meta ilovasi (Instagram API with Instagram Login) bitta — hamma klinikalar uchun.
// IG_APP_ID va IG_APP_SECRET qo'yilmaguncha modul o'chiq: tugma ko'rinmaydi,
// webhook "sozlanmagan" deb javob beradi.

export interface InstagramConfig {
    appId: string;
    appSecret: string;
    /** Meta webhook manzilini tasdiqlashda yuboradigan so'z (Meta sozlamasidagi bilan bir xil) */
    verifyToken: string;
    /** Backend'ning ochiq manzili: OAuth qaytish va webhook shu yerga keladi */
    publicApiUrl: string;
    /** Ulanib bo'lgach foydalanuvchi qaytadigan sahifa */
    appUrl: string;
    authUrl: string;
    tokenUrl: string;
    graphUrl: string;
    graphVersion: string;
}

const trimSlash = (s: string) => s.replace(/\/+$/, '');

/**
 * Backend'ning ochiq manzili (webhook va OAuth shu yerga keladi).
 * Railway o'zi RAILWAY_PUBLIC_DOMAIN beradi — alohida o'zgaruvchi yozish shart emas.
 * Meta'ga yozilgan manzil bilan bir xil bo'lishi shart, shuning uchun Railway domeni
 * PUBLIC_API_BASE_URL'dan oldin (u eski/boshqa domenga qo'yilgan bo'lishi mumkin).
 */
export const readPublicApiUrl = (env: NodeJS.ProcessEnv = process.env): string => {
    const railway = env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : '';
    return trimSlash(String(env.IG_PUBLIC_API_URL || railway || env.PUBLIC_API_BASE_URL || '').trim());
};

export const readInstagramConfig = (env: NodeJS.ProcessEnv = process.env): InstagramConfig | null => {
    const appId = String(env.IG_APP_ID || '').trim();
    const appSecret = String(env.IG_APP_SECRET || '').trim();
    const publicApiUrl = readPublicApiUrl(env);
    if (!appId || !appSecret || !publicApiUrl) return null;
    return {
        appId,
        appSecret,
        verifyToken: String(env.IG_VERIFY_TOKEN || '').trim(),
        publicApiUrl,
        appUrl: trimSlash(String(env.IG_APP_URL || 'https://dentacrm.uz').trim()),
        authUrl: env.IG_AUTH_URL || 'https://www.instagram.com/oauth/authorize',
        tokenUrl: env.IG_TOKEN_URL || 'https://api.instagram.com/oauth/access_token',
        graphUrl: trimSlash(env.IG_GRAPH_URL || 'https://graph.instagram.com'),
        graphVersion: env.IG_GRAPH_VERSION || 'v25.0',
    };
};

/** Instagram'dan so'raladigan ruxsatlar: profil va Direct xabarlari */
export const INSTAGRAM_SCOPES = 'instagram_business_basic,instagram_business_manage_messages';

export const INSTAGRAM_WEBHOOK_PATH = '/api/instagram/webhook';
export const INSTAGRAM_CALLBACK_PATH = '/api/instagram/callback';
/** Zernio xabarlari (DentaCRM'ning o'z Instagram'i) shu yerga keladi */
export const ZERNIO_WEBHOOK_PATH = '/api/instagram/zernio';
