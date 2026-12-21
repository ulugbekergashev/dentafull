// ─── Instagram: kelgan xabarlarga ishlov ─────────────────────────────────────
// Meta webhook → xabar bazaga → (bir necha soniya kutib, bo'lib-bo'lib yozilgan
// xabarlar yig'iladi) → AI javobi → Direct'ga. Telefon raqami yozilsa — lid.

import type { InstagramGraph } from './graph';
import { InstagramApiError, splitForInstagram } from './graph';
import type { IgAccount, InstagramStore } from './store';
import { REPLY_MAX_TOKENS, cleanReply, extractUzPhone, patientSystemPrompt, publicProfile, toChatTurns, type ChatTurn } from './reply';

const HOUR_MS = 3_600_000;
/** Mijoz ketma-ket yozadi — oxirgi xabardan keyin shuncha kutib, bitta javob */
const DEFAULT_DEBOUNCE_MS = 4_000;
/** Klinika xodimi telefondan o'zi javob yozsa — AI shu suhbatda shuncha jim turadi */
const OWNER_PAUSE_MS = 2 * HOUR_MS;
/** Bitta mijozga soatiga ko'pi bilan shuncha AI xabari (sikl va xarajatdan himoya) */
const MAX_AI_REPLIES_PER_HOUR = 20;
/** Bitta klinikaga soatiga ko'pi bilan shuncha AI xabari (ko'p akkauntdan spam bo'lsa ham AI kaliti yonmaydi) */
const MAX_CLINIC_AI_PER_HOUR = 200;
/** Javobsiz qolgan suhbatlarni tiklash: shundan eski (taymeri allaqachon ishlagan bo'lishi kerak) xabarlar */
const RECOVER_MIN_AGE_MS = 2 * 60_000;
/** Instagram mijozning oxirgi xabaridan 24 soat o'tgach yozishga ruxsat bermaydi */
const REPLY_WINDOW_MS = 24 * HOUR_MS;
const AI_DEADLINE_MS = 25_000;
const ECHO_MEMORY_MS = 5 * 60_000;
/** Token yaroqsiz (Instagram 190) — qayta ulanmaguncha AI chaqirilmaydi (bekorga xarajat) */
export const DISCONNECTED_PROBLEM = "Instagram ulanishi uzilgan — qayta ulang";

export interface InboxDeps {
    store: InstagramStore;
    graph: Pick<InstagramGraph, 'sendText' | 'profile'>;
    ai: { chat(messages: ChatTurn[], opts: Record<string, any>): Promise<string> };
    clinicName(clinicId: string): Promise<string>;
    clinicProfile(clinicId: string): Promise<string>;
    clinicKey(clinicId: string): Promise<unknown | null>;
    /** Mijoz telefon raqamini yozdi — klinikaga lid (takrorini chaqiruvchi o'zi tekshiradi) */
    onLead(clinicId: string, lead: { phone: string; name: string; username: string | null; text: string }): Promise<void>;
    onLog?(entry: { clinicId: string; question: string; reply: string; latencyMs: number }): Promise<void>;
    /** AI roli: standart — klinika administratori (bemorlarga). DentaCRM sotuvi uchun boshqasi beriladi */
    systemPrompt?: (clinicName: string, profile: string) => string;
    /** AI jurnalidagi belgi */
    aiLabel?: string;
    /**
     * AI shu odamning shu paytdagi xabariga javob bera oladimi (sinov rejimi: faqat sinov suhbatlari).
     * Berilmasa — hammaga. Javob ketishidan oldin yana so'raladi: AI o'ylayotganda o'chirib qo'yilgan bo'lishi mumkin
     */
    mayReply?(clinicId: string, igsid: string, messageAt: Date): Promise<boolean>;
    debounceMs?: number;
    now?: () => number;
}

/** Meta'dan boshqa manbadan (Zernio) kelgan bitta xabar */
export interface IncomingMessage {
    igsid: string;
    mid: string;
    text: string;
    at: Date;
    /** customer — mijoz yozdi; owner — egasi/operator o'zi javob yozdi (AI shu suhbatda jim turadi) */
    from: 'customer' | 'owner';
    name?: string | null;
    username?: string | null;
}

interface Messaging {
    sender?: { id?: string };
    recipient?: { id?: string };
    timestamp?: number;
    message?: { mid?: string; text?: string; is_echo?: boolean; is_deleted?: boolean; attachments?: unknown[] };
}

export interface WebhookBody { object?: string; entry?: { id?: string; messaging?: Messaging[] }[] }

export const createInbox = (deps: InboxDeps) => {
    const now = deps.now ?? Date.now;
    const debounceMs = deps.debounceMs ?? DEFAULT_DEBOUNCE_MS;
    const timers = new Map<string, NodeJS.Timeout>();
    const running = new Map<string, Promise<void>>();
    const rerun = new Set<string>();
    /** Biz yuborgan matnlar: Meta aks-sadosi (is_echo) xodim yozgani deb olinmasin */
    const sentByUs = new Map<string, number>();
    const profiles = new Map<string, { name: string | null; username: string | null }>();

    const key = (clinicId: string, igsid: string) => `${clinicId}:${igsid}`;
    const echoKey = (clinicId: string, igsid: string, text: string) => `${clinicId}:${igsid}:${text.trim()}`;
    const rememberSent = (clinicId: string, igsid: string, text: string) => {
        const t = now();
        for (const [k, at] of sentByUs) if (t - at > ECHO_MEMORY_MS) sentByUs.delete(k);
        sentByUs.set(echoKey(clinicId, igsid, text), t);
    };

    const profileOf = async (acc: IgAccount, igsid: string) => {
        const hit = profiles.get(igsid);
        if (hit) return hit;
        const p = await deps.graph.profile(acc.accessToken, igsid);
        if (profiles.size > 5000) profiles.clear();
        profiles.set(igsid, p);
        return p;
    };

    /** Javob berish kerakmi — sabablari bilan (jurnal va sinov uchun) */
    const shouldReply = async (acc: IgAccount, igsid: string): Promise<{ ok: boolean; why?: string }> => {
        if (!acc.autoReply) return { ok: false, why: 'avto-javob o\'chiq' };
        if (acc.problem === DISCONNECTED_PROBLEM) return { ok: false, why: 'token yaroqsiz' };
        const t = now();
        const history = await deps.store.thread(acc.clinicId, igsid, 12);
        const last = history[history.length - 1];
        if (!last || last.direction !== 'in') return { ok: false, why: 'oxirgi xabar mijozniki emas' };
        if (deps.mayReply && !(await deps.mayReply(acc.clinicId, igsid, last.createdAt))) return { ok: false, why: 'rejim ruxsat bermaydi' };
        if (t - last.createdAt.getTime() > REPLY_WINDOW_MS) return { ok: false, why: '24 soat o\'tgan' };
        if (await deps.store.countSince(acc.clinicId, igsid, 'owner', new Date(t - OWNER_PAUSE_MS)) > 0) return { ok: false, why: 'xodim o\'zi javob beryapti' };
        const aiCount = await deps.store.countSince(acc.clinicId, igsid, 'ai', new Date(t - HOUR_MS));
        if (aiCount >= MAX_AI_REPLIES_PER_HOUR) return { ok: false, why: 'soatlik chegara' };
        if (await deps.store.countClinicSince(acc.clinicId, 'ai', new Date(t - HOUR_MS)) >= MAX_CLINIC_AI_PER_HOUR) return { ok: false, why: 'klinika soatlik chegarasi' };
        return { ok: true };
    };

    const replyNow = async (clinicId: string, igsid: string): Promise<void> => {
        const acc = await deps.store.accountByClinic(clinicId);
        if (!acc) return;
        const decision = await shouldReply(acc, igsid);
        if (!decision.ok) return;
        const history = await deps.store.thread(clinicId, igsid, 12);
        const turns = toChatTurns(history);
        const lastBefore = history[history.length - 1];
        if (!turns.length || !lastBefore) return;
        const started = now();
        const [name, profile, clinicKey] = await Promise.all([
            deps.clinicName(clinicId), deps.clinicProfile(clinicId), deps.clinicKey(clinicId),
        ]);
        const prompt = (deps.systemPrompt ?? patientSystemPrompt)(name, publicProfile(profile));
        const messages: ChatTurn[] = [{ role: 'system', content: prompt }, ...turns];
        const reply = cleanReply(await deps.ai.chat(messages, {
            task: 'chat', maxTokens: REPLY_MAX_TOKENS, label: deps.aiLabel ?? 'instagram', clinicKey, deadlineAt: started + AI_DEADLINE_MS,
        }));
        if (!reply) return;
        // AI o'ylayotganda yangi xabar kelgan yoki xodim javob yozgan bo'lsa — eski holatga
        // javob yubormaymiz: yangi xabar o'z navbatida (taymer) qayta ishlanadi
        const [latest] = await deps.store.thread(clinicId, igsid, 1);
        const unchanged = latest && latest.direction === 'in' && latest.createdAt.getTime() === lastBefore.createdAt.getTime() && latest.text === lastBefore.text;
        if (!unchanged) return;
        const current = await deps.store.accountByClinic(clinicId);
        if (!current?.autoReply || (deps.mayReply && !(await deps.mayReply(clinicId, igsid, lastBefore.createdAt)))) return;
        // Uzun javob bir nechta xabarga bo'linadi — har bir qismning aks-sadosi tanilishi kerak
        for (const part of splitForInstagram(reply)) rememberSent(clinicId, igsid, part);
        let parts: { text: string; mid: string | null }[];
        try {
            parts = await deps.graph.sendText(acc.accessToken, igsid, reply);
        } catch (e) {
            const err = e as InstagramApiError;
            // 190 — token yaroqsiz (egasi ilovani olib tashlagan yoki parolni almashtirgan)
            if (err.code === 190) await deps.store.setProblem(clinicId, DISCONNECTED_PROBLEM);
            throw e;
        }
        for (const part of parts) {
            await deps.store.addMessage({ clinicId, igsid, direction: 'ai', text: part.text, mid: part.mid })
                .catch(e => console.error('[instagram] yuborilgan javob yozilmadi:', (e as Error).message));
        }
        await deps.onLog?.({ clinicId, question: turns[turns.length - 1].content, reply, latencyMs: now() - started }).catch(() => undefined);
    };

    const run = (k: string, clinicId: string, igsid: string) => {
        if (running.has(k)) { rerun.add(k); return; }
        const p = replyNow(clinicId, igsid)
            .catch(e => console.error(`[instagram] javob yuborilmadi (${clinicId}):`, (e as Error).message))
            .finally(() => {
                running.delete(k);
                if (rerun.delete(k)) run(k, clinicId, igsid);
            });
        running.set(k, p);
    };

    const schedule = (clinicId: string, igsid: string) => {
        const k = key(clinicId, igsid);
        const old = timers.get(k);
        if (old) clearTimeout(old);
        timers.set(k, setTimeout(() => { timers.delete(k); run(k, clinicId, igsid); }, debounceMs));
    };

    const onMessaging = async (acc: IgAccount, m: Messaging) => {
        const msg = m.message;
        if (!msg?.mid || msg.is_deleted) return;
        const text = (msg.text ?? '').trim() || (msg.attachments?.length ? '[rasm yoki fayl]' : '');
        if (!text) return;
        // Meta millisekund yuboradi; soniya kelib qolsa ham (1970 bo'lib qolmasin) to'g'rilanadi
        const at = m.timestamp ? new Date(m.timestamp < 1e12 ? m.timestamp * 1000 : m.timestamp) : new Date(now());

        if (msg.is_echo || m.sender?.id === acc.igUserId) {
            const peer = m.recipient?.id;
            if (!peer || sentByUs.has(echoKey(acc.clinicId, peer, text)) || await deps.store.hasMessage(msg.mid)) return;
            // Xodim Instagram ilovasidan o'zi yozdi — yozishmaga (AI shu suhbatda biroz jim turadi)
            await deps.store.addMessage({ clinicId: acc.clinicId, igsid: peer, direction: 'owner', text, mid: msg.mid, at });
            return;
        }

        const igsid = m.sender?.id;
        if (!igsid) return;
        const who = await profileOf(acc, igsid);
        await ingestCustomer(acc, { igsid, mid: msg.mid, text, at, from: 'customer', name: who.name, username: who.username });
    };

    const ingestCustomer = async (acc: IgAccount, m: IncomingMessage) => {
        const fresh = await deps.store.addMessage({
            clinicId: acc.clinicId, igsid: m.igsid, direction: 'in', text: m.text, mid: m.mid, senderName: m.name ?? null, senderUsername: m.username ?? null, at: m.at,
        });
        if (!fresh) return; // xabar qayta keldi
        const phone = extractUzPhone(m.text);
        if (phone) {
            const username = m.username ?? null;
            await deps.onLead(acc.clinicId, { phone, name: m.name || (username ? `@${username}` : 'Instagram mijoz'), username, text: m.text })
                .catch(e => console.error('[instagram] lid saqlanmadi:', (e as Error).message));
        }
        schedule(acc.clinicId, m.igsid);
    };

    return {
        /**
         * Meta'dan boshqa manbadan kelgan xabar (Zernio). Bir xabar qayta kelsa (mid) — e'tiborsiz.
         * owner — egasi yoki operator o'zi yozgan javob: AI shu suhbatda biroz jim turadi.
         */
        async ingest(acc: IgAccount, m: IncomingMessage): Promise<void> {
            const text = m.text.trim();
            if (!text || !m.igsid || !m.mid) return;
            if (m.from === 'owner') {
                if (sentByUs.has(echoKey(acc.clinicId, m.igsid, text)) || await deps.store.hasMessage(m.mid)) return;
                await deps.store.addMessage({ clinicId: acc.clinicId, igsid: m.igsid, direction: 'owner', text, mid: m.mid, at: m.at });
                return;
            }
            await ingestCustomer(acc, { ...m, text });
        },

        /** Imzosi tekshirilgan webhook tanasi */
        async handleWebhook(body: WebhookBody): Promise<void> {
            for (const entry of body.entry ?? []) {
                const acc = await deps.store.accountByIgUser(String(entry.id ?? ''));
                if (!acc) continue;
                for (const m of entry.messaging ?? []) {
                    await onMessaging(acc, m).catch(e => console.error('[instagram] xabar saqlanmadi:', (e as Error).message));
                }
            }
        },

        /**
         * Server qayta ishga tushganda xotiradagi taymerlar yo'qoladi — javobsiz qolgan
         * (oxirgi xabari mijozniki, 24 soatdan yosh) suhbatlar qayta navbatga qo'yiladi.
         */
        async recover(): Promise<number> {
            const t = now();
            const threads = await deps.store.unansweredThreads(new Date(t - REPLY_WINDOW_MS), new Date(t - RECOVER_MIN_AGE_MS));
            let queued = 0;
            for (const { clinicId, igsid } of threads) {
                const k = key(clinicId, igsid);
                if (timers.has(k) || running.has(k)) continue;
                schedule(clinicId, igsid);
                queued++;
            }
            return queued;
        },

        /** Sinov uchun: kutilayotgan va bajarilayotgan hamma javoblar tugashini kutadi */
        async idle(): Promise<void> {
            while (timers.size || running.size) {
                await new Promise(r => setTimeout(r, Math.max(5, debounceMs)));
                await Promise.all([...running.values()]);
            }
        },

        stop(): void {
            for (const t of timers.values()) clearTimeout(t);
            timers.clear();
        },
    };
};

export type InstagramInbox = ReturnType<typeof createInbox>;
