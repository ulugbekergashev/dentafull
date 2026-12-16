import { usePerms } from '../context/PermissionsContext';
import { useLanguage } from '../context/LanguageContext';
import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { Wallet, BarChart3 } from 'lucide-react';
import { CashBook } from './CashBook';
import { Finance } from './Finance';
import {
    UserRole, Transaction, Expense, Doctor, Clinic, Appointment, Patient,
    LabOrder, Receptionist, CashRegisterDay, CashMovement,
} from '../types';
import type { CashCloseArgs } from './CashBook';

// Moliya bo'limi — bitta menyu punkti, ikkita tab:
//   Kassa   — kassaga qancha pul kirdi va qancha qoldi (faktik pul harakati)
//   Hisobot — qancha ishlab topdik: foyda, qarz, shifokor ulushi (tahlil)
// Ikkalasi ataylab boshqa raqam beradi; farqi Hisobot tabidagi
// "Kassa bilan moslashtirish" blokida ochiq ko'rsatiladi.

type TabKey = 'kassa' | 'hisobot';

const TABS: { key: TabKey; label: string; icon: React.ElementType; subtitle: string }[] = [
    {
        key: 'kassa',
        label: 'auto.Kassa',
        icon: Wallet,
        subtitle: 'auto.Kassaga qancha pul kirdi va qancha qoldi',
    },
    {
        key: 'hisobot',
        label: 'auto.Hisobot',
        icon: BarChart3,
        subtitle: 'auto.Qancha ishlab topdik — foyda, qarz, shifokor ulushi',
    },
];

interface FinanceHubProps {
    userRole: UserRole;
    transactions: Transaction[];
    expenses: Expense[];
    appointments: Appointment[];
    services: { name: string; price: number; duration: number }[];
    patients: Patient[];
    doctors: Doctor[];
    receptionists?: Receptionist[];
    currentClinic?: Clinic;
    labOrders?: LabOrder[];
    doctorId: string;
    clinicId?: string;
    onPatientClick: (id: string) => void;
    onAddTransaction?: (tx: Omit<Transaction, 'id'>) => Promise<any>;
    onAddExpense?: (expense: Omit<Expense, 'id'>) => Promise<any>;
    onUpdateExpense?: (id: string, data: Partial<Expense>) => Promise<void>;
    onDeleteExpense?: (id: string) => Promise<void>;
    closures?: CashRegisterDay[];
    movements?: CashMovement[];
    onCloseDay?: (payload: CashCloseArgs) => Promise<any>;
    onReopenDay?: (date: string, shift?: number) => Promise<void>;
    /** Kunni yopib bo'lmaganda sababi (masalan, filial tanlanmagan) */
    cashCloseHint?: string;
    onAddCashMovement?: (data: Omit<CashMovement, 'id' | 'clinicId' | 'createdAt' | 'createdByName'>) => Promise<any>;
    onDeleteCashMovement?: (id: string) => Promise<void>;
    onUpdateTransaction?: (id: string, data: Partial<Transaction>) => Promise<void>;
    onPayDebt?: (debtId: string, input: { amount: number; method: string; date: string }) => Promise<void>;
    onDeleteTransaction?: (id: string) => Promise<void>;
}

export const FinanceHub: React.FC<FinanceHubProps> = (props) => {
    const { t } = useLanguage();

    const { userRole, transactions, expenses, doctors, currentClinic, onPatientClick } = props;

    // Ruxsatlar jadvali: Kassa ichidagi har bir amal alohida. Klinika egasida hammasi ochiq.
    const perms = usePerms();
    // Hisobot — tahlil va foyda; standartda faqat klinika egasi ko'radi.
    const canSeeReports = perms.can('finance', 'reports', 'view');
    const payCreate = perms.flag('money', 'payCreate');
    const payEdit = perms.flag('money', 'payEdit');
    const payDelete = perms.flag('money', 'payDelete');
    const expCreate = perms.can('finance', 'expenses', 'create');
    const expEdit = perms.can('finance', 'expenses', 'edit');
    const expDelete = perms.can('finance', 'expenses', 'delete');
    const encash = perms.flag('finance', 'encash');

    const [searchParams, setSearchParams] = useSearchParams();
    const requested = searchParams.get('tab') as TabKey | null;
    const activeTab: TabKey = requested === 'hisobot' && canSeeReports ? 'hisobot' : 'kassa';

    const visibleTabs = canSeeReports ? TABS : TABS.filter(t => t.key === 'kassa');
    const current = TABS.find(t => t.key === activeTab)!;

    const selectTab = (key: TabKey) => {
        const next = new URLSearchParams(searchParams);
        if (key === 'kassa') next.delete('tab');
        else next.set('tab', key);
        setSearchParams(next, { replace: true });
    };

    return (
        <div className="space-y-5 animate-fade-in">
            <div data-tour="fin-head" className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{t('auto.Moliya')}</h1>
                    <p className="text-sm text-gray-500 dark:text-gray-400">{t(current.subtitle)}</p>
                </div>

                {visibleTabs.length > 1 && (
                    <div className="flex items-center gap-1 bg-gray-100 dark:bg-gray-800 p-1 rounded-xl">
                        {visibleTabs.map(tab => {
                            const Icon = tab.icon;
                            const active = tab.key === activeTab;
                            return (
                                <button
                                    key={tab.key}
                                    onClick={() => selectTab(tab.key)}
                                    className={`flex items-center gap-2 px-4 py-1.5 rounded-lg text-sm font-bold transition-all ${active
                                        ? 'bg-white dark:bg-gray-700 text-primary-600 dark:text-white shadow-sm'
                                        : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
                                        }`}
                                >
                                    <Icon className="w-4 h-4" />
                                    {t(tab.label)}
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>

            {activeTab === 'kassa' ? (
                <CashBook
                    embedded
                    transactions={transactions}
                    expenses={expenses}
                    doctors={doctors}
                    currentClinic={currentClinic}
                    onPatientClick={onPatientClick}
                    closures={props.closures}
                    canReopen={perms.flag('finance', 'reopen')}
                    canWaive={perms.flag('money', 'waive')}
                    canCollect={payCreate}
                    canEditPayment={payEdit}
                    canBackdate={perms.flag('money', 'backdate')}
                    showExpenses={perms.can('finance', 'expenses', 'view')}
                    canExport={perms.can('finance', 'cashbook', 'export')}
                    maxDiscountPercent={perms.limit('money', 'discount')}
                    onCloseDay={perms.flag('finance', 'closeday') ? props.onCloseDay : undefined}
                    onReopenDay={props.onReopenDay}
                    closeHint={perms.flag('finance', 'closeday') ? props.cashCloseHint : undefined}
                    patients={props.patients}
                    appointments={props.appointments}
                    services={props.services}
                    clinicId={props.clinicId || currentClinic?.id || ''}
                    onAddTransaction={payCreate ? props.onAddTransaction : undefined}
                    onAddExpense={expCreate ? props.onAddExpense : undefined}
                    movements={props.movements}
                    onAddCashMovement={encash ? props.onAddCashMovement : undefined}
                    onDeleteCashMovement={encash ? props.onDeleteCashMovement : undefined}
                    // Qarzni yopish ham to'lovni yangilaydi — shuning uchun olish yoki tahrirlashdan biri yetarli
                    onUpdateTransaction={payCreate || payEdit ? props.onUpdateTransaction : undefined}
                    onPayDebt={payCreate ? props.onPayDebt : undefined}
                    onDeleteTransaction={payDelete ? props.onDeleteTransaction : undefined}
                />
            ) : (
                <Finance
                    embedded
                    userRole={props.userRole}
                    transactions={props.transactions}
                    expenses={props.expenses}
                    appointments={props.appointments}
                    services={props.services}
                    patients={props.patients}
                    onPatientClick={props.onPatientClick}
                    doctorId={props.doctorId}
                    doctors={props.doctors}
                    receptionists={props.receptionists}
                    currentClinic={props.currentClinic}
                    labOrders={props.labOrders}
                    movements={props.movements}
                    onAddTransaction={payCreate ? props.onAddTransaction : undefined}
                    onAddExpense={expCreate ? props.onAddExpense : undefined}
                    onUpdateExpense={expEdit ? props.onUpdateExpense : undefined}
                    onDeleteExpense={expDelete ? props.onDeleteExpense : undefined}
                    canExport={perms.can('finance', 'reports', 'export')}
                />
            )}
        </div>
    );
};
