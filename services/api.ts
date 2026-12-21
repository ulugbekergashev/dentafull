import { Branch, Patient, Appointment, Transaction, Expense, Doctor, Receptionist, Clinic, SubscriptionPlan, Service, ServiceCategory, ICD10Code, PatientDiagnosis, InventoryItem, InventoryLog, Lead, LeadApiKeyInfo, MetaSignalsStatus, SalesInstagramMode, SalesInstagramStatus, InstallmentPlan, MessageTemplate, AutomationRule, MessageLog, MessageChannel, BulkSendStatus, TriggerDescriptor, AudienceSegment, AudiencePreview, SegmentFieldDescriptor, SavedSegment, StaffNotification, CashRegisterDay, CashMovement, CashAuditLog, AuditLogEntry, AuditLogQuery, Recall, DhpStatus, DhpTestResult, CallLog, CallLogChange, FlowLog, TicketLog, ServiceRequirement, VisitRequirements, LabOrder, PaymentMethod } from '../types';
import { addDaysISO, applyCallChange } from '../utils/desk';
import { formatDateToISO } from '../utils/dateUtils';
import { DEMO_SEED_VERSION } from './demoSeed';
import { applyClinicPaymentMethods } from '../utils/paymentMethods';
import type { DevTask, DevTaskStatus, NewDevTask } from '../utils/devTasks';
import type { LabOptions } from '../utils/labOptions';
import { clearAuth, readAuthRaw, readAuthToken, updateAuthToken } from './authStore';
import { reportSessionEnd } from './sessionReport';

// Demo: kassa yopilishlari va harakatlari (inkassatsiya, qaytarish, kassaga solish) boshqa demo
// ma'lumoti kabi shu kun davomida brauzerda saqlanadi; ertasi kuni demo yangidan boshlanadi
// (services/demoData.ts bilan bir xil qoida). Ilgari ular faqat xotirada turardi: sahifa
// yangilansa to'lovlar qolib, yopilish va inkassatsiya yo'qolardi — kassa "qaytib qolardi".
const DEMO_CASH_KEY = 'dentalflow_demo_cash';
const loadDemoCash = (): { closures: CashRegisterDay[]; movements: CashMovement[] } => {
    try {
        const s = JSON.parse(localStorage.getItem(DEMO_CASH_KEY) || 'null');
        if (s && s.seed === DEMO_SEED_VERSION && s.day === formatDateToISO(new Date())) {
            return { closures: Array.isArray(s.closures) ? s.closures : [], movements: Array.isArray(s.movements) ? s.movements : [] };
        }
    } catch { /* xotira yopiq yoki yozuv buzilgan — bo'sh boshlanadi */ }
    return { closures: [], movements: [] };
};
const demoCash = loadDemoCash();
const DEMO_CASH_REGISTER: CashRegisterDay[] = demoCash.closures;
const DEMO_CASH_MOVEMENTS: CashMovement[] = demoCash.movements;
const saveDemoCash = () => {
    try {
        localStorage.setItem(DEMO_CASH_KEY, JSON.stringify({
            seed: DEMO_SEED_VERSION, day: formatDateToISO(new Date()), closures: DEMO_CASH_REGISTER, movements: DEMO_CASH_MOVEMENTS,
        }));
    } catch { /* xotira yopiq — sessiya davomida ishlayveradi */ }
};
// Demo: bugungi qo'ng'iroq natijalari ham faqat sessiya davomida
let DEMO_CALLS: { date: string; entries: CallLog } = { date: '', entries: {} };
// Demo: bosh sahifa xaritasidagi "kabinetda" belgilari demo ma'lumoti bilan birga saqlanadi (demoData)
const demoAssignTickets = (date: string, ids: string[]) => {
    const day = demoFlowDay(date);
    for (const id of ids) if (!day.tickets[id]) day.tickets[id] = ++day.seq;
};
const demoFlowBody = (date: string) => {
    const day = demoFlowDay(date);
    return { date, entries: { ...day.entries }, tickets: { ...day.tickets } };
};
// Demo: qabulni yakunlash talablari (xizmat → rasm/material) ham sessiya davomida
let DEMO_VISIT_REQ: VisitRequirements = {};

export interface CashCloseInput {
    clinicId: string;
    date: string;
    shift?: number;
    shiftStart?: string;
    shiftEnd?: string;
    openingCash?: number;
    countedCash: number;
    /** Shundan rahbarga topshirildi */
    handedOver?: number;
    expectedCash: number;
    countedCard?: number | null;
    expectedCard?: number | null;
    countedClick?: number | null;
    expectedClick?: number | null;
    note?: string;
}
import { DEMO_PATIENTS, DEMO_APPOINTMENTS, DEMO_TRANSACTIONS, DEMO_EXPENSES, DEMO_DOCTORS, DEMO_SERVICES, DEMO_CLINIC, DEMO_CLINICS, DEMO_PLAN, DEMO_INVENTORY, DEMO_INVENTORY_LOGS, DEMO_RECEPTIONISTS, DEMO_TEETH, DEMO_DIAGNOSES, DEMO_CATEGORIES, DEMO_LEADS, DEMO_INSTALLMENTS, DEMO_LAB_TECHNICIANS, DEMO_LAB_ORDERS, DEMO_MESSAGE_TEMPLATES, DEMO_AUTOMATION_RULES, DEMO_MESSAGE_LOGS, DEMO_TRIGGERS, DEMO_SEGMENT_FIELDS, DEMO_RECALLS, DEMO_FLOW, demoFlowDay, ensureDemoData, saveDemoData, DEMO_AUDIT_ACTORS, demoAuditLogs } from './demoData';

// Determine API URL based on hostname to avoid Vercel env var issues
const isProduction = window.location.hostname.includes('vercel.app') || window.location.hostname.includes('dentacrm.uz');
const getBaseUrl = () => {
    if (isProduction) return 'https://dentafull-production.up.railway.app/api';
    const envUrl = import.meta.env.VITE_API_URL || 'http://localhost:3001';
    return envUrl.endsWith('/api') ? envUrl : `${envUrl}/api`;
};
export const API_URL = getBaseUrl();

console.log('🔌 API Configuration:', {
    hostname: window.location.hostname,
    isProduction,
    API_URL
});

export const isDemoMode = () => {
    try {
        const stored = readAuthRaw();
        if (stored) {
            const parsed = JSON.parse(stored);
            return parsed.isDemo === true;
        }
    } catch (e) {
        return false;
    }
    return false;
};

// ─── Faol filial ─────────────────────────────────────────────────────────────
// Sarlavhada tanlangan filial. Har bir so'rovga X-Branch-Id sifatida qo'shiladi,
// server yangi bemor/qabul/to'lov/xarajatni shu filialga yozadi. Bitta joyda
// hal qilinadi — kalendar, bemor kartasi, kassa: yaratish nuqtalari ko'p, har
// biriga branchId uzatib yurish o'rniga sarlavha yetarli.
// Brauzerda saqlanadi: sahifa yangilansa ham tanlov qolsin.
export const ACTIVE_BRANCH_KEY = 'dentalflow_branch';
let activeBranchId: string | null = (() => {
    try { return localStorage.getItem(ACTIVE_BRANCH_KEY) || null; } catch { return null; }
})();
export const getActiveBranchId = () => activeBranchId;
export const setActiveBranchId = (id: string | null) => {
    activeBranchId = id || null;
    try {
        if (activeBranchId) localStorage.setItem(ACTIVE_BRANCH_KEY, activeBranchId);
        else localStorage.removeItem(ACTIVE_BRANCH_KEY);
    } catch { /* xotira yopiq bo'lsa — sessiya davomida baribir ishlaydi */ }
};

const MAX_RETRIES = 3;
const INITIAL_BACKOFF = 1000; // 1 second

async function fetchWithRetry(url: string, options: RequestInit, retries = MAX_RETRIES, backoff = INITIAL_BACKOFF): Promise<Response> {
    try {
        const response = await fetch(url, options);

        // Check if we should retry based on status
        // Retry on 5xx (Server Error), 408 (Timeout), 429 (Too Many Requests)
        // AND ONLY if it is a GET request (safe to retry)
        if (!response.ok && (response.status >= 500 || response.status === 408 || response.status === 429)) {
            const method = options.method || 'GET';
            if (retries > 0 && method === 'GET') {
                console.warn(`Request to ${url} failed with status ${response.status}.Retrying in ${backoff}ms... (${retries} attempts left)`);
                await new Promise(resolve => setTimeout(resolve, backoff));
                return fetchWithRetry(url, options, retries - 1, backoff * 2);
            }
        }

        return response;
    } catch (error) {
        // Network errors (fetch throws generic TypeError for network issues)
        const method = options.method || 'GET';
        if (retries > 0 && method === 'GET') {
            console.warn(`Network error for ${url}.Retrying in ${backoff}ms... (${retries} attempts left)`, error);
            await new Promise(resolve => setTimeout(resolve, backoff));
            return fetchWithRetry(url, options, retries - 1, backoff * 2);
        }
        throw error;
    }
}

/** Demo rejimda serverga bog'liq amal bosilganda ko'rsatiladigan xabar */
export const DEMO_UNAVAILABLE = 'Demo rejimida bu amal mavjud emas';

/** Demo: bemor rasmi serverga yuklanmaydi — brauzerda kichraytirilib, demo ichida saqlanadi */
const demoImageUrl = (file: File, max = 320): Promise<string> => new Promise((resolve, reject) => {
    const src = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * k));
        canvas.height = Math.max(1, Math.round(img.height * k));
        canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(src);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => {
        URL.revokeObjectURL(src);
        reject(new Error(DEMO_UNAVAILABLE));
    };
    img.src = src;
});

async function fetchJson<T>(url: string, options: RequestInit = {}): Promise<T> {
    // Demo butunlay brauzerda ishlaydi. Demo tarmog'i yo'q metod shu yerda to'xtaydi:
    // aks holda so'rov production API'ga "demo-token" bilan borib 401 olardi, 401 esa
    // demo foydalanuvchini tizimdan chiqarib yuborardi (auth:unauthorized).
    if (isDemoMode()) throw new Error(DEMO_UNAVAILABLE);
    const headers: HeadersInit = {
        ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...(options.headers || {}),
    };

    const token = readAuthToken();
    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }
    if (activeBranchId) {
        headers['X-Branch-Id'] = activeBranchId;
    }

    const response = await fetchWithRetry(`${API_URL}${url}`, {
        ...options,
        headers,
    });

    // Backend tokenni yangilagan bo'lsa (muddati yaqinlashgan), uni jimgina saqlaymiz.
    // Foydalanuvchi faol ekan, sessiyasi hech qachon tugamaydi.
    const refreshedToken = response.headers.get('X-Refreshed-Token');
    // Sessiya qaysi joyda saqlangan bo'lsa, o'shanisi yangilanadi (services/authStore.ts)
    if (refreshedToken) updateAuthToken(refreshedToken);

    // 401 — token yo'q/yaroqsiz. 403 esa ikki xil bo'lishi mumkin: rol yetarli emas
    // (sessiya joyida) yoki eski backend token uchun 403 qaytargan. Ikkinchisida ham
    // sessiyani tugatish kerak, aks holda "Qayta yuklash" o'lik token bilan aylanaveradi.
    let isSessionExpired = response.status === 401;
    if (response.status === 403) {
        const data = await response.clone().json().catch(() => ({} as any));
        isSessionExpired = typeof data?.error === 'string' && data.error.includes('Token yaroqsiz');
    }

    if (isSessionExpired) {
        // Nega chiqarilgani serverga yoziladi (DiagEvent 'session_end') — tozalashdan OLDIN,
        // aks holda kirish yozuvi qayerda turgani ko'rinmay qoladi
        reportSessionEnd(API_URL, { reason: token ? 'rejected' : 'no_token', status: response.status, path: url, token });
        clearAuth();
        window.dispatchEvent(new Event('auth:unauthorized'));
        // We throw an error to stop execution, but the event listener in App.tsx will handle the redirect/UI update
        throw new Error('Session expired');
    }

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || `API request failed: ${response.statusText}`);
    }
    return response.json();
}

export interface InstagramStatus {
    available: boolean;
    connected: boolean;
    username: string | null;
    autoReply: boolean;
    problem: string | null;
    tokenExpiresAt: string | null;
}

export const api = {
    auth: {
        login: async (username: string, password: string) => {
            const response = await fetch(`${API_URL}/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password }),
            });
            return response.json();
        },
    },
    patients: {
        getAll: (clinicId: string) => {
            // Nusxa: ilova holati demo massivining o'zi bo'lib qolmasin (qo'shilgan yozuv ko'rinmay qolardi)
            if (isDemoMode()) return Promise.resolve([...DEMO_PATIENTS]);
            return fetchJson<Patient[]>(`/patients?clinicId=${clinicId}`);
        },
        getById: (id: string) => {
            if (isDemoMode()) {
                const patient = DEMO_PATIENTS.find(p => p.id === id);
                return patient ? Promise.resolve(patient) : Promise.reject('Patient not found');
            }
            return fetchJson<Patient>(`/patients/${id}`);
        },
        create: (data: Omit<Patient, 'id'>) => {
            if (isDemoMode()) {
                const newPatient = { ...data, id: `demo-patient-${Date.now()}-${Math.floor(Math.random() * 1000)}` } as Patient;
                DEMO_PATIENTS.push(newPatient);
                saveDemoData();
                return Promise.resolve(newPatient);
            }
            return fetchJson<Patient>('/patients', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        update: (id: string, data: Partial<Patient>) => {
            if (isDemoMode()) {
                const index = DEMO_PATIENTS.findIndex(p => p.id === id);
                if (index !== -1) {
                    DEMO_PATIENTS[index] = { ...DEMO_PATIENTS[index], ...data };
                    saveDemoData();
                    return Promise.resolve(DEMO_PATIENTS[index]);
                }
                return Promise.reject('Patient not found');
            }
            return fetchJson<Patient>(`/patients/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        delete: (id: string) => {
            if (isDemoMode()) {
                const index = DEMO_PATIENTS.findIndex(p => p.id === id);
                if (index !== -1) {
                    DEMO_PATIENTS.splice(index, 1);
                    saveDemoData();
                }
                return Promise.resolve({ success: true });
            }
            return fetchJson<{ success: true }>(`/patients/${id}`, {
                method: 'DELETE',
            });
        },
        remindDebt: (id: string, amount?: number) => {
            if (isDemoMode()) return Promise.resolve({ success: true });
            return fetchJson<{ success: true }>(`/patients/${id}/remind-debt`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ amount }),
            });
        },
        // channel: 'auto' — Telegram, bo'lmasa SMS; yoki aniq kanal.
        sendMessage: (id: string, message: string, channel: 'auto' | 'telegram' | 'sms' = 'auto') => {
            if (isDemoMode()) return Promise.resolve({ success: true });
            return fetchJson<{ success: true }>(`/patients/${id}/send-message`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message, channel }),
            });
        },
        uploadAvatar: (id: string, file: File) => {
            if (isDemoMode()) return demoImageUrl(file).then(url => ({ success: true as const, url }));
            const formData = new FormData();
            formData.append('photo', file);
            return fetchJson<{ success: true, url: string }>(`/patients/${id}/avatar`, {
                method: 'POST',
                body: formData,
            });
        },
        uploadPortrait: (id: string, file: File) => {
            if (isDemoMode()) return demoImageUrl(file, 640).then(url => ({ success: true as const, url }));
            const formData = new FormData();
            formData.append('photo', file);
            return fetchJson<{ success: true, url: string }>(`/patients/${id}/portrait`, {
                method: 'POST',
                body: formData,
            });
        },
        lookupPinfl: (pinfl: string) => {
            if (isDemoMode()) {
                // Mock DMED response for demo testing
                return Promise.resolve({
                    firstName: 'Eldor',
                    lastName: 'Abduqodirov',
                    dob: '1990-05-15',
                    gender: 'Male',
                    pinfl: pinfl,
                    address: 'Toshkent sh., Yunusobod tumani'
                });
            }
            return fetchJson<any>(`/patients/lookup/${pinfl}`);
        },
    },
    appointments: {
        getAll: (clinicId: string) => {
            if (isDemoMode()) {
                ensureDemoData();
                return Promise.resolve([...DEMO_APPOINTMENTS]);
            }
            return fetchJson<Appointment[]>(`/appointments?clinicId=${clinicId}`);
        },
        // Bir kunlik qabullar — bosh sahifadagi navbatni yangilab turish uchun (yengil so'rov)
        getByDate: (clinicId: string, date: string) => {
            if (isDemoMode()) {
                // Demo kuni "yashaydi": har so'rovda qabullar hozirgi soatga yetkaziladi
                ensureDemoData();
                return Promise.resolve(DEMO_APPOINTMENTS.filter(a => a.date === date));
            }
            return fetchJson<Appointment[]>(`/appointments?clinicId=${clinicId}&date=${encodeURIComponent(date)}`);
        },
        create: (data: Omit<Appointment, 'id'>) => {
            if (isDemoMode()) {
                const newAppt = { ...data, id: `demo-appt-${Date.now()}-${Math.floor(Math.random() * 1000)}` } as Appointment;
                DEMO_APPOINTMENTS.push(newAppt);
                saveDemoData();
                return Promise.resolve(newAppt);
            }
            return fetchJson<Appointment>('/appointments', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        update: (id: string, data: Partial<Appointment>) => {
            if (isDemoMode()) {
                const index = DEMO_APPOINTMENTS.findIndex(a => a.id === id);
                if (index !== -1) {
                    DEMO_APPOINTMENTS[index] = { ...DEMO_APPOINTMENTS[index], ...data };
                    saveDemoData();
                    return Promise.resolve(DEMO_APPOINTMENTS[index]);
                }
                return Promise.reject('Appointment not found');
            }
            return fetchJson<Appointment>(`/appointments/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        delete: (id: string) => {
            if (isDemoMode()) {
                const index = DEMO_APPOINTMENTS.findIndex(a => a.id === id);
                if (index !== -1) {
                    DEMO_APPOINTMENTS.splice(index, 1);
                    saveDemoData();
                }
                return Promise.resolve({ success: true });
            }
            return fetchJson<{ success: true }>(`/appointments/${id}`, {
                method: 'DELETE',
            });
        },
        remind: (id: string) => {
            if (isDemoMode()) return Promise.resolve({ success: true });
            return fetchJson<{ success: true }>(`/appointments/${id}/remind`, {
                method: 'POST',
            });
        },
    },
    installments: {
        getAll: (clinicId?: string, patientId?: string) => {
            if (isDemoMode()) {
                 let results = [...DEMO_INSTALLMENTS];
                 if (patientId) results = results.filter(p => p.patientId === patientId);
                 if (clinicId) results = results.filter(p => p.clinicId === clinicId);
                 return Promise.resolve(results);
            }
            const query = new URLSearchParams();
            if (clinicId) query.append('clinicId', clinicId);
            if (patientId) query.append('patientId', patientId);
            return fetchJson<any[]>(`/installments?${query.toString()}`);
        },
        create: (data: any) => {
            if (isDemoMode()) {
                const newPlan = { 
                    ...data, 
                    id: `demo-ins-${Date.now()}`,
                    totalPaid: parseFloat(data.totalPaid || 0),
                    items: data.items.map((it: any, i: number) => ({ ...it, id: `demo-item-${Date.now()}-${i}` }))
                };
                DEMO_INSTALLMENTS.push(newPlan);
                saveDemoData();
                return Promise.resolve(newPlan);
            }
            return fetchJson<any>('/installments', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data)
            });
        },
        pay: (itemId: string, date: string, paymentMethod: string) => {
            if (isDemoMode()) {
                let foundItem: any = null;
                let foundPlan: any = null;
                DEMO_INSTALLMENTS.forEach(p => {
                    const item = p.items?.find(it => it.id === itemId);
                    if (item) {
                        foundItem = item;
                        foundPlan = p;
                    }
                });
                
                if (foundItem && foundPlan) {
                    foundItem.status = 'Paid';
                    foundItem.paidDate = date;
                    foundPlan.totalPaid += foundItem.amount;
                    if (foundPlan.items.every((it: any) => it.status === 'Paid')) {
                        foundPlan.status = 'Completed';
                    }
                    
                    const patient = DEMO_PATIENTS.find(p => p.id === foundPlan.patientId);
                    const doctor = DEMO_DOCTORS.find(d => d.id === foundPlan.doctorId);

                    const newTx: Transaction = {
                        id: `demo-tx-${Date.now()}`,
                        patientId: foundPlan.patientId,
                        patientName: patient ? `${patient.lastName} ${patient.firstName}` : 'Bemor',
                        clinicId: foundPlan.clinicId,
                        doctorId: foundPlan.doctorId,
                        doctorName: doctor ? `${doctor.lastName} ${doctor.firstName}` : '',
                        amount: foundItem.amount,
                        date: date,
                        service: `Bo'lib to'lash (${foundPlan.service})`,
                        type: paymentMethod as any,
                        status: 'Paid'
                    };
                    DEMO_TRANSACTIONS.push(newTx);
                    saveDemoData();
                    return Promise.resolve({ success: true, item: foundItem, transaction: newTx });
                }
                return Promise.reject("Item not found");
            }
            return fetchJson<any>(`/installments/${itemId}/pay`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ date, paymentMethod })
            });
        },
        delete: (id: string) => {
             if (isDemoMode()) {
                 const idx = DEMO_INSTALLMENTS.findIndex(p => p.id === id);
                 if (idx !== -1) {
                     DEMO_INSTALLMENTS.splice(idx, 1);
                     saveDemoData();
                 }
                 return Promise.resolve({ success: true });
             }
             return fetchJson<{ success: true }>(`/installments/${id}`, { method: 'DELETE' });
        }
    },
    transactions: {
        getAll: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve([...DEMO_TRANSACTIONS]);
            return fetchJson<Transaction[]>(`/transactions?clinicId=${clinicId}`);
        },
        // Bir kunlik kassa yozuvlari — navbatda qabul yakunlanganda "olinmagan pul" to'g'ri chiqishi uchun
        getByDate: (clinicId: string, date: string) => {
            if (isDemoMode()) return Promise.resolve(DEMO_TRANSACTIONS.filter(t => t.date === date));
            return fetchJson<Transaction[]>(`/transactions?clinicId=${clinicId}&date=${encodeURIComponent(date)}`);
        },
        create: (data: Omit<Transaction, 'id'>) => {
            if (isDemoMode()) {
                // Prevent duplicates in demo mode
                const exists = DEMO_TRANSACTIONS.some(t =>
                    t.patientId === data.patientId &&
                    t.date === data.date &&
                    t.amount === data.amount &&
                    t.service === data.service
                );

                if (exists) {
                    return Promise.reject('Duplicate transaction');
                }

                const newTx = { ...data, id: `demo-tx-${Date.now()}-${Math.floor(Math.random() * 1000)}` } as Transaction;
                DEMO_TRANSACTIONS.push(newTx);
                saveDemoData();
                return Promise.resolve(newTx);
            }
            return fetchJson<Transaction>('/transactions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        /** Qarzni to'lash (qisman yoki to'liq) — serverda bitta atomar amal */
        payDebt: (id: string, input: { amount: number; method: string; date: string }) => {
            if (isDemoMode()) {
                const index = DEMO_TRANSACTIONS.findIndex(t => t.id === id);
                if (index === -1) return Promise.reject('Transaction not found');
                const debt = DEMO_TRANSACTIONS[index];
                const paid = Math.min(input.amount, debt.amount);
                const forDate = debt.forDate || String(debt.date).slice(0, 10);
                if (paid >= debt.amount) {
                    DEMO_TRANSACTIONS[index] = { ...debt, status: 'Paid', type: input.method as any, date: input.date, forDate };
                    saveDemoData();
                    return Promise.resolve({ paid: DEMO_TRANSACTIONS[index], remaining: null as Transaction | null });
                }
                DEMO_TRANSACTIONS[index] = { ...debt, amount: debt.amount - paid };
                const paidTx = {
                    ...debt, id: `demo-tx-${Date.now()}-${Math.floor(Math.random() * 1000)}`, amount: paid, status: 'Paid',
                    type: input.method, service: `${debt.service} (Qarzdorlik yopildi)`, date: input.date, forDate,
                    discountPercent: 0, discountAmount: 0, isDebt: false,
                } as Transaction;
                DEMO_TRANSACTIONS.push(paidTx);
                saveDemoData();
                return Promise.resolve({ paid: paidTx, remaining: DEMO_TRANSACTIONS[index] as Transaction | null });
            }
            return fetchJson<{ paid: Transaction; remaining: Transaction | null }>(`/transactions/${id}/pay`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(input),
            });
        },
        update: (id: string, data: Partial<Transaction>) => {
            if (isDemoMode()) {
                const index = DEMO_TRANSACTIONS.findIndex(t => t.id === id);
                if (index !== -1) {
                    DEMO_TRANSACTIONS[index] = { ...DEMO_TRANSACTIONS[index], ...data };
                    saveDemoData();
                    return Promise.resolve(DEMO_TRANSACTIONS[index]);
                }
                return Promise.reject('Transaction not found');
            }
            const url = `/transactions/${id}`;
            console.log('Transaction update URL:', url, 'Data:', data);
            return fetchJson<Transaction>(url, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        delete: (id: string) => {
            if (isDemoMode()) {
                const index = DEMO_TRANSACTIONS.findIndex(t => t.id === id);
                if (index !== -1) {
                    DEMO_TRANSACTIONS.splice(index, 1);
                    saveDemoData();
                }
                return Promise.resolve({ success: true as const });
            }
            return fetchJson<{ success: true }>(`/transactions/${id}`, { method: 'DELETE' });
        },
    },
    expenses: {
        getAll: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve([...DEMO_EXPENSES]);
            return fetchJson<Expense[]>(`/expenses?clinicId=${clinicId}`);
        },
        create: (data: Omit<Expense, 'id'>) => {
            if (isDemoMode()) {
                const newExpense = { ...data, id: `demo-exp-${Date.now()}-${Math.floor(Math.random() * 1000)}` } as Expense;
                DEMO_EXPENSES.push(newExpense);
                saveDemoData();
                return Promise.resolve(newExpense);
            }
            return fetchJson<Expense>('/expenses', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        update: (id: string, data: Partial<Expense>) => {
            if (isDemoMode()) {
                const index = DEMO_EXPENSES.findIndex(e => e.id === id);
                if (index !== -1) {
                    DEMO_EXPENSES[index] = { ...DEMO_EXPENSES[index], ...data };
                    saveDemoData();
                    return Promise.resolve(DEMO_EXPENSES[index]);
                }
                return Promise.reject('Expense not found');
            }
            return fetchJson<Expense>(`/expenses/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        delete: (id: string) => {
            if (isDemoMode()) {
                const index = DEMO_EXPENSES.findIndex(e => e.id === id);
                if (index !== -1) {
                    DEMO_EXPENSES.splice(index, 1);
                    saveDemoData();
                }
                return Promise.resolve({ success: true });
            }
            return fetchJson<{ success: true }>(`/expenses/${id}`, { method: 'DELETE' });
        },
    },
    cashRegister: {
        getAll: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve([...DEMO_CASH_REGISTER]);
            return fetchJson<CashRegisterDay[]>(`/cash-register?clinicId=${clinicId}`);
        },
        close: (data: CashCloseInput) => {
            if (isDemoMode()) {
                const shift = data.shift || 1;
                const closure: CashRegisterDay = {
                    id: `demo-close-${data.date}-${shift}`,
                    clinicId: data.clinicId,
                    date: data.date,
                    shift,
                    shiftStart: data.shiftStart || null,
                    shiftEnd: data.shiftEnd || null,
                    openingCash: data.openingCash || 0,
                    countedCash: data.countedCash,
                    handedOver: data.handedOver || 0,
                    expectedCash: data.expectedCash,
                    difference: data.countedCash - data.expectedCash,
                    countedCard: data.countedCard ?? null,
                    expectedCard: data.expectedCard ?? null,
                    countedClick: data.countedClick ?? null,
                    expectedClick: data.expectedClick ?? null,
                    note: data.note || null,
                    closedByName: 'Demo',
                    closedByRole: 'CLINIC_ADMIN',
                    closedAt: new Date().toISOString(),
                };
                const i = DEMO_CASH_REGISTER.findIndex(c => c.date === data.date && c.shift === shift);
                if (i !== -1) DEMO_CASH_REGISTER[i] = closure; else DEMO_CASH_REGISTER.push(closure);
                saveDemoCash();
                return Promise.resolve(closure);
            }
            return fetchJson<CashRegisterDay>('/cash-register/close', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        reopen: (date: string, shift?: number) => {
            if (isDemoMode()) {
                const i = DEMO_CASH_REGISTER.findIndex(c => c.date === date && (!shift || c.shift === shift));
                if (i !== -1) DEMO_CASH_REGISTER.splice(i, 1);
                saveDemoCash();
                return Promise.resolve({ success: true as const });
            }
            const q = shift ? `?shift=${shift}` : '';
            return fetchJson<{ success: true }>(`/cash-register/${date}${q}`, { method: 'DELETE' });
        },
    },
    cashMovements: {
        getAll: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve([...DEMO_CASH_MOVEMENTS]);
            return fetchJson<CashMovement[]>(`/cash-movements?clinicId=${clinicId}`);
        },
        create: (data: Omit<CashMovement, 'id' | 'createdAt' | 'createdByName'>) => {
            if (isDemoMode()) {
                const m = { ...data, id: `demo-mv-${Date.now()}`, createdAt: new Date().toISOString(), createdByName: 'Demo' } as CashMovement;
                DEMO_CASH_MOVEMENTS.push(m);
                saveDemoCash();
                return Promise.resolve(m);
            }
            return fetchJson<CashMovement>('/cash-movements', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        delete: (id: string) => {
            if (isDemoMode()) {
                const i = DEMO_CASH_MOVEMENTS.findIndex(m => m.id === id);
                if (i !== -1) DEMO_CASH_MOVEMENTS.splice(i, 1);
                saveDemoCash();
                return Promise.resolve({ success: true as const });
            }
            return fetchJson<{ success: true }>(`/cash-movements/${id}`, { method: 'DELETE' });
        },
    },
    cashAudit: {
        getAll: (clinicId: string, date?: string) => {
            if (isDemoMode()) return Promise.resolve([] as CashAuditLog[]);
            const q = date ? `&date=${date}` : '';
            return fetchJson<CashAuditLog[]>(`/cash-audit?clinicId=${clinicId}${q}`);
        },
    },
    // O'zgarishlar jurnali — faqat klinika egasi uchun (backend ham tekshiradi)
    auditLogs: {
        list: (clinicId: string, query: AuditLogQuery = {}) => {
            if (isDemoMode()) return Promise.resolve(demoAuditLogs(query));
            const params = new URLSearchParams({ clinicId });
            Object.entries(query).forEach(([k, v]) => { if (v) params.set(k, String(v)); });
            return fetchJson<{ items: AuditLogEntry[]; nextBefore: string | null }>(`/audit-logs?${params.toString()}`);
        },
        actors: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve(DEMO_AUDIT_ACTORS);
            return fetchJson<{ name: string; role: string }[]>(`/audit-logs/actors?clinicId=${clinicId}`);
        },
    },
    doctors: {
        getAll: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve([...DEMO_DOCTORS]);
            return fetchJson<Doctor[]>(`/doctors?clinicId=${clinicId}`);
        },
        create: (data: Omit<Doctor, 'id'>) => {
            if (isDemoMode()) {
                const newDoc = { ...data, id: `demo-doctor-${Date.now()}` } as Doctor;
                DEMO_DOCTORS.push(newDoc);
                saveDemoData();
                return Promise.resolve(newDoc);
            }
            return fetchJson<Doctor>('/doctors', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        /** Individual tarif: shifokor yo'q bo'lsa server egasining ismi bilan yaratadi, bor bo'lsa o'shani qaytaradi */
        ensureSolo: (clinicId: string) => {
            if (isDemoMode()) {
                if (DEMO_DOCTORS.length > 0) return Promise.resolve(DEMO_DOCTORS[0]);
                const newDoc = { id: `demo-doctor-${Date.now()}`, firstName: 'Admin', lastName: 'Doctor', specialty: 'Stomatolog', phone: '', status: 'Active', clinicId } as Doctor;
                DEMO_DOCTORS.push(newDoc);
                saveDemoData();
                return Promise.resolve(newDoc);
            }
            return fetchJson<Doctor>('/doctors/solo', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ clinicId }),
            });
        },
        update: (id: string, data: Partial<Doctor>) => {
            if (isDemoMode()) {
                const index = DEMO_DOCTORS.findIndex(d => d.id === id);
                if (index !== -1) {
                    DEMO_DOCTORS[index] = { ...DEMO_DOCTORS[index], ...data };
                    saveDemoData();
                    return Promise.resolve(DEMO_DOCTORS[index]);
                }
                return Promise.reject('Doctor not found');
            }
            return fetchJson<Doctor>(`/doctors/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        delete: (id: string) => {
            if (isDemoMode()) {
                const index = DEMO_DOCTORS.findIndex(d => d.id === id);
                if (index !== -1) {
                    DEMO_DOCTORS.splice(index, 1);
                    saveDemoData();
                }
                return Promise.resolve({ success: true });
            }
            return fetchJson<{ success: true }>(`/doctors/${id}`, {
                method: 'DELETE',
            });
        },
    },
    branches: {
        getAll: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve([] as Branch[]);
            return fetchJson<Branch[]>(`/branches?clinicId=${clinicId}`);
        },
        // assignExisting — birinchi filial yaratilganda mavjud yozuvlarni unga biriktirish.
        create: (data: { clinicId: string; name: string; address?: string; phone?: string; assignExisting?: boolean }) => {
            if (isDemoMode()) return Promise.reject(new Error("Demo rejimida filial qo'shib bo'lmaydi"));
            return fetchJson<Branch & { assigned: number }>('/branches', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        update: (id: string, data: Partial<Pick<Branch, 'name' | 'address' | 'phone' | 'sortOrder'>>) => {
            if (isDemoMode()) return Promise.reject(new Error("Demo rejimida filialni o'zgartirib bo'lmaydi"));
            return fetchJson<Branch>(`/branches/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        delete: (id: string) => {
            if (isDemoMode()) return Promise.reject(new Error("Demo rejimida filialni o'chirib bo'lmaydi"));
            return fetchJson<{ success: true }>(`/branches/${id}`, { method: 'DELETE' });
        },
    },
    receptionists: {
        getAll: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve([...DEMO_RECEPTIONISTS]);
            return fetchJson<Receptionist[]>(`/receptionists?clinicId=${clinicId}`);
        },
        create: (data: Omit<Receptionist, 'id'>) => {
            if (isDemoMode()) {
                const newRec = { ...data, id: `demo-rec-${Date.now()}` } as Receptionist;
                DEMO_RECEPTIONISTS.push(newRec);
                saveDemoData();
                return Promise.resolve(newRec);
            }
            return fetchJson<Receptionist>('/receptionists', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        update: (id: string, data: Partial<Receptionist>) => {
            if (isDemoMode()) {
                const index = DEMO_RECEPTIONISTS.findIndex(r => r.id === id);
                if (index !== -1) {
                    DEMO_RECEPTIONISTS[index] = { ...DEMO_RECEPTIONISTS[index], ...data };
                    saveDemoData();
                    return Promise.resolve(DEMO_RECEPTIONISTS[index]);
                }
                return Promise.reject('Receptionist not found');
            }
            return fetchJson<Receptionist>(`/receptionists/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        delete: (id: string) => {
            if (isDemoMode()) {
                const index = DEMO_RECEPTIONISTS.findIndex(r => r.id === id);
                if (index !== -1) {
                    DEMO_RECEPTIONISTS.splice(index, 1);
                    saveDemoData();
                }
                return Promise.resolve({ success: true });
            }
            return fetchJson<{ success: true }>(`/receptionists/${id}`, {
                method: 'DELETE',
            });
        },
    },
    services: {
        getAll: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve([...DEMO_SERVICES]);
            return fetchJson<Service[]>(`/services?clinicId=${clinicId}`);
        },
        create: (data: Omit<Service, 'id'>) => {
            if (isDemoMode()) {
                const newService: Service = { ...data, id: Date.now() + Math.floor(Math.random() * 1000) } as Service;
                DEMO_SERVICES.push(newService);
                saveDemoData();
                return Promise.resolve(newService);
            }
            return fetchJson<Service>('/services', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        update: (id: number, data: Partial<Service>) => {
            if (isDemoMode()) {
                const index = DEMO_SERVICES.findIndex(s => s.id === id);
                if (index !== -1) {
                    DEMO_SERVICES[index] = { ...DEMO_SERVICES[index], ...data };
                    saveDemoData();
                    return Promise.resolve(DEMO_SERVICES[index]);
                }
                return Promise.reject('Service not found');
            }
            return fetchJson<Service>(`/services/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        remove: (id: number) => {
            if (isDemoMode()) {
                const index = DEMO_SERVICES.findIndex(s => s.id === id);
                if (index !== -1) { DEMO_SERVICES.splice(index, 1); saveDemoData(); }
                return Promise.resolve({ success: true });
            }
            return fetchJson<{ success: true }>(`/services/${id}`, { method: 'DELETE' });
        },
    },
    categories: {
        getAll: (clinicId: string) => {
            if (isDemoMode()) {
                return Promise.resolve([...DEMO_CATEGORIES]);
            }
            return fetchJson<ServiceCategory[]>(`/categories?clinicId=${clinicId}`);
        },
        create: (data: Omit<ServiceCategory, 'id'>) => {
            if (isDemoMode()) {
                const newCat = { ...data, id: `demo-cat-${Date.now()}-${Math.floor(Math.random() * 1000)}` } as ServiceCategory;
                DEMO_CATEGORIES.push(newCat);
                saveDemoData();
                return Promise.resolve(newCat);
            }
            return fetchJson<ServiceCategory>('/categories', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        update: (id: string, data: Partial<ServiceCategory>) => {
            if (isDemoMode()) {
                const index = DEMO_CATEGORIES.findIndex(c => c.id === id);
                if (index !== -1) {
                    DEMO_CATEGORIES[index] = { ...DEMO_CATEGORIES[index], ...data };
                    saveDemoData();
                    return Promise.resolve(DEMO_CATEGORIES[index]);
                }
                return Promise.reject('Category not found');
            }
            return fetchJson<ServiceCategory>(`/categories/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        delete: (id: string) => {
            if (isDemoMode()) {
                const index = DEMO_CATEGORIES.findIndex(c => c.id === id);
                if (index !== -1) {
                    DEMO_CATEGORIES.splice(index, 1);
                    saveDemoData();
                }
                return Promise.resolve({ success: true });
            }
            return fetchJson<{ success: true }>(`/categories/${id}`, {
                method: 'DELETE',
            });
        },
    },
    clinics: {
        /**
         * Klinikaning butun bazasi — dentalocal (kompyuterdagi nusxa) ga ko'chirish fayli (.json.gz).
         * Faqat super-admin; fayl dentalocal Sozlamalar → Import da yuklanadi.
         */
        dentalocalExport: async (id: string): Promise<Blob> => {
            if (isDemoMode()) throw new Error(DEMO_UNAVAILABLE);
            let token = '';
            token = readAuthToken() || '';
            const response = await fetch(`${API_URL}/admin/clinics/${encodeURIComponent(id)}/dentalocal-export`, {
                headers: token ? { Authorization: `Bearer ${token}` } : {},
            });
            if (!response.ok) {
                const body = await response.json().catch(() => ({}));
                throw new Error(body.error || `HTTP ${response.status}`);
            }
            return response.blob();
        },
        // Klinika kelishi bilan uning to'lov turlari to'lov oynalariga qo'llanadi
        getById: async (id: string) => {
            const clinic = isDemoMode() ? DEMO_CLINIC : await fetchJson<Clinic>(`/clinics/${id}`);
            applyClinicPaymentMethods(clinic?.paymentMethods);
            return clinic;
        },
        getAll: () => {
            if (isDemoMode()) return Promise.resolve([...DEMO_CLINICS]);
            return fetchJson<Clinic[]>('/clinics');
        },
        create: (data: Omit<Clinic, 'id'>) => {
            if (isDemoMode()) {
                const newClinic = { ...data, id: `demo-clinic-${Date.now()}` } as Clinic;
                DEMO_CLINICS.push(newClinic);
                saveDemoData();
                return Promise.resolve(newClinic);
            }
            return fetchJson<Clinic>('/clinics', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        update: (id: string, data: Partial<Clinic>) => {
            if (isDemoMode()) {
                const index = DEMO_CLINICS.findIndex(c => c.id === id);
                if (index !== -1) {
                    DEMO_CLINICS[index] = { ...DEMO_CLINICS[index], ...data };
                    if (id === DEMO_CLINIC.id) {
                        Object.assign(DEMO_CLINIC, DEMO_CLINICS[index]);
                    }
                    saveDemoData();
                    return Promise.resolve(DEMO_CLINICS[index]);
                }
                throw new Error('Clinic not found');
            }
            return fetchJson<Clinic>(`/clinics/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        // Klinika admini o'z klinikasining umumiy sozlamalarini yangilashi uchun
        // (PUT /clinics/:id SUPER_ADMIN talab qiladi, bu endpoint CLINIC_ADMIN uchun ochiq)
        updateGeneral: (id: string, data: Partial<Clinic>) => {
            if (isDemoMode()) {
                const index = DEMO_CLINICS.findIndex(c => c.id === id);
                if (index !== -1) {
                    DEMO_CLINICS[index] = { ...DEMO_CLINICS[index], ...data };
                    if (id === DEMO_CLINIC.id) {
                        Object.assign(DEMO_CLINIC, DEMO_CLINICS[index]);
                    }
                    saveDemoData();
                    return Promise.resolve(DEMO_CLINICS[index]);
                }
                throw new Error('Clinic not found');
            }
            return fetchJson<Clinic>(`/clinics/${id}/general`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        delete: (id: string) => {
            if (isDemoMode()) {
                const index = DEMO_CLINICS.findIndex(c => c.id === id);
                if (index !== -1) {
                    DEMO_CLINICS.splice(index, 1);
                    saveDemoData();
                }
                return Promise.resolve({ success: true });
            }
            return fetchJson<{ success: true }>(`/clinics/${id}`, {
                method: 'DELETE',
            });
        },
        // Ruxsatlar (Sozlamalar → Ruxsatlar): rol bo'yicha modul/ma'lumot ko'rish huquqlari
        updateAccessControl: (id: string, accessControl: any) => {
            if (isDemoMode()) {
                (DEMO_CLINIC as any).accessControl = JSON.stringify(accessControl);
                saveDemoData();
                return Promise.resolve({ success: true as const, clinic: DEMO_CLINIC });
            }
            return fetchJson<{ success: true; clinic: Clinic }>(`/clinics/${id}/access-control`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ accessControl }),
            });
        },
        // To'lov oynasidagi usullar; bo'sh ro'yxat — sukut (hamma klinikadagidek)
        updatePaymentMethods: async (id: string, methods: string[]) => {
            const res = isDemoMode()
                ? await Promise.resolve({ paymentMethods: methods.length ? methods : null })
                : await fetchJson<{ paymentMethods: string[] | null }>(`/clinics/${id}/payment-methods`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ methods }),
                });
            if (isDemoMode()) {
                (DEMO_CLINIC as any).paymentMethods = res.paymentMethods;
                saveDemoData();
            }
            applyClinicPaymentMethods(res.paymentMethods);
            return res;
        },
        // Kassa sozlamalari (kuniga nechta smena)
        updateCashSettings: (id: string, cashShiftsPerDay: number) => {
            if (isDemoMode()) {
                (DEMO_CLINIC as any).cashShiftsPerDay = cashShiftsPerDay;
                saveDemoData();
                return Promise.resolve({ success: true as const, clinic: DEMO_CLINIC });
            }
            return fetchJson<{ success: true; clinic: Clinic }>(`/clinics/${id}/cash-settings`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ cashShiftsPerDay }),
            });
        },
        updateSettings: (id: string, data: { botToken?: string, ownerPhone?: string }) => {
            if (isDemoMode()) {
                if (data.botToken !== undefined) DEMO_CLINIC.botToken = data.botToken;
                if (data.ownerPhone !== undefined) DEMO_CLINIC.ownerPhone = data.ownerPhone;
                saveDemoData();
                return Promise.resolve({ success: true, clinic: DEMO_CLINIC });
            }
            return fetchJson<{ success: true; clinic: Clinic }>(`/clinics/${id}/settings`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        // DHP (davlat platformasi). Marshrut nomlari eski "dmed" — ustunlar ham shu nomda.
        testDmed: (id: string, data: { dmedApiKey: string; dmedApiSecret?: string; dhpEnvironment?: string }) => {
            if (isDemoMode()) return Promise.resolve({ valid: true, mock: true, organization: null } as DhpTestResult);
            return fetchJson<DhpTestResult>(`/clinics/${id}/dmed-test`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        updateDmedSettings: (id: string, data: { dmedEnabled?: boolean; dmedApiKey?: string; dmedApiSecret?: string; dmedClinicId?: string; dhpEnvironment?: string }) => {
            if (isDemoMode()) {
                Object.assign(DEMO_CLINIC, data);
                saveDemoData();
                return Promise.resolve({ success: true });
            }
            return fetchJson<{ success: true }>(`/clinics/${id}/dmed-settings`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        dhpStatus: () => {
            if (isDemoMode()) {
                return Promise.resolve<DhpStatus>({
                    enabled: !!DEMO_CLINIC.dmedEnabled, environment: 'playground', mock: true, organizationId: DEMO_CLINIC.dmedClinicId || null,
                    counts: { pending: 0, synced: 12, error: 0, skipped: 1 }, recentErrors: [], lastSyncedAt: new Date().toISOString(),
                });
            }
            return fetchJson<DhpStatus>('/dhp/status');
        },
        dhpSyncNow: () => {
            if (isDemoMode()) return Promise.resolve({ sent: 0, failed: 0, deferred: 0, skipped: 0 });
            return fetchJson<{ sent: number; failed: number; deferred: number; skipped: number }>('/dhp/sync-now', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        },
        dhpRetry: () => {
            if (isDemoMode()) return Promise.resolve({ retried: 0 });
            return fetchJson<{ retried: number }>('/dhp/retry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        },
        getPrepaymentSettings: (id: string) => {
            if (isDemoMode()) return Promise.resolve({ prepaymentEnabled: false, prepaymentCardNumber: '', prepaymentAmount: 0 });
            return fetchJson<{ prepaymentEnabled: boolean; prepaymentCardNumber: string; prepaymentAmount: number }>(`/clinics/${id}/prepayment-settings`);
        },
        savePrepaymentSettings: (id: string, data: { prepaymentEnabled: boolean; prepaymentCardNumber: string; prepaymentAmount: number }) => {
            if (isDemoMode()) return Promise.resolve({ success: true });
            return fetchJson<{ success: true }>(`/clinics/${id}/prepayment-settings`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
    },
    sms: {
        getSettings: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve({
                notificationMode: 'telegram_only',
                eskizEmail: '',
                hasPassword: false,
                isConnected: false,
                eskizTokenExpiry: null
            });
            return fetchJson<any>(`/clinics/${clinicId}/sms-settings`);
        },
        saveSettings: (clinicId: string, data: any) => {
            if (isDemoMode()) return Promise.resolve({ success: true });
            return fetchJson<{success: true}>(`/clinics/${clinicId}/sms-settings`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        getBalance: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve({ balance: 0 });
            return fetchJson<any>(`/clinics/${clinicId}/sms-balance`);
        },
        testSend: (clinicId: string, phone: string) => {
            if (isDemoMode()) return Promise.resolve({ success: true, message: 'Test SMS (Demo)' });
            return fetchJson<{success: true, message: string}>(`/clinics/${clinicId}/sms-test`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ phone }),
            });
        }
    },
    plans: {
        getAll: () => {
            if (isDemoMode()) return Promise.resolve([DEMO_PLAN]);
            return fetchJson<SubscriptionPlan[]>('/plans');
        },
        update: (id: string, data: Partial<SubscriptionPlan>) => fetchJson<SubscriptionPlan>(`/plans/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        }),
    },
    sales: {
        getAll: () => {
            if (isDemoMode()) return Promise.resolve([]);
            return fetchJson<any[]>('/superadmin/sales');
        },
        create: (data: any) => {
            if (isDemoMode()) return Promise.resolve({ success: true, agent: { id: 'demo-agent-1', ...data } });
            return fetchJson<{ success: boolean; agent: any }>('/superadmin/sales', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        deactivate: (id: string, transferTo: string[], includeClosed: boolean) =>
            fetchJson<{ success: boolean; moved: number }>(`/superadmin/sales/${id}/deactivate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ transferTo, includeClosed }),
            }),
        activate: (id: string) =>
            fetchJson<{ success: boolean }>(`/superadmin/sales/${id}/activate`, { method: 'POST' }),
        myClinics: () => {
            if (isDemoMode()) return Promise.resolve([]);
            return fetchJson<any[]>('/sales/clinics');
        },
    },
    demoRequests: {
        getAll: () => {
            if (isDemoMode()) return Promise.resolve([]);
            return fetchJson<any[]>('/admin/demo-requests');
        },
        update: (id: string, data: { status?: string; notes?: string; cancelReason?: string }) =>
            fetchJson<any>(`/admin/demo-requests/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            }),
        remove: (id: string) =>
            fetchJson<any>(`/admin/demo-requests/${id}`, { method: 'DELETE' }),
        // Lidlarni doskadan yashirish / qaytarish (faqat SUPER_ADMIN). Sotuvchiga ko'rinmaydi, statistikada qoladi
        setHidden: (ids: string[], hidden: boolean) =>
            fetchJson<{ success: boolean; changed: number }>('/admin/demo-requests-hidden', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ids, hidden }),
            }),
        // Qayta qo'ng'iroq vaqti; at=null — rejani olib tashlaydi
        setCallback: (id: string, at: string | null, note?: string) =>
            fetchJson<{ success: boolean; callbackAt: string | null; callbackNote: string | null }>(`/admin/demo-requests/${id}/callback`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ at, note }),
            }),
        // Lidni sotuvchiga biriktirish; null — biriktirishni bekor qiladi (faqat SUPER_ADMIN)
        assign: (id: string, salesAgentId: string | null) =>
            fetchJson<{ success: boolean }>(`/admin/demo-requests/${id}/assign`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ salesAgentId }),
            }),
    },
    // Klinikaning O'Z AI kaliti.
    //
    // Kalitning o'zi hech qachon qaytarilmaydi — faqat holati va oxirgi 4
    // belgisi. Brauzerga yetib borgan kalit DevTools orqali ko'rinadi va
    // boshqa joyda ishlatilishi mumkin, klinikaga esa uni qayta o'qish
    // kerak emas: kiritilganini bilish yetarli.
    aiSettings: {
        get: (clinicId: string) => {
            if (isDemoMode()) {
                return Promise.resolve({
                    provider: '', hasKey: false, keyHint: '', checkedAt: null,
                    providers: ['gemini', 'groq', 'openrouter'],
                });
            }
            return fetchJson<{
                provider: string; hasKey: boolean; keyHint: string;
                checkedAt: string | null; providers: string[];
            }>(`/clinics/${clinicId}/ai-settings`);
        },
        save: (clinicId: string, provider: string, apiKey: string | null) => {
            if (isDemoMode()) return Promise.resolve({ success: true });
            return fetchJson<{ success: boolean; removed?: boolean }>(`/clinics/${clinicId}/ai-settings`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ provider, apiKey }),
            });
        },
    },
    // Platforma (SuperAdmin) uchun tashqi lid manbasi kaliti (yuboraman.uz va h.k.).
    // Bu kalit bilan kelgan lidlar klinikaga emas, DemoRequest ro'yxatiga tushadi.
    adminLeads: {
        getApiKey: () => {
            if (isDemoMode()) {
                return Promise.resolve({ apiKey: null, createdAt: null, endpoint: 'https://demo.dentacrm.uz/api/public/leads' } as LeadApiKeyInfo);
            }
            return fetchJson<LeadApiKeyInfo>('/admin/lead-api-key');
        },
        generateApiKey: () => {
            if (isDemoMode()) {
                return Promise.resolve({ apiKey: `dk_plat_demo${Date.now()}`, createdAt: new Date().toISOString(), endpoint: 'https://demo.dentacrm.uz/api/public/leads' } as LeadApiKeyInfo);
            }
            return fetchJson<LeadApiKeyInfo>('/admin/lead-api-key', { method: 'POST' });
        },
        revokeApiKey: () => {
            if (isDemoMode()) return Promise.resolve({ success: true as const });
            return fetchJson<{ success: true }>('/admin/lead-api-key', { method: 'DELETE' });
        },
    },
    // DentaCRM'ning o'z Instagram'iga AI javobi (Zernio). Kalit serverda qoladi, qaytarilmaydi.
    adminSalesInstagram: {
        status: () => {
            if (isDemoMode()) return Promise.resolve<SalesInstagramStatus>({ connected: false, username: null, mode: 'off', testChats: 0, problem: null, connectedAt: null, lastEventAt: null });
            return fetchJson<SalesInstagramStatus>('/admin/instagram-sales');
        },
        connect: (apiKey: string) =>
            fetchJson<SalesInstagramStatus>('/admin/instagram-sales', { method: 'PUT', body: JSON.stringify({ apiKey }) }),
        setMode: (mode: SalesInstagramMode) =>
            fetchJson<SalesInstagramStatus>('/admin/instagram-sales', { method: 'PUT', body: JSON.stringify({ mode }) }),
        disconnect: () => fetchJson<SalesInstagramStatus>('/admin/instagram-sales', { method: 'DELETE' }),
    },
    // Meta'ga lid sifati haqida signal (Conversions API). Token serverda qoladi —
    // bu yerga faqat ulangan-ulanmagani va oxirgi yuborish natijasi qaytadi.
    adminMetaSignals: {
        status: () => {
            if (isDemoMode()) return Promise.resolve<MetaSignalsStatus>({ connected: false, pixelId: '', last: null });
            return fetchJson<MetaSignalsStatus>('/admin/meta-signals');
        },
        connect: (token: string) =>
            fetchJson<MetaSignalsStatus & { synced: number }>('/admin/meta-signals', {
                method: 'POST',
                body: JSON.stringify({ token }),
            }),
        disconnect: () =>
            fetchJson<MetaSignalsStatus>('/admin/meta-signals', { method: 'DELETE' }),
    },
    // Platforma (SuperAdmin) Facebook integratsiyasi — lidlar DemoRequest'ga tushadi
    adminFacebook: {
        status: () =>
            fetchJson<{ connected: boolean; pageName: string | null; hasUserToken: boolean }>('/admin/facebook/status'),
        getAuthUrl: () =>
            fetchJson<{ url: string }>('/admin/facebook/auth-url'),
        getPages: () =>
            fetchJson<any[]>('/admin/facebook/pages'),
        selectPage: (data: { pageId: string; pageAccessToken: string; pageName: string }) =>
            fetchJson<{ success: true }>('/admin/facebook/select-page', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            }),
        disconnect: () =>
            fetchJson<{ success: true }>('/admin/facebook/disconnect', { method: 'POST' }),
    },
    // Nazorat (qayta tashrif): shifokor "N oydan keyin kelsin" deb belgilaydi
    recalls: {
        getByPatient: (patientId: string) => {
            if (isDemoMode()) return Promise.resolve(DEMO_RECALLS.filter(r => r.patientId === patientId));
            return fetchJson<Recall[]>(`/recalls?patientId=${patientId}`);
        },
        // Resepshn ro'yxati: muddati kelgan yoki `days` kun ichida keladiganlar
        getDue: (clinicId: string, days = 14) => {
            if (isDemoMode()) {
                const until = addDaysISO(formatDateToISO(new Date()), days);
                return Promise.resolve(DEMO_RECALLS.filter(r => (r.status === 'planned' || r.status === 'reminded') && r.dueDate <= until));
            }
            return fetchJson<Recall[]>(`/recalls?clinicId=${clinicId}&due=${days}`);
        },
        // Hisobot uchun: barcha holatlar (bekor qilinganlar bilan)
        list: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve([...DEMO_RECALLS]);
            return fetchJson<Recall[]>(`/recalls?clinicId=${clinicId}&status=planned,reminded,booked,done,cancelled`);
        },
        /** mergeCheckup — ochiq nazorat bo'lsa yangisi yaratilmaydi, uning sanasi yangilanadi */
        create: (data: { patientId: string; clinicId: string; doctorId?: string | null; dueDate: string; reason?: string; kind?: 'checkup' | 'treatment'; mergeCheckup?: boolean }) => {
            if (isDemoMode()) {
                const now = new Date().toISOString();
                const { mergeCheckup, ...rest } = data;
                // Server qoidasi: ochiq nazorat bo'lsa — yangisi ochilmaydi, sanasi ko'chadi
                const kind = rest.kind || 'checkup';
                const openIdx = mergeCheckup && kind === 'checkup'
                    ? DEMO_RECALLS.findIndex(r => r.patientId === rest.patientId && (r.kind || 'checkup') === 'checkup' && (r.status === 'planned' || r.status === 'reminded'))
                    : -1;
                if (openIdx !== -1) {
                    const open = DEMO_RECALLS[openIdx];
                    DEMO_RECALLS[openIdx] = { ...open, dueDate: rest.dueDate, reason: rest.reason || open.reason, doctorId: rest.doctorId || open.doctorId, status: 'planned', remindedAt: null, updatedAt: now };
                    saveDemoData();
                    return Promise.resolve(DEMO_RECALLS[openIdx]);
                }
                const p = DEMO_PATIENTS.find(x => x.id === rest.patientId);
                const recall: Recall = {
                    id: `demo-recall-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, status: 'planned', createdAt: now, updatedAt: now, ...rest, kind,
                    ...(p ? { patient: { id: p.id, firstName: p.firstName, lastName: p.lastName, phone: p.phone, doctorId: p.doctorId || null } } : {}),
                };
                DEMO_RECALLS.push(recall);
                saveDemoData();
                return Promise.resolve(recall);
            }
            return fetchJson<Recall>('/recalls', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        update: (id: string, data: Partial<Pick<Recall, 'status' | 'dueDate' | 'reason'>>) => {
            if (isDemoMode()) {
                const i = DEMO_RECALLS.findIndex(r => r.id === id);
                if (i === -1) return Promise.resolve({ id, ...data } as Recall);
                DEMO_RECALLS[i] = { ...DEMO_RECALLS[i], ...data, updatedAt: new Date().toISOString() };
                saveDemoData();
                return Promise.resolve(DEMO_RECALLS[i]);
            }
            return fetchJson<Recall>(`/recalls/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
    },
    /** Bosh sahifadagi "Qo'ng'iroq qilish kerak": bugungi natijalar jurnali */
    desk: {
        getCalls: (clinicId: string, date: string) => {
            if (isDemoMode()) return Promise.resolve({ date, entries: DEMO_CALLS.date === date ? DEMO_CALLS.entries : {} });
            return fetchJson<{ date: string; entries: CallLog }>(`/desk/calls?clinicId=${encodeURIComponent(clinicId)}&date=${date}`);
        },
        logCall: (data: { clinicId: string; date: string; key: string } & CallLogChange) => {
            if (isDemoMode()) {
                const base = DEMO_CALLS.date === data.date ? DEMO_CALLS.entries : {};
                DEMO_CALLS = { date: data.date, entries: applyCallChange(base, data.key, data, new Date().toISOString(), 'Demo') };
                return Promise.resolve(DEMO_CALLS);
            }
            return fetchJson<{ date: string; entries: CallLog }>('/desk/calls', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        /**
         * Bosh sahifa xaritasi: bugun kim kabinetga kirgan (qabul id → kirgan payt).
         * withTickets — Onlayn navbat va TV: kutish zalidagilarga server navbat raqamini beradi.
         */
        getFlow: (clinicId: string, date: string, withTickets = false) => {
            if (isDemoMode()) {
                ensureDemoData();
                if (withTickets) {
                    const d = new Date();
                    const nowMin = d.getHours() * 60 + d.getMinutes();
                    const mins = (t: string) => { const m = String(t || '').match(/^(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : 24 * 60; };
                    const due = DEMO_APPOINTMENTS
                        .filter(a => a.date === date && ['Pending', 'Confirmed', 'Checked-In'].includes(a.status) && mins(a.time) <= nowMin)
                        .sort((a, b) => mins(a.time) - mins(b.time) || a.id.localeCompare(b.id))
                        .map(a => a.id);
                    demoAssignTickets(date, due);
                }
                return Promise.resolve(demoFlowBody(date));
            }
            return fetchJson<{ date: string; entries: FlowLog; tickets?: TicketLog }>(`/desk/flow?clinicId=${encodeURIComponent(clinicId)}&date=${date}${withTickets ? '&tickets=1' : ''}`);
        },
        /** inChair: true — bemor kabinetga kirdi (chaqirildi), false — navbatga qaytarildi. recall — qayta chaqirish */
        setFlow: (data: { clinicId: string; date: string; appointmentId: string; inChair: boolean; recall?: boolean }) => {
            if (isDemoMode()) {
                const day = demoFlowDay(data.date);
                const now = new Date().toISOString();
                if (data.inChair) {
                    const prev = day.entries[data.appointmentId];
                    day.entries = { ...day.entries, [data.appointmentId]: { in: prev?.in || now, by: prev?.by || 'Demo', ...(data.recall && prev ? { call: now } : prev?.call ? { call: prev.call } : {}) } };
                    demoAssignTickets(data.date, [data.appointmentId]);
                } else {
                    const { [data.appointmentId]: _removed, ...rest } = day.entries;
                    day.entries = rest;
                }
                saveDemoData();
                return Promise.resolve(demoFlowBody(data.date));
            }
            return fetchJson<{ date: string; entries: FlowLog; tickets?: TicketLog }>('/desk/flow', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        /** Navbat raqami (talon): bor bo'lsa o'sha, yo'q bo'lsa navbatdagisi */
        issueTicket: (data: { clinicId: string; date: string; appointmentId: string }) => {
            if (isDemoMode()) {
                demoAssignTickets(data.date, [data.appointmentId]);
                saveDemoData();
                return Promise.resolve({ ...demoFlowBody(data.date), number: DEMO_FLOW.tickets[data.appointmentId] || null });
            }
            return fetchJson<{ date: string; entries: FlowLog; tickets?: TicketLog; number: number | null }>('/desk/ticket', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
    },
    /** Sotuvchilar vazifalari (Denta7 / DentaLocal) — superadmin ko'radi */
    devTasks: {
        list: () => fetchJson<DevTask[]>('/dev-tasks'),
        create: (task: NewDevTask) => fetchJson<DevTask>('/dev-tasks', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(task),
        }),
        setStatus: (id: string, status: DevTaskStatus) => fetchJson<DevTask>(`/dev-tasks/${encodeURIComponent(id)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status }),
        }),
        remove: (id: string) => fetchJson<{ success: true }>(`/dev-tasks/${encodeURIComponent(id)}`, { method: 'DELETE' }),
        uploadPhoto: (file: File) => {
            const formData = new FormData();
            formData.append('photo', file);
            return fetchJson<{ url: string }>('/dev-tasks/photo', { method: 'POST', body: formData });
        },
    },
    /** Laboratoriya buyurtmasi ro'yxatlari (buyurtma turi, material) — klinika o'zi tuzadi */
    labOptions: {
        get: (clinicId: string) =>
            fetchJson<LabOptions>(`/lab-options?clinicId=${encodeURIComponent(clinicId)}`),
        save: (clinicId: string, options: LabOptions) =>
            fetchJson<LabOptions>(`/lab-options?clinicId=${encodeURIComponent(clinicId)}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(options),
            }),
    },
    /**
     * Qabulni yakunlash talablari: qaysi xizmatda rasm yoki material majburiy.
     * Sozlamaga tegmagan klinikada bo'sh obyekt — hech narsa talab qilinmaydi.
     */
    visitRequirements: {
        get: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve({ services: DEMO_VISIT_REQ });
            return fetchJson<{ services: VisitRequirements }>(`/visit-requirements?clinicId=${encodeURIComponent(clinicId)}`);
        },
        setForService: (clinicId: string, serviceId: number, req: ServiceRequirement) => {
            if (isDemoMode()) {
                const next = { ...DEMO_VISIT_REQ };
                if (req.photo || req.materials) next[String(serviceId)] = { ...(req.photo ? { photo: true } : {}), ...(req.materials ? { materials: true } : {}) };
                else delete next[String(serviceId)];
                DEMO_VISIT_REQ = next;
                return Promise.resolve({ services: DEMO_VISIT_REQ });
            }
            return fetchJson<{ services: VisitRequirements }>(`/visit-requirements/${serviceId}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ clinicId, photo: !!req.photo, materials: !!req.materials }),
            });
        },
    },
    /**
     * Sarlavhadagi qo'ng'iroq. Kalit so'rovda uzatilmaydi — server uni
     * tokendan oladi, ya'ni bir xodim boshqasining lentasini so'rab ololmaydi.
     */
    notifications: {
        // Qo'ng'iroq yopiq turganda faqat shu so'raladi: butun ro'yxatni
        // yarim daqiqada bir tortib yurishning ma'nosi yo'q.
        getUnreadCount: () => {
            if (isDemoMode()) return Promise.resolve({ count: 0 });
            return fetchJson<{ count: number }>('/notifications/unread-count');
        },
        getAll: (limit = 50) => {
            if (isDemoMode()) return Promise.resolve([] as StaffNotification[]);
            return fetchJson<StaffNotification[]>(`/notifications?limit=${limit}`);
        },
        markRead: (id: string) => {
            if (isDemoMode()) return Promise.resolve({ success: true });
            return fetchJson<{ success: true }>(`/notifications/${id}/read`, { method: 'POST' });
        },
        markAllRead: () => {
            if (isDemoMode()) return Promise.resolve({ success: true });
            return fetchJson<{ success: true }>('/notifications/read-all', { method: 'POST' });
        },
        clear: () => {
            if (isDemoMode()) return Promise.resolve({ success: true });
            return fetchJson<{ success: true }>('/notifications', { method: 'DELETE' });
        },
    },
    diagnoses: {
        searchCodes: (query: string) => fetchJson<ICD10Code[]>(`/icd10?query=${query}`),
        add: (data: Omit<PatientDiagnosis, 'id' | 'icd10'> & { name?: string; description?: string }) => {
            if (isDemoMode()) {
                const { name, description, ...rest } = data;
                const diagnosis: PatientDiagnosis = {
                    ...rest,
                    id: `demo-dx-${Date.now()}`,
                    icd10: { code: data.code, name: name || data.code, description },
                };
                DEMO_DIAGNOSES.unshift(diagnosis);
                saveDemoData();
                return Promise.resolve(diagnosis);
            }
            return fetchJson<PatientDiagnosis>('/diagnoses', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        getByPatient: (patientId: string) => {
            if (isDemoMode()) return Promise.resolve(DEMO_DIAGNOSES.filter(d => d.patientId === patientId));
            return fetchJson<PatientDiagnosis[]>(`/diagnoses?patientId=${patientId}`);
        },
        delete: (id: string) => {
            if (isDemoMode()) {
                const index = DEMO_DIAGNOSES.findIndex(d => d.id === id);
                if (index !== -1) {
                    DEMO_DIAGNOSES.splice(index, 1);
                    saveDemoData();
                }
                return Promise.resolve({ success: true });
            }
            return fetchJson<{ success: true }>(`/diagnoses/${id}`, {
                method: 'DELETE',
            });
        },
    },
    teeth: {
        getAll: (patientId: string) => {
            if (isDemoMode()) return Promise.resolve(DEMO_TEETH.filter(t => t.patientId === patientId));
            return fetchJson<any[]>(`/patients/${patientId}/teeth`);
        },
        save: (patientId: string, data: { number: number; conditions: any[]; notes: string }) => {
            if (isDemoMode()) {
                const index = DEMO_TEETH.findIndex(t => t.patientId === patientId && t.number === data.number);
                if (index !== -1) {
                    DEMO_TEETH[index] = { ...DEMO_TEETH[index], ...data };
                } else {
                    DEMO_TEETH.push({ ...data, patientId });
                }
                saveDemoData();
                return Promise.resolve(data);
            }
            return fetchJson<any>(`/patients/${patientId}/teeth`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
    },
    batch: {
        remindAppointments: (clinicId: string, message?: string) => {
            if (isDemoMode()) return Promise.resolve({ success: true as const, message: 'Demo rejim: xabarlar yuborilmadi' });
            return fetchJson<{ success: true; message: string }>('/batch/remind-appointments', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ clinicId, message }),
            });
        },
        remindDebts: (clinicId: string, debtors: any[], message?: string) => {
            if (isDemoMode()) return Promise.resolve({ success: true as const, count: 0, message: 'Demo rejim: xabarlar yuborilmadi' });
            return fetchJson<{ success: true; count: number; message?: string }>('/batch/remind-debts?clinicId=' + clinicId, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ clinicId, debtors, message }),
            });
        },
    },
    messageTemplates: {
        getAll: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve([...DEMO_MESSAGE_TEMPLATES]);
            return fetchJson<MessageTemplate[]>(`/message-templates?clinicId=${clinicId}`);
        },
        create: (data: Omit<MessageTemplate, 'id'>) => {
            if (isDemoMode()) {
                const newTpl = { ...data, id: `demo-tpl-${Date.now()}`, createdAt: new Date().toISOString() } as MessageTemplate;
                DEMO_MESSAGE_TEMPLATES.unshift(newTpl);
                saveDemoData();
                return Promise.resolve(newTpl);
            }
            return fetchJson<MessageTemplate>('/message-templates', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        update: (id: string, data: Partial<MessageTemplate>) => {
            if (isDemoMode()) {
                const index = DEMO_MESSAGE_TEMPLATES.findIndex(t => t.id === id);
                if (index !== -1) {
                    DEMO_MESSAGE_TEMPLATES[index] = { ...DEMO_MESSAGE_TEMPLATES[index], ...data };
                    saveDemoData();
                    return Promise.resolve(DEMO_MESSAGE_TEMPLATES[index]);
                }
                return Promise.reject('Template not found');
            }
            return fetchJson<MessageTemplate>(`/message-templates/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        delete: (id: string) => {
            if (isDemoMode()) {
                const index = DEMO_MESSAGE_TEMPLATES.findIndex(t => t.id === id);
                if (index !== -1) { DEMO_MESSAGE_TEMPLATES.splice(index, 1); saveDemoData(); }
                return Promise.resolve({ success: true });
            }
            return fetchJson<{ success: true }>(`/message-templates/${id}`, { method: 'DELETE' });
        },
        syncEskizStatus: (id: string) => {
            if (isDemoMode()) {
                const tpl = DEMO_MESSAGE_TEMPLATES.find(t => t.id === id);
                return Promise.resolve(tpl as MessageTemplate);
            }
            return fetchJson<MessageTemplate>(`/message-templates/${id}/sync-eskiz-status`, { method: 'POST' });
        },
    },
    automationTriggers: {
        getAll: () => {
            if (isDemoMode()) return Promise.resolve(DEMO_TRIGGERS);
            return fetchJson<TriggerDescriptor[]>('/automation-triggers');
        },
    },
    automationRules: {
        getAll: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve([...DEMO_AUTOMATION_RULES]);
            return fetchJson<AutomationRule[]>(`/automation-rules?clinicId=${clinicId}`);
        },
        create: (data: Omit<AutomationRule, 'id'>) => {
            if (isDemoMode()) {
                const newRule = { ...data, id: `demo-rule-${Date.now()}`, createdAt: new Date().toISOString() } as AutomationRule;
                DEMO_AUTOMATION_RULES.unshift(newRule);
                saveDemoData();
                return Promise.resolve(newRule);
            }
            return fetchJson<AutomationRule>('/automation-rules', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        update: (id: string, data: Partial<AutomationRule>) => {
            if (isDemoMode()) {
                const index = DEMO_AUTOMATION_RULES.findIndex(r => r.id === id);
                if (index !== -1) {
                    DEMO_AUTOMATION_RULES[index] = { ...DEMO_AUTOMATION_RULES[index], ...data };
                    saveDemoData();
                    return Promise.resolve(DEMO_AUTOMATION_RULES[index]);
                }
                return Promise.reject('Rule not found');
            }
            return fetchJson<AutomationRule>(`/automation-rules/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        delete: (id: string) => {
            if (isDemoMode()) {
                const index = DEMO_AUTOMATION_RULES.findIndex(r => r.id === id);
                if (index !== -1) { DEMO_AUTOMATION_RULES.splice(index, 1); saveDemoData(); }
                return Promise.resolve({ success: true });
            }
            return fetchJson<{ success: true }>(`/automation-rules/${id}`, { method: 'DELETE' });
        },
    },
    messages: {
        // Yuborish serverda fonda bajariladi — javob darhol qaytadi, jarayonni
        // bulkStatus() orqali kuzatiladi, natija esa Tarix bo'limida ko'rinadi.
        sendBulk: (clinicId: string, patientIds: string[], message: string, channel: MessageChannel) => {
            if (isDemoMode()) {
                return Promise.resolve({ total: patientIds.length, queued: true });
            }
            return fetchJson<{ total: number; queued: boolean }>('/messages/send-bulk', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ clinicId, patientIds, message, channel }),
            });
        },
        testSend: (clinicId: string, message: string, channel: 'sms' | 'telegram', phone?: string, patientId?: string) => {
            if (isDemoMode()) return Promise.resolve({ success: true, sentText: message });
            return fetchJson<{ success: true; sentText: string }>('/messages/test-send', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ clinicId, message, channel, phone, patientId }),
            });
        },
        // Segment qurish uchun mavjud maydonlar — forma shu ro'yxatdan quriladi
        segmentFields: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve(DEMO_SEGMENT_FIELDS);
            return fetchJson<SegmentFieldDescriptor[]>(`/messages/segment-fields?clinicId=${clinicId}`);
        },
        // Saqlangan segmentlar — bir marta yig'ilib, qayta ishlatiladi
        savedSegments: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve([] as SavedSegment[]);
            return fetchJson<SavedSegment[]>(`/messages/saved-segments?clinicId=${clinicId}`);
        },
        saveSegment: (clinicId: string, name: string, segment: AudienceSegment) => {
            if (isDemoMode()) {
                return Promise.resolve({ id: `demo-${Date.now()}`, name, segment, createdAt: new Date().toISOString() } as SavedSegment);
            }
            return fetchJson<SavedSegment>('/messages/saved-segments', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ clinicId, name, segment }),
            });
        },
        deleteSegment: (clinicId: string, id: string) => {
            if (isDemoMode()) return Promise.resolve({ success: true as const });
            return fetchJson<{ success: true }>(`/messages/saved-segments/${id}?clinicId=${clinicId}`, { method: 'DELETE' });
        },
        // Auditoriyani doim server hisoblaydi — "qarzdor" ta'rifi bitta bo'lsin
        audience: (clinicId: string, segment: AudienceSegment, channel: MessageChannel) => {
            if (isDemoMode()) {
                const n = DEMO_PATIENTS.length;
                const preview: AudiencePreview = {
                    total: n,
                    matched: n,
                    unreachable: 0,
                    unreachableList: [],
                    clinicTotal: n,
                    conditionCounts: (segment.conditions || []).map(() => n),
                    conditions: segment.conditions || [],
                    recipients: DEMO_PATIENTS.map(p => ({
                        id: p.id, firstName: p.firstName, lastName: p.lastName,
                        phone: p.phone, channel: 'telegram' as const, debt: 0,
                    })),
                    recipientsTruncated: false,
                    viaTelegram: n,
                    viaSms: 0,
                    description: 'Demo',
                    patientIds: DEMO_PATIENTS.map(p => p.id),
                    sample: DEMO_PATIENTS.slice(0, 3).map(p => ({ id: p.id, firstName: p.firstName, lastName: p.lastName, debt: 0 })),
                };
                return Promise.resolve(preview);
            }
            return fetchJson<AudiencePreview>('/messages/audience', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ clinicId, segment, channel }),
            });
        },
        bulkStatus: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve({ active: false } as BulkSendStatus);
            return fetchJson<BulkSendStatus>(`/messages/bulk-status?clinicId=${clinicId}`);
        },
        getLogs: (clinicId: string, status?: 'sent' | 'failed', limit = 200) => {
            if (isDemoMode()) {
                const all = DEMO_MESSAGE_LOGS;
                const sent = all.filter(l => l.status === 'Sent').length;
                const failed = all.filter(l => l.status === 'Failed').length;
                const logs = status === 'sent' ? all.filter(l => l.status === 'Sent')
                    : status === 'failed' ? all.filter(l => l.status === 'Failed')
                        : all;
                return Promise.resolve({ logs, stats: { total: all.length, sent, failed } });
            }
            const statusParam = status ? `&status=${status}` : '';
            return fetchJson<{ logs: MessageLog[]; stats: { total: number; sent: number; failed: number } }>(`/messages/logs?clinicId=${clinicId}&limit=${limit}${statusParam}`);
        },
        retry: (clinicId: string, logIds: string[]) => {
            if (isDemoMode()) return Promise.resolve({ retried: logIds.length, success: logIds.length, failed: 0, skipped: 0 });
            return fetchJson<{ retried: number; success: number; failed: number; skipped: number }>('/messages/retry', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ clinicId, logIds }),
            });
        },
    },
    inventory: {
        getAll: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve([...DEMO_INVENTORY]);
            return fetchJson<InventoryItem[]>(`/inventory?clinicId=${clinicId}`);
        },
        create: (data: Omit<InventoryItem, 'id' | 'createdAt' | 'updatedAt'> & { initialCost?: number }) => {
            if (isDemoMode()) {
                const { initialCost, ...rest } = data;
                const newItem = {
                    ...rest,
                    id: `demo-item-${Date.now()}`,
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString()
                } as InventoryItem;
                DEMO_INVENTORY.push(newItem);
                if (initialCost && initialCost > 0) {
                    DEMO_EXPENSES.push({
                        id: `demo-exp-${Date.now()}`,
                        date: new Date().toISOString().split('T')[0],
                        amount: initialCost,
                        category: 'Inventory',
                        title: `Ombor: ${newItem.name}`,
                        clinicId: newItem.clinicId,
                        inventoryItemId: newItem.id,
                    });
                }
                saveDemoData();
                return Promise.resolve(newItem);
            }
            return fetchJson<InventoryItem>('/inventory', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        updateStock: (id: string, data: { change: number; type: 'IN' | 'OUT'; note?: string; userName: string; patientId?: string; cost?: number }) => {
            if (isDemoMode()) {
                const index = DEMO_INVENTORY.findIndex(i => i.id === id);
                if (index !== -1) {
                    const item = DEMO_INVENTORY[index];
                    const changeAmount = data.type === 'IN' ? data.change : -data.change;
                    item.quantity += changeAmount;
                    item.updatedAt = new Date().toISOString();

                    // Create log
                    const log: InventoryLog = {
                        id: `demo-log-${Date.now()}`,
                        itemId: id,
                        change: data.change,
                        type: data.type,
                        note: data.note || '',
                        date: new Date().toISOString(),
                        userName: data.userName,
                        patientId: data.patientId
                    };
                    DEMO_INVENTORY_LOGS.push(log);
                    if (data.type === 'IN' && data.cost && data.cost > 0) {
                        DEMO_EXPENSES.push({
                            id: `demo-exp-${Date.now()}`,
                            date: new Date().toISOString().split('T')[0],
                            amount: data.cost,
                            category: 'Inventory',
                            title: `Ombor: ${item.name}`,
                            note: data.note || null,
                            clinicId: item.clinicId,
                            inventoryItemId: item.id,
                        });
                    }
                    saveDemoData();
                    return Promise.resolve(item);
                }
                return Promise.reject('Item not found');
            }
            return fetchJson<InventoryItem>(`/inventory/${id}/stock`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        delete: (id: string) => {
            if (isDemoMode()) {
                const index = DEMO_INVENTORY.findIndex(i => i.id === id);
                if (index !== -1) {
                    DEMO_INVENTORY.splice(index, 1);
                    saveDemoData();
                }
                return Promise.resolve({ success: true });
            }
            return fetchJson<{ success: true }>(`/inventory/${id}`, {
                method: 'DELETE',
            });
        },
        getLogs: (clinicId: string, patientId?: string) => {
            if (isDemoMode()) {
                if (patientId) {
                    return Promise.resolve(DEMO_INVENTORY_LOGS.filter(l => l.patientId === patientId));
                }
                return Promise.resolve(DEMO_INVENTORY_LOGS);
            }
            return fetchJson<InventoryLog[]>(`/inventory/logs?clinicId=${clinicId}${patientId ? `&patientId=${patientId}` : ''}`);
        },
        deleteLog: (logId: string) => {
            if (isDemoMode()) {
                const index = DEMO_INVENTORY_LOGS.findIndex(l => l.id === logId);
                if (index !== -1) {
                    const log = DEMO_INVENTORY_LOGS[index];
                    // Restore inventory quantity
                    const itemIndex = DEMO_INVENTORY.findIndex(i => i.id === log.itemId);
                    if (itemIndex !== -1) {
                        DEMO_INVENTORY[itemIndex].quantity += log.change; // change is negative for OUT, so adding restores
                    }
                    DEMO_INVENTORY_LOGS.splice(index, 1);
                    saveDemoData();
                }
                return Promise.resolve({ success: true });
            }
            return fetchJson<{ success: true }>(`/inventory/logs/${logId}`, {
                method: 'DELETE',
            });
        },
        getAnalytics: (clinicId: string, startDate?: string, endDate?: string) => {
            if (isDemoMode()) return Promise.resolve([]); // Simple empty analytics for demo
            return fetchJson<any[]>(`/inventory/analytics?clinicId=${clinicId}${startDate ? `&startDate=${startDate}` : ''}${endDate ? `&endDate=${endDate}` : ''}`);
        },
    },
    bot: {
        getLogs: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve([]);
            return fetchJson<any[]>(`/clinics/${clinicId}/bot-logs`);
        }
    },
    reviews: {
        getAll: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve([]);
            return fetchJson<any[]>(`/clinics/${clinicId}/reviews`);
        }
    },
    leads: {
        getAll: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve([...DEMO_LEADS]);
            return fetchJson<Lead[]>(`/leads?clinicId=${clinicId}`);
        },
        create: (data: Omit<Lead, 'id' | 'createdAt' | 'updatedAt'>) => {
            if (isDemoMode()) {
                const newLead: Lead = {
                    ...data,
                    id: `demo-lead-${Date.now()}`,
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString()
                } as Lead;
                DEMO_LEADS.push(newLead);
                saveDemoData();
                return Promise.resolve(newLead);
            }
            return fetchJson<Lead>('/leads', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        update: (id: string, data: Partial<Lead>) => {
            if (isDemoMode()) {
                const index = DEMO_LEADS.findIndex(l => l.id === id);
                if (index !== -1) {
                    DEMO_LEADS[index] = { ...DEMO_LEADS[index], ...data, updatedAt: new Date().toISOString() };
                    saveDemoData();
                    return Promise.resolve(DEMO_LEADS[index]);
                }
                return Promise.reject('Lead not found');
            }
            return fetchJson<Lead>(`/leads/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
        },
        delete: (id: string) => {
            if (isDemoMode()) {
                const idx = DEMO_LEADS.findIndex(l => l.id === id);
                if (idx !== -1) DEMO_LEADS.splice(idx, 1);
                saveDemoData();
                return Promise.resolve({ success: true as const });
            }
            return fetchJson<{ success: true }>(`/leads/${id}`, {
                method: 'DELETE',
            });
        },
        // Tashqi lid manbalari (yuboraman.uz va h.k.) uchun API kalit
        getApiKey: (clinicId: string) => {
            if (isDemoMode()) {
                return Promise.resolve({
                    apiKey: 'dk_live_demo0000000000000000000000000000',
                    createdAt: new Date().toISOString(),
                    endpoint: 'https://demo.dentacrm.uz/api/public/leads'
                } as LeadApiKeyInfo);
            }
            return fetchJson<LeadApiKeyInfo>(`/leads/api-key?clinicId=${clinicId}`);
        },
        generateApiKey: (clinicId: string) => {
            if (isDemoMode()) {
                return Promise.resolve({
                    apiKey: `dk_live_demo${Date.now()}`,
                    createdAt: new Date().toISOString(),
                    endpoint: 'https://demo.dentacrm.uz/api/public/leads'
                } as LeadApiKeyInfo);
            }
            return fetchJson<LeadApiKeyInfo>('/leads/api-key', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ clinicId }),
            });
        },
        revokeApiKey: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve({ success: true as const });
            return fetchJson<{ success: true }>(`/leads/api-key?clinicId=${clinicId}`, {
                method: 'DELETE',
            });
        }
    },
    instagram: {
        // SUPER_ADMIN boshqa klinika nomidan ishlasa — clinicId so'rovda
        status: (clinicId?: string) => {
            if (isDemoMode()) return Promise.resolve({ available: false, connected: false, username: null, autoReply: true, problem: null, tokenExpiresAt: null } as InstagramStatus);
            return fetchJson<InstagramStatus>(`/instagram/status${clinicId ? `?clinicId=${encodeURIComponent(clinicId)}` : ''}`);
        },
        connectUrl: (clinicId?: string) => fetchJson<{ url: string }>('/instagram/connect', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ clinicId }),
        }),
        setAutoReply: (autoReply: boolean, clinicId?: string) => fetchJson<{ success: true; autoReply: boolean }>('/instagram/settings', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ autoReply, clinicId }),
        }),
        disconnect: (clinicId?: string) => fetchJson<{ success: true }>('/instagram/disconnect', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ clinicId }),
        }),
    },
    facebook: {
        checkConfig: () => {
            return fetchJson<{ isConfigured: boolean, appId: string | null, redirectUri: string }>('/facebook/config-check');
        },
        saveConfig: (data: { appId: string, appSecret: string }) => {
            return fetchJson<{ success: true }>('/facebook/save-config', {
                method: 'POST',
                body: JSON.stringify(data)
            });
        },
        getAuthUrl: (clinicId: string) => {
            return fetchJson<{ url: string }>(`/facebook/auth-url?clinicId=${clinicId}`);
        },
        getPages: (clinicId: string) => {
            if (isDemoMode()) {
                return Promise.resolve([
                    { id: '1', name: 'Biznes Sahifa (Test)', access_token: 'dummy_token' },
                    { id: '2', name: 'Klinika Sahifasi (Test)', access_token: 'dummy_token_2' }
                ]);
            }
            return fetchJson<any[]>(`/facebook/pages?clinicId=${clinicId}`);
        },
        selectPage: (data: { clinicId: string, pageId: string, pageAccessToken: string, pageName: string }) => {
            if (isDemoMode()) {
                DEMO_CLINIC.facebookPageId = data.pageId;
                DEMO_CLINIC.facebookPageName = data.pageName;
                DEMO_CLINIC.facebookPageAccessToken = data.pageAccessToken;
                saveDemoData();
                return Promise.resolve({ success: true as const });
            }
            return fetchJson<{ success: true }>('/facebook/select-page', {
                method: 'POST',
                body: JSON.stringify(data)
            });
        },
        disconnect: (clinicId: string) => {
            if (isDemoMode()) {
                DEMO_CLINIC.facebookPageId = null as any;
                DEMO_CLINIC.facebookPageName = null as any;
                DEMO_CLINIC.facebookPageAccessToken = null as any;
                saveDemoData();
                return Promise.resolve({ success: true as const });
            }
            return fetchJson<{ success: true }>('/facebook/disconnect', {
                method: 'POST',
                body: JSON.stringify({ clinicId })
            });
        }
    },
    labTechnicians: {
        getAll: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve([...DEMO_LAB_TECHNICIANS]);
            return fetchJson<any[]>(`/lab-technicians?clinicId=${clinicId}`);
        },
        create: (data: any) => {
            if (isDemoMode()) {
                const newTech = { ...data, id: `demo-tech-${Date.now()}`, status: 'Active' };
                DEMO_LAB_TECHNICIANS.push(newTech);
                saveDemoData();
                return Promise.resolve(newTech);
            }
            return fetchJson<any>('/lab-technicians', {
                method: 'POST',
                body: JSON.stringify(data),
            });
        },
        update: (id: string, data: any) => {
            if (isDemoMode()) {
                const idx = DEMO_LAB_TECHNICIANS.findIndex(t => t.id === id);
                if (idx !== -1) {
                    DEMO_LAB_TECHNICIANS[idx] = { ...DEMO_LAB_TECHNICIANS[idx], ...data };
                    saveDemoData();
                    return Promise.resolve(DEMO_LAB_TECHNICIANS[idx]);
                }
                return Promise.reject('Technician not found');
            }
            return fetchJson<any>(`/lab-technicians/${id}`, {
                method: 'PUT',
                body: JSON.stringify(data),
            });
        },
        delete: (id: string) => {
            if (isDemoMode()) {
                const idx = DEMO_LAB_TECHNICIANS.findIndex(t => t.id === id);
                if (idx !== -1) {
                    DEMO_LAB_TECHNICIANS[idx].status = 'Deleted';
                    saveDemoData();
                }
                return Promise.resolve({ success: true });
            }
            return fetchJson<{ success: true }>(`/lab-technicians/${id}`, {
                method: 'DELETE',
            });
        },
    },
    labOrders: {
        getAll: (clinicId: string) => {
            if (isDemoMode()) return Promise.resolve([...DEMO_LAB_ORDERS]);
            return fetchJson<any[]>(`/lab-orders?clinicId=${clinicId}`);
        },
        create: (data: any) => {
            if (isDemoMode()) {
                const newOrder = { 
                    ...data, 
                    id: `demo-order-${Date.now()}`, 
                    orderedAt: new Date().toISOString(), 
                    status: 'Pending' 
                };
                DEMO_LAB_ORDERS.push(newOrder);
                saveDemoData();
                return Promise.resolve(newOrder);
            }
            return fetchJson<any>('/lab-orders', {
                method: 'POST',
                body: JSON.stringify(data),
            });
        },
        update: (id: string, data: any) => {
            if (isDemoMode()) {
                const idx = DEMO_LAB_ORDERS.findIndex(o => o.id === id);
                if (idx !== -1) {
                    DEMO_LAB_ORDERS[idx] = { ...DEMO_LAB_ORDERS[idx], ...data };
                    saveDemoData();
                    return Promise.resolve(DEMO_LAB_ORDERS[idx]);
                }
                return Promise.reject('Order not found');
            }
            return fetchJson<any>(`/lab-orders/${id}`, {
                method: 'PUT',
                body: JSON.stringify(data),
            });
        },
        delete: (id: string) => {
            if (isDemoMode()) {
                const idx = DEMO_LAB_ORDERS.findIndex(o => o.id === id);
                if (idx !== -1) {
                    DEMO_LAB_ORDERS.splice(idx, 1);
                    saveDemoData();
                }
                return Promise.resolve({ success: true });
            }
            return fetchJson<{ success: true }>(`/lab-orders/${id}`, {
                method: 'DELETE',
            });
        },
        /** Texnikka to'lov — Laboratoriya xarajati yoziladi (Kassada ko'rinadi). Ikkinchi marta — 409 */
        pay: (id: string, data: { method: PaymentMethod; amount?: number; title?: string }) =>
            fetchJson<LabOrder>(`/lab-orders/${id}/pay`, { method: 'POST', body: JSON.stringify(data) }),
        /** Adashib yozilgan to'lovni bekor qilish — xarajat o'chiriladi */
        unpay: (id: string) =>
            fetchJson<LabOrder>(`/lab-orders/${id}/pay`, { method: 'DELETE' }),
    },
    // Obunani Payme orqali to'lash (backend/payme). quote null — onlayn to'lov yoqilmagan
    payme: {
        quote: () =>
            fetchJson<{ success: boolean; data: PaymeQuote | null }>('/payme/quote').then(r => r.data),
        createOrder: (months: number, returnUrl: string, lang: 'uz' | 'ru') =>
            fetchJson<{ success: boolean; data: { orderId: string; months: number; amount: number; url: string } }>('/payme/orders', {
                method: 'POST',
                body: JSON.stringify({ months, returnUrl, lang }),
            }).then(r => r.data),
    },
    // Expose base URL for building direct URLs (e.g., TTS proxy)
    API_BASE_URL: API_URL.replace(/\/api$/, ''),
};

export interface PaymeQuote {
    /** Oylik narx, so'mda */
    monthly: number;
    options: { months: number; amount: number }[];
}
