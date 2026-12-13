// ─── Instagram jadvallari bilan ishlash ──────────────────────────────────────
// Prisma sxemasida model yo'q (instagram/schema.ts) — shuning uchun tegli xom
// SQL: Prisma qiymatlarni o'zi parametr qilib yuboradi (SQL in'ektsiya yo'q).

import { randomUUID } from 'crypto';

export interface SqlClient {
    $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: any[]): Promise<T>;
    $executeRaw(query: TemplateStringsArray, ...values: any[]): Promise<number>;
}

export interface IgAccount {
    clinicId: string;
    igUserId: string;
    username: string | null;
    accessToken: string;
    tokenExpiresAt: Date | null;
    autoReply: boolean;
    problem: string | null;
    connectedAt: Date;
}

export type IgDirection = 'in' | 'ai' | 'owner';

export interface IgMessage {
    direction: IgDirection;
    text: string;
    createdAt: Date;
}

const asDate = (v: any): Date | null => (v == null ? null : v instanceof Date ? v : new Date(v));
const toAccount = (r: any): IgAccount => ({
    clinicId: r.clinicId,
    igUserId: r.igUserId,
    username: r.username ?? null,
    accessToken: r.accessToken,
    tokenExpiresAt: asDate(r.tokenExpiresAt),
    // SQLite (mahalliy rejim) BOOLEAN'ni 0/1 qaytaradi
    autoReply: r.autoReply === true || r.autoReply === 1 || r.autoReply === '1',
    problem: r.problem ?? null,
    connectedAt: asDate(r.connectedAt) ?? new Date(),
});

export const createInstagramStore = (db: SqlClient) => ({
    async accountByClinic(clinicId: string): Promise<IgAccount | null> {
        const rows = await db.$queryRaw<any[]>`SELECT * FROM "InstagramAccount" WHERE "clinicId" = ${clinicId}`;
        return rows[0] ? toAccount(rows[0]) : null;
    },

    async accountByIgUser(igUserId: string): Promise<IgAccount | null> {
        const rows = await db.$queryRaw<any[]>`SELECT * FROM "InstagramAccount" WHERE "igUserId" = ${igUserId}`;
        return rows[0] ? toAccount(rows[0]) : null;
    },

    /**
     * Ulash: bu akkaunt boshqa klinikada bo'lsa — o'sha yerdan olinadi (bir akkaunt — bir klinika).
     * Klinikaning o'z yozuvi bitta buyruqda yangilanadi: xato bo'lsa eski ulanish yo'qolmaydi.
     */
    async saveAccount(a: { clinicId: string; igUserId: string; username: string; accessToken: string; tokenExpiresAt: Date }): Promise<void> {
        await db.$executeRaw`DELETE FROM "InstagramAccount" WHERE "igUserId" = ${a.igUserId} AND "clinicId" <> ${a.clinicId}`;
        await db.$executeRaw`INSERT INTO "InstagramAccount" ("clinicId", "igUserId", "username", "accessToken", "tokenExpiresAt", "autoReply", "problem", "connectedAt")
            VALUES (${a.clinicId}, ${a.igUserId}, ${a.username}, ${a.accessToken}, ${a.tokenExpiresAt}, ${true}, ${null}, ${new Date()})
            ON CONFLICT ("clinicId") DO UPDATE SET "igUserId" = EXCLUDED."igUserId", "username" = EXCLUDED."username",
                "accessToken" = EXCLUDED."accessToken", "tokenExpiresAt" = EXCLUDED."tokenExpiresAt", "problem" = NULL, "connectedAt" = EXCLUDED."connectedAt"`;
    },

    async updateToken(clinicId: string, accessToken: string, tokenExpiresAt: Date): Promise<void> {
        await db.$executeRaw`UPDATE "InstagramAccount" SET "accessToken" = ${accessToken}, "tokenExpiresAt" = ${tokenExpiresAt}, "problem" = ${null} WHERE "clinicId" = ${clinicId}`;
    },

    async setProblem(clinicId: string, problem: string | null): Promise<void> {
        await db.$executeRaw`UPDATE "InstagramAccount" SET "problem" = ${problem ? problem.slice(0, 500) : null} WHERE "clinicId" = ${clinicId}`;
    },

    async setAutoReply(clinicId: string, autoReply: boolean): Promise<void> {
        await db.$executeRaw`UPDATE "InstagramAccount" SET "autoReply" = ${autoReply} WHERE "clinicId" = ${clinicId}`;
    },

    async deleteAccount(clinicId: string): Promise<void> {
        await db.$executeRaw`DELETE FROM "InstagramAccount" WHERE "clinicId" = ${clinicId}`;
    },

    async deleteAccountByIgUser(igUserId: string): Promise<string | null> {
        const acc = await this.accountByIgUser(igUserId);
        if (!acc) return null;
        await this.deleteAccount(acc.clinicId);
        return acc.clinicId;
    },

    /** Token muddati shu vaqtdan oldin tugaydiganlar (yangilash uchun) */
    async expiringBefore(when: Date): Promise<IgAccount[]> {
        const rows = await db.$queryRaw<any[]>`SELECT * FROM "InstagramAccount" WHERE "tokenExpiresAt" IS NULL OR "tokenExpiresAt" < ${when}`;
        return rows.map(toAccount);
    },

    /** Xabarni yozadi. mid allaqachon bo'lsa (Meta qayta yubordi) — false */
    async addMessage(m: { clinicId: string; igsid: string; direction: IgDirection; text: string; mid: string | null; senderName?: string | null; senderUsername?: string | null; at?: Date }): Promise<boolean> {
        const n = await db.$executeRaw`INSERT INTO "InstagramMessage" ("id", "clinicId", "igsid", "direction", "text", "mid", "senderName", "senderUsername", "createdAt")
            VALUES (${randomUUID()}, ${m.clinicId}, ${m.igsid}, ${m.direction}, ${m.text.slice(0, 4000)}, ${m.mid}, ${m.senderName ?? null}, ${m.senderUsername ?? null}, ${m.at ?? new Date()})
            ON CONFLICT ("mid") DO NOTHING`;
        return n > 0;
    },

    async hasMessage(mid: string): Promise<boolean> {
        const rows = await db.$queryRaw<any[]>`SELECT 1 AS "x" FROM "InstagramMessage" WHERE "mid" = ${mid} LIMIT 1`;
        return rows.length > 0;
    },

    /** Suhbatning oxirgi xabarlari — eskidan yangiga */
    async thread(clinicId: string, igsid: string, limit = 12): Promise<IgMessage[]> {
        const rows = await db.$queryRaw<any[]>`SELECT "direction", "text", "createdAt" FROM "InstagramMessage"
            WHERE "clinicId" = ${clinicId} AND "igsid" = ${igsid} ORDER BY "createdAt" DESC LIMIT ${limit}`;
        return rows.reverse().map(r => ({ direction: r.direction, text: r.text, createdAt: asDate(r.createdAt) ?? new Date() }));
    },

    async countSince(clinicId: string, igsid: string, direction: IgDirection, since: Date): Promise<number> {
        const rows = await db.$queryRaw<any[]>`SELECT COUNT(*) AS "n" FROM "InstagramMessage"
            WHERE "clinicId" = ${clinicId} AND "igsid" = ${igsid} AND "direction" = ${direction} AND "createdAt" >= ${since}`;
        return Number(rows[0]?.n ?? 0);
    },

    /** Klinikaning hamma suhbatlaridagi shu turdagi xabarlar soni (klinika bo'yicha chegara) */
    async countClinicSince(clinicId: string, direction: IgDirection, since: Date): Promise<number> {
        const rows = await db.$queryRaw<any[]>`SELECT COUNT(*) AS "n" FROM "InstagramMessage"
            WHERE "clinicId" = ${clinicId} AND "direction" = ${direction} AND "createdAt" >= ${since}`;
        return Number(rows[0]?.n ?? 0);
    },

    /**
     * Javobsiz qolgan suhbatlar: oxirgi xabar mijozniki, u since..until oralig'ida yozilgan
     * va klinikada avto-javob yoqiq. Server qayta ishga tushganda yo'qolgan navbatni tiklash uchun.
     */
    async unansweredThreads(since: Date, until: Date, limit = 50): Promise<{ clinicId: string; igsid: string }[]> {
        return db.$queryRaw<{ clinicId: string; igsid: string }[]>`SELECT DISTINCT m."clinicId", m."igsid" FROM "InstagramMessage" m
            JOIN "InstagramAccount" a ON a."clinicId" = m."clinicId" AND a."autoReply" = ${true}
            WHERE m."direction" = 'in' AND m."createdAt" >= ${since} AND m."createdAt" <= ${until}
              AND NOT EXISTS (SELECT 1 FROM "InstagramMessage" x
                  WHERE x."clinicId" = m."clinicId" AND x."igsid" = m."igsid" AND x."createdAt" > m."createdAt")
            LIMIT ${limit}`;
    },

    /** Bitta «klinika» bo'yicha javobsiz suhbatlar — InstagramAccount jadvalisiz ulangan manbalar uchun (SendPulse) */
    async unansweredThreadsOf(clinicId: string, since: Date, until: Date, limit = 50): Promise<{ clinicId: string; igsid: string }[]> {
        return db.$queryRaw<{ clinicId: string; igsid: string }[]>`SELECT DISTINCT m."clinicId", m."igsid" FROM "InstagramMessage" m
            WHERE m."clinicId" = ${clinicId} AND m."direction" = 'in' AND m."createdAt" >= ${since} AND m."createdAt" <= ${until}
              AND NOT EXISTS (SELECT 1 FROM "InstagramMessage" x
                  WHERE x."clinicId" = m."clinicId" AND x."igsid" = m."igsid" AND x."createdAt" > m."createdAt")
            LIMIT ${limit}`;
    },

    async deleteMessagesOfClinic(clinicId: string): Promise<void> {
        await db.$executeRaw`DELETE FROM "InstagramMessage" WHERE "clinicId" = ${clinicId}`;
    },
});

export type InstagramStore = ReturnType<typeof createInstagramStore>;
