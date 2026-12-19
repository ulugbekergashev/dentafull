// SuperAdmin > Lidlar qoidalari (bazaga tegmaydi — leadRules.test.ts da sinaladi).

const CANCEL_REASON_MAX = 300;
/** Sotilgan va bekor bo'lgan lid — sotuvchining natijasi, odatda o'zida qoladi. */
const CLOSED_LEAD_STATUSES = ['Booked', 'Cancelled'];

/** "Bekor" sababi. Bo'sh yoki matn bo'lmasa null — bunday holda lid bekor qilinmaydi. */
const cleanCancelReason = (value: unknown): string | null => {
    if (typeof value !== 'string') return null;
    const text = value.trim().slice(0, CANCEL_REASON_MAX).trim();
    return text || null;
};

/**
 * Sotuvchi chiqarilganda uning lidlarini qayta taqsimlaydi.
 * `toIds` bo'sh bo'lsa, lidlar "Taqsimlanmagan" ga qaytadi.
 */
const planLeadTransfer = (
    assignments: Record<string, string>,
    leads: Array<{ id: string; status?: string | null }>,
    fromId: string,
    toIds: string[],
    includeClosed: boolean,
): { assignments: Record<string, string>; movedIds: string[] } => {
    const targets = toIds.filter(id => id !== fromId);
    const movedIds = leads
        .filter(lead => assignments[lead.id] === fromId)
        .filter(lead => includeClosed || !CLOSED_LEAD_STATUSES.includes(lead.status || ''))
        .map(lead => lead.id);
    const next: Record<string, string> = { ...assignments };
    movedIds.forEach((id, i) => {
        if (targets.length > 0) next[id] = targets[i % targets.length];
        else delete next[id];
    });
    return { assignments: next, movedIds };
};

module.exports = { cleanCancelReason, planLeadTransfer };
