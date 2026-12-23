
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Routes, Route, NavLink, useNavigate, useLocation, Navigate } from 'react-router-dom';
import {
  LayoutDashboard, Users, Calendar as CalendarIcon,
  DollarSign, Settings as SettingsIcon, Menu, X, Moon, Sun, Snowflake, LogOut,
  Building2, Shield, Activity, RefreshCw, AlertTriangle, Loader2, Package, Search, UserCheck, Plus, Edit, Trash2, ListOrdered, FlaskConical, MessageSquare, Wallet, Sparkles, TrendingUp, CreditCard, Target, IdCard, BarChart3, GraduationCap, LifeBuoy, KeyRound, ClipboardList
} from 'lucide-react';
import { Dashboard } from './pages/Dashboard';
import { AiOverlay } from './components/AiOverlay';
import { BookingPanel, BookingRequest } from './components/BookingPanel';
import { Patients } from './pages/Patients';
import { PatientDetails } from './pages/PatientDetails';
import { Calendar } from './pages/Calendar';
import { FinanceHub } from './pages/FinanceHub';
import { Leads } from './pages/Leads';
import { Settings } from './pages/Settings';
import { SignIn } from './pages/SignIn';
// Landing faqat tizimga kirmagan mehmonga kerak — alohida chunk sifatida
// yuklanadi, shunda CRM foydalanuvchisi marketing sahifasi kodini tortmaydi.
import { Snowfall } from './components/Snowfall';
import { isSnowSeason, readSnowOn, saveSnowOn } from './utils/snowSeason';
const LandingPage = React.lazy(() => import('./pages/LandingPage'));
// Reklamadan keladigan qisqa forma sahifalari: /lifetime, /monthly va ruschasi /lifetime-ru, /monthly-ru
const AdLeadPage = React.lazy(() => import('./pages/AdLeadPage'));
const AD_LEAD_PATHS = {
  '/lifetime': { plan: 'lifetime', lang: 'uz' },
  '/monthly': { plan: 'monthly', lang: 'uz' },
  '/lifetime-ru': { plan: 'lifetime', lang: 'ru' },
  '/monthly-ru': { plan: 'monthly', lang: 'ru' },
} as const;
import { SuperAdminDashboard } from './pages/SuperAdminDashboard';
import { SalesDashboard } from './pages/SalesDashboard';
import { Staff } from './pages/Staff';
import { StaffProfile } from './pages/StaffProfile';
import { Inventory } from './pages/Inventory';
import { OnlineQueue } from './pages/OnlineQueue';
import { LabOrders } from './pages/LabOrders';
import { MessagesManagement } from './pages/MessagesManagement';
import { UserRole, Patient, Appointment, Transaction, Expense, Doctor, Receptionist, Clinic, SubscriptionPlan, Service, InventoryItem, ServiceCategory, Lead, LabTechnician, LabOrder, CashRegisterDay, CashMovement, Branch } from './types';
import { ToastContainer, ToastMessage } from './components/Common';
import { InstallPWAButton } from './components/InstallPWAButton';
import { BottomNav } from './components/BottomNav';
import { Logo } from './components/Logo';
import { BranchSwitcher } from './components/BranchSwitcher';
import { NotificationBell } from './components/NotificationBell';
import { api, getActiveBranchId, setActiveBranchId as persistActiveBranchId, isDemoMode } from './services/api';
import { getSupportInfo, openSupport } from './services/support';
import { readGuideParam, stripGuideParam, stashPendingGuide, takePendingGuide } from './utils/guideLink';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import type { CashCloseInput } from './services/api';
import { clearAuth, readAuthRaw } from './services/authStore';
import { makePermChecker } from './utils/permissions';
import { PermissionsProvider } from './context/PermissionsContext';
import type { GuideContext } from './components/guide/guides';
import type { GuideCenterProps } from './components/guide/GuideCenter';
import type { SetupInfo } from './components/guide/SetupSteps';
import { formatHeaderDate } from './utils/dateUtils';
import { useTodaySync } from './hooks/useTodaySync';
import { SubscriptionBlockModal } from './components/SubscriptionBlockModal';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import { Language } from './i18n/translations';

// Navigation config for Clinic Admin and Doctors
const CLINIC_NAVIGATION = [
  { id: 'dashboard', labelKey: 'nav.dashboard', icon: LayoutDashboard, roles: [UserRole.CLINIC_ADMIN, UserRole.DOCTOR, UserRole.RECEPTIONIST] },
  // Lidlar va Bemorlar ilgari bir xil ikonkada edi — menyuda ajratib bo'lmasdi
  { id: 'leads', labelKey: 'nav.leads', icon: Target, roles: [UserRole.CLINIC_ADMIN, UserRole.RECEPTIONIST] },
  { id: 'patients', labelKey: 'nav.patients', icon: Users, roles: [UserRole.CLINIC_ADMIN, UserRole.DOCTOR, UserRole.RECEPTIONIST] },
  { id: 'calendar', labelKey: 'nav.calendar', icon: CalendarIcon, roles: [UserRole.CLINIC_ADMIN, UserRole.DOCTOR, UserRole.RECEPTIONIST] },
  { id: 'finance', labelKey: 'nav.finance', icon: Wallet, roles: [UserRole.CLINIC_ADMIN, UserRole.RECEPTIONIST] },
  // "Xodimlar": ro'yxat, statistika va ruxsatlar. id "doctors" ataylab qoldi —
  // klinikalarning saqlangan ruxsatlarida (yashirilgan modullar) shu id yozilgan.
  { id: 'doctors', labelKey: 'nav.staff', icon: IdCard, roles: [UserRole.CLINIC_ADMIN, UserRole.RECEPTIONIST] },
  { id: 'inventory', labelKey: 'inventory.title', icon: Package, roles: [UserRole.CLINIC_ADMIN, UserRole.RECEPTIONIST] },
  { id: 'queue', labelKey: 'nav.queue', icon: ListOrdered, roles: [UserRole.CLINIC_ADMIN, UserRole.RECEPTIONIST, UserRole.DOCTOR] },
  { id: 'lab', labelKey: 'nav.lab', icon: FlaskConical, roles: [UserRole.CLINIC_ADMIN, UserRole.DOCTOR, UserRole.RECEPTIONIST, UserRole.LAB_TECHNICIAN] },
  { id: 'messages', labelKey: 'nav.messages', icon: MessageSquare, roles: [UserRole.CLINIC_ADMIN, UserRole.RECEPTIONIST] },
  { id: 'settings', labelKey: 'nav.settings', icon: SettingsIcon, roles: [UserRole.CLINIC_ADMIN, UserRole.RECEPTIONIST] },
];

// SUPER_ADMIN va sotuvchida bu qatorda ILGARI BITTA element turardi —
// "SaaS Dashboard". Butun bir qator bitta yorliq uchun sarflanardi, bo'lim
// tanlagichi esa undan pastda, sahifa sarlavhasi yonida edi.
//
// Endi bo'limlar shu yerga chiqdi. Ular URL bilan bog'langan (`?tab=`),
// ya'ni har bir bo'lim havola: brauzerning "orqaga" tugmasi ishlaydi va
// aniq bo'limga havola yuborsa bo'ladi.
const SUPER_ADMIN_NAVIGATION = [
  { id: 'overview', labelKey: 'superAdmin.tabs.overview', icon: TrendingUp, to: '/admin?tab=overview', roles: [UserRole.SUPER_ADMIN] },
  { id: 'clinics', labelKey: 'superAdmin.tabs.clinics', icon: Building2, to: '/admin?tab=clinics', roles: [UserRole.SUPER_ADMIN] },
  { id: 'plans', labelKey: 'superAdmin.tabs.plans', icon: CreditCard, to: '/admin?tab=plans', roles: [UserRole.SUPER_ADMIN] },
  { id: 'sales', labelKey: 'nav.salesAgents', icon: UserCheck, to: '/admin?tab=sales', roles: [UserRole.SUPER_ADMIN] },
  { id: 'blocked', labelKey: 'superAdmin.tabs.blocked', icon: Shield, to: '/admin?tab=blocked', roles: [UserRole.SUPER_ADMIN] },
  { id: 'leads', labelKey: 'nav.leads', icon: MessageSquare, to: '/admin?tab=leads', roles: [UserRole.SUPER_ADMIN] },
  { id: 'leadStats', labelKey: 'nav.leadStats', icon: BarChart3, to: '/admin?tab=leadStats', roles: [UserRole.SUPER_ADMIN] },
  // Yordam boti: mijozlar murojaatlari, bilim bazasi, sozlamalar, qaydlar
  { id: 'support', labelKey: 'nav.support', icon: LifeBuoy, to: '/admin?tab=support', roles: [UserRole.SUPER_ADMIN] },
  // Sotuvchilar yozgan vazifalar (Denta7 / DentaLocal)
  { id: 'tasks', labelKey: 'nav.devTasks', icon: ClipboardList, to: '/admin?tab=tasks', roles: [UserRole.SUPER_ADMIN] },
];

const SALES_NAVIGATION = [
  { id: 'clinics', labelKey: 'superAdmin.tabs.clinics', icon: Building2, to: '/sales?tab=clinics', roles: [UserRole.SALES_AGENT] },
  { id: 'plans', labelKey: 'superAdmin.tabs.plans', icon: CreditCard, to: '/sales?tab=plans', roles: [UserRole.SALES_AGENT] },
  { id: 'blocked', labelKey: 'superAdmin.tabs.blocked', icon: Shield, to: '/sales?tab=blocked', roles: [UserRole.SALES_AGENT] },
  { id: 'leads', labelKey: 'nav.leads', icon: MessageSquare, to: '/sales?tab=leads', roles: [UserRole.SALES_AGENT] },
  { id: 'calendar', labelKey: 'nav.calendar', icon: CalendarIcon, to: '/sales?tab=calendar', roles: [UserRole.SALES_AGENT] },
  { id: 'tasks', labelKey: 'nav.devTasks', icon: ClipboardList, to: '/sales?tab=tasks', roles: [UserRole.SALES_AGENT] },
];

// Helper: get page label key from path
const getPageLabelKey = (pathname: string): any => {
  if (pathname === '/' || pathname === '/dashboard') return 'nav.dashboard';
  if (pathname === '/leads') return 'nav.leads';
  if (pathname.startsWith('/patients/')) return 'nav.patients'; // Will translate as "Patients", detail page handles own title
  if (pathname === '/patients') return 'nav.patients';
  if (pathname === '/calendar') return 'nav.calendar';
  if (pathname === '/finance') return 'nav.finance';
  if (pathname === '/doctors' || pathname.startsWith('/doctors/')) return 'nav.staff';
  if (pathname === '/inventory') return 'inventory.title';
  if (pathname === '/queue') return 'nav.queue';
  if (pathname === '/lab') return 'nav.lab';
  if (pathname === '/messages') return 'nav.messages';
  if (pathname === '/settings') return 'nav.settings';
  if (pathname === '/admin') return 'nav.saas';
  return 'nav.dashboard';
};

const AppContent: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { t, language, setLanguage } = useLanguage();

  // --- Global State ---
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [userRole, setUserRole] = useState<UserRole>(UserRole.CLINIC_ADMIN);

  // DentaAI paneli — har qanday sahifa ustidan ochiladi.
  // Ilgari u Boshqaruv paneli ichidagi tab edi, ya'ni unga kirish uchun
  // avval bosh sahifaga qaytish kerak edi. Shifokor esa Kalendar yoki
  // Bemor kartasida turadi va savolni aynan o'sha yerda beradi.
  const [aiOpen, setAiOpen] = useState(false);
  // "Qabul" yon paneli — bosh sahifadagi "Qabul" tugmasidan va qo'ng'iroq ro'yxatidan ochiladi (null — yopiq)
  const [bookingFor, setBookingFor] = useState<BookingRequest | null>(null);
  const [aiAutoVoice, setAiAutoVoice] = useState(false);

  // Global hot key. Panel YOPIQ bo'lganda uni ochadi va darhol
  // mikrofonni yoqadi — shifokor F2 bosdi, demak u gapirmoqchi.
  // Panel ochiq bo'lsa aralashmaymiz: u yerda DentaAiMode o'zi
  // mikrofonni boshqaradi.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const combo = (e.ctrlKey || e.metaKey) && e.shiftKey && e.code === 'Space';
      if (!combo && e.key !== 'F2') return;
      if (aiOpen) return;
      e.preventDefault();
      setAiAutoVoice(true);
      setAiOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [aiOpen]);
  const [userName, setUserName] = useState('');
  const [clinicId, setClinicId] = useState<string>('');
  const [doctorId, setDoctorId] = useState<string>('');
  const [receptionistId, setReceptionistId] = useState<string>('');
  const [technicianId, setTechnicianId] = useState<string>('');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  // Qishki bezak: mavsumda (utils/snowSeason) o'zi chiqadi, xodim tepadagi ❄ tugma bilan o'chira oladi
  const [snowOn, setSnowOn] = useState(() => readSnowOn());
  const toggleSnow = () => { saveSnowOn(!snowOn); setSnowOn(!snowOn); };
  const [isDarkMode, setIsDarkMode] = useState(() => {
    // Dark mode holatini saqlash: localStorage в†’ tizim sozlamasi
    try {
      const stored = localStorage.getItem('dentalflow_theme');
      if (stored) return stored === 'dark';
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch { return false; }
  });
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Data Store
  const [patients, setPatients] = useState<Patient[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [cashClosures, setCashClosures] = useState<CashRegisterDay[]>([]);
  const [cashMovements, setCashMovements] = useState<CashMovement[]>([]);
  const [currentClinic, setCurrentClinic] = useState<Clinic | undefined>();
  /** Ro'yxatlar (bemor, qabul, xizmat...) qaysi klinika uchun to'liq yuklangan. currentClinic bunga yaramaydi — u alohida, oldinroq keladi */
  const [loadedClinicId, setLoadedClinicId] = useState('');
  const [clinics, setClinics] = useState<Clinic[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [receptionists, setReceptionists] = useState<Receptionist[]>([]);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const [labTechnicians, setLabTechnicians] = useState<LabTechnician[]>([]);
  const [labOrders, setLabOrders] = useState<LabOrder[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);

  // Filiallar. Sarlavhadagi tanlov (activeBranchId) ro'yxat, kalendar va
  // moliyani bitta filialga toraytiradi; null — "Butun klinika".
  // Tanlov api.ts da saqlanadi (localStorage + X-Branch-Id sarlavhasi), bu
  // yerda faqat ekran uchun nusxasi turadi.
  const [branches, setBranches] = useState<Branch[]>([]);
  const [activeBranchId, setActiveBranchIdState] = useState<string | null>(() => getActiveBranchId());
  const setActiveBranchId = (id: string | null) => {
    persistActiveBranchId(id);
    setActiveBranchIdState(id);
  };
  // Filialga biriktirilgan resepshn: tanlov qulflanadi. Server baribir faqat shu
  // filial yozuvlarini beradi (applyBranchLock) — bu ekran bilan moslash uchun.
  const lockedBranchId = useMemo(() => {
    if (userRole !== UserRole.RECEPTIONIST || !receptionistId) return null;
    const own = receptionists.find(r => r.id === receptionistId)?.branchId;
    return own && branches.some(b => b.id === own) ? own : null;
  }, [userRole, receptionistId, receptionists, branches]);
  useEffect(() => {
    if (lockedBranchId && activeBranchId !== lockedBranchId) setActiveBranchId(lockedBranchId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockedBranchId, activeBranchId]);
  const [searchBarTerm, setSearchBarTerm] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);

  // Search logic
  const searchResults = useMemo(() => {
    if (!searchBarTerm.trim() || searchBarTerm.length < 2) return { patients: [], doctors: [] };

    const term = searchBarTerm.toLowerCase();
    const filteredPatients = patients.filter(p => p.status !== 'Archived' && (
      p.firstName.toLowerCase().includes(term) ||
      p.lastName.toLowerCase().includes(term) ||
      p.phone.includes(term)
    )).slice(0, 5);

    const filteredDoctors = doctors.filter(d =>
      d.firstName.toLowerCase().includes(term) ||
      d.lastName.toLowerCase().includes(term) ||
      d.specialty.toLowerCase().includes(term)
    ).slice(0, 3);

    return { patients: filteredPatients, doctors: filteredDoctors };
  }, [searchBarTerm, patients, doctors]);

  // ─── Filial bo'yicha ko'rinish ─────────────────────────────────────────────
  // Ro'yxatlar, kalendar, moliya va boshqaruv paneli tanlangan filial
  // yozuvlarini ko'rsatadi. Bemor kartasi (PatientDetails) esa ataylab
  // to'liq: bemor bir filialda ro'yxatdan o'tib, boshqasida davolanishi
  // mumkin — kartada butun tarixi ko'rinishi kerak.
  //
  // Shifokorlarda qoida yumshoqroq: filiali bo'sh shifokor barcha
  // filiallarda ishlaydi (ko'p klinikalarda shunday).
  //
  // Filialsiz (umumiy) bemor, qabul va lid hamma filialda ko'rinadi — bot yoki
  // saytdan kelganlar shunday tushadi; filial ularni tahrirlaganda o'ziniki bo'ladi.
  // Pul yozuvlari (to'lov, xarajat, kassa) esa faqat o'z filialiniki.
  const branchScoped = activeBranchId !== null && branches.length > 0;
  const scopedPatients = useMemo(
    () => branchScoped ? patients.filter(p => !p.branchId || p.branchId === activeBranchId) : patients,
    [patients, branchScoped, activeBranchId]);
  // "O'chirilgan" bemor bazada arxivda qoladi (tarixi va to'lovlari yo'qolmasin). Bemor tanlanadigan
  // joylarda (qabul, kalendar, navbat, laboratoriya, qidiruv) u chiqmasin — ilgari sahifa
  // yangilanganda "o'chirgan bemorim qaytib keldi" bo'lardi. Moliya, bosh sahifa (qarz qatorlari)
  // va bemor kartasi to'liq ro'yxatni oladi.
  const activePatients = useMemo(() => scopedPatients.filter(p => p.status !== 'Archived'), [scopedPatients]);
  const scopedAppointments = useMemo(
    () => branchScoped ? appointments.filter(a => !a.branchId || a.branchId === activeBranchId) : appointments,
    [appointments, branchScoped, activeBranchId]);
  const scopedTransactions = useMemo(
    () => branchScoped ? transactions.filter(t => t.branchId === activeBranchId) : transactions,
    [transactions, branchScoped, activeBranchId]);
  const scopedExpenses = useMemo(
    () => branchScoped ? expenses.filter(e => e.branchId === activeBranchId) : expenses,
    [expenses, branchScoped, activeBranchId]);
  const scopedLeads = useMemo(
    () => branchScoped ? leads.filter(l => !l.branchId || l.branchId === activeBranchId) : leads,
    [leads, branchScoped, activeBranchId]);
  const scopedCashMovements = useMemo(
    () => branchScoped ? cashMovements.filter(m => m.branchId === activeBranchId) : cashMovements,
    [cashMovements, branchScoped, activeBranchId]);
  // Kassa yopilishi har filialda alohida ('' — filiallar yo'q paytdagi umumiy kassa)
  const cashBranchKey = branchScoped ? (activeBranchId || '') : '';
  const scopedCashClosures = useMemo(
    () => branches.length > 0 ? cashClosures.filter(c => (c.branchKey || '') === cashBranchKey) : cashClosures,
    [cashClosures, branches.length, cashBranchKey]);
  // "Butun klinika" rejimida filiallar bor bo'lsa kunni yopib bo'lmaydi — qaysi filial kassasi ekanini tanlash kerak
  const cashCloseBlocked = branches.length > 0 && !branchScoped;
  const scopedDoctors = useMemo(
    () => branchScoped ? doctors.filter(d => !d.branchId || d.branchId === activeBranchId) : doctors,
    [doctors, branchScoped, activeBranchId]);

  // Subscription Block Logic
  const isSubscriptionBlocked = useMemo(() => {
    if (!isAuthenticated || !currentClinic || userRole === UserRole.SUPER_ADMIN || userRole === UserRole.SALES_AGENT) return false;

    // Check Status
    if (currentClinic.status === 'Blocked') return true;

    // Check Expiry
    if (currentClinic.expiryDate) {
      const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
      return currentClinic.expiryDate < today;
    }

    return false;
  }, [isAuthenticated, currentClinic, userRole]);

  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);

  // Check for stored session on mount
  useEffect(() => {
    const storedAuth = readAuthRaw();
    if (storedAuth) {
      try {
        const { role, name, clinicId: storedClinicId, doctorId: storedDoctorId, receptionistId: storedReceptionistId, technicianId: storedTechnicianId } = JSON.parse(storedAuth);
        if (role && name) {
          setUserRole(role);
          setUserName(name);
          if (storedClinicId) setClinicId(storedClinicId);
          if (storedDoctorId) setDoctorId(storedDoctorId);
          if (storedReceptionistId) setReceptionistId(storedReceptionistId);
          if (storedTechnicianId) setTechnicianId(storedTechnicianId);
          setIsAuthenticated(true);
          // Fetch current clinic info if not in demo mode
          if (role !== UserRole.SUPER_ADMIN && role !== UserRole.SALES_AGENT) {
            if (storedClinicId) {
              api.clinics.getById(storedClinicId).then(setCurrentClinic).catch(console.error);
            } else {
              api.clinics.getAll().then(list => {
                if (list.length > 0) setCurrentClinic(list[0]);
              });
            }
          }
        }
      } catch (e) {
        console.error('Failed to parse stored auth', e);
        clearAuth();
      }
    }

    setAuthChecked(true);
    const handleAuthError = () => handleLogout();
    window.addEventListener('auth:unauthorized', handleAuthError);
    return () => window.removeEventListener('auth:unauthorized', handleAuthError);
  }, []);

  // Load Data
  useEffect(() => {
    if (!isAuthenticated) return;

    const loadData = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const storedAuth = readAuthRaw();
        const isDemo = storedAuth ? JSON.parse(storedAuth).isDemo : false;

        if (isDemo && clinicId === 'demo-clinic-1') {
          const demo = await import('./services/demoData');
          // Demo har kuni shu kunga moslab quriladi (kun almashgan bo'lsa — shu yerda)
          demo.ensureDemoData();
          setCurrentClinic(demo.DEMO_CLINIC);
          setLoadedClinicId(clinicId);
          // Nusxalar: ilova holati demo massivining o'zi bo'lsa, demo'ga qo'shilgan
          // bemor/to'lov holatda "allaqachon bor" ko'rinib, ekranda chiqmay qolardi
          setPatients([...demo.DEMO_PATIENTS]);
          setAppointments([...demo.DEMO_APPOINTMENTS]);
          setTransactions([...demo.DEMO_TRANSACTIONS]);
          setExpenses([...demo.DEMO_EXPENSES]);
          setServices([...demo.DEMO_SERVICES]);
          setCategories([...demo.DEMO_CATEGORIES]);
          setDoctors([...demo.DEMO_DOCTORS]);
          setPlans([demo.DEMO_PLAN]);
          setInventoryItems([...demo.DEMO_INVENTORY]);
          setLabTechnicians([...demo.DEMO_LAB_TECHNICIANS]);
          setLabOrders([...demo.DEMO_LAB_ORDERS]);
          setReceptionists([...demo.DEMO_RECEPTIONISTS]);
          setLeads([...demo.DEMO_LEADS]);
          // Kassa yopilishlari va harakatlari (inkassatsiya, qaytarish) ham demo xotirasidan olinadi.
          // Ilgari demo ularni yuklamasdi: sahifa yangilansa kun "ochilib", inkassatsiya yo'qolardi.
          const [demoClosures, demoMovements] = await Promise.all([
            api.cashRegister.getAll(clinicId),
            api.cashMovements.getAll(clinicId),
          ]);
          setCashClosures(demoClosures);
          setCashMovements(demoMovements);
        } else if (userRole === UserRole.SALES_AGENT) {
          const [plns, clns] = await Promise.all([
            api.plans.getAll(),
            api.sales.myClinics(),
          ]);
          setPlans(plns);
          setClinics(clns);
        } else if (userRole === UserRole.SUPER_ADMIN) {
          const [plns, clns] = await Promise.all([
            api.plans.getAll(),
            api.clinics.getAll()
          ]);
          setPlans(plns);
          setClinics(clns);
        } else if (clinicId) {
          const [pts, appts, txs, exps, svcs, docs, recs, plns, invItems, cats, revs, leadsData, clinicData, labTechs, labOrds, closures, movements, branchList] = await Promise.all([
            api.patients.getAll(clinicId),
            api.appointments.getAll(clinicId),
            api.transactions.getAll(clinicId),
            api.expenses.getAll(clinicId),
            api.services.getAll(clinicId),
            api.doctors.getAll(clinicId),
            api.receptionists.getAll(clinicId),
            api.plans.getAll(),
            api.inventory.getAll(clinicId),
            api.categories.getAll(clinicId),
            api.reviews.getAll(clinicId),
            api.leads.getAll(clinicId),
            api.clinics.getById(clinicId),
            api.labTechnicians.getAll(clinicId),
            api.labOrders.getAll(clinicId),
            // Kassa ma'lumotlari — yuklanmasa sahifa baribir ishlashi kerak
            api.cashRegister.getAll(clinicId).catch(() => []),
            api.cashMovements.getAll(clinicId).catch(() => []),
            // Filiallar — eski backend'da endpoint bo'lmasa ham ilova ishlasin
            api.branches.getAll(clinicId).catch(() => [] as Branch[])
          ]);
          setCurrentClinic(clinicData);
          setLoadedClinicId(clinicId);
          setPatients(pts);
          setAppointments(appts);
          setTransactions(txs);
          setExpenses(exps || []);
          setServices(svcs);
          setDoctors(docs);
          setReceptionists(recs);
          setPlans(plns);
          setInventoryItems(invItems);
          // @ts-ignore
          setCategories(cats);
          setReviews(revs || []);
          setLeads(leadsData || []);
          setLabTechnicians(labTechs || []);
          setLabOrders(labOrds || []);
          setCashClosures(closures || []);
          setCashMovements(movements || []);
          setBranches(branchList || []);
          // Saqlangan tanlov o'chirilgan (yoki boshqa klinikaning) filialga
          // ishora qilsa — "Butun klinika"ga qaytamiz, aks holda ekran bo'sh qoladi.
          const storedBranch = getActiveBranchId();
          if (storedBranch && !(branchList || []).some(b => b.id === storedBranch)) {
            setActiveBranchId(null);
          }
        }
      } catch (error: any) {
        console.error('Failed to load data:', error);
        if (error.message === 'Session expired') {
          handleLogout();
        } else {
          setError('Ma\'lumotlarni yuklashda xatolik yuz berdi. Iltimos, qayta urinib ko\'ring.');
        }
      } finally {
        todaySync.markDataLoaded();
        setIsLoading(false);
      }
    };
    loadData();
  }, [isAuthenticated, clinicId, userRole]);

  // Bosh sahifadagi navbat va Onlayn navbat (TV ham): bugungi qabullar sahifani
  // yangilamasdan yangilanib turadi. Onlayn navbatda tezroq — TV kutish zalida turadi.
  const onQueuePage = location.pathname === '/queue';
  const onCalendarPage = location.pathname === '/calendar';
  const todaySync = useTodaySync({
    active: isAuthenticated && !isLoading && !error && (location.pathname === '/' || onQueuePage)
      && (userRole === UserRole.CLINIC_ADMIN || userRole === UserRole.RECEPTIONIST || userRole === UserRole.DOCTOR),
    intervalMs: onQueuePage ? 10000 : undefined,
    clinicId,
    doctorId,
    isDoctor: userRole === UserRole.DOCTOR,
    appointments,
    patients,
    setAppointments,
    setTransactions,
    setPatients,
    fetchAppointmentsByDate: api.appointments.getByDate,
    fetchTransactionsByDate: api.transactions.getByDate,
    fetchPatient: api.patients.getById,
  });
  const patientsRef = useRef(patients);
  patientsRef.current = patients;

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Theme toggle (localStorage'ga saqlanadi)
  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    try { localStorage.setItem('dentalflow_theme', isDarkMode ? 'dark' : 'light'); } catch {}
  }, [isDarkMode]);

  // --- Auth Actions ---
  const handleLogin = (role: UserRole, name: string, clinicIdParam?: string, doctorIdParam?: string, receptionistIdParam?: string) => {
    setUserRole(role);
    setUserName(name);
    if (clinicIdParam) setClinicId(clinicIdParam);
    if (doctorIdParam) setDoctorId(doctorIdParam);
    if (receptionistIdParam) setReceptionistId(receptionistIdParam);
    setIsAuthenticated(true);

    // Navigate based on role
    if (role === UserRole.SUPER_ADMIN) {
      navigate('/admin');
    } else if (role === UserRole.SALES_AGENT) {
      navigate('/sales');
    } else if (role === UserRole.RECEPTIONIST) {
      navigate('/patients');
    } else if (role === UserRole.LAB_TECHNICIAN) {
      navigate('/lab');
    } else {
      navigate('/');
    }
    addToast('success', `Xush kelibsiz, ${name}!`);
  };

  const handleLogout = () => {
    clearAuth();
    setIsAuthenticated(false);
    setUserRole(UserRole.CLINIC_ADMIN);
    setUserName('');
    setClinicId('');
    setDoctorId('');
    setReceptionistId('');
    navigate('/login');
  };

  const retryLoadData = async () => {
    // Sessiya allaqachon tozalangan bo'lsa qayta urinish befoyda — tokensiz so'rov
    // yana 401 beradi va foydalanuvchi xato ekranida qamalib qoladi. To'g'ridan-to'g'ri
    // login sahifasiga chiqaramiz.
    const storedAuth = readAuthRaw();
    if (!storedAuth) {
      handleLogout();
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      if (userRole === UserRole.SUPER_ADMIN) {
        const [plns, clns] = await Promise.all([
          api.plans.getAll(),
          api.clinics.getAll()
        ]);
        setPlans(plns);
        setClinics(clns);
      } else if (clinicId) {
        const [pts, appts, txs, exps, svcs, docs, recs, plns, invItems, cats, revs, leadsData] = await Promise.all([
          api.patients.getAll(clinicId),
          api.appointments.getAll(clinicId),
          api.transactions.getAll(clinicId),
          api.expenses.getAll(clinicId),
          api.services.getAll(clinicId),
          api.doctors.getAll(clinicId),
          api.receptionists.getAll(clinicId),
          api.plans.getAll(),
          api.inventory.getAll(clinicId),
          api.categories.getAll(clinicId),
          api.reviews.getAll(clinicId),
          api.leads.getAll(clinicId)
        ]);
        setLoadedClinicId(clinicId);
        setPatients(pts);
        setAppointments(appts);
        setTransactions(txs);
        setExpenses(exps || []);
        setServices(svcs);
        setDoctors(docs);
        setReceptionists(recs);
        setPlans(plns);
        setInventoryItems(invItems);
        setCategories(cats);
        // @ts-ignore
        setReviews(revs || []);
        setLeads(leadsData || []);
      }
      addToast('success', 'Ma\'lumotlar muvaffaqiyatli yuklandi!');
    } catch (error) {
      console.error('Failed to load data:', error);
      setError('Ma\'lumotlarni yuklashda xatolik yuz berdi. Iltimos, qayta urinib ko\'ring.');
    } finally {
      setIsLoading(false);
    }
  };

  // --- UI Actions ---
  const addToast = (type: 'success' | 'error' | 'info', message: string) => {
    const id = Math.random().toString(36).substr(2, 9);
    setToasts(prev => [...prev, { id, type, message }]);
  };

  const removeToast = (id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  };

  // Patient Actions
  // allowDuplicateName — foydalanuvchi o'xshash bemorlarni ko'rib, bu boshqa odam
  // ekanini tasdiqlagan (AddPatientModal). Qolgan joylarda takror ism to'xtatiladi.
  const addPatient = async (patient: Omit<Patient, 'id'>, options?: { allowDuplicateName?: boolean }) => {
    try {
      const normalizedFirst = patient.firstName.trim().toLowerCase();
      const normalizedLast = patient.lastName.trim().toLowerCase();
      const isDuplicate = patients.some(
        p => p.firstName.trim().toLowerCase() === normalizedFirst &&
          p.lastName.trim().toLowerCase() === normalizedLast
      );

      if (isDuplicate && !options?.allowDuplicateName) {
        throw new Error(t('patients.alerts.duplicateName') || "Bunday ism va familiyali bemor allaqachon mavjud!");
      }

      let activeClinicId = clinicId;
      if (!activeClinicId) {
        const stored = readAuthRaw();
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed.clinicId) activeClinicId = parsed.clinicId;
        }
      }
      if (!activeClinicId) {
        addToast('error', 'Klinika aniqlanmadi. Iltimos sahafani yangilang.');
        return;
      }
      const newPatient = await api.patients.create({ ...patient, clinicId: activeClinicId });
      setPatients(prev => {
        if (prev.find(p => p.id === newPatient.id)) return prev;
        return [newPatient, ...prev];
      });
      addToast('success', `Bemor ${patient.firstName} muvaffaqiyatli qo'shildi!`);
      return newPatient;
    } catch (e: any) {
      console.error('Add patient error:', e);
      addToast('error', e.message || 'Xatolik yuz berdi');
      throw e;
    }
  };

  const updatePatient = async (id: string, data: Partial<Patient>) => {
    try {
      const updated = await api.patients.update(id, data);
      setPatients(prev => prev.map(p => p.id === id ? updated : p));
      addToast('success', 'Bemor ma\'lumotlari yangilandi.');
    } catch (e: any) {
      addToast('error', e.message || 'Xatolik yuz berdi');
      throw e;
    }
  };

  const deletePatient = async (id: string) => {
    try {
      await api.patients.delete(id);
      setPatients(prev => prev.filter(p => p.id !== id));
      addToast('info', 'Bemor o\'chirildi.');
      navigate('/patients');
    } catch (e: any) {
      addToast('error', e.message || 'Xatolik yuz berdi');
      throw e;
    }
  };

  // Appointment Actions
  const addAppointment = async (appt: Omit<Appointment, 'id'>) => {
    todaySync.markAppointmentWrite();
    try {
      const newAppt = await api.appointments.create({ ...appt, clinicId });
      todaySync.markAppointmentWrite();
      setAppointments(prev => {
        const exists = prev.find(a => a.id === newAppt.id);
        if (exists) return prev.map(a => a.id === newAppt.id ? newAppt : a);
        return [...prev, newAppt];
      });
      addToast('success', 'Uchrashuv belgilandi.');
      // Server shu kungi mavjud qabulga qo'shib yuborishi mumkin — chaqiruvchi buni ko'rsin
      return newAppt;
    } catch (e: any) {
      addToast('error', e.message || 'Xatolik yuz berdi');
      throw e;
    }
  };

  // silent — chaqiruvchi natijani o'zi ko'rsatadi (bosh sahifadagi qo'ng'iroq ro'yxati)
  const updateAppointment = async (id: string, data: Partial<Appointment>, opts?: { silent?: boolean }) => {
    todaySync.markAppointmentWrite();
    try {
      const updated = await api.appointments.update(id, data);
      todaySync.markAppointmentWrite();
      setAppointments(prev => prev.map(a => a.id === id ? updated : a));
      if (!opts?.silent) addToast('success', 'Uchrashuv yangilandi.');
    } catch (e: any) {
      addToast('error', e.message || 'Xatolik yuz berdi');
      throw e;
    }
  };

  const deleteAppointment = async (id: string) => {
    todaySync.markAppointmentWrite();
    try {
      await api.appointments.delete(id);
      todaySync.markAppointmentWrite();
      setAppointments(prev => prev.filter(a => a.id !== id));
      addToast('info', 'Uchrashuv bekor qilindi.');
    } catch (e: any) {
      addToast('error', e.message || 'Xatolik yuz berdi');
      throw e;
    }
  };

  // Transaction Actions
  const addTransaction = async (tx: Omit<Transaction, 'id'>) => {
    todaySync.markTransactionWrite();
    try {
      const newTx = await api.transactions.create({ ...tx, clinicId });
      todaySync.markTransactionWrite();
      setTransactions(prev => {
        if (prev.find(t => t.id === newTx.id)) return prev;
        return [newTx, ...prev];
      });

      // If patientId is linked, refetch patient to get updated balance
      if (tx.patientId) {
        api.patients.getById(tx.patientId).then(updatedPatient => {
          setPatients(prev => prev.map(p => p.id === tx.patientId ? updatedPatient : p));
        }).catch(err => console.error('Failed to refetch patient after transaction:', err));
      }

      addToast('success', 'To\'lov qabul qilindi.');
      return newTx;
    } catch (e: any) {
      console.error('Add transaction error:', e);
      addToast('error', e.message || 'To\'lovni saqlashda xatolik yuz berdi');
      throw e;
    }
  };

  // Kassa kunini yopish / qayta ochish
  const closeCashDay = async (payload: Omit<CashCloseInput, 'clinicId'>) => {
    try {
      const closure = await api.cashRegister.close({ ...payload, clinicId });
      setCashClosures(prev => {
        const key = closure.branchKey || '';
        const rest = prev.filter(c => !(c.date === closure.date && c.shift === closure.shift && (c.branchKey || '') === key));
        return [closure, ...rest];
      });
      addToast('success', 'Kun yopildi.');
      return closure;
    } catch (e: any) {
      console.error('Close cash day error:', e);
      addToast('error', e.message || 'Kunni yopishda xatolik');
      throw e;
    }
  };

  const reopenCashDay = async (date: string, shift?: number) => {
    try {
      await api.cashRegister.reopen(date, shift);
      setCashClosures(prev => prev.filter(c => !(c.date === date && (!shift || c.shift === shift) && (c.branchKey || '') === cashBranchKey)));
      addToast('success', 'Kun qayta ochildi.');
    } catch (e: any) {
      console.error('Reopen cash day error:', e);
      addToast('error', e.message || 'Kunni qayta ochishda xatolik');
      throw e;
    }
  };

  const deleteTransaction = async (id: string) => {
    todaySync.markTransactionWrite();
    try {
      const tx = transactions.find(t => t.id === id);
      await api.transactions.delete(id);
      todaySync.markTransactionWrite();
      setTransactions(prev => prev.filter(t => t.id !== id));
      // Avans/balans to'lovi o'chirilsa bemor hisobini yangilab olamiz
      if (tx?.patientId) {
        api.patients.getById(tx.patientId).then(p => {
          setPatients(prev => prev.map(x => x.id === tx.patientId ? p : x));
        }).catch(() => { });
      }
      addToast('success', "To'lov o'chirildi.");
    } catch (e: any) {
      console.error('Delete transaction error:', e);
      addToast('error', e.message || "To'lovni o'chirishda xatolik");
      throw e;
    }
  };

  // Kassa harakati: inkassatsiya, bemorga qaytarish, kassaga pul solish
  const addCashMovement = async (data: Omit<CashMovement, 'id' | 'clinicId' | 'createdAt' | 'createdByName'>) => {
    try {
      const movement = await api.cashMovements.create({ ...data, clinicId } as any);
      setCashMovements(prev => [movement, ...prev]);
      addToast('success', 'Kassa harakati saqlandi.');
      return movement;
    } catch (e: any) {
      console.error('Cash movement error:', e);
      addToast('error', e.message || 'Saqlashda xatolik');
      throw e;
    }
  };

  const deleteCashMovement = async (id: string) => {
    try {
      await api.cashMovements.delete(id);
      setCashMovements(prev => prev.filter(m => m.id !== id));
      addToast('success', "Kassa harakati o'chirildi.");
    } catch (e: any) {
      console.error('Cash movement delete error:', e);
      addToast('error', e.message || "O'chirishda xatolik");
      throw e;
    }
  };

  const updateTransaction = async (id: string, data: Partial<Transaction>) => {
    todaySync.markTransactionWrite();
    try {
      console.log('Updating transaction:', id, data);
      const updated = await api.transactions.update(id, { ...data });
      todaySync.markTransactionWrite();
      setTransactions(prev => prev.map(t => t.id === id ? updated : t));

      // If patientId is linked, refetch patient to get updated balance
      if (updated.patientId) {
        api.patients.getById(updated.patientId).then(updatedPatient => {
          setPatients(prev => prev.map(p => p.id === updated.patientId ? updatedPatient : p));
        }).catch(err => console.error('Failed to refetch patient after update:', err));
      }

      addToast('success', 'To\'lov holati yangilandi.');
    } catch (e: any) {
      console.error('Transaction update error:', e);
      addToast('error', e.message || 'Xatolik yuz berdi');
    }
  };

  /**
   * Qarzni to'lash — qisman yoki to'liq, serverda bitta amal. Ilgari har bir sahifa ikki
   * so'rov yuborardi va qoldiqni o'zidagi eski summadan hisoblardi (ikki qurilmada summa buzilardi).
   */
  const payDebt = async (debtId: string, input: { amount: number; method: string; date: string }) => {
    todaySync.markTransactionWrite();
    try {
      const { paid, remaining } = await api.transactions.payDebt(debtId, input);
      todaySync.markTransactionWrite();
      setTransactions(prev => {
        const next = prev.map(t => t.id === debtId ? (remaining || paid) : t);
        return remaining && !next.find(t => t.id === paid.id) ? [paid, ...next] : next;
      });
      if (paid.patientId) {
        api.patients.getById(paid.patientId).then(p => {
          setPatients(prev => prev.map(x => x.id === paid.patientId ? p : x));
        }).catch(() => { });
      }
      addToast('success', 'To\'lov qabul qilindi.');
    } catch (e: any) {
      console.error('Debt payment error:', e);
      addToast('error', e.message || 'To\'lovni saqlashda xatolik yuz berdi');
      throw e;
    }
  };

  // Expense Actions (Xarajatlar)
  const refreshExpenses = async () => {
    try {
      const exps = await api.expenses.getAll(clinicId);
      setExpenses(exps || []);
    } catch (e) {
      console.error('Failed to refresh expenses:', e);
    }
  };

  const addExpense = async (expense: Omit<Expense, 'id'>) => {
    try {
      const newExpense = await api.expenses.create({ ...expense, clinicId });
      setExpenses(prev => [newExpense, ...prev]);
      addToast('success', 'Xarajat qo\'shildi.');
      return newExpense;
    } catch (e: any) {
      console.error('Add expense error:', e);
      addToast('error', e.message || 'Xarajatni saqlashda xatolik yuz berdi');
      throw e;
    }
  };

  const updateExpense = async (id: string, data: Partial<Expense>) => {
    try {
      const updated = await api.expenses.update(id, data);
      setExpenses(prev => prev.map(e => e.id === id ? updated : e));
      addToast('success', 'Xarajat yangilandi.');
    } catch (e: any) {
      console.error('Expense update error:', e);
      addToast('error', e.message || 'Xatolik yuz berdi');
    }
  };

  const deleteExpense = async (id: string) => {
    try {
      await api.expenses.delete(id);
      setExpenses(prev => prev.filter(e => e.id !== id));
      addToast('info', 'Xarajat o\'chirildi.');
    } catch (e: any) {
      addToast('error', e.message || 'Xatolik yuz berdi');
    }
  };

  // Leads Actions
  const addLead = async (lead: Omit<Lead, 'id' | 'createdAt' | 'updatedAt'>) => {
    try {
      const newLead = await api.leads.create({ ...lead, clinicId });
      setLeads(prev => [newLead, ...prev]);
      addToast('success', 'Yangi lid qo\'shildi.');
    } catch (e: any) {
      addToast('error', e.message || 'Xatolik yuz berdi');
    }
  };

  // true — saqlandi (xato bo'lsa toast chiqadi va false qaytadi)
  const updateLead = async (id: string, data: Partial<Lead>): Promise<boolean> => {
    try {
      const updated = await api.leads.update(id, data);
      setLeads(prev => prev.map(l => l.id === id ? updated : l));
      return true;
    } catch (e: any) {
      addToast('error', e.message || 'Xatolik yuz berdi');
      return false;
    }
  };

  const deleteLead = async (id: string) => {
    try {
      await api.leads.delete(id);
      setLeads(prev => prev.filter(l => l.id !== id));
      addToast('info', 'Lid o\'chirildi.');
    } catch (e: any) {
      addToast('error', e.message || 'Xatolik yuz berdi');
    }
  };

  const convertLeadToPatient = async (leadId: string, appointmentData: Partial<Appointment>) => {
    try {
      const lead = leads.find(l => l.id === leadId);
      if (!lead) return;

      // 1. Create Patient
      const nameParts = lead.name.split(' ');
      const firstName = nameParts[0] || '';
      const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : '';

      // Tashqi manbadan kelgan lidda manzil va tug'ilgan sana bo'lishi mumkin —
      // ular bemor kartasidagi o'z maydoniga tushadi, izohlar ichida qolib ketmaydi.
      const newPatient = await api.patients.create({
        firstName,
        lastName,
        phone: lead.phone,
        dob: lead.dob || '',
        address: lead.address || undefined,
        gender: 'Male',
        status: 'Active',
        lastVisit: 'Never',
        medicalHistory: lead.notes || '',
        clinicId,
      });

      setPatients(prev => {
        if (prev.find(p => p.id === newPatient.id)) return prev;
        return [newPatient, ...prev];
      });

      // 2. Schedule Appointment
      const doctor = doctors.find(d => d.id === appointmentData.doctorId);
      if (doctor) {
        await addAppointment({
          patientId: newPatient.id,
          patientName: `${newPatient.lastName} ${newPatient.firstName}`,
          doctorId: doctor.id,
          doctorName: `Dr. ${doctor.lastName} ${doctor.firstName}`,
          type: appointmentData.type || 'Konsultatsiya',
          date: appointmentData.date || new Date().toISOString().split('T')[0],
          time: appointmentData.time || '12:00',
          duration: appointmentData.duration || 60,
          status: 'Pending',
          notes: lead.service ? `Qiziqish bildirdi: ${lead.service}` : '',
          clinicId,
        });
      }

      // 3. Update Lead Status
      await updateLead(leadId, { status: 'Booked' });

      addToast('success', 'Lid mijozga aylantirildi va qabulga yozildi!');
    } catch (e: any) {
      addToast('error', e.message || 'Lidni aylantirishda xatolik yuz berdi');
    }
  };

  // Settings Actions
  const addService = async (service: Omit<Service, 'id' | 'clinicId'>) => {
    try {
      const newService = await api.services.create({ ...service, duration: service.duration || 60, clinicId });
      setServices(prev => {
        if (prev.find(s => s.id === newService.id)) return prev;
        return [...prev, newService];
      });
      addToast('success', 'Yangi xizmat qo\'shildi.');
      return newService;
    } catch (e: any) { addToast('error', e.message || 'Xatolik yuz berdi'); }
  };

  const updateService = async (index: number, service: Partial<Service>) => {
    const serviceToUpdate = services[index];
    if (serviceToUpdate && serviceToUpdate.id) {
      try {
        const updated = await api.services.update(serviceToUpdate.id, { ...service, duration: service.duration || 60 });
        setServices(prev => prev.map(s => s.id === updated.id ? updated : s));
        addToast('success', 'Xizmat yangilandi.');
      } catch (e: any) { addToast('error', e.message || 'Xatolik yuz berdi'); }
    }
  };

  const deleteService = async (id: number) => {
    try {
      await api.services.remove(id);
      setServices(prev => prev.filter(s => s.id !== id));
      addToast('success', 'Xizmat o\'chirildi.');
    } catch (e: any) { addToast('error', e.message || 'Xatolik yuz berdi'); }
  };

  // --- Filiallar ---
  const addBranch = async (data: { name: string; address?: string; phone?: string; assignExisting?: boolean }) => {
    const created = await api.branches.create({ ...data, clinicId });
    const { assigned, ...branch } = created;
    setBranches(prev => [...prev, branch]);
    if (assigned > 0) {
      // Mavjud yozuvlar serverda biriktirildi — ekrandagi nusxalarni ham
      // yangilaymiz, qayta yuklamasdan. Faqat filialsiz yozuvlar.
      const tag = <T extends { branchId?: string | null }>(list: T[]) =>
        list.map(x => x.branchId ? x : { ...x, branchId: branch.id });
      setPatients(tag);
      setAppointments(tag);
      setTransactions(tag);
      setExpenses(tag);
      setLeads(tag);
      addToast('success', t('branches.createdAssigned').replace('{n}', String(assigned)));
    } else {
      addToast('success', t('branches.created'));
    }
    return branch;
  };

  const updateBranch = async (id: string, data: Partial<Branch>) => {
    const updated = await api.branches.update(id, data);
    setBranches(prev => prev.map(b => b.id === id ? updated : b));
    addToast('success', t('branches.updated'));
  };

  const deleteBranch = async (id: string) => {
    await api.branches.delete(id);
    setBranches(prev => prev.filter(b => b.id !== id));
    // Server bog'liq yozuvlarni "filialsiz" qildi — ekranda ham shunday.
    const untag = <T extends { branchId?: string | null }>(list: T[]) =>
      list.map(x => x.branchId === id ? { ...x, branchId: null } : x);
    setPatients(untag);
    setAppointments(untag);
    setTransactions(untag);
    setExpenses(untag);
    setLeads(untag);
    setDoctors(untag);
    if (activeBranchId === id) setActiveBranchId(null);
    addToast('info', t('branches.deleted'));
  };

  const addDoctor = async (doctor: Omit<Doctor, 'id'>) => {
    try {
      const newDoc = await api.doctors.create({ ...doctor, clinicId });
      setDoctors(prev => {
        if (prev.find(d => d.id === newDoc.id)) return prev;
        return [...prev, newDoc];
      });
      addToast('success', 'Yangi shifokor qo\'shildi.');
    } catch (e: any) { addToast('error', e.message || 'Xatolik yuz berdi'); }
  };

  const updateDoctor = async (id: string, data: Partial<Doctor>) => {
    try {
      const updated = await api.doctors.update(id, data);
      setDoctors(prev => prev.map(d => d.id === id ? updated : d));
      addToast('success', 'Shifokor ma\'lumotlari yangilandi.');
    } catch (e: any) { addToast('error', e.message || 'Xatolik yuz berdi'); }
  };

  const deleteDoctor = async (id: string) => {
    try {
      await api.doctors.delete(id);
      setDoctors(prev => prev.filter(d => d.id !== id));
      addToast('info', 'Shifokor o\'chirildi.');
    } catch (e: any) { addToast('error', e.message || 'Xatolik yuz berdi'); }
  };

  const addReceptionist = async (receptionist: Omit<Receptionist, 'id'>) => {
    try {
      const newRec = await api.receptionists.create({ ...receptionist, clinicId });
      setReceptionists(prev => [...prev, newRec]);
      addToast('success', 'Yangi resepshn qo\'shildi.');
    } catch (e: any) { addToast('error', e.message || 'Xatolik yuz berdi'); }
  };

  const updateReceptionist = async (id: string, data: Partial<Receptionist>) => {
    try {
      const updated = await api.receptionists.update(id, data);
      setReceptionists(prev => prev.map(r => r.id === id ? updated : r));
      addToast('success', 'Resepshn ma\'lumotlari yangilandi.');
    } catch (e: any) {
      addToast('error', e.message || 'Xatolik yuz berdi');
      throw e;
    }
  };

  const deleteReceptionist = async (id: string) => {
    try {
      await api.receptionists.delete(id);
      setReceptionists(prev => prev.filter(r => r.id !== id));
      addToast('info', 'Resepshn o\'chirildi.');
    } catch (e: any) { addToast('error', e.message || 'Xatolik yuz berdi'); }
  };

  const addLabTechnician = async (tech: Omit<LabTechnician, 'id' | 'status'>) => {
    try {
      const newTech = await api.labTechnicians.create({ ...tech, clinicId });
      setLabTechnicians(prev => [...prev, newTech]);
      addToast('success', 'Yangi lab texnik qo\'shildi.');
    } catch (e: any) { addToast('error', e.message || 'Xatolik yuz berdi'); }
  };

  const updateLabTechnician = async (id: string, data: Partial<LabTechnician>) => {
    try {
      const updated = await api.labTechnicians.update(id, data);
      setLabTechnicians(prev => prev.map(t => t.id === id ? updated : t));
      addToast('success', 'Texnik ma\'lumotlari yangilandi.');
    } catch (e: any) {
      addToast('error', e.message || 'Xatolik yuz berdi');
      throw e;
    }
  };

  const deleteLabTechnician = async (id: string) => {
    try {
      await api.labTechnicians.delete(id);
      setLabTechnicians(prev => prev.filter(t => t.id !== id));
      addToast('info', 'Texnik o\'chirildi.');
    } catch (e: any) { addToast('error', e.message || 'Xatolik yuz berdi'); }
  };



  // Inventory Actions
  const addInventoryItem = async (item: Omit<InventoryItem, 'id' | 'createdAt' | 'updatedAt'> & { initialCost?: number }) => {
    try {
      const newItem = await api.inventory.create({ ...item, clinicId });
      setInventoryItems(prev => [...prev, newItem]);
      // Boshlang'ich narx kiritilgan bo'lsa backend Ombor xarajatini yozadi
      if (item.initialCost && item.initialCost > 0) refreshExpenses();
      addToast('success', 'Material qo\'shildi!');
    } catch (e: any) { addToast('error', e.message || 'Xatolik yuz berdi'); }
  };

  const updateInventoryStock = async (id: string, data: { change: number; type: 'IN' | 'OUT'; note?: string; userName: string; cost?: number }) => {
    try {
      const updated = await api.inventory.updateStock(id, data);
      setInventoryItems(prev => prev.map(item => item.id === id ? updated : item));

      // Kirim narxi bo'lsa backend Ombor xarajatini yaratadi вЂ” ro'yxatni yangilaymiz
      if (data.type === 'IN' && data.cost && data.cost > 0) refreshExpenses();

      addToast('success', 'Miqdor yangilandi.');
    } catch (e: any) { addToast('error', e.message || 'Xatolik yuz berdi'); }
  };

  const deleteInventoryItem = async (id: string) => {
    try {
      await api.inventory.delete(id);
      setInventoryItems(prev => prev.filter(item => item.id !== id));
      addToast('info', 'Material o\'chirildi.');
    } catch (e: any) { addToast('error', e.message || 'Xatolik yuz berdi'); }
  };

  // Category Actions
  const addCategory = async (category: Omit<ServiceCategory, 'id' | 'clinicId'>) => {
    try {
      const newCategory = await api.categories.create({ ...category, clinicId });
      setCategories(prev => [...prev, newCategory]);
      addToast('success', 'Kategoriya qo\'shildi!');
    } catch (e) { addToast('error', 'Xatolik yuz berdi'); }
  };

  const deleteCategory = async (id: string) => {
    try {
      await api.categories.delete(id);
      setCategories(prev => prev.filter(c => c.id !== id));
      addToast('info', 'Kategoriya o\'chirildi.');
    } catch (e) { addToast('error', 'Xatolik yuz berdi'); }
  };

  // --- Super Admin Actions ---
  const addClinic = async (clinic: Omit<Clinic, 'id'>) => {
    try {
      const newClinic = await api.clinics.create(clinic);
      setClinics(prev => [...prev, newClinic]);
      addToast('success', 'Yangi klinika yaratildi!');
    } catch (e: any) { addToast('error', e.message || 'Xatolik yuz berdi'); }
  };

  const updateClinic = async (id: string, data: Partial<Clinic>) => {
    try {
      const updated = await api.clinics.update(id, data);
      setClinics(prev => prev.map(c => c.id === id ? updated : c));
      addToast('success', 'Klinika yangilandi.');
    } catch (e: any) { addToast('error', e.message || 'Xatolik yuz berdi'); }
  };

  const deleteClinic = async (id: string) => {
    try {
      const updated = await api.clinics.update(id, { status: 'Blocked' });
      setClinics(prev => prev.map(c => c.id === id ? updated : c));
      addToast('info', "Klinika bloklandi va savatga o'tkazildi.");
    } catch (e: any) { addToast('error', e.message || 'Xatolik yuz berdi'); }
  };

  const updatePlan = async (id: string, data: Partial<SubscriptionPlan>) => {
    try {
      const updated = await api.plans.update(id, data);
      setPlans(prev => prev.map(p => p.id === id ? updated : p));
      addToast('success', 'Tarif yangilandi.');
    } catch (e: any) { addToast('error', e.message || 'Xatolik yuz berdi'); }
  };

  // --- Navigation ---
  const handlePatientClick = (id: string) => {
    navigate(`/patients/${id}`);
  };

  // Navbatdan bemor kartasiga kirish. Bemor ro'yxatda bo'lmasa (shifokor faqat o'z
  // bemorlarini ko'radi, resepshn esa boshqa shifokorning bemorini unga yozgan) —
  // avval uni yuklaymiz, aks holda karta "topilmadi" deb ochiladi.
  const openPatientEnsured = async (id: string) => {
    if (!patientsRef.current.some(p => p.id === id)) {
      try {
        const p = await api.patients.getById(id);
        setPatients(prev => (prev.some(x => x.id === p.id) ? prev : [p, ...prev]));
      } catch (e: any) {
        addToast('error', e?.message || 'Xatolik yuz berdi');
        return;
      }
    }
    navigate(`/patients/${id}`);
  };

  // Select navigation
  const CURRENT_NAVIGATION = userRole === UserRole.SUPER_ADMIN ? SUPER_ADMIN_NAVIGATION
    : userRole === UserRole.SALES_AGENT ? SALES_NAVIGATION
      : CLINIC_NAVIGATION;

  // Ruxsatlar (Xodimlar → Ruxsatlar): klinika sozlamasidan bir marta hisoblanadi,
  // sahifalar esa usePerms() bilan o'qiydi. Klinika egasi hech narsa bilan cheklanmaydi.
  const perms = useMemo(() => makePermChecker(userRole, currentClinic?.accessControl), [userRole, currentClinic?.accessControl]);
  // Bosh sahifadagi tushum, o'rtacha chek va qarz summalari
  const showFinanceForRole = perms.flag('money', 'amounts');
  // Tugagan qabulda "To'lovni olish" tugmasi chiqadimi, yoki faqat "Kassaga yuborish"
  const canTakePaymentForRole = perms.flag('money', 'payCreate');
  // Bo'lim ko'rsatilmagan bo'lsa qaysi biri ochiladi — SuperAdminDashboard
  // dagi standart bilan bir xil bo'lishi shart, aks holda birinchi kirishda
  // yuqorida bir bo'lim, sahifada boshqasi faol ko'rinardi.
  const defaultAdminTab = userRole === UserRole.SALES_AGENT ? 'clinics' : 'overview';

  const visibleNavigation = CURRENT_NAVIGATION.filter(nav =>
    nav.roles.includes(userRole)
    // Bosh sahifa har doim ochiq; qolganini ruxsatlar jadvali hal qiladi
    && (nav.id === 'dashboard' || perms.menu(nav.id))
  );
  // Menyuda yo'q bo'lim manzil orqali ham ochilmasin — route umuman ro'yxatga olinmaydi
  const canOpen = (moduleId: string) => perms.menu(moduleId);
  // Qo'ng'iroq faqat klinika xodimlarida: SUPER_ADMIN va sotuvchi boshqa
  // tizimda ishlaydi, ularning klinika lentasi yo'q.
  const isStaffRole = userRole !== UserRole.SUPER_ADMIN && userRole !== UserRole.SALES_AGENT;
  // Qabul yozish paneli: klinika xodimi, ruxsati bor va kamida bitta shifokor bor bo'lsa.
  // Shifokor yo'q klinika Kalendar orqali yozadi (u yerda individual tarifda shifokor avtomatik yaratiladi).
  const canBook = (userRole === UserRole.CLINIC_ADMIN || userRole === UserRole.RECEPTIONIST || userRole === UserRole.DOCTOR)
    && !!clinicId && perms.can('calendar', 'appts', 'create') && doctors.length > 0;
  // Bemor ro'yxatda bo'lmasa (shifokor faqat o'z bemorlarini ko'radi) — avval yuklanadi,
  // aks holda panel bemorsiz ochiladi. Masalan, shifokor kabinetidagi bemorni hamkasbiga yo'naltirganda.
  const openBooking = (opts?: BookingRequest) => {
    const id = opts?.patientId;
    if (id && !patientsRef.current.some(p => p.id === id)) {
      api.patients.getById(id)
        .then(p => { setPatients(prev => (prev.some(x => x.id === p.id) ? prev : [p, ...prev])); })
        .catch(() => { /* topilmasa panel bemorsiz ochiladi */ })
        .finally(() => setBookingFor(opts || {}));
      return;
    }
    setBookingFor(opts || {});
  };
  // Bildirishnoma qatori bosiladigan bo'ladimi — shu rolga ochiq bo'limlar
  const allowedModuleIds = useMemo(() => visibleNavigation.map(n => n.id), [visibleNavigation]);

  // Telefon raqami bemor bo'limi yopiq bo'lsa ham (bosh sahifa, kalendar) shu sozlamaga bo'ysunadi
  const showPatientPhoneForRole = perms.owner || perms.perms?.patients?.sp.phone === true;
  // Ko'rish doirasi: shifokor faqat o'z qabullarini ko'radimi yoki klinikadagi hammasini.
  // Bemorlar ro'yxatini backend o'zi filtrlaydi, kalendar va bosh sahifa esa
  // to'liq ro'yxatni oladi — shuning uchun ularga bu bayroq uzatiladi.
  const seeAllPatientsForRole = perms.scopeAll();
  // O'quv markazi (Qo'llanma): kod faqat tugma birinchi bosilganda yuklanadi
  const [GuideCenter, setGuideCenter] = useState<React.ComponentType<GuideCenterProps> | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  // Tugmadagi "yangi" nuqtasi — O'quv markazi bir marta ochilguncha
  const [guideSeen, setGuideSeen] = useState(() => {
    try { return localStorage.getItem('denta_guide_seen_v1') === '1'; } catch { return true; }
  });
  const navKey = allowedModuleIds.join(',');
  const canPayForRole = canTakePaymentForRole && (userRole !== UserRole.RECEPTIONIST || showFinanceForRole);
  const guideCtx = useMemo<GuideContext>(() => ({
    role: userRole === UserRole.DOCTOR ? 'doctor' : userRole === UserRole.RECEPTIONIST ? 'receptionist' : 'admin',
    perms,
    nav: navKey ? navKey.split(',') : [],
    canBook,
    canPay: canPayForRole,
    userKey: `${clinicId}:${userRole}:${doctorId || userName}`,
  }), [userRole, perms, navKey, canBook, canPayForRole, clinicId, doctorId, userName]);
  // "Ishni boshlash" (klinika rahbariga): sonlar butun klinika bo'yicha va faqat ma'lumot yuklangach —
  // kirishdan keyingi birinchi chizishda ro'yxatlar hali bo'sh, ishlab turgan klinika "yangi" ko'rinardi.
  // Amallar ref orqali: navigate va openBooking har chizishda yangilanadi, setup esa o'zgarmasin.
  const setupLoaded = !!clinicId && loadedClinicId === clinicId;
  const soloDoctor = currentClinic?.planId === 'individual';
  const setupGo = useRef({ to: (_path: string) => { /* pastda */ }, book: () => { /* pastda */ } });
  setupGo.current = {
    to: path => navigate(path),
    book: () => (canBook ? openBooking() : navigate('/calendar')),
  };
  const servicesCount = services.length, doctorsCount = doctors.length, patientsCount = patients.length, appointmentsCount = appointments.length;
  const guideSetup = useMemo<SetupInfo | undefined>(() => (
    userRole === UserRole.CLINIC_ADMIN && setupLoaded ? {
      clinicId,
      counts: { services: servicesCount, doctors: doctorsCount, patients: patientsCount, appointments: appointmentsCount },
      actions: {
        services: () => setupGo.current.to('/settings?tab=services'),
        // Yakka shifokor tarifida shifokor profili birinchi qabulda o'zi ochiladi
        doctors: soloDoctor ? undefined : () => setupGo.current.to('/doctors'),
        patient: () => setupGo.current.to('/patients'),
        appointment: () => setupGo.current.book(),
        sms: () => setupGo.current.to('/settings?tab=messaging'),
      },
    } : undefined
  ), [userRole, setupLoaded, clinicId, soloDoctor, servicesCount, doctorsCount, patientsCount, appointmentsCount]);
  const isNewClinic = !!guideSetup && (servicesCount === 0 || (!soloDoctor && doctorsCount === 0) || patientsCount === 0 || appointmentsCount === 0);
  /** Tugma yonidagi bir martalik eslatma */
  const [guideNudge, setGuideNudge] = useState(false);
  const markGuideSeen = () => {
    setGuideNudge(false);
    if (!guideSeen) {
      setGuideSeen(true);
      try { localStorage.setItem('denta_guide_seen_v1', '1'); } catch { /* shaxsiy rejim */ }
    }
  };
  // Havola orqali ochilganda (?guide=task-payment) O'quv markazi shu qo'llanmani darhol boshlaydi.
  // n — har bir havola uchun yangi: markaz ochiq tursa ham qo'llanma qaytadan boshlanadi.
  const [guideStart, setGuideStart] = useState<{ id: string; n: number } | null>(null);
  const openGuideCenter = (startId?: string) => {
    setGuideStart(startId ? { id: startId, n: Date.now() } : null);
    setIsSidebarOpen(false);
    setGuideNudge(false);
    if (!guideSeen) {
      setGuideSeen(true);
      try { localStorage.setItem('denta_guide_seen_v1', '1'); } catch { /* shaxsiy rejim */ }
    }
    if (GuideCenter) { setGuideOpen(true); return; }
    // Yangi versiya chiqqach eski bo'lak topilmasa — sahifa yangilanadi, keyingi bosishda ochiladi
    import('./components/guide/GuideCenter').then(
      m => { setGuideCenter(() => m.default); setGuideOpen(true); },
      () => window.location.reload(),
    );
  };
  // Tugmalar uchun: bosish hodisasi qo'llanma nomi o'rniga o'tib ketmasin
  const openTour = () => openGuideCenter();
  // Qo'llanma hali ochilmagan bo'lsa: yangi klinika rahbariga O'quv markazi o'zi ochiladi (tepada
  // "Ishni boshlash"), qolganlarga tugma yonida eslatma chiqadi. Ikkalasi ham bir marta.
  useEffect(() => {
    if (guideSeen || !setupLoaded || !isStaffRole) return;
    const timer = window.setTimeout(() => (isNewClinic ? openTour() : setGuideNudge(true)), isNewClinic ? 700 : 1500);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guideSeen, setupLoaded, isStaffRole, isNewClinic]);

  // Qo'llanmani havola orqali ochish — yordam boti `/?guide=task-payment` kabi havola yuboradi.
  // 1) Nomi eslab qolinadi va manzildan olib tashlanadi. Tizimga kirilmagan bo'lsa — kirish
  //    sahifasi ochiladi (landing emas), qo'llanma esa kirgandan keyin boshlanadi.
  const [guideLinkTick, setGuideLinkTick] = useState(0);
  useEffect(() => {
    if (!authChecked) return;
    const linked = readGuideParam(location.search);
    if (linked === null) return;
    // Reklama formasi sahifalari ilovaning o'zi emas
    if (location.pathname.replace(/\/+$/, '') in AD_LEAD_PATHS) return;
    stashPendingGuide(linked);
    setGuideLinkTick(n => n + 1);
    navigate(
      isAuthenticated
        ? { pathname: location.pathname, search: stripGuideParam(location.search), hash: location.hash }
        : { pathname: '/login' },
      { replace: true },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authChecked, isAuthenticated, location.pathname, location.search]);
  // 2) Ma'lumot yuklangach (menyu va ruxsatlar ma'lum bo'lgach) O'quv markazi ochiladi:
  //    qo'llanma shu xodimga ochiq bo'lsa — boshlanadi, aks holda markazning o'zi.
  useEffect(() => {
    if (!isAuthenticated || isLoading || error) return;
    // SUPER_ADMIN va sotuvchida O'quv markazi yo'q — kutib turgan havola tashlab yuboriladi
    if (!isStaffRole) { takePendingGuide(); return; }
    if (!setupLoaded) return;
    const pending = takePendingGuide();
    if (pending === null || isSubscriptionBlocked) return;
    openGuideCenter(pending || undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, isLoading, error, isStaffRole, setupLoaded, guideLinkTick]);

  // "Yordam" bosilganda kutib qolinmasin: yordam boti bor-yo'qligi oldindan so'raladi
  useEffect(() => {
    if (isAuthenticated && isStaffRole) void getSupportInfo();
  }, [isAuthenticated, isStaffRole]);

  // "Parolni almashtirish" — klinika xodimlarining hammasiga; demo'da haqiqiy hisob yo'q.
  // Kompyuterda: ism yozilgan doiracha bosilganda chiqadigan kichik menyudan (sarlavhada yangi
  // tugmaga joy yo'q), telefonda: ☰ menyusidan.
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const canChangePassword = useMemo(() => isAuthenticated && isStaffRole && !isDemoMode(), [isAuthenticated, isStaffRole, clinicId]);
  // Sarlavhadagi "Yordam" yozuvi: filial tanlagichi bor klinikada qator torroq, shuning uchun yozuv
  // faqat keng ekranda chiqadi, torroqda — belgining o'zi (qidiruv maydoni siqilib qolmasin)
  const helpLabelWide = branches.length > 0;

  // --- Main Render ---
  // Reklama formasi tizimga kirgan-kirmaganidan qat'i nazar ochiladi
  const adPage = AD_LEAD_PATHS[location.pathname.replace(/\/+$/, '') as keyof typeof AD_LEAD_PATHS];
  if (adPage) {
    return (
      <React.Suspense fallback={null}>
        <AdLeadPage plan={adPage.plan} lang={adPage.lang} />
      </React.Suspense>
    );
  }

  if (!isAuthenticated) {
    if (!authChecked) return null;
    return (
      <>
        <Routes>
          <Route
            path="/"
            element={
              <React.Suspense fallback={null}>
                <LandingPage />
              </React.Suspense>
            }
          />
          <Route path="/login" element={<SignIn onLogin={handleLogin} />} />
          <Route path="*" element={<SignIn onLogin={handleLogin} />} />
        </Routes>
        {/* Landingda pastda "ilovani o'rnatish" tugmasi mobil CTA paneli
            bilan ustma-ust tushadi — u faqat login sahifasida kerak. */}
        {location.pathname !== '/' && <InstallPWAButton />}
      </>
    );
  }


  // Loading Screen
  if (isLoading && !error) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="w-12 h-12 text-primary-600 dark:text-primary-400 animate-spin mx-auto mb-4" />
          <p className="text-lg font-medium text-gray-700 dark:text-gray-300">{t('common.loading')}</p>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-2">{t('common.pleaseWait')}</p>
        </div>
      </div>
    );
  }

  // Error Screen
  if (error) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white dark:bg-gray-800 rounded-lg shadow-lg p-8 text-center">
          <div className="w-16 h-16 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center mx-auto mb-4">
            <AlertTriangle className="w-8 h-8 text-red-600 dark:text-red-400" />
          </div>
          <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-2">{t('common.error')}</h2>
          <p className="text-gray-600 dark:text-gray-400 mb-6">{error}</p>
          <div className="space-y-3">
            <button
              onClick={retryLoadData}
              disabled={isLoading}
              className="w-full flex items-center justify-center gap-2 px-6 py-3 bg-primary-600 hover:bg-primary-700 disabled:bg-primary-400 text-white rounded-lg font-medium transition-colors"
            >
              <RefreshCw className={`w-5 h-5 ${isLoading ? 'animate-spin' : ''}`} />
              {isLoading ? t('common.loading') : t('common.retry')}
            </button>
            <button
              onClick={handleLogout}
              className="w-full px-6 py-3 bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-gray-900 dark:text-white rounded-lg font-medium transition-colors"
            >
              {t('common.logout')}
            </button>
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-6">
            Ma'lumotlaringiz xavfsiz. Bu faqat ulanish muammosi.
          </p>
        </div>
      </div>
    );
  }

  const pageLabel = t(getPageLabelKey(location.pathname));

  // Xodim profili sahifasi: uch xil rol uchun bitta komponent
  const renderStaffProfile = (kind: 'doctor' | 'receptionist' | 'labTech') => (
    <StaffProfile
      kind={kind}
      userRole={userRole}
      services={services}
      doctors={doctors}
      receptionists={receptionists}
      labTechnicians={labTechnicians}
      appointments={appointments}
      transactions={transactions}
      patients={patients}
      expenses={expenses}
      labOrders={labOrders}
      reviews={reviews}
      branches={branches}
      currentClinic={currentClinic}
      plans={plans}
      onAddDoctor={addDoctor}
      onUpdateDoctor={updateDoctor}
      onDeleteDoctor={deleteDoctor}
      onAddReceptionist={addReceptionist}
      onUpdateReceptionist={updateReceptionist}
      onDeleteReceptionist={deleteReceptionist}
      onAddLabTechnician={addLabTechnician}
      onUpdateLabTechnician={updateLabTechnician}
      onDeleteLabTechnician={deleteLabTechnician}
      onPatientClick={handlePatientClick}
    />
  );

  return (
    <PermissionsProvider value={perms}>
    <div className="isolate min-h-screen bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100 font-sans transition-colors duration-200">
      {/* Qor kontent ORQASIDA (-z-10 + isolate): jadval va formalar ustiga tushmaydi. Telefonda yo'q — batareya */}
      {snowOn && <Snowfall color={isDarkMode ? '255,255,255' : '125,176,250'} flakes={50} className="-z-10 hidden lg:block" />}
      <ToastContainer toasts={toasts} removeToast={removeToast} />
      {/* Kalendarda pastki o'ng burchakdagi qabullarni to'sib qo'ymasin */}
      {!onCalendarPage && <InstallPWAButton />}

      {/* Mobile Header (Hidden on Desktop) */}
      <div className="lg:hidden flex items-center justify-between p-4 bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 sticky top-0 z-30">
        <Logo size="md" />
        {/* Mobilda ham AI kerak — sarlavha (lg:block) bu yerda ko'rinmaydi,
            Boshqaruv panelidagi tab esa olib tashlandi. Bunisiz telefondan
            ishlaydigan shifokor AI ga umuman kira olmasdi. */}
        <div className="flex items-center gap-2">
          {isStaffRole && (
            <button
              type="button"
              onClick={openTour}
              data-tour="tour"
              title={t('tour.buttonHint')}
              aria-label={t('tour.button')}
              className="relative p-2 rounded-xl border border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 active:scale-95 transition-transform"
            >
              <GraduationCap className="w-4 h-4" />
              {!guideSeen && <GuideDot />}
            </button>
          )}
          {isStaffRole && guideNudge && <GuideNudge mobile onOpen={openTour} onClose={markGuideSeen} />}
          {/* Yordam. Tor telefonda bu qatorga sig'maydi (sarlavha ekrandan chiqib ketardi) —
              u yerda ☰ menyusidagi "Yordam" qatori ishlatiladi */}
          {isStaffRole && (
            <button
              type="button"
              onClick={() => { void openSupport(); }}
              data-support="header-mobile"
              title={t('auto.Yordam')}
              aria-label={t('auto.Yordam')}
              className="hidden min-[440px]:block p-2 rounded-xl border border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 active:scale-95 transition-transform"
            >
              <LifeBuoy className="w-4 h-4" />
            </button>
          )}
          <button
            onClick={() => { setAiAutoVoice(false); setAiOpen(true); }}
            aria-label="DentaAI"
            data-tour="ai"
            className="flex items-center gap-1.5 pl-2 pr-3 py-1.5 rounded-xl
                       text-white font-bold text-[12.5px] tracking-wide
                       bg-gradient-to-br from-violet-500 to-indigo-600 shadow-sm active:scale-95 transition-transform"
          >
            <Sparkles className="w-3.5 h-3.5 opacity-90" />
            DentaAI
          </button>
          {/* Telefondan ishlaydigan shifokor/resepshn ham qo'ng'iroqni ko'rsin */}
          {isStaffRole && <NotificationBell allowedModules={allowedModuleIds} />}
          <button onClick={() => setIsSidebarOpen(!isSidebarOpen)} data-tour="menu" className="p-2 text-gray-600 dark:text-gray-300">
            {isSidebarOpen ? <X /> : <Menu />}
          </button>
        </div>
      </div>

      {/* Mobile Sidebar Drawer (Hidden on Desktop) */}
      <aside className={`lg:hidden fixed inset-y-0 left-0 z-50 w-64 bg-white dark:bg-gray-800 border-r border-gray-200 dark:border-gray-700 transform transition-transform duration-300 ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex flex-col h-full pb-16">
          <div className="h-16 flex items-center px-6 border-b border-gray-200 dark:border-gray-700">
            <Logo size="md" />
            <button onClick={() => setIsSidebarOpen(false)} className="ml-auto p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg">
              <X className="w-5 h-5" />
            </button>
          </div>

          {userRole !== UserRole.SUPER_ADMIN && userRole !== UserRole.SALES_AGENT && branches.length > 0 && (
            <div className="px-4 pt-4">
              <BranchSwitcher
                branches={branches}
                activeBranchId={activeBranchId}
                onChange={setActiveBranchId}
                locked={lockedBranchId !== null}
                variant="sidebar"
              />
            </div>
          )}

          <nav className="flex-1 px-4 py-6 space-y-1 overflow-y-auto">
            {visibleNavigation.map((item) => {
              // Superadmin/sotuvchi bo'limlari `?tab=` li havola. Ilgari bu yerda
              // `/${item.id}` yasalardi: telefonda "Lidlar" /leads ga, u esa
              // mavjud bo'lmagani uchun standart "Klinikalar" bo'limiga otardi.
              const to = (item as any).to || (item.id === 'dashboard' ? '/' : `/${item.id}`);
              const tabOf = (item as any).to
                ? new URLSearchParams(String((item as any).to).split('?')[1] || '').get('tab')
                : null;
              const tabActive = tabOf !== null
                && (new URLSearchParams(location.search).get('tab') || defaultAdminTab) === tabOf;
              return (
                <NavLink
                  key={item.id}
                  data-tour={`nav-${item.id}`}
                  to={to}
                  end={item.id === 'dashboard'}
                  onClick={() => setIsSidebarOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center w-full px-3 py-2.5 text-sm font-medium rounded-lg transition-colors group ${(tabOf !== null ? tabActive : isActive) || (item.id === 'patients' && location.pathname.startsWith('/patients'))
                      ? 'bg-primary-50 text-primary-700 dark:bg-primary-900/40 dark:text-primary-300'
                      : 'text-gray-700 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700/50'
                    }`
                  }
                >
                  <item.icon className={`w-5 h-5 mr-3 ${(tabOf !== null ? tabActive : location.pathname === to) || (item.id === 'patients' && location.pathname.startsWith('/patients'))
                    ? 'text-primary dark:text-primary-400'
                    : 'text-gray-400 group-hover:text-gray-500'
                    }`} />
                  {t(item.labelKey as any)}
                </NavLink>
              );
            })}
          </nav>

          <div className="p-4 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center overflow-hidden flex-1 mr-2">
                <div className={`w-8 h-8 rounded-full flex-shrink-0 flex items-center justify-center text-white font-bold text-xs uppercase ${userRole === UserRole.SUPER_ADMIN ? 'bg-purple-600' : 'bg-primary'}`}>
                  {userName ? userName.slice(0, 2) : 'A'}
                </div>
                <div className="ml-3 truncate">
                  <p className="text-sm font-medium text-gray-900 dark:text-white truncate" title={userName}>{userName}</p>
                  <p className="text-xs text-gray-500 capitalize">{userRole === UserRole.SUPER_ADMIN ? 'SaaS Owner' : userRole === UserRole.CLINIC_ADMIN ? 'Administrator' : userRole === UserRole.RECEPTIONIST ? 'Resepshn' : userRole === UserRole.SALES_AGENT ? 'Sotuvchi' : 'Shifokor'}</p>
                </div>
              </div>
              <button onClick={handleLogout} className="text-gray-400 hover:text-red-500 flex-shrink-0" title={t('auto.Chiqish')}>
                <LogOut className="w-5 h-5" />
              </button>
            </div>
            {/* Yordam va parol — telefonda shu yerda (sarlavhada joy yo'q) */}
            {isStaffRole && (
              <div className="mb-3 -mx-1">
                <button
                  type="button"
                  onClick={() => { setIsSidebarOpen(false); void openSupport(); }}
                  data-support="drawer"
                  className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700/50"
                >
                  <LifeBuoy className="w-4 h-4 text-gray-400" />
                  {t('auto.Yordam')}
                </button>
                {canChangePassword && (
                  <button
                    type="button"
                    onClick={() => { setIsSidebarOpen(false); setPasswordOpen(true); }}
                    data-password="open-mobile"
                    className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700/50"
                  >
                    <KeyRound className="w-4 h-4 text-gray-400" />
                    {t('auto.Parolni almashtirish')}
                  </button>
                )}
              </div>
            )}
            {/* Language Toggle */}
            <div className="flex items-center bg-gray-200/70 dark:bg-gray-700/60 rounded-full p-0.5 gap-0.5 border border-gray-200 dark:border-gray-600">
              {(['uz', 'ru'] as const).map((lang) => (
                <button
                  key={lang}
                  onClick={() => setLanguage(lang)}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-full text-xs font-semibold transition-all duration-200 ${language === lang
                      ? 'bg-white dark:bg-gray-800 text-gray-900 dark:text-white shadow-sm'
                      : 'text-gray-500 dark:text-gray-400'
                    }`}
                >
                  <img
                    src={lang === 'uz' ? 'https://flagcdn.com/w40/uz.png' : 'https://flagcdn.com/w40/ru.png'}
                    alt={lang}
                    className="w-4 h-3 rounded-[2px] object-cover"
                  />
                  <span className="uppercase tracking-wide">{lang}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </aside>

      {/* Desktop Top Navbar (Hidden on Mobile) */}
      <header className="hidden lg:block fixed top-0 inset-x-0 z-40 bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 shadow-sm transition-colors duration-200">
        {/* Center container for alignment with main content */}
        <div className="w-full px-4 sm:px-6 lg:px-10 xl:px-14">
          {/* Top Row: Logo, Search, Actions */}
          <div className="flex items-center gap-4 xl:gap-6 h-16">
            {/* Chap: logotip va filial. "Qaysi filialdaman" — bu savol
                qidiruvdan oldin javob topishi kerak, shuning uchun chap
                burchakda, brauzerning manzil satri kabi. */}
            <div className="flex items-center gap-3 shrink-0">
              <Logo size="lg" />

              {clinicId === 'demo-clinic-1' && (
                <span className="px-2 py-1 text-xs font-bold bg-primary-100 dark:bg-primary-900/40 text-primary dark:text-primary-400 rounded-full border border-primary-200 dark:border-primary-800">
                  {t('auto.DEMO REJIM')}
                </span>
              )}

              {/* Filial tanlagichi — filiallar bo'lsagina ko'rinadi */}
              {userRole !== UserRole.SUPER_ADMIN && userRole !== UserRole.SALES_AGENT && (
                <BranchSwitcher
                  branches={branches}
                  activeBranchId={activeBranchId}
                  onChange={setActiveBranchId}
                  locked={lockedBranchId !== null}
                />
              )}
            </div>

            {/* O'rta: qidiruv. Qolgan bo'sh joyni o'zi egallaydi, ya'ni oyna
                torayganda birinchi bo'lib SHU kichrayadi. Ilgari kengligi
                qat'iy (w-80) edi va filial tanlagichi qo'shilgach qatorni
                to'ldirib yuborgandi: sana ikki qatorga sinib, bo'limlar
                qatori gorizontal siljib qolgandi. */}
            <div className="flex-1 min-w-0 flex justify-center">
              <div className="relative group w-full max-w-[440px]" data-tour="search">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 group-focus-within:text-primary-500 transition-colors" />
                <input
                  type="text"
                  autoComplete="off"
                  placeholder={t('header.search')}
                  value={searchBarTerm}
                  onChange={(e) => setSearchBarTerm(e.target.value)}
                  onFocus={() => setIsSearchFocused(true)}
                  className="pl-11 pr-5 py-2.5 w-full bg-gray-100 dark:bg-gray-900/60 border border-transparent rounded-full text-sm text-gray-900 dark:text-white focus:bg-white dark:focus:bg-gray-900 focus:border-primary-200 dark:focus:border-primary-900 focus:ring-4 focus:ring-primary-500/10 placeholder-gray-400 dark:placeholder-gray-500 transition-all outline-none"
                />

                {/* Search Results Dropdown */}
                {isSearchFocused && searchBarTerm.length >= 2 && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setIsSearchFocused(false)}></div>
                    <div className="absolute top-full left-0 mt-2 w-full min-w-[320px] bg-white/90 dark:bg-gray-800/90 backdrop-blur-xl rounded-2xl shadow-2xl border border-white/20 dark:border-gray-700/50 overflow-hidden z-50 animate-in fade-in slide-in-from-top-2 duration-300">
                      {searchResults.patients.length === 0 && searchResults.doctors.length === 0 ? (
                        <div className="p-8 text-center">
                          <div className="w-12 h-12 bg-gray-50 dark:bg-gray-700/50 rounded-full flex items-center justify-center mx-auto mb-3">
                            <Search className="w-5 h-5 text-gray-400" />
                          </div>
                          <p className="text-sm font-medium text-gray-900 dark:text-white">Natija topilmadi</p>
                          <p className="text-xs text-gray-500 mt-1">Boshqa so'z bilan urinib ko'ring</p>
                        </div>
                      ) : (
                        <div className="max-h-[420px] overflow-y-auto no-scrollbar py-2">
                          {searchResults.patients.length > 0 && (
                            <div className="px-2 mb-2">
                              <div className="px-3 py-2 flex items-center gap-2 text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                                <Users className="w-3 h-3" />
                                Bemorlar
                              </div>
                              {searchResults.patients.map(p => (
                                <button
                                  key={p.id}
                                  onClick={() => {
                                    navigate(`/patients/${p.id}`);
                                    setSearchBarTerm('');
                                    setIsSearchFocused(false);
                                  }}
                                  className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-primary/5 dark:hover:bg-primary-400/10 group transition-all text-left"
                                >
                                  <div className="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center text-primary-600 dark:text-primary-400 font-bold text-xs shrink-0 group-hover:scale-110 transition-transform">
                                    {p.firstName[0]}{p.lastName[0]}
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                                      {p.firstName} {p.lastName}
                                    </p>
                                    <p className="text-[11px] text-gray-500 truncate">{p.phone}</p>
                                  </div>
                                </button>
                              ))}
                            </div>
                          )}

                          {searchResults.doctors.length > 0 && (
                            <div className="px-2 border-t border-gray-100 dark:border-gray-700/50 pt-2">
                              <div className="px-3 py-2 flex items-center gap-2 text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                                <Activity className="w-3 h-3" />
                                Shifokorlar
                              </div>
                              {searchResults.doctors.map(d => (
                                <button
                                  key={d.id}
                                  onClick={() => {
                                    navigate(`/doctors/${d.id}`);
                                    setSearchBarTerm('');
                                    setIsSearchFocused(false);
                                  }}
                                  className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-primary/5 dark:hover:bg-primary-400/10 group transition-all text-left"
                                >
                                  <div className="w-9 h-9 rounded-lg bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center text-emerald-600 dark:text-emerald-400 font-bold text-xs shrink-0 group-hover:scale-110 transition-transform">
                                    {d.firstName[0]}{d.lastName[0]}
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                                      Dr. {d.firstName} {d.lastName}
                                    </p>
                                    <p className="text-[11px] text-gray-500 truncate">{d.specialty}</p>
                                  </div>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                      <div className="p-3 bg-gray-50 dark:bg-gray-800/80 border-t border-gray-100 dark:border-gray-700/50 text-center">
                        <p className="text-[10px] text-gray-400 font-medium">Barcha natijalarni ko'rish uchun "Enter" ni bosing</p>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 xl:gap-3 shrink-0">
              {/* Qo'llanma — DentaAI oldida: joriy sahifani qadamma-qadam ko'rsatadi */}
              {isStaffRole && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={openTour}
                    data-tour="tour"
                    title={t('tour.buttonHint')}
                    aria-label={t('tour.button')}
                    className="relative flex items-center gap-2 px-2.5 xl:pr-3.5 py-1.5 rounded-xl border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-200 text-[13px] font-bold hover:bg-gray-50 dark:hover:bg-gray-700 active:scale-[0.97] transition-all"
                  >
                    <GraduationCap className="w-4 h-4" />
                    <span className="hidden xl:inline">{t('tour.button')}</span>
                    {!guideSeen && <GuideDot />}
                  </button>
                  {guideNudge && <GuideNudge onOpen={openTour} onClose={markGuideSeen} />}
                </div>
              )}
              {/* Yordam — Telegram'dagi yordam boti (bot yoqilmagan bo'lsa — menejer) */}
              {isStaffRole && (
                <button
                  type="button"
                  onClick={() => { void openSupport(); }}
                  data-support="header"
                  title={t('auto.Yordam')}
                  aria-label={t('auto.Yordam')}
                  className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-200 text-[13px] font-bold hover:bg-gray-50 dark:hover:bg-gray-700 active:scale-[0.97] transition-all ${helpLabelWide ? 'min-[1700px]:pr-3.5' : 'xl:pr-3.5'}`}
                >
                  <LifeBuoy className="w-4 h-4" />
                  <span className={helpLabelWide ? 'hidden min-[1700px]:inline' : 'hidden xl:inline'}>{t('auto.Yordam')}</span>
                </button>
              )}
              {/* DentaAI — sarlavhadagi doimiy kirish nuqtasi.
                  Sana yonida turibdi: ko'z bu joyni har doim ko'radi,
                  lekin u asosiy harakat tugmalari bilan raqobatlashmaydi. */}
              <button
                onClick={() => { setAiAutoVoice(false); setAiOpen(true); }}
                title={t('auto.DentaAI — Ctrl+Shift+Space yoki F2 (ovoz bilan)')}
                aria-label="DentaAI"
                data-tour="ai"
                className="group relative flex items-center gap-2 px-2.5 xl:pr-3.5 py-1.5 rounded-xl
                           text-white font-bold text-[13px] tracking-wide
                           bg-gradient-to-br from-violet-500 to-indigo-600
                           shadow-sm hover:shadow-md hover:from-violet-500 hover:to-indigo-500
                           active:scale-[0.97] transition-all"
              >
                <Sparkles className="w-4 h-4 opacity-90 group-hover:rotate-12 transition-transform" />
                <span className="hidden xl:inline">DentaAI</span>
              </button>

              {/* Sana faqat keng ekranda: u ma'lumot emas, bezak — tor
                  oynada qidiruv joyini yeyishiga arzimaydi. */}
              <span className="hidden 2xl:block text-sm font-medium text-gray-500 dark:text-gray-400 whitespace-nowrap">
                {formatHeaderDate(language)}
              </span>
              <div className="hidden 2xl:block h-6 w-px bg-gray-200 dark:bg-gray-700"></div>
              {isSnowSeason() && (
                <button
                  onClick={toggleSnow}
                  aria-pressed={snowOn}
                  aria-label={t(snowOn ? 'snow.off' : 'snow.on')}
                  title={t(snowOn ? 'snow.off' : 'snow.on')}
                  className={`p-2 rounded-full transition-colors hover:bg-gray-100 dark:hover:bg-gray-700 ${snowOn ? 'text-sky-500 dark:text-sky-300' : 'text-gray-400'}`}
                >
                  <Snowflake className="w-5 h-5" />
                </button>
              )}
              <button
                onClick={() => setIsDarkMode(!isDarkMode)}
                className="p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full transition-colors"
              >
                {isDarkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
              </button>

              {/* Bildirishnomalar — til tanlagichidan oldin. Xodim kunda
                  o'nlab marta qaraydigan narsa, shuning uchun ko'z odatlangan
                  joyda (o'ng burchakda, profil yonida) turadi. */}
              {isStaffRole && <NotificationBell allowedModules={allowedModuleIds} />}

              {/* Language Switcher - Pill Toggle */}
              <div data-tour="lang" className="flex items-center bg-gray-100 dark:bg-gray-700/60 rounded-full p-0.5 gap-0.5 border border-gray-200 dark:border-gray-600">
                {(['uz', 'ru'] as const).map((lang) => (
                  <button
                    key={lang}
                    onClick={() => setLanguage(lang)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all duration-200 ${language === lang
                        ? 'bg-white dark:bg-gray-800 text-gray-900 dark:text-white shadow-sm'
                        : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                      }`}
                  >
                    <img
                      src={lang === 'uz' ? 'https://flagcdn.com/w40/uz.png' : 'https://flagcdn.com/w40/ru.png'}
                      alt={lang}
                      className="w-4 h-3 rounded-[2px] object-cover"
                    />
                    <span className="uppercase tracking-wide">{lang}</span>
                  </button>
                ))}
              </div>

              {/* User Profile Info */}
              <div className="flex items-center gap-2 xl:gap-3 pl-2 xl:pl-4 border-l border-gray-200 dark:border-gray-700">
                {canChangePassword ? (
                  <div className="relative" onKeyDown={e => { if (e.key === 'Escape') setUserMenuOpen(false); }}>
                    {/* Doiracha — xodimning kichik menyusi: parolni almashtirish */}
                    <button
                      type="button"
                      onClick={() => setUserMenuOpen(open => !open)}
                      data-user-menu
                      aria-haspopup="menu"
                      aria-expanded={userMenuOpen}
                      title={t('auto.Parolni almashtirish')}
                      className="w-9 h-9 rounded-full flex items-center justify-center text-white font-bold text-sm uppercase shadow-sm bg-primary transition-shadow hover:ring-4 hover:ring-primary-500/20 focus:outline-none focus-visible:ring-4 focus-visible:ring-primary-500/30"
                    >
                      {userName ? userName.slice(0, 2) : 'A'}
                    </button>
                    {userMenuOpen && (
                      <>
                        <div className="fixed inset-0 z-40" onClick={() => setUserMenuOpen(false)}></div>
                        <div role="menu" className="absolute right-0 top-full mt-2 z-50 w-60 rounded-2xl border border-gray-200 bg-white p-1.5 shadow-xl animate-fade-in dark:border-gray-700 dark:bg-gray-800">
                          <p className="truncate px-3 pt-2 pb-1.5 text-sm font-semibold text-gray-900 dark:text-white" title={userName}>{userName}</p>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => { setUserMenuOpen(false); setPasswordOpen(true); }}
                            data-password="open"
                            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-700"
                          >
                            <KeyRound className="w-4 h-4 text-gray-400" />
                            {t('auto.Parolni almashtirish')}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ) : (
                  <div className={`w-9 h-9 rounded-full flex items-center justify-center text-white font-bold text-sm uppercase shadow-sm ${userRole === UserRole.SUPER_ADMIN ? 'bg-purple-600' : 'bg-primary'}`}>
                    {userName ? userName.slice(0, 2) : 'A'}
                  </div>
                )}
                <div className="hidden 2xl:flex flex-col">
                  <span className="text-sm font-semibold text-gray-900 dark:text-white leading-tight">{userName}</span>
                  <span className="text-xs text-gray-500 capitalize leading-tight">
                    {userRole === UserRole.SUPER_ADMIN ? t('roles.superAdmin') : userRole === UserRole.CLINIC_ADMIN ? t('roles.admin') : userRole === UserRole.RECEPTIONIST ? t('roles.receptionist') : userRole === UserRole.SALES_AGENT ? 'Sotuvchi' : t('roles.doctor')}
                  </span>
                </div>
                <button onClick={handleLogout} className="p-1.5 text-gray-400 hover:text-red-500 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors" title={t('common.logout')}>
                  <LogOut className="w-5 h-5" />
                </button>
              </div>

            </div>
          </div>
        </div>

        {/* Bottom Row: Navigation Links */}
        <div className="border-t border-gray-100 dark:border-gray-700/50 bg-gray-50/50 dark:bg-gray-800/80">
          <div className="w-full px-4 sm:px-6 lg:px-10 xl:px-14">
            {/* Bo'limlar qatori. Har bir bosqich brauzerda o'lchab tanlangan:
                yorliqlar orasidagi bo'sh joy oyna imkon bergancha kengayadi,
                lekin ruscha nomlar (eng uzuni) hech qachon kesilmaydi.
                1700px dan oraliq asl holiga yetadi, 1800px dan esa undan
                ham kengroq — keng ekranda bo'sh joy behuda turgandi.

                Shrift va ikonka faqat joy bor joyda kattalashadi: 1700px dan
                ikonka 18px, 1900px dan shrift 15px. Pastroqda ruscha qatorda
                atigi 12–56px zapas bor — 1px shrift ~60px qo'shadi va sig'maydi.
                Uni sig'dirish uchun oraliqni qisqartirish kerak bo'lardi, bu esa
                "yopishib turgan" holatni qaytarardi. */}
            <div data-tour="nav" className="h-12 flex items-center gap-0 min-[1520px]:gap-0.5 min-[1600px]:gap-1 min-[1700px]:gap-2 overflow-x-auto no-scrollbar">
              {visibleNavigation.map((item) => {
                const to = (item as any).to || (item.id === 'dashboard' ? '/' : `/${item.id}`);
                // `?tab=` li havolalarda NavLink faol holatni o'zi aniqlay
                // olmaydi — u faqat yo'lni solishtiradi, so'rov qatorini emas.
                const tabOf = (item as any).to
                  ? new URLSearchParams(String((item as any).to).split('?')[1] || '').get('tab')
                  : null;
                const tabActive = tabOf !== null
                  && (new URLSearchParams(location.search).get('tab') || defaultAdminTab) === tabOf;
                return (
                  <NavLink
                    key={item.id}
                    data-tour={`nav-${item.id}`}
                    to={to}
                    end={item.id === 'dashboard'}
                    className={({ isActive }) => {
                      const active = tabOf !== null ? tabActive
                        : isActive || (item.id === 'patients' && location.pathname.startsWith('/patients'));
                      return `relative flex items-center h-12 px-2.5 min-[1520px]:px-3 min-[1600px]:px-3.5 min-[1700px]:px-4 min-[1800px]:px-5 text-[13px] min-[1440px]:text-sm min-[1900px]:text-[15px] font-medium transition-colors whitespace-nowrap group ${active
                        ? 'text-primary dark:text-primary-400 bg-primary-50/60 dark:bg-primary-900/20'
                        : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-700'
                        }`
                    }}
                  >
                    {({ isActive }) => {
                      const active = tabOf !== null ? tabActive
                        : isActive || (item.id === 'patients' && location.pathname.startsWith('/patients'));
                      return (
                        <>
                          <item.icon className={`w-4 h-4 min-[1700px]:w-[18px] min-[1700px]:h-[18px] mr-1.5 min-[1520px]:mr-2 ${active ? 'text-primary dark:text-primary-400' : 'text-gray-400 group-hover:text-gray-500 dark:group-hover:text-gray-300'}`} />
                          {t(item.labelKey as any)}
                          {active && (
                            <span className="absolute bottom-0 left-0 w-full h-0.5 bg-primary dark:bg-primary-400 rounded-t-full"></span>
                          )}
                        </>
                      );
                    }}
                  </NavLink>
                );
              })}
            </div>
          </div>
        </div>
      </header>

      {/* DentaAI paneli. Sahifadan tashqarida turadi, shuning uchun qaysi
          bo'limda bo'lishingizdan qat'i nazar bir xil ishlaydi. */}
      <AiOverlay
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        userRole={userRole}
        autoVoice={aiAutoVoice}
      />

      {canBook && (
        <BookingPanel
          open={!!bookingFor}
          onClose={() => setBookingFor(null)}
          request={bookingFor}
          patients={scopedPatients}
          doctors={scopedDoctors}
          services={services}
          appointments={scopedAppointments}
          currentClinic={currentClinic}
          defaultDoctorId={userRole === UserRole.DOCTOR ? doctorId : undefined}
          showPhone={showPatientPhoneForRole}
          canAddPatient={perms.can('patients', 'card', 'create')}
          canMove={perms.can('calendar', 'appts', 'edit')}
          onAddPatient={addPatient}
          onAddAppointment={addAppointment}
          onUpdateAppointment={updateAppointment}
        />
      )}

      <main className="flex-1 lg:pt-28 min-h-screen flex flex-col items-center">
        {/* Kalendar ekranni to'liq egallaydi — tepa-past chekkasi ixchamroq */}
        <div className={`w-full px-4 sm:px-6 lg:px-10 xl:px-14 py-4 sm:py-6 flex-1 overflow-x-clip pb-24 ${onCalendarPage ? 'lg:py-4 lg:pb-4' : 'lg:py-8 lg:pb-8'}`}>
          {/* Sahifa sinsa — oq ekran emas, xabar chiqadi; menyu joyida qoladi */}
          <ErrorBoundary>
          <Routes>

            <>
              {/* Role-based default routes */}
              {userRole === UserRole.SUPER_ADMIN ? (
                <>
                  <Route path="/" element={<Navigate to="/admin" replace />} />
                  <Route path="/admin" element={
                    <SuperAdminDashboard
                      clinics={clinics}
                      plans={plans}
                      onAddClinic={addClinic}
                      onUpdateClinic={updateClinic}
                      onUpdatePlan={updatePlan}
                      onDeleteClinic={deleteClinic}
                    />
                  } />
                </>
              ) : userRole === UserRole.SALES_AGENT ? (
                <>
                  <Route path="/" element={<Navigate to="/sales" replace />} />
                  <Route path="/sales" element={
                    <SuperAdminDashboard
                      clinics={clinics}
                      plans={plans}
                      onAddClinic={addClinic}
                      onUpdateClinic={updateClinic}
                      onUpdatePlan={updatePlan}
                      onDeleteClinic={deleteClinic}
                      salesAgentMode={true}
                    />
                  } />
                </>
              ) : (
                <Route path="/" element={
                  <Dashboard
                    patients={scopedPatients}
                    appointments={scopedAppointments}
                    transactions={scopedTransactions}
                    reviews={reviews}
                    userRole={userRole}
                    doctorId={doctorId}
                    doctors={scopedDoctors}
                    leads={scopedLeads}
                    labOrders={labOrders}
                    services={services}
                    currentClinic={currentClinic}
                    clinicId={clinicId}
                    showFinance={showFinanceForRole}
                    canTakePayment={canTakePaymentForRole}
                    seeAllPatients={seeAllPatientsForRole}
                    onPatientClick={openPatientEnsured}
                    showPatientPhone={showPatientPhoneForRole}
                    onUpdateAppointment={updateAppointment}
                    onUpdateTransaction={updateTransaction}
                    onPayDebt={payDebt}
                    onUpdateLead={updateLead}
                    onAddPatient={addPatient}
                    onAddTransaction={addTransaction}
                    onAddAppointment={addAppointment}
                    onOpenBooking={canBook ? openBooking : undefined}
                    addToast={addToast}
                  />
                } />
              )}

              {canOpen('patients') && (
                <Route path="/patients" element={
                  <Patients
                    userRole={userRole}
                    patients={scopedPatients}
                    doctors={scopedDoctors}
                    appointments={scopedAppointments}
                    services={services}
                    transactions={scopedTransactions}
                    showPatientPhone={showPatientPhoneForRole}
                    onPatientClick={handlePatientClick}
                    onAddPatient={addPatient}
                    onDeletePatient={deletePatient}
                    onUpdatePatient={updatePatient}
                    currentClinic={currentClinic}
                    // Filialga bog'langan resepshn filialni o'zgartira olmaydi (server ham) — tanlovlar ko'rinmaydi
                    branches={lockedBranchId ? [] : branches}
                    activeBranchId={activeBranchId}
                  />
                } />
              )}

              {(userRole === UserRole.CLINIC_ADMIN || userRole === UserRole.RECEPTIONIST) && canOpen('leads') && (
                <Route path="/leads" element={
                  <Leads
                    leads={scopedLeads}
                    doctors={scopedDoctors}
                    categories={categories}
                    services={services}
                    currentClinic={currentClinic}
                    onAddLead={addLead}
                    onUpdateLead={updateLead}
                    onDeleteLead={deleteLead}
                    onConvertLead={convertLeadToPatient}
                  />
                } />
              )}

              {canOpen('patients') && (
                <Route path="/patients/:patientId" element={
                  <PatientDetails
                    patients={patients}
                    appointments={appointments}
                    transactions={transactions}
                    doctors={doctors}
                    services={services}
                    categories={categories}
                    currentClinic={currentClinic}
                    plans={plans}
                    userRole={userRole}
                    doctorId={doctorId}
                    showPatientPhone={showPatientPhoneForRole}
                    onBack={() => navigate('/patients')}
                    onUpdatePatient={updatePatient}
                    onAddTransaction={addTransaction}
                    onUpdateTransaction={updateTransaction}
                    onPayDebt={payDebt}
                    onDeleteTransaction={deleteTransaction}
                    onAddAppointment={addAppointment}
                    onUpdateAppointment={updateAppointment}
                  />
                } />
              )}

              {canOpen('calendar') && (
                <Route path="/calendar" element={
                  <Calendar
                    appointments={scopedAppointments}
                    patients={scopedPatients}
                    doctors={scopedDoctors}
                    services={services}
                    categories={categories}
                    onAddAppointment={addAppointment}
                    onUpdateAppointment={updateAppointment}
                    onDeleteAppointment={deleteAppointment}
                    onAddPatient={addPatient}
                    userRole={userRole}
                    doctorId={doctorId}
                    seeAllPatients={seeAllPatientsForRole}
                    currentClinic={currentClinic}
                    plans={plans}
                    onPatientClick={handlePatientClick}
                    showPatientPhone={showPatientPhoneForRole}
                  />
                } />
              )}

              {/* Eski manzil — zakladkalar buzilmasligi uchun yo'naltiriladi */}
              <Route path="/cashbook" element={<Navigate to="/finance" replace />} />

              {(userRole === UserRole.CLINIC_ADMIN || userRole === UserRole.RECEPTIONIST) && canOpen('finance') && (
                <Route path="/finance" element={
                  <FinanceHub
                    userRole={userRole}
                    transactions={scopedTransactions}
                    expenses={scopedExpenses}
                    appointments={scopedAppointments}
                    services={services}
                    patients={scopedPatients}
                    onPatientClick={handlePatientClick}
                    doctorId={doctorId}
                    clinicId={clinicId}
                    doctors={scopedDoctors}
                    receptionists={receptionists}
                    currentClinic={currentClinic}
                    labOrders={labOrders}
                    onAddTransaction={addTransaction}
                    onAddExpense={addExpense}
                    onUpdateExpense={updateExpense}
                    onDeleteExpense={deleteExpense}
                    closures={scopedCashClosures}
                    movements={scopedCashMovements}
                    onCloseDay={cashCloseBlocked ? undefined : closeCashDay}
                    onReopenDay={cashCloseBlocked ? undefined : reopenCashDay}
                    cashCloseHint={cashCloseBlocked ? t('cashbook.pickBranchToClose') : undefined}
                    onAddCashMovement={addCashMovement}
                    onDeleteCashMovement={deleteCashMovement}
                    onUpdateTransaction={updateTransaction}
                    onPayDebt={payDebt}
                    onDeleteTransaction={deleteTransaction}
                  />
                } />
              )}

              {canOpen('queue') && (
                <Route path="/queue" element={
                  <OnlineQueue
                    doctors={scopedDoctors}
                    patients={activePatients}
                    appointments={scopedAppointments}
                    clinicId={clinicId}
                    userRole={userRole}
                    currentClinic={currentClinic}
                    onOpenBooking={canBook ? openBooking : undefined}
                    onUpdateAppointment={updateAppointment}
                    onPatientClick={openPatientEnsured}
                  />
                } />
              )}

              {canOpen('lab') && (
                <Route path="/lab" element={
                  <LabOrders
                    clinicId={clinicId}
                    labTechnicians={labTechnicians}
                    labOrders={labOrders}
                    setLabOrders={setLabOrders}
                    doctors={doctors}
                    patients={patients.filter(p => p.status !== 'Archived')}
                    onExpensesChanged={refreshExpenses}
                    userRole={userRole}
                    notify={addToast}
                    defaultDoctorName={(() => {
                      if (userRole !== UserRole.DOCTOR) return undefined;
                      const d = doctors.find(x => x.id === doctorId);
                      return d ? `Dr. ${d.lastName} ${d.firstName}` : undefined;
                    })()}
                  />
                } />
              )}

              {(userRole === UserRole.CLINIC_ADMIN || userRole === UserRole.RECEPTIONIST) && (
                <>
                  {/* Xodimlar: ro'yxat (ilgari Sozlamalarda edi), statistika va ruxsatlar */}
                  {canOpen('doctors') && (
                    <Route path="/doctors" element={
                      <Staff
                        userRole={userRole}
                        doctors={doctors}
                        analyticsDoctors={scopedDoctors}
                        expenses={scopedExpenses}
                        labOrders={labOrders}
                        receptionists={receptionists}
                        labTechnicians={labTechnicians}
                        onAddDoctor={addDoctor}
                        onUpdateDoctor={updateDoctor}
                        onDeleteDoctor={deleteDoctor}
                        onAddReceptionist={addReceptionist}
                        onUpdateReceptionist={updateReceptionist}
                        onDeleteReceptionist={deleteReceptionist}
                        onAddLabTechnician={addLabTechnician}
                        onUpdateLabTechnician={updateLabTechnician}
                        onDeleteLabTechnician={deleteLabTechnician}
                        branches={branches}
                        currentClinic={currentClinic}
                        plans={plans}
                        appointments={scopedAppointments}
                        services={services}
                        transactions={scopedTransactions}
                        reviews={reviews}
                      />
                    } />
                  )}

                  {/* Xodim profili: shifokor, resepshn yoki texnik */}
                  {canOpen('doctors') && (
                    <>
                      <Route path="/doctors/receptionist/:staffId" element={renderStaffProfile('receptionist')} />
                      <Route path="/doctors/technician/:staffId" element={renderStaffProfile('labTech')} />
                      <Route path="/doctors/:staffId" element={renderStaffProfile('doctor')} />
                    </>
                  )}

                  {canOpen('inventory') && (
                    <Route path="/inventory" element={
                      <Inventory
                        items={inventoryItems}
                        userName={userName}
                        onAddItem={addInventoryItem}
                        onUpdateStock={updateInventoryStock}
                        onDeleteItem={deleteInventoryItem}
                      />
                    } />
                  )}

                  {canOpen('messages') && (
                    <Route path="/messages" element={
                      <MessagesManagement
                        clinicId={clinicId}
                        currentClinic={currentClinic}
                        doctors={doctors}
                        addToast={addToast}
                      />
                    } />
                  )}

                  {canOpen('settings') && (
                    <Route path="/settings" element={
                      <Settings
                        userRole={userRole}
                        services={services}
                        categories={categories}
                        doctors={doctors}
                        onAddService={addService}
                        onUpdateService={updateService}
                        onDeleteService={deleteService}
                        onAddCategory={addCategory}
                        onDeleteCategory={deleteCategory}
                        branches={branches}
                        patientCountByBranch={patients.reduce((acc, p) => {
                          const key = p.branchId || '';
                          acc[key] = (acc[key] || 0) + 1;
                          return acc;
                        }, {} as Record<string, number>)}
                        onAddBranch={addBranch}
                        onUpdateBranch={updateBranch}
                        onDeleteBranch={deleteBranch}
                        currentClinic={currentClinic}
                        plans={plans}
                      />
                    } />
                  )}
                </>
              )}

              {/* Fallback */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </>
          </Routes>
          </ErrorBoundary>
        </div>
      </main>

      <BottomNav
        userRole={userRole}
        items={visibleNavigation}
        isSidebarOpen={isSidebarOpen}
        setIsSidebarOpen={setIsSidebarOpen}
      />

      {isSidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-30 lg:hidden"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Subscription Block Modal */}
      <SubscriptionBlockModal isOpen={isSubscriptionBlocked} />

      {GuideCenter && guideOpen && (
        <GuideCenter
          key={guideStart ? guideStart.n : 'center'}
          ctx={guideCtx}
          setup={guideSetup}
          startId={guideStart?.id}
          onClose={() => setGuideOpen(false)}
        />
      )}

      {passwordOpen && (
        <ChangePasswordModal
          onClose={() => setPasswordOpen(false)}
          onChanged={() => { setPasswordOpen(false); addToast('success', t('auto.Parol almashtirildi')); }}
        />
      )}
    </div>
    </PermissionsProvider>
  );
};

/** "Qo'llanma" tugmasidagi miltillovchi nuqta: O'quv markazi hali ochilmagan */
const GuideDot: React.FC = () => (
  <span className="absolute -top-1 -right-1 flex h-3 w-3" aria-hidden="true">
    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary-400 opacity-75" />
    <span className="relative inline-flex h-3 w-3 rounded-full bg-primary-500 ring-2 ring-white dark:ring-gray-800" />
  </span>
);

/** "Qo'llanma" tugmasi yonidagi bir martalik eslatma (O'quv markazi hali ochilmagan xodimga) */
const GuideNudge: React.FC<{ mobile?: boolean; onOpen: () => void; onClose: () => void }> = ({ mobile, onOpen, onClose }) => {
  const { t } = useLanguage();
  return (
    <div
      role="status"
      className={`z-40 rounded-2xl bg-gray-900 p-4 text-left text-white shadow-2xl ring-1 ring-white/10 animate-fade-in dark:bg-gray-700 ${mobile
        ? 'fixed left-3 right-3 top-[76px]'
        : 'absolute right-0 top-full mt-3 w-[280px]'}`}
    >
      {!mobile && <span aria-hidden="true" className="absolute -top-1.5 right-7 h-3 w-3 rotate-45 bg-gray-900 dark:bg-gray-700" />}
      <p className="flex items-center gap-2 text-sm font-extrabold">
        <GraduationCap className="h-4 w-4 text-primary-300" /> {t('guide.nudge.title')}
      </p>
      <p className="mt-1 text-[13px] leading-snug text-white/75">{t('guide.nudge.body')}</p>
      <div className="mt-3 flex items-center gap-1.5">
        <button type="button" onClick={onOpen} className="h-8 rounded-lg bg-white px-3.5 text-xs font-extrabold text-gray-900 transition-colors hover:bg-primary-50">
          {t('guide.nudge.cta')}
        </button>
        <button type="button" onClick={onClose} className="h-8 rounded-lg px-2.5 text-xs font-bold text-white/70 transition-colors hover:bg-white/10 hover:text-white">
          {t('guide.close')}
        </button>
      </div>
    </div>
  );
};

const App: React.FC = () => {
  return (
    <LanguageProvider>
      {/* Sarlavha yoki ilovaning o'zi sinsa ham ekran bo'sh qolmaydi */}
      <ErrorBoundary fullScreen>
        <AppContent />
      </ErrorBoundary>
    </LanguageProvider>
  );
};

export default App;
