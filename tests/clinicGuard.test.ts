import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    pinClinicFields,
    clinicTargetOf,
    clinicRecordForbids,
    createPrismaGuardDb,
    CLINIC_FOREIGN_RECORD,
    BAD_PATIENT_REF,
    type ClinicGuardDb,
} from '../backend/shared/clinicGuard';

// Soxta baza: model → id → yozuv
const rows: Record<string, Record<string, Record<string, string | null>>> = {
    clinic: { 'c-1': { id: 'c-1' }, 'c-2': { id: 'c-2' } },
    patient: { 'p-own': { clinicId: 'c-1' }, 'p-foreign': { clinicId: 'c-2' }, 'p-legacy': { clinicId: null } },
    appointment: { 'a-own': { clinicId: 'c-1' }, 'a-foreign': { clinicId: 'c-2' } },
    queueEntry: { 'q-foreign': { clinicId: 'c-2' } },
    patientPhoto: { 'ph-foreign': { patientId: 'p-foreign' }, 'ph-own': { patientId: 'p-own' } },
    inventoryItem: { 'i-foreign': { clinicId: 'c-2' } },
    inventoryLog: { 'l-foreign': { itemId: 'i-foreign' } },
    smsTemplate: { 't-foreign': { clinicId: 'c-2' } },
};
const db: ClinicGuardDb = {
    field: async (model, id, name) => {
        const rec = rows[model]?.[id];
        return rec ? (rec[name] ?? null) : undefined;
    },
};
const reception = { role: 'RECEPTIONIST', clinicId: 'c-1' };
const owner = { role: 'CLINIC_ADMIN', clinicId: 'c-1' };
const superAdmin = { role: 'SUPER_ADMIN' };

test("so'rovdagi clinicId tokendagi klinikaga almashtiriladi", () => {
    const pinned = pinClinicFields(reception, { clinicId: 'c-2', name: 'x' }, { clinicId: 'c-2', limit: '5' });
    assert.deepEqual(pinned.body, { clinicId: 'c-1', name: 'x' });
    assert.deepEqual(pinned.query, { clinicId: 'c-1', limit: '5' });
});

test("clinicId yuborilmagan bo'lsa, so'rov o'zgarmaydi", () => {
    const pinned = pinClinicFields(owner, { name: 'x' }, { limit: '5' });
    assert.equal(pinned.body, undefined);
    assert.equal(pinned.query, undefined);
});

test('SUPER_ADMIN istalgan klinikani so\'ray oladi', () => {
    const pinned = pinClinicFields(superAdmin, { clinicId: 'c-2' }, { clinicId: 'c-2' });
    assert.equal(pinned.body, undefined);
    assert.equal(pinned.query, undefined);
});

test("asl so'rov obyektlari o'zgartirilmaydi", () => {
    const body = { clinicId: 'c-2' };
    const query = { clinicId: 'c-2' };
    pinClinicFields(reception, body, query);
    assert.equal(body.clinicId, 'c-2');
    assert.equal(query.clinicId, 'c-2');
});

test("yo'ldan yozuv aniqlanadi (ichki yo'llar ham)", () => {
    assert.deepEqual(clinicTargetOf('/api/appointments/a-1'), { model: 'appointment', id: 'a-1' });
    assert.deepEqual(clinicTargetOf('/api/patients/p-1/merge'), { model: 'patient', id: 'p-1' });
    assert.deepEqual(clinicTargetOf('/api/sms/templates/t-1'), { model: 'smsTemplate', id: 't-1' });
    assert.deepEqual(clinicTargetOf('/api/inventory/logs/l-1'), { model: 'inventoryLog', id: 'l-1' });
    assert.deepEqual(clinicTargetOf('/api/photos/ph-1'), { model: 'patientPhoto', id: 'ph-1' });
    assert.equal(clinicTargetOf('/api/appointments'), null);
    assert.equal(clinicTargetOf('/api/unknown/x'), null);
});

test('boshqa klinikaning qabulini o\'chirib bo\'lmaydi', async () => {
    assert.equal(await clinicRecordForbids(reception, '/api/appointments/a-foreign', {}, {}, db), CLINIC_FOREIGN_RECORD);
    assert.equal(await clinicRecordForbids(owner, '/api/appointments/a-own', {}, {}, db), null);
});

test('boshqa klinikaning navbatini o\'zgartirib bo\'lmaydi', async () => {
    assert.equal(await clinicRecordForbids(owner, '/api/queue/q-foreign', {}, {}, db), CLINIC_FOREIGN_RECORD);
});

test('yozuv topilmasa yoki klinikasiz bo\'lsa — marshrutning o\'zi hal qiladi', async () => {
    assert.equal(await clinicRecordForbids(owner, '/api/appointments/nope', {}, {}, db), null);
    assert.equal(await clinicRecordForbids(owner, '/api/patients/search', {}, {}, db), null);
    assert.equal(await clinicRecordForbids(owner, '/api/patients/p-legacy', {}, {}, db), null);
});

test('rasm bemor orqali, ombor izi mahsulot orqali tekshiriladi', async () => {
    assert.equal(await clinicRecordForbids(owner, '/api/photos/ph-foreign', {}, {}, db), CLINIC_FOREIGN_RECORD);
    assert.equal(await clinicRecordForbids(owner, '/api/photos/ph-own', {}, {}, db), null);
    assert.equal(await clinicRecordForbids(owner, '/api/inventory/logs/l-foreign', {}, {}, db), CLINIC_FOREIGN_RECORD);
});

test('SMS shabloni klinika bo\'yicha tekshiriladi', async () => {
    assert.equal(await clinicRecordForbids(owner, '/api/sms/templates/t-foreign', {}, {}, db), CLINIC_FOREIGN_RECORD);
});

test('boshqa klinika sozlamalari ochilmaydi', async () => {
    assert.equal(await clinicRecordForbids(owner, '/api/clinics/c-2', {}, {}, db), CLINIC_FOREIGN_RECORD);
    assert.equal(await clinicRecordForbids(owner, '/api/clinics/c-1', {}, {}, db), null);
    assert.equal(await clinicRecordForbids(owner, '/api/clinics/cloudflare-config', {}, {}, db), null);
});

test("patientId (so'rov, body, birlashtirish) boshqa klinikaniki bo'lsa — rad", async () => {
    assert.equal(await clinicRecordForbids(owner, '/api/installments', { patientId: 'p-foreign' }, {}, db), CLINIC_FOREIGN_RECORD);
    assert.equal(await clinicRecordForbids(owner, '/api/appointments', {}, { patientId: 'p-foreign' }, db), CLINIC_FOREIGN_RECORD);
    assert.equal(await clinicRecordForbids(owner, '/api/patients/p-own/merge', {}, { sourceId: 'p-foreign' }, db), CLINIC_FOREIGN_RECORD);
    assert.equal(await clinicRecordForbids(owner, '/api/appointments', {}, { patientId: 'p-own' }, db), null);
});

test('SUPER_ADMIN va klinikasiz token cheklanmaydi', async () => {
    assert.equal(await clinicRecordForbids(superAdmin, '/api/appointments/a-foreign', {}, {}, db), null);
    assert.equal(await clinicRecordForbids({ role: 'CLINIC_ADMIN' }, '/api/appointments/a-foreign', {}, {}, db), null);
});

test("Prisma adapteri: sxemada yo'q jadval yoki maydon bazaga so'ralmaydi", async () => {
    const calls: string[] = [];
    const client = {
        queueEntry: { findUnique: async ({ where }: any) => { calls.push(where.id); return where.id === 'q-1' ? { clinicId: 'c-2' } : null; } },
    };
    const guardDb = createPrismaGuardDb(client, [
        { name: 'QueueEntry', fields: [{ name: 'id' }, { name: 'clinicId' }] },
        { name: 'SalesAgent', fields: [{ name: 'id' }] },
    ]);
    assert.equal(await guardDb.field('queueEntry', 'q-1', 'clinicId'), 'c-2');
    assert.equal(await guardDb.field('queueEntry', 'nope', 'clinicId'), undefined);
    assert.equal(await guardDb.field('salesAgent', 's-1', 'clinicId'), undefined);
    assert.equal(await guardDb.field('messageTemplate', 'm-1', 'clinicId'), undefined);
    assert.deepEqual(calls, ['q-1', 'nope']);
});

test("patientId massiv yoki obyekt bo'lsa — rad (Prisma operatori bilan aylanib o'tib bo'lmaydi)", async () => {
    assert.equal(await clinicRecordForbids(owner, '/api/installments', { patientId: ['p-own', 'p-foreign'] }, {}, db), BAD_PATIENT_REF);
    assert.equal(await clinicRecordForbids(owner, '/api/appointments', {}, { patientId: { not: '' } }, db), BAD_PATIENT_REF);
    assert.equal(await clinicRecordForbids(owner, '/api/queue', {}, { patientId: null }, db), null);
    assert.equal(await clinicRecordForbids(owner, '/api/queue', {}, { patientId: '' }, db), null);
});
