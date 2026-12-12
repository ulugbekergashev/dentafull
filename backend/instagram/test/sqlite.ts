// Sinov uchun: Prisma'ning tegli $queryRaw/$executeRaw'ini Node'ning o'rnatilgan
// SQLite'i ustida taqlid qiladi — instagram/store.ts dagi haqiqiy SQL bajariladi.

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { DatabaseSync } = require('node:sqlite');
import { INSTAGRAM_MIGRATIONS } from '../schema';
import type { SqlClient } from '../store';

const toParam = (v: unknown) => (v instanceof Date ? v.toISOString() : typeof v === 'boolean' ? (v ? 1 : 0) : v ?? null);

export const sqliteClient = (): SqlClient & { close(): void } => {
    const db = new DatabaseSync(':memory:');
    for (const m of INSTAGRAM_MIGRATIONS) db.exec(m.sql);
    const sql = (strings: TemplateStringsArray) => strings.join('?');
    return {
        async $queryRaw<T>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T> {
            return db.prepare(sql(strings)).all(...values.map(toParam)) as T;
        },
        async $executeRaw(strings: TemplateStringsArray, ...values: unknown[]): Promise<number> {
            return Number(db.prepare(sql(strings)).run(...values.map(toParam)).changes);
        },
        close: () => db.close(),
    };
};
