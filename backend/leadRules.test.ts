// Ishga tushirish: npm run test:leads
export {}; // global doiradagi nomlar leadRules.ts bilan to'qnashmasin
const test = require('node:test');
const assert = require('node:assert');
const { cleanCancelReason, planLeadTransfer } = require('./leadRules');

const leads = [
    { id: 'a', status: 'New' },
    { id: 'b', status: 'Thinking' },
    { id: 'c', status: 'NoAnswer' },
    { id: 'd', status: 'Booked' },
    { id: 'e', status: 'Cancelled' },
    { id: 'f', status: 'New' },
];
const assignments = { a: 'ali', b: 'ali', c: 'ali', d: 'ali', e: 'ali', f: 'vali' };

test('bekor sababi: bo\'sh yoki matn bo\'lmagan qiymat rad etiladi', () => {
    for (const bad of [undefined, null, '', '   ', 5, {}]) assert.strictEqual(cleanCancelReason(bad), null);
});

test('bekor sababi: chetdagi bo\'shliqlar olinadi, 300 belgida kesiladi', () => {
    assert.strictEqual(cleanCancelReason('  Qimmat  '), 'Qimmat');
    assert.strictEqual(cleanCancelReason('x'.repeat(500)).length, 300);
});

test('ochiq lidlar tanlangan sotuvchilarga teng bo\'linadi, Oldi va Bekor o\'zida qoladi', () => {
    const plan = planLeadTransfer(assignments, leads, 'ali', ['vali', 'soli'], false);
    assert.deepStrictEqual(plan.movedIds, ['a', 'b', 'c']);
    assert.deepStrictEqual(plan.assignments, { a: 'vali', b: 'soli', c: 'vali', d: 'ali', e: 'ali', f: 'vali' });
});

test('includeClosed yoqilsa Oldi va Bekor ham o\'tadi', () => {
    const plan = planLeadTransfer(assignments, leads, 'ali', ['vali'], true);
    assert.deepStrictEqual(plan.movedIds, ['a', 'b', 'c', 'd', 'e']);
    assert.strictEqual(plan.assignments.d, 'vali');
});

test('hech kim tanlanmasa lidlar Taqsimlanmaganga qaytadi', () => {
    const plan = planLeadTransfer(assignments, leads, 'ali', [], false);
    assert.deepStrictEqual(plan.assignments, { d: 'ali', e: 'ali', f: 'vali' });
});

test('chiqarilayotgan sotuvchi qabul qiluvchilar ro\'yxatidan tashlanadi', () => {
    const plan = planLeadTransfer(assignments, leads, 'ali', ['ali', 'vali'], false);
    assert.strictEqual(plan.assignments.a, 'vali');
    assert.strictEqual(plan.assignments.b, 'vali');
});

test('kiruvchi obyekt o\'zgartirilmaydi', () => {
    const before = { ...assignments };
    planLeadTransfer(assignments, leads, 'ali', ['vali'], true);
    assert.deepStrictEqual(assignments, before);
});
