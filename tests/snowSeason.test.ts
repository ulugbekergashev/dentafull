// Qishki bezak mavsumi (utils/snowSeason.ts): o'zi yoqiladi, o'zi o'chadi
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSnowSeason, readSnowOn, saveSnowOn } from '../utils/snowSeason';

test('qor 15-dekabrdan 15-yanvargacha yog\'adi', () => {
    for (const day of ['2026-12-15', '2026-12-31', '2027-01-01', '2027-01-15']) assert.equal(isSnowSeason(new Date(`${day}T12:00:00`)), true, day);
});

test('mavsumdan tashqarida qor yo\'q', () => {
    for (const day of ['2026-12-14', '2027-01-16', '2027-07-01', '2026-11-20']) assert.equal(isSnowSeason(new Date(`${day}T12:00:00`)), false, day);
});

test('kuchsiz kompyuterda o\'zi yoqilmaydi, lekin xodim yoqsa ishlaydi', () => {
    const store = new Map<string, string>();
    (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
    assert.equal(readSnowOn(2), false);
    assert.equal(readSnowOn(4), true);
    saveSnowOn(true);
    assert.equal(readSnowOn(2), true);
    delete (globalThis as any).localStorage;
});

test('odatda yoqiq, o\'chirilgani eslab qolinadi, xotira yopiq bo\'lsa ham ishlaydi', () => {
    const store = new Map<string, string>();
    (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
    assert.equal(readSnowOn(), true);
    saveSnowOn(false);
    assert.equal(readSnowOn(), false);
    saveSnowOn(true);
    assert.equal(readSnowOn(), true);
    (globalThis as any).localStorage = { getItem: () => { throw new Error('yopiq'); }, setItem: () => { throw new Error('yopiq'); } };
    saveSnowOn(false);
    assert.equal(readSnowOn(), true);
    delete (globalThis as any).localStorage;
});
