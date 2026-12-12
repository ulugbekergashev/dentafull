// ─── Instagram Direct moduli ─────────────────────────────────────────────────
// Klinika o'z Instagram'ini bir tugma bilan ulaydi; mijozlar Direct'ga yozganda
// DentaCRM AI javob beradi, telefon raqami yozilsa — lid. Sozlama: instagram/config.ts

import { readInstagramConfig, type InstagramConfig } from './config';
import { createGraph, type InstagramGraph } from './graph';
import { createInbox, type InboxDeps, type InstagramInbox } from './inbox';
import { createInstagramStore, type InstagramStore, type SqlClient } from './store';

const DAY_MS = 86_400_000;
/** Token tugashiga shuncha qolganda yangilanadi */
const REFRESH_BEFORE_MS = 10 * DAY_MS;

export interface InstagramModule {
    cfg: InstagramConfig | null;
    store: InstagramStore;
    graph: InstagramGraph | null;
    inbox: InstagramInbox | null;
    refreshTokens(now?: number): Promise<{ refreshed: number; failed: number }>;
    /** Javobsiz qolgan suhbatlarni davriy tiklash (server qayta ishga tushgandan keyin ham) */
    startRecovery(): void;
}

const RECOVERY_FIRST_MS = 60_000;
const RECOVERY_EVERY_MS = 5 * 60_000;

export const createInstagram = (
    db: SqlClient,
    inboxDeps: Omit<InboxDeps, 'store' | 'graph'>,
    opts: { cfg?: InstagramConfig | null; fetchFn?: typeof fetch } = {},
): InstagramModule => {
    const cfg = opts.cfg !== undefined ? opts.cfg : readInstagramConfig();
    const store = createInstagramStore(db);
    const graph = cfg ? createGraph(cfg, opts.fetchFn) : null;
    const inbox = graph ? createInbox({ ...inboxDeps, store, graph }) : null;

    const refreshTokens = async (now = Date.now()) => {
        let refreshed = 0;
        let failed = 0;
        if (!graph) return { refreshed, failed };
        for (const acc of await store.expiringBefore(new Date(now + REFRESH_BEFORE_MS))) {
            // Instagram yangi (24 soatdan yosh) tokenni yangilamaydi
            if (now - acc.connectedAt.getTime() < DAY_MS) continue;
            try {
                const t = await graph.refresh(acc.accessToken);
                await store.updateToken(acc.clinicId, t.token, new Date(now + t.expiresInSec * 1000));
                refreshed++;
            } catch (e) {
                failed++;
                await store.setProblem(acc.clinicId, `Token yangilanmadi: ${(e as Error).message}. Qayta ulang.`);
            }
        }
        return { refreshed, failed };
    };

    const startRecovery = () => {
        if (!inbox) return;
        const tick = () => inbox.recover().catch(e => console.error('[instagram] tiklash:', (e as Error).message));
        setTimeout(tick, RECOVERY_FIRST_MS).unref();
        setInterval(tick, RECOVERY_EVERY_MS).unref();
    };

    return { cfg, store, graph, inbox, refreshTokens, startRecovery };
};

export { INSTAGRAM_MIGRATIONS } from './schema';
export { registerInstagramRoutes } from './routes';
export { INSTAGRAM_WEBHOOK_PATH } from './config';
