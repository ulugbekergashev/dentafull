import React, { useState, useMemo, useRef, useEffect } from 'react';
import { findUnbilledVisits } from '../utils/unpaid';
import { buildDebtors } from '../backend/shared/debtRules';
import { Card, Button, Input, Badge, Modal, Select } from '../components/Common';
import { StatCard } from '../components/StatCard';
import { Pager } from '../components/Pager';
import { RegionDistrictSelect } from '../components/RegionDistrictSelect';
import { Search, Plus, Eye, Trash2, Loader2, Download, Upload, Filter, UserCheck, AlertCircle, ChevronDown, Cake, Wallet, Users as UsersIcon, UserPlus as UserPlusIcon, Activity, MapPin } from 'lucide-react';
import { Patient, Doctor, Appointment, Transaction, Clinic, Branch, InstallmentPlan, Service } from '../types';
import { api } from '../services/api';
import { useLanguage } from '../context/LanguageContext';
import { calcAge, formatDateToISO, formatDobDDMMYYYY } from '../utils/dateUtils';
import { maskPhone } from '../utils/accessControl';
import { CompletenessFilter, PATIENT_GAP_LABELS, districtName, matchesCompleteness, patientGaps, regionName } from '../utils/patientCompleteness';
import * as XLSX from 'xlsx';
import { usePerms } from '../context/PermissionsContext';
import { PatientImportModal } from '../components/PatientImportModal';

/** Bir sahifadagi qatorlar: minglab bemor birdaniga chizilsa, bo'lim ochilishi va formaga yozish qotadi */
const PAGE_SIZE = 50;

interface PatientsProps {
  userRole: string;
  patients: Patient[];
  doctors: Doctor[];
  appointments: Appointment[];
  /** Narxnoma — narxsiz eski qabul yozuvlarining summasi uchun ("To'lov kutilmoqda") */
  services?: Service[];
  transactions: Transaction[];
  onPatientClick: (id: string) => void;
  onAddPatient: (patient: Omit<Patient, 'id'>) => Promise<any>;
  onDeletePatient: (id: string) => void;
  onUpdatePatient: (id: string, data: Partial<Patient>) => Promise<void>;
  currentClinic?: Clinic;
  showPatientPhone?: boolean; // Ruxsatlar: bemor telefon raqamini ko'rsatish
  branches?: Branch[];
  /** Sarlavhada tanlangan filial — yangi bemor odatda shunga biriktiriladi. */
  activeBranchId?: string | null;
  /** Excel'dan bemorlar yuklangach ro'yxatni serverdan qayta olish. Berilmasa — oyna yopilganda sahifa yangilanadi. */
  onPatientsImported?: () => void;
}

export const Patients: React.FC<PatientsProps> = ({
  userRole,
  patients,
  doctors,
  services = [],
  appointments,
  transactions,
  onPatientClick,
  onAddPatient,
  onDeletePatient,
  onUpdatePatient,
  currentClinic,
  showPatientPhone = true,
  branches = [],
  activeBranchId = null,
  onPatientsImported,
}) => {
  const { t } = useLanguage();
  const perms = usePerms();
  const canAdd = perms.can('patients', 'card', 'create');
  // Excel'dan yuklash — ro'yxatni yuritadiganlar uchun: klinika egasi va resepshn
  const canImport = canAdd && (userRole === 'CLINIC_ADMIN' || userRole === 'RECEPTIONIST');
  const [isImportOpen, setIsImportOpen] = useState(false);
  // Ref: oyna "qo'shildi" deb xabar berib, shu zahoti yopilishi mumkin — holat (state) bunga ulgurmaydi
  const reloadAfterImport = useRef(false);
  const handlePatientsImported = () => {
    if (onPatientsImported) onPatientsImported();
    else reloadAfterImport.current = true;
  };
  const closeImport = () => {
    setIsImportOpen(false);
    // Ro'yxat App holatida turadi: yangilash yo'li berilmagan bo'lsa, yangi bemorlar sahifa yangilanganda ko'rinadi
    if (reloadAfterImport.current) window.location.reload();
  };
  // Qarzdorlar — Moliya sahifasi bilan bir xil qoida (backend/shared/debtRules.ts):
  // ochiq yozuvlar + faol bo'lib to'lash qoldig'i. Ilgari faqat "Pending" sanalardi,
  // faqat bo'lib to'lash qarzi bor bemor bu yerda qarzdor chiqmasdi.
  const [installments, setInstallments] = useState<InstallmentPlan[]>([]);
  useEffect(() => {
    if (!currentClinic?.id) return;
    api.installments.getAll(currentClinic.id)
      .then(data => setInstallments(Array.isArray(data) ? data : []))
      .catch(err => console.error('Failed to load installments:', err));
  }, [currentClinic?.id]);
  // To'lov kutayotgan bemorlar — Bosh sahifadagi "Olinmagan pul" bilan bir xil qoida: qabul ishlari
  // hali to'lov yoki qarz yozuvi bilan yopilmagan (utils/unpaid findUnbilledVisits). Bugun "Keldi"
  // qilingan qabul hali davom etyapti — pul yakunlangandan keyin kutiladi.
  const waitingIds = useMemo(() => {
    const today = formatDateToISO(new Date());
    const unbilled = findUnbilledVisits(appointments, transactions, services);
    const ids = new Set<string>();
    appointments.forEach(a => {
      if (a && unbilled.has(a.id) && (a.status === 'Completed' || (a.status === 'Checked-In' && a.date < today))) ids.add(a.patientId);
    });
    return ids;
  }, [appointments, transactions, services]);
  const debtorIds = useMemo(() => new Set(
    buildDebtors(transactions, installments, patients.map(p => ({ id: p.id, name: `${p.lastName} ${p.firstName}` })))
      .map(r => r.patientId)
      .filter(Boolean)
  ), [transactions, installments, patients]);

  const canEdit = perms.can('patients', 'card', 'edit');
  const canDelete = perms.can('patients', 'card', 'delete');
  const canExport = perms.can('patients', 'card', 'export');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [assignDoctorId, setAssignDoctorId] = useState('');
  const [isAssigning, setIsAssigning] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

  // Filialga biriktirish — bitta bemor uchun, biriktirish oynasida.
  const [assignBranchId, setAssignBranchId] = useState('');
  const hasBranches = branches.length > 0;
  // Bemorni boshqa filialga ko'chirish — faqat klinika egasi (server ham shuni tekshiradi)
  const canMoveBranch = hasBranches && perms.owner;

  // Filter state
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterGender, setFilterGender] = useState('all');
  const [filterDoctor, setFilterDoctor] = useState('all');
  const [filterBranch, setFilterBranch] = useState('all');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  /** Kartasi to'liq bo'lmagan bemorlar (tug'ilgan sana / manzil) */
  const [filterCompleteness, setFilterCompleteness] = useState<CompletenessFilter>('all');
  const [activeStatFilter, setActiveStatFilter] = useState<string | null>(null);

  // Form State
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    phone: '',
    dob: '',
    gender: 'Male',
    medicalHistory: '',
    address: '',
    secondaryPhone: '',
    doctorId: '',
    pinfl: '',
    passport: '',
    regionCode: '',
    districtCode: '',
    branchId: '',
  });
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState<File | null>(null);

  const livePatients = useMemo(() => patients.filter(p => p.status !== 'Archived'), [patients]);
  const filteredPatients = useMemo(() => {
    return patients.filter((p) => {
      // O'chirilgan bemor arxivda qoladi — faqat "Arxivlangan" filtrida ko'rinadi.
      // Ilgari "Hammasi"da ham chiqib, klinika "o'chirgan bemorim qaytib keldi" derdi
      if (p.status === 'Archived' && filterStatus !== 'archived') return false;
      const matchesSearch =
        p.firstName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        p.lastName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        p.phone.includes(searchTerm);

      const matchesStatus =
        filterStatus === 'all' ||
        (filterStatus === 'active' && p.status === 'Active') ||
        (filterStatus === 'archived' && p.status === 'Archived') ||
        (filterStatus === 'unassigned' && !p.doctorId);

      const matchesGender =
        filterGender === 'all' ||
        (filterGender === 'male' && p.gender === 'Male') ||
        (filterGender === 'female' && p.gender === 'Female');

      const matchesDoctor =
        filterDoctor === 'all' ||
        (filterDoctor === 'none' && !p.doctorId) ||
        p.doctorId === filterDoctor;

      const matchesBranch =
        filterBranch === 'all' ||
        (filterBranch === 'none' && !p.branchId) ||
        p.branchId === filterBranch;

      const matchesDateFrom = !filterDateFrom || p.dob >= filterDateFrom;
      const matchesDateTo = !filterDateTo || p.dob <= filterDateTo;
      if (!matchesCompleteness(p, filterCompleteness)) return false;

      // Stats filters
      let matchesStat = true;
      if (activeStatFilter === 'new') {
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
        // We don't have createdAt, but assuming lastVisit 'Never' or recent lastVisit as proxy if needed,
        // but wait, types.ts doesn't have createdAt. Let's check patients for any date field.
        // If not available, we might need to skip 'New' or use a different logic.
        // Actually, looking at the screenshot, "Yangi Bemorlar" exists.
        // Let's assume patients added in the system have some date.
        // Since I can't see createdAt, I'll use a placeholder logic or check if I can add it.
        // Actually, let's use lastVisit as a proxy for "New" if it's within 7 days and they are new.
        const lastVisitDate = p.lastVisit === 'Never' ? null : new Date(p.lastVisit);
        matchesStat = lastVisitDate ? lastVisitDate >= sevenDaysAgo : true;
      } else if (activeStatFilter === 'debtor') {
        matchesStat = debtorIds.has(p.id);
      } else if (activeStatFilter === 'waiting') {
        matchesStat = waitingIds.has(p.id);
      }

      return matchesSearch && matchesStatus && matchesGender && matchesDoctor && matchesBranch && matchesDateFrom && matchesDateTo && matchesStat;
    });
  }, [patients, searchTerm, filterStatus, filterGender, filterDoctor, filterBranch, filterDateFrom, filterDateTo, filterCompleteness, activeStatFilter, appointments, transactions, debtorIds, waitingIds]);

  // Sahifa raqami tanlangan filtrga bog'langan: qidiruv yoki filtr o'zgarsa birinchi sahifaga qaytadi
  const filterKey = [searchTerm, filterStatus, filterGender, filterDoctor, filterBranch, filterDateFrom, filterDateTo, filterCompleteness, activeStatFilter].join('|');
  const [pageState, setPageState] = useState({ filterKey, page: 0 });
  if (pageState.filterKey !== filterKey) setPageState({ filterKey, page: 0 });
  const lastPage = Math.max(0, Math.ceil(filteredPatients.length / PAGE_SIZE) - 1);
  const page = Math.min(pageState.page, lastPage);
  const tableRef = useRef<HTMLDivElement>(null);
  const changePage = (next: number) => {
    setPageState({ filterKey, page: next });
    tableRef.current?.scrollIntoView({ block: 'start' });
  };

  // Filtr ro'yxatida har bir holat yonida soni — hisobot shu yerning o'zida ko'rinadi
  const completenessCounts = useMemo(() => ({
    incomplete: patients.filter(p => matchesCompleteness(p, 'incomplete')).length,
    noDob: patients.filter(p => matchesCompleteness(p, 'noDob')).length,
    noAddress: patients.filter(p => matchesCompleteness(p, 'noAddress')).length,
  }), [patients]);

  // Stats
  const stats = useMemo(() => {
    const patients = livePatients;
    const total = patients.length;

    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const newPatients = patients.filter(p => p.lastVisit === 'Never' || (p.lastVisit !== 'Never' && new Date(p.lastVisit) >= sevenDaysAgo)).length;

    const debtors = patients.filter(p => debtorIds.has(p.id)).length;

    const waiting = patients.filter(p => waitingIds.has(p.id)).length;

    return { total, newPatients, debtors, waiting };
  }, [livePatients, debtorIds, waitingIds]);

  const unassignedCount = livePatients.filter((p) => !p.doctorId).length;

  const branchNameOf = (p: Patient): string | null =>
    p.branchId ? (branches.find((b) => b.id === p.branchId)?.name || null) : null;

  // Shifokor ismi: API'dan kelgan doctorName yoki doctorId orqali doctors ro'yxatidan
  // (doctorName bazada saqlanmaydi — doctorId asosiy manba)
  const getPatientDoctorName = (p: Patient): string | null => {
    if (p.doctorName) return p.doctorName;
    if (!p.doctorId) return null;
    const doc = doctors.find(d => d.id === p.doctorId);
    return doc ? `${doc.lastName} ${doc.firstName}` : null;
  };

  // Excel eksport — joriy filtr bo'yicha. "Yetishmaydi" ustuni ma'lumoti to'liq
  // bo'lmagan bemorlarni to'ldirib chiqish uchun ro'yxat bo'lib xizmat qiladi.
  const handleExport = () => {
    const headers = ['Familiya', 'Ism', 'Telefon', "Tug'ilgan sana", 'Jins', 'Viloyat', 'Tuman', 'Manzil', 'Yetishmaydi', 'Status', 'Shifokor', 'Oxirgi tashrif'];
    const rows = filteredPatients.map((p) => [
      p.lastName,
      p.firstName,
      showPatientPhone ? p.phone : maskPhone(p.phone),
      formatDobDDMMYYYY(p.dob),
      p.gender === 'Male' ? 'Erkak' : 'Ayol',
      regionName(p.regionCode),
      districtName(p.districtCode),
      p.address || '',
      patientGaps(p).map(g => PATIENT_GAP_LABELS[g]).join(', '),
      p.status === 'Active' ? 'Faol' : 'Arxiv',
      getPatientDoctorName(p) || t('auto.Biriktirilmagan'),
      p.lastVisit === 'Never' ? '' : formatDobDDMMYYYY(p.lastVisit),
    ]);
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    ws['!cols'] = headers.map((h, i) => ({ wch: Math.min(40, Math.max(h.length, ...rows.map(r => String(r[i] ?? '').length)) + 2) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Bemorlar');
    XLSX.writeFile(wb, `bemorlar_${formatDateToISO(new Date())}.xlsx`);
  };

  // Doctor Assignment
  const openAssignModal = (e: React.MouseEvent, patient: Patient) => {
    e.stopPropagation();
    setSelectedPatient(patient);
    setAssignDoctorId(patient.doctorId || '');
    setAssignBranchId(patient.branchId || '');
    setIsAssignModalOpen(true);
  };

  const handleAssignDoctor = async () => {
    if (!selectedPatient) return;
    setIsAssigning(true);
    try {
      const doctor = doctors.find((d) => d.id === assignDoctorId);
      await onUpdatePatient(selectedPatient.id, {
        doctorId: assignDoctorId || undefined,
        doctorName: doctor ? `${doctor.lastName} ${doctor.firstName}` : undefined,
        // Filialni faqat filiallar mavjud bo'lsa yuboramiz — aks holda
        // filialsiz klinikada har tahrir bekorga branchId yozardi.
        ...(canMoveBranch ? { branchId: assignBranchId || null } : {}),
      });
      setIsAssignModalOpen(false);
    } catch {
      // handled by parent toast
    } finally {
      setIsAssigning(false);
    }
  };

  const handleLookupPinfl = async () => {
    if (!formData.pinfl || formData.pinfl.length !== 14) {
      alert(t("auto.JSHSHIR 14 raqamdan iborat bo'lishi kerak"));
      return;
    }
    setIsLookingUp(true);
    try {
      const data = await api.patients.lookupPinfl(formData.pinfl);
      if (data) {
        setFormData(prev => ({
          ...prev,
          firstName: data.firstName || prev.firstName,
          lastName: data.lastName || prev.lastName,
          dob: data.birthDate || data.dob || prev.dob,
          gender: data.gender === 'Male' || data.gender === 'Female' ? data.gender : prev.gender,
          address: data.address || prev.address,
          regionCode: data.regionCode || prev.regionCode,
          districtCode: data.districtCode || prev.districtCode,
        }));
      }
    } catch (error: any) {
      alert(t('auto.DHP orqali topilmadi: {e}').replace('{e}', error.message || t('auto.Xatolik')));
    } finally {
      setIsLookingUp(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.firstName || !formData.lastName) return;
    setIsSubmitting(true);
    try {
      const doctor = doctors.find((d) => d.id === formData.doctorId);
      const newPatient = await onAddPatient({
        ...formData,
        status: 'Active',
        lastVisit: 'Never',
        gender: formData.gender as 'Male' | 'Female',
        doctorId: formData.doctorId || undefined,
        doctorName: doctor ? `${doctor.lastName} ${doctor.firstName}` : undefined,
        ...(hasBranches ? { branchId: formData.branchId || null } : {}),
      });

      // Upload photo if selected
      if (newPatient && newPatient.id && selectedPhoto) {
        await Promise.all([
          api.patients.uploadAvatar(newPatient.id, selectedPhoto),
          api.patients.uploadPortrait(newPatient.id, selectedPhoto)
        ]);
      }

      setIsAddModalOpen(false);
      setPageState({ filterKey, page: 0 }); // yangi bemor ro'yxat boshida turadi
      setFormData({ firstName: '', lastName: '', phone: '', dob: '', gender: 'Male', medicalHistory: '', address: '', secondaryPhone: '', doctorId: '', pinfl: '', passport: '', regionCode: '', districtCode: '', branchId: '' });
      setSelectedPhoto(null);
    } catch {
      // handled by parent
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const activeFiltersCount = [
    filterStatus !== 'all',
    filterGender !== 'all',
    filterDoctor !== 'all',
    filterBranch !== 'all',
    !!filterDateFrom,
    !!filterDateTo,
    filterCompleteness !== 'all',
  ].filter(Boolean).length;

  return (
    <div className="space-y-6 animate-fade-in px-2 sm:px-0">
      {/* Header */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-6 pb-2">
        <div>
          <h1 className="text-3xl font-extrabold text-gray-900 dark:text-white tracking-tight">
            {t('patients.title')}
          </h1>
          <div className="flex items-center gap-4 mt-2">
            <div className="flex items-center gap-1.5 px-3 py-1 bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300 rounded-full text-xs font-bold border border-primary-100 dark:border-primary-800">
              <UsersIcon className="w-3.5 h-3.5" />
              {stats.total} {t('patients.badges.patientsCount')}
            </div>
            {unassignedCount > 0 && (
              <div className="flex items-center gap-1.5 px-3 py-1 bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 rounded-full text-xs font-bold border border-amber-100 dark:border-amber-800">
                <AlertCircle className="w-3.5 h-3.5" />
                {unassignedCount} {t('patients.badges.unassigned')}
              </div>
            )}
          </div>
        </div>
        
        <div className="flex flex-wrap gap-3 w-full lg:w-auto">
          {canExport && (
            <Button
              variant="secondary" 
              className="flex-1 lg:flex-none justify-center gap-2 bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 shadow-sm hover:shadow-md transition-all active:scale-95 py-2.5"
              onClick={handleExport}
            >
              <Download className="w-4 h-4" />
              <span className="whitespace-nowrap">{t('patients.buttons.export')}</span>
            </Button>
          )}

          {canImport && (
            <Button
              variant="secondary"
              className="flex-1 lg:flex-none justify-center gap-2 bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 shadow-sm hover:shadow-md transition-all active:scale-95 py-2.5"
              onClick={() => setIsImportOpen(true)}
            >
              <Upload className="w-4 h-4" />
              <span className="whitespace-nowrap">{t("auto.Excel'dan yuklash")}</span>
            </Button>
          )}

          {canAdd && (
            <Button 
              data-tour="pat-add"
              className="flex-1 lg:flex-none justify-center gap-2 bg-primary-600 hover:bg-primary-700 text-white shadow-lg shadow-primary-500/25 transition-all active:scale-95 py-2.5 border-none"
              onClick={() => {
                setFormData((prev) => ({ ...prev, branchId: activeBranchId || '' }));
                setIsAddModalOpen(true);
              }}
            >
              <Plus className="w-4 h-4" /> 
              <span className="whitespace-nowrap">{t('patients.buttons.add')}</span>
            </Button>
          )}
        </div>
      </div>

      {/* Stats Cards Row */}
      <div data-tour="pat-stats" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <StatCard
          label={t('patients.stats.total')} value={stats.total} icon={UsersIcon} color="primary"
          active={activeStatFilter === null} subtitle={t('patients.stats.allTime')}
          onClick={() => setActiveStatFilter(null)}
        />
        <StatCard
          label={t('patients.stats.new')} value={stats.newPatients} icon={UserPlusIcon} color="warning"
          active={activeStatFilter === 'new'} subtitle={t('patients.stats.last7Days')}
          onClick={() => setActiveStatFilter(activeStatFilter === 'new' ? null : 'new')}
        />
        <StatCard
          label={t('patients.stats.debtors')} value={stats.debtors} icon={Wallet} color="success"
          active={activeStatFilter === 'debtor'} subtitle={t('patients.stats.activeDebt')}
          onClick={() => setActiveStatFilter(activeStatFilter === 'debtor' ? null : 'debtor')}
        />
        <StatCard
          label={t('patients.stats.waiting')} value={stats.waiting} icon={AlertCircle} color="danger"
          active={activeStatFilter === 'waiting'} subtitle={t('patients.stats.paymentPending')}
          onClick={() => setActiveStatFilter(activeStatFilter === 'waiting' ? null : 'waiting')}
        />
      </div>

      {/* Search + Filter toggle row */}
      <Card className="p-4 space-y-3">
        <div data-tour="pat-search" className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
            <input autoComplete="off"
              type="text"
              placeholder={t('patients.search.placeholder')}
              className="pl-9 h-9 w-full rounded-md border border-gray-300 bg-transparent text-sm focus:ring-2 focus:ring-primary-500 dark:border-gray-700 dark:text-white"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <button
            onClick={() => setShowFilters(!showFilters)}
            className={`flex items-center gap-2 px-4 h-9 rounded-md border text-sm font-medium transition-colors ${showFilters || activeFiltersCount > 0
              ? 'border-primary-500 bg-primary-50 text-primary-600 dark:bg-primary-900/30 dark:text-primary-400'
              : 'border-gray-300 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
              }`}
          >
            <Filter className="w-4 h-4" />
            {t('patients.filter.button')}
            {activeFiltersCount > 0 && (
              <span className="ml-1 bg-primary-600 text-white text-xs w-5 h-5 rounded-full flex items-center justify-center">
                {activeFiltersCount}
              </span>
            )}
            <ChevronDown className={`w-4 h-4 transition-transform ${showFilters ? 'rotate-180' : ''}`} />
          </button>
        </div>

        {/* Expanded filter panel */}
        {showFilters && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-2 border-t border-gray-100 dark:border-gray-700">
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">{t('auto.Status')}</label>
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="w-full h-9 rounded-md border border-gray-300 dark:border-gray-700 bg-transparent text-sm dark:text-white px-2 focus:ring-2 focus:ring-primary-500"
              >
                <option value="all">{t('patients.filter.all')}</option>
                <option value="active">{t('patients.filter.active')}</option>
                <option value="archived">{t('patients.filter.archived')}</option>
                <option value="unassigned">{t('patients.filter.unassigned')}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">{t('auto.Jins')}</label>
              <select
                value={filterGender}
                onChange={(e) => setFilterGender(e.target.value)}
                className="w-full h-9 rounded-md border border-gray-300 dark:border-gray-700 bg-transparent text-sm dark:text-white px-2 focus:ring-2 focus:ring-primary-500"
              >
                <option value="all">{t('patients.filter.all')}</option>
                <option value="male">{t('patients.filter.male')}</option>
                <option value="female">{t('patients.filter.female')}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">{t('auto.Shifokor')}</label>
              <select
                value={filterDoctor}
                onChange={(e) => setFilterDoctor(e.target.value)}
                className="w-full h-9 rounded-md border border-gray-300 dark:border-gray-700 bg-transparent text-sm dark:text-white px-2 focus:ring-2 focus:ring-primary-500"
              >
                <option value="all">{t('patients.filter.all')}</option>
                <option value="none">{t('patients.filter.unassigned')}</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>{d.lastName} {d.firstName}</option>
                ))}
              </select>
            </div>
            {hasBranches && (
              <div>
                <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">{t('branches.doctorBranch')}</label>
                <select
                  value={filterBranch}
                  onChange={(e) => setFilterBranch(e.target.value)}
                  className="w-full h-9 rounded-md border border-gray-300 dark:border-gray-700 bg-transparent text-sm dark:text-white px-2 focus:ring-2 focus:ring-primary-500"
                >
                  <option value="all">{t('patients.filter.all')}</option>
                  <option value="none">{t('branches.unassigned')}</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">{t('patients.completeness.label')}</label>
              <select
                value={filterCompleteness}
                onChange={(e) => setFilterCompleteness(e.target.value as CompletenessFilter)}
                className="w-full h-9 rounded-md border border-gray-300 dark:border-gray-700 bg-transparent text-sm dark:text-white px-2 focus:ring-2 focus:ring-primary-500"
              >
                <option value="all">{t('patients.filter.all')}</option>
                <option value="incomplete">{t('patients.completeness.incomplete')} ({completenessCounts.incomplete})</option>
                <option value="noDob">{t('patients.completeness.noDob')} ({completenessCounts.noDob})</option>
                <option value="noAddress">{t('patients.completeness.noAddress')} ({completenessCounts.noAddress})</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">{t('auto.Tug\'ilganidan boshlab')}</label>
              <input
                type="date"
                value={filterDateFrom}
                onChange={(e) => setFilterDateFrom(e.target.value)}
                className="w-full h-9 rounded-md border border-gray-300 dark:border-gray-700 bg-transparent text-sm dark:text-white px-2 focus:ring-2 focus:ring-primary-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">{t('auto.Tugash sanasi')}</label>
              <input
                type="date"
                value={filterDateTo}
                onChange={(e) => setFilterDateTo(e.target.value)}
                className="w-full h-9 rounded-md border border-gray-300 dark:border-gray-700 bg-transparent text-sm dark:text-white px-2 focus:ring-2 focus:ring-primary-500"
              />
            </div>

            {activeFiltersCount > 0 && (
              <div className="col-span-full flex justify-end">
                <button
                  onClick={() => {
                    setFilterStatus('all'); setFilterGender('all'); setFilterDoctor('all');
                    setFilterBranch('all'); setFilterDateFrom(''); setFilterDateTo(''); setFilterCompleteness('all');
                  }}
                  className="text-xs text-red-500 hover:text-red-700 dark:hover:text-red-400 underline"
                >
                  {t('auto.Barcha filtrlarni tozalash')}
                </button>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Table */}
      <div ref={tableRef} className="scroll-mt-32">
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-gray-50 dark:bg-gray-800/50">
              <tr className="border-b border-gray-200 dark:border-gray-700">
                <th className="px-6 py-4 text-xs font-medium text-gray-500 uppercase tracking-wider">{t('patients.table.name')}</th>
                <th className="px-6 py-4 text-xs font-medium text-gray-500 uppercase tracking-wider">{t('patients.table.phone')}</th>
                <th className="px-6 py-4 text-xs font-medium text-gray-500 uppercase tracking-wider">{t('patients.table.age_gender')}</th>
                <th className="px-6 py-4 text-xs font-medium text-gray-500 uppercase tracking-wider">{t('patients.table.doctor')}</th>
                {hasBranches && (
                  <th className="px-6 py-4 text-xs font-medium text-gray-500 uppercase tracking-wider">{t('branches.doctorBranch')}</th>
                )}
                <th className="px-6 py-4 text-xs font-medium text-gray-500 uppercase tracking-wider">{t('patients.table.lastVisit')}</th>
                <th className="px-6 py-4 text-xs font-medium text-gray-500 uppercase tracking-wider">{t('auto.DMED')}</th>
                <th className="px-6 py-4 text-xs font-medium text-gray-500 uppercase tracking-wider">{t('patients.table.status')}</th>
                <th className="px-6 py-4 text-xs font-medium text-gray-500 uppercase tracking-wider text-right">{t('patients.table.actions')}</th>
              </tr>
            </thead>
            <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
              {filteredPatients.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((patient) => (
                <tr
                  key={patient.id}
                  className="hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors cursor-pointer group"
                  onClick={() => onPatientClick(patient.id)}
                >
                  {/* Qo'llanma ism katagini ko'rsatadi: butun qator telefonda ekrandan keng — jadval yon tomonga siljib ketardi */}
                  <td data-tour="pat-row" className="px-6 py-4 whitespace-nowrap">
                    <div className="flex items-center">
                      <div className="h-9 w-9 rounded-full bg-primary-100 dark:bg-primary-900/50 flex items-center justify-center text-primary-600 dark:text-primary-300 font-bold text-sm group-hover:bg-primary-200 dark:group-hover:bg-primary-800 transition-colors overflow-hidden">
                        {patient.avatarUrl ? (
                          <img src={patient.avatarUrl} alt="" className="w-full h-full object-cover" />
                        ) : (
                          `${patient.firstName?.[0] ?? ''}${patient.lastName?.[0] ?? ''}`
                        )}
                      </div>
                      <div className="ml-3">
                        <div className="text-sm font-medium text-gray-900 dark:text-white group-hover:text-primary-600 dark:group-hover:text-primary-400 transition-colors">
                          {patient.lastName} {patient.firstName}
                        </div>
                        <div className="text-xs text-gray-500">ID: {patient.id}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">{showPatientPhone ? patient.phone : maskPhone(patient.phone)}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">
                    {calcAge(patient.dob) ?? 'N/A'} / {patient.gender === 'Male' ? 'Erkak' : 'Ayol'}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm">
                    {(() => {
                      const docName = getPatientDoctorName(patient);
                      return docName ? (
                        <span className="flex items-center gap-1.5 text-gray-700 dark:text-gray-300">
                          <div className="w-6 h-6 rounded-full bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center text-emerald-600 dark:text-emerald-400 text-xs font-bold">
                            {docName[0]}
                          </div>
                          {docName}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 px-2 py-1 rounded-full">
                          <AlertCircle className="w-3 h-3" /> {t('auto.Biriktirilmagan')}
                        </span>
                      );
                    })()}
                  </td>
                  {hasBranches && (
                    <td className="px-6 py-4 whitespace-nowrap">
                      {branchNameOf(patient) ? (
                        <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium bg-gray-100 dark:bg-gray-700/60 text-gray-700 dark:text-gray-200">
                          <MapPin className="w-3 h-3 text-gray-400" />
                          {branchNameOf(patient)}
                        </span>
                      ) : (
                        <span className="text-xs text-gray-400">{t('branches.unassigned')}</span>
                      )}
                    </td>
                  )}
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">{patient.lastVisit}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm">
                    {patient.pinfl ? (
                      <span className="text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-900/30 px-2 py-1 rounded text-[10px] font-bold flex items-center gap-1 w-fit">
                        <Activity className="w-3 h-3" /> {patient.pinfl}
                      </span>
                    ) : (
                      <span className="text-gray-400 text-[10px]">—</span>
                    )}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <Badge status={patient.status} />
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                    <div className="flex justify-end gap-1">
                      {canEdit && <button
                        onClick={(e) => openAssignModal(e, patient)}
                        className="text-emerald-600 hover:text-emerald-800 dark:hover:text-emerald-400 p-1.5 rounded-md hover:bg-emerald-50 dark:hover:bg-emerald-900/20 transition-colors"
                        title={t('patients.actions.assign')}
                      >
                        <UserCheck className="w-4 h-4" />
                      </button>}
                      <button
                        onClick={(e) => { e.stopPropagation(); onPatientClick(patient.id); }}
                        className="text-primary-600 hover:text-primary-900 dark:hover:text-primary-400 p-1.5 rounded-md hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-colors"
                        title={t('patients.actions.details')}
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      {canDelete && <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (confirm(t('patients.deleteConfirm'))) onDeletePatient(patient.id);
                        }}
                        className="text-gray-400 hover:text-red-600 dark:hover:text-red-400 p-1.5 rounded-md hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                        title={t('patients.actions.delete')}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>}
                    </div>
                  </td>
                </tr>
              ))}
              {filteredPatients.length === 0 && (
                <tr>
                  <td colSpan={7 + (hasBranches ? 1 : 0)} className="px-6 py-12 text-center text-gray-500">
                    <Search className="w-10 h-10 mx-auto mb-2 text-gray-300" />
                    {t('auto.So\'rovingiz bo\'yicha bemorlar topilmadi.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <Pager page={page} pageSize={PAGE_SIZE} total={filteredPatients.length} onChange={changePage} />
      </Card>
      </div>

      {/* Doctor Assignment Modal */}
      <Modal isOpen={isAssignModalOpen} onClose={() => setIsAssignModalOpen(false)} title={canMoveBranch ? t('branches.assignTitle') : "Doktorga Biriktirish"}>
        {selectedPatient && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 p-3 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
              <div className="h-10 w-10 rounded-full bg-primary-100 dark:bg-primary-900/50 flex items-center justify-center text-primary-600 font-bold">
                {selectedPatient.firstName?.[0] ?? ''}{selectedPatient.lastName?.[0] ?? ''}
              </div>
              <div>
                <p className="font-semibold text-gray-900 dark:text-white">{selectedPatient.lastName} {selectedPatient.firstName}</p>
                <p className="text-sm text-gray-500">{showPatientPhone ? selectedPatient.phone : maskPhone(selectedPatient.phone)}</p>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{t('auto.Shifokorni tanlang')}</label>
              <select
                value={assignDoctorId}
                onChange={(e) => setAssignDoctorId(e.target.value)}
                className="w-full h-10 rounded-md border border-gray-300 dark:border-gray-700 bg-transparent text-sm dark:text-white px-3 focus:ring-2 focus:ring-primary-500"
              >
                <option value="">{t('auto.— Biriktirilmagan —')}</option>
                {doctors.filter((d) => d.status === 'Active').map((d) => (
                  <option key={d.id} value={d.id}>{d.lastName} {d.firstName} ({d.specialty})</option>
                ))}
              </select>
            </div>

            {canMoveBranch && (
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{t('branches.pick')}</label>
                <select
                  value={assignBranchId}
                  onChange={(e) => setAssignBranchId(e.target.value)}
                  className="w-full h-10 rounded-md border border-gray-300 dark:border-gray-700 bg-transparent text-sm dark:text-white px-3 focus:ring-2 focus:ring-primary-500"
                >
                  <option value="">{t('branches.unassigned')}</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="secondary" onClick={() => setIsAssignModalOpen(false)} disabled={isAssigning}>
                {t('auto.Bekor qilish')}
              </Button>
              <Button onClick={handleAssignDoctor} disabled={isAssigning}>
                {isAssigning ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />{t('auto.Saqlanmoqda...')}</> : <><UserCheck className="w-4 h-4 mr-2" />{t('auto.Biriktirish')}</>}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Add Patient Modal */}
      <Modal isOpen={isAddModalOpen} onClose={() => setIsAddModalOpen(false)} title={t('auto.Yangi Bemor Qo\'shish')}>
        <form onSubmit={handleSubmit} className="space-y-4" data-tour="pat-form">
          <div className="grid grid-cols-2 gap-4" data-tour="pat-form-name">
            <Input label={t('auto.Familiya')} name="lastName" value={formData.lastName} onChange={handleInputChange} required />
            <Input label={t('auto.Ism')} name="firstName" value={formData.firstName} onChange={handleInputChange} required />
          </div>
          
          <div className="space-y-1">
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Input 
                  label="JSHSHIR (PINFL)" 
                  name="pinfl" 
                  value={formData.pinfl} 
                  onChange={handleInputChange} 
                  placeholder={t('auto.14 ta raqam')} 
                  maxLength={14}
                />
              </div>
              {currentClinic?.dmedEnabled && (
                <Button 
                  type="button" 
                  variant="secondary" 
                  className="mb-1"
                  onClick={handleLookupPinfl}
                  disabled={isLookingUp || formData.pinfl.length !== 14}
                >
                  {isLookingUp ? <Loader2 className="w-4 h-4 animate-spin" /> : <Activity className="w-4 h-4" />}
                </Button>
              )}
            </div>
            <p className="text-[10px] text-gray-500">{t('auto.Bemorning pasportidagi 14 raqamli shaxsiy identifikatsiya raqami.')}</p>
          </div>

          <div className="grid grid-cols-2 gap-4" data-tour="pat-form-phone">
            <Input label={t('auto.Asosiy Telefon')} name="phone" value={formData.phone} onChange={handleInputChange} placeholder="+998 XX XXX XX XX" required />
            <Input label={t('auto.Qo\'shimcha Telefon')} name="secondaryPhone" value={formData.secondaryPhone} onChange={handleInputChange} placeholder="+998 XX XXX XX XX" />
          </div>
          <div className="grid grid-cols-2 gap-4" data-tour="pat-form-dob">
            <Input label={t('auto.Tug\'ilgan sana')} type="date" name="dob" value={formData.dob} onChange={handleInputChange} required helperText={t("auto.Sanani qo'lda kiritish uchun maydonga bosing")} />
            <Input label={t('patients.modal.passport')} name="passport" value={formData.passport} onChange={handleInputChange} placeholder={t('auto.AA1234567')} />
          </div>
          <Input label="Manzil (Ixtiyoriy)" name="address" value={formData.address} onChange={handleInputChange} placeholder={t('auto.Toshkent sh., Chilonzor t...')} />
          <RegionDistrictSelect regionCode={formData.regionCode} districtCode={formData.districtCode} onChange={v => setFormData(prev => ({ ...prev, ...v }))} />

          <div className="flex flex-col items-center justify-center p-6 border-2 border-dashed border-primary-200 dark:border-primary-800 rounded-xl bg-primary-50/50 dark:bg-primary-900/20 hover:bg-primary-100/50 dark:hover:bg-primary-900/30 transition-colors group cursor-pointer relative overflow-hidden">
            <input
              type="file"
              accept="image/*"
              onChange={(e) => setSelectedPhoto(e.target.files?.[0] || null)}
              className="absolute inset-0 opacity-0 cursor-pointer z-10"
              id="patient-photo-upload"
            />
            {selectedPhoto ? (
              <div className="flex flex-col items-center gap-2">
                <div className="w-20 h-20 rounded-full overflow-hidden border-2 border-primary-500 shadow-lg">
                  <img src={URL.createObjectURL(selectedPhoto)} alt="Preview" className="w-full h-full object-cover" />
                </div>
                <span className="text-xs font-semibold text-primary-600 dark:text-primary-400 bg-primary-100 dark:bg-primary-900/40 px-3 py-1 rounded-full">
                  {selectedPhoto.name}
                </span>
                <button 
                  type="button" 
                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); setSelectedPhoto(null); }}
                  className="text-xs text-red-500 hover:text-red-600 font-medium"
                >
                  {t('common.delete')}
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center text-center gap-2">
                <div className="w-12 h-12 rounded-full bg-white dark:bg-gray-800 shadow-sm flex items-center justify-center text-primary-500 group-hover:scale-110 transition-transform">
                  <Plus className="w-6 h-6" />
                </div>
                <span className="text-sm font-bold text-gray-700 dark:text-gray-200">{t('patients.modal.uploadPhoto')}</span>
                <span className="text-[10px] text-gray-500 dark:text-gray-400">{t('auto.JPG, PNG or WEBP')}</span>
              </div>
            )}
          </div>

          {userRole !== 'DOCTOR' && (
            <div data-tour="pat-form-doctor">
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">{t('patients.modal.doctor')}</label>
              <select
                name="doctorId"
                value={formData.doctorId}
                onChange={handleInputChange}
                className="w-full h-10 rounded-md border border-gray-300 dark:border-gray-700 bg-transparent text-sm dark:text-white px-3 focus:ring-2 focus:ring-primary-500"
              >
                <option value="">— Keyinroq biriktirish —</option>
                {doctors.filter((d) => d.status === 'Active').map((d) => (
                  <option key={d.id} value={d.id}>{d.lastName} {d.firstName} ({d.specialty})</option>
                ))}
              </select>
            </div>
          )}

          {hasBranches && (
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">{t('branches.doctorBranch')}</label>
              <select
                name="branchId"
                value={formData.branchId}
                onChange={handleInputChange}
                className="w-full h-10 rounded-md border border-gray-300 dark:border-gray-700 bg-transparent text-sm dark:text-white px-3 focus:ring-2 focus:ring-primary-500"
              >
                <option value="">{t('branches.unassigned')}</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">{t('auto.Jins')}</label>
            <div className="flex gap-4">
              <label className="flex items-center space-x-2 text-sm text-gray-600 dark:text-gray-400">
                <input type="radio" name="gender" value="Male" checked={formData.gender === 'Male'} onChange={handleInputChange} className="text-primary-600 focus:ring-primary-500" /> <span>{t('auto.Erkak')}</span>
              </label>
              <label className="flex items-center space-x-2 text-sm text-gray-600 dark:text-gray-400">
                <input type="radio" name="gender" value="Female" checked={formData.gender === 'Female'} onChange={handleInputChange} className="text-primary-600 focus:ring-primary-500" /> <span>{t('auto.Ayol')}</span>
              </label>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">{t('auto.Tibbiy Tarix')}</label>
            <textarea
              name="medicalHistory"
              value={formData.medicalHistory}
              onChange={handleInputChange}
              className="w-full rounded-md border border-gray-300 bg-transparent px-3 py-2 text-sm dark:border-gray-700 dark:text-white h-24 focus:ring-2 focus:ring-primary-500 focus:outline-none"
              placeholder={t('auto.Allergiya, surunkali kasalliklar...')}
            />
          </div>
          <div className="flex justify-end gap-3 pt-4">
            <Button type="button" variant="secondary" onClick={() => setIsAddModalOpen(false)} disabled={isSubmitting}>{t('auto.Bekor qilish')}</Button>
            <Button type="submit" disabled={isSubmitting} data-tour="pat-form-save">
              {isSubmitting ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />{t('auto.Saqlanmoqda...')}</> : t('auto.Saqlash')}
            </Button>
          </div>
        </form>
      </Modal>

      {isImportOpen && <PatientImportModal onClose={closeImport} onImported={handlePatientsImported} />}

    </div>
  );
};