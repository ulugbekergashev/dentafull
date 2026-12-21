// ─── DentaCRM'ning o'z Instagram'i (sotuv) — Zernio orqali ───────────────────
// @denta_crm'ga yozgan klinikalarga AI sotuv menejeri javob beradi, raqam yozilsa —
// SuperAdmin > Lidlar. Xabarlar Zernio webhook'i bilan keladi (instagram/salesRoutes.ts),
// javob Zernio API orqali ketadi (instagram/zernioApi.ts).
//
// Sozlama PlatformSetting'da; SuperAdmin > Lidlar > «Instagram AI» kartasidan boshqariladi.

import { randomBytes } from 'crypto';
import { ZERNIO_WEBHOOK_PATH } from './config';
import { splitForInstagram } from './graph';
import { DISCONNECTED_PROBLEM, createInbox, type InboxDeps } from './inbox';
import { validStandardWebhook, type StandardWebhookHeaders } from './signing';
import type { IgAccount, InstagramStore } from './store';
import { createZernioClient, type ZernioAccount } from './zernioApi';

/** Sotuv Instagram'i yozishmalari InstagramMessage'da shu «klinika» nomi bilan saqlanadi */
export const SALES_INSTAGRAM_ID = 'dentacrm-sales';
export const SALES_SETTING_KEY = 'instagram_sales_zernio';
/** Zernio'da bir nechta Instagram bo'lsa (klinikalar ham ulansa) — sotuvniki shu */
const SALES_USERNAME = 'denta_crm';

const WEBHOOK_EVENTS = ['message.received', 'message.sent', 'account.connected', 'account.disconnected'];
/** Server soati bilan farq: ulangan zahoti yozilgan xabar «eski» bo'lib qolmasin */
const CLOCK_SKEW_MS = 2 * 60_000;
/** Shundan ko'p kechikkan xabar (server o'chiq bo'lgan) o'z vaqti bilan yoziladi */
const LATE_MS = 5 * 60_000;
/** Javobsiz qolganlar server ishga tushgach shuncha vaqtdan keyin tiklanadi */
const RECOVERY_DELAY_MS = 60_000;
const PEOPLE_CACHE_SIZE = 5_000;
const MAX_TEST_CHATS = 20;
/** Sinov rejimida shu so'zning o'zini yozgan suhbatga AI javob beradi */
const TEST_WORD = /^\s*(test|sinov|тест|синов)[\s.!]*$/i;

export type SalesMode = 'off' | 'test' | 'all';
export const isSalesMode = (v: unknown): v is SalesMode => v === 'off' || v === 'test' || v === 'all';

interface SalesSettings {
    apiKey: string;
    accountId: string;
    profileId: string;
    username: string | null;
    webhookSecret: string;
    /** off — AI jim; test — faqat sinov suhbatlariga; all — hammaga */
    mode: SalesMode;
    /** Rejim oxirgi marta o'zgargan payt: undan oldingi savollarga kechikib javob ketmaydi */
    modeAt: string;
    /** «test» deb yozgan suhbatlar (Instagram'dagi odam id'si) */
    testChats: string[];
    problem: string | null;
    /** Shundan oldingi xabarlar o'qilmaydi */
    connectedAt: string;
}

export interface SalesStatus {
    connected: boolean;
    username: string | null;
    mode: SalesMode;
    testChats: number;
    problem: string | null;
    connectedAt: string | null;
    lastEventAt: string | null;
}

export interface SalesInstagramDeps extends Pick<InboxDeps, 'ai' | 'onLead' | 'onLog' | 'systemPrompt' | 'debounceMs' | 'now'> {
    store: InstagramStore;
    getSetting(key: string): Promise<string | null>;
    setSetting(key: string, value: string | null): Promise<void>;
    /** AI'ga beriladigan ma'lumot (narxlar, imkoniyatlar) */
    profile(): Promise<string>;
    /** Backend'ning ochiq manzili — Zernio xabarlarni shu yerga yuboradi */
    publicApiUrl: string;
    fetchFn?: typeof fetch;
    apiBase?: string;
    retryDelayMs?: number;
}

/** Zernio v2 hodisasining bizga kerakli qismi. Tashqi ma'lumot — hammasi ixtiyoriy deb qaraladi */
interface ZernioEvent {
    type?: string;
    test?: boolean;
    data?: {
        conversation?: { id?: string; participantId?: string | null; platformConversationId?: string };
        metadata?: { standby?: boolean } | null;
        object?: {
            id?: string;
            accountId?: string;
            platform?: string;
            profileId?: string;
            username?: string | null;
            message?: string | null;
            senderName?: string | null;
            sentVia?: string | null;
            sentAt?: string;
            createdAt?: string;
            attachments?: unknown[];
            isStoryMention?: boolean;
        };
    };
}

/** Telefondagi Instagram'dan (null) yoki Zernio oynasidan (human) yozilgan — egasining o'z javobi */
const isOwnerMessage = (sentVia: string | null | undefined): boolean => sentVia == null || sentVia === 'human';

export const createSalesInstagram = (deps: SalesInstagramDeps) => {
    const now = deps.now ?? Date.now;
    const webhookUrl = deps.publicApiUrl ? `${deps.publicApiUrl}${ZERNIO_WEBHOOK_PATH}` : '';
    const clientFor = (apiKey: string) => createZernioClient(apiKey, { fetchFn: deps.fetchFn, base: deps.apiBase, retryDelayMs: deps.retryDelayMs });
    const people = new Map<string, { name: string | null; username: string | null }>();
    /** Zernio'dagi boshqa akkauntlar — ularning xabari bizniki emas */
    const otherAccounts = new Set<string>();
    let settingsQueue: Promise<unknown> = Promise.resolve();
    let lastEventAt: string | null = null;

    const readSettings = async (): Promise<SalesSettings | null> => {
        const raw = await deps.getSetting(SALES_SETTING_KEY);
        if (!raw) return null;
        try {
            const s = JSON.parse(raw);
            return s && typeof s.apiKey === 'string' && typeof s.accountId === 'string' && typeof s.webhookSecret === 'string' && isSalesMode(s.mode) ? s : null;
        } catch {
            return null;
        }
    };
    const writeSettings = (s: SalesSettings | null) => deps.setSetting(SALES_SETTING_KEY, s ? JSON.stringify(s) : null);
    /** O'zgarishlar navbat bilan: bir vaqtda kelgan webhook egasi bosgan «O'chiq»ni qaytarib qo'ymasin */
    const updateSettings = (change: (s: SalesSettings) => Partial<SalesSettings>): Promise<void> => {
        const next = settingsQueue.then(async () => {
            const s = await readSettings();
            if (s) await writeSettings({ ...s, ...change(s) });
        });
        settingsQueue = next.catch(() => undefined);
        return next;
    };

    const toAccount = (s: SalesSettings): IgAccount => ({
        clinicId: SALES_INSTAGRAM_ID,
        igUserId: `zernio:${s.accountId}`,
        username: s.username,
        accessToken: s.apiKey,
        tokenExpiresAt: null,
        autoReply: s.mode !== 'off',
        problem: s.problem,
        connectedAt: new Date(s.connectedAt),
    });

    // Inbox InstagramAccount jadvali o'rniga sozlamadan o'qiydi; tiklash faqat shu «klinika» bo'yicha
    const store: InstagramStore = {
        ...deps.store,
        accountByClinic: async () => {
            const s = await readSettings();
            return s ? toAccount(s) : null;
        },
        setProblem: (_clinicId: string, problem: string | null) => updateSettings(() => ({ problem })),
        unansweredThreads: async (since: Date, until: Date, limit?: number) => {
            const s = await readSettings();
            if (!s) return [];
            const from = new Date(Math.max(since.getTime(), new Date(s.modeAt).getTime()));
            return deps.store.unansweredThreadsOf(SALES_INSTAGRAM_ID, from, until, limit);
        },
    };

    const graph = {
        async profile() { return { name: null, username: null }; },
        async sendText(apiKey: string, igsid: string, text: string) {
            const s = await readSettings();
            if (!s) throw new Error('Instagram uzilgan');
            const client = clientFor(apiKey);
            const sent: { text: string; mid: string | null }[] = [];
            for (const part of splitForInstagram(text)) {
                try {
                    sent.push({ text: part, mid: await client.send(s.accountId, igsid, part) });
                } catch (e) {
                    // Birinchi qism ketgan bo'lsa u yoziladi: aks holda tiklash hammasini qayta yuborardi
                    if (!sent.length) throw e;
                    console.error('[instagram-sales] javobning davomi ketmadi:', (e as Error).message);
                    break;
                }
            }
            return sent;
        },
    };

    const inbox = createInbox({
        store,
        graph,
        ai: deps.ai,
        clinicName: async () => 'DentaCRM',
        clinicProfile: () => deps.profile(),
        clinicKey: async () => null,
        onLead: deps.onLead,
        onLog: deps.onLog,
        systemPrompt: deps.systemPrompt,
        aiLabel: 'instagram-sales',
        mayReply: async (_clinicId, igsid, messageAt) => {
            const s = await readSettings();
            if (!s || messageAt.getTime() < new Date(s.modeAt).getTime()) return false;
            return s.mode === 'all' || (s.mode === 'test' && s.testChats.includes(igsid));
        },
        debounceMs: deps.debounceMs,
        now: deps.now,
    });

    /** Webhook'da @username kelmaydi — suhbatdan olinadi (lidda menejerga kerak). Topilmasa ham xabar yoziladi */
    const personOf = async (s: SalesSettings, igsid: string, conversationId: string | undefined) => {
        const hit = people.get(igsid);
        if (hit || !conversationId) return hit ?? { name: null, username: null };
        try {
            const p = await clientFor(s.apiKey).participant(conversationId);
            if (people.size >= PEOPLE_CACHE_SIZE) people.clear();
            people.set(igsid, p);
            return p;
        } catch (e) {
            console.error('[instagram-sales] ism olinmadi:', (e as Error).message);
            return { name: null, username: null };
        }
    };

    /**
     * Suhbatdagi tartib yetib kelgan vaqt bo'yicha: AI javobidan bir soniya oldin yozilgan savol
     * keyin yetib kelsa, u «javob berilgan» bo'lib qolmasin. Ko'p kechikkani — o'z vaqti bilan.
     */
    const orderTime = (sentAt: number): Date => new Date(now() - sentAt > LATE_MS ? sentAt : now());

    /** Qayta ulanganda Zernio akkaunt id'sini almashtirishi mumkin — o'zimizniki bo'lsa yangisi olinadi */
    const isOurAccount = async (s: SalesSettings, accountId: string | undefined): Promise<boolean> => {
        if (!accountId || accountId === s.accountId) return !!accountId;
        if (otherAccounts.has(accountId)) return false;
        const found = (await clientFor(s.apiKey).accounts()).find(a => a.id === accountId);
        if (found?.platform !== 'instagram' || !s.username || found.username !== s.username) {
            otherAccounts.add(accountId);
            return false;
        }
        await updateSettings(() => ({ accountId, problem: null }));
        return true;
    };

    const onMessage = async (s: SalesSettings, e: ZernioEvent): Promise<void> => {
        const m = e.data?.object;
        const conversation = e.data?.conversation;
        const igsid = conversation?.participantId || conversation?.platformConversationId;
        if (!m?.id || !igsid || e.data?.metadata?.standby || m.isStoryMention || !(await isOurAccount(s, m.accountId))) return;
        const text = (m.message ?? '').trim() || (m.attachments?.length ? '[rasm yoki fayl]' : '');
        const sentAt = new Date(m.sentAt || m.createdAt || now()).getTime();
        if (!text || !Number.isFinite(sentAt) || sentAt < new Date(s.connectedAt).getTime() - CLOCK_SKEW_MS) return;
        // id — Instagram'niki: yuborgan javobimizning id'si bilan bir xil, aks-sado shundan ham taniladi
        const base = { igsid, mid: m.id, text, at: orderTime(sentAt) };

        if (e.type === 'message.sent') {
            if (isOwnerMessage(m.sentVia)) await inbox.ingest(toAccount(s), { ...base, from: 'owner' });
            // O'z javobimiz: odatda allaqachon yozilgan (id bir xil), yozilmay qolgan bo'lsa — shu yerda yoziladi
            else await deps.store.addMessage({ clinicId: SALES_INSTAGRAM_ID, igsid, direction: 'ai', text, mid: m.id, at: base.at });
            return;
        }
        if (s.mode === 'test' && TEST_WORD.test(text) && !s.testChats.includes(igsid)) {
            await updateSettings(cur => ({ testChats: [...cur.testChats.filter(c => c !== igsid), igsid].slice(-MAX_TEST_CHATS) }));
        }
        const who = await personOf(s, igsid, conversation?.id);
        await inbox.ingest(toAccount(s), { ...base, from: 'customer', name: m.senderName || who.name, username: who.username });
    };

    /** Zernio akkaunt holatini xabar qildi: uzildi yoki (yangi id bilan) qayta ulandi */
    const onAccount = async (s: SalesSettings, e: ZernioEvent): Promise<void> => {
        const a = e.data?.object;
        if (!a?.id || a.platform !== 'instagram') return;
        if (e.type === 'account.disconnected') {
            if (a.id === s.accountId) await updateSettings(() => ({ problem: DISCONNECTED_PROBLEM }));
            return;
        }
        const accountId = a.id;
        if (accountId === s.accountId || (a.username && a.username === s.username)) await updateSettings(() => ({ accountId, problem: null }));
    };

    const handleEvent = async (raw: unknown): Promise<void> => {
        const e = raw as ZernioEvent | null;
        if (!e || typeof e !== 'object' || e.test) return;
        const s = await readSettings();
        if (!s) return;
        lastEventAt = new Date(now()).toISOString();
        if (e.type === 'message.received' || e.type === 'message.sent') await onMessage(s, e);
        else if (e.type === 'account.connected' || e.type === 'account.disconnected') await onAccount(s, e);
    };

    const pickAccount = (accounts: ZernioAccount[]): ZernioAccount => {
        const instagrams = accounts.filter(a => a.platform === 'instagram');
        const found = instagrams.find(a => a.username === SALES_USERNAME) ?? (instagrams.length === 1 ? instagrams[0] : null);
        if (!found) throw new Error("Zernio'da Instagram akkaunti topilmadi — avval Instagram'ni Zernio'ga ulang");
        return found;
    };

    /** Shu manzilga ochilgan webhook'larni o'chiradi (har xabar ikki marta kelmasin) */
    const removeWebhooks = async (client: ReturnType<typeof clientFor>, exceptId?: string): Promise<void> => {
        for (const w of await client.webhooks()) {
            if (w.url === webhookUrl && w.id !== exceptId) await client.deleteWebhook(w.id);
        }
    };

    const status = async (): Promise<SalesStatus> => {
        const s = await readSettings();
        return {
            connected: !!s,
            username: s?.username ?? null,
            mode: s?.mode ?? 'off',
            testChats: s?.testChats.length ?? 0,
            problem: s?.problem ?? null,
            connectedAt: s?.connectedAt ?? null,
            lastEventAt,
        };
    };

    return {
        inbox,
        status,
        handleEvent,

        /** Kalitni tekshiradi, Instagram'ni topadi va xabarlar keladigan webhook'ni ochadi */
        async connect(apiKey: string): Promise<SalesStatus> {
            const key = apiKey.trim();
            if (!key) throw new Error('API kaliti kiritilmadi');
            if (!webhookUrl) throw new Error("Serverning ochiq manzili sozlanmagan (PUBLIC_API_BASE_URL)");
            const client = clientFor(key);
            const accounts = await client.accounts().catch(e => { throw new Error(`Zernio kaliti tekshirilmadi: ${(e as Error).message}`); });
            const account = pickAccount(accounts);
            const old = await readSettings();
            const same = old?.accountId === account.id ? old : null;
            const at = new Date(now()).toISOString();
            // Sir o'zimizniki va avval saqlanadi: webhook ochilgan zahoti kelgan xabar ham tanilsin
            const next: SalesSettings = {
                apiKey: key,
                accountId: account.id,
                profileId: account.profileId,
                username: account.username || null,
                webhookSecret: old?.webhookSecret ?? `whsec_${randomBytes(32).toString('base64')}`,
                mode: same?.mode ?? 'test',
                modeAt: same?.modeAt ?? at,
                testChats: same?.testChats ?? [],
                problem: null,
                connectedAt: same?.connectedAt ?? at,
            };
            await writeSettings(next);
            try {
                const created = await client.createWebhook({ name: 'DentaCRM', url: webhookUrl, secret: next.webhookSecret, events: WEBHOOK_EVENTS, profileIds: [account.profileId] });
                // Eskisi qolib ketsa ham zarari yo'q: takror xabar id bo'yicha tushib qoladi
                await removeWebhooks(client, created.id).catch(e => console.error('[instagram-sales] eski webhook o\'chmadi:', (e as Error).message));
            } catch (e) {
                await writeSettings(old);
                throw e;
            }
            return status();
        },

        async setMode(mode: SalesMode): Promise<SalesStatus> {
            await updateSettings(s => (s.mode === mode ? {} : { mode, modeAt: new Date(now()).toISOString() }));
            return status();
        },

        /** Uzadi. Zernio javob bermasa ham bizda o'chadi — begona imzoli xabarlar qabul qilinmaydi */
        async disconnect(): Promise<void> {
            const s = await readSettings();
            await writeSettings(null);
            if (s) await removeWebhooks(clientFor(s.apiKey)).catch(e => console.error('[instagram-sales] webhook o\'chmadi:', (e as Error).message));
        },

        /**
         * Zernio webhook'i. Natija — HTTP holati: 2xx bo'lmasa Zernio xabarni qayta yuboradi
         * (401/400 dan tashqari), shuning uchun baza xatosida xabar yo'qolmaydi.
         */
        async handleWebhook(rawBody: Buffer, headers: StandardWebhookHeaders): Promise<200 | 400 | 401 | 503> {
            const s = await readSettings();
            if (!s) return 503;
            if (!validStandardWebhook(rawBody, headers, s.webhookSecret)) return 401;
            let event: unknown;
            try {
                event = JSON.parse(rawBody.toString('utf8'));
            } catch {
                return 400;
            }
            await handleEvent(event);
            return 200;
        },

        /** Server qayta ishga tushganda javobsiz qolgan suhbatlar */
        start(): void {
            setTimeout(() => { inbox.recover().catch(e => console.error('[instagram-sales] tiklash:', (e as Error).message)); }, RECOVERY_DELAY_MS).unref?.();
        },
    };
};

export type SalesInstagram = ReturnType<typeof createSalesInstagram>;
