import type { PaymentMethod } from './utils/paymentMethods';

export type { PaymentMethod };

export enum UserRole {
  SUPER_ADMIN = 'SUPER_ADMIN',
  CLINIC_ADMIN = 'CLINIC_ADMIN',
  DOCTOR = 'DOCTOR',
  RECEPTIONIST = 'RECEPTIONIST',
  LAB_TECHNICIAN = 'LAB_TECHNICIAN',
  SALES_AGENT = 'SALES_AGENT'
}

export enum ToothStatus {
  HEALTHY = 'Healthy',
  CAVITY = 'Cavity',
  FILLED = 'Filled',
  MISSING = 'Missing',
  CROWN = 'Crown',
  PULPITIS = 'Pulpitis',
  PERIODONTITIS = 'Periodontitis',
  ABSCESS = 'Abscess',
  PHLEGMON = 'Phlegmon',
  OSTEOMYELITIS = 'Osteomyelitis',
  ADENTIA = 'Adentia',
  IMPLANT = 'Implant'
}

export interface Doctor {
  id: string;
  firstName: string;
  lastName: string;
  specialty: string;
  phone: string;
  email?: string;
  status: 'Active' | 'On Leave';
  clinicId: string;
  username?: string;
  password?: string;
  percentage?: number; // Revenue share percentage
  salaryType?: 'none' | 'fixed' | 'fixed_kpi' | 'kpi'; // Maosh turi
  fixedSalary?: number; // Fix maosh summasi (salaryType 'fixed'/'fixed_kpi' uchun)
  secondaryPhone?: string;
  color?: string;
  startHour?: number | null;
  endHour?: number | null;
  branchId?: string | null; // Bo'sh — shifokor barcha filiallarda ko'rinadi
  // Davlat platformasi (DHP) Practitioner profili uchun — hammasi ixtiyoriy
  birthDate?: string | null; // YYYY-MM-DD
  gender?: 'Male' | 'Female' | '' | null;
  pinfl?: string | null;
  argosId?: string | null; // SSV HRM tizimidagi xodim raqami
  specialtyCode?: string | null; // DHP_DENTAL_SPECIALTIES kodi
}

/**
 * Klinika filiali. Bemor, qabul, to'lov, xarajat va lid filialga bog'lanadi;
 * sarlavhadagi tanlagich ko'rinishni bitta filialga toraytiradi.
 * branchId bo'sh yozuvlar faqat "Barcha filiallar" rejimida ko'rinadi.
 */
export interface Branch {
  id: string;
  clinicId: string;
  name: string;
  address?: string | null;
  phone?: string | null;
  status?: 'Active' | 'Deleted';
  sortOrder?: number;
  createdAt?: string;
}

export interface Receptionist {
  id: string;
  firstName: string;
  lastName: string;
  phone: string;
  username: string;
  password?: string;
  status: 'Active' | 'Inactive';
  clinicId: string;
  /** Bog'langan filial: faqat shu filialni ko'radi (server majburlaydi). Bo'sh — barcha filiallar */
  branchId?: string | null;
}

export interface Patient {
  id: string;
  firstName: string;
  lastName: string;
  phone: string;
  dob: string; // YYYY-MM-DD
  lastVisit: string;
  status: 'Active' | 'Archived';
  gender: 'Male' | 'Female';
  medicalHistory: string;
  address?: string;
  clinicId: string;
  telegramChatId?: string;
  secondaryPhone?: string;
  doctorId?: string;    // Assigned doctor
  doctorName?: string;  // Cached doctor name
  avatarUrl?: string;
  portraitUrl?: string;
  balance?: number;
  pinfl?: string;
  passport?: string | null; // DHP: JSHSHIR bo'lmaganda zaxira identifikator
  regionCode?: string | null; // DHP viloyat SOATO kodi (utils/dhpCodes)
  districtCode?: string | null; // DHP tuman SOATO kodi
  branchId?: string | null;
}

export interface Appointment {
  id: string;
  patientId: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  type: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  duration: number; // minutes
  status: 'Confirmed' | 'Pending' | 'Completed' | 'Cancelled' | 'No-Show' | 'Checked-In';
  reminderSent?: boolean;
  notes?: string;
  clinicId: string;
  branchId?: string | null;
  review?: Review;
  // Shifokor "Kassaga yuborish" bosgan payt. null — qabul tugagan, lekin shifokor
  // hali pulni o'zi olish yoki kassaga o'tkazish haqida qaror qilmagan.
  sentToCashierAt?: string | null;
}

export interface Transaction {
  id: string;
  patientName: string;
  date: string;
  amount: number;
  type: PaymentMethod;
  service: string;
  status: 'Paid' | 'Pending' | 'Overdue';
  clinicId: string;
  doctorId?: string;      // Optional - for backward compatibility
  doctorName?: string;    // Optional - for backward compatibility
  patientId?: string;     // Optional - for backward compatibility
  createdAt?: string | null; // to'lov qabul qilingan aniq vaqt (eski yozuvlarda yo'q)
  /** Qaysi kun tashrifi uchun (YYYY-MM-DD). Bo'sh bo'lsa — `date`. Qarz boshqa kuni to'lansa `date` ko'chadi, bu qoladi */
  forDate?: string | null;
  receivedById?: string | null;   // pulni kim qabul qildi (server yozadi)
  receivedByName?: string | null;
  branchId?: string | null;
  discountPercent?: number; // Chegirma foizi (0-100)
  discountAmount?: number;  // Chegirma summasi
  /** Ataylab qarzga yozilganmi (to'lov oynasida "Qolgan qarzdorlik" to'ldirilgan) */
  isDebt?: boolean;
}

export type ExpenseCategory = 'DoctorShare' | 'Salary' | 'Rent' | 'Utilities' | 'Inventory' | 'Lab' | 'Other';

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  DoctorShare: 'Shifokor ulushi',
  Salary: 'Oylik',
  Rent: 'Ijara',
  Utilities: 'Kommunal',
  Inventory: 'Ombor',
  Lab: 'Laboratoriya',
  Other: 'Boshqa',
};

export interface Expense {
  id: string;
  date: string;
  amount: number;
  category: ExpenseCategory;
  title: string;
  method?: PaymentMethod | null;
  note?: string | null;
  clinicId: string;
  doctorId?: string | null;      // 'DoctorShare' va shifokorga 'Salary' uchun
  receptionistId?: string | null; // reception xodimiga 'Salary' uchun
  labOrderId?: string | null;    // texnikka to'lov — Laboratoriya buyurtmasi bog'lami
  inventoryItemId?: string | null; // avtomatik Ombor xarajati bog'lami
  createdAt?: string;
  branchId?: string | null;
}

/**
 * Kassa kunini yopish yozuvi. Kun bo'yicha bitta bo'ladi (qayta yopilsa yangilanadi).
 * Yopish kunni qulflamaydi — kechroq kelgan to'lov baribir yoziladi, faqat Kassa
 * sahifasida "yopilgandan keyin o'zgardi" belgisi chiqadi.
 */
export interface CashRegisterDay {
  id: string;
  clinicId: string;
  /** Filial kassasi: filial id'si yoki '' (filiallarsiz klinika) */
  branchKey?: string;
  date: string;
  shift: number;           // bitta smenali klinikada har doim 1
  shiftStart?: string | null;
  shiftEnd?: string | null;
  openingCash: number;     // smena boshidagi naqd qoldiq
  countedCash: number;     // kassir sanagan naqd
  handedOver?: number;     // shundan rahbarga topshirilgan — keyingi kun (sanalgan − topshirilgan) dan boshlanadi
  expectedCash: number;    // yopilgan daqiqadagi hisob bo'yicha naqd
  difference: number;      // countedCash − expectedCash
  countedCard?: number | null;   // terminal Z-hisoboti (kiritilmasa solishtirilmaydi)
  expectedCard?: number | null;
  countedClick?: number | null;  // Click/Payme kabineti
  expectedClick?: number | null;
  note?: string | null;
  closedByName?: string | null;
  closedByRole?: string | null;
  closedAt: string;
}

/**
 * Kassaga xizmat to'lovidan tashqari kirgan/chiqqan pul.
 * Xarajat emas — inkassatsiya va qaytarish klinikaning xarajati emas,
 * shuning uchun sof foydadan ayirilmaydi.
 */
export type CashMovementType = 'Encashment' | 'Refund' | 'CashIn';

export const CASH_MOVEMENT_LABELS: Record<CashMovementType, string> = {
  Encashment: 'Inkassatsiya (kassadan olindi)',
  Refund: 'Bemorga qaytarildi',
  CashIn: 'Kassaga solindi',
};

export interface CashMovement {
  id: string;
  clinicId: string;
  /** Qaysi filial kassasi (null — filiallarsiz yoki umumiy) */
  branchId?: string | null;
  date: string;
  type: CashMovementType;
  amount: number;
  method: PaymentMethod;
  note?: string | null;
  patientId?: string | null;
  transactionId?: string | null;
  createdByName?: string | null;
  createdAt: string;
}

/** Kassa yozuvlariga qilingan o'zgarishlar izi */
export interface CashAuditLog {
  id: string;
  clinicId: string;
  date: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  afterClose: boolean;
  byName?: string | null;
  byRole?: string | null;
  createdAt: string;
}

/** O'zgarishlar jurnali (Sozlamalar → Jurnal) — kim, qachon, nimani o'zgartirdi */
export type AuditAction = 'create' | 'update' | 'delete' | 'bulk_delete' | 'login';
export interface AuditLogEntry {
  id: string;
  clinicId: string;
  actorId?: string | null;
  actorName: string;
  actorRole: string;
  action: AuditAction;
  /** Jadval: Patient, Appointment, Transaction... ('Session' — tizimga kirish) */
  entity: string;
  entityId?: string | null;
  /** Yozuvni tanituvchi qisqa matn; bulk_delete da — nechta o'chirilgani */
  summary: string;
  /** { maydon: [eski, yangi] } — qo'shish/o'chirishda eski qiymat null */
  changes?: Record<string, [any, any]> | null;
  createdAt: string;
}
export interface AuditLogQuery {
  from?: string;
  to?: string;
  actor?: string;
  entity?: string;
  action?: string;
  q?: string;
  before?: string;
}

// ─── Xabarlar (yagona xabarlar tizimi) ───
// 'both' — ikkalasiga ham yuboradi (SMS uchun alohida pul ketadi).
// 'telegram_first' — Telegram bo'lsa faqat Telegram, bo'lmasa/xato bo'lsa SMS.
export type MessageChannel = 'sms' | 'telegram' | 'both' | 'telegram_first';
// Trigger ro'yxati backendda (backend/triggers.ts) va oddiy String ustunda
// saqlanadi — yangi trigger qo'shish uchun migratsiya kerak emas.
export type AutomationTrigger = string;

/** Backend qaytaradigan trigger tavsifi — forma shu asosda quriladi */
export interface TriggerDescriptor {
  id: string;
  label: string;
  supportsDoctorFilter: boolean;
  /** Tinch soatlar — trigger faqat shu oraliqda yuboradi (Toshkent vaqti) */
  sendWindow?: { fromHour: number; toHour: number };
  /** Auditoriya segmenti kerakmi (masalan, "jadval bo'yicha segmentga") */
  supportsSegment?: boolean;
  /** Yuborish jadvali (hafta kuni, soat) sozlanadimi */
  supportsSchedule?: boolean;
  offset?: {
    label: string;
    unit: 'hour' | 'day' | 'month';
    options: number[];
    default: number;
  };
}

export interface MessageTemplate {
  id: string;
  clinicId: string;
  name: string;
  text: string;
  eskizTemplateId?: number | null;
  eskizStatus?: string | null; // Eskiz moderatsiya holati: moderation/confirmed/declined/error/not_found
  eskizSubmittedAt?: string | null;
  createdAt?: string;
}

export interface AutomationRule {
  id: string;
  clinicId: string;
  name: string;
  templateId: string;
  trigger: AutomationTrigger;
  hoursBefore?: number | null;
  channel: MessageChannel;
  doctorId?: string | null;
  active: boolean;
  createdAt?: string;
  /**
   * Segment va jadval — API'da qoidaning oddiy maydonlari, lekin bazada
   * yon jadvalda saqlanadi (backend/ruleExtras.ts). Sabab: AutomationRule ga
   * ustun qo'shish migratsiya talab qiladi, deploy'da esa u yo'q.
   */
  segment?: AudienceSegment | null;
  schedule?: RuleSchedule | null;
}

export interface MessageLog {
  id: string;
  clinicId: string;
  patientId?: string | null;
  type: string;
  // 'Retried' — xato yozuv qayta yuborishga jo'natilgan, natijasi alohida logda
  // 'Skipped' — ataylab yuborilmagan, xato emas (eski yozuvlar: chastota chegarasi
  // olib tashlanishidan oldin shu holat bilan yozilgan)
  status: 'Sent' | 'Failed' | 'Retried' | 'Skipped';
  message?: string | null;
  error?: string | null;
  sentAt: string;
  channel: 'sms' | 'telegram';
  source: string; // 'manual' | 'auto' | 'bulk' | 'debt' | 'birthday' | 'noshow' | 'retry'
  ruleId?: string | null;
  refId?: string | null;
  recipient?: string | null;
  patient?: { id: string; firstName: string; lastName: string; phone?: string } | null;
}

/**
 * Bitta filtr sharti — yo maydon sharti, yo ichma-ich guruh.
 * Guruhda `conditions` bo'ladi; oddiy shartda `field`.
 * Shu tufayli eski tekis format ham o'qiladi (guruh — shunchaki ichki segment).
 */
export interface SegmentCondition {
  // Maydon sharti
  field?: string;
  op?: string;
  value?: any;
  // Guruh (qavs): "ayol VA (VIP YOKI implant)"
  match?: 'all' | 'any';
  conditions?: SegmentCondition[];
}

/**
 * Auditoriya segmenti — "kimga yuborish". Shartlar ro'yxati; qaysi maydonlar
 * mavjudligini backend/segmentFields.ts reyestri hal qiladi.
 * Eski maydonli format ham qabul qilinadi (saqlangan qoidalar uchun) va
 * server o'qishda avtomatik shartlarga aylantiradi.
 */
export interface AudienceSegment {
  match?: 'all' | 'any';
  conditions?: SegmentCondition[];

  // Eski format — faqat moslik uchun, yangi kodda ishlatilmaydi
  doctorId?: string | null;
  status?: 'Active' | 'All';
  inactiveMonths?: number | null;
  includeNeverVisited?: boolean;
  debtors?: boolean;
  birthdayToday?: boolean;
  birthdayMonth?: boolean;
}

/** Segment qurish uchun mavjud maydon (backenddan keladi) */
export interface SegmentFieldDescriptor {
  id: string;
  label: string;
  type: 'enum' | 'bool' | 'number' | 'months_ago' | 'days_ago' | 'text' | 'month_of_year';
  group: string;
  operators: { id: string; label: string; arity: 0 | 1 | 2 }[];
  options?: { value: string; label: string }[];
  unit?: string;
  defaultOp: string;
  defaultValue?: any;
}

/** Jadval bo'yicha yuborish qoidasi */
export interface RuleSchedule {
  kind: 'daily' | 'weekly' | 'monthly';
  /** 1=Dushanba ... 7=Yakshanba */
  weekday?: number;
  /** 1-28 */
  dayOfMonth?: number;
  /** Toshkent vaqti bo'yicha soat */
  hour: number;
}

/** Serverdan kelgan auditoriya hisobi */
export interface AudiencePreview {
  /** Xabar yetib boradigan bemorlar soni */
  total: number;
  /** Filtrga mos kelgan bemorlar (yetib bormaydiganlari bilan birga) */
  matched: number;
  unreachable: number;
  /** Kimga yetib bormaydi va nima uchun — klinika tuzata olishi uchun */
  unreachableList: { id: string; name: string; reason: string }[];
  /** Klinikadagi jami bemorlar (filtrlarsiz) */
  clinicTotal: number;
  /** Har bir shart YAKKA o'zi nechtaga mos — shart yonida ko'rsatiladi */
  conditionCounts: number[];
  conditions: SegmentCondition[];
  viaTelegram: number;
  viaSms: number;
  description: string;
  patientIds: string[];
  /** To'liq ro'yxat — kimga ketishini ko'rib chiqish uchun (500 tagacha) */
  recipients: {
    id: string;
    firstName: string;
    lastName: string;
    phone: string;
    channel: 'sms' | 'telegram';
    debt: number;
  }[];
  recipientsTruncated: boolean;
  sample: { id: string; firstName: string; lastName: string; debt: number }[];
}

/** Saqlangan segment — bir marta yig'ilib, qayta ishlatiladi */
export interface SavedSegment {
  id: string;
  name: string;
  segment: AudienceSegment;
  createdAt: string;
}

// Fonda ketayotgan qo'lda (bulk) yuborish holati
export interface BulkSendStatus {
  active: boolean;
  total?: number;
  sent?: number;
  failed?: number;
  done?: boolean;
  startedAt?: number;
  error?: string;
}

export interface InstallmentPlan {
  id: string;
  patientId: string;
  clinicId: string;
  doctorId?: string;
  service: string;
  totalAmount: number;
  totalPaid: number;
  startDate: string;
  endDate: string;
  status: 'Active' | 'Completed' | 'Cancelled';
  createdAt?: string;
  items?: InstallmentItem[];
  
  // Relations mapped out
  patient?: Patient;
  doctor?: Doctor;
}

export interface InstallmentItem {
  id: string;
  planId: string;
  expectedDate: string;
  amount: number;
  status: 'Pending' | 'Paid';
  paidDate?: string;
  transactionId?: string;
}

export interface Service {
  id?: number; // Optional because it might be auto-generated or missing in some contexts
  name: string;
  price: number;
  cost?: number; // Service cost (e.g., technician fee)
  duration?: number; // Optional, defaults to 60 minutes
  recallMonths?: number | null; // Necha oydan keyin nazoratga chaqirish (null — kerak emas)
  /** Bir nechta tishga qilinsa ham narx bir marta olinadi (konsultatsiya, tozalash); aks holda har tishga alohida */
  onePrice?: boolean;
  snomedCode?: string | null; // DHP Procedure.code uchun SNOMED CT kodi

  clinicId: string;
  categoryId?: string;
  category?: ServiceCategory;
}

export interface ServiceCategory {
  id: string;
  name: string;
  clinicId: string;
}

export interface ToothData {
  id: number;
  number: number; // 1-32
  conditions: ToothStatus[]; // Changed from single status to array
  notes?: string;
}

export interface NavItem {
  id: string;
  label: string;
  icon: any;
  roles: UserRole[];
}

// --- Super Admin Types ---

export interface SubscriptionPlan {
  id: string;
  name: string;
  price: number;
  maxDoctors: number;
  features: string[];
}

export interface Clinic {
  id: string;
  name: string;
  adminName: string;
  username: string;
  password?: string; // Only for display upon creation
  phone: string;
  address?: string; // New field
  email?: string; // New field
  inn?: string | null; // STIR — DHP Organization identifikatori
  ownerPhone?: string; // Dedicated phone for clinic owner to receive reports
  telegramChatId?: string | null; // Rahbar botga ulangan bo'lsa — uning Telegram chat ID si
  dailyReportEnabled?: boolean; // Rahbarga kunlik Telegram hisobot
  dailyReportTime?: string; // "HH:MM" (Toshkent), standart 22:00
  status: 'Active' | 'Blocked' | 'Pending';
  planId: string;
  subscriptionStartDate: string; // Added field
  expiryDate: string;
  monthlyRevenue: number; // For SaaS analytics
  botToken?: string; // Telegram bot token
  customPrice?: number; // Optional custom pricing for special offers
  subscriptionType: 'Paid' | 'Trial';
  facebookPageId?: string;
  facebookPageAccessToken?: string;
  facebookPageName?: string;
  startHour?: number;
  endHour?: number;
  enableReceipts?: boolean;
  notificationMode?: 'telegram_only' | 'sms_only' | 'both';
  eskizEmail?: string;
  hasPassword?: boolean;
  isConnected?: boolean;
  eskizTokenExpiry?: string;
  // DHP (davlat platformasi): dmedApiKey = client_id, dmedApiSecret = client_secret,
  // dmedClinicId = DHP Organization id. Ustun nomlari eski IT-MED davridan qolgan.
  dmedEnabled?: boolean;
  dmedApiKey?: string;
  dmedApiSecret?: string;
  dmedClinicId?: string;
  dhpEnvironment?: 'playground' | 'production' | null;
  dmedToken?: string;
  dmedTokenExpiry?: string;
  prepaymentEnabled?: boolean;
  prepaymentCardNumber?: string;
  prepaymentAmount?: number;
  salesAgentId?: string | null; // Biriktirilgan sotuvchi (reseller)
  accessControl?: string | AccessControl | null; // DB'da JSON string, frontendda parse qilinadi
  cashShiftsPerDay?: number; // kuniga nechta kassa smenasi (1 yoki 2)
  /** To'lov oynasidagi usullar (Sozlamalar → Maxsus imkoniyatlar). null — sukut ro'yxat */
  paymentMethods?: string[] | null;
  leadApiKey?: string | null;        // tashqi lid manbalari uchun kalit
  leadApiKeyCreatedAt?: string | null;
}

// Rol bo'yicha modul/ma'lumot ko'rish huquqlari (Sozlamalar → Ruxsatlar).
// Maydon yo'q bo'lsa — hozirgi (hammasi ochiq) xatti-harakat saqlanadi.
export interface RoleAccess {
  hiddenModules?: string[];   // yashirilgan modul id lari (nav id: 'finance', 'leads', ...)
  showFinance?: boolean;      // pul ko'rsatkichlari (dashboard KPI, tushum grafigi); default true
  showPatientPhone?: boolean; // bemor telefon raqamlari; default true
  // Ko'rish doirasi (hozircha faqat shifokor uchun): yoqilsa shifokor klinikadagi
  // BARCHA bemorlar va qabullarni ko'radi, nafaqat o'zinikini. Default false —
  // eski klinikalarda hech narsa o'zgarmaydi.
  // Ataylab moliyadan ajratilgan: "hamma qabulni ko'rsin, lekin kassani ko'rmasin"
  // eng ko'p so'raladigan kombinatsiya — buning uchun showFinance alohida qoladi.
  seeAllPatients?: boolean;
  // Xodim bemordan pulni o'zi qabul qila oladimi. O'chirilsa "To'lovni olish"
  // tugmasi yo'qoladi va faqat "Kassaga yuborish" qoladi. Default true —
  // ilgari hech qanday tekshiruv yo'q edi, eski klinikalarda hech nima o'zgarmaydi.
  canTakePayment?: boolean;
}

export interface AccessControl {
  doctor?: RoleAccess;
  receptionist?: RoleAccess;
}

export interface ICD10Code {
  code: string;
  name: string;
  description?: string;
}

export interface PatientDiagnosis {
  id: string;
  patientId: string;
  code: string;
  icd10?: ICD10Code;
  date: string;
  notes?: string;
  status: 'Active' | 'Resolved' | 'Chronic';
  clinicId: string;
}

export interface PatientPhoto {
  id: string;
  patientId: string;
  url: string;
  description?: string;
  category: string;
  date: string;
  createdAt: string;
}

export interface InventoryItem {
  id: string;
  name: string;
  unit: string;
  quantity: number;
  minQuantity: number;
  clinicId: string;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryLog {
  id: string;
  itemId: string;
  change: number;
  type: 'IN' | 'OUT';
  note?: string;
  date: string;
  userName: string;
  patientId?: string;
  patientName?: string;
}

export interface SMSCampaign {
  id: string;
  name: string;
  message: string;
  audience: 'all' | 'male' | 'female' | 'debtors';
  sentCount: number;
  status: 'Draft' | 'Sent' | 'Failed';
  date: string;
  clinicId: string;
}

// Workflow System Types
/** DHP sinxron holati (GET /api/dhp/status) */
export interface DhpStatus {
  enabled: boolean;
  environment: 'playground' | 'production' | null;
  mock: boolean;
  organizationId: string | null;
  counts: { pending: number; synced: number; error: number; skipped: number };
  recentErrors: { resourceType: string; localId: string; lastError: string | null; attempts: number; updatedAt: string }[];
  lastSyncedAt: string | null;
}

/** DHP ulanish tekshiruvi (POST /api/clinics/:id/dmed-test) */
export interface DhpTestResult {
  valid: boolean;
  error?: string;
  mock?: boolean;
  organization?: { id: string; name?: string } | null;
}

export interface Visit {
  id: string;
  patientId: string;
  appointmentId?: string; // Optional link to appointment
  date: string; // YYYY-MM-DD
  checkInTime: string; // ISO DateTime
  checkOutTime?: string; // ISO DateTime
  status: 'Waiting' | 'In Progress' | 'Completed' | 'Cancelled';
  complaints?: string; // Chief complaint
  vitalSigns?: string; // JSON string
  notes?: string; // General visit notes
  clinicId: string;

  // For UI display (populated from relations)
  patient?: Patient;
  diagnoses?: PatientDiagnosis[];
  procedures?: TreatmentProcedure[];
  transactions?: Transaction[];
}

export interface TreatmentProcedure {
  id: string;
  visitId: string;
  procedureName: string;
  toothNumber?: number; // 1-32, optional for general procedures
  toothSurface?: string; // e.g., "Mesial", "Distal", "Occlusal"
  status: 'Planned' | 'In Progress' | 'Completed' | 'Cancelled';
  basePrice: number;
  discount: number;
  finalPrice: number;
  materialsUsed?: string; // JSON array of materials
  notes?: string;
  duration?: number; // in minutes
  doctorId: string;
  doctorName: string;
  createdAt: string; // ISO DateTime
  completedAt?: string; // ISO DateTime
}

export interface Review {
  id: string;
  appointmentId: string;
  rating: number;
  comment?: string;
  createdAt: string;
  appointment?: Appointment;
}

export interface Lead {
  id: string;
  name: string;
  phone: string;
  service?: string;
  source?: string;
  notes?: string;
  address?: string;        // tashqi manbadan kelsa, bemorga aylantirishda ko'chiriladi
  dob?: string;            // tug'ilgan sana (kelgan bo'lsa)
  raw?: string;            // tashqi payload'ning asl nusxasi (JSON matn)
  status: 'New' | 'Contacted' | 'Thinking' | 'Booked' | 'Cancelled';
  createdAt: string;
  updatedAt: string;
  clinicId: string;
  branchId?: string | null;
}

// Qabulni yakunlash talablari (Sozlamalar → Xizmatlar): shu xizmat bajarilgan
// qabulni yakunlashdan oldin shifokor rasm yuklashi va/yoki material yozishi shart.
export interface ServiceRequirement {
  photo?: boolean;
  materials?: boolean;
}
/** xizmat id → talab. Bo'sh — hech qanday talab yo'q (sukut bo'yicha) */
export type VisitRequirements = Record<string, ServiceRequirement>;

/**
 * Qabulda ishlatilgan material — hali ombordan ayirilmagan. Protsedura bilan
 * birga tanlanadi, ombordan esa faqat "Qabulni yakunlash" bosilganda ayiriladi
 * (yakunlashdan oldin protsedura ro'yxatdan o'chirilishi mumkin).
 */
export interface PendingMaterial {
  itemId: string;
  name: string;
  unit: string;
  quantity: number;
}

// Nazorat (qayta tashrif): protseduradan keyin N oydan so'ng bemorni chaqirish
export interface Recall {
  id: string;
  clinicId: string;
  patientId: string;
  doctorId?: string | null;
  dueDate: string;            // YYYY-MM-DD
  reason?: string | null;     // "Plomba #36, Tozalash"
  status: 'planned' | 'reminded' | 'booked' | 'done' | 'cancelled';
  kind?: 'checkup' | 'treatment'; // nazorat ko'rigi | davolash davomi
  appointmentId?: string | null;
  remindedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  patient?: { id: string; firstName: string; lastName: string; phone: string; doctorId?: string | null };
}

// Bosh sahifadagi "Qo'ng'iroq qilish kerak" ro'yxati: bugungi natijalar jurnali
// (backend: /api/desk/calls). Kalit — ro'yxat qatori: 'cf-<qabul>', 'ld-<lid>' va h.k.
// Natija bo'lsa qator ro'yxatdan chiqadi.
export type CallResult = 'confirmed' | 'cancelled' | 'rescheduled' | 'booked' | 'thinking' | 'rejected' | 'dismissed' | 'greeted';

export interface CallLogEntry {
  /** Bugun necha marta ko'tarmadi */
  n?: number;
  r?: CallResult;
  /** Oxirgi amal vaqti (ISO) */
  at: string;
  /** Kim bosgan */
  by?: string | null;
}

export type CallLog = Record<string, CallLogEntry>;

/** noAnswer: +1 ko'tarmadi, -1 qaytarish; result: null — natijani olib tashlash */
export interface CallLogChange {
  noAnswer?: 1 | -1;
  result?: CallResult | null;
}

// Bosh sahifa xaritasi: bemor kabinetga kirgan payt (backend: /api/desk/flow).
// Kalit — qabul id. Qabulning holati o'zgarmaydi: bu faqat "hozir kabinetda" belgisi,
// qabul yakunlanganda (Completed) o'z-o'zidan ahamiyatini yo'qotadi.
export interface FlowEntry {
  /** Kabinetga kirgan payt (ISO) — Onlayn navbat va TV uchun bu chaqiruv payti */
  in: string;
  /** Kim belgilagan */
  by?: string | null;
  /** Oxirgi "qayta chaqirish" payti (ISO) — TV yana e'lon qiladi */
  call?: string;
}

export type FlowLog = Record<string, FlowEntry>;
/** Bugungi navbat raqamlari (talon): qabul id → raqam. Serverda beriladi, kun bo'yi o'zgarmaydi */
export type TicketLog = Record<string, number>;

// Sarlavhadagi qo'ng'iroqdagi bitta yozuv. Lenta har xodimniki alohida —
// serverda kim nimani oladi backend/notifications.ts da hal qilinadi.
export interface StaffNotification {
  id: string;
  type: string;               // 'payment_to_cashier', 'lab_order_ready', ...
  title: string;
  body?: string | null;
  link?: string | null;       // '/finance', '/patients/<id>'
  read: boolean;
  createdAt: string;
}

// Tashqi lid manbalari (yuboraman.uz va h.k.) uchun integratsiya ma'lumotlari.
export interface LeadApiKeyInfo {
  apiKey: string | null;
  createdAt: string | null;
  endpoint: string;
}

/** DentaCRM'ning o'z Instagram'i: AI kimga javob beradi */
export type SalesInstagramMode = 'off' | 'test' | 'all';

export interface SalesInstagramStatus {
  connected: boolean;
  username: string | null;
  mode: SalesInstagramMode;
  testChats: number;
  problem: string | null;
  connectedAt: string | null;
  lastEventAt: string | null;
}

/** Meta'ga lid signallari holati (SuperAdmin > Lidlar). Token bu yerga hech qachon kelmaydi. */
export interface MetaSignalsStatus {
  connected: boolean;
  pixelId: string;
  last: { at: string; ok: boolean; error: string | null; events: string[] } | null;
}

export interface SalesAgent {
  id: string;
  name: string;
  username: string;
  password?: string;
  phone: string;
  status: 'Active' | 'Blocked';
  clinicCount?: number;
  createdAt: string;
}

export interface LabTechnician {
  id: string;
  firstName: string;
  lastName: string;
  specialty: string;
  phone: string;
  status: 'Active' | 'Inactive' | 'Deleted';
  clinicId: string;
  username?: string;
  password?: string;
}

export interface LabOrder {
  id: string;
  patientName: string;
  doctorName: string;
  technicianId: string;
  technicianName: string;
  clinicId: string;
  orderType: string;
  material?: string;
  toothNumbers?: string;
  notes?: string;
  status: 'Pending' | 'In-Progress' | 'Ready' | 'Delivered' | 'Cancelled';
  priority: 'Normal' | 'Urgent';
  orderedAt: string;
  deadline: string;
  deliveredAt?: string;
  price: number;
  clinicianNotes?: string;
  technicianNotes?: string;
  /** Texnikka to'lov (Laboratoriya xarajati). Yo'q — hali to'lanmagan */
  expense?: LabOrderPayment | null;
}

export interface LabOrderPayment {
  id: string;
  amount: number;
  /** Eski avtomatik yozilgan to'lovlarda usul bo'lmasligi mumkin */
  method?: PaymentMethod | null;
  date: string;
}
