// ─── Instagram SendPulse orqali (Meta ilovasisiz) ────────────────────────────
// DentaCRM'ning o'z @Instagram'i SendPulse'ga «Instagram Login» bilan ulangan.
// SendPulse bepul tarifida webhook yo'q — shuning uchun har bir necha soniyada
// suhbatlar ro'yxati so'raladi, yangi xabarlar Instagram inbox'iga (AI javobi,
// raqam → lid) beriladi, javob SendPulse API orqali yuboriladi.
//
// Sozlama (API kaliti) PlatformSetting'da saqlanadi — SuperAdmin kiritadi.

import { InstagramApiError, splitForInstagram } from './graph';
import { createInbox, type InboxDeps, type IncomingMessage } from './inbox';
import type { IgAccount, InstagramStore } from './store';

const API_BASE = 'https://api.sendpulse.com';
const REQUEST_TIMEOUT_MS = 15_000;
/** Bitta so'rovda ko'riladigan suhbatlar va har suhbatdan oxirgi xabarlar */
const CHATS_PER_POLL = 50;
const MESSAGES_PER_CHAT = 20;
const DEFAULT_POLL_MS = 8_000;
/** SendPulse va server soatlari farqi: ulangan zahoti yozilgan xabar «eski» bo'lib qolmasin */
const CLOCK_SKEW_MS = 2 * 60_000;
/** Bir xil xatoni jurnalga shundan tez-tez yozmaymiz */
const ERROR_LOG_EVERY_MS = 10 * 60_000;
/** SendPulse kaliti yaroqsiz (401) — inbox buni «ulanish uzilgan» deb biladi */
const UNAUTHORIZED_CODE = 190;

/** Sotuv Instagram'i yozishmalari InstagramMessage'da shu «klinika» nomi bilan saqlanadi */
export const SALES_INSTAGRAM_ID = 'dentacrm-sales';
export const SALES_SETTING_KEY = 'instagram_sales_sendpulse';

const ATTACHMENT_TYPES = new Set(['image', 'video', 'audio', 'document', 'attachments']);
/** Bizning API orqali yuborgan javoblarimiz — qayta o'qilmaydi */
const OUR_CHANNELS = new Set(['api']);
/** Egasi Instagram ilovasidan (echo) yoki SendPulse oynasidan (operator) o'zi yozgan javob */
const OWNER_CHANNELS = new Set(['echo', 'ma_chat']);

// ─── API mijozi ──────────────────────────────────────────────────────────────

export interface SpBot { id: string; name?: string; status?: number; channel_data?: { ig_user?: { id?: number | string; name?: string; username?: string } } }
export interface SpContact { id: string; channel_data?: { name?: string; user_name?: string; first_name?: string | null; last_name?: string | null } }
export interface SpMessage {
    id: string;
    contact_id?: string;
    type?: string;
    direction?: number;
    channel?: string | null;
    data?: { text?: string; message_id?: string } | unknown[];
    created_at?: string;
}
export interface SpChat { contact?: SpContact; inbox_last_message?: SpMessage | null }

export const createSendPulseClient = (apiKey: string, fetchFn: typeof fetch = fetch, base = API_BASE) => {
    const call = async (method: string, path: string, body?: unknown): Promise<any> => {
        const res = await fetchFn(base + path, {
            method,
            headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json', accept: 'application/json' },
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        const text = await res.text();
        let json: any = null;
        try { json = JSON.parse(text); } catch { /* JSON emas */ }
        if (!res.ok || json?.success === false) {
            const msg = String(json?.message || json?.error || text || res.statusText).slice(0, 200);
            throw new InstagramApiError(`SendPulse ${res.status}: ${msg}`, res.status === 401 ? UNAUTHORIZED_CODE : res.status);
        }
        return json;
    };
    return {
        async bots(): Promise<SpBot[]> {
            return (await call('GET', '/instagram/bots'))?.data ?? [];
        },
        async chats(botId: string, size = CHATS_PER_POLL): Promise<SpChat[]> {
            return (await call('GET', `/instagram/chats?bot_id=${encodeURIComponent(botId)}&size=${size}`))?.data ?? [];
        },
        /** Eng yangisi birinchi */
        async messages(contactId: string, size = MESSAGES_PER_CHAT): Promise<SpMessage[]> {
            return (await call('GET', `/instagram/chats/messages?contact_id=${encodeURIComponent(contactId)}&size=${size}&order=desc`))?.data ?? [];
        },
        async send(contactId: string, texts: string[]): Promise<void> {
            await call('POST', '/instagram/contacts/send', {
                contact_id: contactId,
                messages: texts.map(text => ({ type: 'text', message: { text } })),
            });
        },
    };
};

export type SendPulseClient = ReturnType<typeof createSendPulseClient>;

// ─── SendPulse xabari → inbox xabari ─────────────────────────────────────────

const textOf = (m: SpMessage): string => {
    const data = m.data && !Array.isArray(m.data) ? m.data : null;
    const text = typeof data?.text === 'string' ? data.text.trim() : '';
    if (text) return text;
    return ATTACHMENT_TYPES.has(String(m.type)) ? '[rasm yoki fayl]' : '';
};

/** null — bu xabar AI uchun emas (bizning javobimiz, avtomatika, reaksiya va h.k.) */
export const toIncoming = (m: SpMessage, contact: SpContact): IncomingMessage | null => {
    const text = textOf(m);
    const at = m.created_at ? new Date(m.created_at) : null;
    if (!text || !m.id || !at || Number.isNaN(at.getTime())) return null;
    const name = contact.channel_data?.name
        || [contact.channel_data?.first_name, contact.channel_data?.last_name].filter(Boolean).join(' ')
        || null;
    const base = { igsid: contact.id, mid: `sp:${m.id}`, text, at, name, username: contact.channel_data?.user_name || null };
    if (m.direction === 1) return { ...base, from: 'customer' };
    if (m.direction === 2 && !OUR_CHANNELS.has(String(m.channel)) && OWNER_CHANNELS.has(String(m.channel))) return { ...base, from: 'owner' };
    return null;
};

// ─── Sozlama ─────────────────────────────────────────────────────────────────

export interface SalesSettings {
    apiKey: string;
    botId: string;
    username: string | null;
    autoReply: boolean;
    problem: string | null;
    /** Shundan oldingi xabarlar o'qilmaydi (ulashdan oldingi eski yozishmalarga javob berilmaydi) */
    connectedAt: string;
}

export interface SalesStatus {
    connected: boolean;
    username: string | null;
    autoReply: boolean;
    problem: string | null;
    connectedAt: string | null;
    lastPollAt: string | null;
    lastError: string | null;
}

export interface SalesInstagramDeps extends Pick<InboxDeps, 'ai' | 'onLead' | 'onLog' | 'systemPrompt' | 'debounceMs' | 'now'> {
    store: InstagramStore;
    getSetting(key: string): Promise<string | null>;
    setSetting(key: string, value: string | null): Promise<void>;
    /** AI'ga beriladigan ma'lumot (narxlar, imkoniyatlar) */
    profile(): Promise<string>;
    fetchFn?: typeof fetch;
    apiBase?: string;
    pollMs?: number;
}

// ─── Modul ───────────────────────────────────────────────────────────────────

export const createSalesInstagram = (deps: SalesInstagramDeps) => {
    const now = deps.now ?? Date.now;
    const pollMs = deps.pollMs ?? DEFAULT_POLL_MS;
    const clientFor = (apiKey: string) => createSendPulseClient(apiKey, deps.fetchFn, deps.apiBase);
    /** contactId → oxirgi ko'rilgan xabar vaqti (har so'rovda hamma suhbat qayta o'qilmasin) */
    const seen = new Map<string, number>();
    let timer: NodeJS.Timeout | null = null;
    let busy = false;
    let lastPollAt: string | null = null;
    let lastError: string | null = null;
    let lastErrorLoggedAt = 0;

    const readSettings = async (): Promise<SalesSettings | null> => {
        const raw = await deps.getSetting(SALES_SETTING_KEY);
        if (!raw) return null;
        try {
            const s = JSON.parse(raw);
            return s && typeof s.apiKey === 'string' && typeof s.botId === 'string' ? s : null;
        } catch {
            return null;
        }
    };
    const writeSettings = (s: SalesSettings | null) => deps.setSetting(SALES_SETTING_KEY, s ? JSON.stringify(s) : null);

    const toAccount = (s: SalesSettings): IgAccount => ({
        clinicId: SALES_INSTAGRAM_ID,
        igUserId: `sendpulse:${s.botId}`,
        username: s.username,
        accessToken: s.apiKey,
        tokenExpiresAt: null,
        autoReply: s.autoReply,
        problem: s.problem,
        connectedAt: new Date(s.connectedAt),
    });

    const setProblem = async (problem: string | null) => {
        const s = await readSettings();
        if (s && s.problem !== problem) await writeSettings({ ...s, problem });
    };

    // Inbox InstagramAccount jadvali o'rniga sozlamadan o'qiydi; tiklash faqat shu «klinika» bo'yicha
    const store: InstagramStore = {
        ...deps.store,
        accountByClinic: async (clinicId: string) => {
            if (clinicId !== SALES_INSTAGRAM_ID) return null;
            const s = await readSettings();
            return s ? toAccount(s) : null;
        },
        setProblem: async (clinicId: string, problem: string | null) => {
            if (clinicId === SALES_INSTAGRAM_ID) await setProblem(problem);
        },
        unansweredThreads: (since: Date, until: Date, limit?: number) =>
            deps.store.unansweredThreadsOf(SALES_INSTAGRAM_ID, since, until, limit),
    };

    const graph = {
        async profile() { return { name: null, username: null }; },
        async sendText(apiKey: string, contactId: string, text: string) {
            const parts = splitForInstagram(text);
            await clientFor(apiKey).send(contactId, parts);
            return parts.map(part => ({ text: part, mid: null }));
        },
    };

    let refreshThreadImpl: (clinicId: string, igsid: string) => Promise<void> = async () => undefined;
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
        refreshThread: (clinicId, igsid) => refreshThreadImpl(clinicId, igsid),
        debounceMs: deps.debounceMs,
        now: deps.now,
    });

    const noteError = (e: unknown) => {
        lastError = (e as Error).message;
        if (now() - lastErrorLoggedAt > ERROR_LOG_EVERY_MS) {
            lastErrorLoggedAt = now();
            console.error('[instagram-sales] SendPulse:', lastError);
        }
    };

    /**
     * Bitta suhbatning yangi xabarlarini inbox'ga beradi. Vaqt — o'qilgan payt (SendPulse vaqti emas):
     * so'rov kechikishi tufayli kech o'qilgan xabar suhbatda AI javobidan oldin turib qolmasin
     * (aks holda «oxirgi xabar mijozniki emas» deb javobsiz qolardi). Takrorlar mid bo'yicha tushadi.
     */
    const syncContact = async (s: SalesSettings, client: SendPulseClient, contact: SpContact): Promise<number> => {
        const since = new Date(s.connectedAt).getTime() - CLOCK_SKEW_MS;
        const acc = toAccount(s);
        const fresh = (await client.messages(contact.id))
            .map(m => toIncoming(m, contact))
            .filter((m): m is IncomingMessage => !!m && m.at.getTime() >= since)
            .sort((a, b) => a.at.getTime() - b.at.getTime());
        const base = now();
        let i = 0;
        for (const m of fresh) await inbox.ingest(acc, { ...m, at: new Date(base + i++) });
        return fresh.length;
    };

    /** Bitta so'rov: yangi xabarlarni inbox'ga beradi. Sinovda to'g'ridan-to'g'ri chaqiriladi */
    const poll = async (): Promise<number> => {
        const s = await readSettings();
        if (!s) return 0;
        const client = clientFor(s.apiKey);
        const since = new Date(s.connectedAt).getTime() - CLOCK_SKEW_MS;
        let chats: SpChat[];
        try {
            chats = await client.chats(s.botId);
        } catch (e) {
            noteError(e);
            if ((e as InstagramApiError).code === UNAUTHORIZED_CODE) await setProblem('SendPulse kaliti yaroqsiz — qayta ulang');
            return 0;
        }
        let ingested = 0;
        let failed = false;
        for (const chat of chats) {
            const contact = chat.contact;
            const lastAt = chat.inbox_last_message?.created_at ? new Date(chat.inbox_last_message.created_at).getTime() : NaN;
            if (!contact?.id || !Number.isFinite(lastAt) || lastAt < since) continue;
            if (lastAt <= (seen.get(contact.id) ?? since - 1)) continue;
            // Bitta suhbatdagi xato qolganlarini to'smaydi; bu suhbat keyingi so'rovda qayta o'qiladi
            try {
                ingested += await syncContact(s, client, contact);
                seen.set(contact.id, lastAt);
            } catch (e) {
                failed = true;
                noteError(e);
            }
        }
        lastPollAt = new Date(now()).toISOString();
        if (!failed) lastError = null;
        if (s.problem) await setProblem(null);
        if (seen.size > 5000) seen.clear();
        return ingested;
    };

    /** Javobdan oldin: egasi bu orada Instagram'dan o'zi yozgan bo'lsa — ko'rinsin */
    refreshThreadImpl = async (_clinicId: string, contactId: string) => {
        const s = await readSettings();
        if (!s) return;
        await syncContact(s, clientFor(s.apiKey), { id: contactId }).catch(e => noteError(e));
    };

    return {
        inbox,
        poll,

        async status(): Promise<SalesStatus> {
            const s = await readSettings();
            return {
                connected: !!s,
                username: s?.username ?? null,
                autoReply: s?.autoReply ?? false,
                problem: s?.problem ?? null,
                connectedAt: s?.connectedAt ?? null,
                lastPollAt,
                lastError,
            };
        },

        /** Kalitni tekshiradi va Instagram botini topadi */
        async connect(apiKey: string): Promise<SalesStatus> {
            const key = apiKey.trim();
            if (!key) throw new Error('API kaliti kiritilmadi');
            const bots = await clientFor(key).bots();
            const bot = bots.find(b => b.channel_data?.ig_user) ?? bots[0];
            if (!bot?.id) throw new Error('SendPulse\'da Instagram boti topilmadi — avval Instagram\'ni SendPulse\'ga ulang');
            const old = await readSettings();
            await writeSettings({
                apiKey: key,
                botId: bot.id,
                username: bot.channel_data?.ig_user?.username || bot.name || null,
                autoReply: old?.autoReply ?? true,
                problem: null,
                connectedAt: old?.botId === bot.id ? old.connectedAt : new Date(now()).toISOString(),
            });
            seen.clear();
            return this.status();
        },

        async setAutoReply(autoReply: boolean): Promise<SalesStatus> {
            const s = await readSettings();
            if (s) await writeSettings({ ...s, autoReply });
            return this.status();
        },

        async disconnect(): Promise<void> {
            await writeSettings(null);
            seen.clear();
        },

        start(): void {
            if (timer) return;
            const tick = async () => {
                if (busy) return;
                busy = true;
                try { await poll(); } finally { busy = false; }
            };
            timer = setInterval(() => { void tick(); }, pollMs);
            timer.unref?.();
            // Server qayta ishga tushganda javobsiz qolganlar
            setTimeout(() => { inbox.recover().catch(e => noteError(e)); }, 60_000).unref?.();
        },

        stop(): void {
            if (timer) clearInterval(timer);
            timer = null;
            inbox.stop();
        },
    };
};

export type SalesInstagram = ReturnType<typeof createSalesInstagram>;
