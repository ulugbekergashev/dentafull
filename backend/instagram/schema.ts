// Instagram jadvallari — server.ts dagi runStartupMigrations() ketma-ket bajaradi.
// Faqat QO'SHADI (CREATE ... IF NOT EXISTS). Prisma sxemasiga kiritilmagan:
// modul o'z jadvallariga xom SQL bilan murojaat qiladi (instagram/store.ts).
// DIQQAT: `prisma db push --accept-data-loss` sxemada yo'q jadvallarni o'chiradi —
// bu bazada db push ishlatmang (deploy migratsiyalari faqat shu ro'yxat orqali).

import type { MigrationSql } from '../support/schema';

const NOW = 'TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP';

export const INSTAGRAM_MIGRATIONS: MigrationSql[] = [
    {
        // Klinikaga ulangan Instagram professional akkaunti (bitta klinika — bitta akkaunt)
        label: 'InstagramAccount table',
        sql: `CREATE TABLE IF NOT EXISTS "InstagramAccount" (
            "clinicId"       TEXT NOT NULL PRIMARY KEY,
            "igUserId"       TEXT NOT NULL,
            "username"       TEXT,
            "accessToken"    TEXT NOT NULL,
            "tokenExpiresAt" TIMESTAMP(3),
            "autoReply"      BOOLEAN NOT NULL DEFAULT true,
            "problem"        TEXT,
            "connectedAt"    ${NOW}
        )`,
    },
    {
        label: 'InstagramAccount unique (igUserId)',
        sql: `CREATE UNIQUE INDEX IF NOT EXISTS "InstagramAccount_igUserId_key" ON "InstagramAccount" ("igUserId")`,
    },
    {
        // Direct yozishmasi: in — mijoz, ai — DentaCRM javobi, owner — klinika telefondan o'zi yozgani
        label: 'InstagramMessage table',
        sql: `CREATE TABLE IF NOT EXISTS "InstagramMessage" (
            "id"             TEXT NOT NULL PRIMARY KEY,
            "clinicId"       TEXT NOT NULL,
            "igsid"          TEXT NOT NULL,
            "direction"      TEXT NOT NULL,
            "text"           TEXT NOT NULL,
            "mid"            TEXT,
            "senderName"     TEXT,
            "senderUsername" TEXT,
            "createdAt"      ${NOW}
        )`,
    },
    {
        label: 'InstagramMessage unique (mid)',
        sql: `CREATE UNIQUE INDEX IF NOT EXISTS "InstagramMessage_mid_key" ON "InstagramMessage" ("mid")`,
    },
    {
        label: 'InstagramMessage index (clinicId, igsid, createdAt)',
        sql: `CREATE INDEX IF NOT EXISTS "InstagramMessage_thread_idx" ON "InstagramMessage" ("clinicId", "igsid", "createdAt")`,
    },
];
