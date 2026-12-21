// DentaCRM sotuv AI'sining ko'rsatmasi (narxlar, rol) sinovlari: npm run test:instagram

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { formatPlans, lifetimeOffer, salesProfile, salesSystemPrompt } from '../sales';

const PLANS = [
    { name: 'START', price: 290000, maxDoctors: 3 },
    { name: 'Individual', price: 190000, maxDoctors: 1 },
    { name: 'PRO', price: 590000, maxDoctors: 10 },
];

describe('sales prompt', () => {
    test('tariflar narxi va shifokor soni bilan, arzonidan boshlab', () => {
        assert.equal(formatPlans(PLANS), "Tariflar (oylik): Individual — 190 000 so'm/oy (1 tagacha shifokor); START — 290 000 so'm/oy (3 tagacha shifokor); PRO — 590 000 so'm/oy (10 tagacha shifokor).");
    });

    test('AI sotuvchi roli: bemorga javob emas, raqam; sinov 7 kun, o\'zi taklif qilmaydi', () => {
        const p = salesSystemPrompt('DentaCRM', salesProfile(PLANS, new Date('2026-12-13T10:00:00Z')));
        assert.match(p, /sotuv menejeri/);
        assert.match(p, /7 kunlik bepul sinov/);
        assert.doesNotMatch(p, /14 kun/);
        assert.match(p, /Bepul sinovni o'zing birinchi taklif qilma/);
        assert.match(p, /190 000/);
        assert.match(p, /bemor bo'lsa/);
        assert.match(p, /Umrlik tarif/);
    });

    test('umrlik tarif: 31-dekabrgacha $350 chegirma, 1-yanvardan (Toshkent) $600', () => {
        assert.match(lifetimeOffer(new Date('2026-12-31T18:00:00Z')), /\$600, hozir yangi yil chegirmasi bilan \$350/);
        // Toshkentda 1-yanvar 00:30 — UTC'da hali 31-dekabr
        const jan1 = lifetimeOffer(new Date('2026-12-31T19:30:00Z'));
        assert.match(jan1, /Narxi \$600\.$/);
        assert.doesNotMatch(jan1, /350/);
    });
});
