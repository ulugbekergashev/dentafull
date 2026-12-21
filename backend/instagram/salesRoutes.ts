// ─── DentaCRM'ning o'z Instagram'i: HTTP yo'llari ────────────────────────────
//   POST   /api/instagram/zernio        — Zernio: yangi xabar (ochiq, imzo bilan)
//   GET    /api/admin/instagram-sales   — SuperAdmin: holat
//   PUT    /api/admin/instagram-sales   — SuperAdmin: { apiKey } ulash, { mode } rejim
//   DELETE /api/admin/instagram-sales   — SuperAdmin: uzish

import express from 'express';
import { ZERNIO_WEBHOOK_PATH } from './config';
import { isSalesMode, type SalesInstagram } from './salesInstagram';

const ADMIN_PATH = '/api/admin/instagram-sales';

export const registerSalesInstagramRoutes = (app: express.Express, sales: SalesInstagram, superAdmin: express.RequestHandler[]): void => {
    // Imzo aynan Zernio yuborgan baytlardan hisoblanadi (server.ts bu yo'lni umumiy express.json() dan chiqarib qo'ygan)
    app.post(ZERNIO_WEBHOOK_PATH, express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
        const raw: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        try {
            res.sendStatus(await sales.handleWebhook(raw, {
                id: req.header('webhook-id'),
                timestamp: req.header('webhook-timestamp'),
                signature: req.header('webhook-signature'),
            }));
        } catch (e: any) {
            console.error('[instagram-sales] xabar saqlanmadi:', e?.message);
            res.sendStatus(500);
        }
    });

    app.get(ADMIN_PATH, ...superAdmin, async (_req, res) => {
        res.json(await sales.status());
    });

    app.put(ADMIN_PATH, ...superAdmin, async (req, res) => {
        const { apiKey, mode } = req.body || {};
        if (mode !== undefined && !isSalesMode(mode)) return void res.status(400).json({ error: 'mode: off, test yoki all' });
        try {
            if (typeof apiKey === 'string' && apiKey.trim()) await sales.connect(apiKey);
            if (mode !== undefined) await sales.setMode(mode);
            res.json(await sales.status());
        } catch (e: any) {
            res.status(400).json({ error: e?.message || 'Zernio ulanmadi' });
        }
    });

    app.delete(ADMIN_PATH, ...superAdmin, async (_req, res) => {
        await sales.disconnect();
        res.json(await sales.status());
    });
};
