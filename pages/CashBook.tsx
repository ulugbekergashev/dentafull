import React, { useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import {
    ChevronLeft, ChevronRight, Download, Wallet, Banknote, CreditCard,
    TrendingDown, Users, CalendarDays, AlertCircle, Coins, Lock, LockOpen, Check,
    Plus, Loader2, Printer, Trash2, ArrowDownToLine, Undo2, ListOrdered, Pencil, History, ChevronDown, Gift,
} from 'lucide-react';
import { Card, Button, Modal, Input, Select } from '../components/Common';
import { QuickPaymentModal } from '../components/QuickPaymentModal';
import { WaiveAppointmentModal } from '../components/WaiveAppointmentModal';
import {
    Transaction, Expense, ExpenseCategory, Doctor, Clinic, Patient, Appointment,
    CashRegisterDay, CashMovement, CashMovementType, CashAuditLog, PaymentMethod,
    EXPENSE_CATEGORY_LABELS, CASH_MOVEMENT_LABELS,
} from '../types';
import { ReceiptModal } from '../components/ReceiptModal';
import { ExpenseTitleSuggestions } from '../components/ExpenseTitleSuggestions';
import type { ExpenseSuggestion } from '../utils/expenseSuggestions';
import {
    buildCashBookDay,
    buildCashBookMonth,
    computeOpeningCash,
    getClosureStatus,
    cashLeftInDrawer,
    getShiftWindows,
    formatDateLabel,
    formatMonthLabel,
    shiftDate,
    shiftMonth,
    CashBookTotals,
} from '../utils/cashbook';
import { exportCashBookDay, exportCashBookMonth } from '../utils/cashbookExport';
import { PAYMENT_METHODS, EXPENSE_PAYMENT_METHODS, INCOMING_PAYMENT_METHODS, getPaymentMethodLabel, reconcileTotal } from '../utils/paymentMethods';
import { formatDateToISO } from '../utils/dateUtils';
import { calculateAppointmentTotal } from '../utils/financialCalculations';
import { buildWaivedTransaction, isDebtTransaction, findUnbilledVisits, unbilledDue } from '../utils/unpaid';
import { api } from '../services/api';
import { tLabel } from '../i18n/labels';

// Kassada kundalik chiqimlar yoziladi. Oylik va shifokor ulushi ataylab yo'q —
// ular oyda bir marta, murakkab hisob-kitob bilan Hisobot tabida rasmiylashtiriladi.
const KASSA_EXPENSE_CATEGORIES: ExpenseCategory[] = ['Other', 'Inventory', 'Lab', 'Rent', 'Utilities'];
const EXPENSE_AMOUNT_INPUT_ID = 'cashbook-expense-amount';

export interface CashCloseArgs {
    date: string;
    shift?: number;
    openingCash?: number;
    countedCash: number;
    /** Shundan rahbarga topshirildi — keyingi kun (sanalgan − topshirilgan) dan boshlanadi */
    handedOver?: number;
    expectedCash: number;
    countedCard?: number | null;
    expectedCard?: number | null;
    countedClick?: number | null;
    expectedClick?: number | null;
    note?: string;
}

interface CashBookProps {
    transactions: Transaction[];
    expenses: Expense[];
    doctors: Doctor[];
    currentClinic?: Clinic | null;
    onPatientClick?: (patientId: string) => void;
    closures?: CashRegisterDay[];
    /** Yopilgan kunni qayta ochish — faqat klinika admini */
    canReopen?: boolean;
    /** Tugagan qabulni "Bepul deb yopish" — faqat klinika admini */
    canWaive?: boolean;
    /** Ruxsatlar: qarzni yopish va to'lov olish (onAddTransaction bilan birga) */
    canCollect?: boolean;
    /** Ruxsatlar: yozilgan to'lovni tahrirlash (qalam belgisi) */
    canEditPayment?: boolean;
    /** Ruxsatlar: o'tgan kunni ochib, shu kunga yangi to'lov yozish */
    canBackdate?: boolean;
    /** Ruxsatlar: kunlik xarajatlar ro'yxatini ko'rish */
    showExpenses?: boolean;
    /** Ruxsatlar: kassani Excelga yuklab olish */
    canExport?: boolean;
    /** Ruxsatlar: bitta to'lovda eng ko'p chegirma, foizda */
    maxDiscountPercent?: number;
    onCloseDay?: (payload: CashCloseArgs) => Promise<any>;
    onReopenDay?: (date: string, shift?: number) => Promise<void>;
    /** Kunni yopish tugmasi o'rniga ko'rsatiladigan izoh (masalan, filial tanlanmagan) */
    closeHint?: string;
    /** Moliya bo'limi ichida tab sifatida ochilganda — o'z sarlavhasini ko'rsatmaydi */
    embedded?: boolean;
    // Kassaga pul kiritish / chiqarish
    patients?: Patient[];
    appointments?: Appointment[];
    services?: { name: string; price: number; duration?: number }[];
    clinicId?: string;
    onAddTransaction?: (tx: Omit<Transaction, 'id'>) => Promise<any>;
    onAddExpense?: (expense: Omit<Expense, 'id'>) => Promise<any>;
    movements?: CashMovement[];
    onAddCashMovement?: (data: Omit<CashMovement, 'id' | 'clinicId' | 'createdAt' | 'createdByName'>) => Promise<any>;
    onDeleteCashMovement?: (id: string) => Promise<void>;
    onUpdateTransaction?: (id: string, data: Partial<Transaction>) => Promise<void>;
    /** Qarzni to'lash (qisman/to'liq) — serverda bitta amal */
    onPayDebt?: (debtId: string, input: { amount: number; method: string; date: string }) => Promise<void>;
    onDeleteTransaction?: (id: string) => Promise<void>;
}

/** Oy nomlari: formatMonthLabel() o'zbekcha qaytaradi, ekranda esa tanlangan til kerak */
const MONTH_KEYS = ['auto.Yanvar', 'auto.Fevral', 'auto.Mart', 'auto.Aprel', 'auto.May', 'auto.Iyun',
    'auto.Iyul', 'auto.Avgust', 'auto.Sentabr', 'auto.Oktabr', 'auto.Noyabr', 'auto.Dekabr'] as const;
const monthLabelT = (month: string, t: (k: any) => string) => {
    const [y, m] = month.split('-').map(Number);
    return (!y || !m) ? month : `${t(MONTH_KEYS[m - 1])} ${y}`;
};

const num = (v: number) => Math.round(v).toLocaleString('uz-UZ').replace(/,/g, ' ');

// ── Yakun plitkasi ───────────────────────────────────────────────────────────
const Tile: React.FC<{
    label: string;
    value: number;
    icon: React.ElementType;
    tone?: 'default' | 'cash' | 'card' | 'expense' | 'drawer';
    hint?: string;
}> = ({ label, value, icon: Icon, tone = 'default', hint }) => {
    const tones: Record<string, string> = {
        default: 'text-gray-900 dark:text-white',
        cash: 'text-emerald-600 dark:text-emerald-400',
        card: 'text-blue-600 dark:text-blue-400',
        expense: 'text-red-600 dark:text-red-400',
        drawer: 'text-amber-600 dark:text-amber-400',
    };
    const bgs: Record<string, string> = {
        default: 'bg-gray-50 dark:bg-gray-700/40',
        cash: 'bg-emerald-50 dark:bg-emerald-900/20',
        card: 'bg-blue-50 dark:bg-blue-900/20',
        expense: 'bg-red-50 dark:bg-red-900/20',
        drawer: 'bg-amber-50 dark:bg-amber-900/20',
    };
    return (
        <Card className="p-4">
            <div className="flex items-start justify-between mb-2">
                <div className={`p-1.5 rounded-lg ${bgs[tone]}`}>
                    <Icon className={`w-4 h-4 ${tones[tone]}`} />
                </div>
            </div>
            <p className="text-[11px] font-medium text-gray-400 dark:text-gray-500 uppercase tracking-wide">{label}</p>
            <h3 className={`text-lg font-black mt-0.5 ${tones[tone]}`}>{num(value)}</h3>
            <p className="text-[10px] text-gray-400 mt-0.5">{hint || 'UZS'}</p>
        </Card>
    );
};

/**
 * `drawer` — "Kassada qoldi" qiymatini almashtiradi. Oylik ko'rinishda bu shu
 * oyning naqd oqimi (o'tgan oydan o'tgan qoldiqsiz) — jadvaldagi kunlar yig'indisi.
 * Kunlik ko'rinishda — yashikda hozir qolgan pul: kun yopilib, pul rahbarga
 * topshirilgan bo'lsa, topshirilgani ayirilgan (`drawerHint` shuni aytadi).
 */
const SummaryTiles: React.FC<{ totals: CashBookTotals; drawer?: number; drawerHint?: string }> = ({ totals, drawer, drawerHint }) => {
    const { t } = useLanguage();
    return (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            <Tile label={t(`auto.Jami tushum`)} value={totals.gross} icon={Coins} hint={t("auto.{n} ta to'lov").replace('{n}', String(totals.paymentCount))} />
            <Tile label={t(`auto.Naqd`)} value={totals.cashIn} icon={Banknote} tone="cash" />
            <Tile label={t(`auto.Naqdsiz`)} value={totals.nonCashIn} icon={CreditCard} tone="card" hint={t("auto.Karta / Click / o'tkazma")} />
            <Tile label={t(`auto.Xarajat`)} value={totals.expenseTotal} icon={TrendingDown} tone="expense" hint={t('auto.naqd: {n}').replace('{n}', num(totals.cashExpense))} />
            <Tile label={t(`auto.Kassada qoldi`)} value={drawer ?? totals.drawer} icon={Wallet} tone="drawer" hint={drawerHint || t('auto.naqd yashik')} />
            <Tile label={t(`auto.Qarzga yozildi`)} value={totals.unpaid} icon={AlertCircle} hint={t("auto.to'lanmagan")} />
        </div>
    );
};

// ── To'lov usullari qatori ───────────────────────────────────────────────────
const MethodStrip: React.FC<{ totals: CashBookTotals }> = ({ totals }) => {
    const { t } = useLanguage();
    // Faqat kassaga pul kiritgan usullar: "Avansdan yechilgan" pastda alohida turadi.
    // Ilgari u shu yerda ham chiqardi va usullar yig'indisi "Jami tushum" dan oshib ketardi.
    const shown = PAYMENT_METHODS.filter(m => m.isMoneyIn && (totals.byMethod[m.key] || 0) !== 0);
    if (shown.length === 0 && totals.fromBalance <= 0) return null;
    return (
        <Card className="p-4">
            <div className="flex flex-wrap gap-x-8 gap-y-3">
                {shown.map(m => (
                    <div key={m.key} className="flex items-center gap-2.5">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: m.color }} />
                        <div>
                            <p className="text-[11px] text-gray-400 leading-tight">{tLabel(t, m.label)}</p>
                            <p className="text-sm font-bold text-gray-900 dark:text-white leading-tight">
                                {num(totals.byMethod[m.key])}
                            </p>
                        </div>
                    </div>
                ))}
                {totals.fromBalance > 0 && (
                    <div className="flex items-center gap-2.5 pl-4 border-l border-dashed border-gray-300 dark:border-gray-600">
                        <div>
                            <p className="text-[11px] text-gray-400 leading-tight">{t('cashbook.advanceDeducted')}</p>
                            <p className="text-sm font-bold text-gray-500 dark:text-gray-400 leading-tight">
                                {num(totals.fromBalance)} <span className="text-[10px] font-normal">{t('auto.· kassaga kirmagan')}</span>
                            </p>
                        </div>
                    </div>
                )}
            </div>
        </Card>
    );
};

// ── Oylik jadvaldagi yopilish nishoni ────────────────────────────────────────
const ClosureChip: React.FC<{
    status?: ReturnType<typeof getClosureStatus>;
    hasActivity: boolean;
}> = ({ status, hasActivity }) => {
  const { t } = useLanguage();
    if (!status?.closed) {
        if (!hasActivity) return <span className="text-gray-200 dark:text-gray-700">·</span>;
        return <span className="text-[10px] font-bold text-gray-400 uppercase">{t(`auto.ochiq`)}</span>;
    }
    if (status.changedAfterClose) {
        return (
            <span title={t(`auto.Yopilgandan keyin o'zgargan`)} className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                <AlertCircle className="w-3 h-3" /> {t(`auto.Yopilgandan keyin o'zgargan`)}
            </span>
        );
    }
    const exact = Math.abs(status.closure?.difference || 0) < 1;
    return exact ? (
        <span title={t(`auto.Kassa to'g'ri keldi`)} className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
            <Check className="w-3 h-3" /> {t('cashbook.dayClosed')}
        </span>
    ) : (
        <span title={t(`auto.Farq bilan yopilgan`)} className="inline-flex items-center gap-1 text-[10px] font-bold text-red-600 dark:text-red-400">
            <Lock className="w-3 h-3" /> {(status.closure!.difference > 0 ? '+' : '')}{num(status.closure!.difference)}
        </span>
    );
};

// ── Naqd yashik hisobi: gorizontal oqim ──────────────────────────────────────
// Ilgari bu tor ustun edi va ekranning o'ng yarmi bo'sh turardi. Endi qadamlar
// yonma-yon, natija esa o'ngda alohida blokda — kengligi to'liq ishlatiladi.
const FlowStep: React.FC<{
    label: string;
    value: number;
    sign?: '+' | '−';
    tone?: 'neutral' | 'in' | 'out' | 'move';
    hint?: string;
}> = ({ label, value, sign, tone = 'neutral', hint }) => {
    const colors: Record<string, string> = {
        neutral: 'text-gray-900 dark:text-white',
        in: 'text-emerald-600 dark:text-emerald-400',
        out: 'text-red-600 dark:text-red-400',
        move: 'text-indigo-600 dark:text-indigo-400',
    };
    return (
        <div className="min-w-[120px]">
            <p className="text-[11px] text-gray-400 dark:text-gray-500 leading-tight">{label}</p>
            <p className={`text-lg font-black tabular-nums leading-tight mt-0.5 ${colors[tone]}`}>
                {sign === '−' ? '−' : sign === '+' ? '+' : ''}{num(value)}
            </p>
            {hint && <p className="text-[10px] text-gray-400 leading-tight mt-0.5">{hint}</p>}
        </div>
    );
};

const Operator: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <span className="hidden lg:block text-xl font-light text-gray-300 dark:text-gray-600 select-none px-1">
        {children}
    </span>
);

const CashFlowPanel: React.FC<{
    day: ReturnType<typeof buildCashBookDay>;
    closure: ReturnType<typeof getClosureStatus>;
    onClose?: () => void;
}> = ({ day, closure, onClose }) => {
  const { t } = useLanguage();
    const totals = day.totals;
    // Nol qadamlar ko'rsatilmaydi — "−0" chirkin va ma'nosiz
    const steps: React.ReactNode[] = [];
    const push = (node: React.ReactNode, op: string) => {
        if (steps.length) steps.push(<Operator key={`op-${steps.length}`}>{op}</Operator>);
        steps.push(node);
    };

    push(
        <FlowStep
            key="opening"
            label={t(`auto.Kun boshida`)}
            value={totals.openingCash}
            hint={day.openingAnchorDate ? t('auto.{d} yopilishidan').replace('{d}', formatDateLabel(day.openingAnchorDate)) : t('auto.hali yopilmagan')}
        />, ''
    );
    if (totals.cashIn) push(<FlowStep key="in" label={t(`auto.Naqd tushum`)} value={totals.cashIn} sign="+" tone="in" />, '+');
    if (totals.cashInManual) push(<FlowStep key="manual" label={t(`auto.Kassaga solindi`)} value={totals.cashInManual} sign="+" tone="in" />, '+');
    if (totals.cashExpense) push(<FlowStep key="exp" label={t(`auto.Naqd xarajat`)} value={totals.cashExpense} sign="−" tone="out" />, '−');
    if (totals.refundCash) push(<FlowStep key="ref" label={t(`auto.Qaytarildi`)} value={totals.refundCash} sign="−" tone="out" />, '−');
    if (totals.encashment) push(<FlowStep key="enc" label={t(`auto.Inkassatsiya`)} value={totals.encashment} sign="−" tone="move" />, '−');

    const quiet = !totals.cashIn && !totals.cashExpense && !totals.encashment && !totals.refundCash && !totals.cashInManual;
    const diff = closure.currentDifference;
    const exact = Math.abs(diff) < 1;

    return (
        <Card className="p-5">
            <div className="flex flex-col xl:flex-row xl:items-stretch gap-5">
                {/* Chap: oqim */}
                <div className="flex-1 min-w-0">
                    <h3 className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-4">
                        {t('auto.Naqd yashik hisobi')}
                    </h3>
                    {quiet ? (
                        <div className="flex items-baseline gap-3">
                            <FlowStep
                                label={t(`auto.Kun boshida`)}
                                value={totals.openingCash}
                                hint={day.openingAnchorDate ? t('auto.{d} yopilishidan').replace('{d}', formatDateLabel(day.openingAnchorDate)) : undefined}
                            />
                            <p className="text-sm text-gray-400">
                                {t("auto.Bu kunda naqd harakat bo'lmagan.")}
                            </p>
                        </div>
                    ) : (
                        <div className="flex flex-wrap items-start gap-x-4 gap-y-4">
                            {steps}
                        </div>
                    )}

                    {(totals.nonCashIn > 0 || totals.nonCashExpense > 0) && (
                        <div className="mt-5 pt-4 border-t border-dashed border-gray-200 dark:border-gray-700">
                            <p className="text-[11px] text-gray-400 uppercase tracking-wide mb-2 flex items-center gap-1.5">
                                <CreditCard className="w-3.5 h-3.5" />
                                {t('auto.Naqdsiz (hisob raqam) — yashikda emas')}
                            </p>
                            <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
                                <FlowStep label={t(`auto.Tushdi`)} value={totals.nonCashIn} sign="+" tone="in" />
                                {totals.nonCashExpense > 0 && (
                                    <>
                                        <Operator>−</Operator>
                                        <FlowStep label={t(`auto.Chiqdi`)} value={totals.nonCashExpense} sign="−" tone="out" />
                                    </>
                                )}
                                <Operator>=</Operator>
                                <FlowStep label={t(`auto.Hisobga qo'shildi`)} value={totals.nonCashIn - totals.nonCashExpense} />
                            </div>
                        </div>
                    )}
                    {!day.openingAnchorDate && (
                        <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-2">
                            {t("auto.Hali birorta kun yopilmagan — kun boshi 0 deb olindi. Birinchi marta yopganingizdan keyin qoldiq har kuni o'zi ko'chib boradi.")}
                        </p>
                    )}
                </div>

                {/* O'ng: natija va amal */}
                <div className="xl:w-72 shrink-0 xl:border-l xl:pl-5 border-gray-200 dark:border-gray-700 flex flex-col justify-between gap-3">
                    <div>
                        <p className="text-[11px] text-gray-400 uppercase tracking-wide">
                            {t("auto.Yashikda bo'lishi kerak")}
                        </p>
                        <p className="text-3xl font-black tabular-nums text-amber-600 dark:text-amber-400 leading-tight mt-1">
                            {num(totals.drawer)}
                        </p>
                        <p className="text-[10px] text-gray-400">{t('cashbook.uzs')}</p>

                        {closure.closed && closure.closure && (
                            <div className="mt-3 pt-3 border-t border-dashed border-gray-200 dark:border-gray-700 space-y-1">
                                <div className="flex justify-between text-xs text-gray-500 dark:text-gray-400">
                                    <span>{t('cashbook.cashierCounted')}</span>
                                    <span className="font-semibold tabular-nums">{num(closure.closure.countedCash)}</span>
                                </div>
                                <div className="flex justify-between text-sm">
                                    <span className="font-bold text-gray-700 dark:text-gray-200">{t('cashbook.difference')}</span>
                                    <span className={`font-black tabular-nums ${exact
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : 'text-red-600 dark:text-red-400'}`}>
                                        {diff > 0 ? '+' : ''}{num(diff)}
                                    </span>
                                </div>
                                {/* Topshirilgan pul yashikda yo'q — qolgani alohida ko'rsatiladi */}
                                {(closure.closure.handedOver || 0) > 0 && (
                                    <>
                                        <div className="flex justify-between text-xs text-gray-500 dark:text-gray-400">
                                            <span>{t('cashbook.handedShort')}</span>
                                            <span className="font-semibold tabular-nums">−{num(closure.closure.handedOver || 0)}</span>
                                        </div>
                                        <div className="flex justify-between text-sm">
                                            <span className="font-bold text-gray-700 dark:text-gray-200">{t('auto.Kassada qoldi')}</span>
                                            <span className="font-black tabular-nums text-amber-600 dark:text-amber-400">
                                                {num(cashLeftInDrawer(totals.drawer, closure))}
                                            </span>
                                        </div>
                                    </>
                                )}
                            </div>
                        )}
                    </div>

                    {!closure.closed && onClose && (
                        <Button onClick={onClose} className="w-full">
                            <Lock className="w-4 h-4 mr-2" /> {t('auto.Kunni yopish')}
                        </Button>
                    )}
                    {closure.closed && (
                        <p className="text-[11px] text-gray-400 flex items-center gap-1.5">
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                            {t('auto.Kun yopilgan')}
                        </p>
                    )}
                </div>
            </div>
        </Card>
    );
};

// ── Yopishda naqdsiz usulni solishtirish qatori ──────────────────────────────
const ReconRow: React.FC<{
    label: string;
    expected: number;
    value: string;
    onChange: (v: string) => void;
    counted: number | null;
}> = ({ label, expected, value, onChange, counted }) => {
    const { t } = useLanguage();
    const diff = counted === null ? null : counted - expected;
    return (
        <div className="flex items-center gap-3">
            <div className="flex-1 min-w-0">
                <p className="text-sm text-gray-700 dark:text-gray-200 truncate">{label}</p>
                <p className="text-[11px] text-gray-400">{t('auto.tizimda: {n}').replace('{n}', num(expected))}</p>
            </div>
            <input
                type="number"
                value={value}
                onChange={e => onChange(e.target.value)}
                onWheel={e => e.currentTarget.blur()}
                placeholder="—"
                className="w-32 px-3 py-2 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-sm text-right tabular-nums outline-none focus:ring-2 focus:ring-primary-500/20 dark:text-white"
            />
            <span className={`w-24 text-right text-sm font-bold tabular-nums ${diff === null ? 'text-gray-300 dark:text-gray-600'
                : Math.abs(diff) < 1 ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'}`}>
                {diff === null ? '—' : `${diff > 0 ? '+' : ''}${num(diff)}`}
            </span>
        </div>
    );
};

// ── Yopilgan kun banneri ─────────────────────────────────────────────────────
const ClosureBanner: React.FC<{
    status: ReturnType<typeof getClosureStatus>;
    currentDrawer: number;
    canReopen: boolean;
    onReopen: () => void;
    onRecount: () => void;
}> = ({ status, currentDrawer, canReopen, onReopen, onRecount }) => {
    const { t, language } = useLanguage();
    const c = status.closure!;
    const diff = status.changedAfterClose ? status.currentDifference : c.difference;
    const exact = Math.abs(diff) < 1;

    const tone = status.changedAfterClose
        ? 'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-900/20'
        : exact
            ? 'border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-900/20'
            : 'border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-900/20';

    return (
        <div className={`rounded-2xl border p-4 ${tone}`}>
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                    <div className="mt-0.5">
                        {exact && !status.changedAfterClose
                            ? <Check className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                            : <AlertCircle className={`w-5 h-5 ${status.changedAfterClose ? 'text-amber-600 dark:text-amber-400' : 'text-red-600 dark:text-red-400'}`} />}
                    </div>
                    <div>
                        <p className="text-sm font-bold text-gray-900 dark:text-white">
                            {status.changedAfterClose
                                ? t("auto.Kun yopilgan, lekin keyin o'zgardi")
                                : exact ? t("auto.Kun yopilgan — kassa to'g'ri keldi") : t('auto.Kun yopilgan — farq bor')}
                        </p>
                        <p className="text-xs text-gray-600 dark:text-gray-300 mt-1">
                            {t('auto.Sanalgan')} <b>{num(c.countedCash)}</b>
                            <span className="mx-1.5">·</span>
                            {t("auto.Hisob bo'yicha")} <b>{num(status.changedAfterClose ? currentDrawer : c.expectedCash)}</b>
                            <span className="mx-1.5">·</span>
                            {t('auto.Farq')} <b className={exact ? '' : diff > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}>
                                {diff > 0 ? '+' : ''}{num(diff)}
                            </b>
                        </p>
                        {(c.handedOver || 0) > 0 && (
                            <p className="text-xs text-gray-600 dark:text-gray-300 mt-1">
                                {t('cashbook.handedShort')} <b>{num(c.handedOver || 0)}</b>
                                <span className="mx-1.5">·</span>
                                {t('cashbook.leftInDrawer')} <b>{num((c.countedCash || 0) - (c.handedOver || 0))}</b>
                            </p>
                        )}
                        {status.changedAfterClose && (
                            <p className="text-xs text-amber-700 dark:text-amber-400 mt-1">
                                {t("auto.Yopilgandan keyin bu kunga to'lov yoki xarajat qo'shilgan. Naqdni qayta sanab, kunni yangilang.")}
                            </p>
                        )}
                        <p className="text-[11px] text-gray-400 mt-1.5">
                            {c.closedByName || t('auto.Xodim')} · {new Date(c.closedAt).toLocaleString(language === 'ru' ? 'ru-RU' : 'uz-UZ')}
                            {c.note ? ` · ${c.note}` : ''}
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-2">
                    <Button variant="secondary" size="sm" onClick={onRecount}>
                        <Lock className="w-3.5 h-3.5 mr-1.5" /> {t('auto.Qayta sanash')}
                    </Button>
                    {canReopen && (
                        <Button variant="ghost" size="sm" onClick={onReopen}>
                            <LockOpen className="w-3.5 h-3.5 mr-1.5" /> {t('auto.Qayta ochish')}
                        </Button>
                    )}
                </div>
            </div>
        </div>
    );
};

export const CashBook: React.FC<CashBookProps> = ({
    transactions, expenses, doctors, currentClinic, onPatientClick,
    closures = [], canReopen = false, canWaive = false, onCloseDay, onReopenDay, closeHint, embedded = false,
    canCollect = true, canEditPayment = true, canBackdate = true, showExpenses = true, canExport = true, maxDiscountPercent = 100,
    patients = [], appointments = [], services = [], clinicId = '', onAddTransaction, onAddExpense,
    movements = [], onAddCashMovement, onDeleteCashMovement,
    onUpdateTransaction, onPayDebt, onDeleteTransaction,
}) => {
    const { t, language } = useLanguage();
    const today = formatDateToISO(new Date());
    const [view, setView] = useState<'day' | 'month'>('day');
    const [date, setDate] = useState(today);
    const [month, setMonth] = useState(today.slice(0, 7));
    const [selectedShift, setSelectedShift] = useState<number | null>(null);
    const [isCloseOpen, setIsCloseOpen] = useState(false);
    const [countedInput, setCountedInput] = useState('');
    const [handedInput, setHandedInput] = useState('');
    const [closeNote, setCloseNote] = useState('');
    const [closeSaving, setCloseSaving] = useState(false);

    // Kassaga to'lov qabul qilish / xarajat yozish
    const [isPaymentOpen, setIsPaymentOpen] = useState(false);
    const [isExpenseOpen, setIsExpenseOpen] = useState(false);
    const [expenseSaving, setExpenseSaving] = useState(false);
    const [expenseForm, setExpenseForm] = useState({
        category: 'Other' as ExpenseCategory,
        title: '',
        amount: '',
        method: 'Cash' as PaymentMethod,
        note: '',
    });

    // Chek / o'chirish / kassa harakati
    const [receiptTx, setReceiptTx] = useState<Transaction | null>(null);
    const [deletingRow, setDeletingRow] = useState<{ id: string; patientName: string; amount: number } | null>(null);
    /** "Bepul deb yopish" oynasi ochilgan qabul */
    const [waivingAppt, setWaivingAppt] = useState<Appointment | null>(null);
    const [deleting, setDeleting] = useState(false);
    const [movementType, setMovementType] = useState<CashMovementType | null>(null);
    const [movementForm, setMovementForm] = useState({ amount: '', note: '', patientId: '' });
    const [movementSaving, setMovementSaving] = useState(false);

    // Yopish: terminal va Click ixtiyoriy
    const [countedCardInput, setCountedCardInput] = useState('');
    const [countedClickInput, setCountedClickInput] = useState('');

    // To'lovni tuzatish
    const [editingTx, setEditingTx] = useState<Transaction | null>(null);
    const [editForm, setEditForm] = useState({ amount: '', type: 'Cash' as PaymentMethod });
    const [editSaving, setEditSaving] = useState(false);

    // O'zgarishlar izi
    const [auditOpen, setAuditOpen] = useState(false);
    const [auditLogs, setAuditLogs] = useState<CashAuditLog[]>([]);
    const [auditLoading, setAuditLoading] = useState(false);

    // Smena chegarasi yopish bilan aniqlanadi. Klinikada bitta smena bo'lsa
    // (sukut bo'yicha) oyna umuman ishlatilmaydi — kun butunligicha ko'rinadi.
    const shiftsPerDay = Math.max(1, currentClinic?.cashShiftsPerDay || 1);
    const multiShift = shiftsPerDay > 1;

    const shiftWindows = useMemo(
        () => getShiftWindows(date, closures, shiftsPerDay),
        [date, closures, shiftsPerDay]
    );

    // Sukut bo'yicha ochiq smena, hammasi yopilgan bo'lsa oxirgisi
    const defaultShift = (shiftWindows.find(w => w.isOpen) || shiftWindows[shiftWindows.length - 1])?.shift || 1;
    const activeShift = multiShift ? (selectedShift ?? defaultShift) : 1;
    const activeWindow = multiShift ? shiftWindows.find(w => w.shift === activeShift) : undefined;

    const day = useMemo(
        () => buildCashBookDay(date, transactions, expenses, doctors, closures, movements, activeWindow),
        [date, transactions, expenses, doctors, closures, movements, activeWindow]
    );

    const monthData = useMemo(
        () => buildCashBookMonth(month, transactions, expenses, doctors, closures, movements, shiftsPerDay),
        [month, transactions, expenses, doctors, closures, movements, shiftsPerDay]
    );

    const clinicName = currentClinic?.name;

    const closureStatus = useMemo(
        () => getClosureStatus(date, day.totals.drawer, closures, multiShift ? activeShift : undefined),
        [date, day.totals.drawer, closures, multiShift, activeShift]
    );

    // Yashikda hozir qolgan naqd: kun yopilib, pul rahbarga topshirilgan bo'lsa — usiz.
    // Ilgari karta yopilgandan keyin ham kun bo'yicha hisobni ko'rsatardi: hamma pul
    // topshirilgan bo'lsa ham "Kassada qoldi 14 000 000" turardi.
    const leftInDrawer = cashLeftInDrawer(day.totals.drawer, closureStatus);
    const handedToday = closureStatus.closed ? (closureStatus.closure?.handedOver || 0) : 0;

    // Oylik ko'rinishda har bir kunning yopilish holati
    const closureByDate = useMemo(() => {
        const map = new Map<string, ReturnType<typeof getClosureStatus>>();
        monthData.days.forEach(d => {
            // Oylik jadvalda drawer = kunning o'z oqimi. Yopilish esa ochilish qoldig'i
            // bilan solishtirilgan, shuning uchun to'liq qoldiqni qayta hisoblaymiz.
            const { opening } = computeOpeningCash(d.date, transactions, expenses, closures, movements);
            map.set(d.date, getClosureStatus(d.date, opening + d.totals.netCashFlow, closures));
        });
        return map;
    }, [monthData.days, closures]);

    const handleExport = () => {
        if (view === 'day') {
            exportCashBookDay(day, doctors, clinicName, closureStatus);
        } else {
            const days = monthData.days
                .filter(d => d.hasActivity)
                .map(d => buildCashBookDay(d.date, transactions, expenses, doctors, closures, movements));
            exportCashBookMonth(monthData, days, doctors, clinicName, closures);
        }
    };

    const openDay = (targetDate: string) => {
        setDate(targetDate);
        setSelectedShift(null);
        setView('day');
    };

    const changeDate = (next: string) => {
        setDate(next);
        setSelectedShift(null);
    };

    const openCloseModal = () => {
        // Qayta yopishda avvalgi sanalgan summalar boshlang'ich qiymat bo'ladi
        const c = closureStatus.closure;
        setCountedInput(c ? String(c.countedCash) : '');
        setHandedInput(c && c.handedOver ? String(c.handedOver) : '');
        setCountedCardInput(c?.countedCard != null ? String(c.countedCard) : '');
        setCountedClickInput(c?.countedClick != null ? String(c.countedClick) : '');
        setCloseNote(c?.note || '');
        setIsCloseOpen(true);
    };

    // Terminal — barcha terminal usullari (karta, Uzcard, Humo, terminal QR) bitta Z-hisobotda
    const expectedCard = reconcileTotal(day.totals.byMethod, 'terminal');
    const expectedClick = reconcileTotal(day.totals.byMethod, 'online');
    const parseOptional = (v: string): number | null => {
        if (v.trim() === '') return null;
        const n = Number(v.replace(/\s/g, ''));
        return isFinite(n) ? n : null;
    };
    const countedCardValue = parseOptional(countedCardInput);
    const countedClickValue = parseOptional(countedClickInput);

    const countedValue = Number(countedInput.replace(/\s/g, ''));
    // Rahbarga topshirilgan: bo'sh — 0; sanalgandan oshmaydi
    const handedRaw = Number(handedInput.replace(/\s/g, ''));
    const handedValue = isFinite(handedRaw) && handedRaw > 0 ? Math.min(handedRaw, isFinite(countedValue) ? Math.max(countedValue, 0) : 0) : 0;
    const previewDifference = isFinite(countedValue) ? countedValue - day.totals.drawer : 0;

    const handleCloseDay = async () => {
        if (!onCloseDay || !isFinite(countedValue) || countedInput.trim() === '') return;
        setCloseSaving(true);
        try {
            await onCloseDay({
                date,
                shift: activeShift,
                openingCash: day.totals.openingCash,
                countedCash: countedValue,
                handedOver: handedValue,
                expectedCash: day.totals.drawer,
                countedCard: countedCardValue,
                expectedCard: countedCardValue === null ? null : expectedCard,
                countedClick: countedClickValue,
                expectedClick: countedClickValue === null ? null : expectedClick,
                note: closeNote.trim() || undefined,
            });
            setIsCloseOpen(false);
        } catch {
            // xatolik toast orqali ko'rsatiladi
        } finally {
            setCloseSaving(false);
        }
    };

    const handleReopen = async () => {
        if (!onReopenDay) return;
        await onReopenDay(date, multiShift ? activeShift : undefined).catch(() => { });
    };

    const openMovement = (type: CashMovementType) => {
        setMovementForm({ amount: '', note: '', patientId: '' });
        setMovementType(type);
    };

    const movementAmount = Number(movementForm.amount);
    const canSaveMovement = isFinite(movementAmount) && movementAmount > 0;

    const handleSaveMovement = async () => {
        if (!onAddCashMovement || !movementType || !canSaveMovement) return;
        setMovementSaving(true);
        try {
            await onAddCashMovement({
                date,
                type: movementType,
                amount: movementAmount,
                method: 'Cash',
                note: movementForm.note.trim() || null,
                patientId: movementForm.patientId || null,
                transactionId: null,
            });
            setMovementType(null);
        } catch {
            // xatolik toast orqali
        } finally {
            setMovementSaving(false);
        }
    };

    const openEdit = (tx: Transaction) => {
        setEditForm({ amount: String(tx.amount), type: (tx.type || 'Cash') as PaymentMethod });
        setEditingTx(tx);
    };

    const editAmount = Number(editForm.amount);
    const canSaveEdit = isFinite(editAmount) && editAmount > 0;

    const handleSaveEdit = async () => {
        if (!onUpdateTransaction || !editingTx || !canSaveEdit) return;
        setEditSaving(true);
        try {
            await onUpdateTransaction(editingTx.id, { amount: editAmount, type: editForm.type });
            setEditingTx(null);
        } catch {
            // xatolik toast orqali
        } finally {
            setEditSaving(false);
        }
    };

    const loadAudit = async () => {
        if (!clinicId) return;
        setAuditLoading(true);
        try {
            const logs = await api.cashAudit.getAll(clinicId, date);
            setAuditLogs(logs);
        } catch {
            setAuditLogs([]);
        } finally {
            setAuditLoading(false);
        }
    };

    const toggleAudit = () => {
        const next = !auditOpen;
        setAuditOpen(next);
        if (next) loadAudit();
    };

    const handleDeleteRow = async () => {
        if (!onDeleteTransaction || !deletingRow) return;
        setDeleting(true);
        try {
            await onDeleteTransaction(deletingRow.id);
            setDeletingRow(null);
        } catch {
            // xatolik toast orqali
        } finally {
            setDeleting(false);
        }
    };

    // Kassirning kun oxiridagi asosiy savoli: kimdan pul olinmadi.
    // Ikki manba: qarzga yozilgan to'lovlar va to'lov yozilmagan yakunlangan qabullar.
    // Ishlari to'lov yoki qarz yozuvi bilan yopilmagan qabullar — Bosh sahifadagi "Olinmagan pul"
    // bilan bir xil qoida (utils/unpaid findUnbilledVisits). Barcha qabullar birga ko'riladi:
    // keyingi tashrif uchun to'lov oldingi qabulni yopib qo'ymasligi uchun.
    const unbilledVisits = useMemo(
        () => findUnbilledVisits(appointments, transactions, services as any),
        [appointments, transactions, services]
    );
    const dueOfVisit = (a: Appointment) => {
        const work = unbilledVisits.get(a.id);
        return work ? unbilledDue(work, services as any) : calculateAppointmentTotal(a.notes || '', services as any);
    };

    const unpaidItems = useMemo(() => {
  const pendingTx = transactions
            .filter(tx => {
  return tx && (tx.date || '').split('T')[0] === date && tx.status !== 'Paid';
})
            .map(tx => ({
                kind: 'debt' as const,
                // Kassada to'lanmagan yozuv turgani hali qarz degani emas —
                // qarz faqat ataylab qarzga yozilganda (to'lov oynasidagi
                // "Qolgan qarzdorlik") belgilanadi.
                isDebt: isDebtTransaction(tx),
                id: tx.id,
                patientName: tx.patientName,
                patientId: tx.patientId,
                doctorName: tx.doctorName || '',
                doctorId: tx.doctorId,
                service: tx.service || '',
                amount: tx.amount || 0,
                tx: tx,
            }));

        // Qarzga yozilgan qabul yuqoridagi pendingTx da turadi; qisman to'langan qabuldan faqat qolgan ishlar summasi
        const unpaidAppts = appointments
            .filter(a => a && a.date === date && a.status === 'Completed' && unbilledVisits.has(a.id))
            .map(a => {
                const { total } = unbilledDue(unbilledVisits.get(a.id)!, services as any);
                return {
                    kind: 'appointment' as const,
                    isDebt: false,
                    id: a.id,
                    patientName: a.patientName,
                    patientId: a.patientId,
                    doctorName: a.doctorName || '',
                    doctorId: a.doctorId,
                    service: a.type || '',
                    amount: total,
                    tx: undefined,
                };
            });

        return [...pendingTx, ...unpaidAppts];
    }, [transactions, appointments, services, date, unbilledVisits]);

    const unpaidTotal = unpaidItems.reduce((sum, i) => sum + i.amount, 0);

    // Qarzni yopish — Dashboard'dagi mantiq bilan bir xil:
    // qisman to'lansa yangi Paid yozuv, qoldiq eskisida qoladi
    const [payingDebt, setPayingDebt] = useState<Transaction | null>(null);
    const [debtAmount, setDebtAmount] = useState('');
    const [debtMethod, setDebtMethod] = useState<PaymentMethod>('Cash');
    const [debtSaving, setDebtSaving] = useState(false);

    const openDebt = (tx: Transaction) => {
        setPayingDebt(tx);
        setDebtAmount(String(tx.amount));
        setDebtMethod('Cash');
    };

    const handlePayDebt = async () => {
        if (!payingDebt || !onPayDebt) return;
        const paid = Math.min(Number(debtAmount) || 0, payingDebt.amount);
        if (paid <= 0) return;
        setDebtSaving(true);
        try {
            // Qisman ham, to'liq ham — serverda bitta amal (qoldiq u yerda hisoblanadi)
            await onPayDebt(payingDebt.id, { amount: paid, method: debtMethod, date });
            setPayingDebt(null);
        } catch {
            // xatolik toast orqali
        } finally {
            setDebtSaving(false);
        }
    };

    // To'lanmagan qabul uchun — tayyor to'lov modali oldindan to'ldiriladi
    const [presetPayment, setPresetPayment] = useState<{ patientId?: string; doctorId?: string; service?: string; amount?: number } | null>(null);

    const openExpenseModal = () => {
        setExpenseForm({ category: 'Other', title: '', amount: '', method: 'Cash', note: '' });
        setIsExpenseOpen(true);
    };

    /** Avval yozilgan nom tanlandi: nom, kategoriya, oxirgi summa qo'yiladi; summa belgilanadi — yozsa almashadi */
    const pickExpenseSuggestion = (s: ExpenseSuggestion) => {
        setExpenseForm(f => ({
            ...f,
            title: s.title,
            category: KASSA_EXPENSE_CATEGORIES.includes(s.category) ? s.category : f.category,
            amount: s.amount > 0 ? String(s.amount) : f.amount,
        }));
        requestAnimationFrame(() => {
            const el = document.getElementById(EXPENSE_AMOUNT_INPUT_ID) as HTMLInputElement | null;
            el?.focus();
            el?.select();
        });
    };

    const expenseAmount = Number(expenseForm.amount);
    const canSaveExpense = expenseForm.title.trim() !== '' && isFinite(expenseAmount) && expenseAmount > 0;

    const handleSaveExpense = async () => {
        if (!onAddExpense || !canSaveExpense) return;
        setExpenseSaving(true);
        try {
            await onAddExpense({
                // Xarajat ko'rilayotgan kunga yoziladi — kechagi kunni yopayotganda ham to'g'ri joyga tushadi
                date,
                amount: expenseAmount,
                category: expenseForm.category,
                title: expenseForm.title.trim(),
                method: expenseForm.method,
                note: expenseForm.note.trim() || undefined,
                clinicId,
            } as Omit<Expense, 'id'>);
            setIsExpenseOpen(false);
        } catch {
            // xatolik toast orqali ko'rsatiladi
        } finally {
            setExpenseSaving(false);
        }
    };

    const doctorCols = view === 'day' ? day.doctorColumns : monthData.doctorColumns;
    const totals = view === 'day' ? day.totals : monthData.totals;

    return (
        <div className="space-y-5 animate-fade-in">
            {/* Header */}
            <div className={`flex flex-col lg:flex-row items-start lg:items-center gap-4 ${embedded ? 'lg:justify-end' : 'justify-between'}`}>
                {!embedded && (
                    <div>
                        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{t('cashbook.title')}</h1>
                        <p className="text-sm text-gray-500 dark:text-gray-400">
                            {t('auto.Kassaga tushgan va kassadan chiqqan haqiqiy pul')}
                        </p>
                    </div>
                )}

                <div className="flex flex-wrap items-center gap-3">
                    {/* Kassaga pul kirishi va chiqishi — kundalik amallar */}
                    {view === 'day' && (onAddTransaction || onAddExpense || onAddCashMovement) && (
                        <div className="flex items-center gap-2">
                            {/* O'tgan kunga yangi to'lov — faqat ruxsati borga. Qabul to'lovi
                                ("Olinmagan pul" ro'yxatidan) o'sha kun uchun baribir mumkin. */}
                            {onAddTransaction && (canBackdate || date >= today) && (
                                <button
                                    onClick={() => setIsPaymentOpen(true)}
                                    className="flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition-all shadow-sm hover:shadow-md active:scale-95"
                                >
                                    <Plus className="w-3.5 h-3.5" />
                                    {t("auto.To'lov")}
                                </button>
                            )}
                            {onAddExpense && (
                                <button
                                    onClick={openExpenseModal}
                                    className="flex items-center gap-1.5 px-3 py-2 bg-red-500 hover:bg-red-600 text-white text-xs font-bold rounded-xl transition-all shadow-sm hover:shadow-md active:scale-95"
                                >
                                    <Banknote className="w-3.5 h-3.5" />
                                    {t('auto.Xarajat')}
                                </button>
                            )}
                            {onAddCashMovement && (
                                <>
                                    <button
                                        onClick={() => openMovement('Encashment')}
                                        title={t(`auto.Kassadan pul olindi`)}
                                        className="flex items-center gap-1.5 px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition-all shadow-sm hover:shadow-md active:scale-95"
                                    >
                                        <ArrowDownToLine className="w-3.5 h-3.5" />
                                        {t('auto.Inkassatsiya')}
                                    </button>
                                    <button
                                        onClick={() => openMovement('Refund')}
                                        title={t(`auto.Bemorga pul qaytarish`)}
                                        className="flex items-center gap-1.5 px-3 py-2 bg-gray-600 hover:bg-gray-700 text-white text-xs font-bold rounded-xl transition-all shadow-sm hover:shadow-md active:scale-95"
                                    >
                                        <Undo2 className="w-3.5 h-3.5" />
                                        {t('auto.Qaytarish')}
                                    </button>
                                </>
                            )}
                        </div>
                    )}

                    {/* Kun / Oy */}
                    <div className="flex items-center gap-1 bg-gray-100 dark:bg-gray-800 p-1 rounded-xl">
                        {(['day', 'month'] as const).map(v => (
                            <button
                                key={v}
                                onClick={() => setView(v)}
                                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${view === v
                                    ? 'bg-gray-700 text-white shadow-sm'
                                    : 'text-gray-500 hover:text-gray-700 hover:bg-gray-200 dark:text-gray-400 dark:hover:bg-gray-700'
                                    }`}
                            >
                                {v === 'day' ? t('auto.Kun') : t('auto.Oy')}
                            </button>
                        ))}
                    </div>

                    {/* Sana boshqaruvi */}
                    {view === 'day' ? (
                        <div className="flex items-center gap-1">
                            <button
                                onClick={() => changeDate(shiftDate(date, -1))}
                                className="p-2 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
                                aria-label={t(`auto.Oldingi kun`)}
                            >
                                <ChevronLeft className="w-4 h-4 text-gray-500" />
                            </button>
                            <input
                                type="date"
                                value={date}
                                onChange={e => e.target.value && changeDate(e.target.value)}
                                className="h-9 px-3 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm text-gray-900 dark:text-white"
                            />
                            <button
                                onClick={() => changeDate(shiftDate(date, 1))}
                                className="p-2 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
                                aria-label={t(`auto.Keyingi kun`)}
                            >
                                <ChevronRight className="w-4 h-4 text-gray-500" />
                            </button>
                            {date !== today && (
                                <Button variant="ghost" size="sm" onClick={() => changeDate(today)}>{t('cashbook.btnToday')}</Button>
                            )}
                        </div>
                    ) : (
                        <div className="flex items-center gap-1">
                            <button
                                onClick={() => setMonth(shiftMonth(month, -1))}
                                className="p-2 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
                                aria-label={t(`auto.Oldingi oy`)}
                            >
                                <ChevronLeft className="w-4 h-4 text-gray-500" />
                            </button>
                            <input
                                type="month"
                                value={month}
                                onChange={e => e.target.value && setMonth(e.target.value)}
                                className="h-9 px-3 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm text-gray-900 dark:text-white"
                            />
                            <button
                                onClick={() => setMonth(shiftMonth(month, 1))}
                                className="p-2 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
                                aria-label={t(`auto.Keyingi oy`)}
                            >
                                <ChevronRight className="w-4 h-4 text-gray-500" />
                            </button>
                        </div>
                    )}

                    {canExport && <Button variant="secondary" onClick={handleExport} className="h-9">
                        <Download className="w-4 h-4 mr-2" /> {t('auto.Excel')}
                    </Button>}

                    {view === 'day' && onCloseDay && !closureStatus.closed && (
                        <Button onClick={openCloseModal} className="h-9">
                            <Lock className="w-4 h-4 mr-2" /> {t('auto.Kunni yopish')}
                        </Button>
                    )}
                    {view === 'day' && !onCloseDay && closeHint && (
                        <span className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl text-xs font-medium bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300">
                            <Lock className="w-3.5 h-3.5" /> {closeHint}
                        </span>
                    )}
                </div>
            </div>

            {/* Sarlavha: sana */}
            <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2 text-sm font-bold text-gray-700 dark:text-gray-200">
                    <CalendarDays className="w-4 h-4 text-gray-400" />
                    {view === 'day' ? formatDateLabel(date) : monthLabelT(month, t)}
                </div>

                {view === 'day' && multiShift && (
                    <div className="flex items-center gap-1 bg-gray-100 dark:bg-gray-800 p-1 rounded-xl">
                        {shiftWindows.map(w => {
                            const active = w.shift === activeShift;
                            return (
                                <button
                                    key={w.shift}
                                    onClick={() => setSelectedShift(w.shift)}
                                    className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition-all ${active
                                        ? 'bg-white dark:bg-gray-700 text-primary-600 dark:text-white shadow-sm'
                                        : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'}`}
                                >
                                    {w.shift}-smena
                                    {w.isOpen
                                        ? <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" title={t(`auto.ochiq`)} />
                                        : <Check className="w-3 h-3 text-emerald-500" />}
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>

            {view === 'day' && closureStatus.closed && closureStatus.closure && (
                <ClosureBanner
                    status={closureStatus}
                    currentDrawer={day.totals.drawer}
                    canReopen={canReopen && !!onReopenDay}
                    onReopen={handleReopen}
                    onRecount={openCloseModal}
                />
            )}

            <SummaryTiles
                totals={totals}
                drawer={view === 'day' ? leftInDrawer : monthData.totals.netCashFlow}
                drawerHint={view === 'day' && handedToday > 0 ? `${t('cashbook.handedShort').toLowerCase()}: ${num(handedToday)}` : undefined}
            />
            <MethodStrip totals={totals} />

            {view === 'day' ? (
                <>
                    {/* ── Kunlik matritsa: bemor × shifokor ── */}
                    <Card className="overflow-hidden">
                        <div className="px-5 py-4 border-b border-gray-100 dark:border-gray-700 flex items-center gap-2">
                            <Users className="w-4 h-4 text-gray-400" />
                            <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                                {t("auto.To'lovlar — shifokorlar bo'yicha")}
                            </h3>
                            <span className="text-xs text-gray-400">{t('auto.({n} ta)').replace('{n}', String(day.rows.length))}</span>
                        </div>

                        {day.rows.length === 0 ? (
                            <div className="px-5 py-12 text-center">
                                <Wallet className="w-10 h-10 text-gray-300 dark:text-gray-600 mx-auto mb-3" />
                                <p className="text-sm text-gray-500 dark:text-gray-400">{t('cashbook.noPayments')}</p>
                            </div>
                        ) : (
                            <div className="overflow-auto max-h-[65vh]">
                                <table className="w-full text-sm">
                                    <thead className="bg-gray-50 dark:bg-gray-700">
                                        <tr>
                                            <th className="px-4 py-3 text-left text-[11px] font-bold text-gray-500 uppercase sticky left-0 top-0 bg-gray-50 dark:bg-gray-700 z-30 min-w-[180px]">
                                                {t('auto.Bemor')}
                                            </th>
                                            <th className="px-3 py-3 text-left text-[11px] font-bold text-gray-500 uppercase w-20 sticky top-0 bg-gray-50 dark:bg-gray-700 z-20">{t('cashbook.thTime')}</th>
                                            {doctorCols.map(col => (
                                                <th key={col.id} className="px-3 py-3 text-right text-[11px] font-bold text-gray-500 uppercase whitespace-nowrap min-w-[110px] sticky top-0 bg-gray-50 dark:bg-gray-700 z-20">
                                                    {col.name}
                                                </th>
                                            ))}
                                            <th className="px-3 py-3 text-left text-[11px] font-bold text-gray-500 uppercase whitespace-nowrap sticky top-0 bg-gray-50 dark:bg-gray-700 z-20">{t('cashbook.thMethod')}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                                        {day.rows.map(row => (
                                            <tr
                                                key={row.id}
                                                className={`hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors ${!row.isMoneyIn ? 'opacity-60' : ''}`}
                                            >
                                                <td className="px-4 py-2.5 sticky left-0 bg-white dark:bg-gray-800 z-10">
                                                    {row.patientId && onPatientClick ? (
                                                        <button
                                                            onClick={() => onPatientClick(row.patientId!)}
                                                            className="font-medium text-gray-900 dark:text-white hover:text-primary-600 dark:hover:text-primary-400 text-left"
                                                        >
                                                            {row.patientName}
                                                        </button>
                                                    ) : (
                                                        <span className="font-medium text-gray-900 dark:text-white">{row.patientName}</span>
                                                    )}
                                                    {row.service && (
                                                        <p className="text-[11px] text-gray-400 truncate max-w-[220px]">{row.service}</p>
                                                    )}
                                                </td>
                                                <td className="px-3 py-2.5 text-gray-500 text-xs whitespace-nowrap">{row.time || '—'}</td>
                                                {doctorCols.map(col => (
                                                    <td key={col.id} className="px-3 py-2.5 text-right tabular-nums">
                                                        {col.id === row.doctorId ? (
                                                            <span className={row.isMoneyIn ? 'font-semibold text-gray-900 dark:text-white' : 'text-gray-400 line-through'}>
                                                                {num(row.amount)}
                                                            </span>
                                                        ) : (
                                                            <span className="text-gray-200 dark:text-gray-700">·</span>
                                                        )}
                                                    </td>
                                                ))}
                                                <td className="px-3 py-2.5 whitespace-nowrap">
                                                    <span
                                                        className="inline-flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-300"
                                                    >
                                                        <span
                                                            className="w-2 h-2 rounded-full"
                                                            style={{ backgroundColor: PAYMENT_METHODS.find(m => m.key === row.method)?.color || '#9CA3AF' }}
                                                        />
                                                        {getPaymentMethodLabel(row.method)}
                                                    </span>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                    <tfoot className="bg-gray-50 dark:bg-gray-700 border-t-2 border-gray-200 dark:border-gray-600">
                                        <tr>
                                            <td className="px-4 py-3 font-bold text-gray-900 dark:text-white sticky left-0 bottom-0 bg-gray-50 dark:bg-gray-700 z-30">
                                                {t('auto.JAMI')}
                                            </td>
                                            <td className="sticky bottom-0 bg-gray-50 dark:bg-gray-700 z-20" />
                                            {doctorCols.map(col => (
                                                <td key={col.id} className="px-3 py-3 text-right font-black text-gray-900 dark:text-white tabular-nums sticky bottom-0 bg-gray-50 dark:bg-gray-700 z-20">
                                                    {col.total ? num(col.total) : '—'}
                                                </td>
                                            ))}
                                            <td className="px-3 py-3 text-right font-black text-emerald-600 dark:text-emerald-400 tabular-nums whitespace-nowrap sticky bottom-0 bg-gray-50 dark:bg-gray-700 z-20">
                                                {num(day.totals.gross)}
                                            </td>
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>
                        )}
                    </Card>

                    {/* Ro'yxatlar yonma-yon — kenglik bo'sh qolmaydi */}
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">

                    {/* ── Kunlik to'lovlar ro'yxati (chek, o'chirish) ── */}
                    <Card className="overflow-hidden">
                        <div className="px-5 py-4 border-b border-gray-100 dark:border-gray-700 flex items-center gap-2">
                            <ListOrdered className="w-4 h-4 text-gray-400" />
                            <h3 className="text-sm font-bold text-gray-900 dark:text-white">{t('cashbook.dayPayments')}</h3>
                            <span className="text-xs text-gray-400">{t('auto.({n} ta)').replace('{n}', String(day.rows.length))}</span>
                        </div>
                        {day.rows.length === 0 ? (
                            <p className="px-5 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
                                {t("auto.Bu kunda to'lov yo'q")}
                            </p>
                        ) : (
                            <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                                {day.rows.map(row => (
                                    <li key={row.id} className="px-5 py-3 flex items-center justify-between gap-3">
                                        <div className="min-w-0 flex-1">
                                            <p className="text-sm font-medium text-gray-900 dark:text-white truncate">
                                                {row.time && <span className="text-gray-400 font-normal mr-2">{row.time}</span>}
                                                {row.patientName}
                                            </p>
                                            <p className="text-[11px] text-gray-400 truncate">
                                                {row.doctorName}
                                                {row.service && <><span className="mx-1.5">·</span>{row.service}</>}
                                                <span className="mx-1.5">·</span>
                                                {getPaymentMethodLabel(row.method)}
                                                {row.receivedByName && (
                                                    <><span className="mx-1.5">·</span>{t('auto.qabul qildi: {n}').replace('{n}', row.receivedByName)}</>
                                                )}
                                            </p>
                                        </div>
                                        <span className={`text-sm font-bold tabular-nums shrink-0 ${row.isMoneyIn
                                            ? 'text-gray-900 dark:text-white'
                                            : 'text-gray-400 line-through'}`}>
                                            {num(row.amount)}
                                        </span>
                                        <div className="flex items-center gap-1 shrink-0">
                                            <button
                                                onClick={() => setReceiptTx(transactions.find(t => t.id === row.id) || null)}
                                                title={t(`auto.Chek`)}
                                                className="p-1.5 rounded-lg text-gray-400 hover:text-primary-600 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                                            >
                                                <Printer className="w-4 h-4" />
                                            </button>
                                            {onUpdateTransaction && canEditPayment && (
                                                <button
                                                    onClick={() => {
                                                        const tx = transactions.find(t => t.id === row.id);
                                                        if (tx) openEdit(tx); }}
                                                    title={t(`auto.Tuzatish`)}
                                                    className="p-1.5 rounded-lg text-gray-400 hover:text-primary-600 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                                                >
                                                    <Pencil className="w-4 h-4" />
                                                </button>
                                            )}
                                            {onDeleteTransaction && (
                                                <button
                                                    onClick={() => setDeletingRow(row)}
                                                    title={t(`auto.O'chirish`)}
                                                    className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                                                >
                                                    <Trash2 className="w-4 h-4" />
                                                </button>
                                            )}
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </Card>


                    {/* ── To'lanmaganlar: kimdan pul olinmadi ── */}
                    <Card className="overflow-hidden">
                        <div className="px-5 py-4 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                                <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
                                <h3 className="text-sm font-bold text-gray-900 dark:text-white truncate">{t('cashbook.unpaid')}</h3>
                                <span className="text-xs text-gray-400">{t('auto.({n} ta)').replace('{n}', String(unpaidItems.length))}</span>
                            </div>
                            <span className="text-sm font-black text-amber-600 dark:text-amber-400 tabular-nums shrink-0">
                                {num(unpaidTotal)} UZS
                            </span>
                        </div>
                        {unpaidItems.length === 0 ? (
                            <div className="px-5 py-10 text-center">
                                <Check className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
                                <p className="text-sm text-gray-500 dark:text-gray-400">
                                    {t('auto.Hammadan pul olingan')}
                                </p>
                            </div>
                        ) : (
                            <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                                {unpaidItems.map(item => (
                                    <li key={`${item.kind}-${item.id}`} className="px-5 py-3 flex items-center justify-between gap-3">
                                        <div className="min-w-0 flex-1">
                                            <p className="text-sm font-medium text-gray-900 dark:text-white truncate">
                                                {item.patientName}
                                            </p>
                                            <p className="text-[11px] text-gray-400 truncate">
                                                {item.isDebt
                                                    ? <span className="text-amber-600 dark:text-amber-400 font-bold">{t('cashbook.writtenToDebt')}</span>
                                                    : item.kind === 'debt'
                                                        ? <span className="text-gray-500">{t('cashbook.awaitingPayment')}</span>
                                                        : <span className="text-gray-500">{t('cashbook.visitFinishedNoPay')}</span>}
                                                {item.doctorName && <><span className="mx-1.5">.</span>{item.doctorName}</>}
                                                {item.service && <><span className="mx-1.5">.</span>{item.service}</>}
                                            </p>
                                        </div>
                                        <span className="text-sm font-bold tabular-nums shrink-0 text-amber-600 dark:text-amber-400">
                                            {item.amount ? num(item.amount) : '—'}
                                        </span>
                                        {canCollect && onAddTransaction && <button
                                            onClick={() => {
                                                if (item.kind === 'debt' && item.tx) openDebt(item.tx);
                                                else {
                                                    setPresetPayment({
                                                        patientId: item.patientId,
                                                        doctorId: item.doctorId,
                                                        service: item.service,
                                                        amount: item.amount || undefined,
                                                    });
                                                    setIsPaymentOpen(true);
                                                }
                                            }}
                                            className="shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-white bg-emerald-600 hover:bg-emerald-700 transition-colors"
                                        >
                                            To'lash
                                        </button>}
                                        {canWaive && onAddTransaction && item.kind === 'appointment' && (
                                            <button
                                                onClick={() => setWaivingAppt(appointments.find(a => a.id === item.id) || null)}
                                                title={t('waive.hint')}
                                                aria-label={t('waive.action')}
                                                className="shrink-0 p-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-500 hover:text-primary-600 hover:border-primary-400 transition-colors"
                                            >
                                                <Gift className="w-3.5 h-3.5" />
                                            </button>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </Card>

                    {/* ── Kunlik xarajatlar ── */}
                    {showExpenses && <Card className="overflow-hidden">
                        <div className="px-5 py-4 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <TrendingDown className="w-4 h-4 text-gray-400" />
                                <h3 className="text-sm font-bold text-gray-900 dark:text-white">{t('cashbook.expenses')}</h3>
                                <span className="text-xs text-gray-400">({day.expenses.length} ta)</span>
                            </div>
                            <span className="text-sm font-black text-red-600 dark:text-red-400 tabular-nums">
                                {num(day.totals.expenseTotal)} UZS
                            </span>
                        </div>
                        {day.expenses.length === 0 ? (
                            <div className="px-5 py-8 text-center">
                                <p className="text-sm text-gray-500 dark:text-gray-400">{t('cashbook.noExpenses')}</p>
                                {onAddExpense && (
                                    <button
                                        onClick={openExpenseModal}
                                        className="mt-2 text-xs font-bold text-primary-600 dark:text-primary-400 hover:underline"
                                    >
                                        {t("auto.Xarajat qo'shish →")}
                                    </button>
                                )}
                            </div>
                        ) : (
                            <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                                {day.expenses.map(e => (
                                    <li key={e.id} className="px-5 py-3 flex items-center justify-between gap-4">
                                        <div className="min-w-0">
                                            <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{e.title}</p>
                                            <p className="text-[11px] text-gray-400">
                                                {EXPENSE_CATEGORY_LABELS[e.category] || e.category}
                                                <span className="mx-1.5">·</span>
                                                {getPaymentMethodLabel(e.method)}
                                            </p>
                                        </div>
                                        <span className="text-sm font-bold text-red-600 dark:text-red-400 tabular-nums shrink-0">
                                            −{num(e.amount)}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </Card>}

                    {/* ── Kassa harakatlari ── */}
                    <Card className="overflow-hidden">
                            <div className="px-5 py-4 border-b border-gray-100 dark:border-gray-700 flex items-center gap-2">
                                <ArrowDownToLine className="w-4 h-4 text-gray-400" />
                                <h3 className="text-sm font-bold text-gray-900 dark:text-white">{t('cashbook.cashMovements')}</h3>
                                <span className="text-xs text-gray-400">({day.movements.length} ta)</span>
                            </div>
                            {day.movements.length === 0 ? (
                                <div className="px-5 py-8 text-center">
                                    <p className="text-sm text-gray-500 dark:text-gray-400">
                                        {t('auto.Kassadan pul olinmagan, qaytarilmagan')}
                                    </p>
                                    {onAddCashMovement && (
                                        <div className="flex items-center justify-center gap-3 mt-3">
                                            <button
                                                onClick={() => openMovement('Encashment')}
                                                className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                                            >
                                                {t('auto.Inkassatsiya →')}
                                            </button>
                                            <button
                                                onClick={() => openMovement('Refund')}
                                                className="text-xs font-bold text-gray-500 dark:text-gray-400 hover:underline"
                                            >
                                                {t('auto.Qaytarish →')}
                                            </button>
                                        </div>
                                    )}
                                </div>
                            ) : (
                            <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                                {day.movements.map(m => {
                                    const isOut = m.type === 'Encashment' || m.type === 'Refund';
                                    return (
                                        <li key={m.id} className="px-5 py-3 flex items-center justify-between gap-3">
                                            <div className="min-w-0">
                                                <p className="text-sm font-medium text-gray-900 dark:text-white">
                                                    {CASH_MOVEMENT_LABELS[m.type] || m.type}
                                                </p>
                                                <p className="text-[11px] text-gray-400 truncate">
                                                    {getPaymentMethodLabel(m.method)}
                                                    {m.createdByName && <><span className="mx-1.5">·</span>{m.createdByName}</>}
                                                    {m.note && <><span className="mx-1.5">·</span>{m.note}</>}
                                                </p>
                                            </div>
                                            <span className={`text-sm font-bold tabular-nums shrink-0 ${isOut
                                                ? 'text-indigo-600 dark:text-indigo-400'
                                                : 'text-emerald-600 dark:text-emerald-400'}`}>
                                                {isOut ? '−' : '+'}{num(m.amount)}
                                            </span>
                                            {onDeleteCashMovement && (
                                                <button
                                                    onClick={() => onDeleteCashMovement(m.id).catch(() => { })}
                                                    title={t(`auto.O'chirish`)}
                                                    className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors shrink-0"
                                                >
                                                    <Trash2 className="w-4 h-4" />
                                                </button>
                                            )}
                                        </li>
                                    );
                                })}
                            </ul>
                            )}
                    </Card>

                    </div>

                    {/* -- O'zgarishlar izi -- */}
                    <Card className="overflow-hidden">
                        <button
                            onClick={toggleAudit}
                            className="w-full px-5 py-4 flex items-center gap-2 text-left hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors"
                        >
                            <History className="w-4 h-4 text-gray-400" />
                            <h3 className="text-sm font-bold text-gray-900 dark:text-white">{t('cashbook.auditTrail')}</h3>
                            <span className="text-xs text-gray-400">{t(`auto.kim nimani o'chirgan yoki tuzatgan`)}</span>
                            <ChevronDown className={`w-4 h-4 text-gray-400 ml-auto transition-transform ${auditOpen ? 'rotate-180' : ''}`} />
                        </button>
                        {auditOpen && (
                            <div className="border-t border-gray-100 dark:border-gray-700">
                                {auditLoading ? (
                                    <p className="px-5 py-6 text-center text-sm text-gray-400">{t('cashbook.loading')}</p>
                                ) : auditLogs.length === 0 ? (
                                    <p className="px-5 py-6 text-center text-sm text-gray-500 dark:text-gray-400">
                                        {t("auto.Bu kunda o'zgarish qilinmagan")}
                                    </p>
                                ) : (
                                    <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                                        {auditLogs.map(log => (
                                            <li key={log.id} className="px-5 py-3 flex items-start justify-between gap-3">
                                                <div className="min-w-0">
                                                    <p className="text-sm text-gray-900 dark:text-white">{log.summary}</p>
                                                    <p className="text-[11px] text-gray-400">
                                                        {log.byName || t('auto.Xodim')}
                                                        <span className="mx-1.5">.</span>
                                                        {new Date(log.createdAt).toLocaleString(language === 'ru' ? 'ru-RU' : 'uz-UZ')}
                                                    </p>
                                                </div>
                                                {log.afterClose && (
                                                    <span className="shrink-0 text-[10px] font-bold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 px-2 py-0.5 rounded-full">
                                                        {t('auto.yopilgandan keyin')}
                                                    </span>
                                                )}
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>
                        )}
                    </Card>

                    {/* ── Naqd yashik hisobi ── */}
                    <CashFlowPanel
                        day={day}
                        closure={closureStatus}
                        onClose={onCloseDay ? openCloseModal : undefined}
                    />
                </>
            ) : (
                /* ── Oylik daftar ── */
                <Card className="overflow-hidden">
                    <div className="px-5 py-4 border-b border-gray-100 dark:border-gray-700 flex items-center gap-2">
                        <CalendarDays className="w-4 h-4 text-gray-400" />
                        <h3 className="text-sm font-bold text-gray-900 dark:text-white">{t('cashbook.dailyBook')}</h3>
                        <span className="text-xs text-gray-400">{t(`auto.kunni bosing — o'sha kun varag'i ochiladi`)}</span>
                    </div>
                    <div className="overflow-auto max-h-[70vh]">
                        <table className="w-full text-sm">
                            <thead className="bg-gray-50 dark:bg-gray-700">
                                <tr>
                                    <th className="px-4 py-3 text-left text-[11px] font-bold text-gray-500 uppercase sticky left-0 top-0 bg-gray-50 dark:bg-gray-700 z-30">{t('cashbook.thDay')}</th>
                                    <th className="px-3 py-3 text-right text-[11px] font-bold text-gray-500 uppercase sticky top-0 bg-gray-50 dark:bg-gray-700 z-20">{t('cashbook.thCash')}</th>
                                    <th className="px-3 py-3 text-right text-[11px] font-bold text-gray-500 uppercase sticky top-0 bg-gray-50 dark:bg-gray-700 z-20">{t('cashbook.thCard')}</th>
                                    <th className="px-3 py-3 text-right text-[11px] font-bold text-gray-500 uppercase sticky top-0 bg-gray-50 dark:bg-gray-700 z-20">{t('cashbook.thTotal')}</th>
                                    <th className="px-3 py-3 text-right text-[11px] font-bold text-gray-500 uppercase sticky top-0 bg-gray-50 dark:bg-gray-700 z-20">{t('cashbook.btnExpense')}</th>
                                    <th className="px-3 py-3 text-right text-[11px] font-bold text-gray-500 uppercase whitespace-nowrap sticky top-0 bg-gray-50 dark:bg-gray-700 z-20">{t('cashbook.thRemains')}</th>
                                    <th className="px-3 py-3 text-center text-[11px] font-bold text-gray-500 uppercase whitespace-nowrap sticky top-0 bg-gray-50 dark:bg-gray-700 z-20">{t('cashbook.thStatus')}</th>
                                    {doctorCols.map(col => (
                                        <th key={col.id} className="px-3 py-3 text-right text-[11px] font-bold text-gray-400 uppercase whitespace-nowrap min-w-[100px] sticky top-0 bg-gray-50 dark:bg-gray-700 z-20">
                                            {col.name}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                                {monthData.days.map(d => (
                                    <tr
                                        key={d.date}
                                        onClick={() => openDay(d.date)}
                                        className={`cursor-pointer transition-colors hover:bg-primary-50 dark:hover:bg-primary-900/10 ${!d.hasActivity ? 'opacity-40' : ''
                                            } ${d.date === today ? 'bg-primary-50/50 dark:bg-primary-900/10' : ''}`}
                                    >
                                        <td className="px-4 py-2.5 font-semibold text-gray-900 dark:text-white sticky left-0 bg-white dark:bg-gray-800 z-10 whitespace-nowrap">
                                            {String(d.day).padStart(2, '0')}
                                            {d.date === today && <span className="ml-2 text-[10px] text-primary-600 font-bold">{t(`auto.bugun`)}</span>}
                                        </td>
                                        <td className="px-3 py-2.5 text-right tabular-nums text-emerald-600 dark:text-emerald-400">
                                            {d.totals.cashIn ? num(d.totals.cashIn) : '—'}
                                        </td>
                                        <td className="px-3 py-2.5 text-right tabular-nums text-blue-600 dark:text-blue-400">
                                            {d.totals.nonCashIn ? num(d.totals.nonCashIn) : '—'}
                                        </td>
                                        <td className="px-3 py-2.5 text-right tabular-nums font-bold text-gray-900 dark:text-white">
                                            {d.totals.gross ? num(d.totals.gross) : '—'}
                                        </td>
                                        <td className="px-3 py-2.5 text-right tabular-nums text-red-600 dark:text-red-400">
                                            {d.totals.expenseTotal ? `−${num(d.totals.expenseTotal)}` : '—'}
                                        </td>
                                        <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-amber-600 dark:text-amber-400">
                                            {d.totals.drawer ? num(d.totals.drawer) : '—'}
                                        </td>
                                        <td className="px-3 py-2.5 text-center">
                                            <ClosureChip status={closureByDate.get(d.date)} hasActivity={d.hasActivity} />
                                        </td>
                                        {doctorCols.map(col => (
                                            <td key={col.id} className="px-3 py-2.5 text-right tabular-nums text-gray-600 dark:text-gray-300">
                                                {d.byDoctor[col.id] ? num(d.byDoctor[col.id]) : <span className="text-gray-200 dark:text-gray-700">·</span>}
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                            <tfoot className="bg-gray-50 dark:bg-gray-700 border-t-2 border-gray-200 dark:border-gray-600">
                                <tr>
                                    <td className="px-4 py-3 font-black text-gray-900 dark:text-white sticky left-0 bottom-0 bg-gray-50 dark:bg-gray-700 z-30">{t('cashbook.total')}</td>
                                    <td className="px-3 py-3 text-right font-black tabular-nums text-emerald-600 dark:text-emerald-400 sticky bottom-0 bg-gray-50 dark:bg-gray-700 z-20">{num(monthData.totals.cashIn)}</td>
                                    <td className="px-3 py-3 text-right font-black tabular-nums text-blue-600 dark:text-blue-400 sticky bottom-0 bg-gray-50 dark:bg-gray-700 z-20">{num(monthData.totals.nonCashIn)}</td>
                                    <td className="px-3 py-3 text-right font-black tabular-nums text-gray-900 dark:text-white sticky bottom-0 bg-gray-50 dark:bg-gray-700 z-20">{num(monthData.totals.gross)}</td>
                                    <td className="px-3 py-3 text-right font-black tabular-nums text-red-600 dark:text-red-400 sticky bottom-0 bg-gray-50 dark:bg-gray-700 z-20">−{num(monthData.totals.expenseTotal)}</td>
                                    {/* Kunlar yig'indisi. Ilgari bu yerga oy boshidagi qoldiq (o'tgan oy yopilishidan) ham
                                        qo'shilardi va yakun qatorlarga to'g'ri kelmasdi — klinikalar buni xato deb ko'rdi. */}
                                    <td className="px-3 py-3 text-right font-black tabular-nums text-amber-600 dark:text-amber-400 sticky bottom-0 bg-gray-50 dark:bg-gray-700 z-20">{num(monthData.totals.netCashFlow)}</td>
                                    <td title={t('cashbook.dayClosed')} className="px-3 py-3 text-center text-[11px] font-bold text-gray-500 whitespace-nowrap sticky bottom-0 bg-gray-50 dark:bg-gray-700 z-20">
                                        <Check className="inline w-3 h-3 mr-1 text-emerald-500" />
                                        {monthData.days.filter(d => closureByDate.get(d.date)?.closed).length}
                                        {' / '}
                                        {monthData.days.filter(d => d.hasActivity).length}
                                    </td>
                                    {doctorCols.map(col => {
                                        const total = monthData.days.reduce((s, d) => s + (d.byDoctor[col.id] || 0), 0);
                                        return (
                                            <td key={col.id} className="px-3 py-3 text-right font-black tabular-nums text-gray-900 dark:text-white sticky bottom-0 bg-gray-50 dark:bg-gray-700 z-20">
                                                {total ? num(total) : '—'}
                                            </td>
                                        );
                                    })}
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                </Card>
            )}

            {waivingAppt && onAddTransaction && (
                <WaiveAppointmentModal
                    isOpen
                    onClose={() => setWaivingAppt(null)}
                    patientName={waivingAppt.patientName}
                    date={waivingAppt.date}
                    amount={dueOfVisit(waivingAppt).total}
                    onConfirm={async reason => {
                        // Bir qismi to'langan qabuldan faqat qolgan ishlar kechiriladi
                        await onAddTransaction(buildWaivedTransaction(waivingAppt, services as any, reason, dueOfVisit(waivingAppt)));
                    }}
                />
            )}

            {/* ── To'lov qabul qilish ── */}
            {onAddTransaction && (
                <QuickPaymentModal
                    isOpen={isPaymentOpen}
                    onClose={() => { setIsPaymentOpen(false); setPresetPayment(null); }}
                    presetPatientId={presetPayment?.patientId}
                    presetDoctorId={presetPayment?.doctorId}
                    presetService={presetPayment?.service}
                    presetAmount={presetPayment?.amount}
                    patients={patients}
                    doctors={doctors}
                    services={services}
                    clinicId={clinicId}
                    onAddTransaction={onAddTransaction}
                    // Ko'rilayotgan kunga yoziladi, bugungi kunga emas
                    presetDate={date}
                    maxDiscountPercent={maxDiscountPercent}
                />
            )}

            {/* ── Xarajat yozish ── */}
            <Modal
                isOpen={isExpenseOpen}
                onClose={() => setIsExpenseOpen(false)}
                title={t('auto.Xarajat — {d}').replace('{d}', formatDateLabel(date))}
                className="max-w-md"
            >
                <div className="space-y-4">
                    <Select
                        label={t(`auto.Kategoriya`)}
                        value={expenseForm.category}
                        onChange={e => setExpenseForm(f => ({ ...f, category: e.target.value as ExpenseCategory }))}
                        options={KASSA_EXPENSE_CATEGORIES.map(c => ({ value: c, label: EXPENSE_CATEGORY_LABELS[c] }))}
                    />

                    <Input
                        label={t(`auto.Nomi *`)}
                        value={expenseForm.title}
                        onChange={e => setExpenseForm(f => ({ ...f, title: e.target.value }))}
                        placeholder={t(`auto.Masalan: non, pamidor / taksi / suv`)}
                        autoFocus
                    />

                    <ExpenseTitleSuggestions
                        expenses={expenses}
                        categories={KASSA_EXPENSE_CATEGORIES}
                        clinicId={clinicId}
                        query={expenseForm.title}
                        onPick={pickExpenseSuggestion}
                    />

                    <Input
                        id={EXPENSE_AMOUNT_INPUT_ID}
                        label={t(`auto.Summa (UZS) *`)}
                        type="number"
                        value={expenseForm.amount}
                        onChange={e => setExpenseForm(f => ({ ...f, amount: e.target.value }))}
                        onWheel={e => e.currentTarget.blur()}
                        placeholder="0"
                    />

                    <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                            {t("auto.Qayerdan to'landi")}
                        </label>
                        <div className="flex gap-2 flex-wrap">
                            {EXPENSE_PAYMENT_METHODS.map(m => (
                                <button
                                    key={m}
                                    type="button"
                                    onClick={() => setExpenseForm(f => ({ ...f, method: m }))}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${expenseForm.method === m
                                        ? 'bg-red-500 text-white border-red-500'
                                        : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:border-red-400'}`}
                                >
                                    {tLabel(t, getPaymentMethodLabel(m))}
                                </button>
                            ))}
                        </div>
                        <p className="text-[11px] text-gray-400 mt-1.5">
                            {t('auto.Naqd tanlansa kassadagi pul kamayadi. Boshqasi hisob raqamdan chiqadi.')}
                        </p>
                    </div>

                    <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                            {t('auto.Izoh (ixtiyoriy)')}
                        </label>
                        <textarea
                            value={expenseForm.note}
                            onChange={e => setExpenseForm(f => ({ ...f, note: e.target.value }))}
                            rows={2}
                            className="w-full px-3 py-2.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-500/20 dark:text-white placeholder-gray-400"
                        />
                    </div>

                    <p className="text-[11px] text-gray-400">
                        {t("auto.Oylik va shifokor ulushi bu yerda yo'q — ular Hisobot tabida rasmiylashtiriladi.")}
                    </p>

                    <div className="flex gap-2">
                        <Button variant="secondary" className="flex-1" onClick={() => setIsExpenseOpen(false)}>{t('cashbook.cancel')}</Button>
                        <button
                            onClick={handleSaveExpense}
                            disabled={expenseSaving || !canSaveExpense}
                            className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg font-bold text-sm text-white bg-red-500 hover:bg-red-600 disabled:bg-red-500/50 disabled:cursor-not-allowed transition-all"
                        >
                            {expenseSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                            {expenseSaving ? t('cashbook.saving') : t('cashbook.save')}
                        </button>
                    </div>
                </div>
            </Modal>

            {/* ── Kassa harakati (inkassatsiya / qaytarish) ── */}
            <Modal
                isOpen={movementType !== null}
                onClose={() => setMovementType(null)}
                title={movementType ? `${tLabel(t, CASH_MOVEMENT_LABELS[movementType])} — ${formatDateLabel(date)}` : ''}
                className="max-w-md"
            >
                <div className="space-y-4">
                    <div className="rounded-xl bg-gray-50 dark:bg-gray-800 p-4 flex justify-between text-sm">
                        <span className="text-gray-600 dark:text-gray-300">{t('cashbook.nowShouldBe')}</span>
                        <span className="font-black tabular-nums text-amber-600 dark:text-amber-400">
                            {num(leftInDrawer)}
                        </span>
                    </div>

                    <Input
                        label={t(`auto.Summa (UZS) *`)}
                        type="number"
                        value={movementForm.amount}
                        onChange={e => setMovementForm(f => ({ ...f, amount: e.target.value }))}
                        onWheel={e => e.currentTarget.blur()}
                        placeholder="0"
                        autoFocus
                    />

                    {movementType === 'Encashment' && (
                        <button
                            type="button"
                            onClick={() => setMovementForm(f => ({ ...f, amount: String(Math.max(0, Math.round(leftInDrawer))) }))}
                            className="text-xs font-bold text-primary-600 dark:text-primary-400 hover:underline"
                        >
                            Hammasini olish ({num(leftInDrawer)})
                        </button>
                    )}

                    {movementType === 'Refund' && patients.length > 0 && (
                        <Select
                            label={t(`auto.Bemor (ixtiyoriy)`)}
                            value={movementForm.patientId}
                            onChange={e => setMovementForm(f => ({ ...f, patientId: e.target.value }))}
                            options={[
                                { value: '', label: t('cashbook.notSelected') },
                                ...patients.map(pt => ({ value: pt.id, label: `${pt.lastName} ${pt.firstName}` })),
                            ]}
                        />
                    )}

                    <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                            {t('auto.Izoh (ixtiyoriy)')}
                        </label>
                        <textarea
                            value={movementForm.note}
                            onChange={e => setMovementForm(f => ({ ...f, note: e.target.value }))}
                            rows={2}
                            placeholder={movementType === 'Encashment' ? t('cashbook.whoReceived') : t('cashbook.whyRefunded')}
                            className="w-full px-3 py-2.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-500/20 dark:text-white placeholder-gray-400"
                        />
                    </div>

                    <p className="text-[11px] text-gray-400">
                        {t("auto.Bu xarajat emas — kassadagi naqdni kamaytiradi, lekin klinikaning sof foydasiga ta'sir qilmaydi.")}
                    </p>

                    <div className="flex gap-2">
                        <Button variant="secondary" className="flex-1" onClick={() => setMovementType(null)}>{t('cashbook.cancel')}</Button>
                        <button
                            onClick={handleSaveMovement}
                            disabled={movementSaving || !canSaveMovement}
                            className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg font-bold text-sm text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-600/50 disabled:cursor-not-allowed transition-all"
                        >
                            {movementSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                            {movementSaving ? t('cashbook.saving') : t('cashbook.save')}
                        </button>
                    </div>
                </div>
            </Modal>

            {/* ── To'lovni o'chirish tasdig'i ── */}
            <Modal
                isOpen={deletingRow !== null}
                onClose={() => setDeletingRow(null)}
                title={t(`auto.To'lovni o'chirish`)}
                className="max-w-md"
            >
                <div className="space-y-4">
                    <p className="text-sm text-gray-700 dark:text-gray-200">
                        {t("auto.{name} — {sum} UZS to'lovi o'chiriladi.").replace('{name}', deletingRow?.patientName || '').replace('{sum}', num(deletingRow?.amount || 0))}
                    </p>
                    {closureStatus.closed && (
                        <div className="rounded-xl border border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-900/20 p-3">
                            <p className="text-xs text-amber-700 dark:text-amber-400">
                                {t("auto.Bu kun allaqachon yopilgan. O'chirsangiz kassa summasi o'zgaradi va «yopilgandan keyin o'zgardi» belgisi chiqadi.")}
                            </p>
                        </div>
                    )}
                    <p className="text-[11px] text-gray-400">
                        {t("auto.O'chirish izda qoladi: kim, qachon va qaysi to'lovni o'chirgani yozib qo'yiladi.")}
                    </p>
                    <div className="flex gap-2">
                        <Button variant="secondary" className="flex-1" onClick={() => setDeletingRow(null)}>{t('cashbook.cancel')}</Button>
                        <button
                            onClick={handleDeleteRow}
                            disabled={deleting}
                            className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg font-bold text-sm text-white bg-red-500 hover:bg-red-600 disabled:bg-red-500/50 transition-all"
                        >
                            {deleting && <Loader2 className="w-4 h-4 animate-spin" />}
                            {deleting ? t("auto.O'chirilmoqda...") : t("auto.O'chirish")}
                        </button>
                    </div>
                </div>
            </Modal>

            {/* -- Qarzni yopish -- */}
            <Modal
                isOpen={payingDebt !== null}
                onClose={() => setPayingDebt(null)}
                title={t(`auto.Qarzni yopish`)}
                className="max-w-md"
            >
                <div className="space-y-4">
                    <div className="rounded-xl bg-gray-50 dark:bg-gray-800 p-4">
                        <p className="text-sm font-medium text-gray-900 dark:text-white">{payingDebt?.patientName}</p>
                        <p className="text-[11px] text-gray-400">{payingDebt?.service}</p>
                        <p className="text-lg font-black tabular-nums text-amber-600 dark:text-amber-400 mt-1">
                            {num(payingDebt?.amount || 0)} UZS
                        </p>
                    </div>

                    <Input
                        label={t(`auto.To'lanayotgan summa (UZS)`)}
                        type="number"
                        value={debtAmount}
                        onChange={e => setDebtAmount(e.target.value)}
                        onWheel={e => e.currentTarget.blur()}
                        autoFocus
                    />
                    {Number(debtAmount) > 0 && Number(debtAmount) < (payingDebt?.amount || 0) && (
                        <p className="text-[11px] text-amber-600 dark:text-amber-400">
                            {t("auto.Qisman to'lov: {n} UZS qarz bo'lib qoladi.").replace('{n}', num((payingDebt?.amount || 0) - Number(debtAmount)))}
                        </p>
                    )}

                    <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                            {t("auto.To'lov usuli")}
                        </label>
                        <div className="flex gap-2 flex-wrap">
                            {INCOMING_PAYMENT_METHODS.map(m => (
                                <button
                                    key={m}
                                    type="button"
                                    onClick={() => setDebtMethod(m)}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${debtMethod === m
                                        ? 'bg-emerald-600 text-white border-emerald-600'
                                        : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:border-emerald-400'}`}
                                >
                                    {tLabel(t, getPaymentMethodLabel(m))}
                                </button>
                            ))}
                        </div>
                    </div>

                    <p className="text-[11px] text-gray-400">
                        {t("auto.To'lov ko'rilayotgan kunga ({d}) yoziladi.").replace('{d}', formatDateLabel(date))}
                    </p>

                    <div className="flex gap-2">
                        <Button variant="secondary" className="flex-1" onClick={() => setPayingDebt(null)}>{t('cashbook.cancel')}</Button>
                        <button
                            onClick={handlePayDebt}
                            disabled={debtSaving || !(Number(debtAmount) > 0)}
                            className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg font-bold text-sm text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-600/50 transition-all"
                        >
                            {debtSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                            {debtSaving ? t('cashbook.saving') : t("auto.To'lovni qabul qilish")}
                        </button>
                    </div>
                </div>
            </Modal>

            {/* -- To'lovni tuzatish -- */}
            <Modal
                isOpen={editingTx !== null}
                onClose={() => setEditingTx(null)}
                title={t(`auto.To'lovni tuzatish`)}
                className="max-w-md"
            >
                <div className="space-y-4">
                    <div className="rounded-xl bg-gray-50 dark:bg-gray-800 p-4">
                        <p className="text-sm font-medium text-gray-900 dark:text-white">{editingTx?.patientName}</p>
                        <p className="text-[11px] text-gray-400">
                            {editingTx?.service}
                            <span className="mx-1.5">.</span>
                            {editingTx?.date}
                        </p>
                    </div>

                    <Input
                        label={t(`auto.Summa (UZS) *`)}
                        type="number"
                        value={editForm.amount}
                        onChange={e => setEditForm(f => ({ ...f, amount: e.target.value }))}
                        onWheel={e => e.currentTarget.blur()}
                        autoFocus
                    />

                    <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                            {t("auto.To'lov usuli")}
                        </label>
                        <div className="flex gap-2 flex-wrap">
                            {/* Klinika yoqqan usullar; yozuvdagi eski usul o'chirilgan bo'lsa ham ko'rinib tursin */}
                            {PAYMENT_METHODS.filter(m => m.key !== 'Balance' && (INCOMING_PAYMENT_METHODS.includes(m.key) || m.key === editForm.type)).map(m => (
                                <button
                                    key={m.key}
                                    type="button"
                                    onClick={() => setEditForm(f => ({ ...f, type: m.key }))}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${editForm.type === m.key
                                        ? 'bg-primary-600 text-white border-primary-600'
                                        : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:border-primary-400'}`}
                                >
                                    {tLabel(t, m.label)}
                                </button>
                            ))}
                        </div>
                    </div>

                    {closureStatus.closed && (
                        <div className="rounded-xl border border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-900/20 p-3">
                            <p className="text-xs text-amber-700 dark:text-amber-400">
                                {t("auto.Bu kun yopilgan. O'zgartirsangiz kassa summasi o'zgaradi va izda qoladi.")}
                            </p>
                        </div>
                    )}

                    <div className="flex gap-2">
                        <Button variant="secondary" className="flex-1" onClick={() => setEditingTx(null)}>{t('cashbook.cancel')}</Button>
                        <Button className="flex-1" onClick={handleSaveEdit} disabled={editSaving || !canSaveEdit}>
                            {editSaving ? t('cashbook.saving') : t('cashbook.save')}
                        </Button>
                    </div>
                </div>
            </Modal>

            {/* ── Chek ── */}
            <ReceiptModal
                isOpen={receiptTx !== null}
                onClose={() => setReceiptTx(null)}
                transaction={receiptTx}
                clinic={currentClinic || undefined}
            />

            {/* ── Kunni yopish modali ── */}
            <Modal
                isOpen={isCloseOpen}
                onClose={() => setIsCloseOpen(false)}
                title={t('auto.Kunni yopish — {d}').replace('{d}', formatDateLabel(date))}
            >
                <div className="space-y-5">
                    <div className="rounded-xl bg-gray-50 dark:bg-gray-800 p-4 space-y-2 text-sm">
                        <div className="flex justify-between text-gray-600 dark:text-gray-300">
                            <span>{t('cashbook.balanceStart')}</span>
                            <span className="font-semibold tabular-nums">{num(day.totals.openingCash)}</span>
                        </div>
                        <div className="flex justify-between text-gray-600 dark:text-gray-300">
                            <span>{t('cashbook.cashIn')}</span>
                            <span className="font-semibold tabular-nums">{num(day.totals.cashIn)}</span>
                        </div>
                        <div className="flex justify-between text-gray-600 dark:text-gray-300">
                            <span>{t('cashbook.cashOut')}</span>
                            <span className="font-semibold tabular-nums text-red-600 dark:text-red-400">−{num(day.totals.cashExpense)}</span>
                        </div>
                        {/* Ilgari bu qatorlar yo'q edi: yuqoridagi uchta raqam yig'indisi pastdagi
                            yakunga to'g'ri kelmasdi (inkassatsiya yoki qaytarish bo'lgan kunda) */}
                        {day.totals.cashInManual > 0 && (
                            <div className="flex justify-between text-gray-600 dark:text-gray-300">
                                <span>{t('auto.Kassaga solindi')}</span>
                                <span className="font-semibold tabular-nums">+{num(day.totals.cashInManual)}</span>
                            </div>
                        )}
                        {day.totals.refundCash > 0 && (
                            <div className="flex justify-between text-gray-600 dark:text-gray-300">
                                <span>{t('auto.Qaytarildi')}</span>
                                <span className="font-semibold tabular-nums text-red-600 dark:text-red-400">−{num(day.totals.refundCash)}</span>
                            </div>
                        )}
                        {day.totals.encashment > 0 && (
                            <div className="flex justify-between text-gray-600 dark:text-gray-300">
                                <span>{t('auto.Inkassatsiya')}</span>
                                <span className="font-semibold tabular-nums text-red-600 dark:text-red-400">−{num(day.totals.encashment)}</span>
                            </div>
                        )}
                        <div className="flex justify-between pt-2 border-t border-gray-200 dark:border-gray-700 text-base">
                            <span className="font-bold text-gray-900 dark:text-white">{t('cashbook.accountedCash')}</span>
                            <span className="font-black tabular-nums text-amber-600 dark:text-amber-400">{num(day.totals.drawer)}</span>
                        </div>
                    </div>

                    <div>
                        <Input
                            label={t(`auto.Kassada haqiqatda sanalgan naqd (UZS)`)}
                            type="number"
                            value={countedInput}
                            onChange={e => setCountedInput(e.target.value)}
                            onWheel={e => e.currentTarget.blur()}
                            placeholder="0"
                            autoFocus
                        />
                        <button
                            type="button"
                            onClick={() => setCountedInput(String(Math.round(day.totals.drawer)))}
                            className="mt-2 text-xs font-bold text-primary-600 dark:text-primary-400 hover:underline"
                        >
                            {t("auto.Hisob bo'yicha summani qo'yish ({n})").replace('{n}', num(day.totals.drawer))}
                        </button>
                    </div>

                    {countedInput.trim() !== '' && isFinite(countedValue) && (
                        <div className={`rounded-xl p-4 border ${Math.abs(previewDifference) < 1
                            ? 'border-emerald-200 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-900/20'
                            : 'border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-900/20'}`}>
                            <div className="flex items-center justify-between">
                                <span className="text-sm font-bold text-gray-900 dark:text-white">{t('cashbook.difference')}</span>
                                <span className={`text-lg font-black tabular-nums ${Math.abs(previewDifference) < 1
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-red-600 dark:text-red-400'}`}>
                                    {previewDifference > 0 ? '+' : ''}{num(previewDifference)}
                                </span>
                            </div>
                            <p className="text-xs text-gray-600 dark:text-gray-300 mt-1">
                                {Math.abs(previewDifference) < 1
                                    ? t("auto.Kassa to'g'ri keldi.")
                                    : previewDifference > 0
                                        ? t("auto.Kassada hisobdan ko'p pul bor — kiritilmagan to'lov bo'lishi mumkin.")
                                        : t("auto.Kassada hisobdan kam pul bor — yozilmagan xarajat bo'lishi mumkin.")}
                            </p>
                        </div>
                    )}

                    {/* Rahbarga topshirildi — ertangi kun qoldiqdan boshlanadi (yopilgan kassa ertaga o'tib ketmasin) */}
                    <div>
                        <Input
                            label={t('cashbook.handedOver')}
                            type="number"
                            value={handedInput}
                            onChange={e => setHandedInput(e.target.value)}
                            onWheel={e => e.currentTarget.blur()}
                            placeholder="0"
                        />
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                            <button
                                type="button"
                                onClick={() => setHandedInput(isFinite(countedValue) && countedValue > 0 ? String(Math.round(countedValue)) : '')}
                                className="text-xs font-bold text-primary-600 dark:text-primary-400 hover:underline"
                            >
                                {t('cashbook.handAll')}
                            </button>
                            <span className="text-xs text-gray-600 dark:text-gray-300">
                                {t('cashbook.leftInDrawer')}: <b className="tabular-nums">{num((isFinite(countedValue) ? countedValue : 0) - handedValue)}</b>
                            </span>
                        </div>
                        <p className="text-[11px] text-gray-400 mt-1">{t('cashbook.handedOverHint')}</p>
                    </div>

                    {/* Terminal va Click — ixtiyoriy, kiritilsa solishtiriladi */}
                    {(expectedCard > 0 || expectedClick > 0) && (
                        <div className="space-y-3 pt-1">
                            <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">
                                {t("auto.Naqdsiz to'lovlarni solishtirish")}
                            </p>
                            {expectedCard > 0 && (
                                <ReconRow
                                    label={t(`auto.Terminal (Z-hisobot)`)}
                                    expected={expectedCard}
                                    value={countedCardInput}
                                    onChange={setCountedCardInput}
                                    counted={countedCardValue}
                                />
                            )}
                            {expectedClick > 0 && (
                                <ReconRow
                                    label={t(`auto.Click / Payme`)}
                                    expected={expectedClick}
                                    value={countedClickInput}
                                    onChange={setCountedClickInput}
                                    counted={countedClickValue}
                                />
                            )}
                            <p className="text-[11px] text-gray-400">
                                {t("auto.Bo'sh qoldirsangiz solishtirilmaydi — faqat naqd yopiladi.")}
                            </p>
                        </div>
                    )}

                    <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">{t('auto.Izoh (ixtiyoriy)')}</label>
                        <textarea
                            value={closeNote}
                            onChange={e => setCloseNote(e.target.value)}
                            rows={2}
                            placeholder={t(`auto.Masalan: 50 000 ertaga topshiriladi`)}
                            className="w-full px-3 py-2.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-500/20 dark:text-white placeholder-gray-400"
                        />
                    </div>

                    <p className="text-[11px] text-gray-400">
                        {t("auto.Yopish kunni qulflamaydi — kechroq kelgan to'lov baribir yoziladi. Shunda bu sahifada «yopilgandan keyin o'zgardi» belgisi chiqadi.")}
                    </p>

                    <div className="flex gap-2">
                        <Button variant="secondary" className="flex-1" onClick={() => setIsCloseOpen(false)}>{t('cashbook.cancel')}</Button>
                        <Button
                            className="flex-1"
                            onClick={handleCloseDay}
                            disabled={closeSaving || countedInput.trim() === '' || !isFinite(countedValue)}
                        >
                            {closeSaving ? t('cashbook.saving') : closureStatus.closed ? t('auto.Yangilash') : t('auto.Kunni yopish')}
                        </Button>
                    </div>
                </div>
            </Modal>
        </div>
    );
};
