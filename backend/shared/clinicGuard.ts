/**
 * Klinika chegarasi (2026-12-15).
 *
 * Oddiy xodim (SUPER_ADMIN emas) faqat o'z klinikasi bilan ishlaydi:
 *  1) so'rovdagi clinicId (?clinicId= va body.clinicId) tokendagi klinikaga almashtiriladi —
 *     ro'yxat so'raydigan har bir yo'l alohida tekshirmasa ham boshqa klinika ochilmaydi;
 *  2) /api/<resurs>/:id va patientId bo'yicha so'rov boshqa klinika yozuviga tegsa — rad.
 *
 * Yozuv topilmasa yoki klinikasiz bo'lsa rad etilmaydi: yo'l bo'lagi id emas, oddiy so'z
 * bo'lishi mumkin (/api/patients/search), buni marshrutning o'zi hal qiladi.
 */

export const CLINIC_FOREIGN_RECORD = 'Bu yozuv boshqa klinikaga tegishli';
export const BAD_PATIENT_REF = "Bemor noto'g'ri ko'rsatilgan";

export interface ClinicGuardUser {
    role?: string;
    clinicId?: string | null;
}

/** Yozuvning bitta maydoni; yozuv topilmasa undefined */
export interface ClinicGuardDb {
    field(model: string, id: string, name: string): Promise<string | null | undefined>;
}

type Dict = Record<string, unknown>;

export interface ClinicTarget {
    model: string;
    id: string;
}

/** Yozuvning klinikasi boshqa yozuv orqali aniqlanadigan jadvallar */
const VIA_PARENT: Record<string, { field: string; parent: string }> = {
    patientPhoto: { field: 'patientId', parent: 'patient' },
    inventoryLog: { field: 'itemId', parent: 'inventoryItem' },
};

/** /api/<a>/<b>/:id — ichki yo'llar (ikki bo'lakli resurs) */
const NESTED_RESOURCES: Record<string, string> = {
    'ai/conversations': 'aiConversation',
    'inventory/logs': 'inventoryLog',
    'sms/rules': 'smsScheduleRule',
    'sms/templates': 'smsTemplate',
};

/**
 * /api/<resurs>/:id. Ro'yxat dentalocal va denta7 uchun umumiy: bir dasturda yo'q jadval
 * createPrismaGuardDb'da o'tkazib yuboriladi (sxemada bormi — tekshiriladi).
 */
const RESOURCES: Record<string, string> = {
    appointments: 'appointment',
    'automation-rules': 'automationRule',
    branches: 'branch',
    'cash-movements': 'cashMovement',
    categories: 'serviceCategory',
    clinics: 'clinic',
    diagnoses: 'patientDiagnosis',
    doctors: 'doctor',
    expenses: 'expense',
    // /api/installments/:id/pay'dagi :id — InstallmentItem (bu yerda topilmaydi, o'tadi);
    // u marshrutning o'zi to'lovni reja klinikasi bo'yicha tekshiradi.
    installments: 'installmentPlan',
    inventory: 'inventoryItem',
    'lab-orders': 'labOrder',
    'lab-technicians': 'labTechnician',
    leads: 'lead',
    'message-templates': 'messageTemplate',
    'patient-notes': 'patientNote',
    patients: 'patient',
    'payment-requests': 'paymentRequest',
    photos: 'patientPhoto',
    queue: 'queueEntry',
    recalls: 'recall',
    receptionists: 'receptionist',
    'sales-agents': 'salesAgent',
    transactions: 'transaction',
    'treatment-plans': 'treatmentPlan',
};

interface PrismaModelInfo {
    name: string;
    fields: readonly { name: string }[];
}

/**
 * Prisma ustidagi ClinicGuardDb. Sxemada yo'q jadval yoki maydon so'ralsa bazaga murojaat
 * qilinmaydi (Prisma xato berib, so'rov 500 bilan yiqilmasin) — "topilmadi" qaytadi.
 * models: Prisma.dmmf.datamodel.models
 */
export function createPrismaGuardDb(client: any, models: readonly PrismaModelInfo[]): ClinicGuardDb {
    const known = new Map(models.map(m => [m.name.charAt(0).toLowerCase() + m.name.slice(1), new Set(m.fields.map(f => f.name))]));
    return {
        field: async (model, id, name) => {
            if (!known.get(model)?.has(name)) return undefined;
            const rec = await client[model].findUnique({ where: { id }, select: { [name]: true } });
            return rec ? (rec[name] ?? null) : undefined;
        },
    };
}

const isRestricted =(user: ClinicGuardUser | null | undefined): user is ClinicGuardUser & { clinicId: string } =>
    !!user?.clinicId && user.role !== 'SUPER_ADMIN';

const hasOwn = (obj: unknown, key: string): obj is Dict =>
    !!obj && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key);

const decode = (part: string): string => {
    try { return decodeURIComponent(part); } catch { return part; }
};

/**
 * clinicId bor body/query'ning tuzatilgan nusxasi. O'zgartirish kerak bo'lmasa — undefined
 * (asl obyektlar hech qachon o'zgartirilmaydi).
 */
export function pinClinicFields(
    user: ClinicGuardUser | null | undefined,
    body: unknown,
    query: unknown,
): { body?: Dict; query?: Dict } {
    if (!isRestricted(user)) return {};
    const pinned: { body?: Dict; query?: Dict } = {};
    if (hasOwn(body, 'clinicId') && body.clinicId !== user.clinicId) pinned.body = { ...body, clinicId: user.clinicId };
    if (hasOwn(query, 'clinicId') && query.clinicId !== user.clinicId) pinned.query = { ...query, clinicId: user.clinicId };
    return pinned;
}

/** Yo'l qaysi yozuvga tegishini aniqlaydi (ichki yo'llar avval tekshiriladi) */
export function clinicTargetOf(path: string): ClinicTarget | null {
    const nested = path.match(/^\/api\/([a-z-]+\/[a-z-]+)\/([^/?]+)/i);
    if (nested) {
        const model = NESTED_RESOURCES[nested[1].toLowerCase()];
        if (model) return { model, id: decode(nested[2]) };
    }
    const top = path.match(/^\/api\/([a-z-]+)\/([^/?]+)/i);
    if (!top) return null;
    const model = RESOURCES[top[1].toLowerCase()];
    return model ? { model, id: decode(top[2]) } : null;
}

/** Yozuvning klinikasi: undefined — topilmadi, null — klinikasiz */
async function clinicOf(db: ClinicGuardDb, target: ClinicTarget): Promise<string | null | undefined> {
    if (target.model === 'clinic') return db.field('clinic', target.id, 'id');
    const via = VIA_PARENT[target.model];
    if (!via) return db.field(target.model, target.id, 'clinicId');
    const parentId = await db.field(target.model, target.id, via.field);
    if (!parentId) return parentId;
    return db.field(via.parent, parentId, 'clinicId');
}

const isForeign = (recordClinic: string | null | undefined, own: string): boolean =>
    !!recordClinic && recordClinic !== own;

/** Rad etish sababi yoki null */
export async function clinicRecordForbids(
    user: ClinicGuardUser | null | undefined,
    path: string,
    query: unknown,
    body: unknown,
    db: ClinicGuardDb,
): Promise<string | null> {
    if (!isRestricted(user)) return null;
    const own = user.clinicId;

    const target = clinicTargetOf(path);
    if (target && isForeign(await clinicOf(db, target), own)) return CLINIC_FOREIGN_RECORD;

    const q = (query && typeof query === 'object' ? query : {}) as Dict;
    const b = (body && typeof body === 'object' ? body : {}) as Dict;
    // sourceId — kartalarni birlashtirishda qo'shiladigan bemor (/api/patients/:id/merge)
    const isMerge = /^\/api\/patients\/[^/]+\/merge\/?$/i.test(path);
    const refs = [q.patientId, b.patientId, isMerge ? b.sourceId : undefined]
        .filter(v => v !== undefined && v !== null && v !== '');
    // Massiv (?patientId=a&patientId=b) yoki obyekt ({"not": ""}) tekshirilmay qolib,
    // marshrutda Prisma operatori sifatida ishlab ketmasin
    if (refs.some(v => typeof v !== 'string')) return BAD_PATIENT_REF;
    for (const pid of new Set(refs as string[])) {
        if (isForeign(await db.field('patient', pid, 'clinicId'), own)) return CLINIC_FOREIGN_RECORD;
    }
    return null;
}
