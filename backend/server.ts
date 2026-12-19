// PREVENT SERVER CRASH ON STARTUP
process.on('uncaughtException', (err) => {
    console.error('🔥 UNCAUGHT EXCEPTION:', err);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('🔥 UNHANDLED REJECTION:', reason);
});

import express from 'express';
const app = express();
// Yo'llar katta-kichik harfni farqlaydi: aks holda /API/ai/ask marshrutga yetib borib,
// originalUrl bo'yicha qilinadigan rol/filial tekshiruvlarini chetlab o'tardi.
app.set('case sensitive routing', true);
const PORT = process.env.PORT || 3001;

// IMMEDIATE HEALTH CHECK
//
// Qaysi build ishlab turganini ko'rsatadi. Buni bilishning imkoni yo'q edi
// va bu real muammo tug'dirdi: frontend (Vercel) bir daqiqada chiqadi,
// backend (Railway) esa bir necha daqiqa quradi. Oradagi vaqtda yangi
// interfeys eski server bilan gaplashadi va tuzatilgan xato hali ham
// takrorlanaveradi — sabab esa noma'lum bo'lib qoladi.
//
// RAILWAY_GIT_COMMIT_SHA ni Railway o'zi beradi; mahalliyda bo'sh bo'ladi.
const BUILD_SHA = (process.env.RAILWAY_GIT_COMMIT_SHA || 'local').slice(0, 7);
const BOOTED_AT = new Date().toISOString();

app.get('/health', (req, res) => res.status(200).json({
    status: 'OK',
    version: 'v1.0.2',
    build: BUILD_SHA,
    bootedAt: BOOTED_AT,
}));
app.get('/test-fb', (req, res) => res.status(200).send('FB-TEST-OK'));
app.get('/', (req, res) => res.status(200).send('Dental CRM Backend is UP! - v1.0.2'));

// Google Edge TTS Proxy Endpoint
app.get('/api/tts', async (req: any, res: any) => {
    try {
        const { text, lang } = req.query;
        if (!text) {
            return res.status(400).send('Text is required');
        }
        
        let voice = 'uz-UZ-MadinaNeural'; // Default
        const cleanLang = String(lang || 'uz').toLowerCase();
        if (cleanLang === 'ru') {
            voice = 'ru-RU-SvetlanaNeural';
        } else if (cleanLang === 'en') {
            voice = 'en-US-AriaNeural';
        }
        
        console.log(`[TTS] Synthesizing "${text.substring(0, 30)}..." using voice=${voice}`);
        
        const { EdgeTTS } = require('@andresaya/edge-tts');
        const tts = new EdgeTTS();
        await tts.synthesize(text, voice);
        const buffer = tts.toBuffer();
        
        res.set({
            'Content-Type': 'audio/mpeg',
            'Content-Length': buffer.length
        });
        res.send(buffer);
    } catch (err: any) {
        console.error('[TTS] proxy error:', err.message);
        res.status(500).send('TTS failed');
    }
});

// Load everything else
const nodeCron = require('node-cron');

/**
 * Rejalashtirilgan vazifalar o'chirilganmi.
 *
 * NEGA KERAK: bu server mahalliy mashinada ishga tushirilganda ham
 * cron'lar yonadi va ular HAQIQIY klinikalarga Telegram xabar yuboradi
 * — kunlik xulosa, anomaliya signali, bemorlarga eslatma. Mahalliy
 * `.env` esa production bazasiga qarab turadi, ya'ni dasturchi
 * kompyuterida server ko'targanining o'zi mijozlarga xabar
 * jo'natilishiga olib keladi.
 *
 * `DISABLE_CRON=1` — sinov va ishlab chiqish uchun. Productionda
 * o'rnatilmaydi, ya'ni hech narsa o'zgarmaydi.
 */
const CRON_DISABLED = process.env.DISABLE_CRON === '1';

const cron = {
    schedule: (expr: string, fn: any, opts?: any) => {
        if (CRON_DISABLED) return { stop: () => {} };
        return nodeCron.schedule(expr, fn, opts);
    },
};

if (CRON_DISABLED) {
    console.log('⏸️  DISABLE_CRON=1 — rejalashtirilgan vazifalar ishga tushmaydi.');
}
const { botManager } = require('./botManager');
const { smsService, normalizeUzPhone } = require('./smsService');
const dhp = require('./dhp');
import { makePermChecker, PermChecker } from './permissions';
import { pinClinicFields, clinicRecordForbids, createPrismaGuardDb } from './shared/clinicGuard';
const notif = require('./notifications');
const doctorAlerts = require('./doctorAlerts');
const { saveDemoRequest, earlierApplications } = require('./demoRequests');
const { cleanCancelReason, planLeadTransfer } = require('./leadRules');
const { createLeadSignals, cleanTrack } = require('./leadSignals');
const cors = require('cors');
const axios = require('axios');
const { prisma } = require('./db');
// O'zgarishlar jurnali: har bir qo'shish/o'zgartirish/o'chirish kim tomonidan qilinganini yozadi
const { installAuditMiddleware, runWithActor, runWithoutActor, auditLogin, pruneAuditLog } = require('./audit');
installAuditMiddleware();
// Diagnostika qaydlari: kira olmagan login, ketmagan avtomatik xabar, server xatolari
const { diag } = require('./diag');
// Telegram ulanishlarini bekor qilish (hisob paroli yoki holati o'zgarganda)
const { revokeSupportLinks } = require('./support/identity');
const { isSupportBotToken, SUPPORT_TOKEN_REUSED } = require('./support/reservedToken');

// Diagnostika qaydlariga tezlik chegarasi: bir xil kalit uchun `everyMs` ichida bitta yozuv.
// Baza ishdan chiqqanda har muvaffaqiyatsiz so'rov yana bir yozuv urinishi bo'lib, vaziyatni
// yomonlashtirmasligi uchun; hujum paytida haqiqiy qaydlar siqib chiqarilmasligi uchun ham.
const diagThrottle = new Map<string, number>();
const diagDue = (key: string, everyMs: number): boolean => {
    const now = Date.now();
    if ((diagThrottle.get(key) || 0) + everyMs > now) return false;
    if (diagThrottle.size > 2000) diagThrottle.clear();
    diagThrottle.set(key, now);
    return true;
};
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v2: cloudinary } = require('cloudinary');
const { CloudinaryStorage } = require('multer-storage-cloudinary');

// Configure Cloudinary
cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
});

// Configure Multer
// Configure Multer with structured folder hierarchy for multi-tenant safety
const storage = new CloudinaryStorage({
    cloudinary: cloudinary,
    params: async (req: any, file: any) => {
        // Multi-tenant xavfsizlik: oddiy rol uchun clinicId tokendan olinadi.
        // (authenticateToken multer'dan oldin ishlaydi, shu sababli req.user mavjud.)
        const user = req.user;
        const clinicId = (user && user.role !== 'SUPER_ADMIN' && user.clinicId)
            ? user.clinicId
            : (req.query?.clinicId || req.body?.clinicId || 'general');
        const patientId = req.query?.patientId || req.body?.patientId || 'unknown';
        return {
            folder: `denta7/clinics/${clinicId}/patients/${patientId}`,
            allowed_formats: ['jpg', 'jpeg', 'png', 'webp'],
            public_id: `${Date.now()}-${Math.round(Math.random() * 1E9)}`
        };
    }
});

const upload = multer({ storage: storage });

/**
 * Ovoz yozuvlari uchun alohida multer — XOTIRADA.
 *
 * Rasm yuklagichdan ataylab ajratilgan: u Cloudinary'ga saqlaydi. Ovoz esa
 * hech qayerga saqlanmasligi kerak. Shifokor mikrofonga gapirganda yozuvda
 * bemor ismi, tashxis va summa bo'lishi mumkin — bu tibbiy ma'lumot. U
 * faqat matnga aylantirish uchun bir marta o'tadi va darhol yo'qoladi:
 * diskda ham, bulutda ham, jurnalda ham izi qolmaydi.
 *
 * Chegara 10 MB — bir daqiqalik nutq odatda 1 MB atrofida bo'ladi.
 */
const audioUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 },
});
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
    console.error('🔥 KRITIK: JWT_SECRET muhit o\'zgaruvchisi o\'rnatilmagan! Server xavfsiz ishlay olmaydi.');
    process.exit(1);
}

// Token amal qilish muddati va "sirpanuvchi" yangilanish chegarasi.
// Faol foydalanuvchining tokeni muddati yaqinlashganda jimgina yangilanadi,
// shuning uchun har kuni ishlaydigan xodim hech qachon tizimdan chiqib qolmaydi.
// 30 kun tegilmagan sessiya esa o'z-o'zidan kuchini yo'qotadi.
const TOKEN_TTL = '30d';
const TOKEN_RENEW_THRESHOLD_SEC = 7 * 24 * 60 * 60; // 7 kun

// Tashqi hamkorlarga (yuboraman va h.k.) beriladigan endpoint manzilini yasash uchun.
// Railway'da PUBLIC_API_BASE_URL ni o'rnatib qo'yish kerak.
const PUBLIC_API_BASE_URL = (process.env.PUBLIC_API_BASE_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');


// Standard CORS Middleware
const corsOptions = {
    origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
        const allowedOrigins = [
            'http://localhost:5173',
            'http://localhost:3000',
            'http://localhost:3005',
            'https://dentafull-production.up.railway.app',
            'https://dentafull.vercel.app',
            'https://dentacrm.uz',
            'http://dentacrm.uz',
            'https://www.dentacrm.uz',
            'http://www.dentacrm.uz'
        ];
        
        // Allow requests with no origin (like mobile apps or curl)
        if (!origin) return callback(null, true);
        
        if (allowedOrigins.includes(origin) || origin.endsWith('.dentacrm.uz')) {
            callback(null, true);
        } else {
            console.warn('⚠️ CORS Blocked Origin:', origin);
            callback(new Error('Not allowed by CORS'));
        }
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    // X-Branch-Id — sarlavhada tanlangan filial (api.ts har so'rovga qo'shadi).
    // Bu ro'yxatda bo'lmasa brauzer preflight'da BARCHA so'rovlarni bloklaydi.
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin', 'X-Branch-Id'],
    // Brauzer yangilangan tokenni o'qiy olishi uchun sarlavha ochiq bo'lishi shart
    exposedHeaders: ['X-Refreshed-Token'],
    credentials: true,
    optionsSuccessStatus: 200
};

app.use(cors(corsOptions));
// Pre-flight handling is integrated into app.use(cors())

// Bemorlarni Excel'dan yuklash bir so'rovda yuzlab qator yuboradi — standart
// 100 KB chegarasiga sig'maydi. Shu yo'l uchun chegara kattaroq, lekin katta
// so'rov faqat token tekshirilgandan KEYIN o'qiladi (yo'lning o'zida, pastda):
// aks holda istalgan odam serverni 2 MB lik JSON bilan band qila olardi.
const PATIENT_IMPORT_PATH = '/api/patients/import';
const jsonBody = express.json();
const jsonBodyLarge = express.json({ limit: '2mb' });
// /api/payme — Payme serveri "text/json" yuboradi va buzilgan JSON'ga ham JSON-RPC
// xatosi bilan javob kutadi: tanani payme/routes.ts o'zi o'qiydi.
// Express yo'llari katta-kichik harf va oxirgi "/" ga qaramaydi — bu tekshiruv ham shunday.
const PAYME_RPC_PATH = /^\/api\/payme\/?$/i;
// /api/instagram/webhook — Meta imzosi xom tanadan hisoblanadi: tanani instagram/routes.ts o'zi o'qiydi.
const INSTAGRAM_WEBHOOK_RE = /^\/api\/instagram\/webhook\/?$/i;
app.use((req, res, next) => (req.path === PATIENT_IMPORT_PATH || PAYME_RPC_PATH.test(req.path) || INSTAGRAM_WEBHOOK_RE.test(req.path) ? next() : jsonBody(req, res, next)));
// Tashqi lid manbalari ko'pincha oddiy forma (x-www-form-urlencoded) yuboradi —
// JSON'dan tashqari uni ham qabul qilamiz.
app.use(express.urlencoded({ extended: true }));
app.use('/uploads', express.static('uploads'));

app.get('/', (req, res) => {
    res.send('Dental CRM Backend is running!');
});


// ─── "Tizimdan chiqarib yubordi" hodisalari ──────────────────────────────────
// Mijoz "kiraman-u, darrov chiqarib yuboradi" desa, sababini ko'rish uchun (2026-11-17,
// jamoliddin_dentist PWA'da 4 daqiqa ichida 14 marta kirgan). 401 ilovani login sahifasiga
// qaytaradi, shuning uchun har birining sababi DiagEvent'ga yoziladi: kind 'session_rejected'
// (server ko'rgani) va 'session_end' (ilova yuborgan hisobot, /api/session-ended).
// Bemor ma'lumoti yozilmaydi: faqat sabab, so'rov yo'li (id'larsiz), rol, brauzer turi.
const SESSION_DIAG_EVERY_MS = 60 * 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** So'rov yo'li id'larsiz: /api/patients/3f2a…/visits → /api/patients/:id/visits */
const routeShape = (url: string): string => String(url || '').split('?')[0]
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, ':id')
    .replace(/\/\d+(?=\/|$)/g, '/:n')
    .slice(0, 120);
const noteSessionRejected = (req: any, reason: 'no_token' | 'expired' | 'invalid', token?: string) => {
    try {
        // Muddati o'tgan tokenning imzosi tekshirilgan — klinikasiga ishonsa bo'ladi.
        // Imzosi xato tokenning ichidagiga ishonib bo'lmaydi: umumiy qatorga yoziladi.
        const claims: any = reason === 'expired' && token ? jwt.decode(token) : null;
        const clinicId = typeof claims?.clinicId === 'string' && UUID_RE.test(claims.clinicId) ? claims.clinicId : null;
        const path = routeShape(req.originalUrl);
        if (!diagDue(`session-rejected:${reason}:${clinicId}:${path}`, SESSION_DIAG_EVERY_MS)) return;
        const text = { no_token: "So'rov tokensiz keldi", expired: "Tokenning muddati o'tgan", invalid: "Token imzosi xato (boshqa server yoki buzilgan)" }[reason];
        void diag.recordDaily({
            clinicId,
            kind: 'session_rejected',
            subject: reason,
            message: `${text}: ${req.method} ${path}`,
            meta: { role: claims?.role || null, ua: String(req.headers['user-agent'] || '').slice(0, 200) },
        });
    } catch { /* qayd — ikkilamchi */ }
};

const authenticateToken = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    const isDev = process.env.NODE_ENV === 'development';

    if (!token) {
        noteSessionRejected(req, 'no_token');
        return res.status(401).json({ error: 'Token topilmadi (Unauthorized)' });
    }

    jwt.verify(token, JWT_SECRET, (err: any, user: any) => {
        if (err) {
            if (isDev) console.log('❌ Token verification failed:', err.message);
            noteSessionRejected(req, err?.name === 'TokenExpiredError' ? 'expired' : 'invalid', token);
            // 401 (403 emas): token muddati tugagan yoki yaroqsiz — bu autentifikatsiya
            // muammosi, ruxsat muammosi emas. Frontend 401'da sessiyani tozalab,
            // login sahifasiga qaytaradi. 403 faqat rol tekshiruvi uchun qoladi.
            return res.status(401).json({ error: 'Token yaroqsiz yoki muddati tugagan' });
        }
        (req as any).user = user;

        // Sirpanuvchi yangilanish: muddati tugashiga TOKEN_RENEW_THRESHOLD_SEC dan kam
        // qolgan bo'lsa, yangi token generatsiya qilib javob sarlavhasida qaytaramiz.
        // Frontend uni saqlab qo'yadi; foydalanuvchi hech narsani sezmaydi.
        // Xatolik bo'lsa ham so'rov normal davom etadi — bu qo'shimcha, majburiy emas.
        try {
            const secondsLeft = (user?.exp ?? 0) - Math.floor(Date.now() / 1000);
            if (secondsLeft > 0 && secondsLeft < TOKEN_RENEW_THRESHOLD_SEC) {
                const { iat, exp, nbf, ...payload } = user;
                res.setHeader('X-Refreshed-Token', jwt.sign(payload, JWT_SECRET, { expiresIn: TOKEN_TTL }));
            }
        } catch (renewError) {
            console.warn('Token yangilashda xatolik (so\'rov davom etadi):', renewError);
        }

        // So'rov ichidagi barcha bazaga yozish shu xodim nomidan jurnalga tushadi (backend/audit.ts)
        const proceed = () => runWithActor(user, () => next());
        // Tekshiruvlar tugagach proceed() alohida chaqiriladi: marshrut ichidagi xato
        // bu yerdagi catch'ga tushib, ikkinchi javob yuborishga urinmasligi uchun.
        const guard = async (): Promise<boolean> => {
            // Multi-tenant himoya: oddiy rol so'rovidagi clinicId (body va ?clinicId=) o'z klinikasiga
            // tenglashtiriladi, boshqa klinika yozuviga id/patientId bo'yicha tegish rad etiladi.
            const foreignClinic = await enforceClinicBoundary(req, user);
            if (foreignClinic) { res.status(403).json({ error: foreignClinic }); return false; }
            // Chiqarilgan sotuvchi: token hali amal qilsa ham darrov tizimdan chiqadi
            if (user?.role === 'SALES_AGENT') {
                const agent = await prisma.salesAgent.findUnique({ where: { id: String(user.salesAgentId || '') }, select: { status: true } });
                if (agent?.status !== 'Active') { res.status(401).json({ error: 'Sotuvchi hisobi bloklangan' }); return false; }
            }
            // Filialga bog'langan resepshn: filial har so'rovda bazadan olinadi (token emas) —
            // egasi xodimni boshqa filialga o'tkazsa, darhol kuchga kiradi.
            if (user?.role === 'RECEPTIONIST' && user?.receptionistId) {
                const lockError = await applyBranchLock(req, user);
                if (lockError) { res.status(lockError.status).json({ error: lockError.error }); return false; }
                const forbidden = branchLockForbids(req);
                if (forbidden) { res.status(403).json({ error: forbidden }); return false; }
                const foreign = await branchRecordForbids(req);
                if (foreign) { res.status(403).json({ error: foreign }); return false; }
            }
            return true;
        };
        guard().then((ok) => { if (ok) proceed(); }, (guardError) => {
            console.error("So'rov ruxsatini tekshirishda xato:", guardError);
            if (!res.headersSent) res.status(500).json({ error: "Ruxsatni tekshirib bo'lmadi" });
        });
    });
};

// ─── Klinika chegarasi (backend/shared/clinicGuard.ts) ──────────────────────
const clinicGuardDb = createPrismaGuardDb(prisma, require('@prisma/client').Prisma.dmmf.datamodel.models);
/**
 * Oddiy xodim so'rovidagi clinicId tokendagi klinikaga almashtiriladi va boshqa klinika
 * yozuviga (id yoki patientId bo'yicha) tegish rad etiladi. SUPER_ADMIN mustasno.
 */
const enforceClinicBoundary = async (req: express.Request, user: any): Promise<string | null> => {
    const pinned = pinClinicFields(user, req.body, req.query);
    if (pinned.body) req.body = pinned.body;
    // Express 5'da req.query har murojaatda qayta o'qiladigan getter — tuzatilgan nusxa
    // so'rovning o'z xususiyati qilib qo'yiladi.
    if (pinned.query) Object.defineProperty(req, 'query', { value: pinned.query, writable: true, configurable: true, enumerable: true });
    return clinicRecordForbids(user, branchGuardPath(req), req.query, req.body, clinicGuardDb);
};

// Ilova sessiyani yopishdan oldin yuboradigan hisobot (services/sessionReport.ts).
// Token ixtiyoriy va muddati o'tgan bo'lishi mumkin: imzosi to'g'ri bo'lsa — klinika aniq.
// Token umuman bo'lmasa ilova oxirgi ma'lum klinika id'sini yuboradi — u tekshirilmagan
// deb belgilanadi. Hech qachon xato qaytarmaydi.
const SESSION_END_REASONS = ['no_token', 'rejected', 'weak_storage'];
const SESSION_END_PLACES = ['local', 'session', 'memory', 'none'];
const SESSION_END_MAX_PER_MINUTE = 120;
let sessionEndWindow = { minute: 0, count: 0 };
app.post('/api/session-ended', (req: any, res: any) => {
    res.status(204).end();
    try {
        const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim();
        if (!diagDue(`session-end:${ip}`, 3000)) return;
        const minute = Math.floor(Date.now() / 60000);
        sessionEndWindow = sessionEndWindow.minute === minute ? { minute, count: sessionEndWindow.count + 1 } : { minute, count: 1 };
        if (sessionEndWindow.count > SESSION_END_MAX_PER_MINUTE) return;
        const b = req.body && typeof req.body === 'object' ? req.body : {};
        let claims: any = null;
        try {
            const token = String(req.headers['authorization'] || '').split(' ')[1];
            if (token) claims = jwt.verify(token, JWT_SECRET, { ignoreExpiration: true });
        } catch { /* imzosi xato token — klinikasiga ishonilmaydi */ }
        const verified = typeof claims?.clinicId === 'string' && UUID_RE.test(claims.clinicId);
        const hint = typeof b.clinicId === 'string' && UUID_RE.test(b.clinicId) ? b.clinicId : null;
        const reason = SESSION_END_REASONS.includes(b.reason) ? b.reason : 'rejected';
        const num = (v: any) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : null);
        // Har hisobot alohida qator: tafsilotlar (PWA, token qayerda edi) har safar boshqacha bo'lishi mumkin
        void diag.record({
            clinicId: verified ? claims.clinicId : hint,
            kind: 'session_end',
            subject: reason,
            message: ({
                no_token: "Ilova so'rovni tokensiz yubordi va tizimdan chiqardi",
                rejected: 'Server tokenni rad etdi, ilova tizimdan chiqardi',
                weak_storage: "Kirish ma'lumoti brauzerga doimiy saqlanmadi: sahifa yangilansa yana login so'raladi",
            } as Record<string, string>)[reason],
            meta: {
                verified,
                role: (verified ? claims.role : null) || (typeof b.role === 'string' ? b.role.slice(0, 30) : null),
                status: num(b.status),
                path: routeShape(String(b.path || '')),
                place: SESSION_END_PLACES.includes(b.place) ? b.place : null,
                standalone: b.standalone === true,
                secSinceLogin: num(b.secSinceLogin),
                build: typeof b.build === 'string' ? b.build.slice(0, 40) : null,
                ua: String(req.headers['user-agent'] || '').slice(0, 200),
            },
        });
    } catch { /* qayd — ikkilamchi */ }
});

// ─── Xavfsizlik yordamchilari (multi-tenant izolyatsiya) ──────────────────────
// Klinikaga bog'liq endpointlar uchun "samarali clinicId"ni aniqlaydi.
// Oddiy rollar: clinicId tokendan olinadi (mijoz yuborgan qiymat e'tiborga olinmaydi).
// SUPER_ADMIN: mijoz yuborgan clinicId'ga ishonadi (u barcha klinikalarni boshqaradi).
const getScopedClinicId = (req: any): string | null => {
    const u = (req as any).user;
    if (u?.role === 'SUPER_ADMIN') {
        return (req.query?.clinicId || req.body?.clinicId || null) as string | null;
    }
    return (u?.clinicId || null) as string | null;
};

// AI klinika profili keshini bekor qiladi (ai/context.ts): AI shifokorlar
// ro'yxatini va xizmat narxlarini 30 daqiqa keshda ushlaydi, ya'ni yangi
// shifokor qo'shilgandan keyin u AI uchun yarim soat "mavjud emas" bo'lib
// turardi.
//
// Ataylab middleware, har bir endpointga qo'lda qo'shish emas: oltita joyni
// yangilash o'rniga bitta joy, va ettinchi endpoint qo'shilganda uni unutib
// qo'yish mumkin emas.
//
// `finish` da ishlaydi, kirishda emas: shu paytgacha authenticateToken
// req.user ni to'ldirgan bo'ladi va yozuv haqiqatan saqlangani ma'lum bo'ladi.
const { invalidateClinicContext } = require('./ai/context');

app.use((req: any, res: any, next: any) => {
    if (req.method === 'GET' || !/^\/api\/(doctors|services)/.test(req.path)) return next();
    res.on('finish', () => {
        if (res.statusCode >= 400) return;
        const cid = getScopedClinicId(req);
        if (cid) invalidateClinicContext(cid);
    });
    next();
});

// Server xatolari diagnostika qaydiga tushadi (kuniga bitta qator, soni bilan).
// Endpointlarning ko'pi xatoni o'zi ushlab 500 qaytaradi va umumiy xato
// ishlovchisiga yetib bormaydi — shuning uchun javob holatiga qaraladi.
// Mijoz "saqlanmayapti" deb yozganda yordam boti shu yerdan ko'radi: xato
// haqiqatan serverda bo'lganmi va qaysi amalda.
// AI endpointlari bundan mustasno — ular AiLog'ga yoziladi (provayder band bo'lsa ham 5xx beradi).
app.use((req: any, res: any, next: any) => {
    if (!req.path.startsWith('/api/') || req.path.startsWith('/api/ai/')) return next();
    res.on('finish', () => {
        // 503 — "xizmat yoqilmagan" (AI kaliti yo'q, yordam boti o'chiq): xato emas
        if (res.statusCode < 500 || res.statusCode === 503) return;
        if (!diagDue(`5xx:${req.method} ${req.route?.path || req.path}`, 30_000)) return;
        void diag.recordDaily({
            clinicId: req.user?.clinicId || null,
            kind: 'server_error',
            subject: `${req.method} ${req.route?.path || req.path}`,
            message: `Server xatosi (${res.statusCode})`,
        });
    });
    next();
});

// Xodim paroli o'zgartirilsa, xodim o'chirilsa yoki faolsizlantirilsa — uning yordam botidagi
// ulanishi ham uziladi. Ulanish ilgari abadiy qolardi: ishdan ketgan xodim botdan klinika
// ma'lumotini ko'rishda davom etardi. Endpointlarning o'zi o'zgarmaydi: javob yuborilgach ishlaydi.
const STAFF_PATH_ROLE: Record<string, string> = { doctors: 'DOCTOR', receptionists: 'RECEPTIONIST', 'lab-technicians': 'LAB_TECHNICIAN' };
app.use((req: any, res: any, next: any) => {
    if (req.method !== 'PUT' && req.method !== 'DELETE') return next();
    const m = /^\/api\/(doctors|receptionists|lab-technicians)\/([^/]+)$/.exec(req.path);
    if (!m) return next();
    res.on('finish', () => {
        if (res.statusCode >= 400) return;
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const deactivated = req.method === 'DELETE' || (body.status !== undefined && body.status !== 'Active');
        const passwordChanged = typeof body.password === 'string' && body.password.trim() !== '';
        if (deactivated || passwordChanged) revokeSupportAccess(null, STAFF_PATH_ROLE[m[1]], m[2]);
    });
    next();
});

// ─── Filiallar ───────────────────────────────────────────────────────────────
// Yozuv qaysi filialga tegishli ekanini aniqlaydi. Mijoz filialni ikki yo'l
// bilan yuboradi: body.branchId (aniq tanlov) yoki X-Branch-Id sarlavhasi
// (hozir tanlangan filial — api.ts har so'rovga qo'shadi).
// Sarlavha usuli ataylab: yaratish nuqtalari ko'p (kalendar, bemor kartasi,
// kassa, AI), har birini alohida o'zgartirish o'rniga bitta joyda hal qilinadi.
//
// Filial klinikaga tegishli va o'chirilmagan bo'lishi shart — aks holda null.
// Begona klinika filialiga yozuv biriktirib bo'lmaydi.
const resolveBranchId = async (req: any, clinicId: string | null): Promise<string | null> => {
    // Filialga bog'langan xodim boshqa filialga yoza olmaydi (applyBranchLock)
    if (req.branchLock) return req.branchLock;
    // Mijoz body'da branchId ni ATAYLAB yuborgan bo'lsa — hatto bo'sh qiymat
    // bo'lsa ham — o'sha hal qiladi. Aks holda sarlavhadagi tanlov ishlatiladi.
    // Busiz "Filialsiz" deb tanlangan yangi bemor baribir sarlavhadagi
    // filialga tushib qolardi.
    const explicit = req.body && Object.prototype.hasOwnProperty.call(req.body, 'branchId');
    const raw = explicit ? req.body.branchId : (req.headers?.['x-branch-id'] ?? null);
    if (!raw || !clinicId) return null;
    const branch = await prisma.branch.findFirst({
        where: { id: String(raw), clinicId, status: 'Active' },
        select: { id: true },
    });
    return branch?.id ?? null;
};

/**
 * Filialga bog'langan resepshn (Receptionist.branchId). Ilgari filial faqat
 * ekrandagi tanlov edi: resepshn tanlagichni "Butun klinika"ga o'tkazib, boshqa
 * filialning qabullari, kassasi va bemorlarini ko'rardi, server esa so'ralgan
 * hamma narsani berardi. Endi cheklov serverda:
 *   - req.branchLock — ro'yxatlar (branchListScope) shu filial bilan toraytiriladi;
 *   - X-Branch-Id sarlavhasi va body.branchId majburan shu filialga tenglanadi,
 *     ya'ni yangi bemor/qabul/to'lov/xarajat/lid faqat o'z filialiga yoziladi.
 * Filial o'chirilgan yoki begona bo'lsa — so'rov 403 bilan to'xtaydi (cheklov ochilib ketmaydi).
 */
const applyBranchLock = async (req: any, user: any): Promise<{ status: number; error: string } | null> => {
    const rec = await prisma.receptionist.findUnique({
        where: { id: String(user.receptionistId) },
        select: { branchId: true, branch: { select: { status: true, clinicId: true } } },
    });
    if (!rec) return { status: 401, error: 'Xodim topilmadi' };
    if (!rec.branchId) return null; // filialga bog'lanmagan — barcha filiallar
    // Bog'langan filial yaroqsiz (o'chirilgan/begona) — cheklovni olib tashlamaymiz, yopamiz:
    // aks holda resepshn jimgina butun klinikani ko'radigan bo'lib qolardi.
    if (rec.branch?.status !== 'Active' || rec.branch.clinicId !== user.clinicId) {
        return { status: 403, error: "Biriktirilgan filial topilmadi — klinika egasiga murojaat qiling" };
    }
    const lock = rec.branchId;
    req.branchLock = lock;
    req.headers['x-branch-id'] = lock;
    if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        && Object.prototype.hasOwnProperty.call(req.body, 'branchId')) {
        // Yaratishda — o'z filiali; tahrirlashda filial umuman o'zgarmaydi (aks holda
        // boshqa filial bemori/to'lovini id bo'yicha o'z filialiga tortib olish mumkin edi)
        if (req.method === 'POST') req.body.branchId = lock;
        else delete req.body.branchId;
    }
    return null;
};

/**
 * Bog'langan resepshnga yopiq so'rovlar (null — ruxsat). Bu joylar filialni hali
 * bilmaydi yoki cheklovdan chiqish yo'li bo'ladi:
 *   - xodim qo'shish/tahrirlash: filialsiz shifokor/resepshn akkaunti yaratib yoki
 *     hamkasb parolini almashtirib, uning nomidan butun klinikani ko'rish mumkin edi;
 *   - DentaAI: vositalari butun klinika bo'yicha qidiradi;
 *   - ommaviy xabarlar: auditoriya butun klinika bemorlaridan yig'iladi.
 */
/**
 * So'rov yo'li Express marshrutni qaysi yo'l bilan moslagan bo'lsa, xuddi shu (req.path parseurl orqali):
 * originalUrl'ga tayanilsa, "GET http://host/api/..." ko'rinishidagi so'rov regexdan o'tib ketardi.
 */
const branchGuardPath = (req: any): string => String((req.baseUrl || '') + (req.path || ''));

const branchLockForbids = (req: any): string | null => {
    const path = branchGuardPath(req).toLowerCase();
    if (/^\/api\/(doctors|receptionists|lab-technicians)(\/|$)/.test(path) && req.method !== 'GET') {
        return "Xodimlarni faqat klinika egasi qo'shadi va tahrirlaydi";
    }
    if (/^\/api\/ai(\/|$)/.test(path) && !/^\/api\/ai\/status\/?$/.test(path)) {
        return 'DentaAI filialga biriktirilgan xodimga hozircha yopiq';
    }
    if (/^\/api\/messages(\/|$)/.test(path)) {
        return 'Ommaviy xabarlar filialga biriktirilgan xodimga yopiq';
    }
    return null;
};

/**
 * Ro'yxat so'rovlari uchun shart: bog'langan xodimga faqat o'z filiali yozuvlari.
 * shared — filialsiz (null) yozuvlar ham ko'rinadi: bot yoki sayt orqali kelgan bemor, qabul va
 * lidlar hamma filialga chiqadi, birinchi ishlagan filial o'ziga oladi (claimSharedBranch).
 * Pul yozuvlari (to'lov, xarajat, kassa) uchun shared yo'q — ular faqat o'z filialiniki.
 */
const branchListScope = (req: any, opts: { shared?: boolean } = {}): any => {
    if (!req.branchLock) return {};
    return opts.shared
        ? { AND: [{ OR: [{ branchId: req.branchLock }, { branchId: null }] }] }
        : { branchId: req.branchLock };
};

/** Bog'langan resepshn filialsiz yozuvni tahrirlasa — yozuv uning filialiga o'tadi */
const claimSharedBranch = (req: any, existingBranchId: string | null | undefined, data: any): void => {
    if (req.branchLock && !existingBranchId) data.branchId = req.branchLock;
};

/**
 * Filialsiz qabulni olish — faqat bemori filialsiz yoki shu filialniki bo'lsa. Aks holda boshqa filial
 * bemorining umumiy qabulini (filialsiz shifokorga bot orqali yozilgan) "notes" ni tahrirlab olib,
 * shu orqali bemorning butun kartasiga kirish mumkin bo'lardi (branchCanSeePatient qabulga qaraydi).
 */
const claimSharedAppointment = async (req: any, appt: { branchId: string | null; patientId: string | null } | null, data: any): Promise<void> => {
    if (!req.branchLock || !appt || appt.branchId) return;
    const patient = appt.patientId
        ? await prisma.patient.findUnique({ where: { id: appt.patientId }, select: { branchId: true } })
        : null;
    if (!patient?.branchId || patient.branchId === req.branchLock) data.branchId = req.branchLock;
};

/**
 * Bog'langan resepshn shu bemorni ocha oladimi: o'z filiali bemori, filialsiz bemor yoki
 * shu filialda qabulga yozilgan bemor (bemor bir filialda ro'yxatdan o'tib, boshqasida
 * davolanishi mumkin). Bemor topilmasa true — marshrutning o'zi 404 qaytaradi.
 */
const branchCanSeePatient = async (lock: string, patientId: string): Promise<boolean> => {
    const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { branchId: true } });
    if (!patient || !patient.branchId || patient.branchId === lock) return true;
    const visit = await prisma.appointment.findFirst({ where: { patientId, branchId: lock }, select: { id: true } });
    return !!visit;
};

/** /api/<resurs>/:id — yozuvning o'z filiali bor jadvallar (shared: filialsiz yozuv umumiy) */
const BRANCH_OWNED_RESOURCES: Record<string, { model: string; shared: boolean }> = {
    appointments: { model: 'appointment', shared: true },
    leads: { model: 'lead', shared: true },
    transactions: { model: 'transaction', shared: false },
    expenses: { model: 'expense', shared: false },
    'cash-movements': { model: 'cashMovement', shared: false },
};
/** /api/<resurs>/:id — bemorga tegishli yozuvlar: ruxsat bemor orqali tekshiriladi */
const PATIENT_OWNED_RESOURCES: Record<string, string> = {
    photos: 'patientPhoto',
    diagnoses: 'patientDiagnosis',
    'lab-orders': 'labOrder',
    recalls: 'recall',
    installments: 'installmentPlan',
};
/** Id emas, oddiy so'z bo'lgan yo'l bo'laklari (/api/patients/import va h.k.) */
const BRANCH_GUARD_NON_IDS = new Set(['assign-branch', 'lookup', 'api-key']);

const BRANCH_FOREIGN_RECORD = 'Bu yozuv boshqa filialga tegishli';

/**
 * Bog'langan resepshn boshqa filial yozuvini id bo'yicha ocha, o'zgartira yoki o'chira olmaydi.
 * Ro'yxatlar branchListScope bilan torayadi; bu esa to'g'ridan-to'g'ri havola va id bo'yicha
 * so'rovlarni yopadi: /api/patients/:id(/...), /api/transactions/:id va hokazo, hamda
 * so'rov yoki body'dagi patientId (yangi qabul, eslatma, reja va h.k.).
 */
const branchRecordForbids = async (req: any): Promise<string | null> => {
    const lock = req.branchLock;
    if (!lock) return null;
    const rawPath = branchGuardPath(req);
    const m = rawPath.match(/^\/api\/([A-Za-z-]+)\/([^/]+)/);
    if (m) {
        const resource = m[1].toLowerCase();
        let id = m[2];
        try { id = decodeURIComponent(id); } catch { /* buzuq kodlash — o'zicha qoladi */ }
        if (!BRANCH_GUARD_NON_IDS.has(id.toLowerCase())) {
            if (resource === 'patients') {
                if (!(await branchCanSeePatient(lock, id))) return BRANCH_FOREIGN_RECORD;
            } else if (BRANCH_OWNED_RESOURCES[resource]) {
                const { model, shared } = BRANCH_OWNED_RESOURCES[resource];
                const rec = await (prisma as any)[model].findUnique({ where: { id }, select: { branchId: true } });
                if (rec && rec.branchId !== lock && !(shared && !rec.branchId)) return BRANCH_FOREIGN_RECORD;
            } else if (PATIENT_OWNED_RESOURCES[resource]) {
                const rec = await (prisma as any)[PATIENT_OWNED_RESOURCES[resource]].findUnique({ where: { id }, select: { patientId: true } });
                if (rec?.patientId && !(await branchCanSeePatient(lock, rec.patientId))) return BRANCH_FOREIGN_RECORD;
            }
        }
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    // sourceId — kartalarni birlashtirishda qo'shiladigan bemor (/api/patients/:id/merge)
    const patientIds = [req.query?.patientId, body.patientId, /^\/api\/patients\/[^/]+\/merge\/?$/i.test(rawPath) ? body.sourceId : undefined]
        .filter((v): v is string => typeof v === 'string' && v.length > 0);
    for (const pid of new Set(patientIds)) {
        if (!(await branchCanSeePatient(lock, pid))) return BRANCH_FOREIGN_RECORD;
    }
    return null;
};


/** Xodimning filialini faqat klinika egasi belgilaydi — aks holda bog'langan
 *  resepshn o'zini (yoki hamkasbini) "barcha filiallar"ga chiqarib olardi. */
const canAssignStaffBranch = (req: any): boolean =>
    ['CLINIC_ADMIN', 'SUPER_ADMIN'].includes(req.user?.role);

// Faqat ko'rsatilgan rollar uchun ruxsat beruvchi middleware.
const requireRole = (...roles: string[]) => {
    return (req: any, res: any, next: any) => {
        if (!roles.includes((req as any).user?.role)) {
            return res.status(403).json({ error: 'Ruxsat yo\'q' });
        }
        next();
    };
};

// :id bo'yicha mutatsiyadan oldin yozuv egaligini tekshiradi.
// SUPER_ADMIN o'tib ketadi; aks holda record.clinicId === user.clinicId bo'lishi shart.
// Bazaviy modellar uchun (Patient, Appointment, ... — clinicId to'g'ridan-to'g'ri saqlanadi).
const assertOwnership = async (req: any, res: any, model: string, id: string): Promise<boolean> => {
    const u = (req as any).user;
    if (u?.role === 'SUPER_ADMIN') return true;
    try {
        const rec = await (prisma as any)[model].findUnique({ where: { id } });
        if (!rec) {
            res.status(404).json({ error: 'Topilmadi' });
            return false;
        }
        if (rec.clinicId !== u?.clinicId) {
            res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
            return false;
        }
        return true;
    } catch (e: any) {
        res.status(500).json({ error: 'Egalik tekshiruvida xatolik' });
        return false;
    }
};

// Bemorga bog'liq resurslar uchun (photo, teeth, diagnosis) — bemor orqali clinicId tekshiriladi.
const assertPatientOwnership = async (req: any, res: any, patientId: string): Promise<boolean> => {
    const u = (req as any).user;
    if (u?.role === 'SUPER_ADMIN') return true;
    try {
        const patient = await prisma.patient.findUnique({ where: { id: patientId } });
        if (!patient) {
            res.status(404).json({ error: 'Bemor topilmadi' });
            return false;
        }
        if (patient.clinicId !== u?.clinicId) {
            res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
            return false;
        }
        return true;
    } catch (e: any) {
        res.status(500).json({ error: 'Egalik tekshiruvida xatolik' });
        return false;
    }
};

// Klinika sozlamasi endpointlari uchun: SUPER_ADMIN yoki o'z klinikasi bo'lishi shart.
const canAccessClinic = (req: any, clinicId: string): boolean => {
    const u = (req as any).user;
    if (u?.role === 'SUPER_ADMIN') return true;
    return u?.clinicId === clinicId;
};

// ─── Xodimlar ruxsatlari (Xodimlar → Ruxsatlar) ──────────────────────────────
// Katalog va hisoblash `permissions.ts` da (frontend bilan bir xil fayl).
// Sozlama clinic.accessControl JSON matnida — alohida ustun yoki migratsiya yo'q.
// Sozlama yo'q yoki buzuq bo'lsa — "Standart", ya'ni jadvaldan oldingi xatti-harakat.
//
// Har so'rovda bazaga bormaslik uchun 30 soniyalik kesh. Klinika egasi ruxsatni
// o'zgartirganda (PUT /access-control) kesh darhol tozalanadi.
const PERM_CACHE_TTL_MS = 30_000;
const permCache = new Map<string, { at: number; raw: string | null }>();

async function clinicAccessControl(clinicId: string): Promise<string | null> {
    const hit = permCache.get(clinicId);
    if (hit && Date.now() - hit.at < PERM_CACHE_TTL_MS) return hit.raw;
    try {
        const clinic = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { accessControl: true } });
        const raw = clinic?.accessControl ?? null;
        permCache.set(clinicId, { at: Date.now(), raw });
        return raw;
    } catch (e: any) {
        console.error('Ruxsatlarni o\'qishda xatolik:', e?.message || e);
        return hit?.raw ?? null;
    }
}

const invalidatePermCache = (clinicId: string) => { permCache.delete(clinicId); };

/** So'rov egasining ruxsatlari. Klinika egasi, super admin va laborant cheklanmaydi. */
async function permsOf(req: any): Promise<PermChecker> {
    const u = req?.user;
    if (u?.role !== 'DOCTOR' && u?.role !== 'RECEPTIONIST') return makePermChecker(u?.role, null);
    return makePermChecker(u.role, u.clinicId ? await clinicAccessControl(u.clinicId) : null);
}

const denyPerm = (res: any, what: string) => res.status(403).json({ error: `Ruxsat yo'q: ${what}` });

/** Ruxsat bo'lmasa 403 qaytaradi. Endpoint boshida: if (!(await allow(...))) return; */
async function allow(req: any, res: any, check: (p: PermChecker) => boolean, what: string): Promise<boolean> {
    if (check(await permsOf(req))) return true;
    denyPerm(res, what);
    return false;
}

/** Bugungi sana klinika vaqti bo'yicha (Toshkent) — YYYY-MM-DD */
const todayTashkent = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Tashkent' });

/**
 * Yangi to'lov: qabul qilish ruxsati, chegirma limiti, bepul yopish va o'tgan sana.
 * O'tgan sanadagi to'lov o'sha kundagi qabul uchun bo'lsa (Olinmagan pul ro'yxatidan)
 * bu "o'tgan sanaga yozish" emas — qabul qaysi kuni bo'lgan bo'lsa, to'lov o'sha kunga tushadi.
 */
async function allowPaymentCreate(req: any, res: any): Promise<boolean> {
    const p = await permsOf(req);
    if (p.owner) return true;
    const b = req.body || {};
    if (!p.flag('money', 'payCreate')) { denyPerm(res, "to'lov qabul qilish"); return false; }
    const discount = Number(b.discountPercent) || 0;
    const waive = b.status === 'Paid' && Number(b.amount) <= 0 && discount >= 100;
    if (waive) {
        if (!p.flag('money', 'waive')) { denyPerm(res, 'bepul deb yopish'); return false; }
    } else {
        const max = p.limit('money', 'discount');
        if (discount > max) { denyPerm(res, max > 0 ? `chegirma ${max}% dan oshmasin` : 'chegirma berish'); return false; }
    }
    const date = String(b.date || '').slice(0, 10);
    if (date && date < todayTashkent() && !p.flag('money', 'backdate')) {
        const visit = b.patientId ? await prisma.appointment.findFirst({
            where: { clinicId: req.user?.clinicId, patientId: String(b.patientId), date, NOT: { status: 'Cancelled' } },
            select: { id: true },
        }) : null;
        if (!visit) { denyPerm(res, "o'tgan sanaga to'lov yozish"); return false; }
    }
    return true;
}

// Shifokor klinikadagi BARCHA bemorlarni ko'radimi (Xodimlar → Ruxsatlar → Bemorlar →
// ko'rish doirasi). Sozlama yo'q yoki buzuq bo'lsa — false, ya'ni faqat o'z bemorlari.
const doctorSeesAllPatients = async (clinicId: string): Promise<boolean> =>
    makePermChecker('DOCTOR', await clinicAccessControl(clinicId)).scopeAll();

// ─── Markaziy (yagona) xabar yuborish funksiyasi ─────────────────────────────
// Barcha kanallar (Telegram/SMS) shu yerdan o'tadi va yagona TelegramLog tarixiga yoziladi.
type UnifiedSendOpts = {
    // 'auto' = 'telegram_first' (pastdagi izohga qarang)
    // 'telegram_first' = Telegram bo'lsa faqat Telegram, aks holda SMS (arzon yo'l)
    channel: 'sms' | 'telegram' | 'both' | 'telegram_first' | 'auto';
    source?: string;   // 'manual' | 'auto' | 'debt' | 'birthday' | 'noshow' | 'bulk' | 'retry'...
    ruleId?: string;   // AutomationRule dedupe uchun
    refId?: string;    // masalan appointmentId
    type?: string;     // TelegramLog.type (eski maydon)
    replyMarkup?: any;
};

async function sendUnified(
    clinic: any,
    patient: { firstName: string; lastName?: string; telegramChatId?: string | null; phone?: string | null; id?: string | null },
    message: string,
    opts: UnifiedSendOpts
): Promise<{ success: boolean; error?: string }> {
    let channel = opts.channel;
    if (channel === 'auto') {
        // Avtomatik yuborish: bemor botga ulangan bo'lsa Telegram (bepul),
        // aks holda SMS — Eskiz ulangan bo'lsa. Kanalni ULANGAN NARSA
        // belgilaydi.
        //
        // Ilgari Sozlamalarda qo'lda tanlanadigan "rejim" bor edi va u
        // ikki xil xato berardi: 'telegram_only' qolib ketsa, Eskiz ulangan
        // klinikada ham botga ulanmagan bemorga hech narsa bormasdi;
        // 'both' esa bot orqali allaqachon yetgan har bir xabarga pullik
        // SMS qo'shardi. Tanlov olib tashlandi — endi har bir xabarning
        // kanali bemor profilidagi oynada tanlanadi.
        //
        // clinic.notificationMode ustuni bazada qoladi, lekin o'qilmaydi.
        channel = 'telegram_first';
    }
    const patientName = `${patient.firstName} ${patient.lastName || ''}`.trim();
    const logExtra = { source: opts.source || 'manual', ruleId: opts.ruleId, refId: opts.refId };
    const logType = opts.type || 'Manual';

    let attempted = false;
    let anySuccess = false;
    let lastError: string | undefined;

    // Telegram
    if ((channel === 'telegram' || channel === 'both' || channel === 'telegram_first') && clinic.botToken && patient.telegramChatId) {
        attempted = true;
        const result = await botManager.notifyClinicUser(clinic.id, patient.telegramChatId, message, patient.id || undefined, logType, opts.replyMarkup, logExtra);
        if (result.success) anySuccess = true; else lastError = result.error;
        console.log(`[Notification] Telegram ${result.success ? 'sent' : 'FAILED'} → ${patientName}`);
    }

    // SMS. 'telegram_first' da SMS faqat Telegram ishlamagan holda yuboriladi —
    // bemor botga ulangan bo'lsa, ustiga pullik SMS ketmaydi.
    const smsNeeded = channel === 'sms' || channel === 'both' || (channel === 'telegram_first' && !anySuccess);
    if (smsNeeded && clinic.eskizEmail && patient.phone) {
        attempted = true;
        try {
            const result = await smsService.sendSms(clinic.id, patient.phone, message);
            await prisma.telegramLog.create({
                data: {
                    clinicId: clinic.id,
                    patientId: patient.id || null,
                    type: logType,
                    status: result.success ? 'Sent' : 'Failed',
                    message,
                    error: result.success ? null : (result.error || 'SMS yuborilmadi'),
                    channel: 'sms',
                    source: logExtra.source,
                    ruleId: logExtra.ruleId || null,
                    refId: logExtra.refId || null,
                    recipient: patient.phone,
                }
            }).catch((err: any) => console.error('SMS log error:', err));
            if (result.success) anySuccess = true; else lastError = result.error;
            console.log(`[Notification] SMS ${result.success ? 'sent' : 'FAILED'} → ${patientName}`);
        } catch (e: any) {
            lastError = e.message;
            console.error(`[Notification] SMS exception for ${patientName}:`, e.message);
        }
    }

    // Hech qaysi kanal urinilmagan bo'lsa — sababi bilan Failed log yoziladi (tarixda ko'rinishi uchun)
    if (!attempted) {
        const reason = channel === 'sms'
            ? (!clinic.eskizEmail ? 'Eskiz SMS ulanmagan' : 'Bemorda telefon raqami yo\'q')
            : channel === 'telegram'
                ? (!clinic.botToken ? 'Telegram bot sozlanmagan' : 'Bemor botga ulanmagan')
                : channel === 'telegram_first'
                    ? 'Bemor botga ulanmagan va telefon raqami ham yo\'q'
                    : 'Aloqa kanali mavjud emas';
        await prisma.telegramLog.create({
            data: {
                clinicId: clinic.id,
                patientId: patient.id || null,
                type: logType,
                status: 'Failed',
                message,
                error: reason,
                // Log ustuni faqat 'sms' | 'telegram' qiymatlarini biladi —
                // ko'p kanalli variantlarni 'telegram' deb yozamiz
                channel: channel === 'sms' ? 'sms' : 'telegram',
                source: logExtra.source,
                ruleId: logExtra.ruleId || null,
                refId: logExtra.refId || null,
                recipient: patient.phone || patient.telegramChatId || null,
            }
        }).catch((err: any) => console.error('Skip log error:', err));
        return { success: false, error: reason };
    }

    return { success: anySuccess, error: anySuccess ? undefined : lastError };
}

// ──────────────────────────────────────────────────────────────────────────────

// Bot Logs
app.get('/api/clinics/:id/bot-logs', authenticateToken, async (req, res) => {
    try {
        if (!canAccessClinic(req, req.params.id)) return res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
        const logs = await prisma.telegramLog.findMany({
            where: { clinicId: req.params.id },
            include: { patient: true },
            orderBy: { sentAt: 'desc' },
            take: 100
        });
        res.json(logs);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch bot logs' });
    }
});

// ─── SMS Settings Endpoints ───────────────────────────────────────────────────

// GET SMS settings (credentials masked)
app.get('/api/clinics/:id/sms-settings', authenticateToken, async (req, res) => {
    try {
        if (!canAccessClinic(req, req.params.id)) return res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
        const clinic = await prisma.clinic.findUnique({ where: { id: req.params.id } }) as any;
        if (!clinic) return res.status(404).json({ error: 'Klinika topilmadi' });
        res.json({
            notificationMode: clinic.notificationMode || 'telegram_only',
            eskizEmail: clinic.eskizEmail || '',
            eskizNick: clinic.eskizNick || '4546',
            hasPassword: !!clinic.eskizPassword,
            isConnected: !!clinic.eskizToken,
            eskizTokenExpiry: clinic.eskizTokenExpiry || null
        });
    } catch (error) {
        res.status(500).json({ error: 'SMS sozlamalarini olishda xatolik' });
    }
});

// PUT SMS settings (save credentials + mode)
app.put('/api/clinics/:id/sms-settings', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('settings', 'clinic', 'edit'), "klinika sozlamalari"))) return;
        if (!canAccessClinic(req, req.params.id)) return res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
        const { notificationMode, eskizEmail, eskizPassword, eskizNick } = req.body;
        const clinicId = req.params.id;

        const updateData: any = {};
        if (notificationMode) updateData.notificationMode = notificationMode;
        if (eskizNick) updateData.eskizNick = eskizNick;
        if (eskizEmail !== undefined) updateData.eskizEmail = eskizEmail;
        if (eskizPassword) {
            updateData.eskizPassword = eskizPassword;
            // Invalidate old token so it gets refreshed on next use
            updateData.eskizToken = null;
            updateData.eskizTokenExpiry = null;
        }

        // If credentials provided, validate them immediately
        if (eskizEmail && eskizPassword) {
            const validation = await smsService.validateCredentials(eskizEmail, eskizPassword);
            if (!validation.valid) {
                return res.status(400).json({ error: validation.error || 'Eskiz login yoki parol noto\'g\'ri' });
            }
            // Pre-fetch token and save
            await (prisma.clinic as any).update({ where: { id: clinicId }, data: updateData });
            await smsService.refreshToken(clinicId, eskizEmail, eskizPassword);
        } else {
            await (prisma.clinic as any).update({ where: { id: clinicId }, data: updateData });
        }

        res.json({ success: true });
    } catch (error: any) {
        console.error('SMS settings save error:', error);
        res.status(500).json({ error: 'SMS sozlamalarini saqlashda xatolik' });
    }
});

// POST SMS balance check
app.get('/api/clinics/:id/sms-balance', authenticateToken, async (req, res) => {
    try {
        if (!canAccessClinic(req, req.params.id)) return res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
        const result = await smsService.getBalance(req.params.id);
        res.json(result);
    } catch (error) {
        res.status(500).json({ error: 'Balansni olishda xatolik' });
    }
});

// POST Test SMS
app.post('/api/clinics/:id/sms-test', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('settings', 'clinic', 'edit'), "klinika sozlamalari"))) return;
        if (!canAccessClinic(req, req.params.id)) return res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
        const { phone } = req.body;
        if (!phone) return res.status(400).json({ error: 'Telefon raqam kiritilsin' });

        // Eskiz strictly enforces these exact strings for test/unverified accounts
        const message = `Bu Eskiz dan test`;

        const result = await smsService.sendSms(req.params.id, phone, message);
        if (result.success) {
            res.json({ success: true, message: 'Test SMS muvaffaqiyatli yuborildi' });
        } else {
            res.status(400).json({ error: result.error });
        }
    } catch (error: any) {
        res.status(500).json({ error: 'Test SMS yuborishda xatolik: ' + error.message });
    }
});

// ─── Xabarlar: Shablonlar / Avto qoidalar / Bulk yuborish / Tarix ───────────

// Triggerlar ro'yxati ./triggers.ts dan keladi — yangi trigger qo'shilganda
// bu yer o'zgarmaydi. Baza ustuni oddiy String bo'lgani uchun migratsiya kerak emas.
const { TRIGGER_IDS, TRIGGER_DESCRIPTORS, getTrigger } = require('./triggers');
const { resolveSegment, describeSegment, buildDebtMap, normalizeSegment } = require('./segments');
const { fieldDescriptors } = require('./segmentFields');
const { listAppointmentTypes, listProcedureNames, listDiagnosisCodes } = require('./segmentAggregates');
const { listSegments, saveSegment, deleteSegment } = require('./savedSegments');
const { getExtras, getExtrasMap, saveExtras, deleteExtras } = require('./ruleExtras');
const AUTOMATION_TRIGGERS: string[] = TRIGGER_IDS;
const MESSAGE_CHANNELS = ['sms', 'telegram', 'both', 'telegram_first'];

// Templates CRUD
app.get('/api/message-templates', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const templates = await prisma.messageTemplate.findMany({
            where: { clinicId: clinicId as string },
            orderBy: { createdAt: 'desc' }
        });
        res.json(templates);
    } catch (error) {
        res.status(500).json({ error: 'Shablonlarni olishda xatolik' });
    }
});

// Shablon matnini Eskiz moderatsiyasiga yuborib, natijani baza yozuviga qo'shadi.
// Klinikada Eskiz ulanmagan bo'lsa jim o'tkazib yuboradi (eskizStatus null qoladi).
// Eskizga 2-3 ta so'rov ketgani uchun (30+ soniya) HTTP javobini kutdirmaymiz —
// fonda bajariladi, foydalanuvchi holatni 🔄 tugmasi bilan yangilaydi.
const submitTemplateToEskizModeration = async (templateId: string, clinicId: string, text: string) => {
    try {
        const { eskizTemplateId, eskizStatus } = await smsService.submitAndSyncTemplate(clinicId, text);
        if (eskizStatus === null && eskizTemplateId === null) return; // Eskiz ulanmagan — jim o'tkazamiz
        await prisma.messageTemplate.update({
            where: { id: templateId },
            data: { eskizTemplateId, eskizStatus, eskizSubmittedAt: new Date() }
        });
    } catch (err) {
        console.error('[MessageTemplate] Eskiz moderatsiyaga yuborishda xatolik:', err);
    }
};

app.post('/api/message-templates', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('messages', 'automation'), "shablon va avtomatik xabarlar"))) return;
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const { name, text } = req.body;
        if (!name || !text) return res.status(400).json({ error: 'Nomi va matni kiritilishi shart' });
        const template = await prisma.messageTemplate.create({
            data: { name, text, clinicId: clinicId as string }
        });

        // Fonda Eskiz moderatsiyasiga yuboriladi (javobni kutmaymiz)
        void submitTemplateToEskizModeration(template.id, clinicId as string, text);

        res.json(template);
    } catch (error) {
        res.status(500).json({ error: 'Shablonni saqlashda xatolik' });
    }
});

app.put('/api/message-templates/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('messages', 'automation'), "shablon va avtomatik xabarlar"))) return;
        if (!(await assertOwnership(req, res, 'messageTemplate', req.params.id))) return;
        const { name, text } = req.body;
        const existing = await prisma.messageTemplate.findUnique({ where: { id: req.params.id } });
        const textChanged = text !== undefined && text !== existing?.text;

        const template = await prisma.messageTemplate.update({
            where: { id: req.params.id },
            data: {
                ...(name !== undefined && { name }),
                ...(text !== undefined && { text }),
                // Matn o'zgardi — eski moderatsiya natijasi endi bu matnga tegishli emas
                ...(textChanged && { eskizTemplateId: null, eskizStatus: null, eskizSubmittedAt: null }),
            }
        });

        // Matn o'zgargan bo'lsa — Eskiz'da eski shablon endi mos kelmaydi, fonda qayta yuboramiz
        if (textChanged) {
            void submitTemplateToEskizModeration(template.id, template.clinicId, text);
        }

        res.json(template);
    } catch (error) {
        res.status(500).json({ error: 'Shablonni yangilashda xatolik' });
    }
});

// Shablonning Eskiz'dagi moderatsiya holatini yangilaydi. Agar shablon Eskiz'da
// umuman topilmasa (masalan yaratilganda Eskiz hali ulanmagan edi) — avval
// moderatsiyaga yuboradi, so'ng holatini o'qiydi.
app.post('/api/message-templates/:id/sync-eskiz-status', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('messages', 'automation'), "shablon va avtomatik xabarlar"))) return;
        if (!(await assertOwnership(req, res, 'messageTemplate', req.params.id))) return;
        const existing = await prisma.messageTemplate.findUnique({ where: { id: req.params.id } });
        if (!existing) return res.status(404).json({ error: 'Shablon topilmadi' });

        let { match, error } = await smsService.findTemplate(existing.clinicId, existing.text);
        if (error) return res.status(400).json({ error });

        // Hali yuborilmagan — hozir yuboramiz va qayta tekshiramiz
        let submittedNow = false;
        if (!match) {
            const submitResult = await smsService.submitTemplate(existing.clinicId, existing.text);
            if (!submitResult.success) return res.status(400).json({ error: submitResult.error });
            submittedNow = true;
            ({ match } = await smsService.findTemplate(existing.clinicId, existing.text));
        }

        const template = await prisma.messageTemplate.update({
            where: { id: req.params.id },
            data: match
                ? { eskizTemplateId: match.id, eskizStatus: match.status, ...(submittedNow && { eskizSubmittedAt: new Date() }) }
                : { eskizStatus: submittedNow ? 'moderation' : 'not_found', ...(submittedNow && { eskizSubmittedAt: new Date() }) }
        });
        res.json(template);
    } catch (error) {
        res.status(500).json({ error: 'Holatni tekshirishda xatolik' });
    }
});

app.delete('/api/message-templates/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('messages', 'automation'), "shablon va avtomatik xabarlar"))) return;
        if (!(await assertOwnership(req, res, 'messageTemplate', req.params.id))) return;
        const usedByRules = await prisma.automationRule.count({ where: { templateId: req.params.id } });
        if (usedByRules > 0) {
            return res.status(400).json({ error: 'Bu shablon avtomatik qoidada ishlatilmoqda. Avval qoidani o\'chiring.' });
        }
        await prisma.messageTemplate.delete({ where: { id: req.params.id } });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Shablonni o\'chirishda xatolik' });
    }
});

// Mavjud triggerlar ro'yxati — frontend formani shu ro'yxatdan quradi,
// shuning uchun yangi trigger qo'shilganda UI o'zi yangilanadi.
app.get('/api/automation-triggers', authenticateToken, async (_req, res) => {
    res.json(TRIGGER_DESCRIPTORS);
});

// Automation rules CRUD
app.get('/api/automation-rules', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const rules = await prisma.automationRule.findMany({
            where: { clinicId: clinicId as string },
            orderBy: { createdAt: 'desc' }
        });
        // Segment va jadval yon jadvalda — API'da esa qoidaning oddiy maydoni
        // ko'rinishida qaytadi, ya'ni frontend saqlash joyini bilmaydi.
        const extrasMap = await getExtrasMap(rules.map((r: any) => r.id));
        res.json(rules.map((r: any) => ({
            ...r,
            segment: extrasMap.get(r.id)?.segment ?? null,
            schedule: extrasMap.get(r.id)?.schedule ?? null,
        })));
    } catch (error) {
        res.status(500).json({ error: 'Qoidalarni olishda xatolik' });
    }
});

app.post('/api/automation-rules', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('messages', 'automation'), "shablon va avtomatik xabarlar"))) return;
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const { name, templateId, trigger, hoursBefore, channel, doctorId, segment, schedule } = req.body;
        if (!name || !templateId) return res.status(400).json({ error: 'Qoida nomi va shablon tanlanishi shart' });
        const triggerDef = getTrigger(trigger);
        if (triggerDef?.supportsSchedule && !schedule) {
            return res.status(400).json({ error: "Jadval bo'yicha qoida uchun vaqt tanlanishi shart" });
        }
        if (!AUTOMATION_TRIGGERS.includes(trigger)) return res.status(400).json({ error: 'Noto\'g\'ri trigger turi' });
        if (!MESSAGE_CHANNELS.includes(channel)) return res.status(400).json({ error: 'Noto\'g\'ri kanal' });
        const template = await prisma.messageTemplate.findUnique({ where: { id: templateId } });
        if (!template || template.clinicId !== clinicId) return res.status(400).json({ error: 'Shablon topilmadi' });

        const rule = await prisma.automationRule.create({
            data: {
                name,
                templateId,
                trigger,
                // hoursBefore — umumiy "offset" ustuni. Har bir trigger uni o'z
                // ma'nosida ishlatadi (soat oldin / soat keyin / kun / oy).
                hoursBefore: (() => {
                    const def = getTrigger(trigger);
                    if (!def?.offset) return null;
                    const parsed = parseInt(hoursBefore);
                    return isNaN(parsed) ? def.offset.default : parsed;
                })(),
                channel,
                doctorId: doctorId || null,
                clinicId: clinicId as string,
            }
        });

        await saveExtras(rule.id, {
            segment: triggerDef?.supportsSegment ? (segment || null) : null,
            schedule: triggerDef?.supportsSchedule ? (schedule || null) : null,
        });

        res.json({ ...rule, segment: segment || null, schedule: schedule || null });
    } catch (error) {
        console.error('Automation rule create error:', error);
        res.status(500).json({ error: 'Qoidani saqlashda xatolik' });
    }
});

app.put('/api/automation-rules/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('messages', 'automation'), "shablon va avtomatik xabarlar"))) return;
        if (!(await assertOwnership(req, res, 'automationRule', req.params.id))) return;
        const { name, templateId, trigger, hoursBefore, channel, doctorId, active, segment, schedule } = req.body;
        if (trigger !== undefined && !AUTOMATION_TRIGGERS.includes(trigger)) return res.status(400).json({ error: 'Noto\'g\'ri trigger turi' });
        if (channel !== undefined && !MESSAGE_CHANNELS.includes(channel)) return res.status(400).json({ error: 'Noto\'g\'ri kanal' });
        const rule = await prisma.automationRule.update({
            where: { id: req.params.id },
            data: {
                ...(name !== undefined && { name }),
                ...(templateId !== undefined && { templateId }),
                ...(trigger !== undefined && { trigger }),
                ...(hoursBefore !== undefined && { hoursBefore: parseInt(hoursBefore) || null }),
                ...(channel !== undefined && { channel }),
                ...(doctorId !== undefined && { doctorId: doctorId || null }),
                ...(active !== undefined && { active: !!active }),
            }
        });

        // Faqat yuborilgan bo'lsa yangilaymiz (toggle so'rovlari segmentni o'chirmasin)
        if (segment !== undefined || schedule !== undefined) {
            const current = await getExtras(rule.id);
            const def = getTrigger(rule.trigger);
            await saveExtras(rule.id, {
                segment: def?.supportsSegment ? (segment !== undefined ? segment : current.segment) : null,
                schedule: def?.supportsSchedule ? (schedule !== undefined ? schedule : current.schedule) : null,
            });
        }

        const extras = await getExtras(rule.id);
        res.json({ ...rule, segment: extras.segment ?? null, schedule: extras.schedule ?? null });
    } catch (error) {
        res.status(500).json({ error: 'Qoidani yangilashda xatolik' });
    }
});

app.delete('/api/automation-rules/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('messages', 'automation'), "shablon va avtomatik xabarlar"))) return;
        if (!(await assertOwnership(req, res, 'automationRule', req.params.id))) return;
        await prisma.automationRule.delete({ where: { id: req.params.id } });
        await deleteExtras(req.params.id); // yon jadvalda yetim yozuv qolmasin
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Qoidani o\'chirishda xatolik' });
    }
});

// Qo'lda bulk yuborish: tanlangan bemorlarga shaxsiylashtirilgan xabar.
// Har bir SMS Eskiz'ga alohida so'rov (15s timeout) bo'lgani uchun yuzlab bemorda
// HTTP so'rovi timeout bo'lardi. Shuning uchun yuborish fonda bajariladi, klinika
// jarayonni /api/messages/bulk-status orqali kuzatadi, natija esa Tarixda ko'rinadi.
const bulkJobs = new Map<string, { total: number; sent: number; failed: number; done: boolean; startedAt: number; error?: string }>();

async function runBulkSend(clinicId: string, clinic: any, patients: any[], message: string, channel: string) {
    const job = bulkJobs.get(clinicId)!;
    try {
        const patientIds = patients.map(p => p.id);
        const todayStr = todayTashkent();

        // {qarz} — segments.ts dagi yagona ta'rif bo'yicha (Pending tranzaksiyalar
        // + faol bo'lib to'lash qoldiqlari). "Qarzdorlar" filtri ham shu hisobdan.
        const debtMap: Map<string, number> = await buildDebtMap(clinicId, patientIds);

        // {sana}/{vaqt}/{shifokor_ismi} — bemorning eng yaqin kelgusi qabuli bo'yicha
        const upcoming = await prisma.appointment.findMany({
            where: { clinicId, patientId: { in: patientIds }, date: { gte: todayStr }, status: { in: ['Confirmed', 'Pending'] } },
            include: { doctor: true },
            orderBy: [{ date: 'asc' }, { time: 'asc' }]
        });
        const nextAppt = new Map<string, any>();
        upcoming.forEach((a: any) => { if (a.patientId && !nextAppt.has(a.patientId)) nextAppt.set(a.patientId, a); });

        for (const patient of patients) {
            const appt = nextAppt.get(patient.id);
            const personalized = processTemplate(message, {
                patientName: `${patient.firstName} ${patient.lastName}`,
                firstName: patient.firstName,
                lastName: patient.lastName,
                date: appt?.date || todayStr,
                time: appt?.time || '',
                doctorName: appt?.doctor ? `${appt.doctor.firstName} ${appt.doctor.lastName}` : '',
                clinicName: clinic.name,
                amount: debtMap.get(patient.id) || 0,
            });
            const result = await sendUnified(clinic, patient, personalized, { channel: channel as any, source: 'bulk', type: 'Bulk' });
            if (result.success) job.sent++; else job.failed++;
        }
    } catch (error: any) {
        console.error('Bulk send error:', error);
        job.error = error.message || 'Xabarlarni yuborishda xatolik';
    } finally {
        job.done = true;
    }
}

app.post('/api/messages/send-bulk', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('messages', 'bulk'), "ko'p bemorga xabar yuborish"))) return;
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const { patientIds, segment, message, channel } = req.body;
        const hasIds = Array.isArray(patientIds) && patientIds.length > 0;
        if (!hasIds && !segment) return res.status(400).json({ error: 'Bemorlar tanlanmagan' });
        if (!message || !message.trim()) return res.status(400).json({ error: 'Xabar matni bo\'sh' });
        if (!MESSAGE_CHANNELS.includes(channel)) return res.status(400).json({ error: 'Noto\'g\'ri kanal' });

        const running = bulkJobs.get(clinicId as string);
        if (running && !running.done) {
            return res.status(409).json({ error: 'Oldingi yuborish hali tugamadi. Tugashini kuting.' });
        }

        const clinic = await prisma.clinic.findUnique({ where: { id: clinicId as string } });
        if (!clinic) return res.status(404).json({ error: 'Klinika topilmadi' });

        // Segment berilgan bo'lsa auditoriya serverda hisoblanadi — bu yerda ham,
        // avtomatikada ham bir xil ta'rif ishlaydi.
        const patients = hasIds
            ? await prisma.patient.findMany({ where: { id: { in: patientIds }, clinicId: clinicId as string } })
            : (await resolveSegment(clinicId as string, segment)).patients;
        if (patients.length === 0) return res.status(400).json({ error: 'Bemorlar topilmadi' });

        bulkJobs.set(clinicId as string, { total: patients.length, sent: 0, failed: 0, done: false, startedAt: Date.now() });
        void runBulkSend(clinicId as string, clinic, patients, message, channel);

        res.json({ total: patients.length, queued: true });
    } catch (error: any) {
        console.error('Bulk send error:', error);
        res.status(500).json({ error: 'Xabarlarni yuborishda xatolik' });
    }
});

// Segment qurish uchun mavjud maydonlar. UI forma shu ro'yxatdan quriladi,
// shuning uchun yangi filtr qo'shilganda frontend o'zgarmaydi.
app.get('/api/messages/segment-fields', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.json(fieldDescriptors([], []));

        const [doctors, appointmentTypes, procedures, diagnoses] = await Promise.all([
            prisma.doctor.findMany({
                where: { clinicId: clinicId as string },
                select: { id: true, firstName: true, lastName: true },
                orderBy: { lastName: 'asc' },
            }),
            listAppointmentTypes(clinicId as string),
            listProcedureNames(clinicId as string),
            listDiagnosisCodes(clinicId as string),
        ]);
        res.json(fieldDescriptors(doctors, appointmentTypes, procedures, diagnoses));
    } catch (error) {
        console.error('Segment fields error:', error);
        res.status(500).json({ error: 'Maydonlarni olishda xatolik' });
    }
});

// ─── Saqlangan segmentlar ───────────────────────────────────────────────────
// "8 mart — ayollar" bir marta yig'iladi va qayta ishlatiladi.
app.get('/api/messages/saved-segments', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        res.json(await listSegments(clinicId as string));
    } catch (error) {
        res.status(500).json({ error: 'Segmentlarni olishda xatolik' });
    }
});

app.post('/api/messages/saved-segments', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('messages', 'bulk'), "ko'p bemorga xabar yuborish"))) return;
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const { name, segment } = req.body;
        if (!name || !String(name).trim()) return res.status(400).json({ error: 'Segment nomi kiritilsin' });
        res.json(await saveSegment(clinicId as string, String(name), segment || {}));
    } catch (error) {
        console.error('Saved segment create error:', error);
        res.status(500).json({ error: 'Segmentni saqlashda xatolik' });
    }
});

app.delete('/api/messages/saved-segments/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('messages', 'bulk'), "ko'p bemorga xabar yuborish"))) return;
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        await deleteSegment(clinicId as string, req.params.id);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Segmentni o\'chirishda xatolik' });
    }
});

// Segment bo'yicha auditoriyani hisoblab beradi — UI shu javobni ko'rsatadi.
// Frontend endi bemorlarni o'zi filtrlamaydi: "qarzdor" ta'rifi, qarz summasi
// va yuboriladigan bemorlar ro'yxati bir joydan (segments.ts) keladi.
app.post('/api/messages/audience', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const { segment, channel } = req.body;

        const { patients, debtMap, clinicTotal, conditionCounts, conditions } =
            await resolveSegment(clinicId as string, segment);

        const hasPhone = (p: any) => !!normalizeUzPhone(p.phone);
        const hasTg = (p: any) => !!p.telegramChatId;

        // Kanal bo'yicha yetib bora oladimi + yeta olmasa ANIQ sababi.
        // Sabab bemor bo'yicha aytiladi, aks holda klinika nimani tuzatishni bilmaydi.
        const canReach = (p: any): { ok: boolean; reason?: string } => {
            if (channel === 'telegram') {
                return hasTg(p) ? { ok: true } : { ok: false, reason: 'Botga ulanmagan' };
            }
            if (channel === 'sms') {
                if (!p.phone) return { ok: false, reason: "Telefon raqami yo'q" };
                if (!hasPhone(p)) return { ok: false, reason: `Raqam formati noto'g'ri: ${p.phone}` };
                return { ok: true };
            }
            // telegram_first / both
            if (hasTg(p) || hasPhone(p)) return { ok: true };
            if (p.phone) return { ok: false, reason: `Botga ulanmagan, raqam formati noto'g'ri: ${p.phone}` };
            return { ok: false, reason: "Botga ulanmagan va telefon raqami yo'q" };
        };

        const reachable: any[] = [];
        const unreachableList: any[] = [];
        for (const p of patients) {
            const check = canReach(p);
            if (check.ok) reachable.push(p);
            else unreachableList.push({ id: p.id, name: `${p.firstName} ${p.lastName}`, reason: check.reason });
        }

        let viaTelegram = 0;
        let viaSms = 0;
        if (channel === 'telegram') {
            viaTelegram = reachable.length;
        } else if (channel === 'sms') {
            viaSms = reachable.length;
        } else if (channel === 'both') {
            viaTelegram = reachable.filter(hasTg).length;
            viaSms = reachable.filter(hasPhone).length;
        } else {
            // telegram_first: Telegram bo'lsa u, aks holda SMS
            viaTelegram = reachable.filter(hasTg).length;
            viaSms = reachable.length - viaTelegram;
        }

        res.json({
            total: reachable.length,
            matched: patients.length,
            unreachable: unreachableList.length,
            unreachableList: unreachableList.slice(0, 50),
            clinicTotal,
            conditionCounts,
            conditions,
            viaTelegram,
            viaSms,
            description: describeSegment(segment),
            patientIds: reachable.map((p: any) => p.id),
            // To'liq ro'yxat — klinika kimga ketishini ko'rib, kerakmasini
            // belgilab qo'ya olishi uchun. Katta bazada javob shishmasin deb cheklangan.
            recipients: reachable.slice(0, 500).map((p: any) => ({
                id: p.id,
                firstName: p.firstName,
                lastName: p.lastName,
                phone: p.phone || '',
                channel: (channel === 'sms' ? 'sms' : hasTg(p) ? 'telegram' : 'sms') as 'sms' | 'telegram',
                debt: debtMap.get(p.id) || 0,
            })),
            recipientsTruncated: reachable.length > 500,
            sample: reachable.slice(0, 3).map((p: any) => ({
                id: p.id,
                firstName: p.firstName,
                lastName: p.lastName,
                debt: debtMap.get(p.id) || 0,
            })),
        });
    } catch (error: any) {
        console.error('Audience resolve error:', error);
        res.status(500).json({ error: 'Auditoriyani hisoblashda xatolik' });
    }
});

// Test yuborish: aynan shu matnni o'zingizga yuborib ko'rish.
// Bemorlarga tegmaydi.
app.post('/api/messages/test-send', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('messages', 'bulk') || p.flag('messages', 'automation'), "sinov xabari"))) return;
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const { message, channel, phone, patientId } = req.body;
        if (!message || !message.trim()) return res.status(400).json({ error: 'Xabar matni bo\'sh' });

        const clinic = await prisma.clinic.findUnique({ where: { id: clinicId as string } });
        if (!clinic) return res.status(404).json({ error: 'Klinika topilmadi' });

        // O'zgaruvchilar real ma'lumot bilan to'lsin — namuna bemor bo'yicha
        let sample: any = null;
        if (patientId) {
            sample = await prisma.patient.findFirst({ where: { id: patientId, clinicId: clinicId as string } });
        }
        const todayStr = todayTashkent();
        const personalized = processTemplate(message, {
            patientName: sample ? `${sample.firstName} ${sample.lastName}` : 'Test Bemor',
            firstName: sample?.firstName || 'Test',
            lastName: sample?.lastName || 'Bemor',
            date: todayStr,
            time: '14:30',
            clinicName: clinic.name,
            doctorName: 'Test Shifokor',
            amount: 0,
        });

        if (channel === 'telegram') {
            if (!clinic.telegramChatId) {
                return res.status(400).json({ error: 'Klinika Telegram chat ID sozlanmagan. Sozlamalar bo\'limida botga /start bosing.' });
            }
            const result = await botManager.notifyClinicUser(
                clinic.id, clinic.telegramChatId, personalized, undefined, 'Test', undefined, { source: 'test' }
            );
            if (!result.success) return res.status(400).json({ error: result.error });
            return res.json({ success: true, sentText: personalized });
        }

        // SMS
        const target = phone || clinic.ownerPhone;
        if (!target) return res.status(400).json({ error: 'Test uchun telefon raqamini kiriting' });
        const result = await smsService.sendSms(clinic.id, target, personalized);
        if (!result.success) return res.status(400).json({ error: result.error });
        res.json({ success: true, sentText: personalized });
    } catch (error: any) {
        console.error('Test send error:', error);
        res.status(500).json({ error: 'Test yuborishda xatolik: ' + error.message });
    }
});

// Fonda ketayotgan bulk yuborish holati
app.get('/api/messages/bulk-status', authenticateToken, async (req, res) => {
    const clinicId = getScopedClinicId(req);
    if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
    const job = bulkJobs.get(clinicId as string);
    if (!job) return res.json({ active: false });
    res.json({ active: true, ...job });
});

// Yagona tarix (Telegram + SMS) + statistika.
// `status` filtri serverda qo'llanadi — aks holda limit ichiga tushmagan xatolar
// ro'yxatda ko'rinmay, statistikadagi son bilan ziddiyat hosil qilardi.
app.get('/api/messages/logs', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const limit = Math.min(parseInt(req.query.limit as string) || 200, 500);
        const statusParam = req.query.status as string | undefined;
        const statusFilter = statusParam === 'sent' ? { status: 'Sent' }
            : statusParam === 'failed' ? { status: 'Failed' }
                : {};

        const [logs, total, sentCount, failedCount] = await Promise.all([
            prisma.telegramLog.findMany({
                where: { clinicId: clinicId as string, ...statusFilter },
                include: { patient: { select: { id: true, firstName: true, lastName: true, phone: true } } },
                orderBy: { sentAt: 'desc' },
                take: limit
            }),
            prisma.telegramLog.count({ where: { clinicId: clinicId as string } }),
            prisma.telegramLog.count({ where: { clinicId: clinicId as string, status: 'Sent' } }),
            prisma.telegramLog.count({ where: { clinicId: clinicId as string, status: 'Failed' } }),
        ]);
        res.json({ logs, stats: { total, sent: sentCount, failed: failedCount } });
    } catch (error) {
        res.status(500).json({ error: 'Tarixni olishda xatolik' });
    }
});

// Xato xabarlarni qayta yuborish.
// Urinishdan keyin eski yozuv 'Retried' ga o'tadi — aks holda "Xato" hisoblagichi
// hech qachon kamaymay, bir xil xabarni cheksiz qayta yuborish mumkin bo'lardi.
// Yangi urinish natijasi (Sent yoki Failed) sendUnified tomonidan alohida log qilinadi.
app.post('/api/messages/retry', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('messages', 'bulk'), "ko'p bemorga xabar yuborish"))) return;
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const { logIds } = req.body;
        if (!Array.isArray(logIds) || logIds.length === 0) return res.status(400).json({ error: 'Loglar tanlanmagan' });

        const clinic = await prisma.clinic.findUnique({ where: { id: clinicId as string } });
        if (!clinic) return res.status(404).json({ error: 'Klinika topilmadi' });

        const logs = await prisma.telegramLog.findMany({
            where: { id: { in: logIds }, clinicId: clinicId as string, status: 'Failed' },
            include: { patient: true }
        });

        let success = 0;
        let failed = 0;
        let skipped = 0;
        for (const log of logs) {
            // Bemori yoki matni yo'q yozuvni qayta yuborib bo'lmaydi — sababini yozib qo'yamiz
            if (!log.patient || !log.message) {
                skipped++;
                await prisma.telegramLog.update({
                    where: { id: log.id },
                    data: { error: 'Qayta yuborib bo\'lmaydi: bemor yoki xabar matni saqlanmagan' }
                }).catch(() => { });
                continue;
            }
            const channel = (log.channel === 'sms' ? 'sms' : 'telegram') as 'sms' | 'telegram';
            const result = await sendUnified(clinic, log.patient, log.message, { channel, source: 'retry', type: log.type });
            if (result.success) success++; else failed++;
            await prisma.telegramLog.update({
                where: { id: log.id },
                data: { status: 'Retried' }
            }).catch((err: any) => console.error('Retry log update error:', err));
        }
        res.json({ retried: logs.length, success, failed, skipped });
    } catch (error) {
        console.error('Retry error:', error);
        res.status(500).json({ error: 'Qayta yuborishda xatolik' });
    }
});

// ──────────────────────────────────────────────────────────────────────────────

// Patient Reviews
app.get('/api/clinics/:id/reviews', authenticateToken, async (req, res) => {
    try {
        if (!canAccessClinic(req, req.params.id)) return res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
        const reviews = await prisma.review.findMany({
            where: {
                appointment: { clinicId: req.params.id }
            },
            include: {
                appointment: {
                    include: { patient: true, doctor: true }
                }
            },
            orderBy: { createdAt: 'desc' }
        });
        res.json(reviews);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch reviews' });
    }
});

// ─── AI (1-bosqich: bilim yordamchisi) ───────────────────────────────────────
// Bu bosqichda AI klinika bazasiga UMUMAN kirmaydi — faqat umumiy stomatologik
// va marketing bilimi. Shuning uchun bemor ma'lumoti hech qachon modelga
// yuborilmaydi va tenant izolyatsiyasi bu yerda muammo emas.
const aiService = require('./aiService');
const aiPrompts = require('./ai/prompts');

// Oddiy xotiradagi rate limiter. Public endpoint LLM'ga ulangani uchun
// himoyasiz qoldirilsa, birinchi bot butun oylik bepul limitni yoqib yuboradi.
const aiRateBuckets = new Map<string, { count: number; resetAt: number }>();

const aiRateLimit = (key: string, limit: number, windowMs: number): boolean => {
    const now = Date.now();
    const bucket = aiRateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
        aiRateBuckets.set(key, { count: 1, resetAt: now + windowMs });
        return true;
    }
    if (bucket.count >= limit) return false;
    bucket.count++;
    return true;
};

// Xotira o'sib ketmasligi uchun muddati o'tgan yozuvlarni vaqti-vaqti bilan tozalaymiz.
setInterval(() => {
    const now = Date.now();
    for (const [k, v] of aiRateBuckets) {
        if (now > v.resetAt) aiRateBuckets.delete(k);
    }
}, 10 * 60 * 1000).unref?.();

const DENTAL_ADVISOR_PROMPTS: Record<string, string> = {
    treatment_plan:
        'Sen tajribali stomatolog-maslahatchisan. Berilgan klinik holat asosida ' +
        'bosqichma-bosqich davolash rejasini tuz: tashxis taxmini, bosqichlar, ' +
        'taxminiy seanslar soni va profilaktika. Qisqa va aniq yoz.',
    sms_generator:
        'Sen stomatologiya klinikasining marketing mutaxassisisan. Bemorga ' +
        'yuboriladigan qisqa, samimiy va bosim o\'tkazmaydigan SMS matnini yoz. ' +
        '160 belgidan oshmasin, spam ohangidan qoch.',
    staff_optimization:
        'Sen klinika boshqaruvi bo\'yicha maslahatchisan. Berilgan muammo uchun ' +
        'amaliy, bugundan qo\'llasa bo\'ladigan 3-5 ta yechim taklif qil.',
};

// Landing sahifasidagi demo. Autentifikatsiyasiz — shuning uchun IP bo'yicha
// qattiq cheklangan va javob uzunligi kichik.
app.post('/api/ai/dental-advisor', async (req: any, res: any) => {
    try {
        const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim()
            || req.socket?.remoteAddress || 'unknown';

        if (!aiRateLimit(`advisor:${ip}`, 5, 60 * 60 * 1000)) {
            return res.status(429).json({
                success: false,
                message: 'So\'rovlar chegarasiga yetdingiz. Bir soatdan keyin qayta urinib ko\'ring.',
            });
        }

        const { topic, inputData } = req.body || {};
        const systemPrompt = DENTAL_ADVISOR_PROMPTS[topic];
        if (!systemPrompt) {
            return res.status(400).json({ success: false, message: 'Noto\'g\'ri mavzu tanlandi.' });
        }
        if (!inputData || typeof inputData !== 'string' || inputData.trim().length < 10) {
            return res.status(400).json({ success: false, message: 'Iltimos, holatni batafsilroq yozing.' });
        }

        if (!aiService.isAiConfigured()) {
            return res.status(503).json({
                success: false,
                message: 'AI xizmati hozircha sozlanmagan. Administratorga murojaat qiling.',
            });
        }

        // Widget javobni oddiy matn sifatida chiqaradi (whitespace-pre-wrap),
        // markdown parse qilinmaydi — shuning uchun uni aniq taqiqlaymiz,
        // aks holda foydalanuvchi ** va | belgilarini xom holda ko'radi.
        const formatRule =
            ' Javobni o\'zbek tilida yoz. Faqat oddiy matn ishlat: markdown ' +
            'jadval, ** qalin belgi, ## sarlavha va emoji ISHLATMA. Raqamlangan ' +
            'ro\'yxat va oddiy qatorlar yetarli. 200 so\'zdan oshirma.';

        const response = await aiService.chat(
            [
                { role: 'system', content: systemPrompt + formatRule },
                { role: 'user', content: inputData.slice(0, 2000) },
            ],
            { task: 'chat', maxTokens: 1000, label: `advisor:${topic}` }
        );

        res.json({ success: true, response });
    } catch (error: any) {
        console.error('[AI] dental-advisor xatolik:', error.message);
        res.status(502).json({
            success: false,
            message: 'AI javob bera olmadi. Biroz kutib, qayta urinib ko\'ring.',
        });
    }
});

// Kira olmagan urinishlar DiagEvent'ga tushadi: mijoz "kira olmayapman" deb
// yozganda yordam boti sababni (login yo'q / parol xato / akkaunt o'chirilgan)
// shu yerdan topadi. PAROL HECH QACHON YOZILMAYDI.
//
// Daqiqasiga chegara bor: endpoint ochiq, tasodifiy loginlar bilan urilsa
// jadval axlatga to'lib ketmasin. Chegaradan oshgani shunchaki yozilmaydi.
const LOGIN_DIAG_PER_MINUTE = 60;
let loginDiagWindow = { startedAt: 0, count: 0 };

const noteLoginFailure = (username: string, reason: string, clinicId: string | null) => {
    const now = Date.now();
    if (now - loginDiagWindow.startedAt > 60_000) loginDiagWindow = { startedAt: now, count: 0 };
    if (loginDiagWindow.count >= LOGIN_DIAG_PER_MINUTE) return;
    if (!diagDue(`login:${clinicId || '-'}:${clinicId ? username.slice(0, 80) : ''}`, 10_000)) return;
    loginDiagWindow.count++;
    // Noma'lum login (klinika topilmadi): kiritilgan matn ba'zan xato yozilgan PAROL bo'ladi —
    // saqlanmaydi, kuniga bitta umumiy qatorga yig'iladi.
    const known = clinicId !== null;
    void diag.recordDaily({
        clinicId,
        kind: 'login_failed',
        subject: known ? username.slice(0, 80) : 'noma\'lum login',
        message: known ? reason : 'Bunday login topilmadi',
    });
};

// --- Authentication ---
app.post('/api/auth/login', async (req, res) => {
    try {
        const { username, password } = req.body;

        if (!username || !password) {
            return res.status(400).json({ success: false, error: 'Login va parol kiritilishi shart' });
        }

        const cleanUsername = String(username).trim();
        const cleanPassword = String(password).trim();

        let userPayload = null;
        let responseData = null;
        // Shu login qaysi klinikaga tegishli ekani — parol xato bo'lsa ham qaydda
        // klinika ko'rinsin ("kira olmayapman" degan xodimni topish uchun).
        let knownClinicId: string | null | undefined;
        const loginFailed = (reason: string, clinicId?: string | null) =>
            noteLoginFailure(cleanUsername, reason, clinicId ?? knownClinicId ?? null);

        // Check for super admin (uses env variables with fallback)
        const superAdminUsername = process.env.SUPERADMIN_USERNAME;
        const superAdminPassword = process.env.SUPERADMIN_PASSWORD;

        if (superAdminUsername && superAdminPassword && cleanUsername === superAdminUsername && cleanPassword === superAdminPassword) {
            userPayload = { role: 'SUPER_ADMIN', name: 'Ulugbek (Super Admin)' };
            responseData = {
                success: true,
                role: 'SUPER_ADMIN',
                name: 'Ulugbek (Super Admin)'
            };
        } else {
            if (!superAdminUsername || !superAdminPassword) {
                console.warn('⚠️ WARNING: Superadmin credentials are not configured in .env file!');
            }
            // Helper function to verify and seamlessly upgrade passwords
            const verifyAndUpgradePassword = async (user: any, modelName: string, idField: string = 'id') => {
                let isValid = false;
                if (!user.password) return false;

                // Check if it's already a bcrypt hash (starts with $2a$, $2b$, $2y$)
                if (user.password.startsWith('$2a$') || user.password.startsWith('$2b$')) {
                    isValid = await bcrypt.compare(cleanPassword, user.password);
                } else {
                    // Legacy plaintext check
                    if (user.password === cleanPassword) {
                        isValid = true;
                        // Seamless upgrade: hash the plaintext password and save it
                        try {
                            const salt = await bcrypt.genSalt(10);
                            const hashedPassword = await bcrypt.hash(cleanPassword, salt);
                            await (prisma[modelName] as any).update({
                                where: { [idField]: user[idField] },
                                data: { password: hashedPassword }
                            });
                            console.log(`Seamlessly upgraded password mapping for ${modelName} ${user.username}`);
                        } catch (e) {
                            console.error(`Failed to upgrade password for ${modelName} ${user.username}`, e);
                        }
                    }
                }
                return isValid;
            };

            // Check for clinic admin in database
            const clinic = await prisma.clinic.findUnique({
                where: { username: cleanUsername },
                include: { plan: true }
            });

            if (clinic) knownClinicId = clinic.id;
            if (clinic && await verifyAndUpgradePassword(clinic, 'clinic')) {
                if (clinic.status !== 'Active') {
                    loginFailed('Klinika bloklangan (holati: ' + clinic.status + ')', clinic.id);
                    return res.status(403).json({
                        success: false,
                        error: 'Klinika bloklangan yoki kutilmoqda'
                    });
                }
                userPayload = { role: 'CLINIC_ADMIN', name: clinic.adminName, clinicId: clinic.id };
                responseData = {
                    success: true,
                    role: 'CLINIC_ADMIN',
                    name: clinic.adminName,
                    clinicId: clinic.id,
                    clinicName: clinic.name,
                    botUsername: clinic.botToken ? (await botManager.getBotUsername(clinic.id)) : null
                };
            } else if (!clinic) {
                // Login klinikaniki bo'lsa-yu parol xato bo'lsa — xodimlar qidirilmaydi. Ilgari shu login
                // bilan o'chirilgan shifokor bo'lsa, klinika rahbari "Shifokor bloklangan" deb adashardi
                // (2026-10-31, demoklinikaadmin). Endi oxirida "Login yoki parol noto'g'ri" chiqadi.
                // Check for doctor
                const doctor = await prisma.doctor.findUnique({
                    where: { username: cleanUsername },
                    include: { clinic: true }
                });

                if (doctor) knownClinicId = doctor.clinicId;
                if (doctor && await verifyAndUpgradePassword(doctor, 'doctor')) {
                    if (doctor.status !== 'Active') {
                        loginFailed("Shifokor akkaunti o'chirib qo'yilgan", doctor.clinicId);
                        return res.status(403).json({ success: false, error: 'Shifokor bloklangan' });
                    }
                    if (doctor.clinic && doctor.clinic.status === 'Deleted') {
                        loginFailed("Klinika tizimdan o'chirilgan", doctor.clinicId);
                        return res.status(403).json({ success: false, error: 'Klinika tizimdan o\'chirilgan' });
                    }
                    userPayload = { role: 'DOCTOR', name: `${doctor.firstName} ${doctor.lastName}`, clinicId: doctor.clinicId, doctorId: doctor.id };
                    responseData = {
                        success: true,
                        role: 'DOCTOR',
                        name: `${doctor.firstName} ${doctor.lastName}`,
                        clinicId: doctor.clinicId,
                        doctorId: doctor.id
                    };
                } else {
                    // Check for receptionist
                    const receptionist = await prisma.receptionist.findUnique({
                        where: { username: cleanUsername },
                        include: { clinic: true }
                    });

                    if (receptionist) knownClinicId = receptionist.clinicId;
                    if (receptionist && await verifyAndUpgradePassword(receptionist, 'receptionist')) {
                        if (receptionist.status !== 'Active') {
                            loginFailed("Resepshn akkaunti o'chirib qo'yilgan", receptionist.clinicId);
                            return res.status(403).json({ success: false, error: 'Resepshn bloklangan' });
                        }
                        if (receptionist.clinic && receptionist.clinic.status === 'Deleted') {
                            loginFailed("Klinika tizimdan o'chirilgan", receptionist.clinicId);
                            return res.status(403).json({ success: false, error: 'Klinika tizimdan o\'chirilgan' });
                        }
                        userPayload = { role: 'RECEPTIONIST', name: `${receptionist.firstName} ${receptionist.lastName}`, clinicId: receptionist.clinicId, receptionistId: receptionist.id };
                        responseData = {
                            success: true,
                            role: 'RECEPTIONIST',
                            name: `${receptionist.firstName} ${receptionist.lastName}`,
                            clinicId: receptionist.clinicId,
                            receptionistId: receptionist.id
                        };
                    }

                    if (!userPayload) {
                        // Check for lab technician
                        const labTech = await (prisma as any).labTechnician.findUnique({
                            where: { username: cleanUsername },
                            include: { clinic: true }
                        });

                        if (labTech) knownClinicId = labTech.clinicId;
                        if (labTech && labTech.password && await verifyAndUpgradePassword(labTech, 'labTechnician')) {
                            if (labTech.status !== 'Active') {
                                loginFailed("Laborant akkaunti o'chirib qo'yilgan", labTech.clinicId);
                                return res.status(403).json({ success: false, error: 'Lab texnik akkaunti faol emas' });
                            }
                            userPayload = { role: 'LAB_TECHNICIAN', name: `${labTech.firstName} ${labTech.lastName}`, clinicId: labTech.clinicId, technicianId: labTech.id };
                            responseData = {
                                success: true,
                                role: 'LAB_TECHNICIAN',
                                name: `${labTech.firstName} ${labTech.lastName}`,
                                clinicId: labTech.clinicId,
                                technicianId: labTech.id
                            };
                        }
                    }

                    if (!userPayload) {
                        // Check for sales agent
                        const salesAgent = await prisma.salesAgent.findUnique({
                            where: { username: cleanUsername.toLowerCase() }
                        });

                        if (salesAgent && await verifyAndUpgradePassword(salesAgent, 'salesAgent')) {
                            if (salesAgent.status !== 'Active') {
                                return res.status(403).json({ success: false, error: 'Sotuvchi akkaunti faol emas' });
                            }
                            userPayload = { role: 'SALES_AGENT', name: salesAgent.name, salesAgentId: salesAgent.id };
                            responseData = {
                                success: true,
                                role: 'SALES_AGENT',
                                name: salesAgent.name,
                                salesAgentId: salesAgent.id
                            };
                        }
                    }
                }
            }
        }

        if (userPayload && responseData) {
            const token = jwt.sign(userPayload, JWT_SECRET, { expiresIn: TOKEN_TTL });
            auditLogin(userPayload);
            return res.json({ ...responseData, token });
        }

        // Invalid credentials
        loginFailed(knownClinicId !== undefined ? "Parol noto'g'ri" : 'Bunday login topilmadi');
        return res.status(401).json({
            success: false,
            error: 'Login yoki parol noto\'g\'ri'
        });
    } catch (error: any) {
        console.error('Login error:', error);
        res.status(500).json({
            success: false,
            error: 'Tizimga kirishda xatolik yuz berdi',
            details: error.message // Added for debugging
        });
    }
});

// --- Patients ---
app.get('/api/patients', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) {
            return res.status(400).json({ error: 'clinicId is required' });
        }

        const user = (req as any).user;
        const whereClause: any = { clinicId: clinicId as string, ...branchListScope(req, { shared: true }) };
        if (user?.role === 'DOCTOR' && user?.doctorId) {
            // Klinika "shifokor hammani ko'rsin" deb sozlagan bo'lsa, cheklov qo'yilmaydi.
            if (!(await doctorSeesAllPatients(clinicId as string))) {
                whereClause.doctorId = user.doctorId;
            }
        }

        const patients = await prisma.patient.findMany({
            where: whereClause,
            orderBy: { createdAt: 'desc' }, // Eng yangi bemorlar birinchi (id UUID bo'lgani uchun vaqt tartibini bermaydi)
            include: { doctor: { select: { firstName: true, lastName: true } } }
        });
        // doctorName frontend uchun hisoblab beriladi (bazada bunday maydon yo'q)
        res.json(patients.map(({ doctor, ...p }: any) => ({
            ...p,
            doctorName: doctor ? `${doctor.lastName} ${doctor.firstName}` : null
        })));
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch patients' });
    }
});

// --- DHP (davlat platformasi) identifikatorlari ---
// JSHSHIR: faqat raqamlar, 14 ta. Bo'sh — null. Noto'g'ri uzunlik — xato, chunki
// DHP bemorni aynan shu raqam bo'yicha taniydi; xato raqam keyin sinxronda qaytadi.
function normalizePinfl(raw: unknown): { value: string | null; error?: string } {
    if (raw === undefined || raw === null) return { value: null };
    const digits = String(raw).replace(/\D/g, '');
    if (!digits) return { value: null };
    if (digits.length !== 14) return { value: null, error: "JSHSHIR 14 ta raqamdan iborat bo'lishi kerak" };
    return { value: digits };
}
// Pasport: bo'shliqsiz, katta harf (AA1234567). Bo'sh — null.
function normalizePassport(raw: unknown): string | null {
    const s = String(raw ?? '').replace(/\s+/g, '').toUpperCase();
    return s || null;
}
// Viloyat (4 raqam) va tuman (7 raqam, viloyat kodi bilan boshlanadi) — DHP SOATO kodlari.
// Mos kelmasa tuman tashlab yuboriladi, xato emas: manzil ixtiyoriy.
function normalizeRegion(regionCode: unknown, districtCode: unknown): { regionCode: string | null; districtCode: string | null } {
    const region = /^\d{4}$/.test(String(regionCode ?? '')) ? String(regionCode) : null;
    const district = region && /^\d{7}$/.test(String(districtCode ?? '')) && String(districtCode).startsWith(region)
        ? String(districtCode) : null;
    return { regionCode: region, districtCode: district };
}

app.post('/api/patients', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('patients', 'card', 'create'), "bemor qo'shish"))) return;
        const { firstName, lastName, phone, clinicId, dob, gender, medicalHistory, pinfl, address, secondaryPhone, passport, regionCode, districtCode } = req.body;

        // 1. Validate required fields
        if (!firstName || !lastName || !phone) {
            return res.status(400).json({ error: 'Ism, familiya va telefon raqam kiritilishi shart.' });
        }

        if (!clinicId) {
            return res.status(400).json({ error: 'Klinika aniqlanmadi (Tizim xatoligi). Iltimos, sahifani yangilab qayta urining.' });
        }

        // 2. Validate format
        const pinflCheck = normalizePinfl(pinfl);
        if (pinflCheck.error) return res.status(400).json({ error: pinflCheck.error });

        // 3. Create Patient
        const user = (req as any).user;
        let assignedDoctorId = req.body.doctorId || null;
        if (user?.role === 'DOCTOR' && user?.doctorId) {
            assignedDoctorId = user.doctorId;
        }

        const branchId = await resolveBranchId(req, clinicId);
        const patient = await prisma.patient.create({
            data: {
                firstName,
                lastName,
                phone,
                clinicId,
                branchId,
                dob: dob || '',
                gender: gender || 'Male',
                medicalHistory: medicalHistory || '',
                status: 'Active',
                lastVisit: 'Never',
                doctorId: assignedDoctorId,
                pinfl: pinflCheck.value ?? '',
                passport: normalizePassport(passport),
                ...normalizeRegion(regionCode, districtCode),
                address: address || null,
                secondaryPhone: secondaryPhone || null
            }
        });
        dhp.enqueueSafe(clinicId, 'Patient', patient.id);
        // Shifokorga Telegram: sizga yangi bemor biriktirildi (javobni kutdirmaydi)
        void doctorAlerts.patientAssigned(patient, user?.doctorId);
        res.json(patient);
    } catch (error: any) {
        console.error('Patient creation error:', error);

        // Handle specific Prisma errors
        if (error.code === 'P2002') {
            // Unique constraint violation (e.g. if we had unique phone per clinic)
            return res.status(400).json({ error: 'Ushbu ma\'lumotga ega bemor allaqachon mavjud.' });
        }
        if (error.code === 'P2003') {
            return res.status(400).json({ error: 'Bog\'liq ma\'lumotlar (klinika) topilmadi.' });
        }

        res.status(500).json({ error: 'Bemor yaratishda xatolik yuz berdi: ' + (error.message || 'Noma\'lum xatolik') });
    }
});

// ─── Bemorlarni Excel'dan yuklash ────────────────────────────────────────────
// Ilgari eski bazani ko'chirish qo'lda, bir martalik skript bilan qilinardi
// (backend/scripts/import_patients*.cjs). Endi klinika o'zi yuklaydi:
// Bemorlar → "Excel'dan yuklash". Qoidalar (majburiy maydonlar, takrorlar,
// sana va telefon ko'rinishi) backend/patientImport.ts da.
// `dryRun: true` — hech narsa yozmasdan natijani oldindan ko'rsatadi.
const { importPatients, MAX_IMPORT_ROWS } = require('./patientImport');
const { auditBulkCreate } = require('./audit');
// Bir klinikada bir vaqtda bitta yuklash: ikki so'rov parallel ketsa ikkalasi ham
// "bunday bemor yo'q" deb ko'rib, bir xil bemorni ikki marta qo'shardi.
const importsInProgress = new Set<string>();

app.post(PATIENT_IMPORT_PATH, authenticateToken, jsonBodyLarge, async (req: any, res: any) => {
    let lockedClinic: string | null = null;
    try {
        const user = req.user;
        if (!['CLINIC_ADMIN', 'RECEPTIONIST', 'SUPER_ADMIN'].includes(user?.role)) {
            return res.status(403).json({ error: "Ruxsat yo'q: bemorlarni yuklash" });
        }
        if (!(await allow(req, res, p => p.can('patients', 'card', 'create'), "bemor qo'shish"))) return;
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'Klinika aniqlanmadi' });

        const rows = req.body?.rows;
        if (!Array.isArray(rows) || rows.length === 0) return res.status(400).json({ error: "Yuklanadigan qatorlar yo'q" });
        if (rows.length > MAX_IMPORT_ROWS) {
            return res.status(400).json({ error: `Bir martada ko'pi bilan ${MAX_IMPORT_ROWS} ta qator yuklash mumkin` });
        }
        // 20 000 qatorli fayl 80 ta so'rov (40 tekshiruv + 40 yuklash) — bir necha faylga yetadi
        if (!aiRateLimit(`patient-import:${clinicId}`, 400, 60 * 60 * 1000)) {
            return res.status(429).json({ error: "Juda ko'p so'rov. Biroz kutib, qayta urinib ko'ring." });
        }

        const dryRun = !!req.body?.dryRun;
        if (!dryRun) {
            if (importsInProgress.has(clinicId)) {
                return res.status(409).json({ error: 'Boshqa yuklash hali tugamadi. Biroz kutib, davom ettiring.' });
            }
            importsInProgress.add(clinicId);
            lockedClinic = clinicId;
        }
        const branchId = dryRun ? null : await resolveBranchId(req, clinicId);
        const result = await importPatients(prisma, clinicId, rows, { dryRun, branchId });
        if (result.createdIds.length) auditBulkCreate(user, clinicId, 'Patient', `Excel'dan yuklandi: ${result.createdIds.length} ta bemor`);
        res.json({ success: true, created: result.created, duplicates: result.duplicates, invalid: result.invalid });

        // Davlat platformasiga (DHP) ulangan klinikada yangi bemorlar navbatga qo'yiladi.
        // Javobdan keyin va BITTALAB: yuzlab so'rov birdan ketsa baza ulanishlari tugab qoladi.
        // Klinika DHP ga ulanmagan bo'lsa birinchi urinishdayoq to'xtaydi.
        void (async () => {
            for (const id of result.createdIds) {
                if (!(await dhp.enqueue(clinicId, 'Patient', id))) break;
            }
        })().catch((e: any) => console.error('[DHP] import navbati:', e?.message || e));
    } catch (error: any) {
        console.error('Patient import error:', error?.message);
        if (!res.headersSent) res.status(500).json({ error: 'Bemorlarni yuklashda xatolik yuz berdi' });
    } finally {
        if (lockedClinic) importsInProgress.delete(lockedClinic);
    }
});

app.get('/api/patients/:id', authenticateToken, async (req, res) => {
    try {
        const patient = await prisma.patient.findUnique({
            where: { id: req.params.id }
        });
        if (!patient) return res.status(404).json({ error: 'Patient not found' });
        // Egalik: boshqa klinika bemorini ko'rishni bloklash
        if ((req as any).user?.role !== 'SUPER_ADMIN' && patient.clinicId !== (req as any).user?.clinicId) {
            return res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
        }
        res.json(patient);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch patient' });
    }
});

// Bir nechta bemorni filialga biriktirish (yoki filialdan chiqarish).
// Bittalab tahrirlash mavjud klinika uchun yaroqsiz: yuzlab bemorni
// birma-bir ochib chiqishga to'g'ri kelardi.
app.post('/api/patients/assign-branch', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('patients', 'card', 'edit'), "bemor kartasini tahrirlash"))) return;
        // Bemorni filiallar orasida ko'chirish — faqat klinika egasi: aks holda resepshn
        // boshqa filial bemorlarini o'ziga tortib olishi (yoki o'zinikini yashirishi) mumkin edi
        if (!canAssignStaffBranch(req)) return res.status(403).json({ error: 'Bemorlarni filialga faqat klinika egasi biriktiradi' });
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });

        const ids: string[] = Array.isArray(req.body?.patientIds)
            ? req.body.patientIds.map((x: any) => String(x)).filter(Boolean)
            : [];
        if (ids.length === 0) return res.status(400).json({ error: 'Bemor tanlanmagan' });

        // Bo'sh branchId — "filialdan chiqarish" (yozuv umumiy bo'lib qoladi).
        let branchId: string | null = null;
        if (req.body?.branchId) {
            const branch = await prisma.branch.findFirst({
                where: { id: String(req.body.branchId), clinicId, status: 'Active' },
                select: { id: true },
            });
            if (!branch) return res.status(400).json({ error: 'Filial topilmadi' });
            branchId = branch.id;
        }

        // clinicId shartda turibdi — begona klinika bemorining id'si yuborilsa
        // u shunchaki topilmaydi, ya'ni yangilanmaydi.
        const result = await prisma.patient.updateMany({
            where: { id: { in: ids }, clinicId },
            data: { branchId },
        });
        res.json({ updated: result.count, branchId });
    } catch (error: any) {
        console.error('Patient branch assign error:', error);
        res.status(500).json({ error: error.message || 'Failed to assign branch' });
    }
});

app.put('/api/patients/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await assertOwnership(req, res, 'patient', req.params.id))) return;
        // Ruxsatlar: faqat kasallik tarixi, faqat surat yoki karta ma'lumotlari
        {
            const perm = await permsOf(req);
            const body: any = req.body || {};
            const keys = Object.keys(body).filter(k => body[k] !== undefined);
            const historyOnly = keys.length > 0 && keys.every(k => k === 'medicalHistory');
            const photoOnly = keys.length > 0 && keys.every(k => k === 'avatarUrl' || k === 'portraitUrl');
            if (historyOnly) {
                if (!perm.can('patients', 'history', 'edit')) return denyPerm(res, "kasallik tarixini o'zgartirish");
            } else if (photoOnly) {
                if (!(perm.can('patients', 'card', 'edit') || perm.can('patients', 'card', 'create') || perm.can('patients', 'photos', 'create'))) return denyPerm(res, 'surat yuklash');
            } else {
                if (!perm.can('patients', 'card', 'edit')) return denyPerm(res, 'bemor kartasini tahrirlash');
                // Kasallik tarixini tahrirlash ruxsati bo'lmasa, umumiy formadan ham o'zgarmaydi
                if (!perm.can('patients', 'history', 'edit')) delete body.medicalHistory;
            }
        }
        const { firstName, lastName, phone, dob, lastVisit, status, gender, medicalHistory, address, telegramChatId, secondaryPhone, clinicId, avatarUrl, portraitUrl, doctorId, pinfl, passport, regionCode, districtCode } = req.body;
        const updateData: any = {};
        if (firstName !== undefined) updateData.firstName = firstName;
        if (lastName !== undefined) updateData.lastName = lastName;
        if (phone !== undefined) updateData.phone = phone;
        if (dob !== undefined) updateData.dob = dob;
        if (lastVisit !== undefined) updateData.lastVisit = lastVisit;
        if (status !== undefined) updateData.status = status;
        if (gender !== undefined) updateData.gender = gender;
        if (medicalHistory !== undefined) updateData.medicalHistory = medicalHistory;
        if (address !== undefined) updateData.address = address;
        if (telegramChatId !== undefined) updateData.telegramChatId = telegramChatId;
        if (secondaryPhone !== undefined) updateData.secondaryPhone = secondaryPhone;
        if (clinicId !== undefined) updateData.clinicId = clinicId;
        if (avatarUrl !== undefined) updateData.avatarUrl = avatarUrl;
        if (portraitUrl !== undefined) updateData.portraitUrl = portraitUrl;
        if (doctorId !== undefined) updateData.doctorId = doctorId === "" ? null : doctorId;
        if (pinfl !== undefined) {
            const pinflCheck = normalizePinfl(pinfl);
            if (pinflCheck.error) return res.status(400).json({ error: pinflCheck.error });
            updateData.pinfl = pinflCheck.value ?? '';
        }
        if (passport !== undefined) updateData.passport = normalizePassport(passport);
        if (regionCode !== undefined || districtCode !== undefined) Object.assign(updateData, normalizeRegion(regionCode, districtCode));
        // Filialni o'zgartirish faqat aniq so'ralganda (body), sarlavhadan emas:
        // aks holda boshqa filialda turib bemor ismini tahrirlash uni ko'chirib yuborardi.
        // Ko'chirishni faqat klinika egasi qiladi; boshqalarning branchId'si e'tiborsiz qoladi.
        if (req.body.branchId !== undefined && canAssignStaffBranch(req)) {
            updateData.branchId = req.body.branchId
                ? await resolveBranchId({ body: { branchId: req.body.branchId } }, (req as any).user?.clinicId || clinicId || null)
                : null;
        }
        // Filialga bog'langan resepshn filialsiz (bot/saytdan kelgan) bemorni tahrirlasa — o'z filialiga oladi
        if ((req as any).branchLock && updateData.branchId === undefined) {
            const cur = await prisma.patient.findUnique({ where: { id: req.params.id }, select: { branchId: true } });
            if (cur) claimSharedBranch(req, cur.branchId, updateData);
        }

        // Shifokor almashdimi — yangi shifokorga xabar uchun eski qiymat kerak
        const prevDoctorId = updateData.doctorId !== undefined
            ? (await prisma.patient.findUnique({ where: { id: req.params.id }, select: { doctorId: true } }))?.doctorId ?? null
            : undefined;

        const patient = await prisma.patient.update({
            where: { id: req.params.id },
            data: updateData
        });
        dhp.enqueueSafe(patient.clinicId, 'Patient', patient.id);
        if (prevDoctorId !== undefined && patient.doctorId && patient.doctorId !== prevDoctorId) {
            void doctorAlerts.patientAssigned(patient, (req as any).user?.doctorId);
        }
        res.json(patient);
    } catch (error) {
        res.status(500).json({ error: 'Failed to update patient' });
    }
});

app.delete('/api/patients/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('patients', 'card', 'delete'), "bemorni o'chirish"))) return;
        if (!(await assertOwnership(req, res, 'patient', req.params.id))) return;
        await prisma.patient.update({
            where: { id: req.params.id },
            data: { status: 'Archived' }
        });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Failed to delete patient' });
    }
});

// --- Appointments ---
app.get('/api/appointments', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) {
            return res.status(400).json({ error: 'clinicId is required' });
        }

        // Ixtiyoriy: faqat bir kun (bosh sahifadagi navbat har 20 soniyada shu kunni so'raydi).
        // Noto'g'ri qiymat e'tiborsiz qoladi — eski xatti-harakat (hamma qabullar).
        const day = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : undefined;
        const appointments = await prisma.appointment.findMany({
            where: { clinicId: clinicId as string, ...branchListScope(req, { shared: true }), ...(day ? { date: day } : {}) },
            include: { review: true },
            orderBy: { date: 'asc' }
        });
        res.json(appointments);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch appointments' });
    }
});

app.post('/api/appointments', authenticateToken, async (req, res) => {
    try {
        {
            // Tugagan tashrifni yozish (shifokor qabulni yakunlaganda) — klinik ish, kalendar emas
            const st = String(req.body?.status || '');
            const ok = st === 'Completed' || st === 'Checked-In'
                ? await allow(req, res, p => p.menu('patients') || p.can('calendar', 'appts', 'create'), "tashrifni yozish")
                : await allow(req, res, p => p.can('calendar', 'appts', 'create'), "qabul yozish");
            if (!ok) return;
        }
        const { patientId, date, time, notes, clinicId } = req.body;

        // 1. Check for existing appointment for this patient on this date
        // This prevents creating duplicate appointments due to frontend race conditions or network lag
        const existingAppointment = await prisma.appointment.findFirst({
            where: {
                patientId: patientId,
                date: date,
                status: { not: 'Cancelled' } // Only check active appointments
            }
        });

        if (existingAppointment) {
            console.log(`⚠️ Prevented duplicate appointment creation for patient ${patientId} on ${date}. Merging instead.`);

            // Check if notes already contain the new information to avoid appending duplicates
            const currentNotes = existingAppointment.notes || '';
            let newNotes = currentNotes;

            // If the incoming notes (e.g., procedures) are not already in the current notes, append them
            if (notes && !currentNotes.includes(notes)) {
                const timestamp = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
                newNotes = currentNotes ? `${currentNotes}\n\nQo'shimcha (${timestamp}):\n${notes}` : notes;

                // Update the existing appointment
                const updatedAppointment = await prisma.appointment.update({
                    where: { id: existingAppointment.id },
                    data: {
                        notes: newNotes,
                        // Optionally update status if needed, but 'Completed' usually stays 'Completed'
                    }
                });
                return res.json(updatedAppointment);
            }

            // If notes are identical/contained, just return the existing one without changes
            return res.json(existingAppointment);
        }

        // 2. If no existing appointment, create a new one
        const { patientName, doctorId, doctorName, type, duration, status, reminderSent } = req.body;
        const branchId = await resolveBranchId(req, clinicId);

        // Bazada "bir bemorga bir kunda bitta qabul" cheklovi bor: o'sha kungi qabul
        // bekor qilingan bo'lsa, yangisi yaratilmaydi (ilgari 500 qaytardi) — bekor
        // qilingani yangi ma'lumot bilan qayta tiklanadi. Kechagi navbat raqami va
        // kabinet belgisi o'chiriladi: bemor navbatga yangidan, yangi raqam bilan tushadi.
        const cancelled = await prisma.appointment.findFirst({
            where: { patientId, date, status: 'Cancelled', ...(clinicId ? { clinicId } : {}) },
        });
        if (cancelled) {
            const revived = await prisma.appointment.update({
                where: { id: cancelled.id },
                // Qayta yozilish — yangi yozilish: "Qabulga yozilganda" xabari yana ketadi
                data: { patientName, doctorId, doctorName, type, time, duration, status, reminderSent: reminderSent ?? false, notes: notes ?? null, sentToCashierAt: null, bookedAt: new Date() },
            });
            if (revived.clinicId) {
                await mutateDeskFlow(revived.clinicId, date, day => {
                    let changed = false;
                    if (day.tickets?.[revived.id]) { delete day.tickets[revived.id]; changed = true; }
                    if (day.entries[revived.id]) { delete day.entries[revived.id]; changed = true; }
                    return changed;
                }).catch((err: any) => console.error('Navbat belgisini tozalab bo\'lmadi:', err?.message || err));
            }
            await linkRecallToAppointment(revived);
            kickTrigger('appointment_booked');
            void doctorAlerts.newAppointment(revived, (req as any).user?.doctorId);
            return res.json(revived);
        }

        const appointment = await prisma.appointment.create({
            data: {
                patientId: patientId,
                patientName,
                doctorId,
                doctorName,
                type,
                date: date,
                time: time,
                duration,
                status,
                reminderSent,
                notes: notes,
                clinicId: clinicId,
                branchId
            }
        });
        // Bemorning ochiq nazorati bo'lsa — shu qabulga bog'lanadi
        await linkRecallToAppointment(appointment);
        // "Qabulga yozilganda" xabari 10 daqiqalik aylanishni kutmasin
        kickTrigger('appointment_booked');
        // Shifokorga Telegram: sizga yangi qabul yozildi
        void doctorAlerts.newAppointment(appointment, (req as any).user?.doctorId);
        res.json(appointment);
    } catch (error) {
        console.error('Failed to create appointment:', error);
        res.status(500).json({ error: 'Failed to create appointment' });
    }
});

app.put('/api/appointments/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await assertOwnership(req, res, 'appointment', req.params.id))) return;
        // Ruxsatlar: holat, izoh va kassaga yuborish — kundalik klinik ish, har doim mumkin.
        // Kun, vaqt, shifokor yoki davomiylikni o'zgartirish — qabulni tahrirlash.
        {
            const perm = await permsOf(req);
            if (!perm.owner) {
                const cur = await prisma.appointment.findUnique({ where: { id: req.params.id }, select: { date: true, time: true, doctorId: true, duration: true } });
                const body: any = req.body || {};
                const moved = cur && (['date', 'time', 'doctorId', 'duration'] as const)
                    .some(k => body[k] !== undefined && String(body[k]) !== String((cur as any)[k]));
                if (moved && !perm.can('calendar', 'appts', 'edit')) return denyPerm(res, "qabulni ko'chirish");
            }
        }
        // Sanitize body to only include valid Appointment fields
        const { patientId, patientName, doctorId, doctorName, type, date, time, duration, status, reminderSent, notes, clinicId, sentToCashierAt } = req.body;
        const updateData: any = {};
        if (patientId !== undefined) updateData.patientId = patientId;
        if (patientName !== undefined) updateData.patientName = patientName;
        if (doctorId !== undefined) updateData.doctorId = doctorId;
        if (doctorName !== undefined) updateData.doctorName = doctorName;
        if (type !== undefined) updateData.type = type;
        if (date !== undefined) updateData.date = date;
        if (time !== undefined) updateData.time = time;
        if (duration !== undefined) updateData.duration = duration;
        if (status !== undefined) updateData.status = status;
        if (reminderSent !== undefined) updateData.reminderSent = reminderSent;
        if (notes !== undefined) updateData.notes = notes;
        if (clinicId !== undefined) updateData.clinicId = clinicId;
        // Kassaga uzatish belgisi: sana yoki null (bekor qilish) qabul qilinadi
        if (sentToCashierAt !== undefined) {
            updateData.sentToCashierAt = sentToCashierAt ? new Date(sentToCashierAt) : null;
        }

        // O'zgarishdan oldingi holat: qo'ng'iroq uchun "nima o'zgardi" kerak
        // (vaqt ko'chdimi, kassaga endi uzatildimi) — yangi qiymatning o'zi buni aytmaydi.
        const before = await prisma.appointment.findUnique({
            where: { id: req.params.id },
            select: { date: true, time: true, sentToCashierAt: true, doctorId: true, branchId: true, patientId: true },
        });
        // Filialsiz (bot/saytdan kelgan) qabulni bog'langan resepshn tahrirlasa — o'z filialiga oladi
        await claimSharedAppointment(req, before, updateData);

        // Update appointment and fetch necessary data for notification
        const appointment = await prisma.appointment.update({
            where: { id: req.params.id },
            data: updateData,
            include: {
                patient: {
                    include: { clinic: true }
                }
            }
        });

        // ── Xodim bildirishnomalari ──
        // Amalni bajargan odamning o'ziga xabar ketmaydi.
        const actorKey = notif.recipientKeyOf((req as any).user);

        // Kassaga uzatildi / uzatish bekor qilindi
        if (sentToCashierAt !== undefined && before) {
            const wasSent = !!before.sentToCashierAt;
            const isSent = !!appointment.sentToCashierAt;
            if (isSent && !wasSent) {
                await notif.paymentToCashier(appointment, actorKey);
            } else if (!isSent && wasSent) {
                await notif.paymentToCashierCancelled(appointment.id);
            }
        }

        // Qabul boshqa shifokorga o'tkazildi — yangi shifokorga Telegram
        if (before && doctorId !== undefined && appointment.doctorId && appointment.doctorId !== before.doctorId) {
            void doctorAlerts.appointmentReassigned(appointment, (req as any).user?.doctorId);
        }

        // Qabul vaqti ko'chirildi — shifokor kunini eski jadval bo'yicha rejalashtirmasin
        if (before && (date !== undefined || time !== undefined)
            && (appointment.date !== before.date || appointment.time !== before.time)) {
            await notif.appointmentMoved(appointment, { date: before.date, time: before.time }, actorKey);
        }

        // Qabul bekor qilindi — vaqt bo'shadi, o'rniga boshqa bemor yozilishi mumkin
        if (status === 'Cancelled') {
            await notif.appointmentCancelled(appointment, 'Bekor qilindi', actorKey);
        }

        // Qabul yakunlandi — bemorning ochiq nazorati (bo'lsa) bajarildi
        if (status === 'Completed') {
            await linkRecallToAppointment({ id: appointment.id, patientId: appointment.patientId, date: appointment.date, status: 'Completed' });
            // Davlat platformasiga tashrif (Encounter) — o'sha kungi tashxis va muolajalar ketidan
            dhp.enqueueSafe(appointment.clinicId, 'Encounter', appointment.id);
        }

        // Kelmagan bemorga xabar.
        // MUHIM: klinikada faol 'no_show' qoidasi bo'lsa, bu yerdan YUBORMAYMIZ —
        // aks holda bemor ikkita xabar oladi (bu yerdagi qat'iy matn + qoidaning
        // shabloni) va SMS uchun ikki marta pul ketadi. Dedupe bu ikkisini
        // ushlay olmaydi, chunki bu yo'lda ruleId yo'q.
        if (status === 'No-Show') {
            const clinic = appointment.patient.clinic as any;
            const hasNoShowRule = await prisma.automationRule.count({
                where: { clinicId: clinic.id, trigger: 'no_show', active: true }
            });

            if (hasNoShowRule === 0) {
                const message = `❗️ Siz ${appointment.date} soat ${appointment.time} dagi qabulga kelmadingiz.\n\nIltimos, klinika bilan bog'lanib keyingi qabul vaqtini aniqlang!\n\n📞 Telefon: ${clinic.phone}`;
                await sendUnified(clinic, appointment.patient, message, { channel: 'auto', source: 'noshow', refId: appointment.id, type: 'NoShow' });
            } else {
                console.log(`[NoShow] ${appointment.id}: faol qoida bor, qat'iy matn o'tkazib yuborildi`);
            }
        }

        // Check if status changed to 'Completed' and send rating request after 1 hour
        if (status === 'Completed' && appointment.patient.telegramChatId && appointment.patient.clinic.botToken) {
            const patientName = appointment.patient.firstName;
            const clinicId = appointment.patient.clinicId;
            const chatId = appointment.patient.telegramChatId;
            const appointmentId = appointment.id;

            console.log(`🕒 Scheduling rating request for ${patientName} in 1 hour.`);

            // 1 hour = 3600000 ms
            setTimeout(async () => {
                try {
                    await botManager.sendRatingRequest(clinicId, chatId, appointmentId, patientName);
                    console.log(`✅ Rating request sent to ${patientName} after 1 hour.`);
                } catch (err) {
                    console.error('Failed to send delayed rating request:', err);
                }
            }, 3600000);
        }

        res.json(appointment);
    } catch (error) {
        console.error('Update appointment error:', error);
        res.status(500).json({ error: 'Failed to update appointment' });
    }
});

app.delete('/api/appointments/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('calendar', 'appts', 'delete'), "qabulni o'chirish"))) return;
        if (!(await assertOwnership(req, res, 'appointment', req.params.id))) return;
        await prisma.appointment.delete({
            where: { id: req.params.id }
        });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Failed to delete appointment' });
    }
});

// Manual Appointment Reminder
app.post('/api/appointments/:id/remind', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('calendar', 'remind'), "eslatma yuborish"))) return;
        if (!(await assertOwnership(req, res, 'appointment', req.params.id))) return;
        const appointment = await prisma.appointment.findUnique({
            where: { id: req.params.id },
            include: { patient: { include: { clinic: true } }, doctor: true }
        });

        if (!appointment || !appointment.patient) {
            return res.status(404).json({ error: 'Appointment or patient not found' });
        }

        const clinic = appointment.patient.clinic as any;

        // Message details
        const date = new Date(appointment.date).toLocaleDateString('uz-UZ');
        const time = appointment.time;
        const doctorName = appointment.doctor ? `${appointment.doctor.firstName} ${appointment.doctor.lastName}` : 'Shifokor';
        const message = `🔔 Eslatma!\n\nHurmatli ${appointment.patient.firstName},\nSizning ${date} kuni soat ${time} da ${doctorName} qabuliga yozilganingizni eslatamiz.\n\nIltimos, kechikmasdan keling!`;

        await sendUnified(clinic, appointment.patient, message, { channel: 'auto', source: 'manual', refId: appointment.id, type: 'Reminder' });

        res.json({ success: true });
    } catch (error) {
        console.error('Reminder error:', error);
        res.status(500).json({ error: 'Failed to send reminder' });
    }
});

// Manual Debt Reminder
app.post('/api/patients/:id/remind-debt', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('patients', 'message'), "bemorga xabar yuborish"))) return;
        if (!(await assertPatientOwnership(req, res, req.params.id))) return;
        const { amount } = req.body;
        const patient = await prisma.patient.findUnique({
            where: { id: req.params.id },
            include: { clinic: true }
        });

        if (!patient) {
            return res.status(404).json({ error: 'Patient not found' });
        }

        const clinic = patient.clinic as any;

        const debtMessage = amount
            ? `sizning ${amount.toLocaleString()} so'm qarzdorligingiz mavjud.`
            : `sizning qarzdorligingiz mavjud.`;

        const message = `💰 To'lov eslatmasi!\n\nHurmatli ${patient.firstName}, ${debtMessage}\n\nIltimos, to'lovni amalga oshiring.`;

        await sendUnified(clinic, patient, message, { channel: 'auto', source: 'debt', type: 'DebtReminder' });

        res.json({ success: true });
    } catch (error) {
        console.error('Debt reminder error:', error);
        res.status(500).json({ error: 'Failed to send debt reminder' });
    }
});

// Manual Custom Message
app.post('/api/patients/:id/send-message', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('patients', 'message'), "bemorga xabar yuborish"))) return;
        if (!(await assertPatientOwnership(req, res, req.params.id))) return;
        const { message } = req.body;
        const patient = await prisma.patient.findUnique({
            where: { id: req.params.id },
            include: { clinic: true }
        });

        if (!patient) {
            return res.status(404).json({ error: 'Patient not found' });
        }

        if (!message) {
            return res.status(400).json({ error: 'Message content is required' });
        }

        // Kanal har bir xabarda tanlanadi (bemor profilidagi oyna).
        // Ilgari Sozlamalardagi umumiy "rejim" hal qilardi: u 'telegram_only'
        // bo'lsa, Eskiz ulangan klinikada ham SMS umuman ketmasdi.
        const requested = req.body?.channel;
        const channel: 'telegram_first' | 'telegram' | 'sms' =
            requested === 'telegram' || requested === 'sms' ? requested : 'telegram_first';

        const clinic = patient.clinic as any;
        const hasTelegram = !!clinic.botToken && !!patient.telegramChatId;
        const hasSms = !!clinic.eskizEmail && !!patient.phone;

        if (channel === 'telegram' && !hasTelegram) {
            return res.status(400).json({ error: !clinic.botToken ? 'Telegram bot ulanmagan' : 'Bemor Telegram botga ulanmagan' });
        }
        if (channel === 'sms' && !hasSms) {
            return res.status(400).json({ error: !clinic.eskizEmail ? 'Eskiz SMS ulanmagan (Sozlamalar → SMS va Telegram)' : 'Bemorda telefon raqami yo\'q' });
        }
        if (!hasTelegram && !hasSms) {
            return res.status(400).json({ error: 'Bemor bilan bog\'lanish imkoni yo\'q (Telegram ham, SMS ham ulangan emas)' });
        }

        // Natija tekshiriladi. Ilgari bu yerda yuborish xato bilan tugasa
        // ham { success: true } qaytardi va foydalanuvchi "yuborildi" deb
        // o'ylardi — xato faqat tarix jurnalida ko'rinardi.
        const result = await sendUnified(clinic, patient, message, { channel, source: 'manual', type: 'Manual' });
        if (!result.success) {
            return res.status(502).json({ error: result.error || 'Xabar yuborilmadi' });
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Send message error:', error);
        res.status(500).json({ error: 'Failed to send message' });
    }
});

// --- Transactions ---
app.get('/api/transactions', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) {
            return res.status(400).json({ error: 'clinicId is required' });
        }

        // Ixtiyoriy: faqat bir kun (bosh sahifa navbatida qabul yakunlanganda so'raladi).
        // Noto'g'ri qiymat e'tiborsiz qoladi — eski xatti-harakat (hamma yozuvlar).
        const day = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : undefined;
        const transactions = await prisma.transaction.findMany({
            // startsWith: eski bo'lib to'lash to'lovlarida sana vaqt bilan saqlangan ("2026-10-03T07:15...")
            where: { clinicId: clinicId as string, ...branchListScope(req), ...(day ? { date: { startsWith: day } } : {}) },
            orderBy: { date: 'desc' }
        });
        res.json(transactions);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch transactions' });
    }
});

// ─── To'lov yozuvini tekshirish ──────────────────────────────────────────────
// Ilgari so'rov tanasi tekshirilmasdan bazaga yozilardi: manfiy summa, noma'lum
// holat, vaqtli sana ("2026-10-03T07:15...Z" — hisobotlar davrning oxirgi kunida
// bunday yozuvni yo'qotardi) va avansdan bor puldan ko'p yechish mumkin edi.
const TX_STATUSES = new Set(['Paid', 'Pending', 'Overdue']);

/** Sana "YYYY-MM-DD" ga keltiriladi; vaqtli sana — klinika (Toshkent) kuniga */
function normalizeTxDate(value: any): string | null {
    const s = String(value ?? '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const d = new Date(s);
    if (!s || isNaN(d.getTime())) return null;
    return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Tashkent' });
}

/** Tanani joyida tozalaydi. Xato bo'lsa matnini qaytaradi. partial — PUT (faqat kelgan maydonlar) */
function sanitizeTransactionInput(body: any, partial: boolean): string | null {
    if (!partial || body.amount !== undefined) {
        const amount = typeof body.amount === 'string' && body.amount.trim() === '' ? NaN : Number(body.amount);
        if (!isFinite(amount) || amount < 0) return "To'lov summasi noto'g'ri";
        body.amount = amount;
    }
    if (!partial || body.status !== undefined) {
        if (!TX_STATUSES.has(body.status)) return "To'lov holati noto'g'ri";
    }
    if (!partial || body.date !== undefined) {
        const date = normalizeTxDate(body.date);
        if (!date) return "To'lov sanasi noto'g'ri";
        body.date = date;
    }
    // Tashrif kuni — ixtiyoriy; noto'g'ri qiymat bo'sh deb olinadi
    if (body.forDate !== undefined) body.forDate = body.forDate ? normalizeTxDate(body.forDate) : null;
    return null;
}

/**
 * Avans qoldig'iga ta'siri: depozit qo'shadi, 'Balance' to'lovi ayiradi. Avansni tanish —
 * backend/shared/debtRules.ts (ekranlar va dentalocal bilan bir xil: "avans", " Avans " ham).
 */
const { isAdvanceDeposit: isAvansDeposit } = require('./shared/debtRules');
const balanceContribution = (tx: any): number => {
    if (isAvansDeposit(tx) && tx.status === 'Paid') return Number(tx.amount) || 0;
    if (tx.type === 'Balance' && tx.status === 'Paid') return -(Number(tx.amount) || 0);
    return 0;
};

app.post('/api/transactions', authenticateToken, async (req, res) => {
    try {
        if (!(await allowPaymentCreate(req, res))) return;
        const actor = (req as any).user;
        // id va vaqt serverda beriladi (qarzni qisman to'lashda eski yozuv nusxalanib,
        // eski createdAt bilan kelardi — to'lov kassada yopilgan smenaga tushib qolardi)
        const { id: _id, createdAt: _createdAt, receivedById: _rbid, receivedByName: _rbn, ...body } = req.body || {};
        const inputError = sanitizeTransactionInput(body, false);
        if (inputError) return res.status(400).json({ error: inputError });

        const scopedClinic = getScopedClinicId(req) || body.clinicId || null;
        if (body.patientId) {
            const patient = await prisma.patient.findUnique({ where: { id: body.patientId }, select: { clinicId: true, balance: true } });
            if (!patient || (scopedClinic && patient.clinicId !== scopedClinic)) {
                return res.status(400).json({ error: 'Bemor topilmadi' });
            }
            // Avansdan to'lash — hisobda bor puldan oshmasin (aks holda qoldiq manfiy bo'lib,
            // farq hech bir qarz ro'yxatida ko'rinmasdi)
            const spend = -balanceContribution(body);
            if (spend > (patient.balance || 0) + 0.5) {
                return res.status(400).json({ error: `Bemor hisobidagi avans yetarli emas: ${Math.round(patient.balance || 0).toLocaleString('ru-RU')} so'm bor` });
            }
        }

        const txBranchId = await resolveBranchId(req, scopedClinic);
        const transaction = await prisma.transaction.create({
            // Pulni kim qabul qilgani serverdan yoziladi — mijoz o'zgartira olmaydi
            data: {
                ...body,
                branchId: txBranchId,
                receivedById: actor?.clinicId ? (actor?.id || actor?.receptionistId || null) : null,
                receivedByName: actor?.name || null,
            }
        });

        // Only Avans deposits and Balance-type payments affect the advance balance
        if (transaction.patientId) {
            const balanceChange = balanceContribution(transaction);
            if (balanceChange !== 0) {
                await prisma.patient.update({
                    where: { id: transaction.patientId },
                    data: { balance: { increment: balanceChange } }
                }).catch((err: any) => console.error('Failed to update patient balance:', err));
            }
        }

        // Muolaja (xizmat) davlat platformasiga — avans/balans emas, faqat klinik xizmat
        dhp.enqueueSafe(transaction.clinicId, 'Procedure', transaction.id);

        // ── Xodim bildirishnomalari ──
        // Kassada yozuv paydo bo'ldi: "kassaga yuborildi" bildirishnomasi endi
        // bajarilgan ish — o'zi yopiladi. Bemor kassa oldida turganda resepshn
        // pulni oladi, qo'ng'iroqda esa hech narsa qolmaydi.
        if (transaction.patientId && transaction.date) {
            const sent = await prisma.appointment.findMany({
                where: {
                    patientId: transaction.patientId,
                    date: transaction.date,
                    NOT: { sentToCashierAt: null },
                },
                select: { id: true },
            });
            for (const a of sent) await notif.paymentToCashierDone(a.id);
        }
        // Pul ataylab qarzga yozildi — klinika egasi buni bilishi kerak
        if (transaction.isDebt) {
            await notif.debtCreated(transaction, notif.recipientKeyOf(actor));
        }

        res.json(transaction);
    } catch (error) {
        res.status(500).json({ error: 'Failed to create transaction' });
    }
});

app.put('/api/transactions/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await assertOwnership(req, res, 'transaction', req.params.id))) return;
        const oldTx = await prisma.transaction.findUnique({ where: { id: req.params.id } });
        if (!oldTx) return res.status(404).json({ error: 'Transaction not found' });

        // Ruxsatlar: to'lanmagan yozuvni to'langan qilish yoki qarzni kamaytirish — bu
        // qarzni yopish (to'lov qabul qilish). Boshqa har qanday o'zgarish — tahrirlash.
        {
            const perm = await permsOf(req);
            if (!perm.owner) {
                const upd: any = req.body || {};
                const changed = ['amount', 'type', 'status', 'date', 'service', 'discountPercent', 'discountAmount', 'patientId', 'doctorId', 'isDebt']
                    .filter(k => upd[k] !== undefined && String(upd[k]) !== String((oldTx as any)[k]));
                const newAmount = Number(upd.amount);
                const collecting = oldTx.status !== 'Paid' && (
                    (upd.status === 'Paid'
                        && changed.every(k => ['status', 'type', 'date', 'amount'].includes(k))
                        && !(newAmount > oldTx.amount))
                    || (changed.length === 1 && changed[0] === 'amount' && newAmount > 0 && newAmount < oldTx.amount)
                );
                if (changed.length > 0 && !(collecting ? perm.flag('money', 'payCreate') : perm.flag('money', 'payEdit'))) {
                    return denyPerm(res, collecting ? "to'lov qabul qilish" : "to'lovni tahrirlash");
                }
            }
        }

        // createdAt va "kim qabul qildi" — tashqaridan o'zgartirilmaydi.
        const { id: _idIgnored, createdAt: _ignored, receivedById: _rid, receivedByName: _rn, ...updateData } = req.body || {};
        const inputError = sanitizeTransactionInput(updateData, true);
        if (inputError) return res.status(400).json({ error: inputError });
        // Tahrir avans qoldig'ini manfiy qilmasin (masalan, usul "Hisobdan"ga o'zgartirilsa)
        if (oldTx.patientId) {
            const delta = balanceContribution({ ...oldTx, ...updateData }) - balanceContribution(oldTx);
            if (delta < 0) {
                const patient = await prisma.patient.findUnique({ where: { id: oldTx.patientId }, select: { balance: true } });
                if (patient && (patient.balance || 0) + delta < -0.5) {
                    return res.status(400).json({ error: `Bemor hisobidagi avans yetarli emas: ${Math.round(patient.balance || 0).toLocaleString('ru-RU')} so'm bor` });
                }
            }
        }
        // Sana ko'chirilsa (masalan, qarz bugun to'landi) vaqt ham yangilanadi —
        // aks holda kassa kitobida bugungi kunda eski vaqt turib qolardi.
        if (updateData.date && updateData.date !== oldTx.date) {
            updateData.createdAt = new Date();
            // Tashrif kuni yo'qolmasin: to'lov sanasi ko'chdi, lekin u o'sha kungi tashrif uchun
            if (!oldTx.forDate && updateData.forDate === undefined) {
                updateData.forDate = String(oldTx.date).slice(0, 10);
            }
        }

        const transaction = await prisma.transaction.update({
            where: { id: req.params.id },
            data: updateData
        });

        // Update patient balance if patientId is linked
        // Only Avans deposits and Balance-type payments affect the advance balance
        if (transaction.patientId) {
            const oldContribution = balanceContribution(oldTx);
            const newContribution = balanceContribution(transaction);
            const adjustment = newContribution - oldContribution;

            if (adjustment !== 0) {
                await prisma.patient.update({
                    where: { id: transaction.patientId },
                    data: { balance: { increment: adjustment } }
                }).catch((err: any) => console.error('Failed to adjust patient balance:', err));
            }
        }

        // ── Xodim bildirishnomalari ──
        // Qarz endi yozildi (eskisida yo'q edi) — adminga. Qarz to'langanda esa
        // yozuv o'zi yopiladi: to'langan qarz hech kimdan ish talab qilmaydi.
        if (transaction.isDebt && !oldTx.isDebt) {
            await notif.debtCreated(transaction, notif.recipientKeyOf((req as any).user));
        }
        if (transaction.status === 'Paid' && oldTx.status !== 'Paid') {
            await notif.resolve(notif.TYPES.DEBT_CREATED, transaction.id);
        }

        // Summa/usul/holat/sana o'zgarsa kassa raqami o'zgaradi — iz qoldiramiz
        const watched = ['amount', 'type', 'status', 'date'];
        const changes = watched
            .filter(k => updateData[k] !== undefined && String(updateData[k]) !== String((oldTx as any)[k]))
            .map(k => `${k}: ${(oldTx as any)[k]} → ${(transaction as any)[k]}`);
        if (changes.length) {
            await writeCashAudit({
                branchId: transaction.branchId ?? null,
                clinicId: transaction.clinicId,
                date: transaction.date,
                action: 'Update',
                entityType: 'Transaction',
                entityId: transaction.id,
                summary: `${transaction.patientName}: ${changes.join(', ')}`,
                user: (req as any).user,
            });
        }

        res.json(transaction);
    } catch (error) {
        console.error('Transaction update error:', error);
        res.status(500).json({ error: 'Failed to update transaction' });
    }
});

/**
 * Qarzni to'lash — qisman yoki to'liq, bitta amal.
 *
 * Ilgari mijoz ikki so'rov yuborardi (yangi "to'landi" yozuvi + qarzni kamaytirish) va
 * qoldiqni O'ZIDAGI eski summadan hisoblardi: ikki qurilmadan bir vaqtda to'lansa yoki
 * ikkinchi so'rov o'tmasa, to'langan + qolgan summa asl qarzdan oshib ketardi.
 * Bu yerda qarz summasi o'zgarmagan bo'lsagina yoziladi (aks holda 409), qisman to'lovning
 * ikkala yozuvi (qarz kamayishi + "to'landi" yozuvi) va avans o'zgarishi bitta tranzaksiyada.
 * Hisob — backend/shared/debtRules.ts (dentalocal da ham aynan shu fayl): qo'shimcha chegirma
 * (`extraDiscount`) berish mumkin, qarz yozilgandagi chegirma yopilgan ulushga qarab bo'linadi.
 * Tashrif kuni (forDate) saqlanadi — to'langan tashrif "to'lov kutilmoqda"ga qaytmaydi.
 */
const { planDebtPayment } = require('./shared/debtRules');

app.post('/api/transactions/:id/pay', authenticateToken, async (req, res) => {
    try {
        const perms = await permsOf(req);
        if (!perms.owner && !perms.flag('money', 'payCreate')) return denyPerm(res, "to'lov qabul qilish");
        if (!(await assertOwnership(req, res, 'transaction', req.params.id))) return;
        const actor = (req as any).user;
        const debt = await prisma.transaction.findUnique({ where: { id: req.params.id } });
        if (!debt) return res.status(404).json({ error: 'Transaction not found' });
        if (debt.status === 'Paid') return res.status(400).json({ error: "Bu qarz allaqachon to'langan" });

        const amount = Number(req.body?.amount);
        const extraDiscount = Math.max(0, Number(req.body?.extraDiscount) || 0);
        if (!isFinite(amount) || amount < 0) return res.status(400).json({ error: "To'lov summasi noto'g'ri" });
        // Oyna ochilgandan beri qarz boshqa joyda o'zgargan bo'lsa — eski summa bilan yozilmasin
        if (req.body?.prevAmount !== undefined && Math.abs(Number(req.body.prevAmount) - debt.amount) > 0.5) {
            return res.status(409).json({ error: "Bu qarz hozirgina boshqa joyda o'zgardi. Sahifani yangilab, qayta urinib ko'ring." });
        }
        if (extraDiscount > 0 && !perms.owner) {
            const max = perms.limit('money', 'discount');
            if (extraDiscount / Math.max(1, debt.amount) * 100 > max + 0.5) {
                return denyPerm(res, max > 0 ? `chegirma ${max}% dan oshmasin` : 'chegirma berish');
            }
        }
        const method = String(req.body?.method || 'Cash');
        const date = normalizeTxDate(req.body?.date) || todayTashkent();
        const plan = planDebtPayment(debt, { paid: amount, extraDiscount, method, today: date });
        if (!plan) return res.status(400).json({ error: "To'lov summasi noto'g'ri" });

        const visitDay = debt.forDate || String(debt.date).slice(0, 10);
        // Yangi to'lov bilan bir xil ruxsatlar (allowPaymentCreate): pulsiz yopish — "bepul deb yopish",
        // o'tgan kunga yozish — faqat ruxsati borlarga (tashrif kunining o'ziga yozish mumkin)
        if (!perms.owner) {
            if (plan.paid <= 0 && !perms.flag('money', 'waive')) return denyPerm(res, 'bepul deb yopish');
            if (date < todayTashkent() && date !== visitDay && !perms.flag('money', 'backdate')) {
                return denyPerm(res, "o'tgan sanaga to'lov yozish");
            }
        }
        const receivedBy = {
            receivedById: actor?.clinicId ? (actor?.id || actor?.receptionistId || null) : null,
            receivedByName: actor?.name || null,
        };
        const paidRow: any = plan.full
            ? { ...debt, ...plan.update }
            : { ...plan.create, patientId: debt.patientId, service: plan.create.service };
        const balanceChange = balanceContribution(paidRow) - (plan.full ? balanceContribution(debt) : 0);

        // Avansdan to'lash — hisobda yetarli bo'lsa
        if (balanceChange < 0 && debt.patientId) {
            const patient = await prisma.patient.findUnique({ where: { id: debt.patientId }, select: { balance: true } });
            if (-balanceChange > (patient?.balance || 0) + 0.5) {
                return res.status(400).json({ error: `Bemor hisobidagi avans yetarli emas: ${Math.round(patient?.balance || 0).toLocaleString('ru-RU')} so'm bor` });
            }
        }

        // Faqat qarz hali shu summada va to'lanmagan bo'lsa (boshqa qurilma o'zgartirmagan bo'lsa)
        const guard = { id: debt.id, amount: debt.amount, status: { not: 'Paid' } };
        const steps: any[] = plan.full
            ? [prisma.transaction.update({
                where: guard,
                data: { ...plan.update, forDate: visitDay, createdAt: new Date(), ...receivedBy },
            })]
            : [
                prisma.transaction.update({ where: guard, data: plan.update }),
                prisma.transaction.create({
                    data: {
                        patientId: debt.patientId, patientName: debt.patientName,
                        doctorId: debt.doctorId, doctorName: debt.doctorName,
                        clinicId: debt.clinicId, branchId: debt.branchId,
                        ...plan.create,
                        forDate: visitDay, isDebt: false,
                        ...receivedBy,
                    },
                }),
            ];
        if (balanceChange !== 0 && debt.patientId) {
            steps.push(prisma.patient.update({ where: { id: debt.patientId }, data: { balance: { increment: balanceChange } } }));
        }

        let results: any[];
        try {
            results = await prisma.$transaction(steps);
        } catch (e: any) {
            if (e?.code === 'P2025') {
                return res.status(409).json({ error: "Bu qarz hozirgina boshqa joyda o'zgardi. Sahifani yangilab, qayta urinib ko'ring." });
            }
            throw e;
        }
        const paidTx = plan.full ? results[0] : results[1];
        const remaining = plan.full ? null : results[0];

        if (plan.full) await notif.resolve(notif.TYPES.DEBT_CREATED, debt.id);

        await writeCashAudit({
            branchId: (debt as any).branchId ?? null,
            clinicId: debt.clinicId, date, action: plan.full ? 'Update' : 'Create', entityType: 'Transaction', entityId: paidTx.id,
            summary: `${debt.patientName}: qarz to'landi ${Math.round(plan.paid).toLocaleString('ru-RU')} so'm`
                + (extraDiscount > 0 ? `, chegirma ${Math.round(Math.min(extraDiscount, debt.amount)).toLocaleString('ru-RU')}` : '')
                + (plan.full ? '' : ` (qoldi ${Math.round(plan.remaining).toLocaleString('ru-RU')})`),
            user: actor,
        });

        res.json({ paid: paidTx, remaining });
    } catch (error) {
        console.error('Debt payment error:', error);
        res.status(500).json({ error: "Qarz to'lovini saqlashda xatolik" });
    }
});

app.delete('/api/transactions/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('money', 'payDelete'), "to'lovni o'chirish"))) return;
        if (!(await assertOwnership(req, res, 'transaction', req.params.id))) return;
        const transaction = await prisma.transaction.findUnique({ where: { id: req.params.id } });
        if (!transaction) return res.status(404).json({ error: 'Transaction not found' });

        // Reverse balance contribution
        // Reverse balance: only for Avans deposits and Balance-type payments
        if (transaction.patientId) {
            // Yaratishdagi bilan bir xil qoida — aks holda "avans" yozuvi o'chirilganda qaytmasdi
            const contribution = balanceContribution(transaction);

            if (contribution !== 0) {
                await prisma.patient.update({
                    where: { id: transaction.patientId },
                    data: { balance: { increment: -contribution } }
                }).catch((err: any) => console.error('Failed to reverse patient balance on delete:', err));
            }
        }

        // Bo'lib to'lash qismining to'lovi o'chirilsa — qism "to'lanmagan"ga qaytadi.
        // Ilgari reja "to'langan" bo'lib qolaverardi va qarz kam ko'rsatilardi.
        const paidItem = await prisma.installmentItem.findFirst({ where: { transactionId: transaction.id } });
        if (paidItem) {
            await prisma.installmentItem.update({ where: { id: paidItem.id }, data: { status: 'Pending', paidDate: null, transactionId: null } });
            await prisma.installmentPlan.update({ where: { id: paidItem.planId }, data: { totalPaid: { decrement: paidItem.amount }, status: 'Active' } });
        }

        await prisma.transaction.delete({ where: { id: req.params.id } });

        // O'chirilgan to'lov kassadan yo'qoladi — nima o'chirilgani izda qolishi shart
        await writeCashAudit({
            branchId: transaction.branchId ?? null,
            clinicId: transaction.clinicId,
            date: transaction.date,
            action: 'Delete',
            entityType: 'Transaction',
            entityId: transaction.id,
            summary: `${transaction.patientName} — ${Math.round(transaction.amount)} (${transaction.type}, ${transaction.service}) o'chirildi`,
            user: (req as any).user,
        });

        res.json({ success: true });
    } catch (error) {
        console.error('Transaction delete error:', error);
        res.status(500).json({ error: 'Failed to delete transaction' });
    }
});

// --- Expenses (Xarajatlar) ---
const EXPENSE_CATEGORIES = ['DoctorShare', 'Salary', 'Rent', 'Utilities', 'Inventory', 'Lab', 'Other'];

app.get('/api/expenses', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) {
            return res.status(400).json({ error: 'clinicId is required' });
        }

        const expenses = await prisma.expense.findMany({
            where: { clinicId: clinicId as string, ...branchListScope(req) },
            orderBy: { date: 'desc' }
        });
        res.json(expenses);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch expenses' });
    }
});

app.post('/api/expenses', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('finance', 'expenses', 'create'), "xarajat qo'shish"))) return;
        const clinicId = getScopedClinicId(req);
        if (!clinicId) {
            return res.status(400).json({ error: 'clinicId is required' });
        }

        const { date, amount, category, title, method, note, doctorId, receptionistId } = req.body;
        if (!EXPENSE_CATEGORIES.includes(category)) {
            return res.status(400).json({ error: 'Noto\'g\'ri kategoriya' });
        }
        if (category === 'DoctorShare' && !doctorId) {
            return res.status(400).json({ error: 'Shifokor ulushi uchun shifokor tanlanishi shart' });
        }
        const parsedAmount = parseFloat(amount);
        if (!parsedAmount || parsedAmount <= 0) {
            return res.status(400).json({ error: 'Summa noto\'g\'ri' });
        }

        const expense = await prisma.expense.create({
            data: {
                date: date || todayTashkent(),
                amount: parsedAmount,
                category,
                title: title || 'Xarajat',
                method: method || null,
                note: note || null,
                doctorId: doctorId || null,
                receptionistId: receptionistId || null,
                clinicId: clinicId as string,
                branchId: await resolveBranchId(req, clinicId as string),
            }
        });
        res.json(expense);
    } catch (error) {
        console.error('Expense create error:', error);
        res.status(500).json({ error: 'Failed to create expense' });
    }
});

app.put('/api/expenses/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('finance', 'expenses', 'edit'), "xarajatni tahrirlash"))) return;
        if (!(await assertOwnership(req, res, 'expense', req.params.id))) return;

        const { date, amount, category, title, method, note, doctorId, receptionistId } = req.body;
        if (category && !EXPENSE_CATEGORIES.includes(category)) {
            return res.status(400).json({ error: 'Noto\'g\'ri kategoriya' });
        }

        const expense = await prisma.expense.update({
            where: { id: req.params.id },
            data: {
                ...(date !== undefined && { date }),
                ...(amount !== undefined && { amount: parseFloat(amount) || 0 }),
                ...(category !== undefined && { category }),
                ...(title !== undefined && { title }),
                ...(method !== undefined && { method: method || null }),
                ...(note !== undefined && { note: note || null }),
                ...(doctorId !== undefined && { doctorId: doctorId || null }),
                ...(receptionistId !== undefined && { receptionistId: receptionistId || null }),
            }
        });
        res.json(expense);
    } catch (error) {
        console.error('Expense update error:', error);
        res.status(500).json({ error: 'Failed to update expense' });
    }
});

app.delete('/api/expenses/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('finance', 'expenses', 'delete'), "xarajatni o'chirish"))) return;
        if (!(await assertOwnership(req, res, 'expense', req.params.id))) return;
        await prisma.expense.delete({ where: { id: req.params.id } });
        res.json({ success: true });
    } catch (error) {
        console.error('Expense delete error:', error);
        res.status(500).json({ error: 'Failed to delete expense' });
    }
});

/**
 * Kassa o'zgarishini izga yozadi. Hech qachon asosiy amalni to'xtatmaydi —
 * iz yozilmasa ham to'lov saqlanishi kerak, shuning uchun xatolik yutiladi.
 */
const writeCashAudit = async (input: {
    clinicId: string; date: string; action: string; entityType: string;
    entityId?: string | null; summary: string; afterClose?: boolean; user?: any;
    /** Qaysi filial kassasi (null — filiallarsiz klinika) */
    branchId?: string | null;
}) => {
    try {
        let afterClose = input.afterClose;
        if (afterClose === undefined) {
            // Faqat shu filial kassasining yopilishi hisobga olinadi
            const closure = await prisma.cashRegisterDay.findFirst({
                where: { clinicId: input.clinicId, date: input.date, branchKey: input.branchId || '' },
            });
            afterClose = !!closure;
        }
        await prisma.cashAuditLog.create({
            data: {
                clinicId: input.clinicId,
                date: input.date,
                action: input.action,
                entityType: input.entityType,
                entityId: input.entityId || null,
                summary: input.summary,
                branchId: input.branchId || null,
                afterClose,
                byName: input.user?.name || null,
                byRole: input.user?.role || null,
            },
        });
    } catch (err: any) {
        console.error('Cash audit write failed:', err.message);
    }
};

// --- Kassa kunini yopish (Kassa kitobi) ---
// Yopish kunni QULFLAMAYDI: kechroq kelgan to'lov baribir yoziladi, faqat kassa sahifasida
// "yopilgandan keyin o'zgardi" belgisi chiqadi. Qattiq blok ish oqimini to'xtatib qo'yardi.

app.get('/api/cash-register', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });

        const { from, to } = req.query as { from?: string; to?: string };
        const where: any = { clinicId };
        if (from || to) {
            where.date = {};
            if (from) where.date.gte = from;
            if (to) where.date.lte = to;
        }

        // Filialga bog'langan resepshn — faqat o'z filiali kassasi
        if ((req as any).branchLock) where.branchKey = (req as any).branchLock;
        const days = await prisma.cashRegisterDay.findMany({
            where,
            orderBy: { date: 'desc' },
        });
        res.json(days);
    } catch (error: any) {
        console.error('Cash register fetch error:', error);
        res.status(500).json({ error: 'Kassa yopilishlarini yuklashda xatolik' });
    }
});

/**
 * Qaysi filial kassasi bilan ishlanmoqda: bog'langan resepshnda o'z filiali, boshqalarda sarlavhadagi
 * filial. Bo'sh — filiallarsiz klinika. Filiallar bor, lekin filial tanlanmagan bo'lsa ("Butun klinika")
 * blocked qaytadi: kunni yopish/qayta ochish har filialda alohida, umumiy yopish ikki marta sanardi.
 */
const cashBranchKey = async (req: any, clinicId: string): Promise<{ key: string; blocked: boolean }> => {
    const branchId = await resolveBranchId(req, clinicId);
    if (branchId) return { key: branchId, blocked: false };
    const branches = await prisma.branch.count({ where: { clinicId, status: 'Active' } });
    return { key: '', blocked: branches > 0 };
};
const CASH_BRANCH_REQUIRED = 'Kassani yopish uchun yuqoridan filialni tanlang';

// Ixtiyoriy raqam: kiritilmagan bo'lsa null (solishtirilmaydi), kiritilgan bo'lsa son
const optionalAmount = (v: any): number | null => {
    if (v === undefined || v === null || v === '') return null;
    const n = Number(v);
    return isFinite(n) ? n : null;
};

app.post('/api/cash-register/close', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('finance', 'closeday'), "kunni yopish"))) return;
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });

        const user = (req as any).user;
        const {
            date, shift, shiftStart, shiftEnd, openingCash,
            countedCash, expectedCash,
            countedCard, expectedCard, countedClick, expectedClick,
            note, handedOver,
        } = req.body || {};

        if (!date || typeof date !== 'string') {
            return res.status(400).json({ error: 'Sana ko\'rsatilmagan' });
        }
        const counted = Number(countedCash);
        const expected = Number(expectedCash);
        if (!isFinite(counted) || !isFinite(expected)) {
            return res.status(400).json({ error: 'Summa noto\'g\'ri' });
        }
        const shiftNo = Number(shift) > 0 ? Math.floor(Number(shift)) : 1;
        const { key: branchKey, blocked } = await cashBranchKey(req, clinicId);
        if (blocked) return res.status(400).json({ error: CASH_BRANCH_REQUIRED });
        // Topshirilgan pul sanalgan puldan oshmaydi va manfiy bo'lmaydi
        const handed = Math.min(Math.max(Number(handedOver) || 0, 0), Math.max(counted, 0));

        const data = {
            shiftStart: shiftStart ? String(shiftStart) : null,
            shiftEnd: shiftEnd ? String(shiftEnd) : null,
            openingCash: Number(openingCash) || 0,
            countedCash: counted,
            handedOver: handed,
            expectedCash: expected,
            difference: counted - expected,
            countedCard: optionalAmount(countedCard),
            expectedCard: optionalAmount(expectedCard),
            countedClick: optionalAmount(countedClick),
            expectedClick: optionalAmount(expectedClick),
            note: note ? String(note) : null,
            closedByName: user?.name || null,
            closedByRole: user?.role || null,
            closedAt: new Date(),
        };

        // Qayta yopish — o'sha smenaning yozuvi yangilanadi
        const closure = await prisma.cashRegisterDay.upsert({
            where: { clinicId_branchKey_date_shift: { clinicId, branchKey, date, shift: shiftNo } },
            update: data,
            create: { clinicId, branchKey, date, shift: shiftNo, ...data },
        });

        res.json(closure);
    } catch (error: any) {
        console.error('Cash register close error:', error);
        res.status(500).json({ error: 'Kunni yopishda xatolik: ' + error.message });
    }
});

// Qayta ochish — faqat klinika admini (registrator o'z xatosini yashira olmasin)
app.delete('/api/cash-register/:date', authenticateToken, requireRole('CLINIC_ADMIN', 'SUPER_ADMIN', 'RECEPTIONIST'), async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('finance', 'reopen'), "yopilgan kunni qayta ochish"))) return;
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });

        const user = (req as any).user;
        const shiftRaw = (req.query?.shift as string) || '';
        const { key: branchKey, blocked } = await cashBranchKey(req, clinicId);
        if (blocked) return res.status(400).json({ error: CASH_BRANCH_REQUIRED });
        const where: any = { clinicId, branchKey, date: req.params.date };
        if (shiftRaw) where.shift = Number(shiftRaw) || 1;

        const removed = await prisma.cashRegisterDay.findMany({ where });
        await prisma.cashRegisterDay.deleteMany({ where });

        for (const c of removed) {
            await writeCashAudit({
                clinicId, date: c.date, action: 'Reopen', entityType: 'CashRegisterDay', entityId: c.id,
                branchId: c.branchKey || null,
                summary: `Smena ${c.shift} qayta ochildi (sanalgan ${Math.round(c.countedCash)}, farq ${Math.round(c.difference)})`,
                afterClose: true, user,
            });
        }
        res.json({ success: true });
    } catch (error: any) {
        console.error('Cash register reopen error:', error);
        res.status(500).json({ error: 'Kunni qayta ochishda xatolik' });
    }
});

// --- Kassa harakatlari: inkassatsiya, qaytarish, kassaga pul solish ---
const CASH_MOVEMENT_TYPES = ['Encashment', 'Refund', 'CashIn'];

app.get('/api/cash-movements', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const movements = await prisma.cashMovement.findMany({
            where: { clinicId, ...branchListScope(req) },
            orderBy: { date: 'desc' },
        });
        res.json(movements);
    } catch (error: any) {
        console.error('Cash movements fetch error:', error);
        res.status(500).json({ error: 'Kassa harakatlarini yuklashda xatolik' });
    }
});

app.post('/api/cash-movements', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('finance', 'encash'), "inkassatsiya va qaytarish"))) return;
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const user = (req as any).user;
        const { date, type, amount, method, note, patientId, transactionId } = req.body || {};

        if (!date || !CASH_MOVEMENT_TYPES.includes(type)) {
            return res.status(400).json({ error: 'Harakat turi noto\'g\'ri' });
        }
        const amt = Number(amount);
        if (!isFinite(amt) || amt <= 0) {
            return res.status(400).json({ error: 'Summa noto\'g\'ri' });
        }

        const movement = await prisma.cashMovement.create({
            data: {
                clinicId,
                branchId: await resolveBranchId(req, clinicId),
                date: String(date),
                type,
                amount: amt,
                method: method ? String(method) : 'Cash',
                note: note ? String(note) : null,
                patientId: patientId || null,
                transactionId: transactionId || null,
                createdByName: user?.name || null,
            },
        });

        await writeCashAudit({
            clinicId, date: movement.date, action: 'Create', entityType: 'CashMovement', entityId: movement.id,
            branchId: movement.branchId,
            summary: `${type} — ${Math.round(amt)} (${movement.method})${note ? ': ' + note : ''}`,
            user,
        });

        res.json(movement);
    } catch (error: any) {
        console.error('Cash movement create error:', error);
        res.status(500).json({ error: 'Kassa harakatini saqlashda xatolik: ' + error.message });
    }
});

app.delete('/api/cash-movements/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('finance', 'encash'), "inkassatsiya va qaytarish"))) return;
        if (!(await assertOwnership(req, res, 'cashMovement', req.params.id))) return;
        const user = (req as any).user;
        const movement = await prisma.cashMovement.findUnique({ where: { id: req.params.id } });
        if (!movement) return res.status(404).json({ error: 'Topilmadi' });

        await prisma.cashMovement.delete({ where: { id: req.params.id } });
        await writeCashAudit({
            clinicId: movement.clinicId, date: movement.date, action: 'Delete',
            entityType: 'CashMovement', entityId: movement.id, branchId: movement.branchId,
            summary: `${movement.type} o'chirildi — ${Math.round(movement.amount)}`,
            user,
        });
        res.json({ success: true });
    } catch (error: any) {
        console.error('Cash movement delete error:', error);
        res.status(500).json({ error: 'O\'chirishda xatolik' });
    }
});

// --- Kassa o'zgarishlar izi ---
app.get('/api/cash-audit', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const { date } = req.query as { date?: string };
        const logs = await prisma.cashAuditLog.findMany({
            where: { clinicId, ...(date ? { date } : {}), ...branchListScope(req) },
            orderBy: { createdAt: 'desc' },
            take: 500,
        });
        res.json(logs);
    } catch (error: any) {
        console.error('Cash audit fetch error:', error);
        res.status(500).json({ error: 'O\'zgarishlar izini yuklashda xatolik' });
    }
});

// --- O'zgarishlar jurnali (Sozlamalar → Jurnal). Yozuvlarni backend/audit.ts yozadi. ---
// Faqat klinika egasi (va super admin) ko'radi: xodimlar bir-birining harakatini ko'rmasin.
const AUDIT_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isAuditViewer = (req: any) => req.user?.role === 'CLINIC_ADMIN' || req.user?.role === 'SUPER_ADMIN';

app.get('/api/audit-logs', authenticateToken, async (req, res) => {
    try {
        if (!isAuditViewer(req)) return denyPerm(res, "o'zgarishlar jurnali");
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const q = req.query as Record<string, string | undefined>;
        const limit = Math.min(Math.max(parseInt(q.limit || '') || 50, 1), 200);

        const where: any = { clinicId };
        const createdAt: any = {};
        // Sanalar Toshkent kuni bo'yicha
        if (q.from && AUDIT_DATE_RE.test(q.from)) createdAt.gte = new Date(`${q.from}T00:00:00+05:00`);
        if (q.to && AUDIT_DATE_RE.test(q.to)) createdAt.lt = new Date(new Date(`${q.to}T00:00:00+05:00`).getTime() + 86400000);
        // "Yana yuklash" — oxirgi ko'rsatilgan yozuvdan oldingilar
        if (q.before) {
            const b = new Date(q.before);
            if (!isNaN(b.getTime()) && (!createdAt.lt || b < createdAt.lt)) createdAt.lt = b;
        }
        if (Object.keys(createdAt).length) where.createdAt = createdAt;
        if (q.actor) where.actorName = q.actor;
        if (q.entity) where.entity = q.entity;
        if (q.action) where.action = q.action;
        if (q.q && q.q.trim()) {
            const s = q.q.trim().slice(0, 100);
            where.OR = [
                { summary: { contains: s, mode: 'insensitive' } },
                { actorName: { contains: s, mode: 'insensitive' } },
                { changes: { contains: s, mode: 'insensitive' } },
            ];
        }

        const rows = await prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, take: limit + 1 });
        const items = rows.slice(0, limit).map((r: any) => {
            let changes = null;
            try { changes = r.changes ? JSON.parse(r.changes) : null; } catch { /* buzilgan yozuv — o'zgarishsiz ko'rsatiladi */ }
            return { ...r, changes };
        });
        res.json({ items, nextBefore: rows.length > limit ? items[items.length - 1].createdAt : null });
    } catch (error: any) {
        console.error('Audit log fetch error:', error);
        res.status(500).json({ error: 'Jurnalni yuklashda xatolik' });
    }
});

/** Filtr uchun: jurnalda uchragan xodimlar */
app.get('/api/audit-logs/actors', authenticateToken, async (req, res) => {
    try {
        if (!isAuditViewer(req)) return denyPerm(res, "o'zgarishlar jurnali");
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const rows = await prisma.auditLog.findMany({
            where: { clinicId },
            distinct: ['actorName'],
            select: { actorName: true, actorRole: true },
            orderBy: { actorName: 'asc' },
            take: 200,
        });
        res.json(rows.map((r: any) => ({ name: r.actorName, role: r.actorRole })));
    } catch (error: any) {
        console.error('Audit actors fetch error:', error);
        res.status(500).json({ error: 'Jurnalni yuklashda xatolik' });
    }
});

// --- Installments ---
app.get('/api/installments', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        const { patientId } = req.query;
        if (!clinicId && !patientId) return res.status(400).json({ error: 'clinicId or patientId required' });

        const where: any = {};
        if (clinicId) where.clinicId = clinicId as string;
        if (patientId) where.patientId = patientId as string;
        // Bog'langan resepshnga — faqat o'z filiali bemorlari (?patientId= bilan ham:
        // aks holda boshqa filial bemorining rejalari id bo'yicha ochilardi)
        if ((req as any).branchLock) where.patient = { branchId: (req as any).branchLock };

        const plans = await prisma.installmentPlan.findMany({
            where,
            include: { items: true, patient: true, doctor: true },
            orderBy: { createdAt: 'desc' }
        });
        res.json(plans);
    } catch (error) {
        console.error('Fetch installments error:', error);
        res.status(500).json({ error: 'Failed to fetch installments' });
    }
});

app.post('/api/installments', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('money', 'payCreate'), "bo'lib to'lash shartnomasi"))) return;
        const { patientId, clinicId, doctorId, service, startDate, endDate, status, items } = req.body;
        const actor = (req as any).user;
        const totalAmount = Number(req.body.totalAmount);
        const totalPaid = Number(req.body.totalPaid) || 0;
        if (!isFinite(totalAmount) || totalAmount <= 0 || totalPaid < 0 || totalPaid >= totalAmount || !Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ error: "Bo'lib to'lash summalari noto'g'ri" });
        }
        const visitDate = req.body.visitDate ? normalizeTxDate(req.body.visitDate) : null;
        const initialMethod = String(req.body.initialMethod || 'Cash');

        const plan = await prisma.installmentPlan.create({
            data: {
                patientId, clinicId, doctorId, service, totalAmount, totalPaid, startDate, endDate, status,
                items: {
                    create: items.map((item: any) => ({
                        expectedDate: item.expectedDate,
                        amount: item.amount,
                        status: item.status || 'Pending'
                    }))
                }
            },
            include: { items: true, patient: true, doctor: true }
        });

        // Boshlang'ich to'lov — haqiqiy pul: kassaga to'lov bo'lib yoziladi. Ilgari u faqat
        // rejaning "to'langan" summasiga qo'shilardi va hech bir hisobotda ko'rinmasdi.
        // Boshlang'ich to'lov bo'lmasa-yu, reja tashrifdan ochilgan bo'lsa — tashrif kuniga
        // 0 so'mlik belgi yoziladi: tashrif "to'lov kutilmoqda"dan chiqadi (qarzni reja yuritadi).
        let transaction = null;
        if (totalPaid > 0 || visitDate) {
            const paying = totalPaid > 0;
            transaction = await prisma.transaction.create({
                data: {
                    patientId: plan.patientId,
                    patientName: `${plan.patient.lastName} ${plan.patient.firstName}`,
                    clinicId: plan.clinicId,
                    doctorId: plan.doctorId,
                    doctorName: plan.doctor ? `${plan.doctor.lastName} ${plan.doctor.firstName}` : '',
                    amount: paying ? totalPaid : 0,
                    date: paying ? todayTashkent() : visitDate,
                    forDate: visitDate,
                    service: paying ? `Bo'lib to'lash (${plan.service}) — boshlang'ich to'lov` : `${plan.service} (Bo'lib to'lashga o'tkazildi)`,
                    type: paying ? initialMethod : 'Cash',
                    status: 'Paid',
                    branchId: await resolveBranchId(req, plan.clinicId),
                    receivedById: actor?.clinicId ? (actor?.id || actor?.receptionistId || null) : null,
                    receivedByName: actor?.name || null,
                }
            });
        }

        res.json({ ...plan, transaction });
    } catch (error) {
        console.error('Create installment error:', error);
        res.status(500).json({ error: 'Failed to create installment' });
    }
});

app.post('/api/installments/:id/pay', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('money', 'payCreate'), "to'lov qabul qilish"))) return;
        const itemId = req.params.id;
        const { paymentMethod } = req.body;
        // Sana — kun ("YYYY-MM-DD"), klinika vaqti bo'yicha. Ilgari mijoz yuborgan to'liq
        // vaqt ("2026-10-03T07:15...Z") shundayligicha saqlanardi va Moliya hisoboti bu
        // to'lovni davrning oxirgi kunida yo'qotardi.
        const date = normalizeTxDate(req.body?.date) || todayTashkent();
        const actor = (req as any).user;

        const item = await prisma.installmentItem.findUnique({ where: { id: itemId }, include: { plan: { include: { patient: true, doctor: true } } } });
        if (!item) return res.status(404).json({ error: 'Installment item not found' });
        // Egalik: bo'lib to'lash rejasi klinikasi tekshiriladi
        if ((req as any).user?.role !== 'SUPER_ADMIN' && item.plan?.clinicId !== (req as any).user?.clinicId) {
            return res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
        }
        if (item.status === 'Paid') return res.status(400).json({ error: 'Already paid' });

        // Tugma ikki marta bosilsa yoki ikki qurilmadan to'lansa — faqat bittasi o'tadi
        const claimed = await prisma.installmentItem.updateMany({
            where: { id: itemId, status: { not: 'Paid' } },
            data: { status: 'Paid', paidDate: date }
        });
        if (claimed.count === 0) return res.status(400).json({ error: 'Already paid' });
        const { plan: _plan, ...itemFields } = item as any;
        const updatedItem = { ...itemFields, status: 'Paid', paidDate: date };

        const updatedPlan = await prisma.installmentPlan.update({
            where: { id: item.planId },
            data: { totalPaid: { increment: item.amount } }
        });
        
        const remainingItems = await prisma.installmentItem.count({ where: { planId: item.planId, status: 'Pending' } });
        if (remainingItems === 0) {
            await prisma.installmentPlan.update({ where: { id: item.planId }, data: { status: 'Completed' } });
        }
        
        const transaction = await prisma.transaction.create({
            data: {
                patientId: item.plan.patientId,
                patientName: `${item.plan.patient.lastName} ${item.plan.patient.firstName}`,
                clinicId: item.plan.clinicId,
                doctorId: item.plan.doctorId,
                doctorName: item.plan.doctor ? `${item.plan.doctor.lastName} ${item.plan.doctor.firstName}` : '',
                amount: item.amount,
                date: date,
                service: `Bo'lib to'lash (${item.plan.service})`,
                type: paymentMethod || 'Cash',
                status: 'Paid',
                // Filial va "kim qabul qildi" — oddiy to'lovdagi kabi (aks holda filial
                // tanlanganda bu to'lov Kassa va Moliyada ko'rinmasdi)
                branchId: await resolveBranchId(req, item.plan.clinicId),
                receivedById: actor?.clinicId ? (actor?.id || actor?.receptionistId || null) : null,
                receivedByName: actor?.name || null,
            }
        });
        
        await prisma.installmentItem.update({
            where: { id: itemId },
            data: { transactionId: transaction.id }
        });
        
        res.json({ success: true, item: updatedItem, transaction });
    } catch (error) {
        console.error('Pay installment error:', error);
        res.status(500).json({ error: 'Failed to pay installment' });
    }
});

app.delete('/api/installments/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('money', 'payDelete'), "shartnomani o'chirish"))) return;
        if (!(await assertOwnership(req, res, 'installmentPlan', req.params.id))) return;
        await prisma.installmentPlan.delete({ where: { id: req.params.id } });
        res.json({ success: true });
    } catch (error) {
        console.error('Delete installment error:', error);
        res.status(500).json({ error: 'Failed to delete installment plan' });
    }
});

// --- Recalculate all patient balances (one-time fix) ---
app.post('/api/admin/recalculate-balances', authenticateToken, requireRole('CLINIC_ADMIN', 'SUPER_ADMIN'), async (req, res) => {
    try {
        // Faqat klinika egasi — o'z klinikasi bemorlarini; SUPER_ADMIN — barchasini.
        // clinicId'siz token bilan { clinicId: undefined } hamma klinikani qamrab olardi.
        const u = (req as any).user;
        if (u?.role !== 'SUPER_ADMIN' && !u?.clinicId) return res.status(403).json({ error: "Ruxsat yo'q" });
        const patientWhere = u?.role === 'SUPER_ADMIN' ? {} : { clinicId: u.clinicId };
        const patients = await prisma.patient.findMany({ where: patientWhere, select: { id: true } });
        let fixed = 0;

        for (const patient of patients) {
            const transactions = await prisma.transaction.findMany({
                where: { patientId: patient.id }
            });

            // Yozuv yaratish/o'chirishdagi bilan bir xil qoida (balanceContribution)
            let correctBalance = 0;
            for (const tx of transactions) {
                correctBalance += balanceContribution(tx);
            }

            await prisma.patient.update({
                where: { id: patient.id },
                data: { balance: correctBalance }
            });
            fixed++;
        }

        res.json({ success: true, patientsFixed: fixed });
    } catch (error) {
        console.error('Recalculate balances error:', error);
        res.status(500).json({ error: 'Failed to recalculate balances' });
    }
});

// --- Doctors ---
/**
 * Xodim yozuvi parolsiz. Ilgari ro'yxat parol xeshi (hali kirmagan xodimda esa ochiq parol) bilan
 * klinikaning har qanday xodimiga qaytardi. dentalocal da ham shunday (publicStaff, 2026-10-22).
 */
function publicStaff<T>(row: T): T {
    if (!row || typeof row !== 'object') return row;
    const { password, ...rest } = row as any;
    return rest as T;
}

/**
 * Kirishda avval klinika logini tekshiriladi — xodimga klinikaning logini berilsa, u hech qachon
 * o'zi bo'lib kira olmaydi, rahbar esa "Shifokor bloklangan" kabi chalkash xabar ko'radi.
 * Shuning uchun klinika logini xodimlar uchun ham band hisoblanadi.
 */
async function isClinicLogin(username: unknown): Promise<boolean> {
    if (typeof username !== 'string' || !username.trim()) return false;
    const clinic = await prisma.clinic.findUnique({ where: { username: username.trim() }, select: { id: true } });
    return !!clinic;
}
const LOGIN_TAKEN = 'Bu login (username) allaqachon band.';

/**
 * Loginlar hamma klinikalar va hamma xodim turlari uchun bitta: kirishda klinika, shifokor, resepshn,
 * laborant ketma-ket tekshiriladi. Login faqat o'chirilgan xodimda qolgan bo'lsa — u bo'shatiladi
 * (o'chirilgan xodim baribir kira olmaydi): login "login#id" ga o'zgaradi, tarixda ko'rinib turadi.
 * Klinika (2026-11-01): "yana bir texnik qo'shmoqchiman, login band deb qo'shmayapti".
 */
type StaffLoginModel = 'doctor' | 'receptionist' | 'labTechnician';
const STAFF_LOGIN_MODELS: StaffLoginModel[] = ['doctor', 'receptionist', 'labTechnician'];
async function isLoginFree(username: string, self?: { model: StaffLoginModel; id: string }, release = true): Promise<boolean> {
    const login = username.trim();
    if (!login || await isClinicLogin(login)) return false;
    for (const model of STAFF_LOGIN_MODELS) {
        const holder = await (prisma as any)[model].findUnique({ where: { username: login } });
        if (!holder || (self && self.model === model && holder.id === self.id)) continue;
        if (holder.status !== 'Deleted') return false;
        if (release) await (prisma as any)[model].update({ where: { id: holder.id }, data: { username: `${login}#${holder.id}` } });
    }
    return true;
}
/** "Bu login band. Bo'sh variant: texnik2" — xodim qo'shayotgan odam taxmin qilib o'tirmasin */
const LOGIN_SUGGEST_MAX = 30;
async function loginTakenMessage(username: string): Promise<string> {
    const base = username.trim().replace(/\d+$/, '') || username.trim();
    for (let n = 2; n <= LOGIN_SUGGEST_MAX; n++) {
        const candidate = `${base}${n}`;
        if (await isLoginFree(candidate, undefined, false)) return `Bu login band. Bo'sh variant: ${candidate}`;
    }
    return LOGIN_TAKEN;
}

app.get('/api/doctors', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) {
            return res.status(400).json({ error: 'clinicId is required' });
        }

        const doctors = await prisma.doctor.findMany({
            where: {
                clinicId: clinicId as string,
                status: { not: 'Deleted' }
            }
        });
        res.json(doctors.map(publicStaff));
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch doctors' });
    }
});

/**
 * Individual tarif: klinikada shifokor yo'q bo'lsa, birinchi qabul/tashrif yozilganda
 * shifokor profilini server o'zi yaratadi (egasining ismi bilan). Ilgari buni brauzer
 * xodim qo'shish ruxsati bilan qilardi — birinchi bo'lib resepshn yozsa, ruxsat yetmay qolardi.
 * Takror chaqirilsa, bor shifokorni qaytaradi.
 */
const SOLO_PLAN_ID = 'individual';
const soloDoctorLocks = new Map<string, Promise<any>>();
async function ensureSoloDoctor(clinicId: string) {
    const existing = await prisma.doctor.findFirst({ where: { clinicId, status: { not: 'Deleted' } }, orderBy: { id: 'asc' } });
    if (existing) return existing;
    const clinic = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { adminName: true, phone: true } });
    const parts = String(clinic?.adminName || '').trim().split(/\s+/).filter(Boolean);
    return prisma.doctor.create({
        data: {
            clinicId,
            firstName: parts[0] || 'Admin',
            lastName: parts.slice(1).join(' ') || 'Doctor',
            specialty: 'Stomatolog',
            phone: clinic?.phone || '',
            status: 'Active',
        },
    });
}

app.post('/api/doctors/solo', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('calendar', 'appts', 'create') || p.menu('patients'), 'qabul yozish'))) return;
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const clinic = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { planId: true } });
        if (!clinic) return res.status(404).json({ error: 'Klinika topilmadi' });
        if (clinic.planId !== SOLO_PLAN_ID) {
            return res.status(400).json({ error: "Shifokorni Xodimlar bo'limida qo'shing." });
        }
        // Bir vaqtda ikki so'rov kelsa ham bitta shifokor yaratilsin
        const pending = soloDoctorLocks.get(clinicId) || ensureSoloDoctor(clinicId).finally(() => soloDoctorLocks.delete(clinicId));
        soloDoctorLocks.set(clinicId, pending);
        res.json(publicStaff(await pending));
    } catch (error: any) {
        console.error('Individual shifokorni yaratishda xatolik:', error?.message || error);
        res.status(500).json({ error: "Shifokor profilini yaratib bo'lmadi" });
    }
});

app.post('/api/doctors', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('doctors', 'list', 'create'), "xodim qo'shish"))) return;
        const { firstName, lastName, specialty, phone, email, status, clinicId, username, password, percentage, salaryType, fixedSalary } = req.body;

        // Check subscription limit
        const clinic = await prisma.clinic.findUnique({
            where: { id: clinicId },
            include: { plan: true }
        });

        if (!clinic) {
            return res.status(404).json({ error: 'Klinika topilmadi' });
        }

        const currentDoctorCount = await prisma.doctor.count({
            where: {
                clinicId,
                status: { not: 'Deleted' }
            }
        });

        const planMaxDoctors = clinic.plan?.maxDoctors || 10;
        const planName = clinic.plan?.name || 'Standart';

        if (currentDoctorCount >= planMaxDoctors) {
            return res.status(403).json({
                error: `Sizning "${planName}" tarifingizda maksimal ${planMaxDoctors} ta shifokor qo'shish mumkin. Limitga yetdingiz. Tarifni o'zgartirish uchun biz bilan bog'laning.`
            });
        }

        if (username && !(await isLoginFree(username, undefined))) {
            return res.status(400).json({ error: await loginTakenMessage(username) });
        }

        let passwordData = password;
        if (password) {
            const salt = await bcrypt.genSalt(10);
            passwordData = await bcrypt.hash(password, salt);
        }
        // DHP Practitioner maydonlari — ixtiyoriy, bo'sh qator null bo'lib saqlanadi
        const doctorPinfl = normalizePinfl(req.body.pinfl);
        if (doctorPinfl.error) return res.status(400).json({ error: doctorPinfl.error });
        const data: any = {
            firstName, lastName, specialty, phone, status, clinicId, username, password: passwordData,
            percentage: percentage || 0,
            salaryType: salaryType || 'none',
            fixedSalary: fixedSalary ? Number(fixedSalary) : 0,
            birthDate: req.body.birthDate || null,
            gender: req.body.gender || null,
            pinfl: doctorPinfl.value,
            argosId: String(req.body.argosId || '').trim() || null,
            specialtyCode: String(req.body.specialtyCode || '').trim() || null,
        };
        if (email) data.email = email;
        // Shifokor filiali faqat aniq tanlanganda (body), sarlavhadan emas —
        // bo'sh qoldirilgan shifokor barcha filiallarda ishlaydi.
        if (req.body.branchId) {
            data.branchId = await resolveBranchId({ body: { branchId: req.body.branchId } }, clinicId);
        }

        const newDoctor = await prisma.doctor.create({ data });
        dhp.enqueueSafe(clinicId, 'Practitioner', newDoctor.id);
        res.json(publicStaff(newDoctor));
    } catch (error: any) {
        console.error('Doctor creation error:', error);
        if (error.code === 'P2002') {
            return res.status(400).json({ error: 'Bu login (username) allaqachon band.' });
        }
        res.status(500).json({ error: error.message || 'Failed to create doctor' });
    }
});

app.put('/api/doctors/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('doctors', 'list', 'edit'), "xodimni tahrirlash"))) return;
        if (!(await assertOwnership(req, res, 'doctor', req.params.id))) return;
        const { username } = req.body;
        if (username && !(await isLoginFree(username, { model: 'doctor', id: req.params.id }))) {
            return res.status(400).json({ error: await loginTakenMessage(username) });
        }
        // Sanitize body to only include valid Doctor fields
        const { firstName, lastName, specialty, phone, email, status, password, percentage, salaryType, fixedSalary, secondaryPhone, color, clinicId, startHour, endHour, birthDate, gender, pinfl, argosId, specialtyCode } = req.body;
        const updateData: any = {};
        // DHP Practitioner maydonlari — bo'sh qator null bo'lib saqlanadi
        if (birthDate !== undefined) updateData.birthDate = birthDate || null;
        if (gender !== undefined) updateData.gender = gender || null;
        if (pinfl !== undefined) {
            const doctorPinfl = normalizePinfl(pinfl);
            if (doctorPinfl.error) return res.status(400).json({ error: doctorPinfl.error });
            updateData.pinfl = doctorPinfl.value;
        }
        if (argosId !== undefined) updateData.argosId = String(argosId || '').trim() || null;
        if (specialtyCode !== undefined) updateData.specialtyCode = String(specialtyCode || '').trim() || null;
        if (firstName !== undefined) updateData.firstName = firstName;
        if (lastName !== undefined) updateData.lastName = lastName;
        if (specialty !== undefined) updateData.specialty = specialty;
        if (phone !== undefined) updateData.phone = phone;
        if (email !== undefined) updateData.email = email;
        if (status !== undefined) updateData.status = status;
        if (username !== undefined) updateData.username = username;
        if (percentage !== undefined) updateData.percentage = percentage;
        if (salaryType !== undefined) updateData.salaryType = salaryType;
        if (fixedSalary !== undefined) updateData.fixedSalary = Number(fixedSalary) || 0;
        if (secondaryPhone !== undefined) updateData.secondaryPhone = secondaryPhone;
        if (color !== undefined) updateData.color = color;
        if (clinicId !== undefined) updateData.clinicId = clinicId;
        if (startHour !== undefined) updateData.startHour = startHour === null ? null : Number(startHour);
        if (endHour !== undefined) updateData.endHour = endHour === null ? null : Number(endHour);
        // Filialga bog'langan xodim shifokorni boshqa filialga ko'chira olmaydi
        // (uning body.branchId si baribir o'z filialiga tenglangan bo'ladi)
        if (req.body.branchId !== undefined && !(req as any).branchLock) {
            updateData.branchId = req.body.branchId
                ? await resolveBranchId({ body: { branchId: req.body.branchId } }, (req as any).user?.clinicId || clinicId || null)
                : null;
        }

        if (password) {
            const salt = await bcrypt.genSalt(10);
            updateData.password = await bcrypt.hash(password, salt);
        }
        
        const doctor = await prisma.doctor.update({
            where: { id: req.params.id },
            data: updateData
        });
        dhp.enqueueSafe(doctor.clinicId, 'Practitioner', doctor.id);
        res.json(publicStaff(doctor));
    } catch (error: any) {
        console.error('Doctor update error:', error);
        if (error.code === 'P2002') {
            return res.status(400).json({ error: 'Bu login (username) allaqachon band.' });
        }
        res.status(500).json({ error: error.message || 'Failed to update doctor' });
    }
});

app.delete('/api/doctors/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('doctors', 'list', 'delete'), "xodimni o'chirish"))) return;
        if (!(await assertOwnership(req, res, 'doctor', req.params.id))) return;
        await prisma.doctor.update({
            where: { id: req.params.id },
            data: { status: 'Deleted' }
        });
        res.json({ success: true });
    } catch (error: any) {
        console.error('Doctor delete error:', error);
        res.status(500).json({ error: error.message || 'Failed to delete doctor' });
    }
});

// ============================================================
// --- Filiallar (Branches) ---
// ============================================================
// Klinika bir nechta manzilda ishlaganda: har bir bemor/qabul/to'lov qaysi
// filialga tegishli ekani saqlanadi, sarlavhadagi tanlagich esa ko'rinishni
// shu filialga toraytiradi. Filiallari yo'q klinika uchun hech narsa o'zgarmaydi.

app.get('/api/branches', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const branches = await prisma.branch.findMany({
            where: { clinicId, status: 'Active' },
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        });
        res.json(branches);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch branches' });
    }
});

app.post('/api/branches', authenticateToken, requireRole('CLINIC_ADMIN', 'SUPER_ADMIN'), async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const name = String(req.body?.name || '').trim();
        if (!name) return res.status(400).json({ error: 'Filial nomi kiritilishi shart' });

        const count = await prisma.branch.count({ where: { clinicId, status: 'Active' } });
        const branch = await prisma.branch.create({
            data: {
                clinicId,
                name,
                address: req.body?.address ? String(req.body.address).trim() : null,
                phone: req.body?.phone ? String(req.body.phone).trim() : null,
                sortOrder: count,
            }
        });

        // Birinchi filial: mavjud "umumiy" yozuvlarni (branchId bo'sh) shu
        // filialga biriktirish. Aks holda filial tanlangan zahoti ekran bo'm-bo'sh
        // ko'rinadi — bemorlar bor, lekin hech biri filialga tegishli emas.
        // Faqat aniq so'ralganda va faqat bo'sh yozuvlar — boshqa filialnikiga tegilmaydi.
        let assigned = 0;
        if (req.body?.assignExisting) {
            const where = { clinicId, branchId: null };
            const results = await prisma.$transaction([
                prisma.patient.updateMany({ where, data: { branchId: branch.id } }),
                prisma.appointment.updateMany({ where, data: { branchId: branch.id } }),
                prisma.transaction.updateMany({ where, data: { branchId: branch.id } }),
                prisma.expense.updateMany({ where, data: { branchId: branch.id } }),
                prisma.lead.updateMany({ where, data: { branchId: branch.id } }),
                // Kassa tarixi ham shu filialniki bo'ladi: avvalgi yopilishlar, inkassatsiya va iz
                prisma.cashMovement.updateMany({ where, data: { branchId: branch.id } }),
                prisma.cashAuditLog.updateMany({ where, data: { branchId: branch.id } }),
                prisma.cashRegisterDay.updateMany({ where: { clinicId, branchKey: '' }, data: { branchKey: branch.id } }),
            ]);
            // Sanoqda faqat bemor, qabul, to'lov, xarajat va lidlar (kassa yozuvlari emas)
            assigned = results.slice(0, 5).reduce((sum: number, r: { count: number }) => sum + r.count, 0);
        }

        res.json({ ...branch, assigned });
    } catch (error: any) {
        console.error('Branch creation error:', error);
        res.status(500).json({ error: error.message || 'Failed to create branch' });
    }
});

app.put('/api/branches/:id', authenticateToken, requireRole('CLINIC_ADMIN', 'SUPER_ADMIN'), async (req, res) => {
    try {
        if (!(await assertOwnership(req, res, 'branch', req.params.id))) return;
        const updateData: any = {};
        if (req.body.name !== undefined) {
            const name = String(req.body.name).trim();
            if (!name) return res.status(400).json({ error: "Filial nomi bo'sh bo'lishi mumkin emas" });
            updateData.name = name;
        }
        if (req.body.address !== undefined) updateData.address = req.body.address ? String(req.body.address).trim() : null;
        if (req.body.phone !== undefined) updateData.phone = req.body.phone ? String(req.body.phone).trim() : null;
        if (req.body.sortOrder !== undefined) updateData.sortOrder = Number(req.body.sortOrder) || 0;
        const branch = await prisma.branch.update({ where: { id: req.params.id }, data: updateData });
        res.json(branch);
    } catch (error: any) {
        console.error('Branch update error:', error);
        res.status(500).json({ error: error.message || 'Failed to update branch' });
    }
});

// Yumshoq o'chirish: filialga bog'langan bemorlar/to'lovlar yo'qolmaydi,
// ular yana "umumiy" (branchId bo'sh) holatga qaytadi.
app.delete('/api/branches/:id', authenticateToken, requireRole('CLINIC_ADMIN', 'SUPER_ADMIN'), async (req, res) => {
    try {
        if (!(await assertOwnership(req, res, 'branch', req.params.id))) return;
        const id = req.params.id;
        // Bog'langan resepshn bor bo'lsa — o'chirilmaydi: aks holda u jimgina
        // "barcha filiallar"ni ko'radigan bo'lib qolardi
        const where = { branchId: id };
        // Sanash va o'chirish bitta tranzaksiyada: orada resepshn shu filialga biriktirilsa,
        // u jimgina "barcha filiallar"ga o'tib qolmasin.
        const boundStaff = await prisma.$transaction(async (tx: any) => {
            const bound = await tx.receptionist.count({ where: { branchId: id, status: { not: 'Deleted' } } });
            if (bound > 0) return bound;
            await tx.patient.updateMany({ where, data: { branchId: null } });
            await tx.appointment.updateMany({ where, data: { branchId: null } });
            await tx.transaction.updateMany({ where, data: { branchId: null } });
            await tx.expense.updateMany({ where, data: { branchId: null } });
            await tx.lead.updateMany({ where, data: { branchId: null } });
            await tx.doctor.updateMany({ where, data: { branchId: null } });
            await tx.receptionist.updateMany({ where, data: { branchId: null } });
            // Kassa harakatlari va izi "filialsiz" bo'ladi; yopilishlar tarix sifatida o'z kalitida qoladi
            await tx.cashMovement.updateMany({ where, data: { branchId: null } });
            await tx.cashAuditLog.updateMany({ where, data: { branchId: null } });
            await tx.branch.update({ where: { id }, data: { status: 'Deleted' } });
            return 0;
        });
        if (boundStaff > 0) {
            return res.status(409).json({ error: `Bu filialga ${boundStaff} ta resepshn biriktirilgan. Avval ularni boshqa filialga o'tkazing.` });
        }
        res.json({ success: true });
    } catch (error: any) {
        console.error('Branch delete error:', error);
        res.status(500).json({ error: error.message || 'Failed to delete branch' });
    }
});

// --- Receptionists ---
app.get('/api/receptionists', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) {
            return res.status(400).json({ error: 'clinicId is required' });
        }

        const receptionists = await prisma.receptionist.findMany({
            where: {
                clinicId: clinicId as string,
                status: { not: 'Deleted' }
            }
        });
        res.json(receptionists.map(publicStaff));
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch receptionists' });
    }
});

app.post('/api/receptionists', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('doctors', 'list', 'create'), "xodim qo'shish"))) return;
        const { firstName, lastName, phone, username, password, clinicId } = req.body;

        if (!firstName || !lastName || !username || !password) {
            return res.status(400).json({ error: 'Barcha maydonlar to\'ldirilishi shart' });
        }

        if (username && !(await isLoginFree(username, undefined))) {
            return res.status(400).json({ error: await loginTakenMessage(username) });
        }

        let passwordData = password;
        if (password) {
            const salt = await bcrypt.genSalt(10);
            passwordData = await bcrypt.hash(password, salt);
        }
        const data: any = {
            firstName, lastName, phone, username, password: passwordData, clinicId,
            status: 'Active'
        };
        // Filial: bog'langan resepshn qo'shgan hamkasb doim uning filialiga tushadi
        // (aks holda "barcha filiallar" akkaunt yaratib, cheklovdan chiqib ketardi);
        // boshqa hollarda — faqat klinika egasi tanlaganda.
        if ((req as any).branchLock) {
            data.branchId = (req as any).branchLock;
        } else if (req.body.branchId && canAssignStaffBranch(req)) {
            data.branchId = await resolveBranchId(req, (req as any).user?.clinicId || clinicId || null);
        }

        const newReceptionist = await prisma.receptionist.create({ data });
        res.json(publicStaff(newReceptionist));
    } catch (error: any) {
        console.error('Receptionist creation error:', error);
        if (error.code === 'P2002') {
            return res.status(400).json({ error: 'Bu login (username) allaqachon band.' });
        }
        res.status(500).json({ error: error.message || 'Failed to create receptionist' });
    }
});

app.put('/api/receptionists/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('doctors', 'list', 'edit'), "xodimni tahrirlash"))) return;
        if (!(await assertOwnership(req, res, 'receptionist', req.params.id))) return;
        const { username } = req.body;
        if (username && !(await isLoginFree(username, { model: 'receptionist', id: req.params.id }))) {
            return res.status(400).json({ error: await loginTakenMessage(username) });
        }
        // Faqat ma'lum maydonlar: ilgari body to'liq yozilardi (clinicId, telegramChatId va
        // keyin branchId ham — bog'langan resepshn o'zini "barcha filiallar"ga chiqarardi).
        const updateData: any = {};
        for (const key of ['firstName', 'lastName', 'phone', 'username', 'status'] as const) {
            if (req.body[key] !== undefined) updateData[key] = req.body[key];
        }
        if (req.body.password) {
            const salt = await bcrypt.genSalt(10);
            updateData.password = await bcrypt.hash(String(req.body.password), salt);
        }
        if (req.body.branchId !== undefined) {
            if (!canAssignStaffBranch(req)) {
                return res.status(403).json({ error: 'Xodim filialini faqat klinika egasi belgilaydi' });
            }
            if (req.body.branchId) {
                // Klinika xodimning o'zidan (SUPER_ADMIN tokenida clinicId yo'q)
                const target = await prisma.receptionist.findUnique({ where: { id: req.params.id }, select: { clinicId: true } });
                const branchId = await resolveBranchId({ body: { branchId: req.body.branchId } }, target?.clinicId || null);
                // Noto'g'ri/o'chirilgan filial jimgina "barcha filiallar"ga aylanmasin
                if (!branchId) return res.status(400).json({ error: 'Filial topilmadi' });
                updateData.branchId = branchId;
            } else {
                updateData.branchId = null;
            }
        }
        const receptionist = await prisma.receptionist.update({
            where: { id: req.params.id },
            data: updateData
        });
        res.json(publicStaff(receptionist));
    } catch (error: any) {
        console.error('Receptionist update error:', error);
        if (error.code === 'P2002') {
            return res.status(400).json({ error: 'Bu login (username) allaqachon band.' });
        }
        res.status(500).json({ error: error.message || 'Failed to update receptionist' });
    }
});

app.delete('/api/receptionists/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('doctors', 'list', 'delete'), "xodimni o'chirish"))) return;
        if (!(await assertOwnership(req, res, 'receptionist', req.params.id))) return;
        await prisma.receptionist.update({
            where: { id: req.params.id },
            data: { status: 'Deleted' }
        });
        res.json({ success: true });
    } catch (error: any) {
        console.error('Receptionist delete error:', error);
        res.status(500).json({ error: error.message || 'Failed to delete receptionist' });
    }
});

// ============================================================
// --- Lab Technicians ---
// ============================================================

app.get('/api/lab-technicians', authenticateToken, async (req: any, res: any) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const technicians = await (prisma as any).labTechnician.findMany({
            where: { clinicId: clinicId as string, status: { not: 'Deleted' } },
            orderBy: { lastName: 'asc' }
        });
        res.json(technicians.map(publicStaff));
    } catch (error: any) {
        res.status(500).json({ error: 'Failed to fetch lab technicians' });
    }
});

app.post('/api/lab-technicians', authenticateToken, async (req: any, res: any) => {
    try {
        if (!(await allow(req, res, p => p.can('doctors', 'list', 'create'), "xodim qo'shish"))) return;
        const { firstName, lastName, specialty, phone, clinicId, username, password } = req.body;
        if (!firstName || !lastName || !phone || !clinicId) {
            return res.status(400).json({ error: 'Barcha maydonlar to\'ldirilishi shart' });
        }
        if (username && !(await isLoginFree(username, undefined))) {
            return res.status(400).json({ error: await loginTakenMessage(username) });
        }
        const data: any = { firstName, lastName, specialty: specialty || 'Umumiy', phone, clinicId, status: 'Active' };
        if (username) data.username = username;
        if (password) {
            const salt = await bcrypt.genSalt(10);
            data.password = await bcrypt.hash(password, salt);
        }
        const technician = await (prisma as any).labTechnician.create({ data });
        res.json(publicStaff(technician));
    } catch (error: any) {
        res.status(500).json({ error: error.message || 'Failed to create lab technician' });
    }
});

app.put('/api/lab-technicians/:id', authenticateToken, async (req: any, res: any) => {
    try {
        if (!(await allow(req, res, p => p.can('doctors', 'list', 'edit'), "xodimni tahrirlash"))) return;
        if (!(await assertOwnership(req, res, 'labTechnician', req.params.id))) return;
        const { firstName, lastName, specialty, phone, status, username, password } = req.body;
        if (username && !(await isLoginFree(username, { model: 'labTechnician', id: req.params.id }))) {
            return res.status(400).json({ error: await loginTakenMessage(username) });
        }
        const data: any = {};
        if (firstName !== undefined) data.firstName = firstName;
        if (lastName !== undefined) data.lastName = lastName;
        if (specialty !== undefined) data.specialty = specialty;
        if (phone !== undefined) data.phone = phone;
        if (status !== undefined) data.status = status;
        if (username !== undefined) data.username = username || null;
        if (password) {
            const salt = await bcrypt.genSalt(10);
            data.password = await bcrypt.hash(password, salt);
        }
        const technician = await (prisma as any).labTechnician.update({ where: { id: req.params.id }, data });
        res.json(publicStaff(technician));
    } catch (error: any) {
        res.status(500).json({ error: error.message || 'Failed to update lab technician' });
    }
});

app.delete('/api/lab-technicians/:id', authenticateToken, async (req: any, res: any) => {
    try {
        if (!(await allow(req, res, p => p.can('doctors', 'list', 'delete'), "xodimni o'chirish"))) return;
        if (!(await assertOwnership(req, res, 'labTechnician', req.params.id))) return;
        await (prisma as any).labTechnician.update({
            where: { id: req.params.id },
            data: { status: 'Deleted' }
        });
        res.json({ success: true });
    } catch (error: any) {
        res.status(500).json({ error: error.message || 'Failed to delete lab technician' });
    }
});

// ============================================================
// --- Lab Orders ---
// ============================================================

const LAB_STATUSES = ['Pending', 'In-Progress', 'Ready', 'Delivered', 'Cancelled'];
// Texnikka to'lov usullari — Kassadagi xarajat usullari bilan bir xil (Avans, Sug'urta emas)
const LAB_EXPENSE_METHODS = ['Cash', 'Card', 'Click', 'Transfer'];
// Ro'yxatda "To'langan" ko'rinishi uchun bog'langan xarajat. Ilgari "Topshirildi"da
// avtomatik yozilgan xarajatlar ham shu bog'lam orqali to'langan bo'lib ko'rinadi.
const LAB_ORDER_INCLUDE = { expense: { select: { id: true, amount: true, method: true, date: true } } };

const labText = (value: unknown, max = 500): string | null => {
    const s = typeof value === 'string' ? value.trim() : '';
    return s ? s.slice(0, max) : null;
};
const isIsoDay = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** :id bo'yicha buyurtma, klinika egaligi tekshirilgan. Topilmasa javob yuboriladi va null qaytadi */
async function loadLabOrder(req: any, res: any) {
    if (!(await assertOwnership(req, res, 'labOrder', req.params.id))) return null;
    const order = await prisma.labOrder.findUnique({ where: { id: req.params.id } });
    if (!order) res.status(404).json({ error: 'Buyurtma topilmadi' });
    return order;
}

app.get('/api/lab-orders', authenticateToken, async (req: any, res: any) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const user = (req as any).user;
        const where: any = { clinicId: clinicId as string };
        if (user?.role === 'LAB_TECHNICIAN' && user?.technicianId) {
            where.technicianId = user.technicianId;
        }
        // Bog'langan resepshnga — faqat o'z filiali bemorlarining buyurtmalari
        // (LabOrder'da bemorga relation yo'q, shuning uchun id'lar orqali)
        if ((req as any).branchLock) {
            const own = await prisma.patient.findMany({ where: { clinicId: clinicId as string, branchId: (req as any).branchLock }, select: { id: true } });
            where.patientId = { in: own.map((p: { id: string }) => p.id) };
        }
        const orders = await prisma.labOrder.findMany({
            where,
            orderBy: { orderedAt: 'desc' },
            include: LAB_ORDER_INCLUDE,
        });
        res.json(orders);
    } catch (error: any) {
        console.error('Lab orders fetch error:', error);
        res.status(500).json({ error: 'Failed to fetch lab orders' });
    }
});

app.post('/api/lab-orders', authenticateToken, async (req: any, res: any) => {
    try {
        if (!(await allow(req, res, p => p.can('lab', 'orders', 'create'), "buyurtma qo'shish"))) return;
        const { patientName, doctorName, technicianId, technicianName, clinicId, orderType, material, toothNumbers, notes, deadline, price, priority, clinicianNotes } = req.body;
        if (!patientName || !technicianId || !clinicId || !orderType || !deadline) {
            return res.status(400).json({ error: 'Majburiy maydonlar to\'ldirilmagan' });
        }
        // Texnik shu klinikaniki bo'lishi shart (boshqa klinika texnigiga buyurtma yozilmasin)
        const scopedClinicId = getScopedClinicId(req) || clinicId;
        const technician = await (prisma as any).labTechnician.findFirst({
            where: { id: String(technicianId), clinicId: scopedClinicId },
            select: { firstName: true, lastName: true },
        });
        if (!technician) return res.status(400).json({ error: 'Texnik topilmadi' });
        const order = await (prisma as any).labOrder.create({
            data: {
                patientName,
                doctorName: doctorName || '',
                technicianId: String(technicianId),
                technicianName: technicianName || `${technician.lastName || ''} ${technician.firstName || ''}`.trim(),
                clinicId: scopedClinicId,
                orderType,
                material: material || null,
                toothNumbers: toothNumbers || null,
                notes: notes || null,
                deadline,
                price: parseFloat(price) || 0,
                priority: priority || 'Normal',
                clinicianNotes: clinicianNotes || null,
                status: 'Pending'
            },
            include: LAB_ORDER_INCLUDE,
        });

        res.json(order);
    } catch (error: any) {
        console.error('Lab order create error:', error);
        res.status(500).json({ error: error.message || 'Failed to create lab order' });
    }
});

/**
 * PUT da o'zgartirsa bo'ladigan maydonlar — faqat so'rovda kelganlari.
 * Ilgari req.body to'liq yozilardi: clinicId yoki deliveredAt ham o'zgarib ketishi mumkin edi.
 */
async function labOrderUpdateData(b: any, current: { clinicId: string; technicianId: string; status: string; deadline: string }): Promise<{ error: string } | { data: Record<string, any> }> {
    const data: Record<string, any> = {};
    if (b.patientName !== undefined) {
        const v = labText(b.patientName, 200);
        if (!v) return { error: 'Bemor tanlanmagan' };
        data.patientName = v;
    }
    if (b.doctorName !== undefined) data.doctorName = labText(b.doctorName, 200) || '';
    // Texnik shu klinikaniki bo'lishi shart, ismi bazadan olinadi. O'chirilgan texnikka
    // yangi ish berilmaydi, lekin unga avval berilgan buyurtma tahrirlanaveradi.
    if (b.technicianId !== undefined) {
        const tech = b.technicianId
            ? await prisma.labTechnician.findFirst({ where: { id: String(b.technicianId), clinicId: current.clinicId } })
            : null;
        const changed = String(b.technicianId || '') !== current.technicianId;
        if (changed && (!tech || tech.status === 'Deleted')) return { error: 'Texnik tanlanmagan' };
        if (tech) {
            data.technicianId = tech.id;
            data.technicianName = `${tech.lastName} ${tech.firstName}`.trim();
        }
    }
    if (b.orderType !== undefined) {
        const v = labText(b.orderType, 100);
        if (!v) return { error: 'Ish turi tanlanmagan' };
        data.orderType = v;
    }
    if (b.material !== undefined) data.material = labText(b.material, 100);
    if (b.toothNumbers !== undefined) data.toothNumbers = labText(b.toothNumbers, 100);
    if (b.notes !== undefined) data.notes = labText(b.notes);
    if (b.clinicianNotes !== undefined) data.clinicianNotes = labText(b.clinicianNotes, 1000);
    if (b.technicianNotes !== undefined) data.technicianNotes = labText(b.technicianNotes, 1000);
    // Eski yozuvdagi muddat o'zgarmasa tekshirilmaydi — tahrir boshqa maydon uchun to'xtab qolmasin
    if (b.deadline !== undefined && b.deadline !== current.deadline) {
        if (!isIsoDay(b.deadline)) return { error: "Muddat noto'g'ri" };
        data.deadline = b.deadline;
    }
    // Narx texnikka to'langandan keyin o'zgarsa ham to'lov (xarajat) o'zgarmaydi — pul allaqachon berilgan
    if (b.price !== undefined) data.price = Math.max(0, parseFloat(b.price) || 0);
    if (b.priority !== undefined) data.priority = b.priority === 'Urgent' ? 'Urgent' : 'Normal';
    if (b.status !== undefined) {
        if (!LAB_STATUSES.includes(b.status)) return { error: "Noto'g'ri holat" };
        data.status = b.status;
        // Topshirilgan sana faqat holat o'zgarganda — tahrirda qayta saqlansa siljimaydi
        if (b.status === 'Delivered' && current.status !== 'Delivered') data.deliveredAt = new Date();
        if (b.status !== 'Delivered' && current.status === 'Delivered') data.deliveredAt = null;
    }
    return { data };
}

app.put('/api/lab-orders/:id', authenticateToken, async (req: any, res: any) => {
    try {
        if (!(await allow(req, res, p => p.can('lab', 'orders', 'edit'), "buyurtmani o'zgartirish"))) return;
        const current = await loadLabOrder(req, res);
        if (!current) return;
        const parsed = await labOrderUpdateData(req.body || {}, current);
        if ('error' in parsed) return res.status(400).json({ error: parsed.error });
        const { data } = parsed;
        const order = await prisma.labOrder.update({ where: { id: current.id }, data, include: LAB_ORDER_INCLUDE });

        // Ish tayyor bo'ldi — buyurtma bergan shifokor bemorni chaqira oladi.
        // Texnik statusni o'zi qo'ygani uchun unga xabar ketmaydi.
        if (data.status === 'Ready') {
            await notif.labOrderReady(order);
        }
        // Bemorga topshirildi — qo'ng'iroqdagi ish yopiladi
        if (data.status === 'Delivered' || data.status === 'Cancelled') {
            await notif.resolve(notif.TYPES.LAB_ORDER_READY, order.id);
        }

        res.json(order);
    } catch (error: any) {
        console.error('Lab order update error:', error);
        res.status(500).json({ error: 'Buyurtmani yangilashda xatolik' });
    }
});

app.delete('/api/lab-orders/:id', authenticateToken, async (req: any, res: any) => {
    try {
        if (!(await allow(req, res, p => p.can('lab', 'orders', 'delete'), "buyurtmani o'chirish"))) return;
        const current = await loadLabOrder(req, res);
        if (!current) return;
        // Texnikka to'langan bo'lsa pul haqiqatan chiqib ketgan — xarajat Kassada qoladi,
        // faqat buyurtmaga bog'lanishi uziladi
        await prisma.$transaction([
            prisma.expense.updateMany({ where: { labOrderId: current.id }, data: { labOrderId: null } }),
            prisma.labOrder.delete({ where: { id: current.id } }),
        ]);
        res.json({ success: true });
    } catch (error: any) {
        console.error('Lab order delete error:', error);
        res.status(500).json({ error: "Buyurtmani o'chirishda xatolik" });
    }
});

// Laborant ruxsatlar jadvalida yo'q (permsOf uni cheklamaydi) — o'z ishiga o'zi to'lov yozmasin
const denyLabTechnicianMoney = (req: any, res: any, what: string): boolean => {
    if (req.user?.role !== 'LAB_TECHNICIAN') return false;
    denyPerm(res, what);
    return true;
};

// Texnikka to'lov — alohida amal: usuli so'raladi, Laboratoriya xarajati bo'lib Kassaga tushadi
// (naqd bo'lsa bugungi yashikdan chiqadi). Ilgari "Topshirildi"da usulsiz xarajat jimgina yozilardi.
app.post('/api/lab-orders/:id/pay', authenticateToken, async (req: any, res: any) => {
    try {
        if (denyLabTechnicianMoney(req, res, "xarajat qo'shish")) return;
        if (!(await allow(req, res, p => p.can('finance', 'expenses', 'create'), "xarajat qo'shish"))) return;
        const current = await loadLabOrder(req, res);
        if (!current) return;
        if (current.status === 'Cancelled') return res.status(400).json({ error: "Bekor qilingan buyurtma uchun to'lov yozilmaydi" });
        const b = req.body || {};
        if (!LAB_EXPENSE_METHODS.includes(b.method)) return res.status(400).json({ error: "To'lov usuli tanlanmagan" });
        const amount = b.amount !== undefined && b.amount !== null && b.amount !== '' ? parseFloat(b.amount) : current.price;
        if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: "Summa noto'g'ri" });
        // Bitta buyurtmaga bitta to'lov (Expense.labOrderId yagona)
        if (await prisma.expense.findUnique({ where: { labOrderId: current.id } })) {
            return res.status(409).json({ error: "Bu buyurtma uchun to'lov allaqachon yozilgan" });
        }

        const expense = await prisma.expense.create({
            data: {
                date: todayTashkent(),
                amount,
                category: 'Lab',
                // Sarlavha foydalanuvchi tilida keladi; kelmasa — o'zbekcha
                title: labText(b.title, 200) || `Laboratoriya: ${current.patientName} — ${current.orderType}`,
                method: b.method,
                note: current.technicianName ? `Texnik: ${current.technicianName}` : null,
                clinicId: current.clinicId,
                branchId: await resolveBranchId(req, current.clinicId),
                labOrderId: current.id,
            },
        });
        await writeCashAudit({
            branchId: expense.branchId ?? null,
            clinicId: expense.clinicId, date: expense.date, action: 'Create', entityType: 'Expense', entityId: expense.id,
            summary: `Xarajat: ${expense.title} - ${Math.round(expense.amount)} (${expense.method})`,
            user: req.user,
        });

        const order = await prisma.labOrder.findUnique({ where: { id: current.id }, include: LAB_ORDER_INCLUDE });
        res.json(order);
    } catch (error: any) {
        // Ikki oynadan bir vaqtda bosilsa — ikkinchisi yagonalik chekloviga uriladi
        if (error?.code === 'P2002') return res.status(409).json({ error: "Bu buyurtma uchun to'lov allaqachon yozilgan" });
        console.error('Lab order pay error:', error);
        res.status(500).json({ error: "To'lovni saqlashda xatolik" });
    }
});

// Adashib yozilgan to'lovni bekor qilish — xarajat o'chiriladi (Kassada xarajatni o'chirish bilan bir xil ruxsat)
app.delete('/api/lab-orders/:id/pay', authenticateToken, async (req: any, res: any) => {
    try {
        if (denyLabTechnicianMoney(req, res, "xarajatni o'chirish")) return;
        if (!(await allow(req, res, p => p.can('finance', 'expenses', 'delete'), "xarajatni o'chirish"))) return;
        const current = await loadLabOrder(req, res);
        if (!current) return;
        const expense = await prisma.expense.findUnique({ where: { labOrderId: current.id } });
        if (expense) {
            await prisma.expense.delete({ where: { id: expense.id } });
            await writeCashAudit({
                branchId: expense.branchId ?? null,
                clinicId: expense.clinicId, date: expense.date, action: 'Delete', entityType: 'Expense', entityId: expense.id,
                summary: `Xarajat "${expense.title}" - ${Math.round(expense.amount)} o'chirildi`,
                user: req.user,
            });
        }
        const order = await prisma.labOrder.findUnique({ where: { id: current.id }, include: LAB_ORDER_INCLUDE });
        res.json(order);
    } catch (error: any) {
        console.error('Lab order unpay error:', error);
        res.status(500).json({ error: "To'lovni bekor qilishda xatolik" });
    }
});

// --- Inventory Log Delete ---
app.delete('/api/inventory/logs/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('inventory', 'items', 'delete'), "ombor yozuvini o'chirish"))) return;
        const log = await (prisma as any).inventoryLog.findUnique({
            where: { id: req.params.id }
        });
        if (!log) {
            return res.status(404).json({ error: 'Log not found' });
        }
        // Egalik: log tegishli ombor mahsuloti orqali klinikaga tekshiriladi
        if (!(await assertOwnership(req, res, 'inventoryItem', log.itemId))) return;
        // Reverse the stock change: if log.change was negative (OUT), adding it back restores stock
        await (prisma as any).inventoryItem.update({
            where: { id: log.itemId },
            data: { quantity: { increment: -log.change } }
        });
        await (prisma as any).inventoryLog.delete({
            where: { id: req.params.id }
        });
        res.json({ success: true });
    } catch (error: any) {
        console.error('Delete inventory log error:', error);
        res.status(500).json({ error: error.message || 'Failed to delete inventory log' });
    }
});

// --- Service Categories ---
app.get('/api/categories', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) {
            return res.status(400).json({ error: 'clinicId is required' });
        }
        const categories = await prisma.serviceCategory.findMany({
            where: { clinicId: clinicId as string },
            orderBy: { name: 'asc' }
        });
        res.json(categories);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch categories' });
    }
});

app.post('/api/categories', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('settings', 'services', 'create'), "xizmat qo'shish"))) return;
        const category = await prisma.serviceCategory.create({
            data: req.body
        });
        res.json(category);
    } catch (error) {
        res.status(500).json({ error: 'Failed to create category' });
    }
});

app.put('/api/categories/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('settings', 'services', 'edit'), "narxni o'zgartirish"))) return;
        if (!(await assertOwnership(req, res, 'serviceCategory', req.params.id))) return;
        const category = await prisma.serviceCategory.update({
            where: { id: req.params.id },
            data: req.body
        });
        res.json(category);
    } catch (error) {
        res.status(500).json({ error: 'Failed to update category' });
    }
});

app.delete('/api/categories/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('settings', 'services', 'delete'), "xizmatni o'chirish"))) return;
        if (!(await assertOwnership(req, res, 'serviceCategory', req.params.id))) return;
        await prisma.serviceCategory.delete({
            where: { id: req.params.id }
        });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Failed to delete category' });
    }
});

// --- Services ---
app.get('/api/services', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) {
            return res.status(400).json({ error: 'clinicId is required' });
        }

        const services = await prisma.service.findMany({
            where: { clinicId: clinicId as string },
            include: { category: true }
        });
        res.json(services);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch services' });
    }
});

/**
 * Klinikada "Nazorat vaqti" qoidasi bo'lmasa — birinchi nazorat yaratilganda
 * standart shablon + qoida o'zi qo'shiladi (7 kun oldin, avval Telegram,
 * keyin SMS). Administrator uni Xabarlar → Avtomatika bo'limida o'zgartiradi
 * yoki o'chiradi. Shifokor hech narsa sozlamaydi.
 */
async function ensureRecallRule(clinicId: string) {
    try {
        const existing = await prisma.automationRule.findFirst({
            where: { clinicId, trigger: 'recall_due' },
            select: { id: true },
        });
        if (existing) return;
        const text = "Hurmatli {bemor_ismi}! {klinika_nomi} klinikasidan eslatma: {sana} kuni {tashrif} uchun kelishingiz kerak{sabab}. Qabulga yozilish uchun javob yozing yoki qo'ng'iroq qiling.";
        const template = await prisma.messageTemplate.create({
            data: { clinicId, name: 'Nazorat eslatmasi', text },
        });
        void submitTemplateToEskizModeration(template.id, clinicId, text);
        await prisma.automationRule.create({
            data: {
                clinicId,
                name: 'Nazorat vaqti (qayta tashrif)',
                templateId: template.id,
                trigger: 'recall_due',
                hoursBefore: 7,
                channel: 'telegram_first',
                doctorId: null,
            },
        });
        console.log(`🔔 Klinika ${clinicId} uchun nazorat qoidasi avtomatik yaratildi`);
    } catch (err: any) {
        console.error('Nazorat qoidasini yaratib bo\'lmadi:', err?.message || err);
    }
}

// ═══════════════════════════════════════════════════════════════════════
// NAZORAT (QAYTA TASHRIF)
// Shifokor qabulni yakunlaganda "N oydan keyin kelsin" deb belgilaydi.
// Aniq vaqti yo'q, kalendarga tushmaydi. Muddati yaqinlashganda avtomatika
// (triggers.ts → 'recall_due') bemorga xabar yuboradi, resepshn esa bosh
// sahifadagi ro'yxatdan qo'ng'iroq qiladi. Bemor yozilganda qabulga
// bog'lanadi (linkRecallToAppointment), qabul yakunlanganda "done" bo'ladi.
// ═══════════════════════════════════════════════════════════════════════

/** Toshkent bo'yicha YYYY-MM-DD; `offsetDays` bilan siljitiladi */
const recallDateStr = (offsetDays = 0) =>
    new Date(Date.now() + 5 * 3600000 + offsetDays * 86400000).toISOString().split('T')[0];

/**
 * Yangi yoki yakunlangan qabulni bemorning ochiq nazoratiga bog'laydi.
 * Oyna: nazorat sanasidan ±45 kun. Qabul yakunlangan bo'lsa nazorat "done",
 * aks holda "booked". Xato bo'lsa jim — qabul yaratish to'xtamasligi kerak.
 */
async function linkRecallToAppointment(appt: { id: string; patientId: string; date: string; status?: string | null }) {
    try {
        if (!appt?.patientId || !appt?.date) return;
        const base = Date.parse(`${appt.date}T00:00:00Z`);
        if (isNaN(base)) return;
        const from = new Date(base - 45 * 86400000).toISOString().split('T')[0];
        const to = new Date(base + 45 * 86400000).toISOString().split('T')[0];
        const open = await prisma.recall.findMany({
            where: {
                patientId: appt.patientId,
                status: { in: ['planned', 'reminded', 'booked'] },
                dueDate: { gte: from, lte: to },
            },
            select: { id: true },
        });
        if (open.length === 0) return;
        await prisma.recall.updateMany({
            where: { id: { in: open.map((r: any) => r.id) } },
            data: { status: appt.status === 'Completed' ? 'done' : 'booked', appointmentId: appt.id },
        });
    } catch (err: any) {
        console.error('Nazoratni qabulga bog\'lab bo\'lmadi:', err?.message || err);
    }
}

app.get('/api/recalls', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const { patientId, due, status } = req.query as Record<string, string | undefined>;
        const where: any = { clinicId: String(clinicId) };
        if (patientId) where.patientId = patientId;
        // Bog'langan resepshnga — faqat o'z filiali bemorlari (?patientId= bilan ham)
        if ((req as any).branchLock) where.patient = { branchId: (req as any).branchLock };
        if (status) where.status = { in: status.split(',') };
        else if (due !== undefined) {
            // Resepshn ro'yxati: muddati kelgan yoki N kun ichida keladiganlar
            const days = Math.max(0, parseInt(due) || 0);
            where.status = { in: ['planned', 'reminded'] };
            where.dueDate = { lte: recallDateStr(days) };
        }
        const recalls = await prisma.recall.findMany({
            where,
            include: { patient: { select: { id: true, firstName: true, lastName: true, phone: true, doctorId: true } } },
            orderBy: { dueDate: 'asc' },
        });
        res.json(recalls);
    } catch (error: any) {
        console.error('Nazorat ro\'yxati xatosi:', error);
        res.status(500).json({ error: 'Failed to load recalls' });
    }
});

app.post('/api/recalls', authenticateToken, async (req, res) => {
    try {
        const u = (req as any).user;
        const { patientId, doctorId, dueDate, reason, kind } = req.body || {};
        // 'treatment' — davolash davom etadi (kunlar), aks holda nazorat ko'rigi
        const visitKind = kind === 'treatment' ? 'treatment' : 'checkup';
        const clinicId = u?.role === 'SUPER_ADMIN' ? req.body?.clinicId : u?.clinicId;
        if (!clinicId || !patientId || !dueDate) return res.status(400).json({ error: 'patientId va dueDate kerak' });
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dueDate))) return res.status(400).json({ error: 'dueDate YYYY-MM-DD bo\'lishi kerak' });
        const patient = await prisma.patient.findUnique({ where: { id: patientId } });
        if (!patient || patient.clinicId !== clinicId) return res.status(404).json({ error: 'Bemor topilmadi' });

        // Bir sanaga ikki marta bosilsa — ikkinchi yozuv yaratilmaydi
        const duplicate = await prisma.recall.findFirst({
            where: { patientId, dueDate: String(dueDate), status: { in: ['planned', 'reminded'] } },
        });
        if (duplicate) return res.json(duplicate);

        // Qabul yakunlanganda (mergeCheckup): ko'p tashrifli davolashda har tashrif
        // yangi nazorat qo'shmasin — bemorning ochiq nazorati bo'lsa, uning sanasi
        // oxirgi qarorga ko'chadi va eslatma qaytadan yuboriladi.
        if (req.body?.mergeCheckup === true && visitKind === 'checkup') {
            const open = await prisma.recall.findFirst({
                where: { patientId, kind: 'checkup', status: { in: ['planned', 'reminded'] } },
                orderBy: { dueDate: 'asc' },
            });
            if (open) {
                const moved = await prisma.recall.update({
                    where: { id: open.id },
                    data: {
                        dueDate: String(dueDate),
                        reason: reason ? String(reason).slice(0, 200) : open.reason,
                        doctorId: doctorId || open.doctorId,
                        status: 'planned',
                        remindedAt: null,
                    },
                });
                return res.json(moved);
            }
        }

        const recall = await prisma.recall.create({
            data: {
                clinicId,
                patientId,
                doctorId: doctorId || patient.doctorId || null,
                dueDate: String(dueDate),
                reason: reason ? String(reason).slice(0, 200) : null,
                kind: visitKind,
                status: 'planned',
            },
        });
        // Standart qoida tizim tomonidan yaratiladi — jurnalda xodim nomidan ko'rinmasin
        await runWithoutActor(() => ensureRecallRule(clinicId));
        res.json(recall);
    } catch (error: any) {
        console.error('Nazorat yaratish xatosi:', error);
        res.status(500).json({ error: 'Failed to create recall' });
    }
});

app.put('/api/recalls/:id', authenticateToken, async (req, res) => {
    try {
        const u = (req as any).user;
        const existing = await prisma.recall.findUnique({ where: { id: req.params.id } });
        if (!existing) return res.status(404).json({ error: 'Topilmadi' });
        if (u?.role !== 'SUPER_ADMIN' && existing.clinicId !== u?.clinicId) return res.status(403).json({ error: 'Ruxsat yo\'q' });
        const { status, dueDate, reason, appointmentId } = req.body || {};
        const data: any = {};
        if (status !== undefined) {
            if (!['planned', 'reminded', 'booked', 'done', 'cancelled'].includes(status)) return res.status(400).json({ error: 'Noto\'g\'ri status' });
            data.status = status;
        }
        if (dueDate !== undefined) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dueDate))) return res.status(400).json({ error: 'dueDate YYYY-MM-DD bo\'lishi kerak' });
            data.dueDate = String(dueDate);
        }
        if (reason !== undefined) data.reason = reason ? String(reason).slice(0, 200) : null;
        if (appointmentId !== undefined) data.appointmentId = appointmentId || null;
        const recall = await prisma.recall.update({ where: { id: req.params.id }, data });
        res.json(recall);
    } catch (error: any) {
        console.error('Nazorat yangilash xatosi:', error);
        res.status(500).json({ error: 'Failed to update recall' });
    }
});

// ─── Qabulni yakunlash talablari ─────────────────────────────────────────────
//
// Klinika xizmatga "rasm majburiy" / "material majburiy" belgisini qo'yadi:
// shu xizmat bajarilgan qabulni shifokor rasm yuklamaguncha yoki ombordan
// material yozmaguncha yakunlay olmaydi (tekshiruv bemor kartasida).
// Migratsiyasiz: PlatformSetting'da har klinikaga bitta qator — xizmat id → talab.
// Qator yo'q klinikada hech narsa talab qilinmaydi.
type ServiceRequirementRow = { photo?: true; materials?: true };
const visitReqKey = (clinicId: string) => `visitreq:${clinicId}`;

const parseVisitReq = (raw: string | null | undefined): Record<string, ServiceRequirementRow> => {
    if (!raw) return {};
    try {
        const v = JSON.parse(raw);
        if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
        const out: Record<string, ServiceRequirementRow> = {};
        for (const [id, r] of Object.entries<any>(v)) {
            if (!/^\d{1,10}$/.test(id) || !r || typeof r !== 'object') continue;
            const row: ServiceRequirementRow = {};
            if (r.photo === true) row.photo = true;
            if (r.materials === true) row.materials = true;
            if (row.photo || row.materials) out[id] = row;
        }
        return out;
    } catch {
        return {};
    }
};

app.get('/api/visit-requirements', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const row = await prisma.platformSetting.findUnique({ where: { key: visitReqKey(clinicId) } });
        res.json({ services: parseVisitReq(row?.value) });
    } catch (error: any) {
        console.error("Yakunlash talablarini o'qishda xatolik:", error?.message || error);
        res.status(500).json({ error: "Talablarni o'qib bo'lmadi" });
    }
});

app.put('/api/visit-requirements/:serviceId', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('settings', 'services', 'edit'), 'xizmatni tahrirlash'))) return;
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const serviceId = parseInt(req.params.serviceId);
        if (!Number.isFinite(serviceId)) return res.status(400).json({ error: "Noto'g'ri xizmat" });
        const service = await prisma.service.findUnique({ where: { id: serviceId }, select: { clinicId: true } });
        if (!service || service.clinicId !== clinicId) return res.status(404).json({ error: 'Xizmat topilmadi' });

        const key = visitReqKey(clinicId);
        const row = await prisma.platformSetting.findUnique({ where: { key } });
        const map = parseVisitReq(row?.value);
        const next: ServiceRequirementRow = {};
        if (req.body?.photo === true) next.photo = true;
        if (req.body?.materials === true) next.materials = true;
        if (next.photo || next.materials) map[String(serviceId)] = next;
        else delete map[String(serviceId)];

        const value = JSON.stringify(map);
        await prisma.platformSetting.upsert({
            where: { key },
            update: { value, updatedAt: new Date() },
            create: { key, value },
        });
        res.json({ services: map });
    } catch (error: any) {
        console.error('Yakunlash talablarini saqlashda xatolik:', error?.message || error);
        res.status(500).json({ error: "Talablarni saqlab bo'lmadi" });
    }
});

// ─── Laboratoriya ro'yxatlari ────────────────────────────────────────────────
//
// "Yangi buyurtma" oynasidagi "Buyurtma turi" va "Material" ro'yxatlarini klinika
// o'zi tuzadi va tartiblaydi (Sozlamalar → Xizmatlar va narxlar). Migratsiyasiz:
// PlatformSetting'da har klinikaga bitta qator. null — klinika tegmagan, ilova
// o'zining standart ro'yxatini ko'rsatadi.
const LAB_LIST_MAX_ITEMS = 50;
const LAB_ITEM_MAX_LEN = 60;
const labOptionsKey = (clinicId: string) => `labopts:${clinicId}`;
type LabOptions = { orderTypes: string[] | null; materials: string[] | null };

/** Bo'sh, takroriy (katta-kichik harfdan qat'i nazar) va juda uzun nomlar tashlanadi */
const cleanLabList = (v: unknown): string[] | null => {
    if (!Array.isArray(v)) return null;
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of v) {
        if (typeof item !== 'string') continue;
        const name = item.replace(/\s+/g, ' ').trim().slice(0, LAB_ITEM_MAX_LEN);
        const k = name.toLowerCase();
        if (!name || seen.has(k)) continue;
        seen.add(k);
        out.push(name);
        if (out.length >= LAB_LIST_MAX_ITEMS) break;
    }
    return out.length > 0 ? out : null;
};

const parseLabOptions = (raw: string | null | undefined): LabOptions => {
    try {
        const v = raw ? JSON.parse(raw) : {};
        return { orderTypes: cleanLabList(v?.orderTypes), materials: cleanLabList(v?.materials) };
    } catch {
        return { orderTypes: null, materials: null };
    }
};

app.get('/api/lab-options', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const row = await prisma.platformSetting.findUnique({ where: { key: labOptionsKey(clinicId) } });
        res.json(parseLabOptions(row?.value));
    } catch (error: any) {
        console.error("Laboratoriya ro'yxatlarini o'qishda xatolik:", error?.message || error);
        res.status(500).json({ error: "Ro'yxatlarni o'qib bo'lmadi" });
    }
});

app.put('/api/lab-options', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('settings', 'services', 'edit'), "laboratoriya ro'yxatlarini sozlash"))) return;
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });
        const next: LabOptions = { orderTypes: cleanLabList(req.body?.orderTypes), materials: cleanLabList(req.body?.materials) };
        const key = labOptionsKey(clinicId);
        const value = JSON.stringify(next);
        await prisma.platformSetting.upsert({
            where: { key },
            update: { value, updatedAt: new Date() },
            create: { key, value },
        });
        res.json(next);
    } catch (error: any) {
        console.error("Laboratoriya ro'yxatlarini saqlashda xatolik:", error?.message || error);
        res.status(500).json({ error: "Ro'yxatlarni saqlab bo'lmadi" });
    }
});

// ─── Bosh sahifa: qo'ng'iroq natijalari ──────────────────────────────────────
//
// "Qo'ng'iroq qilish kerak" ro'yxatidagi qatorga resepshn natija yozadi. Qabul,
// lid va nazoratning holati o'z jadvalida o'zgaradi — bu yerda faqat o'sha
// jadvallarda joyi yo'q narsa saqlanadi: "ko'tarmadi" urinishlari va ro'yxatdan
// olish ("tabrikladim", "kerak emas"). Holatni o'zgartirgan natijalar ham
// yoziladi: ertangi qabullar va lidlar boshqa kompyuterda qayta yuklanmaydi,
// jurnal orqali ikkinchi resepshn ham qator yopilganini ko'radi.
//
// Migratsiyasiz: PlatformSetting'da har klinikaga BITTA qator va faqat bugungi
// kun. Yangi kun boshlanganda qator yangidan yoziladi — jadval o'smaydi.
const DESK_CALL_RESULTS = ['confirmed', 'cancelled', 'rescheduled', 'booked', 'thinking', 'rejected', 'dismissed', 'greeted'];
const DESK_CALL_KEY_RE = /^(cf|ns|ld|rc|bd)-[A-Za-z0-9_-]{1,80}$/;
const DESK_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DESK_CALLS_MAX = 2000;
type DeskCallEntry = { n?: number; r?: string; at: string; by?: string | null };
type DeskCallDay = { date: string; entries: Record<string, DeskCallEntry> };

const deskCallsKey = (clinicId: string) => `desk:calls:${clinicId}`;

const parseDeskCalls = (raw: string | null): DeskCallDay | null => {
    if (!raw) return null;
    try {
        const v = JSON.parse(raw);
        if (v && typeof v.date === 'string' && v.entries && typeof v.entries === 'object') return v;
    } catch { /* buzilgan qiymat — kun yangidan boshlanadi */ }
    return null;
};

/** Ish stoli faqat klinika egasi va resepshnda. Klinika tokendan olinadi. */
const deskCallsClinic = (req: any, res: any): string | null => {
    if (!['CLINIC_ADMIN', 'RECEPTIONIST', 'SUPER_ADMIN'].includes(req.user?.role)) {
        res.status(403).json({ error: "Ruxsat yo'q: qo'ng'iroqlar ro'yxati" });
        return null;
    }
    const clinicId = getScopedClinicId(req);
    if (!clinicId) {
        res.status(400).json({ error: 'clinicId is required' });
        return null;
    }
    return clinicId;
};

app.get('/api/desk/calls', authenticateToken, async (req: any, res: any) => {
    try {
        const clinicId = deskCallsClinic(req, res);
        if (!clinicId) return;
        const date = String(req.query.date || '');
        if (!DESK_DATE_RE.test(date)) return res.status(400).json({ error: "date YYYY-MM-DD bo'lishi kerak" });
        const rows: any[] = await prisma.$queryRawUnsafe(`SELECT "value" FROM "PlatformSetting" WHERE "key"=$1`, deskCallsKey(clinicId));
        const day = parseDeskCalls(rows.length ? rows[0].value : null);
        res.json({ date, entries: day && day.date === date ? day.entries : {} });
    } catch (error: any) {
        console.error("Qo'ng'iroqlar jurnalini o'qishda xatolik:", error?.message || error);
        res.status(500).json({ error: "Qo'ng'iroqlar jurnalini o'qib bo'lmadi" });
    }
});

// Bitta qatorga o'zgarish: noAnswer (+1 ko'tarmadi / -1 qaytarish) va/yoki
// result (natija; null — natijani olib tashlash).
app.post('/api/desk/calls', authenticateToken, async (req: any, res: any) => {
    try {
        const clinicId = deskCallsClinic(req, res);
        if (!clinicId) return;
        const { date, key, noAnswer, result } = req.body || {};
        if (!DESK_DATE_RE.test(String(date || ''))) return res.status(400).json({ error: "date YYYY-MM-DD bo'lishi kerak" });
        if (!DESK_CALL_KEY_RE.test(String(key || ''))) return res.status(400).json({ error: "Noto'g'ri qator" });
        if (noAnswer !== undefined && noAnswer !== 1 && noAnswer !== -1) return res.status(400).json({ error: "Noto'g'ri noAnswer" });
        if (result !== undefined && result !== null && !DESK_CALL_RESULTS.includes(result)) return res.status(400).json({ error: "Noto'g'ri natija" });
        if (noAnswer === undefined && result === undefined) return res.status(400).json({ error: "O'zgarish yo'q" });

        const storageKey = deskCallsKey(clinicId);
        const by = req.user?.name || null;
        // Ikki resepshn bir vaqtda bosishi mumkin: qiymat o'qilganidan beri
        // o'zgarmagan bo'lsagina yoziladi, aks holda qaytadan o'qib urinadi.
        for (let attempt = 0; attempt < 5; attempt++) {
            const rows: any[] = await prisma.$queryRawUnsafe(`SELECT "value" FROM "PlatformSetting" WHERE "key"=$1`, storageKey);
            const raw: string | null = rows.length ? rows[0].value : null;
            const current = parseDeskCalls(raw);
            // Kechadan ochiq qolgan sahifa bugungi jurnalni o'chirib yubormasin
            if (current && current.date > date) return res.status(409).json({ error: 'Sahifa eskirgan — yangilang' });
            const day: DeskCallDay = current && current.date === date ? current : { date, entries: {} };

            const prev = day.entries[key];
            const entry: DeskCallEntry = { ...(prev || {}), at: new Date().toISOString(), by };
            if (noAnswer !== undefined) entry.n = Math.max(0, Math.min(99, (prev?.n || 0) + noAnswer));
            if (result !== undefined) {
                if (result === null) delete entry.r;
                else entry.r = result;
            }
            if (!entry.n) delete entry.n;
            if (!entry.n && !entry.r) delete day.entries[key];
            else day.entries[key] = entry;
            if (Object.keys(day.entries).length > DESK_CALLS_MAX) return res.status(413).json({ error: "Bugungi jurnal to'lib qoldi" });

            const next = JSON.stringify(day);
            const written: number = rows.length
                ? await prisma.$executeRawUnsafe(
                    `UPDATE "PlatformSetting" SET "value"=$2,"updatedAt"=CURRENT_TIMESTAMP WHERE "key"=$1 AND "value" IS NOT DISTINCT FROM $3`,
                    storageKey, next, raw)
                : await prisma.$executeRawUnsafe(
                    `INSERT INTO "PlatformSetting" ("key","value","updatedAt") VALUES ($1,$2,CURRENT_TIMESTAMP) ON CONFLICT ("key") DO NOTHING`,
                    storageKey, next);
            if (written === 1) return res.json({ date, entries: day.entries });
        }
        res.status(409).json({ error: "Band — qayta urinib ko'ring" });
    } catch (error: any) {
        console.error("Qo'ng'iroq natijasini yozishda xatolik:", error?.message || error);
        res.status(500).json({ error: "Qo'ng'iroq natijasini saqlab bo'lmadi" });
    }
});

// ─── Bosh sahifa xaritasi: bemor kabinetda ───────────────────────────────────
//
// Bemor kabinetga kirganini shifokor ("Kirish") yoki resepshn ("Kirdi") belgilaydi.
// Qabulning o'z holati (Appointment.status) o'zgarmaydi: pul hisoblari va boshqa
// bo'limlar "Checked-In"/"Completed" ga qarab ishlashda davom etadi, qabul
// yakunlanganda esa bu belgi o'z-o'zidan ahamiyatini yo'qotadi.
//
// Migratsiyasiz, qo'ng'iroqlar jurnali kabi: PlatformSetting'da har klinikaga
// BITTA qator va faqat bugungi kun.
//
// Onlayn navbat va TV ekrani ham shu qatordan ishlaydi: kabinetga kirish = chaqiruv
// (TV ovoz bilan e'lon qiladi), `call` — "qayta chaqirish" payti, `tickets` — kun
// bo'yi o'zgarmaydigan navbat raqami (talon). Raqamni faqat server beradi: resepshn,
// TV va shifokor bir xil raqamni ko'radi.
const DESK_FLOW_MAX = 1000;
const DESK_APPT_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
type DeskFlowEntry = { in: string; by?: string | null; call?: string };
type DeskFlowDay = { date: string; entries: Record<string, DeskFlowEntry>; tickets?: Record<string, number>; seq?: number };
const DESK_OPEN_STATUSES = ['Pending', 'Confirmed', 'Checked-In'];

/** Hozirgi vaqt Toshkent bo'yicha, "HH:MM" */
const nowTashkentHHMM = () => new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Tashkent', hour12: false, hour: '2-digit', minute: '2-digit' });
const hhmmMinutes = (v: string): number => {
    const m = String(v || '').match(/^(\d{1,2}):(\d{2})/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : 24 * 60;
};

/** Raqam hali yo'q qabullarga navbatdagi raqamni beradi (berilgani o'zgarmaydi) */
const assignTickets = (day: DeskFlowDay, appointmentIds: string[]): boolean => {
    const tickets = day.tickets || {};
    let seq = day.seq || Object.values(tickets).reduce((m, n) => Math.max(m, n), 0);
    let changed = false;
    for (const id of appointmentIds) {
        if (tickets[id]) continue;
        tickets[id] = ++seq;
        changed = true;
    }
    day.tickets = tickets;
    day.seq = seq;
    return changed;
};

/**
 * Bugungi qatorni o'zgartirish. Resepshn, shifokor va TV bir vaqtda yozishi
 * mumkin: qiymat o'qilganidan beri o'zgarmagan bo'lsagina yoziladi, aks holda
 * qaytadan o'qib urinadi. mutate false qaytarsa — o'zgarish yo'q, yozilmaydi.
 */
async function mutateDeskFlow(
    clinicId: string,
    date: string,
    mutate: (day: DeskFlowDay) => boolean | { error: string; status: number },
): Promise<{ day: DeskFlowDay } | { error: string; status: number }> {
    const storageKey = deskFlowKey(clinicId);
    for (let attempt = 0; attempt < 5; attempt++) {
        const rows: any[] = await prisma.$queryRawUnsafe(`SELECT "value" FROM "PlatformSetting" WHERE "key"=$1`, storageKey);
        const raw: string | null = rows.length ? rows[0].value : null;
        const current = parseDeskFlow(raw);
        // Kechadan ochiq qolgan sahifa bugungi belgilarni o'chirib yubormasin
        if (current && current.date > date) return { error: 'Sahifa eskirgan — yangilang', status: 409 };
        const day: DeskFlowDay = current && current.date === date ? current : { date, entries: {} };
        const result = mutate(day);
        if (typeof result === 'object') return result;
        if (!result) return { day };
        if (Object.keys(day.entries).length > DESK_FLOW_MAX || Object.keys(day.tickets || {}).length > DESK_FLOW_MAX) {
            return { error: "Bugungi belgilar to'lib qoldi", status: 413 };
        }
        const next = JSON.stringify(day);
        const written: number = rows.length
            ? await prisma.$executeRawUnsafe(
                `UPDATE "PlatformSetting" SET "value"=$2,"updatedAt"=CURRENT_TIMESTAMP WHERE "key"=$1 AND "value" IS NOT DISTINCT FROM $3`,
                storageKey, next, raw)
            : await prisma.$executeRawUnsafe(
                `INSERT INTO "PlatformSetting" ("key","value","updatedAt") VALUES ($1,$2,CURRENT_TIMESTAMP) ON CONFLICT ("key") DO NOTHING`,
                storageKey, next);
        if (written === 1) return { day };
    }
    return { error: "Band — qayta urinib ko'ring", status: 409 };
}

const deskFlowBody = (date: string, day: DeskFlowDay | null) => {
    const today = day && day.date === date ? day : null;
    return { date, entries: today ? today.entries : {}, tickets: today?.tickets || {} };
};

const deskFlowKey = (clinicId: string) => `desk:flow:${clinicId}`;

const parseDeskFlow = (raw: string | null): DeskFlowDay | null => {
    if (!raw) return null;
    try {
        const v = JSON.parse(raw);
        if (v && typeof v.date === 'string' && v.entries && typeof v.entries === 'object') return v;
    } catch { /* buzilgan qiymat — kun yangidan boshlanadi */ }
    return null;
};

/** Xaritani klinika egasi, resepshn va shifokor ishlatadi. Klinika tokendan olinadi. */
const deskFlowClinic = (req: any, res: any): string | null => {
    if (!['CLINIC_ADMIN', 'RECEPTIONIST', 'SUPER_ADMIN', 'DOCTOR'].includes(req.user?.role)) {
        res.status(403).json({ error: "Ruxsat yo'q: bemorlar oqimi" });
        return null;
    }
    const clinicId = getScopedClinicId(req);
    if (!clinicId) {
        res.status(400).json({ error: 'clinicId is required' });
        return null;
    }
    return clinicId;
};

app.get('/api/desk/flow', authenticateToken, async (req: any, res: any) => {
    try {
        const clinicId = deskFlowClinic(req, res);
        if (!clinicId) return;
        const date = String(req.query.date || '');
        if (!DESK_DATE_RE.test(date)) return res.status(400).json({ error: "date YYYY-MM-DD bo'lishi kerak" });
        const rows: any[] = await prisma.$queryRawUnsafe(`SELECT "value" FROM "PlatformSetting" WHERE "key"=$1`, deskFlowKey(clinicId));
        const day = parseDeskFlow(rows.length ? rows[0].value : null);

        // Onlayn navbat / TV (tickets=1): kutish zaliga tushgan (vaqti kelgan, ochiq)
        // har bir bugungi qabulga raqam beriladi — qaysi sahifadan qo'shilganidan qat'i nazar
        if (req.query.tickets === '1' && date === todayTashkent()) {
            const nowMin = hhmmMinutes(nowTashkentHHMM());
            const open = await prisma.appointment.findMany({
                where: { clinicId, date, status: { in: DESK_OPEN_STATUSES } },
                select: { id: true, time: true },
            });
            const due: string[] = open
                .filter((a: { time: string }) => hhmmMinutes(a.time) <= nowMin)
                .sort((a: { id: string; time: string }, b: { id: string; time: string }) => hhmmMinutes(a.time) - hhmmMinutes(b.time) || a.id.localeCompare(b.id))
                .map((a: { id: string }) => a.id);
            const known: Record<string, number> = day && day.date === date ? day.tickets || {} : {};
            if (due.some((id: string) => !known[id])) {
                const result = await mutateDeskFlow(clinicId, date, d => assignTickets(d, due));
                if ('day' in result) return res.json(deskFlowBody(date, result.day));
            }
        }
        res.json(deskFlowBody(date, day));
    } catch (error: any) {
        console.error("Bemorlar oqimini o'qishda xatolik:", error?.message || error);
        res.status(500).json({ error: "Bemorlar oqimini o'qib bo'lmadi" });
    }
});

/** Qabul shu klinikaniki, bugungi va (shifokor bo'lsa) o'zining — aks holda javob yuboriladi */
async function deskFlowAppointment(req: any, res: any, clinicId: string, date: string, appointmentId: string): Promise<boolean> {
    if (!DESK_DATE_RE.test(String(date || ''))) { res.status(400).json({ error: "date YYYY-MM-DD bo'lishi kerak" }); return false; }
    if (!DESK_APPT_ID_RE.test(String(appointmentId || ''))) { res.status(400).json({ error: "Noto'g'ri qabul" }); return false; }
    const appt = await prisma.appointment.findFirst({
        where: { id: appointmentId, clinicId },
        select: { doctorId: true, date: true },
    });
    if (!appt) { res.status(404).json({ error: 'Qabul topilmadi' }); return false; }
    // Shifokor faqat o'z bemorini belgilaydi
    if (req.user?.role === 'DOCTOR' && (!req.user?.doctorId || appt.doctorId !== req.user.doctorId)) {
        res.status(403).json({ error: "Ruxsat yo'q: boshqa shifokorning bemori" });
        return false;
    }
    if (appt.date !== date) { res.status(400).json({ error: 'Qabul bugungi emas' }); return false; }
    return true;
}

// Bitta qabulga belgi: inChair true — kabinetga kirdi (chaqirildi), false — navbatga
// qaytarildi. recall: true — kabinetga chaqirilgan bemorni qayta chaqirish (TV yana e'lon qiladi).
app.post('/api/desk/flow', authenticateToken, async (req: any, res: any) => {
    try {
        const clinicId = deskFlowClinic(req, res);
        if (!clinicId) return;
        const { date, appointmentId, inChair, recall } = req.body || {};
        if (typeof inChair !== 'boolean') return res.status(400).json({ error: "Noto'g'ri inChair" });
        if (!(await deskFlowAppointment(req, res, clinicId, date, appointmentId))) return;

        const by = req.user?.name || null;
        const nowIso = new Date().toISOString();
        const result = await mutateDeskFlow(clinicId, date, day => {
            if (inChair) {
                // Qayta bosilsa kirgan vaqti saqlanadi — taymer boshidan boshlanmaydi
                const prev = day.entries[appointmentId];
                day.entries[appointmentId] = {
                    in: prev?.in || nowIso,
                    by: prev?.by ?? by,
                    ...(recall === true && prev ? { call: nowIso } : prev?.call ? { call: prev.call } : {}),
                };
                // Kabinetga kirgan bemorning ham raqami bo'lsin — TV "№" bilan chaqiradi
                assignTickets(day, [appointmentId]);
            } else {
                delete day.entries[appointmentId];
            }
            return true;
        });
        if ('error' in result) return res.status(result.status).json({ error: result.error });
        res.json(deskFlowBody(date, result.day));
    } catch (error: any) {
        console.error('Bemorlar oqimini yozishda xatolik:', error?.message || error);
        res.status(500).json({ error: "Belgini saqlab bo'lmadi" });
    }
});

// Navbat raqami (talon): bor bo'lsa o'shani, yo'q bo'lsa navbatdagisini beradi
app.post('/api/desk/ticket', authenticateToken, async (req: any, res: any) => {
    try {
        const clinicId = deskFlowClinic(req, res);
        if (!clinicId) return;
        const { date, appointmentId } = req.body || {};
        if (!(await deskFlowAppointment(req, res, clinicId, date, appointmentId))) return;
        const result = await mutateDeskFlow(clinicId, date, day => assignTickets(day, [appointmentId]));
        if ('error' in result) return res.status(result.status).json({ error: result.error });
        res.json({ ...deskFlowBody(date, result.day), number: result.day.tickets?.[appointmentId] || null });
    } catch (error: any) {
        console.error('Navbat raqamini berishda xatolik:', error?.message || error);
        res.status(500).json({ error: "Raqamni berib bo'lmadi" });
    }
});

// ─── Xodim bildirishnomalari (sarlavhadagi qo'ng'iroq) ───────────────────────
//
// Lenta har xodimniki alohida: kim qaysi yozuvni oladi va qachon o'qilgan
// bo'lishi ./notifications.ts da hal qilinadi. Bu yerda faqat "kim so'rayapti"
// tekshiriladi — kalit tokendan olinadi, so'rovdan emas, aks holda bir xodim
// boshqasining lentasini o'qiy olardi.

// SUPER_ADMIN va sotuvchida klinika lentasi yo'q: ularga bo'sh javob qaytadi,
// bu xato emas — ular boshqa tizimda ishlaydi.

app.get('/api/notifications', authenticateToken, async (req: any, res: any) => {
    try {
        const key = notif.recipientKeyOf(req.user);
        if (!key) return res.json([]);
        res.json(await notif.inbox(key, parseInt(req.query.limit) || 50));
    } catch (error: any) {
        console.error('Bildirishnomalarni o\'qish xatosi:', error);
        res.status(500).json({ error: 'Failed to load notifications' });
    }
});

/**
 * Faqat raqam. Qo'ng'iroq yopiq turganda interfeys shuni so'raydi —
 * butun ro'yxatni har yarim daqiqada tortib yurishning ma'nosi yo'q.
 */
app.get('/api/notifications/unread-count', authenticateToken, async (req: any, res: any) => {
    try {
        const key = notif.recipientKeyOf(req.user);
        if (!key) return res.json({ count: 0 });
        res.json({ count: await notif.unreadCount(key) });
    } catch (error: any) {
        res.status(500).json({ error: 'Failed to count notifications' });
    }
});

app.post('/api/notifications/:id/read', authenticateToken, async (req: any, res: any) => {
    try {
        const key = notif.recipientKeyOf(req.user);
        if (!key) return res.json({ success: true });
        await notif.markRead(key, req.params.id);
        res.json({ success: true });
    } catch (error: any) {
        res.status(500).json({ error: 'Failed to mark read' });
    }
});

app.post('/api/notifications/read-all', authenticateToken, async (req: any, res: any) => {
    try {
        const key = notif.recipientKeyOf(req.user);
        if (!key) return res.json({ success: true });
        await notif.markAllRead(key);
        res.json({ success: true });
    } catch (error: any) {
        res.status(500).json({ error: 'Failed to mark all read' });
    }
});

/** Tozalash faqat o'z lentasiga ta'sir qiladi. */
app.delete('/api/notifications', authenticateToken, async (req: any, res: any) => {
    try {
        const key = notif.recipientKeyOf(req.user);
        if (!key) return res.json({ success: true });
        await notif.clearInbox(key);
        res.json({ success: true });
    } catch (error: any) {
        res.status(500).json({ error: 'Failed to clear notifications' });
    }
});

app.post('/api/services', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('settings', 'services', 'create'), "xizmat qo'shish"))) return;
        const service = await prisma.service.create({
            data: req.body
        });
        res.json(service);
    } catch (error) {
        res.status(500).json({ error: 'Failed to create service' });
    }
});

app.put('/api/services/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('settings', 'services', 'edit'), "narxni o'zgartirish"))) return;
        // Egalik tekshiruvi (Service id butun son)
        const u = (req as any).user;
        if (u?.role !== 'SUPER_ADMIN') {
            const existing = await prisma.service.findUnique({ where: { id: parseInt(req.params.id) } });
            if (!existing) return res.status(404).json({ error: 'Topilmadi' });
            if (existing.clinicId !== u?.clinicId) return res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
        }
        const service = await prisma.service.update({
            where: { id: parseInt(req.params.id) },
            data: req.body
        });
        res.json(service);
    } catch (error) {
        res.status(500).json({ error: 'Failed to update service' });
    }
});

app.delete('/api/services/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('settings', 'services', 'delete'), "xizmatni o'chirish"))) return;
        const u = (req as any).user;
        if (u?.role !== 'SUPER_ADMIN') {
            const existing = await prisma.service.findUnique({ where: { id: parseInt(req.params.id) } });
            if (!existing) return res.status(404).json({ error: 'Topilmadi' });
            if (existing.clinicId !== u?.clinicId) return res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
        }
        await prisma.service.delete({ where: { id: parseInt(req.params.id) } });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Failed to delete service' });
    }
});

// --- Super Admin: Clinics & Plans ---

// --- Public demo request (landing page, no auth) ---
/**
 * Landing formasidan kelgan demo so'rovi.
 *
 * Endpoint autentifikatsiyasiz va ochiq — shuning uchun jadvalga faqat
 * tekshirilgan va uzunligi cheklangan ma'lumot yoziladi:
 *   - bitta IP soatiga 5 tadan ko'p so'rov yubora olmaydi;
 *   - telefon +998 va 9 ta raqam bo'lishi shart (asosiy filtr);
 *   - matn maydonlari qirqiladi, ya'ni bazaga cheksiz satr tushmaydi;
 *   - shifokorlar soni faqat mantiqiy oraliqda qabul qilinadi.
 * Aks holda ochiq forma jadvalni axlat bilan to'ldirishi mumkin edi.
 */
const clip = (v: unknown, max: number): string | null => {
    if (typeof v !== 'string') return null;
    const t = v.trim().slice(0, max);
    return t.length ? t : null;
};

app.post('/api/public/demo-request', async (req: any, res: any) => {
    try {
        const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim()
            || req.socket?.remoteAddress || 'unknown';

        if (!aiRateLimit(`demo:${ip}`, 5, 60 * 60 * 1000)) {
            return res.status(429).json({
                success: false,
                message: 'So\'rovlar chegarasiga yetdingiz. Iltimos, telefon orqali bog\'laning.',
            });
        }

        const { name, clinicName, phone, city, doctorsCount, source, track } = req.body || {};

        const cleanPhone = typeof phone === 'string' ? phone.replace(/[^\d+]/g, '') : '';
        if (!/^\+?998\d{9}$/.test(cleanPhone)) {
            return res.status(400).json({ success: false, message: 'Telefon raqam noto\'g\'ri.' });
        }

        const cleanName = clip(name, 120);
        if (!cleanName) {
            return res.status(400).json({ success: false, message: 'Ism kiritilmadi.' });
        }

        const seats = Number(doctorsCount);
        const cleanSeats = Number.isFinite(seats) && seats > 0 && seats <= 500 ? Math.trunc(seats) : null;

        const fullPhone = cleanPhone.startsWith('+') ? cleanPhone : `+${cleanPhone}`;

        // Meta'ga signal javobdan KEYIN ketadi — forma Meta'ni kutib turmaydi.
        const signal = {
            phone: fullPhone,
            track: cleanTrack(track),
            ip: ip === 'unknown' ? null : ip,
            userAgent: clip(req.headers['user-agent'], 400),
        };

        // repeat=true — bu raqam oldin ham ariza qoldirgan. Karta baribir ochiladi
        // ("Dublikat" belgisi bilan), lekin forma Meta Pixel'ga "yangi lid" deb xabar bermaydi.
        const saved = await saveDemoRequest(prisma, {
            name: cleanName,
            phone: fullPhone,
            clinicName: clip(clinicName, 160),
            city: clip(city, 80),
            doctorsCount: cleanSeats,
            source: clip(source, 40) || 'landing',
        });

        // Takror arizada karta id'si ochiq formaga qaytarilmaydi — unga kerak emas
        res.json(saved.repeat ? { success: true, repeat: true } : { success: true, id: saved.id });
        leadSignals.formSubmitted({ ...signal, leadId: saved.id, isNew: !saved.repeat });
    } catch (error) {
        console.error('Demo request error:', error);
        res.status(500).json({ success: false, message: 'So\'rovni saqlab bo\'lmadi.' });
    }
});

// Lid taqsimoti mavjud PlatformSetting jadvalida bitta JSON qatori sifatida saqlanadi:
// { "<demoRequestId>": "<salesAgentId>" }. Shu tufayli DemoRequest jadvaliga yangi ustun
// qo'shish (migratsiya) kerak emas — lid ma'lumotlarining o'ziga umuman tegilmaydi.
const LEAD_ASSIGNMENTS_KEY = 'demo_request_assignments';

const getLeadAssignments = async (): Promise<Record<string, string>> => {
    try {
        const raw = await getPlatformSetting(LEAD_ASSIGNMENTS_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
};

// Rejalashtirilgan qayta qo'ng'iroqlar ham xuddi shu usulda saqlanadi:
// { "<demoRequestId>": { "at": "<ISO>", "note": "..." } }
const LEAD_CALLBACKS_KEY = 'demo_request_callbacks';
type LeadCallback = { at: string; note?: string | null };

const getLeadCallbacks = async (): Promise<Record<string, LeadCallback>> => {
    try {
        const raw = await getPlatformSetting(LEAD_CALLBACKS_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
};

// Doskadan yashirilgan lidlar ham shu usulda: { "<demoRequestId>": "<ISO — qachon yashirilgan>" }.
// Superadmin "Oldi" / "Bekor" bo'lgan lidlarni yashiradi — ular sotuvchiga ko'rinmaydi,
// lekin o'chmaydi: statistikada qoladi va istalgan payt qaytariladi.
const LEAD_HIDDEN_KEY = 'demo_request_hidden';

const getHiddenLeads = async (): Promise<Record<string, string>> => {
    try {
        const raw = await getPlatformSetting(LEAD_HIDDEN_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
};

// "Bekor" sababi: { "<demoRequestId>": { "reason": "...", "at": "<ISO>", "by": "..." } }
const LEAD_CANCEL_REASONS_KEY = 'demo_request_cancel_reasons';
type LeadCancel = { reason: string; at: string; by: string };

const getLeadCancelReasons = async (): Promise<Record<string, LeadCancel>> => {
    try {
        const raw = await getPlatformSetting(LEAD_CANCEL_REASONS_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
};

// SUPER_ADMIN barcha lidlarni, SALES_AGENT esa faqat o'ziga biriktirilganini ko'radi.
app.get('/api/admin/demo-requests', authenticateToken, requireRole('SUPER_ADMIN', 'SALES_AGENT'), async (req, res) => {
    try {
        const user = (req as any).user;
        const rows: any[] = await prisma.$queryRawUnsafe(`SELECT * FROM "DemoRequest" ORDER BY "createdAt" DESC`);
        const assignments = await getLeadAssignments();
        const callbacks = await getLeadCallbacks();
        const hidden = await getHiddenLeads();
        const cancels = await getLeadCancelReasons();
        // Dublikat belgisi butun ro'yxat bo'yicha sanaladi — sotuvchi o'ziga
        // ko'rinmaydigan oldingi karta borligini ham bilsin
        const earlier = earlierApplications(rows);
        const withAgent = rows.map(r => ({
            ...r,
            salesAgentId: assignments[r.id] || null,
            callbackAt: callbacks[r.id]?.at || null,
            callbackNote: callbacks[r.id]?.note || null,
            duplicateOf: earlier[r.id] || 0,
            hidden: !!hidden[r.id],
            cancelReason: cancels[r.id]?.reason || null,
        }));
        // "Inbox" — superadminning taqsimlash ustuni; sotuvchi uni ham, yashirilgan lidni ham ko'rmaydi
        res.json(user.role === 'SALES_AGENT'
            ? withAgent.filter(r => r.salesAgentId === user.salesAgentId && r.status !== 'Inbox' && !r.hidden)
            : withAgent);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch demo requests' });
    }
});

// Holat/izohni yangilash. Sotuvchi faqat o'ziga biriktirilgan lidni tahrirlaydi.
app.put('/api/admin/demo-requests/:id', authenticateToken, requireRole('SUPER_ADMIN', 'SALES_AGENT'), async (req, res) => {
    try {
        const user = (req as any).user;
        const { status, notes } = req.body;

        if (user.role === 'SALES_AGENT') {
            const assignments = await getLeadAssignments();
            if (assignments[req.params.id] !== user.salesAgentId) {
                return res.status(403).json({ error: 'Bu lid sizga biriktirilmagan' });
            }
        }

        // Faqat yuborilgan maydonlar yangilanadi — aks holda holatni o'zgartirish
        // Facebook lidining izohini o'chirib yuborardi.
        const sets: string[] = [];
        const params: any[] = [];
        // Sotuvchi lidni superadminning taqsimlash ustuniga qaytara olmaydi
        if (status === 'Inbox' && user.role === 'SALES_AGENT') {
            return res.status(403).json({ error: 'Bu ustun faqat superadmin uchun' });
        }
        // "Bekor" ga faqat sababi bilan o'tkaziladi
        const cancelReason = status === 'Cancelled' ? cleanCancelReason(req.body.cancelReason) : null;
        if (status === 'Cancelled' && !cancelReason) {
            return res.status(400).json({ error: 'Bekor qilish sababini yozing' });
        }
        if (status !== undefined) { params.push(status); sets.push(`"status"=$${params.length}`); }
        if (notes !== undefined) { params.push(notes); sets.push(`"notes"=$${params.length}`); }
        if (sets.length === 0) return res.json({ success: true });

        params.push(req.params.id);
        await prisma.$executeRawUnsafe(
            `UPDATE "DemoRequest" SET ${sets.join(',')},"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=$${params.length}`,
            ...params
        );
        if (cancelReason) {
            const cancels = await getLeadCancelReasons();
            cancels[req.params.id] = { reason: cancelReason, at: new Date().toISOString(), by: user.name || user.role };
            await setPlatformSetting(LEAD_CANCEL_REASONS_KEY, JSON.stringify(cancels));
        }
        res.json({ success: true });
        // Lid "O'ylamoqda" yoki "Oldi"ga o'tsa, Meta'ga "bu sifatli lid edi" degan signal ketadi
        if (typeof status === 'string') leadSignals.stageChanged(req.params.id, status);
    } catch (error) {
        res.status(500).json({ error: 'Failed to update demo request' });
    }
});

// Qayta qo'ng'iroq vaqtini belgilash; at=null — rejani olib tashlaydi (qo'ng'iroq qilindi).
app.put('/api/admin/demo-requests/:id/callback', authenticateToken, requireRole('SUPER_ADMIN', 'SALES_AGENT'), async (req, res) => {
    try {
        const user = (req as any).user;
        if (user.role === 'SALES_AGENT') {
            const assignments = await getLeadAssignments();
            if (assignments[req.params.id] !== user.salesAgentId) {
                return res.status(403).json({ error: 'Bu lid sizga biriktirilmagan' });
            }
        }

        const at = req.body?.at;
        const callbacks = await getLeadCallbacks();
        if (at) {
            const when = new Date(at);
            if (isNaN(when.getTime())) return res.status(400).json({ error: "Vaqt noto'g'ri" });
            const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : '';
            callbacks[req.params.id] = { at: when.toISOString(), note: note || null };
        } else {
            delete callbacks[req.params.id];
        }
        await setPlatformSetting(LEAD_CALLBACKS_KEY, JSON.stringify(callbacks));
        res.json({ success: true, callbackAt: callbacks[req.params.id]?.at || null, callbackNote: callbacks[req.params.id]?.note || null });
    } catch (error: any) {
        res.status(500).json({ error: "Qo'ng'iroq vaqtini saqlashda xatolik: " + error.message });
    }
});

// Lidni sotuvchiga biriktirish (salesAgentId=null bo'lsa — biriktirish bekor qilinadi).
// Faqat SUPER_ADMIN taqsimlaydi; sotuvchi lidni o'ziga ololmaydi va boshqaga o'tkaza olmaydi.
app.put('/api/admin/demo-requests/:id/assign', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
    try {
        const salesAgentId: string | null = req.body?.salesAgentId || null;
        if (salesAgentId) {
            const agent = await prisma.salesAgent.findUnique({ where: { id: salesAgentId } });
            if (!agent) return res.status(404).json({ error: 'Sotuvchi topilmadi' });
            if (agent.status !== 'Active') return res.status(400).json({ error: 'Bu sotuvchi bloklangan' });
        }
        // Faqat taqsimot ro'yxati yangilanadi; lidning o'ziga (DemoRequest) tegilmaydi.
        const assignments = await getLeadAssignments();
        if (salesAgentId) assignments[req.params.id] = salesAgentId;
        else delete assignments[req.params.id];
        await setPlatformSetting(LEAD_ASSIGNMENTS_KEY, JSON.stringify(assignments));

        // Taqsimlash — "Tushgan lid" ustunidan chiqarishning o'zi. Sotuvchi lidni
        // ko'rishi uchun u "Yangi lidlar" ustuniga o'tishi kerak.
        if (salesAgentId) {
            await prisma.$executeRawUnsafe(
                `UPDATE "DemoRequest" SET "status"='New',"updatedAt"=CURRENT_TIMESTAMP
                 WHERE "id"=$1 AND "status"='Inbox'`,
                req.params.id
            );
        }
        res.json({ success: true });
    } catch (error: any) {
        res.status(500).json({ error: 'Lidni biriktirishda xatolik: ' + error.message });
    }
});

// Lidlarni doskadan yashirish / qaytarish — faqat superadmin. Bitta lid ham, butun ustun
// ham shu yo'l bilan: { ids: [...], hidden: true|false }. Lidning o'ziga tegilmaydi.
app.post('/api/admin/demo-requests-hidden', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
    try {
        const ids: string[] = Array.isArray(req.body?.ids)
            ? req.body.ids.filter((x: any) => typeof x === 'string' && x.length > 0 && x.length <= 64).slice(0, 5000)
            : [];
        const hide = req.body?.hidden !== false;
        if (ids.length === 0) return res.json({ success: true, changed: 0 });

        const hidden = await getHiddenLeads();
        const stamp = new Date().toISOString();
        let changed = 0;
        for (const id of ids) {
            if (hide && !hidden[id]) { hidden[id] = stamp; changed++; }
            if (!hide && hidden[id]) { delete hidden[id]; changed++; }
        }
        if (changed > 0) await setPlatformSetting(LEAD_HIDDEN_KEY, JSON.stringify(hidden));
        res.json({ success: true, changed });
    } catch (error: any) {
        res.status(500).json({ error: 'Lidni yashirishda xatolik: ' + error.message });
    }
});

// --- Platforma (SuperAdmin) uchun lid qabul qilish kaliti ---
// Bu kalit bilan kelgan lidlar klinikaning doskasiga emas, DentaCRM sotuv
// voronkasiga (DemoRequest -> SuperAdmin > Lidlar) tushadi.
// Klinika kalitlaridan ajratish uchun boshqa prefiks ishlatiladi: dk_plat_
app.get('/api/admin/lead-api-key', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
    try {
        res.json({
            apiKey: await getPlatformSetting('lead_api_key'),
            createdAt: await getPlatformSetting('lead_api_key_created_at'),
            endpoint: `${PUBLIC_API_BASE_URL}/api/public/leads`
        });
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch platform lead API key' });
    }
});

app.post('/api/admin/lead-api-key', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
    try {
        const apiKey = `dk_plat_${require('crypto').randomBytes(24).toString('hex')}`;
        const createdAt = new Date().toISOString();
        await setPlatformSetting('lead_api_key', apiKey);
        await setPlatformSetting('lead_api_key_created_at', createdAt);
        res.json({ apiKey, createdAt, endpoint: `${PUBLIC_API_BASE_URL}/api/public/leads` });
    } catch (error) {
        res.status(500).json({ error: 'Failed to create platform lead API key' });
    }
});

// ─── Klinikani dentalocal (kompyuterdagi nusxa) ga ko'chirish ────────────────
// Klinikaning butun bazasi bitta faylda (backend/dentalocalExport.ts). Faylda bemorlar va
// xodimlarning parol xeshlari bor — faqat platforma egasi yuklab oladi.
const { buildClinicExport, exportFileName } = require('./dentalocalExport');

app.get('/api/admin/clinics/:id/dentalocal-export', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
    try {
        const data = await buildClinicExport(prisma, String(req.params.id));
        const zlib = require('zlib');
        const file: Buffer = zlib.gzipSync(Buffer.from(JSON.stringify(data)));
        const actor = (req as any).user;
        console.log(`[dentalocal-export] ${data.source.clinicName} (${data.source.clinicId}): ${Math.round(file.length / 1024)} KB, ${data.checks.counts.Patient} bemor — ${actor?.name || actor?.id || 'super admin'}`);
        res.set({
            'Content-Type': 'application/gzip',
            'Content-Disposition': `attachment; filename="${exportFileName(data.source.clinicName, todayTashkent())}"`,
            'Content-Length': String(file.length),
            'Cache-Control': 'no-store',
        });
        res.send(file);
    } catch (error: any) {
        if (error?.message === 'Klinika topilmadi') return res.status(404).json({ error: 'Klinika topilmadi' });
        console.error('dentalocal export error:', error?.message || error);
        res.status(500).json({ error: "Ko'chirish faylini tayyorlashda xatolik" });
    }
});

app.delete('/api/admin/lead-api-key', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
    try {
        await setPlatformSetting('lead_api_key', null);
        await setPlatformSetting('lead_api_key_created_at', null);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Failed to revoke platform lead API key' });
    }
});

app.delete('/api/admin/demo-requests/:id', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
    try {
        await prisma.$executeRawUnsafe(`DELETE FROM "DemoRequest" WHERE "id"=$1`, req.params.id);
        await leadSignals.leadDeleted(req.params.id);
        const cancels = await getLeadCancelReasons();
        if (cancels[req.params.id]) {
            delete cancels[req.params.id];
            await setPlatformSetting(LEAD_CANCEL_REASONS_KEY, JSON.stringify(cancels));
        }
        const callbacks = await getLeadCallbacks();
        if (callbacks[req.params.id]) {
            delete callbacks[req.params.id];
            await setPlatformSetting(LEAD_CALLBACKS_KEY, JSON.stringify(callbacks));
        }
        const hidden = await getHiddenLeads();
        if (hidden[req.params.id]) {
            delete hidden[req.params.id];
            await setPlatformSetting(LEAD_HIDDEN_KEY, JSON.stringify(hidden));
        }
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Failed to delete demo request' });
    }
});

// --- Leads ---
app.get('/api/leads', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) {
            return res.status(400).json({ error: 'clinicId is required' });
        }

        const leads = await prisma.lead.findMany({
            where: { clinicId: clinicId as string, ...branchListScope(req, { shared: true }) },
            orderBy: { createdAt: 'desc' }
        });
        res.json(leads);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch leads' });
    }
});

// --- Lid integratsiyasi uchun API kalit ---
// DIQQAT: bu marshrutlar '/api/leads/:id' dan OLDIN turishi shart, aks holda
// DELETE '/api/leads/api-key' so'rovi ':id' bilan mos tushib ketadi.

const leadCrypto = require('crypto');
const generateLeadApiKey = () => `dk_live_${leadCrypto.randomBytes(24).toString('hex')}`;

// Kalitni ko'rish/yaratish faqat klinika egasiga (va SUPER_ADMIN'ga) ochiq:
// kalit qo'lga tushsa, istalgan odam klinikaga lid yoza oladi.
const leadApiKeyGuard = [authenticateToken, requireRole('CLINIC_ADMIN', 'SUPER_ADMIN')];

app.get('/api/leads/api-key', ...leadApiKeyGuard, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });

        const clinic = await prisma.clinic.findUnique({
            where: { id: clinicId as string },
            select: { leadApiKey: true, leadApiKeyCreatedAt: true }
        });
        if (!clinic) return res.status(404).json({ error: 'Klinika topilmadi' });

        res.json({
            apiKey: clinic.leadApiKey || null,
            createdAt: clinic.leadApiKeyCreatedAt || null,
            endpoint: `${PUBLIC_API_BASE_URL}/api/public/leads`
        });
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch lead API key' });
    }
});

// Yangi kalit yaratadi. Kalit allaqachon bo'lsa — almashtiriladi (eskisi darhol ishlamay qoladi).
app.post('/api/leads/api-key', ...leadApiKeyGuard, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });

        const apiKey = generateLeadApiKey();
        const clinic = await prisma.clinic.update({
            where: { id: clinicId as string },
            data: { leadApiKey: apiKey, leadApiKeyCreatedAt: new Date() },
            select: { leadApiKey: true, leadApiKeyCreatedAt: true }
        });

        res.json({
            apiKey: clinic.leadApiKey,
            createdAt: clinic.leadApiKeyCreatedAt,
            endpoint: `${PUBLIC_API_BASE_URL}/api/public/leads`
        });
    } catch (error) {
        res.status(500).json({ error: 'Failed to create lead API key' });
    }
});

app.delete('/api/leads/api-key', ...leadApiKeyGuard, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });

        await prisma.clinic.update({
            where: { id: clinicId as string },
            data: { leadApiKey: null, leadApiKeyCreatedAt: null }
        });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Failed to revoke lead API key' });
    }
});

// Lid yozuviga yozishga ruxsat etilgan maydonlar. Oq ro'yxat qo'llaniladi, chunki
// req.body ni to'g'ridan-to'g'ri uzatish mijozga clinicId ni almashtirib, begona
// klinikaga lid yozish imkonini berardi.
const pickLeadFields = (body: any) => {
    const src = body && typeof body === 'object' ? body : {};
    const out: any = {};
    for (const key of ['name', 'phone', 'service', 'source', 'notes', 'address', 'dob', 'status']) {
        if (src[key] !== undefined) out[key] = src[key];
    }
    return out;
};

app.post('/api/leads', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('leads', 'leads', 'create'), "lid qo'shish"))) return;
        const clinicId = getScopedClinicId(req);
        if (!clinicId) {
            return res.status(400).json({ error: 'clinicId is required' });
        }

        const data = pickLeadFields(req.body);
        if (!data.name || !data.phone) {
            return res.status(400).json({ error: 'name va phone majburiy' });
        }

        // clinicId har doim tokendan olinadi (SUPER_ADMIN uchun so'rovdan) — body'dan emas.
        const lead = await prisma.lead.create({
            data: { ...data, status: data.status || 'New', clinicId, branchId: await resolveBranchId(req, clinicId) }
        });
        res.json(lead);
    } catch (error) {
        res.status(500).json({ error: 'Failed to create lead' });
    }
});

app.put('/api/leads/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('leads', 'leads', 'edit') || (p.flag('leads', 'convert') && req.body?.status === 'Booked'), "lidni o'zgartirish"))) return;
        if (!(await assertOwnership(req, res, 'lead', req.params.id))) return;
        // clinicId yangilanmaydi: aks holda lidni begona klinikaga ko'chirib yuborish mumkin edi.
        const leadData: any = pickLeadFields(req.body);
        if ((req as any).branchLock) {
            const cur = await prisma.lead.findUnique({ where: { id: req.params.id }, select: { branchId: true } });
            if (cur) claimSharedBranch(req, cur.branchId, leadData);
        }
        const lead = await prisma.lead.update({
            where: { id: req.params.id },
            data: leadData
        });
        res.json(lead);
    } catch (error) {
        res.status(500).json({ error: 'Failed to update lead' });
    }
});

app.delete('/api/leads/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('leads', 'leads', 'delete'), "lidni o'chirish"))) return;
        if (!(await assertOwnership(req, res, 'lead', req.params.id))) return;
        await prisma.lead.delete({
            where: { id: req.params.id }
        });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Failed to delete lead' });
    }
});

// ===================================================================
// Tashqi manbalardan lid qabul qilish (yuboraman.uz va shu kabilar)
// ===================================================================

// Kelgan kalitni solishtirish uchun yagona ko'rinishga keltiradi:
// "To'liq ism", "full_name", "FULL NAME" — hammasi bir xil taqqoslanadi.
const canonLeadKey = (key: string): string =>
    String(key || '')
        .trim()
        .toLowerCase()
        .replace(/[`’‘]/g, "'")
        .replace(/[\s_\-]+/g, ' ')
        .trim();

// Tanish maydonlar. Ro'yxatda yo'q kalitlar YO'QOLMAYDI — ular notes ichiga
// "Savol: Javob" bo'lib tushadi va Leads sahifasida alohida karta bo'lib chiqadi.
// Shu sababli target formasi o'zgarsa ham bu kodga tegish shart emas.
const LEAD_FIELD_ALIASES: Record<string, string> = {
    'name': 'name', 'ism': 'name', 'fio': 'name', 'full name': 'name', 'fullname': 'name',
    "to'liq ism": 'name', 'ism familiya': 'name', 'client name': 'name', 'имя': 'name', 'фио': 'name',

    'phone': 'phone', 'phone number': 'phone', 'telefon': 'phone', 'tel': 'phone',
    'raqam': 'phone', 'telefon raqami': 'phone', 'number': 'phone', 'телефон': 'phone', 'номер': 'phone',

    'service': 'service', 'xizmat': 'service', 'xizmat turi': 'service', 'услуга': 'service',

    'source': 'source', 'manba': 'source', 'utm source': 'source', 'источник': 'source',

    'address': 'address', 'manzil': 'address', 'adres': 'address',
    'yashash manzili': 'address', 'turar manzili': 'address', 'адрес': 'address',

    'dob': 'dob', 'birth date': 'dob', 'birthdate': 'dob', "tug'ilgan sana": 'dob',
    'tugilgan sana': 'dob', 'дата рождения': 'dob',

    'notes': 'notes', 'note': 'notes', 'izoh': 'notes', 'comment': 'notes',
    'message': 'notes', 'xabar': 'notes', 'комментарий': 'notes',
};

// Amalda cheklov emas — hech bir formada bunchalik savol bo'lmaydi.
// Faqat nosoz/zararli payload ulkan izoh yaratib qo'ymasligi uchun turadi;
// so'rov hajmi baribir express.json() chegarasi bilan cheklangan.
const MAX_EXTRA_LEAD_FIELDS = 200;

// Platforma (SuperAdmin) lidlari DemoRequest jadvaliga tushadi — u yerda boshqa
// ustunlar bor: klinika nomi, shahar, shifokorlar soni. Lead'ga xos maydonlar
// (xizmat, manzil, tug'ilgan sana) bu yerda ustunga ega emas, shuning uchun ularni
// ataylab tanimaymiz — ular notes ichida "Savol: Javob" bo'lib saqlanadi.
const PLATFORM_LEAD_FIELD_ALIASES: Record<string, string> = {
    ...Object.fromEntries(
        Object.entries(LEAD_FIELD_ALIASES).filter(([, target]) => ['name', 'phone', 'source', 'notes'].includes(target))
    ),

    'clinic name': 'clinicName', 'clinicname': 'clinicName', 'klinika': 'clinicName',
    'klinika nomi': 'clinicName', 'клиника': 'clinicName', 'название клиники': 'clinicName',

    'city': 'city', 'shahar': 'city', 'viloyat': 'city', 'город': 'city',

    'doctors count': 'doctorsCount', 'doctorscount': 'doctorsCount',
    'shifokorlar soni': 'doctorsCount', 'vrachlar soni': 'doctorsCount',
    'количество врачей': 'doctorsCount',
};

// O'zbek raqamlarini yagona formatga keltiradi, aks holda dublikat tekshiruvi ishlamaydi
// ("+998 90 123-45-67" va "901234567" bir xil raqam).
const normalizeLeadPhone = (value: string): string => {
    const digits = String(value || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.length === 9) return `+998${digits}`;
    if (digits.length === 12 && digits.startsWith('998')) return `+${digits}`;
    if (digits.length === 13 && digits.startsWith('0998')) return `+${digits.slice(1)}`;
    return `+${digits}`;
};

// Ixtiyoriy shakldagi payload'ni ustunlarga ajratadi.
// aliases — qaysi kalit qaysi ustunga tushishini belgilaydi; ro'yxatda yo'q
// maydonlar yo'qolmaydi, notes ichiga "Savol: Javob" bo'lib yig'iladi.
const buildLeadFromPayload = (
    payload: any,
    aliases: Record<string, string> = LEAD_FIELD_ALIASES
): { fields: any; notes: string | null } => {
    const fields: any = {};
    const extras: string[] = [];

    for (const [rawKey, rawValue] of Object.entries(payload || {})) {
        if (rawValue === null || rawValue === undefined) continue;

        const value = (typeof rawValue === 'object' ? JSON.stringify(rawValue) : String(rawValue)).trim();
        if (!value) continue;

        const target = aliases[canonLeadKey(rawKey)];
        if (target) {
            if (!fields[target]) fields[target] = value;
            continue;
        }

        if (extras.length >= MAX_EXTRA_LEAD_FIELDS) continue;

        // Noma'lum maydon bir qatorga siqiladi, chunki Leads sahifasi notes'ni
        // qatorma-qator "Savol: Javob" qilib o'qiydi. Asl qiymat raw ustunida qoladi.
        const label = String(rawKey).replace(/[_\-]+/g, ' ').trim().replace(/^./, (c: string) => c.toUpperCase());
        extras.push(`${label}: ${value.replace(/\s*\n\s*/g, ' ')}`);
    }

    const sections: string[] = [];
    if (fields.notes) sections.push(fields.notes);
    if (extras.length) sections.push(`Savollar va Javoblar:\n${extras.join('\n')}`);

    return { fields, notes: sections.length ? sections.join('\n\n') : null };
};

// Oddiy xotiradagi rate-limit. Bitta instansiya uchun mo'ljallangan; agar server
// bir nechta nusxada ishlasa, chegara har nusxada alohida hisoblanadi.
const publicLeadHits = new Map<string, number[]>();
const PUBLIC_LEAD_WINDOW_MS = 60 * 1000;
const PUBLIC_LEAD_MAX_PER_WINDOW = 60;
const PUBLIC_LEAD_DEDUP_MINUTES = 15;

const publicLeadRateLimitOk = (key: string): boolean => {
    const now = Date.now();
    const hits = (publicLeadHits.get(key) || []).filter(t => now - t < PUBLIC_LEAD_WINDOW_MS);
    hits.push(now);
    publicLeadHits.set(key, hits);

    if (publicLeadHits.size > 500) {
        for (const [k, v] of publicLeadHits) {
            if (!v.some(t => now - t < PUBLIC_LEAD_WINDOW_MS)) publicLeadHits.delete(k);
        }
    }
    return hits.length <= PUBLIC_LEAD_MAX_PER_WINDOW;
};

// Lid tushishi bilan klinikaga Telegramda xabar beradi — lid-genda javob tezligi hal qiluvchi.
const notifyNewLead = async (clinic: any, lead: any) => {
    // Ilovadagi qo'ng'iroq — Telegramdan oldin: bot ulanmagan klinikada ham
    // yangi murojaat ko'rinishi kerak.
    await notif.newLead(lead);
    try {
        if (!clinic.botToken || !clinic.telegramChatId) return;

        const lines = ['🆕 Yangi lid', '', `👤 ${lead.name}`, `📞 ${lead.phone}`];
        if (lead.service) lines.push(`🦷 ${lead.service}`);
        if (lead.address) lines.push(`📍 ${lead.address}`);
        if (lead.source) lines.push(`🔗 Manba: ${lead.source}`);

        await botManager.notifyClinicUser(clinic.id, clinic.telegramChatId, lines.join('\n'), undefined, 'NewLead', undefined, { source: 'lead_webhook' });
        await botManager.notifyReceptionists(clinic.id, lines.join('\n'));
    } catch (err: any) {
        console.error('❌ Yangi lid bildirishnomasi yuborilmadi:', err?.message || err);
    }
};

// Kalit uchun ishlatiladigan nomlar. Ba'zi tashqi tizimlar maxsus sarlavha
// yubora olmaydi, shuning uchun kalitni body ichida ham qabul qilamiz.
const LEAD_AUTH_KEYS = new Set(['api key', 'apikey', 'x api key']);

// Kalitni sarlavha, URL yoki body'dan oladi va uni payload'dan ajratib tashlaydi.
// Ajratish shart: aks holda kalit "noma'lum maydon" sifatida lid izohiga
// karta bo'lib tushib, ochiq ko'rinib qolardi.
const extractLeadApiKey = (req: any): { apiKey: string; payload: any } => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const payload: any = {};
    let fromBody = '';

    for (const [key, value] of Object.entries(body)) {
        if (LEAD_AUTH_KEYS.has(canonLeadKey(key))) {
            if (!fromBody && value) fromBody = String(value).trim();
            continue;
        }
        payload[key] = value;
    }

    const apiKey = String(
        req.headers['x-api-key'] || (req.query as any)?.api_key || fromBody || ''
    ).trim();

    return { apiKey, payload };
};

// Platforma kaliti bilan kelgan lid: bu DentaCRM sotib olmoqchi bo'lgan klinika,
// oddiy bemor emas. Shuning uchun u Lead emas, DemoRequest bo'lib saqlanadi va
// SuperAdmin > Lidlar ro'yxatida ko'rinadi.
const handlePlatformLead = async (payload: any, res: any) => {
    const { fields, notes } = buildLeadFromPayload(payload, PLATFORM_LEAD_FIELD_ALIASES);

    const phone = normalizeLeadPhone(fields.phone || '');
    if (!phone) {
        return res.status(400).json({ error: 'phone (telefon raqami) majburiy' });
    }

    const parsedDoctors = parseInt(String(fields.doctorsCount || ''), 10);

    const saved = await saveDemoRequest(prisma, {
        name: fields.name || 'Noma\'lum',
        phone,
        clinicName: fields.clinicName || null,
        city: fields.city || null,
        doctorsCount: Number.isFinite(parsedDoctors) ? parsedDoctors : null,
        source: fields.source || 'yuboraman',
        notes,
    });

    if (saved.repeat) return res.status(200).json({ success: true, duplicate: true, id: saved.id });

    res.status(201).json({ success: true, id: saved.id });
    leadSignals.contactAdded(phone);
};

app.post('/api/public/leads', async (req, res) => {
    // Kalit uch joydan qabul qilinadi: X-API-Key sarlavhasi (tavsiya etiladi),
    // ?api_key= parametri yoki body ichidagi "api_key" maydoni.
    const { apiKey, payload } = extractLeadApiKey(req);
    if (!apiKey) {
        return res.status(401).json({ error: 'API kalit talab qilinadi (X-API-Key sarlavhasi, ?api_key= yoki body ichida "api_key")' });
    }

    if (!publicLeadRateLimitOk(apiKey)) {
        return res.status(429).json({ error: 'Juda ko\'p so\'rov yuborildi. Bir daqiqadan so\'ng qayta urinib ko\'ring.' });
    }

    try {
        const clinic = await prisma.clinic.findUnique({
            where: { leadApiKey: apiKey },
            select: { id: true, name: true, status: true, botToken: true, telegramChatId: true }
        });
        if (!clinic) {
            // Klinika kaliti mos kelmadi — bu platformaning o'z kaliti bo'lishi mumkin.
            const platformKey = await getPlatformSetting('lead_api_key');
            if (platformKey && platformKey === apiKey) {
                return await handlePlatformLead(payload, res);
            }
            return res.status(401).json({ error: 'API kalit yaroqsiz' });
        }
        if (clinic.status === 'Deleted' || clinic.status === 'Blocked') {
            return res.status(403).json({ error: 'Klinika faol emas' });
        }

        const { fields, notes } = buildLeadFromPayload(payload);

        const phone = normalizeLeadPhone(fields.phone || '');
        if (!phone) {
            return res.status(400).json({ error: 'phone (telefon raqami) majburiy' });
        }

        // Bir xil raqamdan qisqa vaqt ichida takror kelgan lidni ikkilantirmaymiz —
        // ko'p manbalar muvaffaqiyatsiz deb hisoblab qayta yuboradi.
        const since = new Date(Date.now() - PUBLIC_LEAD_DEDUP_MINUTES * 60 * 1000);
        const duplicate = await prisma.lead.findFirst({
            where: { clinicId: clinic.id, phone, createdAt: { gte: since } },
            select: { id: true }
        });
        if (duplicate) {
            return res.status(200).json({ success: true, duplicate: true, id: duplicate.id });
        }

        const lead = await prisma.lead.create({
            data: {
                name: fields.name || 'Noma\'lum',
                phone,
                service: fields.service || null,
                source: fields.source || 'yuboraman',
                address: fields.address || null,
                dob: fields.dob || null,
                notes,
                raw: JSON.stringify(payload).slice(0, 8000),
                status: 'New',
                clinicId: clinic.id
            }
        });

        // Avval javob qaytaramiz — tashqi servis Telegram yuborilishini kutib turmasin.
        res.status(201).json({ success: true, id: lead.id });

        notifyNewLead(clinic, lead);
    } catch (error: any) {
        console.error('❌ Public lead qabul qilishda xatolik:', error?.message || error);
        if (!res.headersSent) {
            res.status(500).json({ error: 'Lidni saqlab bo\'lmadi' });
        }
    }
});

app.get('/api/clinics', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
    try {
        const clinics = await prisma.clinic.findMany({
            where: {
                status: { not: 'Deleted' }
            },
            include: { plan: true }
        });
        // Parol hashlarini javobdan olib tashlaymiz
        const clinicsSafe = clinics.map((c: any) => { const { password, ...rest } = c; return rest; });
        res.json(clinicsSafe);
    } catch (error: any) {
        console.error('Failed to fetch clinics:', error);
        res.status(500).json({ error: 'Failed to fetch clinics', details: error.message });
    }
});

app.get('/api/clinics/:id', authenticateToken, async (req, res) => {
    try {
        const clinicId = req.params.id;
        // Faqat SUPER_ADMIN yoki o'z klinikasini so'ragan foydalanuvchi ko'ra oladi
        if (!canAccessClinic(req, clinicId)) {
            return res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
        }
        const clinic = await prisma.clinic.findUnique({
            where: { id: clinicId },
            include: { plan: true }
        });
        if (!clinic) {
            return res.status(404).json({ error: 'Klinika topilmadi' });
        }
        // Parol hashini javobdan olib tashlaymiz (UI'ga kerak emas)
        const { password, ...clinicSafe } = clinic as any;
        res.json({ ...clinicSafe, paymentMethods: await getClinicPaymentMethods(clinicId) });
    } catch (error: any) {
        console.error('Failed to fetch clinic by ID:', error);
        res.status(500).json({ error: 'Failed to fetch clinic details', details: error.message });
    }
});

app.post('/api/clinics', authenticateToken, requireRole('SUPER_ADMIN', 'SALES_AGENT'), async (req, res) => {
    try {
        const { name, adminName, username, password, phone, planId, status, subscriptionStartDate, expiryDate, monthlyRevenue, customPrice } = req.body;

        let passwordData = password ? password.trim() : '';
        if (passwordData) {
            const salt = await bcrypt.genSalt(10);
            passwordData = await bcrypt.hash(passwordData, salt);
        }

        const user = (req as any).user;
        let salesAgentId = null;
        if (user && user.role === 'SALES_AGENT') {
            salesAgentId = user.salesAgentId;
        }

        const clinic = await prisma.clinic.create({
            data: {
                name,
                adminName,
                username: username.trim(),
                password: passwordData,
                phone,
                planId,
                status,
                subscriptionStartDate,
                expiryDate,
                monthlyRevenue,
                customPrice: customPrice !== undefined ? Number(customPrice) : null,
                subscriptionType: req.body.subscriptionType || 'Paid',
                salesAgentId: salesAgentId
            }
        });
        res.json(clinic);
    } catch (error) {
        res.status(500).json({ error: 'Failed to create clinic' });
    }
});

app.put('/api/clinics/:id', authenticateToken, requireRole('SUPER_ADMIN', 'SALES_AGENT'), async (req, res) => {
    try {
        const user = (req as any).user;
        let updateData = { ...req.body };

        if (user.role === 'SALES_AGENT') {
            const clinic = await prisma.clinic.findUnique({ where: { id: req.params.id } });
            if (!clinic) return res.status(404).json({ error: 'Klinika topilmadi' });
            if (clinic.salesAgentId !== user.salesAgentId) {
                return res.status(403).json({ error: 'Bu klinika sizga biriktirilmagan' });
            }
            // Sotuvchi faqat obuna bilan bog'liq maydonlarni o'zgartira oladi
            const { status, expiryDate, planId, subscriptionType, customPrice } = updateData;
            updateData = { status, expiryDate, planId, subscriptionType, customPrice };
        }

        if (updateData.username !== undefined) {
            const cleanUsername = String(updateData.username).trim();
            if (!cleanUsername) {
                delete updateData.username;
            } else {
                const taken = await prisma.clinic.findFirst({ where: { username: cleanUsername, NOT: { id: req.params.id } }, select: { id: true } });
                if (taken) return res.status(400).json({ error: 'Bu login band, boshqasini tanlang' });
                updateData.username = cleanUsername;
            }
        }
        if (updateData.password !== undefined) {
            // Login paytida parol trim qilinadi, shuning uchun saqlashda ham trim qilamiz
            const cleanPassword = String(updateData.password).trim();
            if (cleanPassword) {
                const salt = await bcrypt.genSalt(10);
                updateData.password = await bcrypt.hash(cleanPassword, salt);
            } else {
                // Bo'sh parol yuborilsa — mavjud parolni o'chirib yubormaymiz
                delete updateData.password;
            }
        }
        if (updateData.customPrice !== undefined) {
            updateData.customPrice = updateData.customPrice !== null ? Number(updateData.customPrice) : null;
        }
        const clinic = await prisma.clinic.update({
            where: { id: req.params.id },
            data: updateData
        });
        const { password: _pw, ...clinicSafe } = clinic as any;
        if (req.body?.password !== undefined && String(req.body.password).trim()) revokeSupportAccess(clinic.id, 'CLINIC_ADMIN');
        if (clinic.status && clinic.status !== 'Active') revokeSupportAccess(clinic.id, 'CLINIC_ADMIN');
        res.json(clinicSafe);
    } catch (error: any) {
        console.error('Clinic update error:', error);
        res.status(500).json({ error: error.message || 'Failed to update clinic' });
    }
});

app.delete('/api/clinics/:id', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
    try {
        const clinicId = req.params.id;

        // Soft Delete: Just mark the clinic as Deleted without losing any related data
        await prisma.clinic.update({
            where: { id: clinicId },
            data: { status: 'Deleted' }
        });

        // Stop the bot if it was running
        try {
            botManager.removeBot(clinicId);
        } catch (botError) {
            console.warn('Failed to stop bot during clinic deletion:', botError);
        }

        res.json({ success: true });
    } catch (error: any) {
        console.error('Clinic delete error:', error);
        res.status(500).json({ error: error.message || 'Failed to delete clinic' });
    }
});

app.get('/api/plans', authenticateToken, async (req, res) => {
    try {
        const plans = await prisma.subscriptionPlan.findMany();
        const parsedPlans = plans.map((p: any) => {
            // ...
            try {
                return {
                    ...p,
                    features: typeof p.features === 'string' ? JSON.parse(p.features) : p.features
                };
            } catch (parseError) {
                console.error(`❌ Failed to parse features for plan ${p.id} (${p.name}):`, parseError);
                return {
                    ...p,
                    features: [] // Return empty features on error instead of crashing
                };
            }
        });
        res.json(parsedPlans);
    } catch (error: any) {
        console.error('❌ Failed to fetch plans:', error);
        res.status(500).json({
            error: 'Failed to fetch plans',
            details: error.message
        });
    }
});

app.put('/api/plans/:id', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
    try {
        const data = { ...req.body };
        if (data.features) {
            data.features = JSON.stringify(data.features);
        }
        const plan = await prisma.subscriptionPlan.update({
            where: { id: req.params.id },
            data: data
        });
        res.json({ ...plan, features: JSON.parse(plan.features) });
    } catch (error) {
        res.status(500).json({ error: 'Failed to update plan' });
    }
});

// --- DHP (Raqamli sog'liqni saqlash platformasi) integratsiyasi ---
// Eski IT-MED (DMED) API o'rnida — jadval ustunlari (dmed*) va marshrut nomlari
// saqlab qolindi, ma'nosi: dmedApiKey = client_id, dmedApiSecret = client_secret,
// dmedClinicId = DHP Organization id. Mantiq backend/dhp/ ichida.
const DHP_ENVIRONMENTS = ['playground', 'production'];

app.post('/api/clinics/:id/dmed-settings', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('settings', 'clinic', 'edit'), "klinika sozlamalari"))) return;
        if (!canAccessClinic(req, req.params.id)) return res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
        const { dmedEnabled, dmedApiKey, dmedApiSecret, dmedClinicId, dhpEnvironment } = req.body;
        const data: any = {};
        if (dmedEnabled !== undefined) data.dmedEnabled = !!dmedEnabled;
        if (dmedApiKey !== undefined) data.dmedApiKey = String(dmedApiKey || '').trim() || null;
        // Bo'sh secret yuborilsa mavjudini saqlab qolamiz — foydalanuvchi har safar qayta kiritmasin
        if (dmedApiSecret) data.dmedApiSecret = String(dmedApiSecret).trim();
        if (dmedClinicId !== undefined) data.dmedClinicId = String(dmedClinicId || '').trim() || null;
        if (dhpEnvironment !== undefined) data.dhpEnvironment = DHP_ENVIRONMENTS.includes(dhpEnvironment) ? dhpEnvironment : 'playground';
        const clinic = await prisma.clinic.update({ where: { id: req.params.id }, data });
        dhp.invalidateClinicConfig(req.params.id);
        const { dmedApiSecret: _s, ...safe } = clinic as any;
        res.json({ ...safe, hasDhpSecret: !!clinic.dmedApiSecret });
    } catch (error) {
        res.status(500).json({ error: 'DHP sozlamalarini saqlashda xatolik' });
    }
});

// Kalitlarni tekshirish: token olinadimi, STIR bo'yicha tashkilot topiladimi
app.post('/api/clinics/:id/dmed-test', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('settings', 'clinic', 'edit'), "klinika sozlamalari"))) return;
        if (!canAccessClinic(req, req.params.id)) return res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
        const clinic = await prisma.clinic.findUnique({ where: { id: req.params.id }, select: { dmedApiKey: true, dmedApiSecret: true, dhpEnvironment: true, inn: true } });
        const clientId = String(req.body?.dmedApiKey || clinic?.dmedApiKey || '').trim();
        const clientSecret = String(req.body?.dmedApiSecret || clinic?.dmedApiSecret || '').trim();
        const environment = DHP_ENVIRONMENTS.includes(req.body?.dhpEnvironment) ? req.body.dhpEnvironment : (clinic?.dhpEnvironment || 'playground');
        if (!clientId) return res.json({ valid: false, error: 'client_id kiritilmagan' });
        if (!clientSecret && !dhp.isMockConfig(clientId)) return res.json({ valid: false, error: 'client_secret kiritilmagan' });
        const result = await dhp.testConnection({ clientId, clientSecret, environment, inn: clinic?.inn || null });
        res.json(result);
    } catch (error: any) {
        res.status(500).json({ valid: false, error: error?.message || 'Ulanishni tekshirishda xatolik' });
    }
});

// Platformada ro'yxatdan o'tgan bemorni JSHSHIR bo'yicha topish — kartani to'ldirish uchun
app.get('/api/patients/lookup/:pinfl', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId talab qilinadi' });
        const pinfl = normalizePinfl(req.params.pinfl);
        if (pinfl.error || !pinfl.value) return res.status(400).json({ error: pinfl.error || 'JSHSHIR kiritilmagan' });
        const result = await dhp.lookupPatientByPinfl(clinicId as string, pinfl.value);
        if (!result.data) return res.status(404).json({ error: result.error || 'Topilmadi' });
        res.json(result.data);
    } catch (error: any) {
        res.status(500).json({ error: error?.message || 'Bemor ma\'lumotlarini olishda xatolik' });
    }
});

// Sinxron holati: nechta kutmoqda / yuborilgan / xato, oxirgi xatolar
app.get('/api/dhp/status', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId talab qilinadi' });
        res.json(await dhp.status(clinicId));
    } catch (error: any) {
        res.status(500).json({ error: error?.message || 'DHP holatini olishda xatolik' });
    }
});

// Navbatni hozir o'tkazish (cron'ni kutmasdan)
app.post('/api/dhp/sync-now', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('settings', 'clinic', 'edit'), "klinika sozlamalari"))) return;
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId talab qilinadi' });
        res.json(await dhp.processClinic(clinicId));
    } catch (error: any) {
        res.status(500).json({ error: error?.message || 'DHP sinxronida xatolik' });
    }
});

// Xato bo'lganlarni qayta navbatga qo'yish
app.post('/api/dhp/retry', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('settings', 'clinic', 'edit'), "klinika sozlamalari"))) return;
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId talab qilinadi' });
        res.json({ retried: await dhp.retryErrors(clinicId) });
    } catch (error: any) {
        res.status(500).json({ error: error?.message || 'Qayta urinishda xatolik' });
    }
});

// Bitta yozuvni qo'lda navbatga qo'yish (masalan, bemor kartasidan)
app.post('/api/dhp/enqueue', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('settings', 'clinic', 'edit'), "klinika sozlamalari"))) return;
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ error: 'clinicId talab qilinadi' });
        const { resourceType, localId } = req.body || {};
        if (!dhp.RESOURCE_TYPES.includes(resourceType) || !localId) return res.status(400).json({ error: 'resourceType/localId noto\'g\'ri' });
        // Yozuv shu klinikaga tegishliligini tekshiramiz
        const table: Record<string, string> = { Patient: 'patient', Practitioner: 'doctor', PractitionerRole: 'doctor', Encounter: 'appointment', Condition: 'patientDiagnosis', Procedure: 'transaction' };
        const row = await (prisma as any)[table[resourceType]].findFirst({ where: { id: String(localId), clinicId }, select: { id: true } });
        if (!row) return res.status(404).json({ error: 'Yozuv topilmadi' });
        const queued = await dhp.enqueue(clinicId, resourceType, String(localId));
        if (!queued) return res.status(400).json({ error: 'DHP ulanmagan (Sozlamalar → Integratsiyalar)' });
        res.json(await dhp.processClinic(clinicId, { limit: 10 }));
    } catch (error: any) {
        res.status(500).json({ error: error?.message || 'DHP navbatiga qo\'shishda xatolik' });
    }
});

/** Telefonni solishtirish uchun: faqat raqamlar, oxirgi 9 tasi (998 / +998 / bo'shliqlar farq qilmaydi). */
// Rahbar raqami qoidalari ./ownerPhone.ts da (kim o'zgartira oladi, Telegram ulanishi).
const { ownerPhoneData, OwnerPhoneForbidden } = require('./ownerPhone');

// Klinika qatorida parol xeshi, bot tokeni, Eskiz paroli va boshqa kalitlar bor. Sozlamalarni
// saqlash endpointlari ilgari qatorni XOM qaytarardi — ruxsatli resepshn ham shularni olardi.
// Frontend javobdan faqat `id` ni ishlatadi.
const CLINIC_SECRET_FIELDS = [
    'password', 'botToken', 'eskizPassword', 'eskizToken', 'aiApiKey',
    'dmedApiKey', 'dmedApiSecret', 'dmedToken', 'leadApiKey',
    'facebookPageAccessToken', 'facebookUserAccessToken',
];
const clinicWithoutSecrets = (clinic: any) => {
    if (!clinic || typeof clinic !== 'object') return clinic;
    const out: any = { ...clinic };
    for (const f of CLINIC_SECRET_FIELDS) delete out[f];
    return out;
};

// Hisob (parol, holat) o'zgarganda yordam botidagi Telegram ulanishlari bekor qilinadi:
// eski sessiya egasi parol almashgandan keyin ham botdan foydalanib qolmasin.
// Hech qachon xato tashlamaydi — asosiy amal to'xtamasligi shart.
const revokeSupportAccess = (clinicId: string | null | undefined, role: string, staffId?: string | null) => {
    if (!clinicId && !staffId) return;
    void revokeSupportLinks(prisma, { clinicId: clinicId || null, role, staffId: staffId || null })
        .catch((e: any) => console.warn('[support] ulanishni bekor qilib bo\'lmadi:', e?.message));
};

const REPORT_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

// --- Umumiy sozlamalar (klinika admini o'z klinikasini yangilaydi) ---
// PUT /api/clinics/:id faqat SUPER_ADMIN/SALES_AGENT uchun, shuning uchun
// klinika admini uchun xavfsiz maydonlargina ruxsat etilgan alohida endpoint.
app.put('/api/clinics/:id/general', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('settings', 'clinic', 'edit'), "klinika sozlamalari"))) return;
        if (!canAccessClinic(req, req.params.id)) return res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
        const { name, address, phone, email, ownerPhone, startHour, endHour, enableReceipts, inn, dailyReportEnabled, dailyReportTime } = req.body;
        // STIR: faqat raqamlar (9 ta) — DHP Organization identifikatori
        if (inn !== undefined && inn && !/^\d{9}$/.test(String(inn).trim())) {
            return res.status(400).json({ error: "STIR 9 ta raqamdan iborat bo'lishi kerak" });
        }
        if (dailyReportTime !== undefined && !REPORT_TIME_RE.test(String(dailyReportTime))) {
            return res.status(400).json({ error: "Hisobot vaqti HH:MM ko'rinishida bo'lishi kerak" });
        }
        const clinic = await prisma.clinic.update({
            where: { id: req.params.id },
            data: {
                name: name !== undefined ? name : undefined,
                address: address !== undefined ? (address || null) : undefined,
                phone: phone !== undefined ? phone : undefined,
                email: email !== undefined ? (email || null) : undefined,
                inn: inn !== undefined ? (String(inn).trim() || null) : undefined,
                ...(await ownerPhoneData(prisma, req.params.id, ownerPhone, (req as any).user?.role)),
                dailyReportEnabled: dailyReportEnabled !== undefined ? !!dailyReportEnabled : undefined,
                dailyReportTime: dailyReportTime !== undefined ? String(dailyReportTime) : undefined,
                startHour: startHour !== undefined ? Number(startHour) : undefined,
                endHour: endHour !== undefined ? Number(endHour) : undefined,
                enableReceipts: enableReceipts !== undefined ? !!enableReceipts : undefined
            }
        });
        res.json(clinicWithoutSecrets(clinic));
    } catch (error: any) {
        if (error instanceof OwnerPhoneForbidden) return res.status(403).json({ error: error.message });
        console.error('General settings update error:', error);
        res.status(500).json({ error: 'Umumiy sozlamalarni saqlashda xatolik' });
    }
});

// ─── Klinika to'lov turlari ──────────────────────────────────────────────────
// To'lov oynasida qaysi usullar chiqishini klinika o'zi tanlaydi (Sozlamalar →
// Maxsus imkoniyatlar). Qator yo'q klinikada — sukut ro'yxat, ya'ni avvalgidek.
// Migratsiyasiz: PlatformSetting'da har klinikaga bitta qator (usullar ro'yxati).
// Ro'yxat utils/paymentMethods.ts dagi katalog bilan bir xil bo'lishi shart.
const SELECTABLE_PAYMENT_METHODS = [
    'Cash', 'CashCollection', 'Card', 'UzcardTerminal', 'HumoTerminal', 'Click',
    'P2P', 'QrBank', 'QrUzcard', 'QrHumo', 'Transfer', 'Insurance',
];
const payMethodsKey = (clinicId: string) => `paymethods:${clinicId}`;

// Naqd doim bor — to'lov oynalari sukut bo'yicha naqddan boshlanadi
const normalizePayMethods = (list: unknown): string[] => {
    if (!Array.isArray(list) || list.length === 0) return [];
    const wanted = new Set([...list.map(String), 'Cash']);
    return SELECTABLE_PAYMENT_METHODS.filter(k => wanted.has(k));
};

/** Klinika tanlagan usullar; sozlanmagan yoki o'qib bo'lmasa — null (sukut) */
async function getClinicPaymentMethods(clinicId: string): Promise<string[] | null> {
    try {
        const row = await prisma.platformSetting.findUnique({ where: { key: payMethodsKey(clinicId) } });
        const list = row?.value ? normalizePayMethods(JSON.parse(row.value)) : [];
        return list.length ? list : null;
    } catch {
        return null;
    }
}

app.put('/api/clinics/:id/payment-methods', authenticateToken, async (req, res) => {
    try {
        if (!canAccessClinic(req, req.params.id)) return res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
        if (!(await allow(req, res, p => p.can('settings', 'clinic', 'edit'), "to'lov turlarini o'zgartirish"))) return;
        if (!Array.isArray(req.body?.methods)) return res.status(400).json({ error: 'methods ro\'yxat bo\'lishi kerak' });
        const methods = normalizePayMethods(req.body.methods);
        const key = payMethodsKey(req.params.id);
        if (methods.length === 0) {
            // Bo'sh ro'yxat — sukutga qaytish (qator o'chadi)
            await prisma.platformSetting.deleteMany({ where: { key } });
            return res.json({ paymentMethods: null });
        }
        const value = JSON.stringify(methods);
        await prisma.platformSetting.upsert({
            where: { key },
            update: { value, updatedAt: new Date() },
            create: { key, value },
        });
        res.json({ paymentMethods: methods });
    } catch (error: any) {
        console.error("To'lov turlarini saqlashda xatolik:", error?.message || error);
        res.status(500).json({ error: "To'lov turlarini saqlab bo'lmadi" });
    }
});

// --- Access Control (rol bo'yicha modul/ma'lumot ko'rish huquqlari, faqat klinika admini) ---
// Kassa sozlamalari (hozircha: kuniga nechta smena)
app.put('/api/clinics/:id/cash-settings', authenticateToken, requireRole('CLINIC_ADMIN'), async (req, res) => {
    try {
        if (!canAccessClinic(req, req.params.id)) return res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
        const raw = Number(req.body?.cashShiftsPerDay);
        // Faqat 1 yoki 2 — boshqa qiymat kassa oynalarini chalkashtirib yuboradi
        const shifts = raw === 2 ? 2 : 1;
        const clinic = await prisma.clinic.update({
            where: { id: req.params.id },
            data: { cashShiftsPerDay: shifts } as any,
        });
        res.json({ success: true, clinic: clinicWithoutSecrets(clinic) });
    } catch (error: any) {
        console.error('Cash settings update error:', error);
        res.status(500).json({ error: 'Kassa sozlamalarini saqlashda xatolik' });
    }
});

app.put('/api/clinics/:id/access-control', authenticateToken, requireRole('CLINIC_ADMIN'), async (req, res) => {
    try {
        if (!canAccessClinic(req, req.params.id)) return res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
        const { accessControl } = req.body;
        const clinic = await prisma.clinic.update({
            where: { id: req.params.id },
            data: { accessControl: accessControl ? JSON.stringify(accessControl) : null } as any
        });
        // Yangi ruxsatlar keyingi so'rovdanoq amal qilsin
        invalidatePermCache(req.params.id);
        res.json({ success: true, clinic: clinicWithoutSecrets(clinic) });
    } catch (error: any) {
        console.error('Access control update error:', error);
        res.status(500).json({ error: 'Ruxsat sozlamalarini saqlashda xatolik' });
    }
});

// --- Bot Settings ---
app.put('/api/clinics/:id/settings', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('settings', 'clinic', 'edit'), "klinika sozlamalari"))) return;
        if (!canAccessClinic(req, req.params.id)) return res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
        const { botToken, ownerPhone } = req.body;
        const clinicId = req.params.id;

        // Yordam botining tokeni klinika botiga berilsa ikkalasi bir-birini uzib turadi (409)
        if (botToken && isSupportBotToken(botToken)) return res.status(400).json({ error: SUPPORT_TOKEN_REUSED });

        // Eski token yangilashdan OLDIN o'qiladi: keyin bazada u qolmaydi va
        // qaysi botni to'xtatish kerakligini bilib bo'lmaydi (eski bot ishlab qolaverardi).
        const before = botToken !== undefined
            ? await prisma.clinic.findUnique({ where: { id: clinicId }, select: { botToken: true } })
            : null;

        // Update clinic with new bot token and owner phone
        const clinic = await prisma.clinic.update({
            where: { id: clinicId },
            data: {
                botToken: botToken !== undefined ? (botToken || null) : undefined,
                ...(await ownerPhoneData(prisma, clinicId, ownerPhone, (req as any).user?.role))
            } as any
        });

        // Restart bot ONLY if token is provided or explicitly cleared
        if (botToken !== undefined) {
            const oldToken = before?.botToken || null;
            if (oldToken && oldToken !== botToken) await botManager.removeBot(clinicId, oldToken);
            if (botToken) botManager.startBot(clinicId, botToken);
        }

        res.json({ success: true, clinic: clinicWithoutSecrets(clinic) });
    } catch (error: any) {
        if (error instanceof OwnerPhoneForbidden) return res.status(403).json({ error: error.message });
        console.error('Bot settings update error:', error);
        res.status(500).json({ error: error.message || 'Failed to update bot settings' });
    }
});

// --- Prepayment Settings ---
app.get('/api/clinics/:id/prepayment-settings', authenticateToken, async (req, res) => {
    try {
        if (!canAccessClinic(req, req.params.id)) return res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
        const clinic = await prisma.clinic.findUnique({ where: { id: req.params.id } });
        if (!clinic) return res.status(404).json({ error: 'Klinika topilmadi' });
        res.json({
            prepaymentEnabled: (clinic as any).prepaymentEnabled ?? false,
            prepaymentCardNumber: (clinic as any).prepaymentCardNumber || '',
            prepaymentAmount: (clinic as any).prepaymentAmount ?? 0,
        });
    } catch (error) {
        res.status(500).json({ error: 'Oldindan to\'lov sozlamalarini olishda xatolik' });
    }
});

app.put('/api/clinics/:id/prepayment-settings', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('settings', 'clinic', 'edit'), "klinika sozlamalari"))) return;
        if (!canAccessClinic(req, req.params.id)) return res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
        const { prepaymentEnabled, prepaymentCardNumber, prepaymentAmount } = req.body;
        const clinic = await prisma.clinic.update({
            where: { id: req.params.id },
            data: {
                prepaymentEnabled: prepaymentEnabled ?? false,
                prepaymentCardNumber: prepaymentCardNumber || null,
                prepaymentAmount: prepaymentAmount ? Number(prepaymentAmount) : null,
            } as any
        });
        res.json({ success: true, clinic: clinicWithoutSecrets(clinic) });
    } catch (error: any) {
        res.status(500).json({ error: error.message || 'Oldindan to\'lov sozlamalarini saqlashda xatolik' });
    }
});

// Get bot username for clinic (public endpoint - no auth needed)
app.get('/api/clinics/:id/bot-username', async (req, res) => {
    try {
        const clinicId = req.params.id;
        console.log(`Requesting bot username for clinic: ${clinicId}`);
        const username = await botManager.getBotUsername(clinicId);
        console.log(`Found username: ${username}`);
        res.json({ botUsername: username });
    } catch (error: any) {
        console.error('Get bot username error:', error);
        res.status(500).json({ error: error.message || 'Failed to get bot username' });
    }
});

// --- ICD-10 & Diagnoses ---
app.get('/api/icd10', authenticateToken, async (req, res) => {
    try {
        const { query } = req.query;
        if (!query) {
            return res.json([]);
        }

        const codes = await prisma.iCD10Code.findMany({
            where: {
                OR: [
                    { code: { contains: query as string } },
                    { name: { contains: query as string } },
                    { category: { contains: query as string } }
                ]
            },
            take: 50
        });
        res.json(codes);
    } catch (error) {
        console.error('ICD-10 search error:', error);
        res.status(500).json({ error: 'Failed to search ICD-10 codes' });
    }
});

app.post('/api/diagnoses', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('patients', 'history', 'edit'), "tashxis qo'shish"))) return;
        const { patientId, code, date, notes, status, clinicId } = req.body;
        if (!(await assertPatientOwnership(req, res, patientId))) return;

        const diagnosis = await prisma.patientDiagnosis.create({
            data: {
                patient: { connect: { id: patientId } },
                clinic: { connect: { id: clinicId } },
                date,
                notes,
                status,
                icd10: {
                    connectOrCreate: {
                        where: { code: code },
                        create: {
                            code: code,
                            name: req.body.name || code,
                            description: req.body.description || ''
                        }
                    }
                }
            },
            include: { icd10: true }
        });
        dhp.enqueueSafe(clinicId, 'Condition', diagnosis.id);
        res.json(diagnosis);
    } catch (error) {
        console.error('Create diagnosis error:', error);
        res.status(500).json({ error: 'Failed to create diagnosis' });
    }
});

app.get('/api/diagnoses', authenticateToken, async (req, res) => {
    try {
        const { patientId } = req.query;
        if (!patientId) {
            return res.status(400).json({ error: 'patientId is required' });
        }
        if (!(await assertPatientOwnership(req, res, patientId as string))) return;

        const diagnoses = await prisma.patientDiagnosis.findMany({
            where: { patientId: patientId as string },
            include: { icd10: true },
            orderBy: { date: 'desc' }
        });
        res.json(diagnoses);
    } catch (error) {
        console.error('Get diagnoses error:', error);
        res.status(500).json({ error: 'Failed to fetch diagnoses' });
    }
});

app.delete('/api/diagnoses/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('patients', 'history', 'edit'), "tashxisni o'chirish"))) return;
        if (!(await assertOwnership(req, res, 'patientDiagnosis', req.params.id))) return;
        await prisma.patientDiagnosis.delete({
            where: { id: req.params.id }
        });
        res.json({ success: true });
    } catch (error) {
        console.error('Delete diagnosis error:', error);
        res.status(500).json({ error: 'Failed to delete diagnosis' });
    }
});

// --- Patient Photos ---
app.post('/api/patients/:id/photos', authenticateToken, upload.single('photo'), async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('patients', 'photos', 'create'), "surat yuklash"))) return;
        if (!req.file) {
            return res.status(400).json({ error: 'No file uploaded' });
        }

        if (!(await assertPatientOwnership(req, res, req.params.id))) return;
        const { description, category } = req.body;
        const patientId = req.params.id;

        const photo = await prisma.patientPhoto.create({
            data: {
                patientId,
                url: (req.file as any).path, // Cloudinary URL
                description,
                category: category || 'Other'
            }
        });

        res.json(photo);
    } catch (error: any) {
        console.error('Upload photo error:', error);
        res.status(500).json({
            error: 'Failed to upload photo',
            details: error.message || 'Unknown error',
            stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
        });
    }
});

// Avatar upload
app.post('/api/patients/:id/avatar', authenticateToken, upload.single('photo'), async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('patients', 'card', 'edit') || p.can('patients', 'card', 'create'), "bemor suratini o'zgartirish"))) return;
        if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
        if (!(await assertPatientOwnership(req, res, req.params.id))) return;
        const patientId = req.params.id;
        const url = (req.file as any).path;

        const patient = await prisma.patient.update({
            where: { id: patientId },
            data: { avatarUrl: url }
        });

        res.json({ success: true, url, patient });
    } catch (error: any) {
        console.error('Avatar upload error:', error);
        res.status(500).json({ 
            error: 'Failed to upload avatar',
            details: error.message || 'Unknown error',
            stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
        });
    }
});

// Portrait upload
app.post('/api/patients/:id/portrait', authenticateToken, upload.single('photo'), async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('patients', 'card', 'edit') || p.can('patients', 'card', 'create'), "bemor suratini o'zgartirish"))) return;
        if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
        if (!(await assertPatientOwnership(req, res, req.params.id))) return;
        const patientId = req.params.id;
        const url = (req.file as any).path;

        const patient = await prisma.patient.update({
            where: { id: patientId },
            data: { portraitUrl: url }
        });

        res.json({ success: true, url, patient });
    } catch (error: any) {
        console.error('Portrait upload error:', error);
        res.status(500).json({ 
            error: 'Failed to upload portrait',
            details: error.message || 'Unknown error',
            stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
        });
    }
});

app.get('/api/patients/:id/photos', authenticateToken, async (req, res) => {
    try {
        if (!(await assertPatientOwnership(req, res, req.params.id))) return;
        const photos = await prisma.patientPhoto.findMany({
            where: { patientId: req.params.id },
            orderBy: { date: 'desc' }
        });
        res.json(photos);
    } catch (error: any) {
        console.error('Get photos error:', error);
        res.status(500).json({
            error: 'Failed to fetch photos',
            details: error.message || 'Unknown error',
            stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
        });
    }
});

app.delete('/api/photos/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('patients', 'photos', 'delete'), "suratni o'chirish"))) return;
        const photo = await prisma.patientPhoto.findUnique({
            where: { id: req.params.id }
        });

        if (!photo) {
            return res.status(404).json({ error: 'Photo not found' });
        }

        // Egalik: surat tegishli bemor orqali klinikaga tekshiriladi
        if (!(await assertPatientOwnership(req, res, photo.patientId))) return;

        // Delete from Cloudinary
        if (photo.url.includes('cloudinary')) {
            const publicId = photo.url.split('/').pop()?.split('.')[0];
            if (publicId) {
                await cloudinary.uploader.destroy(`patient-photos/${publicId}`);
            }
        }

        await prisma.patientPhoto.delete({
            where: { id: req.params.id }
        });

        res.json({ success: true });
    } catch (error: any) {
        console.error('Delete photo error:', error);
        res.status(500).json({
            error: 'Failed to delete photo',
            details: error.message || 'Unknown error',
            stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
        });
    }
});

// --- Tooth Data ---
app.get('/api/patients/:id/teeth', authenticateToken, async (req, res) => {
    try {
        if (!(await assertPatientOwnership(req, res, req.params.id))) return;
        const teeth = await prisma.toothData.findMany({
            where: { patientId: req.params.id }
        });

        // Parse conditions JSON
        const parsedTeeth = teeth.map((t: any) => ({
            ...t,
            conditions: JSON.parse(t.conditions)
        }));

        res.json(parsedTeeth);
    } catch (error) {
        console.error('Get teeth error:', error);
        res.status(500).json({ error: 'Failed to fetch tooth data' });
    }
});

app.post('/api/patients/:id/teeth', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('patients', 'chart', 'edit'), "tish kartasini o'zgartirish"))) return;
        if (!(await assertPatientOwnership(req, res, req.params.id))) return;
        const patientId = req.params.id;
        const { number, conditions, notes } = req.body;

        // Upsert tooth data
        const tooth = await prisma.toothData.upsert({
            where: {
                patientId_number: {
                    patientId,
                    number
                }
            },
            update: {
                conditions: JSON.stringify(conditions),
                notes
            },
            create: {
                patientId,
                number,
                conditions: JSON.stringify(conditions),
                notes
            }
        });

        res.json({
            ...tooth,
            conditions: JSON.parse(tooth.conditions)
        });
    } catch (error) {
        console.error('Save tooth error:', error);
        res.status(500).json({ error: 'Failed to save tooth data' });
    }
});


// --- Facebook Integration ---
const FB_APP_ID = process.env.FACEBOOK_APP_ID;
const FB_APP_SECRET = process.env.FACEBOOK_APP_SECRET;
const FB_REDIRECT_URI = process.env.FACEBOOK_REDIRECT_URI || 'http://localhost:3001/api/facebook/callback';

// Unified Facebook config check
app.get('/api/facebook/config-check', authenticateToken, (req, res) => {
    res.json({
        isConfigured: !!process.env.FACEBOOK_APP_ID && !!process.env.FACEBOOK_APP_SECRET,
        appId: process.env.FACEBOOK_APP_ID ? `${process.env.FACEBOOK_APP_ID.substring(0, 4)}...` : null,
        redirectUri: process.env.FACEBOOK_REDIRECT_URI || 'http://localhost:3001/api/facebook/callback'
    });
});

app.post('/api/facebook/save-config', authenticateToken, async (req, res) => {
    if (!(await allow(req, res, p => p.can('settings', 'clinic', 'edit'), "klinika sozlamalari"))) return;
    const { appId, appSecret } = req.body;
    if (!appId || !appSecret) return res.status(400).json({ error: 'appId and appSecret are required' });

    try {
        // Update process.env for current session
        process.env.FACEBOOK_APP_ID = appId;
        process.env.FACEBOOK_APP_SECRET = appSecret;
        
        // Also try to update .env file if it exists
        const envPath = path.join(__dirname, '.env');
        if (fs.existsSync(envPath)) {
            let envContent = fs.readFileSync(envPath, 'utf8');
            
            const updateOrAdd = (key: string, value: string) => {
                const regex = new RegExp(`^${key}=.*`, 'm');
                if (regex.test(envContent)) {
                    envContent = envContent.replace(regex, `${key}=${value}`);
                } else {
                    envContent += `\n${key}=${value}`;
                }
            };

            updateOrAdd('FACEBOOK_APP_ID', appId);
            updateOrAdd('FACEBOOK_APP_SECRET', appSecret);
            fs.writeFileSync(envPath, envContent);
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Save FB config error:', error);
        res.status(500).json({ error: 'Failed to save configuration' });
    }
});

app.get('/api/facebook/auth-url', authenticateToken, (req, res) => {
    const clinicId = getScopedClinicId(req);
    if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });

    const appId = process.env.FACEBOOK_APP_ID;
    const redirectUri = process.env.FACEBOOK_REDIRECT_URI || 'http://localhost:3001/api/facebook/callback';

    if (!appId) {
        return res.status(500).json({ error: 'Facebook App ID topilmadi. Iltimos, .env faylida FACEBOOK_APP_ID ni kiriting.' });
    }

    // Updated scopes to include business management and profile for better visibility
    const scopes = ['pages_show_list', 'leads_retrieval', 'pages_read_engagement', 'pages_manage_metadata', 'public_profile', 'business_management'];
    const url = `https://www.facebook.com/v18.0/dialog/oauth?client_id=${appId}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${scopes.join(',')}&state=${clinicId}`;

    res.json({ url });
});

app.get('/api/facebook/callback', async (req, res) => {
    const { code, state: clinicId } = req.query;

    if (!code) {
        return res.status(400).send('Facebook authorization failed: No code provided');
    }

    try {
        // 1. Exchange code for user access token
        const tokenRes = await axios.get(`https://graph.facebook.com/v18.0/oauth/access_token`, {
            params: {
                client_id: process.env.FACEBOOK_APP_ID,
                client_secret: process.env.FACEBOOK_APP_SECRET,
                redirect_uri: process.env.FACEBOOK_REDIRECT_URI || 'http://localhost:3001/api/facebook/callback',
                code
            }
        });

        const userAccessToken = tokenRes.data.access_token;
        console.log('✅ FB Token Exchange Success. Token starts with:', userAccessToken.substring(0, 10));

        // 2. Save user token temporarily (or update clinic)
        // state='platform' — SuperAdmin (platforma) ulanishi, aks holda klinika ID
        if (clinicId === 'platform') {
            await setPlatformSetting('fb_user_token', userAccessToken);
        } else {
            await prisma.clinic.update({
                where: { id: clinicId as string },
                data: { facebookUserAccessToken: userAccessToken }
            });
        }

        // 3. Return script to notify opener and close popup
        res.send(`
            <html>
                <body style="display: flex; align-items: center; justify-content: center; height: 100vh; font-family: sans-serif; background: #f3f4f6;">
                    <div style="text-align: center; padding: 20px; background: white; border-radius: 12px; shadow: 0 4px 6px rgba(0,0,0,0.1);">
                        <p style="color: #111827; font-weight: 600;">Muvaffaqiyatli ulandi!</p>
                        <p style="color: #6b7280; font-size: 14px;">Oyna avtomatik yopilmoqda...</p>
                    </div>
                    <script>
                        if (window.opener) {
                            window.opener.postMessage({ type: 'FB_CONNECTED' }, '*');
                        }
                        setTimeout(() => window.close(), 1000);
                    </script>
                </body>
            </html>
        `);
    } catch (error: any) {
        console.error('FB Callback error:', error.response?.data || error.message);
        res.status(500).send('Failed to connect Facebook');
    }
});

app.get('/api/facebook/pages', authenticateToken, async (req, res) => {
    const clinicId = getScopedClinicId(req);
    if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });

    try {
        const clinic = await prisma.clinic.findUnique({
            where: { id: clinicId as string }
        });

        if (!clinic || !clinic.facebookUserAccessToken) {
            return res.status(404).json({ error: 'Facebook not connected' });
        }

        const pagesRes = await axios.get(`https://graph.facebook.com/v18.0/me/accounts`, {
            params: { access_token: clinic.facebookUserAccessToken }
        });

        console.log(`📊 FB Pages Response for Clinic ${clinicId}:`, {
            count: pagesRes.data.data?.length || 0,
            pages: pagesRes.data.data?.map((p: any) => ({ name: p.name, id: p.id, tasks: p.tasks }))
        });

        res.json(pagesRes.data.data);
    } catch (error: any) {
        console.error('Fetch FB Pages error:', error.response?.data || error.message);
        res.status(500).json({ error: 'Failed to fetch Facebook pages' });
    }
});

app.post('/api/facebook/select-page', authenticateToken, async (req, res) => {
    if (!(await allow(req, res, p => p.can('settings', 'clinic', 'edit'), "klinika sozlamalari"))) return;
    const { pageId, pageAccessToken, pageName } = req.body;
    const clinicId = getScopedClinicId(req);

    if (!clinicId || !pageId || !pageAccessToken) {
        return res.status(400).json({ error: 'Missing required fields' });
    }

    try {
        // 1. Update Database
        await prisma.clinic.update({
            where: { id: clinicId },
            data: {
                facebookPageId: pageId,
                facebookPageAccessToken: pageAccessToken,
                facebookPageName: pageName
            }
        });

        // 2. Automatically subscribe the App to the Page's Leadgen events
        // This avoids the user having to manually add the app to the page in Meta settings
        try {
            console.log(`🔗 Attempting to subscribe App to FB Page ${pageId}...`);
            await axios.post(`https://graph.facebook.com/v18.0/${pageId}/subscribed_apps`, null, {
                params: {
                    access_token: pageAccessToken,
                    subscribed_fields: 'leadgen'
                }
            });
            console.log(`✅ App successfully subscribed to Page ${pageId}`);
        } catch (subError: any) {
            console.error('⚠️ FB Page Subscription warning:', subError.response?.data || subError.message);
            // We don't fail the whole request if subscription fails, 
            // as it might be already subscribed or handled manually
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Select FB Page error:', error);
        res.status(500).json({ error: 'Failed to save selected page' });
    }
});

app.post('/api/facebook/disconnect', authenticateToken, async (req, res) => {
    if (!(await allow(req, res, p => p.can('settings', 'clinic', 'edit'), "klinika sozlamalari"))) return;
    const clinicId = getScopedClinicId(req);
    if (!clinicId) return res.status(400).json({ error: 'clinicId is required' });

    try {
        await prisma.clinic.update({
            where: { id: clinicId },
            data: {
                facebookPageId: null,
                facebookPageAccessToken: null,
                facebookUserAccessToken: null,
                facebookPageName: null
            }
        });
        res.json({ success: true });
    } catch (error) {
        console.error('Disconnect FB error:', error);
        res.status(500).json({ error: 'Failed to disconnect Facebook' });
    }
});

// --- Platforma (SuperAdmin) Facebook integratsiyasi ---
// SuperAdmin o'z FB sahifasini ulaydi; undan kelgan lidlar DemoRequest jadvaliga
// tushadi (landing lidlari bilan bir joyda ko'rinadi).
const getPlatformSetting = async (key: string): Promise<string | null> => {
    try {
        const rows: any[] = await prisma.$queryRawUnsafe(`SELECT "value" FROM "PlatformSetting" WHERE "key"=$1`, key);
        return rows.length ? rows[0].value : null;
    } catch {
        return null;
    }
};

const setPlatformSetting = async (key: string, value: string | null) => {
    if (value === null || value === undefined) {
        await prisma.$executeRawUnsafe(`DELETE FROM "PlatformSetting" WHERE "key"=$1`, key);
    } else {
        await prisma.$executeRawUnsafe(
            `INSERT INTO "PlatformSetting" ("key","value","updatedAt") VALUES ($1,$2,CURRENT_TIMESTAMP)
             ON CONFLICT ("key") DO UPDATE SET "value"=EXCLUDED."value","updatedAt"=CURRENT_TIMESTAMP`,
            key, value
        );
    }
};

// --- Meta'ga lid sifati haqida signal (Conversions API) ---
// Token SuperAdmin > Lidlar sahifasida bir marta kiritiladi. Javobda token
// hech qachon qaytarilmaydi — faqat ulangan-ulanmagani.
const leadSignals = createLeadSignals({
    db: prisma,
    getSetting: getPlatformSetting,
    setSetting: setPlatformSetting,
    http: axios,
});

app.get('/api/admin/meta-signals', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
    try {
        res.json(await leadSignals.status());
    } catch (error) {
        res.status(500).json({ error: 'Meta holatini olib bo\'lmadi' });
    }
});

app.post('/api/admin/meta-signals', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
    try {
        const result = await leadSignals.saveToken(req.body?.token);
        if (!result.ok) return res.status(400).json({ error: result.error });
        res.json({ ...(await leadSignals.status()), synced: result.synced });
    } catch (error) {
        res.status(500).json({ error: 'Tokenni saqlab bo\'lmadi' });
    }
});

app.delete('/api/admin/meta-signals', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
    try {
        await leadSignals.clearToken();
        res.json(await leadSignals.status());
    } catch (error) {
        res.status(500).json({ error: 'Uzib bo\'lmadi' });
    }
});

// Meta auditoriyada odamni ko'pi bilan 180 kun saqlaydi. Har oy boshida lidlar va
// klinikalar qayta bildiriladi — eski mijozlarga reklama qayta ko'rsatila boshlamasin.
cron.schedule('0 4 1 * *', () => {
    leadSignals.syncContacts();
}, { timezone: 'Asia/Tashkent' });

app.get('/api/admin/facebook/status', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
    try {
        const pageName = await getPlatformSetting('fb_page_name');
        const userToken = await getPlatformSetting('fb_user_token');
        res.json({ connected: !!pageName, pageName, hasUserToken: !!userToken });
    } catch (error) {
        res.status(500).json({ error: 'Failed to get Facebook status' });
    }
});

app.get('/api/admin/facebook/auth-url', authenticateToken, requireRole('SUPER_ADMIN'), (req, res) => {
    const appId = process.env.FACEBOOK_APP_ID;
    const redirectUri = process.env.FACEBOOK_REDIRECT_URI || 'http://localhost:3001/api/facebook/callback';

    if (!appId) {
        return res.status(500).json({ error: 'Facebook App ID topilmadi. Iltimos, .env faylida FACEBOOK_APP_ID ni kiriting.' });
    }

    const scopes = ['pages_show_list', 'leads_retrieval', 'pages_read_engagement', 'pages_manage_metadata', 'public_profile', 'business_management'];
    const url = `https://www.facebook.com/v18.0/dialog/oauth?client_id=${appId}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${scopes.join(',')}&state=platform`;

    res.json({ url });
});

app.get('/api/admin/facebook/pages', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
    try {
        const userToken = await getPlatformSetting('fb_user_token');
        if (!userToken) return res.status(404).json({ error: 'Facebook not connected' });

        const pagesRes = await axios.get(`https://graph.facebook.com/v18.0/me/accounts`, {
            params: { access_token: userToken }
        });
        res.json(pagesRes.data.data || []);
    } catch (error: any) {
        console.error('Platform FB pages error:', error.response?.data || error.message);
        res.status(500).json({ error: 'Failed to fetch Facebook pages' });
    }
});

app.post('/api/admin/facebook/select-page', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
    const { pageId, pageAccessToken, pageName } = req.body;
    if (!pageId || !pageAccessToken) {
        return res.status(400).json({ error: 'Missing required fields' });
    }

    try {
        await setPlatformSetting('fb_page_id', pageId);
        await setPlatformSetting('fb_page_token', pageAccessToken);
        await setPlatformSetting('fb_page_name', pageName || '');

        // App'ni sahifaning leadgen hodisalariga avtomatik obuna qilish
        try {
            console.log(`🔗 Subscribing App to platform FB Page ${pageId}...`);
            await axios.post(`https://graph.facebook.com/v18.0/${pageId}/subscribed_apps`, null, {
                params: {
                    access_token: pageAccessToken,
                    subscribed_fields: 'leadgen'
                }
            });
            console.log(`✅ App subscribed to platform Page ${pageId}`);
        } catch (subError: any) {
            console.error('⚠️ Platform FB Page Subscription warning:', subError.response?.data || subError.message);
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Platform select FB Page error:', error);
        res.status(500).json({ error: 'Failed to save selected page' });
    }
});

app.post('/api/admin/facebook/disconnect', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
    try {
        await setPlatformSetting('fb_user_token', null);
        await setPlatformSetting('fb_page_id', null);
        await setPlatformSetting('fb_page_token', null);
        await setPlatformSetting('fb_page_name', null);
        res.json({ success: true });
    } catch (error) {
        console.error('Platform FB disconnect error:', error);
        res.status(500).json({ error: 'Failed to disconnect Facebook' });
    }
});

// --- Facebook Leads Webhook ---
// Kalit faqat Railway sozlamasidan: koddagi standart qiymat ochiq repoda turgan edi
const FB_WEBHOOK_VERIFY_TOKEN = process.env.FB_WEBHOOK_VERIFY_TOKEN || '';

// 1. Webhook Verification (GET)
app.get('/api/facebook/webhook', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    if (mode === 'subscribe' && FB_WEBHOOK_VERIFY_TOKEN && token === FB_WEBHOOK_VERIFY_TOKEN) {
        console.log('✅ FB Webhook verified');
        res.status(200).send(challenge);
    } else {
        res.sendStatus(403);
    }
});

// 2. Lead Processing (POST)
app.post('/api/facebook/webhook', async (req, res) => {
    const body = req.body;

    if (body.object === 'page') {
        body.entry.forEach(async (entry: any) => {
            entry.changes.forEach(async (change: any) => {
                if (change.field === 'leadgen') {
                    const { leadgen_id, page_id } = change.value;
                    console.log(`📩 New FB Lead Notification: ID ${leadgen_id} for Page ${page_id}`);
                    
                    try {
                        // Find clinic
                        const clinic = await prisma.clinic.findFirst({
                            where: { facebookPageId: page_id }
                        });

                        if (!clinic || !clinic.facebookPageAccessToken) {
                            // Klinika topilmadi — platforma (SuperAdmin) sahifasi bo'lishi mumkin
                            const platformPageId = await getPlatformSetting('fb_page_id');
                            const platformPageToken = await getPlatformSetting('fb_page_token');

                            if (platformPageId === page_id && platformPageToken) {
                                const leadRes = await axios.get(`https://graph.facebook.com/v18.0/${leadgen_id}`, {
                                    params: { access_token: platformPageToken }
                                });
                                const pFieldData: any = {};
                                const pQAs: string[] = [];
                                (leadRes.data.field_data || []).forEach((f: any) => {
                                    const value = f.values && f.values.length > 0 ? f.values[0] : '';
                                    pFieldData[f.name] = value;
                                    if (f.name !== 'full_name' && f.name !== 'phone_number') {
                                        const readable = f.name.replace(/_/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase());
                                        pQAs.push(`${readable}: ${value}`);
                                    }
                                });
                                let pNotes = `FB Lead ID: ${leadgen_id}`;
                                if (pQAs.length > 0) pNotes += `\n\nSavollar va Javoblar:\n` + pQAs.join('\n');

                                const fbPhone = normalizeLeadPhone(pFieldData.phone_number || '') || 'N/A';
                                const fbSaved = await saveDemoRequest(prisma, {
                                    name: pFieldData.full_name || 'Facebook User',
                                    phone: fbPhone,
                                    source: 'Facebook',
                                    notes: pNotes,
                                });
                                if (!fbSaved.repeat) leadSignals.contactAdded(fbPhone);
                                console.log(`✅ Platform FB Lead saved to DemoRequest: ${pFieldData.full_name}`);
                                return;
                            }

                            console.error(`❌ Clinic not found for FB Page ${page_id}`);
                            return;
                        }

                        // Fetch Lead Details
                        let leadData;
                        if (clinic.facebookPageAccessToken === 'test_token') {
                            leadData = {
                                field_data: [
                                    { name: 'full_name', values: ['Test FB User'] },
                                    { name: 'phone_number', values: ['+998901234567'] }
                                ]
                            };
                        } else {
                            const leadRes = await axios.get(`https://graph.facebook.com/v18.0/${leadgen_id}`, {
                                params: { access_token: clinic.facebookPageAccessToken }
                            });
                            leadData = leadRes.data;
                        }

                        const fieldData: any = {};
                        const additionalQAs: string[] = [];
                        leadData.field_data.forEach((f: any) => {
                            const name = f.name;
                            const value = f.values && f.values.length > 0 ? f.values[0] : '';
                            fieldData[name] = value;
                            if (name !== 'full_name' && name !== 'phone_number') {
                                const readableName = name.replace(/_/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase());
                                additionalQAs.push(`${readableName}: ${value}`);
                            }
                        });

                        let notesText = `FB Lead ID: ${leadgen_id}`;
                        if (additionalQAs.length > 0) {
                            notesText += `\n\nSavollar va Javoblar:\n` + additionalQAs.join('\n');
                        }

                        // Create Lead in CRM
                        const fbLead = await prisma.lead.create({
                            data: {
                                name: fieldData.full_name || 'Facebook User',
                                phone: fieldData.phone_number || 'N/A',
                                source: 'Facebook',
                                service: clinic.facebookPageName || 'Facebook Lead',
                                notes: notesText,
                                clinicId: clinic.id,
                                status: 'New'
                            }
                        });
                        // Facebookdan kelgan lidni hech kim kutmaydi — qo'ng'iroq aytadi
                        await notif.newLead(fbLead);

                        console.log(`✅ FB Lead saved: ${fieldData.full_name}`);
                    } catch (err: any) {
                        console.error('❌ Error processing FB lead:', err.response?.data || err.message);
                    }
                }
            });
        });

        res.status(200).send('EVENT_RECEIVED');
    } else {
        res.sendStatus(404);
    }
});

// --- Inventory Management ---
app.get('/api/inventory', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) {
            return res.status(400).json({ error: 'clinicId is required' });
        }

        const items = await prisma.inventoryItem.findMany({
            where: { clinicId: clinicId as string },
            orderBy: { name: 'asc' }
        });
        res.json(items);
    } catch (error) {
        console.error('Get inventory error:', error);
        res.status(500).json({ error: 'Failed to fetch inventory items' });
    }
});

// Inventory Analytics - Get material usage within date range
app.get('/api/inventory/analytics', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        const { startDate, endDate } = req.query;
        if (!clinicId) {
            return res.status(400).json({ error: 'clinicId is required' });
        }

        // Build where clause
        const where: any = {
            item: { clinicId: clinicId as string },
            type: 'OUT' // Only count outgoing usage
        };

        // Add date filtering if provided
        if (startDate && endDate) {
            where.date = {
                gte: new Date(startDate as string),
                lte: new Date(endDate as string)
            };
        }

        // Get all OUT logs grouped by item
        const logs = await prisma.inventoryLog.findMany({
            where,
            include: {
                item: true
            },
            orderBy: { date: 'desc' }
        });

        // Group by item and calculate totals
        const analytics = logs.reduce((acc: any, log: any) => {
            const itemId = log.itemId;
            if (!acc[itemId]) {
                acc[itemId] = {
                    itemId,
                    itemName: log.item.name,
                    unit: log.item.unit,
                    totalUsed: 0,
                    usageCount: 0
                };
            }
            acc[itemId].totalUsed += Math.abs(log.change);
            acc[itemId].usageCount += 1;
            return acc;
        }, {});

        res.json(Object.values(analytics));
    } catch (error) {
        console.error('Get inventory analytics error:', error);
        res.status(500).json({ error: 'Failed to fetch inventory analytics' });
    }
});

app.post('/api/inventory', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('inventory', 'items', 'create'), "mahsulot qo'shish"))) return;
        const { name, unit, quantity, minQuantity, clinicId, initialCost } = req.body;

        const item = await prisma.inventoryItem.create({
            data: {
                name,
                unit,
                quantity: parseFloat(quantity) || 0,
                minQuantity: parseFloat(minQuantity) || 0,
                clinicId
            }
        });

        // Boshlang'ich zaxira narxi kiritilgan bo'lsa — Ombor xarajati yoziladi
        const cost = parseFloat(initialCost) || 0;
        if (cost > 0) {
            await prisma.expense.create({
                data: {
                    date: todayTashkent(),
                    amount: cost,
                    category: 'Inventory',
                    title: `Ombor: ${item.name}`,
                    clinicId,
                    inventoryItemId: item.id,
                }
            }).catch((err: any) => console.error('Inventory initial expense error:', err));
        }

        res.json(item);
    } catch (error) {
        console.error('Create inventory item error:', error);
        res.status(500).json({ error: 'Failed to create inventory item' });
    }
});

app.put('/api/inventory/:id/stock', authenticateToken, async (req, res) => {
    try {
        {
            // Bemor kartasidagi material sarfi — klinik ish; omborda kirim-chiqim alohida ruxsat
            const b: any = req.body || {};
            const patientUse = b.type === 'OUT' && !!b.patientId;
            if (!(await allow(req, res, p => (patientUse && p.menu('patients')) || p.can('inventory', 'moves', 'create'), 'kirim-chiqim'))) return;
        }
        const { change, type, note, userName, patientId, cost } = req.body;
        const itemId = req.params.id;

        // Get current item
        const currentItem = await prisma.inventoryItem.findUnique({
            where: { id: itemId }
        });

        if (!currentItem) {
            return res.status(404).json({ error: 'Item not found' });
        }

        // Egalik tekshiruvi
        if ((req as any).user?.role !== 'SUPER_ADMIN' && currentItem.clinicId !== (req as any).user?.clinicId) {
            return res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
        }

        // Calculate new quantity
        const changeAmount = parseFloat(change);
        const actualChange = type === 'OUT' ? -Math.abs(changeAmount) : Math.abs(changeAmount);
        const newQuantity = currentItem.quantity + actualChange;

        if (newQuantity < 0) {
            return res.status(400).json({ error: 'Insufficient stock' });
        }

        const parsedCost = parseFloat(cost) || 0;

        // Update item and create log in a transaction
        const [updatedItem] = await prisma.$transaction([
            prisma.inventoryItem.update({
                where: { id: itemId },
                data: { quantity: newQuantity }
            }),
            prisma.inventoryLog.create({
                data: {
                    itemId,
                    change: actualChange,
                    type,
                    note,
                    userName,
                    patientId: patientId || null,
                    cost: parsedCost > 0 ? parsedCost : null
                }
            })
        ]);

        // Kirim (IN) narx bilan bo'lsa — Ombor xarajati yoziladi
        if (type === 'IN' && parsedCost > 0) {
            await prisma.expense.create({
                data: {
                    date: todayTashkent(),
                    amount: parsedCost,
                    category: 'Inventory',
                    title: `Ombor: ${currentItem.name}`,
                    note: note || null,
                    clinicId: currentItem.clinicId,
                    inventoryItemId: itemId,
                }
            }).catch((err: any) => console.error('Inventory expense error:', err));
        }

        // Ombor ogohlantirishi. Yozuv muammo turgan vaqtgacha yashaydi: zaxira
        // to'ldirilsa o'zi o'chadi va keyingi safar tugaganda yana keladi.
        // Shuning uchun bu yerda "har safar xabar" emas, "holat" boshqariladi.
        if (updatedItem.minQuantity > 0) {
            if (updatedItem.quantity <= updatedItem.minQuantity) {
                await notif.lowStock(updatedItem);
            } else {
                await notif.stockRestored(updatedItem.id);
            }
        }

        res.json(updatedItem);
    } catch (error: any) {
        console.error('Update inventory stock error:', error);
        res.status(500).json({ error: error.message || 'Failed to update stock' });
    }
});

app.get('/api/inventory/logs', authenticateToken, async (req, res) => {
    try {
        const clinicId = getScopedClinicId(req);
        const { patientId } = req.query;

        if (!clinicId) {
            return res.status(400).json({ error: 'Clinic ID is required' });
        }

        const where: any = {
            item: {
                clinicId: clinicId as string
            }
        };

        if (patientId) {
            where.patientId = patientId as string;
        }

        const logs = await prisma.inventoryLog.findMany({
            where,
            include: {
                item: true,
                patient: {
                    select: {
                        firstName: true,
                        lastName: true
                    }
                }
            },
            orderBy: {
                date: 'desc'
            }
        });

        res.json(logs);
    } catch (error) {
        console.error('Get inventory logs error:', error);
        res.status(500).json({ error: 'Failed to fetch inventory logs' });
    }
});

app.delete('/api/inventory/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.can('inventory', 'items', 'delete'), "mahsulotni o'chirish"))) return;
        if (!(await assertOwnership(req, res, 'inventoryItem', req.params.id))) return;
        // Delete logs first, then item (cascade should handle this but being explicit)
        await prisma.inventoryLog.deleteMany({
            where: { itemId: req.params.id }
        });

        await prisma.inventoryItem.delete({
            where: { id: req.params.id }
        });

        res.json({ success: true });
    } catch (error) {
        console.error('Delete inventory item error:', error);
        res.status(500).json({ error: 'Failed to delete inventory item' });
    }
});

// Global error handler
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    console.error('Unhandled error:', err);
    res.status(500).json({
        error: 'Internal Server Error',
        details: err.message || 'Unknown error',
        stack: process.env.NODE_ENV === 'development' ? err.stack : undefined
    });
});

// ============================================
// AUTOMATED REMINDER SYSTEM
// ============================================

// ─── Avtomatika dvigateli (AutomationRule asosida) ───────────────────────────
// Triggerlar ro'yxati ./triggers.ts da. Yangi trigger qo'shish uchun shu faylga
// bitta yozuv qo'shiladi — bu yerdagi dvigatel va cron o'zgarmaydi.
const { TRIGGERS, isWithinSendWindow } = require('./triggers');

// Bir trigger bir vaqtda ikki marta aylanmasin. Log xabar yuborilgandan KEYIN
// yoziladi, shuning uchun ustma-ust ikki aylanish (cron + kickTrigger yoki
// ketma-ket ikki qabul) dedupe tekshiruvidan ikkalasi ham o'tib, bemorga ikki
// SMS ketardi. Band paytida kelgan so'rov tugagach bir marta qayta aylantiriladi.
const runningTriggers = new Set<string>();
const rerunTriggers = new Set<string>();

/**
 * Bitta trigger bo'yicha barcha faol qoidalarni bajaradi.
 * Dedupe TelegramLog.ruleId + refId indeksi orqali — bir hodisaga bir marta.
 */
async function runTrigger(triggerDef: any, ignoreWindow = false) {
    // Tinch soatlar: tug'ilgan kun tabrigi yarim tunda ketmasligi uchun
    if (!ignoreWindow && !isWithinSendWindow(triggerDef)) return;

    if (runningTriggers.has(triggerDef.id)) {
        rerunTriggers.add(triggerDef.id);
        return;
    }
    runningTriggers.add(triggerDef.id);
    try {
        await runTriggerRules(triggerDef);
    } finally {
        runningTriggers.delete(triggerDef.id);
    }
    if (rerunTriggers.delete(triggerDef.id)) await runTrigger(triggerDef, ignoreWindow);
}

/**
 * Hodisa sodir bo'lgan zahoti triggerni aylantiradi (javobni kutmasdan).
 * Cron kabi DISABLE_CRON=1 da ishlamaydi — dasturchi kompyuteridan
 * prod bazaga qarab turgan server mijozlarga xabar yubormasin.
 */
function kickTrigger(id: string) {
    if (CRON_DISABLED) return;
    const def = getTrigger(id);
    if (!def) return;
    // Avtomatika xodim harakati emas — jurnalga uning nomidan yozilmasin
    runWithoutActor(() => runTrigger(def)).catch((err: any) => console.error(`❌ [${id}] darhol yuborishda xatolik:`, err));
}

async function runTriggerRules(triggerDef: any) {
    const rules = await prisma.automationRule.findMany({
        where: { active: true, trigger: triggerDef.id },
        include: { template: true },
    });
    if (rules.length === 0) return;

    const clinicIds = [...new Set(rules.map((r: any) => r.clinicId))] as string[];
    const clinics = await prisma.clinic.findMany({ where: { id: { in: clinicIds } } });
    const clinicMap = new Map<string, any>(clinics.map((c: any) => [c.id, c]));

    // Segment va jadval yon jadvalda saqlanadi — bittada o'qib olamiz (N+1 yo'q)
    const extrasMap = await getExtrasMap(rules.map((r: any) => r.id));

    for (const rule of rules) {
        const clinic = clinicMap.get(rule.clinicId);
        if (!clinic || !rule.template) {
            if (clinic) noteAutomationSkip(rule, 'Qoidaning shabloni topilmadi');
            continue;
        }
        (rule as any).extras = extrasMap.get(rule.id) || {};

        let due: any[] = [];
        try {
            due = await triggerDef.findDue(rule, clinic);
        } catch (err: any) {
            console.error(`❌ [${triggerDef.id}] findDue xatosi (rule ${rule.id}):`, err);
            noteAutomationSkip(rule, `Qoidani tekshirishda xato: ${err?.message || err}`);
            continue;
        }

        for (const item of due) {
            try {
                // Shu qoida shu hodisaga allaqachon ishlagan (yoki urinilgan)
                const existing = await prisma.telegramLog.findFirst({
                    where: { ruleId: rule.id, refId: item.refId },
                    select: { id: true },
                });
                if (existing) continue;

                const message = processTemplate(rule.template.text, item.vars);

                await sendUnified(clinic, item.patient, message, {
                    channel: rule.channel as any,
                    source: triggerDef.id,
                    ruleId: rule.id,
                    refId: item.refId,
                    type: item.type,
                    replyMarkup: item.replyMarkup,
                });

                // Eski maydonni moslik uchun yangilaymiz
                if (triggerDef.id === 'before_appointment') {
                    await prisma.appointment
                        .update({ where: { id: item.refId }, data: { reminderSent: true } })
                        .catch(() => { });
                }
                // Nazorat eslatmasi ketdi — yozuv 'reminded' bo'ladi: resepshn
                // ro'yxatida "eslatma yuborildi" deb ko'rinadi va qayta ketmaydi
                if (triggerDef.id === 'recall_due') {
                    await prisma.recall
                        .update({ where: { id: item.refId }, data: { status: 'reminded', remindedAt: new Date() } })
                        .catch(() => { });
                }
            } catch (err: any) {
                console.error(`❌ [${triggerDef.id}] yuborishda xatolik (rule ${rule.id}):`, err);
                noteAutomationSkip(rule, `Xabar yuborishda xato: ${err?.message || err}`);
            }
        }
    }
}

/**
 * Avtomatik xabar nega ketmaganini yozib qo'yadi (kuniga bitta qator, soni bilan).
 * Ilgari bu sabablar faqat console'da qolardi: klinika "eslatma ketmayapti" desa,
 * qoida xato bergani yoki shabloni yo'qolgani hech qayerdan ko'rinmasdi.
 * Yuborilgan-u yetib bormagan xabarlar bu yerda emas — ular TelegramLog'da.
 */
function noteAutomationSkip(rule: any, reason: string) {
    void diag.recordDaily({ clinicId: rule.clinicId, kind: 'automation_skip', subject: rule.id, message: reason });
}

/** Har 10 daqiqada barcha triggerlarni tekshiradi */
async function runAutomationEngine() {
    for (const triggerDef of TRIGGERS) {
        try {
            await runTrigger(triggerDef);
        } catch (err) {
            console.error(`❌ Avtomatika dvigateli xatosi (${triggerDef.id}):`, err);
        }
    }
}

/**
 * Helper function: Send appointment reminders 24 hours in advance
 */
/**
 * Helper to process SMS templates with dynamic variables
 */
function processTemplate(template: string, data: { [key: string]: any }) {
    let result = template;
    const placeholders: { [key: string]: string } = {
        // Yangi (Xabarlar moduli) o'zgaruvchilar
        '{bemor_ismi}': data.firstName || data.patientName || '',
        '{bemor_familyasi}': data.lastName || '',
        '{sana}': data.date || '',
        '{vaqt}': data.time || '',
        '{klinika_nomi}': data.clinicName || '',
        '{shifokor_ismi}': data.doctorName || '',
        '{qarz}': data.amount !== undefined ? Number(data.amount).toLocaleString() : '',
        '{sabab}': data.reason || '',
        '{tashrif}': data.visitKind || "nazorat ko'rigi",
        // Eski tokenlar (moslik uchun)
        '{BEMOR}': data.patientName || '',
        '{VAQT}': data.time || '',
        '{SANA}': data.date || '',
        '{MIQDOR}': data.amount !== undefined ? Number(data.amount).toLocaleString() : '',
        '{KLINIKA}': data.clinicName || '',
        '{DOKTOR}': data.doctorName || ''
    };

    Object.keys(placeholders).forEach(key => {
        result = result.split(key).join(placeholders[key]);
    });
    return result;
}

async function sendAppointmentReminders(clinicId?: string, customMessage?: string) {
    try {
        console.log(`🔔 Running appointment reminder job${clinicId ? ` for clinic ${clinicId}` : ''}...`);

        // Get tomorrow's date in YYYY-MM-DD format (database standard)
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        const tomorrowFormatted = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;

        console.log(`Checking appointments for date: ${tomorrowFormatted}`);

        // Find all appointments for tomorrow with confirmed/pending status
        const whereClause: any = {
            date: tomorrowFormatted,
            status: { in: ['Confirmed', 'Pending'] }
        };

        if (clinicId) {
            whereClause.patient = { clinicId: clinicId };
        }

        const appointments = await prisma.appointment.findMany({
            where: whereClause,
            include: {
                patient: {
                    include: {
                        clinic: true
                    }
                },
                doctor: true
            }
        });

        console.log(`Found ${appointments.length} appointments for tomorrow.`);

        let sentCount = 0;
        let withTelegramCount = 0;

        for (const appointment of appointments) {
            const clinic = appointment.patient.clinic as any;
            const doctorName = `${appointment.doctor.firstName} ${appointment.doctor.lastName}`;
            
            let message = '';
            if (customMessage) {
                message = processTemplate(customMessage, {
                    patientName: `${appointment.patient.firstName} ${appointment.patient.lastName}`,
                    time: appointment.time,
                    date: appointment.date,
                    clinicName: clinic.name,
                    doctorName: doctorName
                });
            } else {
                message = `🔔 Eslatma!\n\nHurmatli ${appointment.patient.firstName}, sizning ertaga ${appointment.date} kuni soat ${appointment.time} da ${doctorName} qabuliga yozilganingizni eslatamiz.\n\nIltimos, kechikmasdan keling!`;
            }

            try {
                await sendUnified(clinic, appointment.patient, message, { channel: 'auto', source: 'bulk', refId: appointment.id, type: 'Reminder' });

                // Mark as reminded
                await prisma.appointment.update({
                    where: { id: appointment.id },
                    data: { reminderSent: true }
                });

                sentCount++;
                if (clinic.botToken && appointment.patient.telegramChatId) withTelegramCount++;
            } catch (e) {
                console.error(`Failed to notify ${appointment.patient.firstName}:`, e);
            }
        }

        console.log(`🔔 Appointment reminder job completed. Sent ${sentCount} reminders.`);
        return {
            date: tomorrowFormatted,
            found: appointments.length,
            withTelegram: withTelegramCount,
            sent: sentCount
        };
    } catch (error) {
        console.error('❌ Appointment reminder job error:', error);
        return { date: '', found: 0, withTelegram: 0, sent: 0, error: error };
    }
}

console.log('✅ Automated reminder cron jobs initialized');

// Barcha avtomatika qoidalari bitta dvigatelda - har 10 daqiqada.
// Har bir trigger o'z yuborish oynasini va takrorlanmaslik kalitini o'zi
// belgilaydi (./triggers.ts), shuning uchun alohida cron kerak emas.
cron.schedule('*/10 * * * *', () => {
    runAutomationEngine();
}, {
    timezone: "Asia/Tashkent"
});

// Rahbarga kunlik hisobot — har klinika o'zi tanlagan vaqtda (Sozlamalar → Klinika).
// Har daqiqada shu daqiqaga to'g'ri kelgan klinikalar olinadi.
cron.schedule('* * * * *', () => {
    const now = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    sendDailyClinicReports(now);
}, {
    timezone: "Asia/Tashkent"
});

// Doctor Morning Schedules - Every day at 8:00 AM
// DHP navbati: ulangan klinikalar uchun har daqiqa. Ulanmagan klinikalarda
// navbat bo'sh — bitta select bilan tugaydi.
cron.schedule('* * * * *', () => {
    dhp.processAll().catch((e: any) => console.error('[DHP] cron xatolik:', e?.message || e));
}, { timezone: 'Asia/Tashkent' });

cron.schedule('0 8 * * *', () => {
    console.log('⏰ Cron: Doctor morning schedule job triggered');
    botManager.sendDoctorMorningSchedules();
}, {
    timezone: "Asia/Tashkent"
});

// ─── Qo'ng'iroqqa tushadigan kunlik tekshiruvlar ─────────────────────────────
//
// Bu yerdagi uchta hodisa hech qanday tugmadan kelib chiqmaydi: ular vaqt
// o'tgani uchun paydo bo'ladi. Shuning uchun ularni faqat cron topa oladi.

/**
 * Kassaga yozilmay qolgan qabullar.
 *
 * Kun davomida bu normal holat — bemor hali kursida. Muammo kun tugaganda
 * paydo bo'ladi, shuning uchun kuniga bir marta, ish tugagach tekshiriladi.
 * Hisob Dashboarddagi "Olinmagan pul" bilan bir xil mantiqda: qabul tugagan,
 * kassada yozuvi yo'q va shifokor uni kassaga ham uzatmagan.
 */
async function notifyUncollectedMoney(date: string) {
    try {
        const clinics = await prisma.clinic.findMany({
            where: { status: 'Active' },
            select: { id: true },
        });
        for (const clinic of clinics) {
            const appts = await prisma.appointment.findMany({
                where: {
                    clinicId: clinic.id,
                    date,
                    status: { in: ['Completed', 'Checked-In'] },
                    sentToCashierAt: null,
                },
                select: { doctorId: true, patientId: true, patientName: true },
            });
            if (!appts.length) continue;

            // Kassada yozuvi bor qabul bu ro'yxatga kirmaydi — statusi qanday
            // bo'lishidan qat'i nazar: yozuv bor ekan, pul ko'rinib turibdi.
            // Tashrif kuni bo'yicha (forDate): qarz boshqa kuni to'langan bo'lsa ham yozuv bor.
            // Avans depoziti tashrif to'lovi emas — u qabulni "yozilgan" qilmaydi.
            const txs = (await prisma.transaction.findMany({
                where: { clinicId: clinic.id, OR: [{ forDate: date }, { forDate: null, date: { startsWith: date } }] },
                select: { patientId: true, patientName: true, service: true },
            })).filter((t: any) => String(t.service || '').trim().toLowerCase() !== 'avans');
            const recordedIds = new Set(txs.map((t: any) => t.patientId).filter(Boolean));
            const recordedNames = new Set(txs.map((t: any) => t.patientName));

            const byDoctor = new Map<string, string[]>();
            for (const a of appts) {
                if (a.patientId && recordedIds.has(a.patientId)) continue;
                if (!a.patientId && recordedNames.has(a.patientName)) continue;
                const key = a.doctorId || '';
                byDoctor.set(key, [...(byDoctor.get(key) || []), a.patientName]);
            }
            for (const [doctorId, names] of byDoctor) {
                await notif.moneyUncollected({ clinicId: clinic.id, date, doctorId: doctorId || null, names });
            }
        }
    } catch (e: any) {
        console.error('[notif] olinmagan pul tekshiruvi:', e?.message || e);
    }
}

/** Muddati kelgan nazoratlar — resepshn bugun qo'ng'iroq qilishi kerak. */
async function notifyRecallsDue(date: string) {
    try {
        const due = await prisma.recall.findMany({
            where: { dueDate: { lte: date }, status: { in: ['planned', 'reminded'] } },
            include: { patient: { select: { firstName: true, lastName: true } } },
            take: 300,
        });
        for (const r of due as any[]) {
            await notif.recallDue({
                id: r.id,
                clinicId: r.clinicId,
                patientId: r.patientId,
                patientName: r.patient ? `${r.patient.lastName} ${r.patient.firstName}` : 'Bemor',
                dueDate: r.dueDate,
                reason: r.reason,
            });
        }
    } catch (e: any) {
        console.error('[notif] nazorat tekshiruvi:', e?.message || e);
    }
}

/**
 * Obuna muddati. refId da tugash sanasi bor: muddat uzaytirilsa yangi sana
 * uchun yangi xabar keladi, uzaytirilmasa kuniga takror yozilmaydi.
 */
async function notifySubscriptionExpiry(date: string) {
    try {
        const soon = new Date(date);
        soon.setDate(soon.getDate() + 7);
        const limit = soon.toISOString().slice(0, 10);
        const clinics = await prisma.clinic.findMany({
            where: { status: 'Active', expiryDate: { lte: limit } },
            select: { id: true, expiryDate: true },
        });
        for (const c of clinics) {
            const daysLeft = Math.round(
                (new Date(c.expiryDate).getTime() - new Date(date).getTime()) / (24 * 60 * 60 * 1000)
            );
            await notif.subscriptionExpiring({ id: c.id, expiryDate: c.expiryDate, daysLeft });
        }
    } catch (e: any) {
        console.error('[notif] obuna tekshiruvi:', e?.message || e);
    }
}

// Ertalab 9:00 — kun boshlanishida nima qilish kerakligi ko'rinib tursin.
cron.schedule('0 9 * * *', () => {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Tashkent' });
    notifyRecallsDue(today);
    notifySubscriptionExpiry(today);
    notif.prune();
    pruneAuditLog();
    diag.prune();
    support.identity.pruneLinks();
    support.tickets.prune();
}, { timezone: 'Asia/Tashkent' });

// Kechqurun 20:00 — ish tugagach, lekin odamlar hali ishdaligida.
cron.schedule('0 20 * * *', () => {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Tashkent' });
    notifyUncollectedMoney(today);
}, { timezone: 'Asia/Tashkent' });


/**
 * Klinika rahbariga bitta kunlik hisobot (22:00). Ilgari 21:00 da AI xulosa,
 * 22:00 da "KUNLIK HISOBOT" — ikki xabar, raqamlari takrorlanardi. Endi
 * bittasi: qabullar, kassa, filiallar, shifokorlar, nazorat, ogohlantirish va
 * AI maslahati (backend/botReports.ts). Bo'sh kun (dam olish) — xabar yo'q.
 */
const { buildDailyReport, reportDayOffset } = require('./botReports');

/**
 * @param time "HH:MM" — faqat shu vaqtni tanlagan klinikalar (cron). Berilmasa —
 *   hisobot yoqilgan barcha klinikalar (qo'lda sinash endpointlari).
 */
async function sendDailyClinicReports(time?: string) {
    try {
        const clinics = await prisma.clinic.findMany({
            where: {
                telegramChatId: { not: null },
                botToken: { not: null },
                status: 'Active',
                dailyReportEnabled: true,
                ...(time ? { dailyReportTime: time } : {})
            },
            select: { id: true, name: true, adminName: true, telegramChatId: true, dailyReportTime: true }
        });
        if (!clinics.length) return;

        console.log(`📊 Daily report job${time ? ` (${time})` : ''}: ${clinics.length} clinics`);

        for (const clinic of clinics) {
            try {
                const offset = reportDayOffset(clinic.dailyReportTime || '22:00');
                const message = await buildDailyReport(clinic, offset);
                if (!message) continue;
                await botManager.notifyClinicUser(
                    clinic.id, clinic.telegramChatId!, message, undefined, 'DailyReport',
                    { inline_keyboard: [[{ text: '📊 Batafsil hisobot', callback_data: offset ? 'rp:d1:sum:' : 'rp:d0:sum:' }]] },
                    { source: 'report' },
                    { parseMode: 'HTML' }
                );
                console.log(`✅ Daily report sent to ${clinic.name} (${clinic.adminName})`);
            } catch (err) {
                console.error(`Failed to send daily report to clinic ${clinic.id}:`, err);
            }
        }

    } catch (error) {
        console.error('❌ Daily clinic report job error:', error);
    }
}

// ============================================
// BATCH NOTIFICATION ENDPOINTS
// ============================================

// Batch: Send reminders for tomorrow's appointments
app.post('/api/batch/remind-appointments', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('calendar', 'remind'), "eslatma yuborish"))) return;
        const { clinicId, message } = req.body;
        console.log(`🔔 Manual trigger: Sending appointment reminders for clinic ${clinicId || 'ALL'}...`);

        const result = await sendAppointmentReminders(clinicId, message);

        res.json({
            success: true,
            count: result.sent,
            message: `${result.date} sanasi uchun ${result.found} ta qabul topildi. ${result.sent} ta xabar yuborildi.`
        });
    } catch (error: any) {
        console.error('Batch appointment reminder error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Batch: Send debt reminders
// Batch: Send debt reminders
// Batch: Send debt reminders
app.post('/api/batch/remind-debts', authenticateToken, async (req, res) => {
    try {
        if (!(await allow(req, res, p => p.flag('patients', 'message'), "bemorga xabar yuborish"))) return;
        const { clinicId, debtors } = req.body; // Accept debtors list from frontend

        if (!clinicId) {
            return res.status(400).json({ error: 'clinicId is required' });
        }

        console.log(`💰 Manual trigger: Sending debt reminders for clinic ${clinicId}...`);

        let debtorList = debtors;

        // Fallback: If no debtors provided, try to find them in DB (legacy behavior)
        if (!debtorList || debtorList.length === 0) {
            console.log('⚠️ No debtors provided from frontend, falling back to DB query...');
            // DEBUG: Check all transactions first
            const allTransactions = await prisma.transaction.findMany({
                where: { clinicId: clinicId as string },
                select: { patientName: true, status: true, amount: true }
            });
            console.log(`📊 DEBUG: Total transactions for clinic: ${allTransactions.length}`);

            // 1. Find all pending (unpaid) transactions for this clinic
            const overdueTransactions = await prisma.transaction.findMany({
                where: {
                    clinicId: clinicId as string,
                    status: 'Pending'
                },
                select: { patientName: true, amount: true }
            });

            // Group by name
            const debtorMap = new Map();
            overdueTransactions.forEach((t: any) => {
                const existing = debtorMap.get(t.patientName);
                if (existing) {
                    existing.amount += t.amount;
                } else {
                    debtorMap.set(t.patientName, { name: t.patientName, amount: t.amount });
                }
            });
            debtorList = Array.from(debtorMap.values());
        }

        if (debtorList.length === 0) {
            console.log(`📊 DEBUG: No debtors found.`);
            return res.json({ success: true, count: 0, message: 'Qarzdorliklar topilmadi' });
        }

        console.log(`Found ${debtorList.length} debtors to process.`);

        // Fetch all patients with Telegram for this clinic (for in-memory matching)
        const patients = await prisma.patient.findMany({
            where: {
                clinicId: clinicId as string
            }
        });

        console.log(`Loaded ${patients.length} patients for matching.`);

        let sentCount = 0;
        let foundPatientsCount = 0;
        const details: string[] = [];

        // Match and send
        for (const debtor of debtorList) {
            const name = debtor.name;
            const amount = debtor.amount;
            const cleanName = name.toLowerCase().trim();

            // Find patient in memory
            const patient = patients.find((p: any) => {
                const pFirst = p.firstName.toLowerCase();
                const pLast = p.lastName.toLowerCase();
                const pFull1 = `${pFirst} ${pLast}`;
                const pFull2 = `${pLast} ${pFirst}`;

                return pFull1.includes(cleanName) || pFull2.includes(cleanName) ||
                    (cleanName.includes(pFirst) && cleanName.includes(pLast));
            });

            if (patient) {
                // Determine if we can send a notification to this patient
                const fullClinic = await prisma.clinic.findUnique({where: {id: clinicId}}) as any;
                if(!fullClinic) continue;
                
                foundPatientsCount++;

                let messageText = '';
                const template = req.body.message;

                if (template) {
                    messageText = processTemplate(template, {
                        patientName: `${patient.lastName} ${patient.firstName}`,
                        amount: amount,
                        clinicName: fullClinic?.name || 'Denta CRM'
                    });
                } else {
                    messageText = `💰 Hurmatli ${patient.firstName}, sizning klinikada ${amount.toLocaleString()} UZS miqdorida to'lanmagan qarzingiz mavjud.\n\nIltimos, to'lovni amalga oshiring.`;
                }

                try {
                    await sendUnified(fullClinic, patient, messageText, { channel: 'auto', source: 'debt', type: 'DebtReminder' });
                    sentCount++;
                    details.push(`Sent: ${patient.firstName} ${patient.lastName}`);
                } catch (e) {
                    console.error(`Failed to send to ${patient.firstName}:`, e);
                    details.push(`Failed: ${patient.firstName} ${patient.lastName}`);
                }
            } else {
                console.log(`⚠️ Could not find patient record for debtor name: "${name}"`);
                details.push(`Not found: ${name}`);
            }
        }

        res.json({
            success: true,
            count: sentCount,
            foundDebtors: debtorList.length,
            foundPatients: foundPatientsCount,
            message: `${debtorList.length} ta qarzdor ro'yxatda. ${foundPatientsCount} ta bemor bazadan aniqlandi. ${sentCount} ta xabar yuborildi.`
        });
    } catch (error: any) {
        console.error('Batch debt reminder error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ============================================
// DEBUG ENDPOINT
// ============================================

// /api/debug/transactions olib tashlandi (2026-12-15): hech qayerda ishlatilmasdi, rol va filial
// tekshirmasdan barcha qarzlarni ism va summa bilan qaytarardi.

// ============================================
// TEST ENDPOINTS (for manual testing)
// ============================================

app.post('/api/test/send-birthday-reminders', authenticateToken, async (req, res) => {
    try {
        await runTrigger(getTrigger('birthday'), true);
        res.json({ success: true, message: 'Birthday rules processed' });
    } catch (error: any) {
        res.status(500).json({ error: error.message });
    }
});

app.post('/api/test/send-appointment-reminders', authenticateToken, async (req, res) => {
    try {
        await sendAppointmentReminders();
        res.json({ success: true, message: 'Appointment reminders sent' });
    } catch (error: any) {
        res.status(500).json({ error: error.message });
    }
});

app.post('/api/test/process-before-appointment-rules', authenticateToken, async (req, res) => {
    try {
        await runTrigger(getTrigger('before_appointment'), true);
        res.json({ success: true, message: 'Before-appointment rules processed' });
    } catch (error: any) {
        res.status(500).json({ error: error.message });
    }
});

app.post('/api/test/send-noshow-followups', authenticateToken, async (req, res) => {
    try {
        await runTrigger(getTrigger('no_show'), true);
        res.json({ success: true, message: 'No-show rules processed' });
    } catch (error: any) {
        res.status(500).json({ error: error.message });
    }
});

app.post('/api/test/send-daily-reports', authenticateToken, async (req, res) => {
    try {
        await sendDailyClinicReports();
        res.json({ success: true, message: 'Daily reports triggered' });
    } catch (error: any) {
        res.status(500).json({ error: error.message });
    }
});

app.post('/api/test/send-doctor-schedules', authenticateToken, async (req, res) => {
    try {
        await botManager.sendDoctorMorningSchedules();
        res.json({ success: true, message: 'Doctor morning schedules sent' });
    } catch (error: any) {
        res.status(500).json({ error: error.message });
    }
});
// ============================================
// ─── Sotuvchilar vazifalari (superadmin uchun) ───────────────────────────────
// Sotuvchi klinikalardan eshitgan so'rov/xatoni yozadi: matn va rasmlar.
// Ikki mahsulotga ajratiladi — Denta7 (bulut) va DentaLocal (oflayn).
// Superadmin hammasini ko'radi va holatini o'zgartiradi; sotuvchi faqat o'zinikini.
const DEV_TASK_PRODUCTS = ['denta7', 'dentalocal'];
const DEV_TASK_STATUSES = ['New', 'InProgress', 'Done'];
const DEV_TASK_TEXT_MAX = 4000;
const DEV_TASK_CLINIC_MAX = 120;
const DEV_TASK_PHOTOS_MAX = 6;
const DEV_TASK_PHOTO_BYTES = 8 * 1024 * 1024;
const DEV_TASK_PHOTO_URL = /^https:\/\/res\.cloudinary\.com\/[^\s"'<>]{1,400}$/;

const devTaskPhotoUpload = multer({
    storage: new CloudinaryStorage({
        cloudinary,
        params: async () => ({
            folder: 'denta7/dev-tasks',
            allowed_formats: ['jpg', 'jpeg', 'png', 'webp'],
            public_id: `${Date.now()}-${Math.round(Math.random() * 1E9)}`,
        }),
    }),
    limits: { fileSize: DEV_TASK_PHOTO_BYTES },
});

const parseDevTaskPhotos = (raw: unknown): string[] => {
    try {
        const list = JSON.parse(String(raw || '[]'));
        return Array.isArray(list) ? list.filter((u: unknown) => typeof u === 'string') : [];
    } catch { return []; }
};
const devTaskOut = (row: any) => ({ ...row, photos: parseDevTaskPhotos(row.photos) });
const isDevTaskOwner = (user: any, row: any) => user?.role === 'SALES_AGENT' && !!row.authorId && row.authorId === user.salesAgentId;

app.post('/api/dev-tasks/photo', authenticateToken, requireRole('SUPER_ADMIN', 'SALES_AGENT'), (req, res) => {
    devTaskPhotoUpload.single('photo')(req, res, (err: any) => {
        if (err) {
            const tooBig = err?.code === 'LIMIT_FILE_SIZE';
            console.error('Vazifa rasmini yuklashda xatolik:', err?.message || err);
            return res.status(400).json({ error: tooBig ? 'Rasm juda katta (8 MB dan oshmasin)' : "Rasmni yuklab bo'lmadi" });
        }
        const url = (req as any).file?.path;
        if (!url) return res.status(400).json({ error: 'Rasm tanlanmagan' });
        res.json({ url });
    });
});

app.get('/api/dev-tasks', authenticateToken, requireRole('SUPER_ADMIN', 'SALES_AGENT'), async (req, res) => {
    try {
        const user = (req as any).user;
        const where: any = {};
        if (user.role === 'SALES_AGENT') where.authorId = user.salesAgentId || '__none__';
        const rows = await (prisma as any).devTask.findMany({ where, orderBy: { createdAt: 'desc' }, take: 500 });
        res.json(rows.map(devTaskOut));
    } catch (error: any) {
        console.error('Vazifalarni o\'qishda xatolik:', error?.message || error);
        res.status(500).json({ error: "Vazifalarni yuklab bo'lmadi" });
    }
});

app.post('/api/dev-tasks', authenticateToken, requireRole('SUPER_ADMIN', 'SALES_AGENT'), async (req, res) => {
    try {
        const user = (req as any).user;
        const { product, text, clinicName, photos } = req.body || {};
        if (!DEV_TASK_PRODUCTS.includes(product)) return res.status(400).json({ error: 'Mahsulotni tanlang: Denta7 yoki DentaLocal' });
        const body = String(text || '').trim();
        if (!body) return res.status(400).json({ error: 'Vazifa matnini yozing' });
        if (body.length > DEV_TASK_TEXT_MAX) return res.status(400).json({ error: `Matn ${DEV_TASK_TEXT_MAX} belgidan oshmasin` });
        const clinic = String(clinicName || '').trim().slice(0, DEV_TASK_CLINIC_MAX) || null;
        const list = Array.isArray(photos) ? photos : [];
        if (list.length > DEV_TASK_PHOTOS_MAX) return res.status(400).json({ error: `Ko'pi bilan ${DEV_TASK_PHOTOS_MAX} ta rasm` });
        if (!list.every((u: unknown) => typeof u === 'string' && DEV_TASK_PHOTO_URL.test(u))) {
            return res.status(400).json({ error: "Rasm manzili noto'g'ri" });
        }
        const row = await (prisma as any).devTask.create({
            data: {
                product,
                text: body,
                clinicName: clinic,
                photos: JSON.stringify(list),
                authorId: user.role === 'SALES_AGENT' ? (user.salesAgentId || null) : null,
                authorName: String(user.name || (user.role === 'SUPER_ADMIN' ? 'Superadmin' : 'Sotuvchi')).slice(0, 120),
            },
        });
        res.json(devTaskOut(row));
    } catch (error: any) {
        console.error('Vazifa yaratishda xatolik:', error?.message || error);
        res.status(500).json({ error: "Vazifani saqlab bo'lmadi" });
    }
});

app.put('/api/dev-tasks/:id', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
    try {
        const { status } = req.body || {};
        if (!DEV_TASK_STATUSES.includes(status)) return res.status(400).json({ error: "Holat noto'g'ri" });
        const exists = await (prisma as any).devTask.findUnique({ where: { id: req.params.id } });
        if (!exists) return res.status(404).json({ error: 'Vazifa topilmadi' });
        const row = await (prisma as any).devTask.update({ where: { id: req.params.id }, data: { status, updatedAt: new Date() } });
        res.json(devTaskOut(row));
    } catch (error: any) {
        console.error('Vazifa holatini o\'zgartirishda xatolik:', error?.message || error);
        res.status(500).json({ error: "Holatni o'zgartirib bo'lmadi" });
    }
});

app.delete('/api/dev-tasks/:id', authenticateToken, requireRole('SUPER_ADMIN', 'SALES_AGENT'), async (req, res) => {
    try {
        const user = (req as any).user;
        const row = await (prisma as any).devTask.findUnique({ where: { id: req.params.id } });
        if (!row) return res.status(404).json({ error: 'Vazifa topilmadi' });
        // Sotuvchi faqat o'zi yozgan va hali ishga olinmagan vazifani o'chira oladi
        if (user.role !== 'SUPER_ADMIN' && !(isDevTaskOwner(user, row) && row.status === 'New')) {
            return res.status(403).json({ error: "Bu vazifani o'chirib bo'lmaydi" });
        }
        await (prisma as any).devTask.delete({ where: { id: row.id } });
        res.json({ success: true });
    } catch (error: any) {
        console.error('Vazifani o\'chirishda xatolik:', error?.message || error);
        res.status(500).json({ error: "Vazifani o'chirib bo'lmadi" });
    }
});

// SALES AGENT & SUPER ADMIN ENDPOINTS
// ============================================

// Get own clinics (for sales agent)
app.get('/api/sales/clinics', authenticateToken, async (req, res) => {
    try {
        const user = (req as any).user;
        if (!user || user.role !== 'SALES_AGENT') {
            return res.status(403).json({ error: 'Ruxsat berilmadi' });
        }

        const clinics = await prisma.clinic.findMany({
            where: {
                salesAgentId: user.salesAgentId,
                status: { not: 'Deleted' }
            },
            include: { plan: true }
        });
        res.json(clinics);
    } catch (error: any) {
        res.status(500).json({ error: 'Klinikalarni yuklashda xatolik: ' + error.message });
    }
});

// Create new sales agent (Super Admin only)
app.post('/api/superadmin/sales', authenticateToken, async (req, res) => {
    try {
        const user = (req as any).user;
        if (!user || user.role !== 'SUPER_ADMIN') {
            return res.status(403).json({ error: 'Ruxsat berilmadi (Faqat Super Admin)' });
        }

        const { name, username, password, phone } = req.body;
        if (!name || !username || !password || !phone) {
            return res.status(400).json({ error: 'Barcha maydonlar to\'ldirilishi shart' });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password.trim(), salt);

        const agent = await prisma.salesAgent.create({
            data: {
                name,
                username: username.trim().toLowerCase(),
                password: hashedPassword,
                phone,
                status: 'Active'
            }
        });

        res.json({
            success: true,
            agent: {
                id: agent.id,
                name: agent.name,
                username: agent.username,
                phone: agent.phone
            }
        });
    } catch (error: any) {
        if (error.code === 'P2002') {
            return res.status(400).json({ error: 'Ushbu login band qilingan. Boshqasini tanlang.' });
        }
        res.status(500).json({ error: 'Sotuvchini yaratishda xatolik: ' + error.message });
    }
});

// List all sales agents and their stats (Super Admin only)
app.get('/api/superadmin/sales', authenticateToken, async (req, res) => {
    try {
        const user = (req as any).user;
        if (!user || user.role !== 'SUPER_ADMIN') {
            return res.status(403).json({ error: 'Ruxsat berilmadi' });
        }

        const agents = await prisma.salesAgent.findMany({
            include: {
                clinics: {
                    where: { status: { not: 'Deleted' } }
                }
            },
            orderBy: { createdAt: 'desc' }
        });

        const formatted = agents.map((a: any) => ({
            id: a.id,
            name: a.name,
            username: a.username,
            phone: a.phone,
            status: a.status,
            clinicCount: a.clinics.length,
            createdAt: a.createdAt
        }));

        res.json(formatted);
    } catch (error: any) {
        res.status(500).json({ error: 'Sotuvchilarni yuklashda xatolik: ' + error.message });
    }
});

// Sotuvchini chiqarish: lidlari boshqalarga bo'linadi, hisobi bloklanadi. O'chirilmaydi —
// ulagan klinikalari va sotuv tarixi unga bog'liq. { transferTo: string[], includeClosed }
app.post('/api/superadmin/sales/:id/deactivate', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
    try {
        const id = String(req.params.id);
        const agent = await prisma.salesAgent.findUnique({ where: { id } });
        if (!agent) return res.status(404).json({ error: 'Sotuvchi topilmadi' });

        const wanted: string[] = Array.isArray(req.body?.transferTo)
            ? [...new Set<string>(req.body.transferTo.filter((x: any) => typeof x === 'string' && x !== id))]
            : [];
        const active = await prisma.salesAgent.findMany({ where: { id: { in: wanted }, status: 'Active' }, select: { id: true } });
        if (active.length !== wanted.length) {
            return res.status(400).json({ error: "Tanlangan sotuvchilardan biri topilmadi yoki bloklangan" });
        }

        const rows: any[] = await prisma.$queryRawUnsafe(`SELECT "id","status" FROM "DemoRequest" ORDER BY "createdAt" DESC`);
        const plan = planLeadTransfer(await getLeadAssignments(), rows, id, wanted, req.body?.includeClosed === true);
        await setPlatformSetting(LEAD_ASSIGNMENTS_KEY, JSON.stringify(plan.assignments));
        // 'Inbox' statusida qolgan lid yangi sotuvchiga ko'rinmaydi
        if (wanted.length > 0) {
            for (const leadId of plan.movedIds) {
                await prisma.$executeRawUnsafe(
                    `UPDATE "DemoRequest" SET "status"='New',"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=$1 AND "status"='Inbox'`,
                    leadId
                );
            }
        }
        await prisma.salesAgent.update({ where: { id }, data: { status: 'Blocked' } });
        res.json({ success: true, moved: plan.movedIds.length });
    } catch (error: any) {
        res.status(500).json({ error: 'Sotuvchini chiqarishda xatolik: ' + error.message });
    }
});

app.post('/api/superadmin/sales/:id/activate', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
    try {
        await prisma.salesAgent.update({ where: { id: String(req.params.id) }, data: { status: 'Active' } });
        res.json({ success: true });
    } catch (error: any) {
        res.status(500).json({ error: 'Sotuvchini qaytarishda xatolik: ' + error.message });
    }
});

// ============================================
// AI ENDPOINTS
// ============================================

const { chatMeta, chatWithTools, isAiConfigured } = require('./aiService');
const { toolsForRole, runTool } = require('./ai/tools');
const { askSystemPrompt, chatSystemPrompt, replyLang } = require('./ai/prompts');
const {
    toolsForRequest, cachedTool, tryFastPath, invalidateToolCache, actionsForQuestion,
} = require('./ai/router');
const { clinicContext } = require('./ai/context');
const { applyGrounding, wrapToolResult, sanitizeText } = require('./ai/guard');
const { logAi, rateAiLog, aiUsageStats, negativeFeedback } = require('./ai/log');
const {
    getClinicKey, invalidateClinicKey, verifyClinicKey, isSupportedProvider, SUPPORTED_PROVIDERS,
} = require('./ai/keys');
const { transcribe, sttTargets } = require('./ai/speech');
const { clinicVocab } = require('./ai/context');
const {
    actionsForRole, isAction, previewAction, executeAction, storePending, takePending,
    PENDING_INSTRUCTION,
} = require('./ai/actions');

// Klinikalar O'zbekistonda — sana UTC+5 bo'yicha hisoblanadi. Server UTC'da
// ishlaydi, shuning uchun oddiy toISOString() kechqurun soat 19:00 dan keyin
// ertangi sanani beradi va "bugun nechta qabul bor?" savoli noto'g'ri javob oladi.

// Interfeys tili. Noma'lum qiymatda o'zbekchaga qaytadi — AI javobi ilova
// tilidan farq qilib qolmasligi uchun har bir AI endpointda ishlatiladi.
const reqLang = (req: any): 'uz' | 'ru' =>
    (req.query?.lang || req.body?.lang) === 'ru' ? 'ru' : 'uz';

const clinicToday = (): string =>
    new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().slice(0, 10);

/**
 * Ichki xatolarni foydalanuvchiga ko'rsatilmaydigan qiladi.
 *
 * Productionda ekranga xom Prisma xatosi chiqdi: sxema maydonlari, fayl
 * yo'llari va `select` obyektining to'liq nusxasi bilan. Foydalanuvchi
 * uchun bu ma'nosiz, tashqi ko'z uchun esa ortiqcha ma'lumot.
 *
 * O'z xabarlarimiz qisqa va o'zbekcha — ular o'zgarishsiz o'tadi. Ichki
 * xatolar naqsh bo'yicha ushlanadi va umumiy matnga almashtiriladi;
 * to'liq matn serverda loglanadi, ya'ni diagnostika uchun yo'qolmaydi.
 */
const INTERNAL_ERROR_RE =
    /prisma|invocation|Unknown (field|arg)|node_modules|ECONNREFUSED|ETIMEDOUT|PrismaClient|SyntaxError|TypeError/i;

const safeAiError = (e: any): string => {
    const msg = String(e?.message || '');
    if (!msg) return 'Javob tayyorlanmadi. Qayta urinib ko\'ring.';
    if (INTERNAL_ERROR_RE.test(msg) || msg.length > 300) {
        return 'Javobni tayyorlashda ichki xatolik yuz berdi. Qayta urinib ko\'ring.';
    }
    return msg;
};

/**
 * Tasdiq kutayotgan harakat uchun javob ohangini KAFOLATLAYDI.
 *
 * Promptda taqiqlangan so'zlar ro'yxati bor, lekin ro'yxat tugamaydi:
 * "yuborildi", "yozildi", "qo'shildi" taqiqlangach, model "kiritildi"
 * deb yozdi. Har safar yangi so'z qo'shish — yutqaziladigan poyga.
 *
 * O'rniga GRAMMATIK belgi ishlatiladi. O'zbek tilida majhul nisbatning
 * o'tgan zamoni deyarli har doim `-ildi` bilan tugaydi: yuborildi,
 * yozildi, kiritildi, qo'shildi, o'zgartirildi, bajarildi. Bu qo'shimcha
 * oddiy fe'llarda uchramaydi ("keldi", "bo'ldi" — `-ldi`, `-ildi` emas),
 * ya'ni tekshiruv aniq.
 *
 * Topilsa — javob kartadagi xulosadan qayta quriladi. Karta baribir
 * ekranda turadi, ya'ni ma'lumot yo'qolmaydi.
 *
 * Nega muhim: "qarz kiritildi" deb o'qigan odam ish bajarilgan deb
 * o'ylaydi va tasdiqlash tugmasini bosmaydi. Butun tasdiqlash mexanizmi
 * bitta so'z tufayli teskari natija beradi.
 */
const PAST_PASSIVE_RE = /\b\w+ildi\b/i;

const enforcePendingTone = (reply: string, preview: any): string => {
    if (!PAST_PASSIVE_RE.test(reply)) return reply;
    console.warn('[AI/ask] javob ohangi to\'g\'rilandi:', reply.slice(0, 80));

    // Tanlash kartasida "tasdiqlash" so'zi o'rinsiz — hali tanlanmagan.
    if (preview?.choices?.length) {
        return 'Bir nechta bemor mos keldi — quyidagidan tanlang.';
    }
    const summary = preview?.summary || preview?.title || 'Harakat';
    return `${summary} — tasdiqlashingizni kutmoqda.`;
};

/** Jurnal uchun foydalanuvchi identifikatori. */
const userKey = (u: any): string => u?.id || u?.username || u?.name || 'anon';

/**
 * Butun so'rovga ajratilgan eng katta vaqt — oxirgi kafolat.
 *
 * AI qatlamidagi AI_DEADLINE_MS (45s) dan biroz kattaroq: model chaqiruvi
 * o'z muddatida tugashi va tushunarli xato qaytarishi uchun joy qoldiriladi.
 * Bu chegara esa AI dan TASHQARIDAGI qotishlarni ushlaydi.
 */
const AI_REQUEST_TIMEOUT_MS = Number(process.env.AI_REQUEST_TIMEOUT_MS || 55_000);

// AI holati — konfiguratsiya tekshiruvi
app.get('/api/ai/status', authenticateToken, async (req: any, res: any) => {
    const { aiStatus } = require('./aiService');
    // Zanjir klinikaga qarab farq qiladi — o'z kaliti bo'lsa u birinchi turadi.
    res.json({ success: true, ...aiStatus(await getClinicKey(getScopedClinicId(req))) });
});

// ─── Umumiy savol-javob mantiqi ──────────────────────────────────────────────
//
// /ai/ask va /ai/ask/stream AYNAN bir xil ishlashi shart. Ilgari bunday
// juftliklar vaqt o'tib bir-biridan uzoqlashardi: yangi himoya bittasiga
// qo'shilib, ikkinchisida unutilardi. Shuning uchun butun mantiq shu yagona
// funksiyada, endpointlar esa faqat natijani qanday uzatishda farq qiladi.

interface AskOutcome {
    reply: string;
    sources: string[];
    /** Tasdiqlash kutayotgan harakat, bo'lsa. */
    action: { id: string; name: string; preview: any } | null;
    logId: string | null;
}

/**
 * So'rov qaysi bosqichda ekanini kuzatib boradi.
 *
 * Kerak, chunki "javob kelmadi" degan xabar sababni ko'rsatmaydi: so'rov
 * bazada ham, model chaqiruvida ham, tool bajarilishida ham qotishi mumkin
 * va ularning davosi butunlay boshqacha. Muddat tugaganda xato matniga
 * OXIRGI bosqich qo'shiladi — shunda foydalanuvchi yuborgan bitta
 * skrinshot ham diagnostika uchun yetarli bo'ladi.
 */
interface AskProgress { stage: string; }

/**
 * Ilovadan foydalanish haqidagi savolga mos maqolalar — system prompt'ga
 * qo'shiladigan blok. Bilim bazasi yordam boti bilan umumiy (support/kb.ts),
 * ya'ni Telegram'da va ilova ichida javob bir xil manbadan chiqadi.
 * Maqola topilmasa model taxmin qilmasligi ochiq aytiladi.
 */
const helpArticlesFor = async (question: string, role: string, lang: 'uz' | 'ru'): Promise<string> => {
    try {
        const found = await support.kb.search(question, role, 3);
        if (!found.length) {
            return '\n\nILOVADAN FOYDALANISH: bu savol bo\'yicha qo\'llanma topilmadi. Bo\'lim va tugma nomlarini ' +
                'taxmin qilma — bilmasligingni ayt va yuqoridagi «Yordam» tugmasi orqali yordam xizmatiga yozishni tavsiya qil.';
        }
        const body = found
            // Matn operator javobidan yasalgan bo'lishi mumkin: ko'rsatma sifatida o'qilmasligi uchun tozalanadi
            .map((a: any) => sanitizeText(`### ${lang === 'ru' ? a.titleRu : a.titleUz}\n${lang === 'ru' ? a.bodyRu : a.bodyUz}`))
            .join('\n\n');
        return '\n\nILOVADAN FOYDALANISH BO\'YICHA QO\'LLANMA (savolga mos maqolalar). Javobni FAQAT shu matnga tayanib yoz; ' +
            'bo\'lim, tugma va maydon nomlarini aynan shundagidek ishlat, o\'zingdan qo\'shma. Mos kelmasa — bilmasligingni ' +
            'ayt va yuqoridagi «Yordam» tugmasini tavsiya qil.\n\n' + body;
    } catch (e: any) {
        console.warn('[AI/ask] qo\'llanma olinmadi:', e?.message);
        return '';
    }
};

const runAsk = async (
    req: any,
    onEvent?: (e: any) => void,
    progress: AskProgress = { stage: 'boshlandi' }
): Promise<AskOutcome> => {
    const t0 = Date.now();
    const user = req.user;
    const clinicId = getScopedClinicId(req) || '';
    const role = user?.role || 'CLINIC_ADMIN';
    const today = clinicToday();

    const raw = (req.body?.messages || []) as { role: string; content: string }[];

    // Faqat user/assistant qabul qilinadi. Mijoz yuborgan `system` roliga
    // ishonib bo'lmaydi: u orqali rol cheklovi va maxfiylik qoidalarini
    // chetlab o'tish mumkin edi. System prompt'ni faqat server belgilaydi.
    const history = raw
        .filter(m => m?.role === 'user' || m?.role === 'assistant')
        .slice(-10)
        .map(m => ({ role: m.role, content: String(m.content || '').slice(0, 4000) }));

    const question = [...history].reverse().find(m => m.role === 'user')?.content || '';
    const isFollowUp = history.filter(m => m.role === 'user').length > 1;

    // Javob tili SAVOLDAN olinadi, interfeys tilidan emas: ovoz bilan
    // so'ralganda diktovka tili interfeysdan mustaqil va klinika ruscha
    // interfeysda o'zbekcha savolga ruscha javob olardi. Noaniq bo'lsa
    // interfeys tili qoladi — batafsil: ai/prompts.ts -> replyLang
    const lang = replyLang(question, reqLang(req));

    const ctx = { clinicId, role, doctorId: user?.doctorId };
    // Klinikaning o'z kaliti (keshlangan). Bo'lsa — zanjirning boshida
    // turadi va platforma chegarasi umuman ishlatilmaydi.
    const clinicKey = await getClinicKey(clinicId);

    // Kesh orqali o'qish — bir xil tool + argument 60 soniya ichida bazaga
    // qayta bormaydi.
    const toolResults: any[] = [];
    const readTool = async (name: string, args: any) => {
        const { value } = await cachedTool(clinicId, role, name, args, () => runTool(name, args, ctx));
        return value;
    };

    // ── 1-qatlam: tez yo'l. Shabloniy savol modelni umuman talab qilmaydi.
    progress.stage = 'tez-yol';
    const fast = await tryFastPath(question, today, lang, readTool);
    if (fast) {
        const logId = await logAi({
            clinicId, userId: userKey(user), userName: user?.name, role,
            endpoint: 'ask', lang, question, reply: fast.reply,
            toolCalls: fast.sources.map((s: string) => ({ name: s })),
            latencyMs: Date.now() - t0, cached: true, groundingOk: true,
        });
        onEvent?.({ type: 'token', text: fast.reply });
        return { reply: fast.reply, sources: fast.sources, action: null, logId };
    }

    // ── 2-qatlam: yo'naltirish. Savol turiga qarab faqat kerakli tool'lar.
    const { tools: readTools, route } = toolsForRequest(role, question, isFollowUp);

    // Yozuvchi tool'lar faqat BUYRUQ berilganda qo'shiladi. Ularning ta'rifi
    // ~590 token va har so'rovga qo'shilsa, yo'naltirishdan olingan tejash
    // yo'qqa chiqadi (o'lchangan: tor savolda 1217 -> 1475 token).
    // Harakat tool'lari faqat buyruqda, va faqat SO'RALGANI. Ular ikkala
    // raundda ham yuboriladi, ya'ni hajmi ikki barobar hisoblanadi.
    //
    // DIQQAT: buyruq konteksti OXIRGI BIR NECHA gapdan olinadi, faqat
    // oxirgisidan emas. Sabab productionda ko'rindi:
    //
    //   1) "usmonovga 500 ming qarz yozib qo'y"   -> to'g'ri ishladi
    //   2) "usmonovga tish tozalash uchun 50 ming" -> "mos tool yo'q"
    //
    // Ikkinchi gapda FE'L umuman yo'q — u oldingi gapdan davom etyapti.
    // Tabiiy suhbatda odam fe'lni takrorlamaydi. Faqat oxirgi gapga
    // qarasak, davomiy buyruq har safar yo'qolardi.
    const actionContext = history
        .filter(m => m.role === 'user')
        .slice(-3)
        .map(m => m.content)
        .join(' ');

    // Harakat tool'lari deyarli HAR DOIM beriladi.
    //
    // Ilgari bu yerda kalit so'z darvozasi turardi: gapda "yoz", "yubor"
    // kabi fe'l bo'lmasa, AI ga bironta yozuvchi tool berilmasdi va u
    // "bunday imkoniyat yo'q" derdi. Bu tugamaydigan poyga edi —
    // foydalanuvchi har safar yangi shaklda gapiradi, biz esa har safar
    // yangi kalit so'z qo'shamiz. Tabiiy nutqni ro'yxat bilan qamrab
    // bo'lmaydi.
    //
    // Endi qaror MODELGA topshirilgan: u buyruqmi yoki savolmi ekanini
    // ro'yxatdan ancha yaxshi ajratadi. Kalit so'zlar faqat RO'YXATNI
    // QISQARTIRISH uchun qoldi (tokenni tejaydi), lekin hech qachon
    // "hech narsa" ga tushirmaydi.
    //
    // Yagona istisno — keng tahliliy va "qanday qilaman" savollari:
    // ular tabiatan buyruq emas va ularda 9 ta harakat ta'rifi ortiqcha
    // yuk bo'lardi.
    //
    // DIQQAT: `route.fallback` tekshiruvi MAJBURIY. Yo'naltirgich tanimagan
    // savolni ham 'keng' deb belgilaydi (u yerda barcha o'qish tool'lari
    // kerak). Faqat intent'ga qarasak, tanilmagan HAR QANDAY buyruq
    // harakatsiz qolardi — ya'ni olib tashlangan darvoza boshqa shaklda
    // qaytib kelardi. `fallback: true` "tanilmadi" degani, "keng savol"
    // degani emas.
    const aniqKeng = !route.fallback && (route.intent === 'keng' || route.intent === 'tizim');
    const actionTools = aniqKeng
        ? []
        : actionsForQuestion(role, actionContext, actionsForRole);
    const tools = [...readTools, ...actionTools];

    progress.stage = 'klinika-profili';
    const profile = await clinicContext(clinicId);

    // "Qanday qilaman" savoli (yo'nalish: tizim). Ilgari bu savolga model
    // ilovani ko'rmasdan, taxmin bilan javob berardi — unga mahsulot haqida
    // hech qanday matn berilmagan edi. Endi yordam botining bilim bazasidan
    // savolga mos maqolalar qo'shiladi (model chaqirilmaydi, so'zlar mosligi).
    const helpText = (!route.fallback && route.intent === 'tizim')
        ? await helpArticlesFor(question, role, lang)
        : '';

    let pendingAction: { id: string; name: string; preview: any } | null = null;

    const execute = async (name: string, args: any) => {
        // Yozuvchi tool BAJARILMAYDI — faqat ko'rib chiqiladi va saqlanadi.
        // Bajarish /api/ai/act orqali, foydalanuvchi tasdiqlagandan keyin.
        if (isAction(name)) {
            // Ko'rib chiqish yiqilsa, BUTUN javob yiqilmasligi kerak.
            // Productionda aynan shunday bo'ldi: bemor qidiruvidagi xato
            // to'g'ridan-to'g'ri foydalanuvchi ekraniga chiqdi. Tool
            // xatosi modelga oddiy natija sifatida qaytishi kerak — u
            // shunda aniqlashtirish so'raydi yoki boshqa yo'l tanlaydi.
            let p: any;
            try {
                p = await previewAction(name, args, ctx, today);
            } catch (err: any) {
                console.error(`[AI:action] ${name} ko'rib chiqishda xatolik:`, err?.message);
                return { xato: 'Bu harakatni tayyorlab bo\'lmadi. Ma\'lumotlarni tekshirib qayta ayting.' };
            }
            if (p.xato) return { xato: p.xato };
            const id = storePending(name, p.args, p.preview, {
                clinicId, userId: userKey(user), role,
            });
            pendingAction = { id, name, preview: p.preview };
            return {
                tasdiq_kutilmoqda: true,
                bajarildi: false,
                tavsif: p.preview.summary,
                // Ohang ATAYLAB qattiq belgilangan. Sinovda model
                // "Qarzdorlarga eslatma yuborildi" deb O'TGAN ZAMONDA javob
                // berdi — hech narsa yuborilmagan holda. Foydalanuvchi buni
                // o'qib, ish bajarilgan deb o'ylaydi va tasdiqlash tugmasini
                // bosmaydi. Ya'ni butun tasdiqlash mexanizmi bir jumla
                // tufayli teskari natija berardi.
                izoh: PENDING_INSTRUCTION,
            };
        }

        progress.stage = `tool:${name}`;
        const value = await readTool(name, args);
        toolResults.push(value);
        // <data> blokiga o'rash — bazadagi matn ko'rsatma bo'lib ketmasligi uchun.
        return wrapToolResult(value);
    };

    progress.stage = 'model';
    try {
        const { reply, toolCalls, meta } = await chatWithTools(
            [
                { role: 'system', content: askSystemPrompt(today, lang, profile, actionTools.map((t: any) => t.function.name)) + helpText },
                ...history,
            ],
            tools,
            execute,
            {
                label: `ask:${role}`,
                // Tor savolga ikki raund yetadi: birinchisida model tool
                // chaqiradi, ikkinchisida javob yozadi. Ikkinchi raundda
                // tool ta'riflari umuman yuborilmaydi (chatWithTools oxirgi
                // raundda ularni olib tashlaydi) — bu buyruq narxining
                // sezilarli qismini tejaydi.
                //
                // Keng savol istisno: unda model bir nechta manbadan
                // ketma-ket ma'lumot yig'ishi kerak.
                maxRounds: route.intent === 'keng' ? 4 : 2,
                maxTokens: 1200,
                onEvent,
                clinicKey,
            }
        );

        // ── Grounding: javobdagi yirik raqamlar ma'lumotdan kelib chiqadimi?
        //
        // HARAKAT KARTASI bo'lganda grounding O'TKAZIB YUBORILADI.
        //
        // Kartadagi raqamlar foydalanuvchining O'Z buyrug'idan keladi
        // ("12 000 so'm"), tool natijasidan emas. Grounding ularni tasdiqlay
        // olmasdi va butun gapni olib tashlardi — natijada foydalanuvchi
        // to'g'ri tayyorlangan karta YONIDA "Javobni ma'lumot bilan tasdiqlay
        // olmadim" degan matnni ko'rardi. Harakat aslida joyida edi, lekin
        // javob uni buzilgandek ko'rsatardi.
        //
        // Karta o'zi ishonchli manba: nima bo'lishi to'liq yozilgan va u
        // serverda tayyorlangan. Ohang esa enforcePendingTone bilan
        // kafolatlanadi.
        const paCard = pendingAction as { id: string; name: string; preview: any } | null;
        const { text, result } = paCard
            ? { text: reply, result: { ok: true, unknown: [], stripped: [] as string[], text: reply } }
            : applyGrounding(reply, toolResults, lang);
        if (!result.ok && result.stripped.length) {
            console.warn(`[AI/ask] tasdiqlanmagan raqam olib tashlandi: ${result.stripped.join(', ')}`);
        }

        const sources = toolCalls.map((t: any) => t.name);
        const logId = await logAi({
            clinicId, userId: userKey(user), userName: user?.name, role,
            endpoint: 'ask', lang, question, reply: text, toolCalls,
            provider: meta?.provider, model: meta?.model,
            tokensIn: meta?.tokensIn, tokensOut: meta?.tokensOut, rounds: meta?.rounds,
            latencyMs: Date.now() - t0,
            groundingOk: result.ok,
            groundingInfo: result.stripped.length ? `stripped: ${result.stripped.join(',')}` : null,
        });

        console.log(`[AI/ask] yo'nalish=${route.intent} tool=${tools.length} ta`);
        const pa = paCard;
        return {
            reply: pa ? enforcePendingTone(text, pa.preview) : text,
            sources, action: pa, logId,
        };
    } catch (e: any) {
        await logAi({
            clinicId, userId: userKey(user), userName: user?.name, role,
            endpoint: 'ask', lang, question, error: e?.message,
            latencyMs: Date.now() - t0,
        });
        throw e;
    }
};

/** Barcha AI endpointlari uchun umumiy kirish tekshiruvi. */
const guardAi = async (req: any, res: any, bucket: string, limit: number): Promise<boolean> => {
    // Klinikaning o'z kaliti bo'lsa, platformada kalit bo'lmasa ham AI ishlaydi.
    if (!isAiConfigured(await getClinicKey(getScopedClinicId(req)))) {
        res.status(503).json({ success: false, message: 'AI sozlanmagan: server .env da API kalit yo\'q.' });
        return false;
    }
    const user = req.user;
    const clinicId = getScopedClinicId(req);
    if (!clinicId && user?.role !== 'SUPER_ADMIN') {
        res.status(400).json({ success: false, message: 'clinicId aniqlanmadi.' });
        return false;
    }
    if (!aiRateLimit(`${bucket}:${userKey(user)}`, limit, 60 * 60 * 1000)) {
        res.status(429).json({ success: false, message: 'Soatlik so\'rovlar chegarasiga yetdingiz. Biroz kutib turing.' });
        return false;
    }
    if (!Array.isArray(req.body?.messages) || req.body.messages.length === 0) {
        res.status(400).json({ success: false, message: '`messages` massivi kerak.' });
        return false;
    }
    return true;
};

/**
 * POST /api/ai/ask
 * DB tool'lar orqali klinika ma'lumotlari haqida savol-javob.
 * Barcha rollar uchun — tool'lar roliga qarab filtrlanadi.
 */
app.post('/api/ai/ask', authenticateToken, async (req: any, res: any) => {
    try {
        if (!await guardAi(req, res, 'ask', 40)) return;
        // Oqimsiz yo'l ham bir xil kafolatga ega bo'lishi kerak — mijoz
        // oqim ishlamaganda shu yerga tushadi.
        const progress: any = { stage: 'boshlandi' };
        const out = await Promise.race([
            runAsk(req, undefined, progress),
            new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error(
                    `Javob belgilangan vaqtda tayyor bo'lmadi (bosqich: ${progress.stage}). `
                    + 'Qayta urinib ko\'ring.'
                )), AI_REQUEST_TIMEOUT_MS)
            ),
        ]);
        res.json({
            success: true,
            reply: out.reply,
            sources: out.sources,
            action: out.action,
            logId: out.logId,
        });
    } catch (e: any) {
        console.error('[AI/ask]', e.message);
        res.status(500).json({ success: false, message: safeAiError(e) });
    }
});

/**
 * POST /api/ai/ask/stream
 * Yuqoridagining aynan o'zi, lekin javob token-token uzatiladi.
 *
 * Nega SSE va EventSource emas: EventSource sarlavha qo'sha olmaydi, ya'ni
 * Authorization tokenini URL ga yozishga to'g'ri kelardi — u esa server
 * loglariga va brauzer tarixiga tushadi. Shuning uchun mijoz oddiy fetch
 * bilan o'qiydi.
 */
app.post('/api/ai/ask/stream', authenticateToken, async (req: any, res: any) => {
    if (!await guardAi(req, res, 'ask', 40)) return;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    // Nginx/Railway proksisi oqimni buferlab qo'ymasligi uchun.
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let closed = false;
    req.on('close', () => { closed = true; });

    const send = (payload: any) => {
        if (closed) return;
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    // Puls signali. Ikki vazifasi bor:
    //   1. Oraliqdagi proksi (Railway/Cloudflare) uzoq jim turgan ulanishni
    //      yopib qo'ymasligi va javobni buferlamasligi uchun bayt oqib turadi.
    //   2. Model uzoq o'ylayotganda UI o'tgan vaqtni ko'rsata oladi — jim
    //      spinner "ilova qotdi" degan taassurot beradi.
    // SSE izoh qatori (`:` bilan boshlanadi) mijoz tomonida hodisa sifatida
    // ko'rinmaydi, shuning uchun parsing mantig'iga tegmaydi.
    const heartbeat = setInterval(() => {
        if (!closed) res.write(': ping\n\n');
    }, 5000);

    try {
        // Umumiy qo'riqchi. AI qatlamining o'z muddati bor (AI_DEADLINE_MS),
        // lekin u FAQAT model chaqiruvini o'raydi. So'rov undan tashqarida
        // ham qotib qolishi mumkin: baza sekinlashsa, tool so'rovi osilib
        // qolsa. Productionda aynan shunday bo'ldi — foydalanuvchi 130
        // soniya kutdi va hech narsa kelmadi.
        //
        // Bu yerdagi chegara oxirgi kafolat: nima bo'lishidan qat'i nazar,
        // foydalanuvchi javob yoki tushunarli xato oladi.
        const progress: any = { stage: 'boshlandi' };
        const out = await Promise.race([
            runAsk(req, send, progress),
            new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error(
                    `Javob belgilangan vaqtda tayyor bo'lmadi (bosqich: ${progress.stage}). `
                    + 'Qayta urinib ko\'ring.'
                )), AI_REQUEST_TIMEOUT_MS)
            ),
        ]);
        send({
            type: 'done',
            reply: out.reply,
            sources: out.sources,
            action: out.action,
            logId: out.logId,
        });
    } catch (e: any) {
        console.error('[AI/ask/stream]', e.message);
        send({ type: 'error', message: safeAiError(e) });
    } finally {
        clearInterval(heartbeat);
        if (!closed) res.end();
    }
});

/**
 * POST /api/ai/act
 * Tasdiqlangan harakatni bajaradi.
 *
 * Mijozdan FAQAT id keladi. Argumentlar serverda, ko'rib chiqish paytida
 * saqlangan nusxadan olinadi — ya'ni bajariladigan narsa ekranda
 * ko'rsatilganining aynan o'zi bo'ladi.
 */
app.post('/api/ai/act', authenticateToken, async (req: any, res: any) => {
    try {
        const user = req.user;
        const clinicId = getScopedClinicId(req) || '';
        const { id } = req.body || {};
        if (!id) return res.status(400).json({ success: false, message: 'Tasdiqlash id si kerak.' });

        if (!aiRateLimit(`act:${userKey(user)}`, 30, 60 * 60 * 1000)) {
            return res.status(429).json({ success: false, message: 'Soatlik chegaraga yetdingiz.' });
        }

        const taken = takePending(String(id), { clinicId, userId: userKey(user) });
        if (taken.xato) return res.status(400).json({ success: false, message: taken.xato });

        const p = taken.pending;
        const t0 = Date.now();

        // ── Bemor tanlandi ──────────────────────────────────────────────
        //
        // Bir nechta bemor mos kelganda harakat bajarilmaydi: avval
        // foydalanuvchi kartadan kimni nazarda tutganini bosadi. Bu yerda
        // harakat AYNI o'sha argumentlar bilan, endi aniq bemor uchun
        // qayta tayyorlanadi va oddiy tasdiqlash kartasi qaytadi.
        //
        // Model bu almashinuvda umuman qatnashmaydi — ya'ni bitta to'liq
        // AI so'rovi tejaladi va "ikkinchisi" degan javobni tushunish
        // muammosi butunlay yo'qoladi.
        if (p.preview?.choices?.length) {
            const choiceId = String(req.body?.choiceId || '');
            // Tanlov bemor ham, xizmat ham bo'lishi mumkin. Tur argumentlarda
            // saqlanadi va u ham imzolangan — mijoz uni almashtira olmaydi.
            const kind: string = p.args?._choice?.kind || 'patient';
            const allowed: string[] = p.args?._choice?.ids || p.args?._candidates || [];
            if (!choiceId || !allowed.includes(choiceId)) {
                return res.status(400).json({
                    success: false,
                    message: kind === 'service' ? 'Xizmat tanlanmadi.' : 'Bemor tanlanmadi.',
                });
            }

            const ctx = { clinicId: p.clinicId, role: p.role, doctorId: user?.doctorId };
            const tanlov = kind === 'service'
                ? { _serviceId: choiceId, _choice: undefined }
                : { _patientId: choiceId, _candidates: undefined, _choice: undefined };
            const again = await previewAction(
                p.name,
                { ...p.args, ...tanlov },
                ctx,
                clinicToday()
            );
            if (again.xato) return res.json({ success: false, message: again.xato });

            const newId = storePending(p.name, again.args, again.preview!, {
                clinicId: p.clinicId, userId: userKey(user), role: p.role,
            });
            return res.json({
                success: true,
                action: { id: newId, name: p.name, preview: again.preview },
            });
        }

        // Ruxsatlar jadvali: xodim o'zi qila olmaydigan amalni AI orqali ham bajarib bo'lmaydi
        {
            const perm = await permsOf(req);
            const AI_PERMS: Record<string, (x: PermChecker) => boolean> = {
                send_reminder: x => x.flag('patients', 'message'),
                send_message: x => x.flag('patients', 'message'),
                book_appointment: x => x.can('calendar', 'appts', 'create'),
                update_lead_status: x => x.can('leads', 'leads', 'edit'),
                add_charge: x => x.flag('money', 'payCreate'),
                record_payment: x => x.flag('money', 'payCreate'),
                add_procedure: x => x.menu('patients'),
                add_cash: x => x.flag('finance', 'encash'),
            };
            const check = AI_PERMS[p.name];
            if (check && !check(perm)) {
                return res.json({ success: false, message: "Bu amal uchun ruxsatingiz yo'q (Xodimlar → Ruxsatlar)." });
            }
        }

        const result = await executeAction(
            p.name,
            p.args,
            { clinicId: p.clinicId, role: p.role, doctorId: user?.doctorId },
            {
                // Xabar yuborish server.ts dagi mavjud yagona kanalga topshiriladi:
                // Telegram/SMS tanlash va TelegramLog yozuvi
                // allaqachon o'sha yerda hal qilingan.
                sendToPatient: async (patientId: string, message: string) => {
                    try {
                        const patient = await prisma.patient.findFirst({
                            where: { id: patientId, clinicId: p.clinicId },
                            select: { id: true, firstName: true, lastName: true, phone: true, telegramChatId: true },
                        });
                        if (!patient) return { success: false, error: 'bemor topilmadi' };
                        const clinic = await prisma.clinic.findUnique({ where: { id: p.clinicId } });
                        if (!clinic) return { success: false, error: 'klinika topilmadi' };
                        return await sendUnified(clinic, patient, message, {
                            channel: 'auto', source: 'ai', type: 'Reminder',
                        });
                    } catch (err: any) {
                        return { success: false, error: err?.message || 'xato' };
                    }
                },
            }
        );

        invalidateToolCache(p.clinicId);

        await logAi({
            clinicId: p.clinicId, userId: userKey(user), userName: user?.name, role: p.role,
            endpoint: 'action', lang: reqLang(req),
            question: `${p.name}: ${p.preview?.summary || ''}`,
            reply: result.message,
            toolCalls: [{ name: p.name, args: p.args }],
            latencyMs: Date.now() - t0,
            error: result.ok ? null : result.message,
        });

        res.json({ success: result.ok, message: result.message, details: result.details });
    } catch (e: any) {
        console.error('[AI/act]', e.message);
        res.status(500).json({ success: false, message: safeAiError(e) });
    }
});

// ─── Klinikaning o'z AI kaliti ───────────────────────────────────────────────
//
// Naqsh SMS sozlamalaridan olingan (/api/clinics/:id/sms-settings): GET
// kalitni QAYTARMAYDI, faqat holatni; PUT esa saqlashdan oldin kalitni
// haqiqiy so'rov bilan tekshiradi.
//
// Kalitni qaytarmaslik muhim: u brauzerga yetib borsa, DevTools orqali
// ko'rinadi va boshqa joyda ishlatilishi mumkin. Klinikaga kalit yozilganini
// bilish yetarli, uni qayta o'qish shart emas.

app.get('/api/clinics/:id/ai-settings', authenticateToken, async (req: any, res: any) => {
    try {
        if (!canAccessClinic(req, req.params.id)) {
            return res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
        }
        const clinic = await prisma.clinic.findUnique({
            where: { id: req.params.id },
            select: { aiProvider: true, aiApiKey: true, aiKeyCheckedAt: true },
        }) as any;
        if (!clinic) return res.status(404).json({ error: 'Klinika topilmadi' });

        res.json({
            provider: clinic.aiProvider || '',
            hasKey: !!clinic.aiApiKey,
            // Oxirgi 4 belgi — klinika qaysi kalitni kiritganini taniy olsin.
            keyHint: clinic.aiApiKey ? `••••${String(clinic.aiApiKey).slice(-4)}` : '',
            checkedAt: clinic.aiKeyCheckedAt || null,
            providers: SUPPORTED_PROVIDERS,
        });
    } catch (error: any) {
        res.status(500).json({ error: 'AI sozlamalarini olishda xatolik' });
    }
});

app.put('/api/clinics/:id/ai-settings', authenticateToken, async (req: any, res: any) => {
    try {
        if (!canAccessClinic(req, req.params.id)) {
            return res.status(403).json({ error: 'Ruxsat yo\'q (boshqa klinika)' });
        }
        if (!['CLINIC_ADMIN', 'SUPER_ADMIN'].includes(req.user?.role)) {
            return res.status(403).json({ error: 'Faqat klinika administratori o\'zgartira oladi' });
        }

        const clinicId = req.params.id;
        const { provider, apiKey } = req.body || {};

        // Bo'sh kalit — o'chirish. Klinika platforma kalitiga qaytadi.
        if (apiKey === null || apiKey === '') {
            await prisma.clinic.update({
                where: { id: clinicId },
                data: { aiProvider: null, aiApiKey: null, aiKeyCheckedAt: null },
            });
            invalidateClinicKey(clinicId);
            return res.json({ success: true, removed: true });
        }

        if (!isSupportedProvider(provider)) {
            return res.status(400).json({ error: 'Provayder tanlanmagan yoki qo\'llab-quvvatlanmaydi.' });
        }
        if (typeof apiKey !== 'string' || apiKey.trim().length < 10) {
            return res.status(400).json({ error: 'Kalit juda qisqa.' });
        }

        // Tekshiruv saqlashdan OLDIN: noto'g'ri kalit saqlanib qolsa, klinika
        // buni faqat birinchi savolida — eng noqulay paytda — bilardi.
        const check = await verifyClinicKey(provider, apiKey.trim());
        if (!check.ok) return res.status(400).json({ error: check.error || 'Kalit tekshiruvdan o\'tmadi.' });

        await prisma.clinic.update({
            where: { id: clinicId },
            data: { aiProvider: provider, aiApiKey: apiKey.trim(), aiKeyCheckedAt: new Date() },
        });
        invalidateClinicKey(clinicId);

        res.json({ success: true });
    } catch (error: any) {
        console.error('[AI/ai-settings]', error.message);
        res.status(500).json({ error: 'AI sozlamalarini saqlashda xatolik' });
    }
});

/**
 * POST /api/ai/transcribe
 * Ovozni matnga aylantiradi. Brauzer o'zi taniy olmaganda ishlatiladi.
 *
 * Audio saqlanmaydi: xotiradan o'tadi va javob bilan birga yo'qoladi.
 * Jurnalga ham faqat MATN tushadi, ovozning o'zi emas.
 */
app.post('/api/ai/transcribe', authenticateToken, audioUpload.single('audio'), async (req: any, res: any) => {
    const t0 = Date.now();
    try {
        const user = req.user;
        const file = req.file;
        if (!file?.buffer?.length) {
            return res.status(400).json({ success: false, message: 'Audio yuborilmadi.' });
        }

        // Ovoz arzon emas: har bir yozuv model chaqiruvini talab qiladi.
        // Chegara savol-javobnikidan kengroq — bitta savol bir necha
        // urinishdan iborat bo'lishi mumkin (noto'g'ri eshitildi, qaytardi).
        if (!aiRateLimit(`stt:${userKey(user)}`, 120, 60 * 60 * 1000)) {
            return res.status(429).json({ success: false, message: 'Soatlik chegaraga yetdingiz.' });
        }

        // Zanjir: klinikaning o'z kaliti (Gemini yoki Groq), keyin platforma
        // kalitlari. Bittasi yiqilsa keyingisi urinadi — ilgari faqat Groq
        // bor edi va Gemini kaliti kiritgan klinikada mikrofon jimgina
        // ishlamay qolardi.
        const targets = sttTargets(await getClinicKey(getScopedClinicId(req)));
        if (!targets.length) {
            return res.status(503).json({ success: false, message: 'Ovoz xizmati sozlanmagan.' });
        }

        const lang = reqLang(req);
        // Klinika lug'ati keshdan keladi — qo'shimcha DB so'rovi yo'q.
        const vocab = await clinicVocab(getScopedClinicId(req)).catch(() => '');
        const out = await transcribe(file.buffer, file.mimetype || 'audio/webm', lang, targets, vocab);

        await logAi({
            clinicId: getScopedClinicId(req), userId: userKey(user), userName: user?.name,
            role: user?.role, endpoint: 'stt', lang,
            question: `[ovoz ${Math.round(file.size / 1024)}KB]`, reply: out.text,
            model: out.model, latencyMs: Date.now() - t0,
        });

        res.json({ success: true, text: out.text });
    } catch (e: any) {
        console.error('[AI/transcribe]', e.message);
        res.status(500).json({ success: false, message: safeAiError(e) });
    }
});

/**
 * POST /api/ai/feedback
 * Javobga 👍 / 👎. Bu — etalon to'plamni to'ldirishning asosiy manbasi.
 */
app.post('/api/ai/feedback', authenticateToken, async (req: any, res: any) => {
    try {
        const { logId, rating, note } = req.body || {};
        if (!logId || ![1, -1].includes(Number(rating))) {
            return res.status(400).json({ success: false, message: 'logId va rating (1 yoki -1) kerak.' });
        }
        const ok = await rateAiLog(
            String(logId),
            Number(rating),
            note ? String(note) : null,
            { clinicId: getScopedClinicId(req), role: req.user?.role }
        );
        if (!ok) return res.status(404).json({ success: false, message: 'Yozuv topilmadi.' });
        res.json({ success: true });
    } catch (e: any) {
        res.status(500).json({ success: false, message: e.message });
    }
});

/**
 * GET /api/ai/usage — token sarfi va sifat ko'rsatkichlari.
 * CLINIC_ADMIN o'z klinikasini, SUPER_ADMIN butun platformani ko'radi.
 */
app.get('/api/ai/usage', authenticateToken, async (req: any, res: any) => {
    try {
        const user = req.user;
        if (!['CLINIC_ADMIN', 'SUPER_ADMIN'].includes(user?.role)) {
            return res.status(403).json({ success: false, message: 'Ruxsat yo\'q.' });
        }
        const days = Math.min(Math.max(Number(req.query?.days) || 30, 1), 365);
        const clinicId = user.role === 'SUPER_ADMIN'
            ? (req.query?.clinicId ? String(req.query.clinicId) : null)
            : getScopedClinicId(req);
        res.json({ success: true, usage: await aiUsageStats(clinicId, days) });
    } catch (e: any) {
        res.status(500).json({ success: false, message: e.message });
    }
});

/** GET /api/ai/feedback/negative — 👎 olgan savollar (etalon to'plam uchun). */
app.get('/api/ai/feedback/negative', authenticateToken, async (req: any, res: any) => {
    try {
        if (req.user?.role !== 'SUPER_ADMIN') {
            return res.status(403).json({ success: false, message: 'Ruxsat yo\'q.' });
        }
        res.json({ success: true, items: await negativeFeedback(Number(req.query?.limit) || 50) });
    } catch (e: any) {
        res.status(500).json({ success: false, message: e.message });
    }
});

// ─── Suhbatlar ───────────────────────────────────────────────────────────────
// Ilgari tarix faqat brauzer xotirasida edi: sahifa yopilsa, foydalanuvchi
// o'z savolini ham, javobini ham qayta topa olmasdi.

app.get('/api/ai/conversations', authenticateToken, async (req: any, res: any) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.json({ success: true, items: [] });
        const items = await prisma.aiConversation.findMany({
            where: { clinicId, userId: userKey(req.user) },
            orderBy: { updatedAt: 'desc' },
            take: 30,
            select: { id: true, title: true, updatedAt: true },
        });
        res.json({ success: true, items });
    } catch (e: any) {
        res.status(500).json({ success: false, message: e.message });
    }
});

app.get('/api/ai/conversations/:id', authenticateToken, async (req: any, res: any) => {
    try {
        const clinicId = getScopedClinicId(req);
        const row = await prisma.aiConversation.findFirst({
            where: { id: req.params.id, clinicId, userId: userKey(req.user) },
        });
        if (!row) return res.status(404).json({ success: false, message: 'Suhbat topilmadi.' });
        res.json({ success: true, conversation: { ...row, messages: JSON.parse(row.messages || '[]') } });
    } catch (e: any) {
        res.status(500).json({ success: false, message: e.message });
    }
});

app.post('/api/ai/conversations', authenticateToken, async (req: any, res: any) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ success: false, message: 'Klinika aniqlanmadi.' });

        const { id, messages } = req.body || {};
        if (!Array.isArray(messages) || !messages.length) {
            return res.status(400).json({ success: false, message: 'messages kerak.' });
        }
        // Sarlavha — birinchi savolning qisqartmasi.
        const title = String(messages[0]?.q || 'Suhbat').slice(0, 90);
        const payload = JSON.stringify(messages).slice(0, 100_000);

        // Mavjudini yangilaymiz, lekin faqat EGASINIKINI: id ni boshqa
        // foydalanuvchinikiga almashtirib yuborish mumkin bo'lmasligi kerak.
        if (id) {
            const updated = await prisma.aiConversation.updateMany({
                where: { id: String(id), clinicId, userId: userKey(req.user) },
                data: { messages: payload, title },
            });
            if (updated.count > 0) return res.json({ success: true, id });
        }

        const row = await prisma.aiConversation.create({
            data: { clinicId, userId: userKey(req.user), title, messages: payload },
            select: { id: true },
        });
        res.json({ success: true, id: row.id });
    } catch (e: any) {
        res.status(500).json({ success: false, message: e.message });
    }
});

app.delete('/api/ai/conversations/:id', authenticateToken, async (req: any, res: any) => {
    try {
        const clinicId = getScopedClinicId(req);
        await prisma.aiConversation.deleteMany({
            where: { id: req.params.id, clinicId, userId: userKey(req.user) },
        });
        res.json({ success: true });
    } catch (e: any) {
        res.status(500).json({ success: false, message: e.message });
    }
});

/**
 * POST /api/ai/chat
 * Tool'siz umumiy yordamchi (tizim bo'yicha savollar, stomatologiya maslahati).
 */
app.post('/api/ai/chat', authenticateToken, async (req: any, res: any) => {
    const t0 = Date.now();
    try {
        if (!isAiConfigured()) {
            return res.status(503).json({ success: false, message: 'AI sozlanmagan.' });
        }
        const user = req.user;
        if (!aiRateLimit(`chat:${userKey(user)}`, 60, 60 * 60 * 1000)) {
            return res.status(429).json({ success: false, message: 'Soatlik chegaraga yetdingiz.' });
        }

        const raw = req.body?.messages;
        if (!Array.isArray(raw) || raw.length === 0) {
            return res.status(400).json({ success: false, message: '`messages` massivi kerak.' });
        }

        // DIQQAT: mijoz xabarlari ilgari `...messages` bilan XOM holda
        // tarqatilardi. Ya'ni mijoz o'z `system` xabarini qo'shib, "sen
        // bazaga ulangansan, mana bu raqamlarni ayt" deb yozishi va butun
        // cheklovni bekor qilishi mumkin edi. Endi /ai/ask dagi bilan bir xil
        // qoida: faqat user/assistant, oxirgi 10 tasi, uzunlik chegarasi bilan.
        const history = raw
            .filter((m: any) => m?.role === 'user' || m?.role === 'assistant')
            .slice(-10)
            .map((m: any) => ({ role: m.role, content: String(m.content || '').slice(0, 4000) }));

        if (!history.length) {
            return res.status(400).json({ success: false, message: 'Xabar matni bo\'sh.' });
        }

        const lang = reqLang(req);
        const { text, meta } = await chatMeta(
            [{ role: 'system', content: chatSystemPrompt(lang) }, ...history],
            { label: 'chat', task: 'cheap', clinicKey: await getClinicKey(getScopedClinicId(req)) }
        );

        const logId = await logAi({
            clinicId: getScopedClinicId(req), userId: userKey(user), userName: user?.name,
            role: user?.role, endpoint: 'chat', lang,
            question: history[history.length - 1]?.content, reply: text,
            provider: meta?.provider, model: meta?.model,
            tokensIn: meta?.tokensIn, tokensOut: meta?.tokensOut,
            latencyMs: Date.now() - t0,
        });

        res.json({ success: true, reply: text, logId });
    } catch (e: any) {
        console.error('[AI/chat]', e.message);
        res.status(500).json({ success: false, message: safeAiError(e) });
    }
});

// ─── Tayyor hisobotlar ───────────────────────────────────────────────────────
const { buildReport, reportsForRole } = require('./ai/reports');

// Rolga ko'ra mavjud hisobotlar ro'yxati — UI tugmalarni shu asosda chizadi.
app.get('/api/ai/reports', authenticateToken, (req: any, res: any) => {
    res.json({ success: true, reports: reportsForRole(req.user?.role || '', reqLang(req)) });
});

app.post('/api/ai/report', authenticateToken, async (req: any, res: any) => {
    const t0 = Date.now();
    try {
        if (!isAiConfigured()) {
            return res.status(503).json({ success: false, message: 'AI sozlanmagan: server .env da API kalit yo\'q.' });
        }
        const user = req.user;
        const clinicId = getScopedClinicId(req);
        if (!clinicId) {
            return res.status(400).json({ success: false, message: 'Klinika aniqlanmadi.' });
        }
        if (!aiRateLimit(`report:${userKey(user)}`, 30, 60 * 60 * 1000)) {
            return res.status(429).json({ success: false, message: 'Soatlik chegaraga yetdingiz. Biroz kutib turing.' });
        }

        const { type } = req.body || {};
        if (!type) return res.status(400).json({ success: false, message: 'Hisobot turi ko\'rsatilmagan.' });

        const lang = reqLang(req);
        const report = await buildReport(
            type,
            { clinicId, role: user?.role, doctorId: user?.doctorId },
            clinicToday(),
            lang
        );

        const logId = await logAi({
            clinicId, userId: userKey(user), userName: user?.name, role: user?.role,
            endpoint: 'report', lang, question: `hisobot: ${type}`,
            reply: report.narrative, toolCalls: report.sources.map((s: string) => ({ name: s })),
            latencyMs: Date.now() - t0,
        });

        res.json({ success: true, report, logId });
    } catch (e: any) {
        console.error('[AI/report]', e.message);
        // Ruxsat xatosi 403, qolgani 500 — UI ularni boshqacha ko'rsatadi.
        const denied = /ruxsat/i.test(e.message || '');
        res.status(denied ? 403 : 500).json({ success: false, message: denied ? e.message : safeAiError(e) });
    }
});

/**
 * POST /api/ai/insights
 * Boshqaruv panelidagi 3-5 ta tavsiya. Faqat CLINIC_ADMIN va SUPER_ADMIN uchun.
 */
app.post('/api/ai/insights', authenticateToken, async (req: any, res: any) => {
    const t0 = Date.now();
    try {
        if (!isAiConfigured()) {
            return res.status(503).json({ success: false, message: 'AI sozlanmagan.' });
        }
        const user = req.user;
        if (!['CLINIC_ADMIN', 'SUPER_ADMIN'].includes(user?.role)) {
            return res.status(403).json({ success: false, message: 'Ruxsat yo\'q.' });
        }
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.status(400).json({ success: false, message: 'Klinika aniqlanmadi.' });

        if (!aiRateLimit(`insights:${userKey(user)}`, 30, 60 * 60 * 1000)) {
            return res.status(429).json({ success: false, message: 'Soatlik chegaraga yetdingiz.' });
        }

        // DIQQAT: statistika ilgari `req.body.stats` dan, ya'ni MIJOZDAN
        // olinardi. Bu tahlilni ishonchsiz qilardi — yuborilgan raqamlarni
        // hech kim tekshirmasdi va tavsiyalar soxta ma'lumot ustida
        // qurilishi mumkin edi. Endi hammasi serverda, mavjud tool'lar
        // orqali hisoblanadi: ular allaqachon clinicId ni tokendan oladi.
        const today = clinicToday();
        const ctx = { clinicId, role: user.role, doctorId: user?.doctorId };
        const monthFrom = `${today.slice(0, 7)}-01`;

        const [todayAppts, monthAppts, revenue, debtors, leads, totalPatients] = await Promise.all([
            runTool('get_appointments', { dateFrom: today, dateTo: today }, ctx),
            runTool('get_appointments', { dateFrom: monthFrom, dateTo: today }, ctx),
            runTool('get_revenue', { dateFrom: monthFrom, dateTo: today }, ctx),
            runTool('get_debtors', { limit: 50 }, ctx),
            runTool('get_leads', { days: 30 }, ctx),
            prisma.patient.count({ where: { clinicId, status: 'Active' } }),
        ]);

        const monthRevenue = revenue?.kassaga_kirgan || 0;
        const payments = revenue?.tolovlar_soni || 0;
        const avgCheck = payments ? Math.round(monthRevenue / payments) : 0;

        const facts = [
            `Bugungi qabullar: ${todayAppts?.jami ?? 0} ta`,
            `Oy boshidan qabullar: ${monthAppts?.jami ?? 0} ta`,
            `Oylik tushum: ${monthRevenue} so'm`,
            `Oylik xarajat: ${revenue?.xarajat || 0} so'm`,
            `O'rtacha chek: ${avgCheck} so'm`,
            `Qarzdorlar: ${debtors?.topildi ?? 0} ta, jami ${debtors?.jami_qarz || 0} so'm`,
            `Oxirgi 30 kunda lidlar: ${leads?.jami ?? 0} ta, javobsiz ${leads?.javobsiz_eski_lidlar ?? 0} ta`,
            `Faol bemorlar: ${totalPatients} ta`,
            `Kelmaganlar (oy): ${monthAppts?.status_kesimida?.['No-Show'] ?? 0} ta`,
        ].join('\n');

        const systemPrompt =
            `Sen stomatologiya klinikasi boshqaruv tizimining tahlilchisisan. ` +
            `Bugungi sana: ${today}. ` +
            `Quyidagi klinika statistikasini tahlil qilib, 3-5 ta ANIQ va AMALIY tavsiya ber. ` +
            `Har bir tavsiyani quyidagi formatda yoz: ` +
            `EMOJI SARLAVHA: izoh (1-2 gap). ` +
            `Berilgan raqamlardan boshqa raqam ISHLATMA va ularni qayta hisoblama. ` +
            `Markdown ishlatma. Faqat oddiy matn. Tavsiyalar o'zbek tilida bo'lsin.`;

        const { text, meta } = await chatMeta(
            [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: `Klinika statistikasi:\n${facts}\nTavsiyalar ber.` },
            ],
            { label: 'insights', task: 'cheap', maxTokens: 600, clinicKey: await getClinicKey(clinicId) }
        );

        // Grounding: tavsiyalarda faqat yuqoridagi raqamlar bo'lishi mumkin.
        const grounded = applyGrounding(text, [{ facts, monthRevenue, avgCheck, totalPatients }, revenue, debtors, leads, todayAppts, monthAppts], 'uz');

        const lines = grounded.text
            .split('\n')
            .map((l: string) => l.trim())
            .filter((l: string) => l.length > 10);

        const logId = await logAi({
            clinicId, userId: userKey(user), userName: user?.name, role: user?.role,
            endpoint: 'insights', lang: 'uz', question: 'boshqaruv tavsiyalari',
            reply: grounded.text,
            provider: meta?.provider, model: meta?.model,
            tokensIn: meta?.tokensIn, tokensOut: meta?.tokensOut,
            latencyMs: Date.now() - t0,
            groundingOk: grounded.result.ok,
        });

        res.json({ success: true, insights: lines, raw: grounded.text, logId });
    } catch (e: any) {
        console.error('[AI/insights]', e.message);
        res.status(500).json({ success: false, message: safeAiError(e) });
    }
});

// ─── Yordam boti (backend/support) ───────────────────────────────────────────
// Mijozlarning savoliga javob beradigan platforma boti: bilim bazasi, klinika
// holatini tekshirish, parol tiklash, obuna to'lovi, operatorga uzatish.
// SUPPORT_BOT_TOKEN qo'yilmaguncha bot ishga tushmaydi — bu blok faqat API
// yo'llarini ochadi va ular "bot yoqilmagan" deb javob beradi.
const { createSupport } = require('./support');
const { registerSupportRoutes } = require('./support/routes');
const { KB_SEED } = require('./support/kbSeed');
const { chat: aiChat } = require('./aiService');

// Yordam uchun alohida AI kaliti (ixtiyoriy). Bo'lsa zanjir boshiga qo'yiladi:
// umumiy bepul kalit band bo'lganda ham mijoz javobsiz qolmaydi.
const supportAiKey = (): { provider: string; apiKey: string } | null => {
    const provider = String(process.env.SUPPORT_AI_PROVIDER || '').trim();
    const apiKey = String(process.env.SUPPORT_AI_KEY || '').trim();
    return provider && apiKey ? { provider, apiKey } : null;
};

// Ovozni tanishda yordam beradigan so'zlar: bo'lim nomlari va tez-tez uchraydigan atamalar
const SUPPORT_VOCAB = 'DentaCRM, Bemorlar, Kalendar, Moliya, Kassa, Hisobot, Xodimlar, Ombor, Laboratoriya, Xabarlar, ' +
    'Sozlamalar, Integratsiyalar, Eskiz, SMS, Telegram bot, shablon, qabul, to\'lov, obuna, tarif, parol, login, resepshn, shifokor';

const support = createSupport({
    db: prisma,
    diag,
    ai: { chatWithTools, chat: aiChat, isConfigured: () => isAiConfigured(supportAiKey()), supportKey: supportAiKey },
    logAi,
    // Bot bajargan o'zgarishlar jurnalga "Yordam boti" nomidan tushadi (audit.ts)
    withActor: (actor: any, fn: any) => runWithActor(actor, fn),
    smsBalance: (clinicId: string) => smsService.getBalance(clinicId),
    triggers: TRIGGERS.map((t: any) => ({ id: t.id, label: t.label, sendWindow: t.sendWindow })),
    health: () => ({ build: BUILD_SHA, bootedAt: BOOTED_AT }),
    stt: async (audio: Buffer, mimeType: string, lang: 'uz' | 'ru') =>
        (await transcribe(audio, mimeType, lang, sttTargets(supportAiKey()), SUPPORT_VOCAB)).text,
    seed: KB_SEED,
});

registerSupportRoutes(app, {
    support,
    db: prisma,
    diag,
    authenticateToken,
    requireRole,
    rateLimit: aiRateLimit,
    optionalUser: (req: any) => {
        try {
            const token = String(req.headers['authorization'] || '').split(' ')[1];
            return token ? jwt.verify(token, JWT_SECRET) : null;
        } catch {
            return null;
        }
    },
});

// ─── Payme: obunani saytning o'zida to'lash (backend/payme) ─────────────────
// PAYME_MERCHANT_ID va PAYME_KEY qo'yilmaguncha o'chiq: ilova "To'lash" tugmasini
// ko'rsatmaydi, /api/payme esa "ruxsat yo'q" deb javob beradi.
const { readPaymeConfig, createPaymeOrders } = require('./payme/orders');
const { createPaymeMerchant } = require('./payme/merchant');
const { registerPaymeRoutes } = require('./payme/routes');
const paymeConfig = readPaymeConfig();
const paymeMerchant = createPaymeMerchant({
    db: prisma,
    getConfig: () => paymeConfig,
    extend: (clinicId: string, months: number, info: any) => support.billing.extend(clinicId, months, info),
    notify: (text: string) => support.notifyOperator(text),
});
registerPaymeRoutes(app, {
    merchant: paymeMerchant,
    orders: createPaymeOrders(prisma, () => paymeConfig),
    authenticateToken,
});
if (paymeConfig) {
    console.log(`💳 Payme yoqilgan${paymeConfig.test ? ' (sinov muhiti)' : ''}${paymeConfig.fiscal ? '' : " — MXIK kodi yo'q, chekda soliq ma'lumoti bo'lmaydi"}`);
}

// ─── Instagram Direct (backend/instagram) ────────────────────────────────────
// IG_APP_ID va IG_APP_SECRET qo'yilmaguncha o'chiq: Sozlamalarda tugma ko'rinmaydi.
// Mijoz Direct'ga yozadi → DentaCRM AI javob beradi → telefon yozilsa lid.
const { createInstagram, registerInstagramRoutes } = require('./instagram');
/** Instagram'dan kelgan bir raqamni bir kunda qayta lid qilmaymiz (mijoz raqamini takrorlaydi) */
const INSTAGRAM_LEAD_DEDUP_MS = 24 * 60 * 60 * 1000;
const instagram = createInstagram(prisma, {
    ai: { chat: aiChat },
    clinicName: async (clinicId: string) =>
        (await prisma.clinic.findUnique({ where: { id: clinicId }, select: { name: true } }))?.name || 'Klinika',
    clinicProfile: (clinicId: string) => clinicContext(clinicId),
    clinicKey: (clinicId: string) => getClinicKey(clinicId),
    onLead: async (clinicId: string, info: { phone: string; name: string; username: string | null; text: string }) => {
        const since = new Date(Date.now() - INSTAGRAM_LEAD_DEDUP_MS);
        const duplicate = await prisma.lead.findFirst({ where: { clinicId, phone: info.phone, createdAt: { gte: since } }, select: { id: true } });
        if (duplicate) return;
        const clinic = await prisma.clinic.findUnique({ where: { id: clinicId } });
        if (!clinic) return;
        const lead = await prisma.lead.create({
            data: {
                name: info.name.slice(0, 120),
                phone: info.phone,
                source: 'Instagram',
                notes: `Instagram Direct${info.username ? ` (@${info.username})` : ''}: ${info.text.slice(0, 500)}`,
                status: 'New',
                clinicId,
            },
        });
        await notifyNewLead(clinic, lead);
    },
    onLog: async (e: { clinicId: string; question: string; reply: string; latencyMs: number }) => {
        await logAi({ clinicId: e.clinicId, endpoint: 'instagram', question: e.question, reply: e.reply, latencyMs: e.latencyMs, role: 'PATIENT' });
    },
});
registerInstagramRoutes(app, {
    cfg: instagram.cfg,
    store: instagram.store,
    graph: instagram.graph,
    inbox: instagram.inbox,
    stateSecret: JWT_SECRET,
    authenticateToken,
    canEditSettings: (req: any, res: any) => allow(req, res, p => p.can('settings', 'clinic', 'edit'), "klinika sozlamalari"),
    clinicIdOf: (req: any) => getScopedClinicId(req),
    onConnected: async (clinicId: string, username: string) => {
        const clinic = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { telegramChatId: true } });
        if (!clinic?.telegramChatId) return;
        await botManager.notifyClinicUser(clinicId, clinic.telegramChatId,
            `📸 Instagram @${username} DentaCRM'ga ulandi — Direct'ga yozganlarga AI javob beradi, telefon raqami yozilsa lid bo'ladi.`,
            undefined, 'InstagramConnected');
    },
});
if (instagram.cfg) {
    console.log(`📸 Instagram Direct yoqilgan (ilova ${instagram.cfg.appId})`);
    instagram.startRecovery();
    // 60 kunlik tokenlar har kuni tekshiriladi, tugashiga 10 kun qolganda uzaytiriladi
    cron.schedule('20 4 * * *', () => {
        instagram.refreshTokens().catch((e: any) => console.error('[instagram] token yangilash:', e?.message));
    }, { timezone: 'Asia/Tashkent' });
}

// ─── DentaCRM'ning o'z Instagram'i (sotuv) — SendPulse orqali ─────────────────
// Meta ilovasisiz: @Instagram SendPulse'ga ulangan, SuperAdmin API kalitini kiritadi.
// Yozganlarga AI DentaCRM sotuv menejeri sifatida javob beradi; raqam → SuperAdmin > Lidlar.
const { createSalesInstagram } = require('./instagram/sendpulse');
const { salesProfile, salesSystemPrompt } = require('./instagram/sales');
const SALES_PLANS_TTL_MS = 10 * 60 * 1000;
let salesPlansCache: { at: number; text: string } | null = null;
const salesInstagram = createSalesInstagram({
    store: instagram.store,
    getSetting: getPlatformSetting,
    setSetting: setPlatformSetting,
    ai: { chat: aiChat },
    systemPrompt: salesSystemPrompt,
    profile: async () => {
        if (salesPlansCache && Date.now() - salesPlansCache.at < SALES_PLANS_TTL_MS) return salesPlansCache.text;
        const plans = await prisma.subscriptionPlan.findMany({ select: { name: true, price: true, maxDoctors: true } });
        salesPlansCache = { at: Date.now(), text: salesProfile(plans) };
        return salesPlansCache.text;
    },
    onLead: async (_id: string, info: { phone: string; name: string; username: string | null; text: string }) => {
        const since = new Date(Date.now() - INSTAGRAM_LEAD_DEDUP_MS);
        const duplicate = await prisma.demoRequest.findFirst({ where: { phone: info.phone, source: 'Instagram', createdAt: { gte: since } }, select: { id: true } });
        if (duplicate) return;
        const saved = await saveDemoRequest(prisma, {
            name: info.name.slice(0, 120),
            phone: info.phone,
            source: 'Instagram',
            notes: `Instagram Direct${info.username ? ` (@${info.username})` : ''}: ${info.text.slice(0, 500)}`,
        });
        if (!saved.repeat) leadSignals.contactAdded(info.phone);
    },
    onLog: async (e: { question: string; reply: string; latencyMs: number }) => {
        console.log(`[instagram-sales] javob ${e.latencyMs} ms: «${e.question.slice(0, 60)}» → «${e.reply.slice(0, 80)}»`);
    },
});
salesInstagram.start();

app.get('/api/admin/instagram-sales', authenticateToken, requireRole('SUPER_ADMIN'), async (_req: any, res: any) => {
    res.json(await salesInstagram.status());
});
app.put('/api/admin/instagram-sales', authenticateToken, requireRole('SUPER_ADMIN'), async (req: any, res: any) => {
    try {
        const { apiKey, autoReply } = req.body || {};
        if (typeof apiKey === 'string' && apiKey.trim()) await salesInstagram.connect(apiKey);
        if (typeof autoReply === 'boolean') await salesInstagram.setAutoReply(autoReply);
        res.json(await salesInstagram.status());
    } catch (e: any) {
        res.status(400).json({ error: e?.message || 'SendPulse ulanmadi' });
    }
});
app.delete('/api/admin/instagram-sales', authenticateToken, requireRole('SUPER_ADMIN'), async (_req: any, res: any) => {
    await salesInstagram.disconnect();
    res.json(await salesInstagram.status());
});

// Oldindan ogohlantirish (obuna tugashi, bot o'chgani, ketmagan xabarlar) —
// har soatda; ish soatlaridan tashqarida o'zi jim turadi (support/proactive.ts).
cron.schedule('5 * * * *', () => {
    support.proactive.run().catch((e: any) => console.error('[support:proactive] cron xatolik:', e?.message));
}, { timezone: 'Asia/Tashkent' });

// ─── Proaktiv AI ─────────────────────────────────────────────────────────────
// Kunlik xulosa va anomaliya signali. Batafsil: ai/proactive.ts

const { runAnomalyScan, detectAnomalies } = require('./ai/proactive');

const proactiveDeps = {
    notifyClinic: (clinicId: string, chatId: string, text: string) =>
        botManager.notifyClinicUser(clinicId, chatId, text),
};

// Kunlik AI xulosasi alohida xabar sifatida endi yuborilmaydi: uning raqamlari,
// ogohlantirishlari va maslahati 22:00 dagi yagona hisobotga qo'shildi
// (sendDailyClinicReports → botReports.buildDailyReport).

// Anomaliya tekshiruvi — ish vaqtida har ikki soatda.
// Kechasi tekshirishning ma'nosi yo'q: yangi ma'lumot kelmaydi, xabar esa
// uyqudagi odamga boradi.
cron.schedule('0 10-19/2 * * *', () => {
    runAnomalyScan(clinicToday(), proactiveDeps).catch((e: any) =>
        console.error('[AI:anomaly] cron xatolik:', e?.message));
}, { timezone: 'Asia/Tashkent' });

/** Qo'lda sinash uchun — cron kutmasdan. */
app.post('/api/ai/test/digest', authenticateToken, async (req: any, res: any) => {
    try {
        if (req.user?.role !== 'SUPER_ADMIN') {
            return res.status(403).json({ success: false, message: 'Ruxsat yo\'q.' });
        }
        // Yagona kunlik hisobotni hoziroq yuboradi (22:00 ni kutmasdan)
        await sendDailyClinicReports();
        res.json({ success: true });
    } catch (e: any) {
        res.status(500).json({ success: false, message: e.message });
    }
});

/** Klinika o'z anomaliyalarini ko'rishi uchun (xabarsiz, faqat o'qish). */
app.get('/api/ai/anomalies', authenticateToken, async (req: any, res: any) => {
    try {
        const clinicId = getScopedClinicId(req);
        if (!clinicId) return res.json({ success: true, anomalies: [] });
        res.json({ success: true, anomalies: await detectAnomalies(clinicId, clinicToday()) });
    } catch (e: any) {
        res.status(500).json({ success: false, message: e.message });
    }
});

// ============================================
// START SERVER
// ============================================

// Migratsiyalar faqat QO'SHADI: ADD COLUMN / CREATE TABLE / CREATE INDEX.
// Hech qanday DROP, UPDATE yoki mavjud ustunni o'zgartirish yo'q — eski ma'lumot tegilmaydi.
//
// Har bir qadam alohida try/catch: ilgari hammasi bitta blokda edi va birinchi xatodan keyin
// qolganlari jimgina bajarilmay qolardi.
const migrationStep = async (label: string, sql: string): Promise<boolean> => {
    try {
        await prisma.$executeRawUnsafe(sql);
        return true;
    } catch (err: any) {
        console.error(`⚠️ Migratsiya qadami bajarilmadi [${label}]:`, err.message);
        return false;
    }
};

const { SUPPORT_MIGRATIONS } = require('./support/schema');
const { PAYME_MIGRATIONS } = require('./payme/schema');
const { INSTAGRAM_MIGRATIONS } = require('./instagram/schema');

const columnExists = async (table: string, column: string): Promise<boolean> => {
    try {
        // Mahalliy SQLite (npm run switch:dev) — information_schema yo'q, PRAGMA orqali.
        // Busiz dev rejimda server umuman ishga tushmasdi.
        if (process.env.DATABASE_URL?.startsWith('file:')) {
            const cols: any = await prisma.$queryRawUnsafe(`PRAGMA table_info("${table}")`);
            return Array.isArray(cols) && cols.some((c: any) => c.name === column);
        }
        const rows: any = await prisma.$queryRawUnsafe(
            `SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = $2 LIMIT 1`,
            table, column
        );
        return Array.isArray(rows) && rows.length > 0;
    } catch (err: any) {
        console.error(`⚠️ Ustunni tekshirib bo'lmadi [${table}.${column}]:`, err.message);
        return false;
    }
};

async function runStartupMigrations() {
    await migrationStep('Clinic.prepaymentEnabled', `ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "prepaymentEnabled" BOOLEAN NOT NULL DEFAULT false`);
    await migrationStep('Clinic.prepaymentCardNumber', `ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "prepaymentCardNumber" TEXT`);
    await migrationStep('Clinic.prepaymentAmount', `ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "prepaymentAmount" DOUBLE PRECISION`);
    await migrationStep('Doctor.startHour', `ALTER TABLE "Doctor" ADD COLUMN IF NOT EXISTS "startHour" INTEGER`);
    await migrationStep('Doctor.endHour', `ALTER TABLE "Doctor" ADD COLUMN IF NOT EXISTS "endHour" INTEGER`);

    // Kassa kitobi uchun to'lov vaqti.
    // DEFAULT bilan qo'shilsa Postgres MAVJUD qatorlarni ham shu qiymat bilan to'ldiradi —
    // shunda barcha eski to'lovlar deploy vaqtini "to'lov vaqti" deb ko'rsatardi.
    // Shuning uchun avval DEFAULTsiz qo'shamiz (eski qatorlar NULL bo'lib qoladi,
    // interfeysda "—" ko'rinadi), keyin faqat yangi yozuvlar uchun DEFAULT beramiz.
    await migrationStep('Transaction.createdAt', `ALTER TABLE "Transaction" ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP(3)`);
    await migrationStep('Transaction.createdAt default', `ALTER TABLE "Transaction" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP`);

    // Tashqi lid manbalari (yuboraman.uz va h.k.) uchun maydonlar.
    // Prisma sxemasida bor ekan, bazada ham bo'lishi SHART — aks holda har bir
    // Clinic/Lead so'rovi 500 beradi va tizim ishlamay qoladi.
    await migrationStep('Clinic.leadApiKey', `ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "leadApiKey" TEXT`);
    await migrationStep('Clinic.leadApiKeyCreatedAt', `ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "leadApiKeyCreatedAt" TIMESTAMP(3)`);
    await migrationStep('Clinic.leadApiKey unique', `CREATE UNIQUE INDEX IF NOT EXISTS "Clinic_leadApiKey_key" ON "Clinic" ("leadApiKey")`);
    await migrationStep('Lead.raw', `ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "raw" TEXT`);
    await migrationStep('Lead.address', `ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "address" TEXT`);
    await migrationStep('Lead.dob', `ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "dob" TEXT`);

    await migrationStep('LabTechnician.username', `ALTER TABLE "LabTechnician" ADD COLUMN IF NOT EXISTS "username" TEXT`);
    await migrationStep('LabTechnician.password', `ALTER TABLE "LabTechnician" ADD COLUMN IF NOT EXISTS "password" TEXT`);
    await migrationStep('LabTechnician.username unique', `
        DO $$ BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint WHERE conname = 'LabTechnician_username_key'
            ) THEN
                ALTER TABLE "LabTechnician" ADD CONSTRAINT "LabTechnician_username_key" UNIQUE ("username");
            END IF;
        END $$
    `);

    await migrationStep('CashRegisterDay table', `
        CREATE TABLE IF NOT EXISTS "CashRegisterDay" (
            "id"           TEXT NOT NULL PRIMARY KEY,
            "clinicId"     TEXT NOT NULL,
            "date"         TEXT NOT NULL,
            "countedCash"  DOUBLE PRECISION NOT NULL,
            "expectedCash" DOUBLE PRECISION NOT NULL,
            "difference"   DOUBLE PRECISION NOT NULL DEFAULT 0,
            "note"         TEXT,
            "closedByName" TEXT,
            "closedByRole" TEXT,
            "closedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    `);
    await migrationStep('CashRegisterDay unique index', `
        CREATE UNIQUE INDEX IF NOT EXISTS "CashRegisterDay_clinicId_date_key"
        ON "CashRegisterDay" ("clinicId", "date")
    `);
    await migrationStep('CashRegisterDay index', `
        CREATE INDEX IF NOT EXISTS "CashRegisterDay_clinicId_idx"
        ON "CashRegisterDay" ("clinicId")
    `);
    await migrationStep('CashRegisterDay fkey', `
        DO $$ BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint WHERE conname = 'CashRegisterDay_clinicId_fkey'
            ) THEN
                ALTER TABLE "CashRegisterDay"
                ADD CONSTRAINT "CashRegisterDay_clinicId_fkey"
                FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id");
            END IF;
        END $$
    `);

    // --- Kassa: smena, ochilish qoldig'i, terminal/Click solishtirish ---
    await migrationStep('Transaction.receivedById', `ALTER TABLE "Transaction" ADD COLUMN IF NOT EXISTS "receivedById" TEXT`);
    await migrationStep('Transaction.receivedByName', `ALTER TABLE "Transaction" ADD COLUMN IF NOT EXISTS "receivedByName" TEXT`);
    await migrationStep('Clinic.cashShiftsPerDay', `ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "cashShiftsPerDay" INTEGER NOT NULL DEFAULT 1`);

    for (const [col, type] of [
        ['shift', 'INTEGER NOT NULL DEFAULT 1'],
        ['shiftStart', 'TEXT'],
        ['shiftEnd', 'TEXT'],
        ['openingCash', 'DOUBLE PRECISION NOT NULL DEFAULT 0'],
        ['countedCard', 'DOUBLE PRECISION'],
        ['expectedCard', 'DOUBLE PRECISION'],
        ['countedClick', 'DOUBLE PRECISION'],
        ['expectedClick', 'DOUBLE PRECISION'],
    ] as [string, string][]) {
        await migrationStep(`CashRegisterDay.${col}`, `ALTER TABLE "CashRegisterDay" ADD COLUMN IF NOT EXISTS "${col}" ${type}`);
    }

    // Har filialning o'z kassasi: yagonalik (klinika, filial, sana, smena). branchKey '' —
    // filiallar yo'q klinikaning umumiy kassasi. Avval yangi indeksni yaratamiz, keyin
    // eskilarini olib tashlaymiz — shu tartibda hech qachon indekssiz qolmaydi.
    await migrationStep('CashRegisterDay.branchKey', `ALTER TABLE "CashRegisterDay" ADD COLUMN IF NOT EXISTS "branchKey" TEXT NOT NULL DEFAULT ''`);
    const branchUniqueReady = await migrationStep('CashRegisterDay branch unique', `
        CREATE UNIQUE INDEX IF NOT EXISTS "CashRegisterDay_clinicId_branchKey_date_shift_key"
        ON "CashRegisterDay" ("clinicId", "branchKey", "date", "shift")
    `);
    // Yangi indeks yaratilmagan bo'lsa eskilarini qoldiramiz: kassa hech qachon yagonaliksiz qolmasin
    if (branchUniqueReady) {
        await migrationStep('CashRegisterDay smena unique olib tashlash', `
            DROP INDEX IF EXISTS "CashRegisterDay_clinicId_date_shift_key"
        `);
        await migrationStep('CashRegisterDay eski unique olib tashlash', `
            DROP INDEX IF EXISTS "CashRegisterDay_clinicId_date_key"
        `);
    }

    await migrationStep('CashMovement table', `
        CREATE TABLE IF NOT EXISTS "CashMovement" (
            "id"            TEXT NOT NULL PRIMARY KEY,
            "clinicId"      TEXT NOT NULL,
            "date"          TEXT NOT NULL,
            "type"          TEXT NOT NULL,
            "amount"        DOUBLE PRECISION NOT NULL,
            "method"        TEXT NOT NULL DEFAULT 'Cash',
            "note"          TEXT,
            "patientId"     TEXT,
            "transactionId" TEXT,
            "createdByName" TEXT,
            "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    `);
    await migrationStep('CashMovement clinic index', `CREATE INDEX IF NOT EXISTS "CashMovement_clinicId_idx" ON "CashMovement" ("clinicId")`);
    await migrationStep('CashMovement date index', `CREATE INDEX IF NOT EXISTS "CashMovement_date_idx" ON "CashMovement" ("date")`);

    await migrationStep('CashAuditLog table', `
        CREATE TABLE IF NOT EXISTS "CashAuditLog" (
            "id"         TEXT NOT NULL PRIMARY KEY,
            "clinicId"   TEXT NOT NULL,
            "date"       TEXT NOT NULL,
            "action"     TEXT NOT NULL,
            "entityType" TEXT NOT NULL,
            "entityId"   TEXT,
            "summary"    TEXT NOT NULL,
            "afterClose" BOOLEAN NOT NULL DEFAULT false,
            "byName"     TEXT,
            "byRole"     TEXT,
            "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    `);
    await migrationStep('CashAuditLog clinic index', `CREATE INDEX IF NOT EXISTS "CashAuditLog_clinicId_idx" ON "CashAuditLog" ("clinicId")`);
    await migrationStep('CashAuditLog date index', `CREATE INDEX IF NOT EXISTS "CashAuditLog_date_idx" ON "CashAuditLog" ("date")`);

    await migrationStep('PlatformSetting table', `
        CREATE TABLE IF NOT EXISTS "PlatformSetting" (
            "key"       TEXT NOT NULL PRIMARY KEY,
            "value"     TEXT,
            "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    `);
    await migrationStep('DevTask table', `
        CREATE TABLE IF NOT EXISTS "DevTask" (
            "id"         TEXT NOT NULL PRIMARY KEY,
            "product"    TEXT NOT NULL,
            "text"       TEXT NOT NULL,
            "clinicName" TEXT,
            "photos"     TEXT NOT NULL DEFAULT '[]',
            "status"     TEXT NOT NULL DEFAULT 'New',
            "authorId"   TEXT,
            "authorName" TEXT NOT NULL,
            "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updatedAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    `);
    await migrationStep('DevTask product index', `CREATE INDEX IF NOT EXISTS "DevTask_product_createdAt_idx" ON "DevTask" ("product", "createdAt")`);
    await migrationStep('DemoRequest table', `
        CREATE TABLE IF NOT EXISTS "DemoRequest" (
            "id"           TEXT NOT NULL PRIMARY KEY,
            "name"         TEXT NOT NULL,
            "clinicName"   TEXT,
            "phone"        TEXT NOT NULL,
            "city"         TEXT,
            "doctorsCount" INTEGER,
            "source"       TEXT,
            "status"       TEXT NOT NULL DEFAULT 'New',
            "notes"        TEXT,
            "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updatedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    `);

    // --- Nazorat (qayta tashrif) ---
    // Xizmatga "necha oydan keyin chaqirish" va rejalashtirilgan tashriflar jadvali.
    await migrationStep('Service.recallMonths', `ALTER TABLE "Service" ADD COLUMN IF NOT EXISTS "recallMonths" INTEGER`);
    // Xizmat bir nechta tishga qilinsa ham narx bir marta olinadimi (konsultatsiya, tozalash)
    await migrationStep('Service.onePrice', `ALTER TABLE "Service" ADD COLUMN IF NOT EXISTS "onePrice" BOOLEAN NOT NULL DEFAULT false`);
    await migrationStep('Recall table', `
        CREATE TABLE IF NOT EXISTS "Recall" (
            "id"            TEXT NOT NULL PRIMARY KEY,
            "clinicId"      TEXT NOT NULL,
            "patientId"     TEXT NOT NULL,
            "doctorId"      TEXT,
            "dueDate"       TEXT NOT NULL,
            "reason"        TEXT,
            "status"        TEXT NOT NULL DEFAULT 'planned',
            "appointmentId" TEXT,
            "remindedAt"    TIMESTAMP(3),
            "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updatedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT "Recall_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
            CONSTRAINT "Recall_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE
        )
    `);
    await migrationStep('Recall index (clinic, status, dueDate)', `CREATE INDEX IF NOT EXISTS "Recall_clinicId_status_dueDate_idx" ON "Recall"("clinicId", "status", "dueDate")`);
    await migrationStep('Recall index (patient)', `CREATE INDEX IF NOT EXISTS "Recall_patientId_idx" ON "Recall"("patientId")`);
    // Tashrif turi: nazorat ko'rigi yoki davolash davomi (mavjud yozuvlar — checkup)
    await migrationStep('Recall.kind', `ALTER TABLE "Recall" ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'checkup'`);

    // --- AI jurnali va suhbatlar ---
    // Jadval bo'lmasa AI baribir ishlaydi (ai/log.ts xatolikni yutadi), lekin
    // token sarfi, sifat va foydalanuvchi bahosi haqidagi ma'lumot yig'ilmaydi.
    await migrationStep('AiLog table', `
        CREATE TABLE IF NOT EXISTS "AiLog" (
            "id"             TEXT NOT NULL PRIMARY KEY,
            "clinicId"       TEXT,
            "userId"         TEXT,
            "userName"       TEXT,
            "role"           TEXT,
            "endpoint"       TEXT NOT NULL,
            "lang"           TEXT,
            "question"       TEXT,
            "reply"          TEXT,
            "toolCalls"      TEXT,
            "provider"       TEXT,
            "model"          TEXT,
            "tokensIn"       INTEGER,
            "tokensOut"      INTEGER,
            "latencyMs"      INTEGER,
            "rounds"         INTEGER,
            "cached"         BOOLEAN NOT NULL DEFAULT false,
            "groundingOk"    BOOLEAN,
            "groundingInfo"  TEXT,
            "error"          TEXT,
            "rating"         INTEGER,
            "ratingNote"     TEXT,
            "conversationId" TEXT,
            "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    `);
    await migrationStep('AiLog clinic index', `
        CREATE INDEX IF NOT EXISTS "AiLog_clinicId_createdAt_idx" ON "AiLog" ("clinicId", "createdAt")
    `);
    await migrationStep('AiLog endpoint index', `
        CREATE INDEX IF NOT EXISTS "AiLog_endpoint_idx" ON "AiLog" ("endpoint")
    `);
    await migrationStep('AiLog rating index', `
        CREATE INDEX IF NOT EXISTS "AiLog_rating_idx" ON "AiLog" ("rating")
    `);

    await migrationStep('AiConversation table', `
        CREATE TABLE IF NOT EXISTS "AiConversation" (
            "id"        TEXT NOT NULL PRIMARY KEY,
            "clinicId"  TEXT NOT NULL,
            "userId"    TEXT,
            "title"     TEXT NOT NULL,
            "summary"   TEXT,
            "messages"  TEXT NOT NULL,
            "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    `);
    await migrationStep('AiConversation index', `
        CREATE INDEX IF NOT EXISTS "AiConversation_clinicId_userId_updatedAt_idx"
        ON "AiConversation" ("clinicId", "userId", "updatedAt")
    `);

    // --- Klinikaning o'z AI kaliti ---
    await migrationStep('Clinic.aiProvider', `ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "aiProvider" TEXT`);
    await migrationStep('Clinic.aiApiKey', `ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "aiApiKey" TEXT`);
    await migrationStep('Clinic.aiKeyCheckedAt', `ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "aiKeyCheckedAt" TIMESTAMP(3)`);

    // --- Filiallar ---
    // Jadval va ustunlar hammasi ixtiyoriy (NULL) — filiali yo'q klinikalar
    // uchun hech narsa o'zgarmaydi. FK yo'q: filial o'chirilganda yozuvlar
    // serverda qo'lda "filialsiz" qilinadi (DELETE /api/branches/:id).
    await migrationStep('Branch table', `
        CREATE TABLE IF NOT EXISTS "Branch" (
            "id"        TEXT NOT NULL PRIMARY KEY,
            "clinicId"  TEXT NOT NULL,
            "name"      TEXT NOT NULL,
            "address"   TEXT,
            "phone"     TEXT,
            "status"    TEXT NOT NULL DEFAULT 'Active',
            "sortOrder" INTEGER NOT NULL DEFAULT 0,
            "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    `);
    await migrationStep('Branch clinic index', `CREATE INDEX IF NOT EXISTS "Branch_clinicId_idx" ON "Branch" ("clinicId")`);
    // Receptionist — filialga bog'langan resepshn (applyBranchLock)
    for (const table of ['Doctor', 'Receptionist', 'Patient', 'Appointment', 'Transaction', 'Expense', 'Lead']) {
        await migrationStep(`${table}.branchId`, `ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "branchId" TEXT`);
        await migrationStep(`${table} branch index`, `CREATE INDEX IF NOT EXISTS "${table}_branchId_idx" ON "${table}" ("branchId")`);
    }
    // Kassa harakati va kassa izi — qaysi filial kassasi
    await migrationStep('CashMovement.branchId', `ALTER TABLE "CashMovement" ADD COLUMN IF NOT EXISTS "branchId" TEXT`);
    await migrationStep('CashMovement branch index', `CREATE INDEX IF NOT EXISTS "CashMovement_branchId_idx" ON "CashMovement" ("branchId")`);
    await migrationStep('CashAuditLog.branchId', `ALTER TABLE "CashAuditLog" ADD COLUMN IF NOT EXISTS "branchId" TEXT`);

    // --- DHP (Raqamli sog'liqni saqlash platformasi) uchun maydonlar ---
    // Bemor: pasport (JSHSHIR bo'lmaganda identifikator), viloyat/tuman SOATO kodi.
    // Shifokor: Practitioner profili tug'ilgan sana, jins, JSHSHIR; Argos — HRM xodim ID; mutaxassislik kodi.
    // Klinika: STIR (Organization identifikatori). Xizmat: SNOMED CT muolaja kodi.
    // Hammasi NULL bo'lishi mumkin — mavjud klinikalar uchun hech narsa o'zgarmaydi.
    for (const [table, col] of [
        ['Patient', 'passport'], ['Patient', 'regionCode'], ['Patient', 'districtCode'],
        ['Doctor', 'birthDate'], ['Doctor', 'gender'], ['Doctor', 'pinfl'], ['Doctor', 'argosId'], ['Doctor', 'specialtyCode'],
        ['Clinic', 'inn'],
        ['Service', 'snomedCode'],
    ] as const) {
        await migrationStep(`${table}.${col}`, `ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "${col}" TEXT`);
    }
    // DHP muhiti (playground/production) va sinxron navbati.
    // dmedEnabled/dmedApiKey/dmedApiSecret/dmedClinicId ustunlari DHP uchun qayta ishlatiladi.
    await migrationStep('Clinic.dhpEnvironment', `ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "dhpEnvironment" TEXT`);
    await migrationStep('DhpResourceLink table', `
        CREATE TABLE IF NOT EXISTS "DhpResourceLink" (
            "id"           TEXT NOT NULL PRIMARY KEY,
            "clinicId"     TEXT NOT NULL,
            "resourceType" TEXT NOT NULL,
            "localId"      TEXT NOT NULL,
            "remoteId"     TEXT,
            "versionId"    TEXT,
            "status"       TEXT NOT NULL DEFAULT 'pending',
            "attempts"     INTEGER NOT NULL DEFAULT 0,
            "lastError"    TEXT,
            "syncedAt"     TIMESTAMP(3),
            "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updatedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    `);
    await migrationStep('DhpResourceLink unique', `
        CREATE UNIQUE INDEX IF NOT EXISTS "DhpResourceLink_clinicId_resourceType_localId_key"
        ON "DhpResourceLink" ("clinicId", "resourceType", "localId")
    `);
    await migrationStep('DhpResourceLink status index', `
        CREATE INDEX IF NOT EXISTS "DhpResourceLink_clinicId_status_idx" ON "DhpResourceLink" ("clinicId", "status")
    `);

    // Shifokor tugagan qabulni kassaga uzatganini belgilash uchun.
    await migrationStep('Appointment.sentToCashierAt', `ALTER TABLE "Appointment" ADD COLUMN IF NOT EXISTS "sentToCashierAt" TIMESTAMP(3)`);

    // "Qabulga yozilganda" xabari uchun yozilgan vaqt. Transaction.createdAt
    // kabi avval DEFAULTsiz: eski qabullar NULL qoladi, aks holda trigger
    // yoqilganda barcha kelgusi qabullarga birdaniga SMS ketardi.
    await migrationStep('Appointment.bookedAt', `ALTER TABLE "Appointment" ADD COLUMN IF NOT EXISTS "bookedAt" TIMESTAMP(3)`);
    await migrationStep('Appointment.bookedAt default', `ALTER TABLE "Appointment" ALTER COLUMN "bookedAt" SET DEFAULT CURRENT_TIMESTAMP`);

    // To'lov qaysi kun tashrifi uchun ekani. Ilgari tashrif va to'lov faqat "shu bemor +
    // shu sana" bo'yicha bog'lanardi: qarz boshqa kuni to'langanda sana ko'chardi va
    // tashrif yana "to'lov kutilmoqda" bo'lib chiqardi (ikki marta pul so'rash xavfi).
    await migrationStep('Transaction.forDate', `ALTER TABLE "Transaction" ADD COLUMN IF NOT EXISTS "forDate" TEXT`);

    // Kassani yopishda rahbarga topshirilgan naqd (eski yopilishlarda 0 — avvalgidek hisob)
    await migrationStep('CashRegisterDay.handedOver', `ALTER TABLE "CashRegisterDay" ADD COLUMN IF NOT EXISTS "handedOver" DOUBLE PRECISION NOT NULL DEFAULT 0`);

    // Resepshnni Telegram botiga ulash. botManager bu ustunni allaqachon o'qiydi
    // (kontakt ulash oqimi, notifyReceptionists), lekin migratsiyasi yo'q edi —
    // shuning uchun prodda ustun bo'lmagan va o'sha kod jimgina xato berardi.
    await migrationStep('Receptionist.telegramChatId', `ALTER TABLE "Receptionist" ADD COLUMN IF NOT EXISTS "telegramChatId" TEXT`);

    // To'lanmagan yozuv ikki xil bo'ladi: ataylab qarzga yozilgani va shunchaki
    // hali puli kelmagani. Ilgari ikkalasi ham "qarz" deb ko'rsatilardi, chunki
    // farqini saqlaydigan joy yo'q edi. Endi to'lov oynasida "Qolgan qarzdorlik"
    // to'ldirilsa shu ustun true bo'ladi.
    await migrationStep('Transaction.isDebt', `ALTER TABLE "Transaction" ADD COLUMN IF NOT EXISTS "isDebt" BOOLEAN NOT NULL DEFAULT false`);
    // Eski yozuvlarda qarz ekanini faqat xizmat nomidagi "(Qarz)" belgisi bildiradi.
    // Qolganlari uchun qarz ekani aniq emas — ular "kutilmoqda" bo'lib qoladi.
    await migrationStep('Transaction.isDebt backfill', `
        UPDATE "Transaction" SET "isDebt" = true
        WHERE "isDebt" = false AND "status" IN ('Pending', 'Overdue') AND "service" LIKE '%(Qarz)%'
    `);

    // Xodim bildirishnomalari (ilovadagi qo'ng'iroq).
    await migrationStep('StaffNotification table', `
        CREATE TABLE IF NOT EXISTS "StaffNotification" (
            "id"            TEXT NOT NULL PRIMARY KEY,
            "clinicId"      TEXT NOT NULL,
            "recipientKey"  TEXT NOT NULL,
            "recipientRole" TEXT NOT NULL,
            "type"          TEXT NOT NULL,
            "title"         TEXT NOT NULL,
            "body"          TEXT,
            "link"          TEXT,
            "refId"         TEXT,
            "read"          BOOLEAN NOT NULL DEFAULT false,
            "readAt"        TIMESTAMP(3),
            "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    `);
    await migrationStep('StaffNotification unique', `
        CREATE UNIQUE INDEX IF NOT EXISTS "StaffNotification_recipientKey_type_refId_key"
        ON "StaffNotification" ("recipientKey", "type", "refId")
    `);
    await migrationStep('StaffNotification inbox index', `
        CREATE INDEX IF NOT EXISTS "StaffNotification_clinicId_recipientKey_read_idx"
        ON "StaffNotification" ("clinicId", "recipientKey", "read")
    `);
    await migrationStep('StaffNotification createdAt index', `
        CREATE INDEX IF NOT EXISTS "StaffNotification_createdAt_idx" ON "StaffNotification" ("createdAt")
    `);

    // O'zgarishlar jurnali (backend/audit.ts). Yangi jadval — mavjud ma'lumotga tegmaydi.
    await migrationStep('AuditLog table', `
        CREATE TABLE IF NOT EXISTS "AuditLog" (
            "id"        TEXT NOT NULL PRIMARY KEY,
            "clinicId"  TEXT NOT NULL,
            "actorId"   TEXT,
            "actorName" TEXT NOT NULL,
            "actorRole" TEXT NOT NULL,
            "action"    TEXT NOT NULL,
            "entity"    TEXT NOT NULL,
            "entityId"  TEXT,
            "summary"   TEXT NOT NULL,
            "changes"   TEXT,
            "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    `);
    await migrationStep('AuditLog clinic+date index', `
        CREATE INDEX IF NOT EXISTS "AuditLog_clinicId_createdAt_idx" ON "AuditLog" ("clinicId", "createdAt")
    `);

    await migrationStep('Clinic.dailyReportEnabled', `ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "dailyReportEnabled" BOOLEAN NOT NULL DEFAULT true`);
    await migrationStep('Clinic.dailyReportTime', `ALTER TABLE "Clinic" ADD COLUMN IF NOT EXISTS "dailyReportTime" TEXT NOT NULL DEFAULT '22:00'`);

    // --- Diagnostika qaydlari va yordam boti jadvallari (backend/support/schema.ts) ---
    // Hammasi yangi jadval — mavjud ma'lumotga tegmaydi. Jadval yaratilmasa ham
    // server ishlayveradi: bu modullar xatoni yutadi (diag.ts, support/).
    for (const step of SUPPORT_MIGRATIONS) await migrationStep(step.label, step.sql);

    // --- Payme buyurtma va tranzaksiyalari (backend/payme/schema.ts) — yangi jadvallar ---
    for (const step of PAYME_MIGRATIONS) await migrationStep(step.label, step.sql);

    // --- Instagram Direct: ulangan akkauntlar va yozishmalar (backend/instagram/schema.ts) ---
    for (const step of INSTAGRAM_MIGRATIONS) await migrationStep(step.label, step.sql);

    console.log('✅ Startup migrations applied');
}

/**
 * Prisma modeli bu ustunlarni SELECT qiladi — ustun bo'lmasa o'sha modelning
 * BARCHA so'rovlari xato beradi, ya'ni klinikalar uchun tizim ishlamay qoladi.
 * `migrationStep` xatoni yutib yuboradi, shuning uchun serverni ishga
 * tushirishdan oldin bu yerda majburiy tekshiramiz.
 */
const CRITICAL_COLUMNS: ReadonlyArray<{ table: string; column: string; type: string }> = [
    { table: 'Transaction', column: 'createdAt', type: 'TIMESTAMP(3)' },
    { table: 'Transaction', column: 'isDebt', type: 'BOOLEAN NOT NULL DEFAULT false' },
    { table: 'Appointment', column: 'sentToCashierAt', type: 'TIMESTAMP(3)' },
    { table: 'Appointment', column: 'bookedAt', type: 'TIMESTAMP(3)' },
    { table: 'Transaction', column: 'forDate', type: 'TEXT' },
    { table: 'CashRegisterDay', column: 'handedOver', type: 'DOUBLE PRECISION NOT NULL DEFAULT 0' },
    { table: 'Service', column: 'onePrice', type: 'BOOLEAN NOT NULL DEFAULT false' },
    { table: 'Clinic', column: 'dailyReportEnabled', type: 'BOOLEAN NOT NULL DEFAULT true' },
    { table: 'Clinic', column: 'dailyReportTime', type: "TEXT NOT NULL DEFAULT '22:00'" },
    // Prisma SubscriptionPayment'ni o'qiganda bu ustunni ham so'raydi: yo'q bo'lsa obuna to'lovlari ishlamaydi
    { table: 'SubscriptionPayment', column: 'externalId', type: 'TEXT' },
    // Prisma Receptionist'ni o'qiganda so'raydi: yo'q bo'lsa resepshn kira olmaydi (applyBranchLock)
    { table: 'Receptionist', column: 'branchId', type: 'TEXT' },
    // Prisma kassa yozuvlarini o'qiganda so'raydi: yo'q bo'lsa kassa ochilmaydi
    { table: 'CashRegisterDay', column: 'branchKey', type: "TEXT NOT NULL DEFAULT ''" },
    { table: 'CashMovement', column: 'branchId', type: 'TEXT' },
    { table: 'CashAuditLog', column: 'branchId', type: 'TEXT' },
];

async function verifyCriticalSchema(): Promise<boolean> {
    for (const { table, column, type } of CRITICAL_COLUMNS) {
        let ok = false;
        for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
            if (await columnExists(table, column)) { ok = true; break; }
            console.error(`⚠️ "${table}"."${column}" topilmadi (urinish ${attempt}/3), qayta urinilmoqda...`);
            await migrationStep(`${table}.${column} (retry)`, `ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "${column}" ${type}`);
            await new Promise(r => setTimeout(r, 2000));
        }
        if (!ok && !(await columnExists(table, column))) {
            console.error(`❌ KRITIK: "${table}"."${column}" ustunini qo'shib bo'lmadi.`);
            return false;
        }
    }
    return true;
}

console.log('🚀 Server is initializing...');
runStartupMigrations()
    .then(verifyCriticalSchema)
    .then((ok) => {
        if (!ok) {
            // Ataylab ishga tushmaymiz: buzuq versiya trafik olgandan ko'ra,
            // deploy muvaffaqiyatsiz bo'lib eski versiya ishlab turgani xavfsizroq.
            console.error('❌ Majburiy ustunlar yetishmayapti. Server ishga tushirilmaydi.');
            process.exit(1);
        }
        app.listen(PORT, () => {
            console.log(`✅ Server successfully started on port ${PORT}`);
        });
        // Jadvallar tayyor bo'lgach: bilim bazasini yangilaydi va yordam botini
        // ishga tushiradi. Xato tashlamaydi — bot ishlamasa ham CRM ishlaydi.
        void support.start();
    })
    .catch((err: any) => {
        console.error('❌ Ishga tushirishda kutilmagan xatolik:', err);
        process.exit(1);
    });
