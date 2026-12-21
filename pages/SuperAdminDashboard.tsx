
import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Card, Button, Input, Modal, Select, Badge } from '../components/Common';
import { Clinic, SubscriptionPlan, LeadApiKeyInfo } from '../types';
import { BarChart3, StickyNote, Building2, Users, CreditCard, TrendingUp, Plus, Lock, ShieldCheck, Ban, CheckCircle, Calendar, ArrowRight, Save, Clock, Phone, MapPin, Inbox, Trash2, Facebook, Copy, Check, Send, Link2, KeyRound, Eye, EyeOff, RefreshCw, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, BellRing, PhoneCall, Infinity as InfinityIcon, Repeat, Download } from 'lucide-react';

// Reklama formalaridan (/lifetime, /monthly) kelgan lidlar kartada rang bilan ajralib turadi.
// source: "ad-lifetime" yoki "ad-monthly", ruscha sahifadan (/lifetime-ru, /monthly-ru) "ad-ru-lifetime", "ad-ru-monthly",
// oxirida ixtiyoriy "-<utm_campaign>". Ruscha sahifadan kelgan lidda "RU" belgisi — rus tilida gaplashiladi.
const getAdLeadPlan = (source?: string | null) => {
   const m = source?.match(/^ad-(?:(ru)-)?(lifetime|monthly)(?:-(.+))?$/);
   if (!m) return null;
   const common = { russian: m[1] === 'ru', campaign: m[3] };
   return m[2] === 'lifetime'
      ? { ...common, label: 'LIFETIME', Icon: InfinityIcon, border: 'border-l-4 border-l-amber-400', badge: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' }
      : { ...common, label: 'OYLIK', Icon: Repeat, border: 'border-l-4 border-l-sky-500', badge: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300' };
};

// Takror ariza yangi karta ochadi; server har bir kartaga `duplicateOf` — shu raqamdan
// OLDIN nechta ariza bo'lganini beradi va kartada kichik "Dublikat" belgisi chiqadi.
// 2026-10-08/09 kunlari takror ariza eski kartaning izohiga shu so'z bilan boshlanadigan
// qator bo'lib yozilgan — belgi ularni ham sanaydi. backend/demoRequests.ts dagi
// DEMO_REPEAT_MARK bilan bir xil bo'lishi shart.
const LEAD_REPEAT_MARK = '🔁 Qayta ariza qoldirdi';
const countLeadRepeats = (notes?: string | null) =>
   (notes || '').split('\n').filter(line => line.startsWith(LEAD_REPEAT_MARK)).length;
import { useLanguage } from '../context/LanguageContext';
import { MetaSignalsPanel } from '../components/MetaSignalsPanel';
import { SalesInstagramPanel } from '../components/SalesInstagramPanel';
import { api } from '../services/api';
import { tLabel, tPlanFeature } from '../i18n/labels';

// Yordam boti paneli faqat superadmin "support" bo'limini ochganda yuklanadi —
// sotuvchi va boshqa bo'limlar uning kodini umuman olmaydi.
const SupportPanel = React.lazy(() => import('../components/superadmin/SupportPanel'));
const DevTasksPanel = React.lazy(() => import('../components/superadmin/DevTasksPanel'));

// Kunlik yangi klinikalar diagrammasi (oxirgi 12 oy)
const UZ_MONTHS_SHORT = ['Yan', 'Fev', 'Mar', 'Apr', 'May', 'Iyn', 'Iyl', 'Avg', 'Sen', 'Okt', 'Noy', 'Dek'];

// Telefon raqamini Telegram havolasiga aylantiradi.
// Masalan "+998 97 772-85-45" -> "https://t.me/+998977728545"
// Telegram raqam bo'yicha profilni o'zi topadi; topolmasa qidiruv oynasini ochadi.
const telegramLinkFor = (phone?: string | null): string | null => {
   const digits = (phone || '').replace(/\D/g, '');
   return digits.length >= 9 ? `https://t.me/+${digits}` : null;
};

const DailySignupsChart: React.FC<{ clinics: Clinic[] }> = ({ clinics }) => {
   const { t } = useLanguage();
   const [hover, setHover] = useState<{ i: number; xPct: number; count: number; label: string } | null>(null);

   // Kunlik hisoblash: klinika qo'shilgan sana bo'yicha
   const countsByDay: Record<string, number> = {};
   clinics.forEach(c => {
      if (!c.subscriptionStartDate) return;
      const d = new Date(c.subscriptionStartDate);
      if (isNaN(d.getTime())) return;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      countsByDay[key] = (countsByDay[key] || 0) + 1;
   });

   const today = new Date();
   const days: { date: Date; count: number }[] = [];
   for (let i = 364; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      days.push({ date: d, count: countsByDay[key] || 0 });
   }

   const maxCount = Math.max(1, ...days.map(d => d.count));
   const total = days.reduce((a, d) => a + d.count, 0);

   // SVG geometriyasi
   const W = 1000, H = 214, padL = 30, padR = 8, padT = 12, padB = 36;
   const plotW = W - padL - padR;
   const plotH = H - padT - padB;
   const barW = plotW / days.length;

   const yStep = Math.max(1, Math.ceil(maxCount / 4));
   const yTicks: number[] = [];
   for (let v = 0; v <= maxCount; v += yStep) yTicks.push(v);

   // Oy segmentlari: nomi, jami soni va markazi (label shu yerga tushadi)
   const monthSegments: { label: string; total: number; center: number }[] = [];
   days.forEach((d, i) => {
      const key = `${d.date.getFullYear()}-${d.date.getMonth()}`;
      const last = monthSegments[monthSegments.length - 1] as any;
      if (!last || last.key !== key) {
         monthSegments.push({ key, label: tLabel(t, UZ_MONTHS_SHORT[d.date.getMonth()]), total: d.count, startI: i, endI: i, center: 0 } as any);
      } else {
         last.total += d.count;
         last.endI = i;
      }
   });
   monthSegments.forEach((m: any) => {
      m.center = padL + ((m.startI + m.endI + 1) / 2) * barW;
   });

   const yFor = (count: number) => padT + plotH - (count / maxCount) * plotH;

   return (
      <Card className="p-6 md:col-span-3">
         <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
               <p className="text-gray-500 dark:text-gray-400 font-medium">{t('auto.Yangi klinikalar (kunlik)')}</p>
               <p className="text-xs text-gray-400 mt-0.5">{t('auto.Oxirgi 12 oy · jami {n} ta').replace('{n}', String(total))}</p>
            </div>
         </div>
         <div className="relative">
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ minHeight: 160 }} onMouseLeave={() => setHover(null)}>
               {/* Gorizontal gridlar va Y belgilar */}
               {yTicks.map(v => (
                  <g key={v}>
                     <line
                        x1={padL} x2={W - padR} y1={yFor(v)} y2={yFor(v)}
                        className="text-gray-200 dark:text-gray-700" stroke="currentColor" strokeWidth={1}
                        strokeDasharray={v === 0 ? undefined : '3 4'}
                     />
                     <text x={padL - 6} y={yFor(v) + 3} textAnchor="end" className="fill-gray-400 dark:fill-gray-500" fontSize={10}>{v}</text>
                  </g>
               ))}
               {/* Oy belgilari va o'sha oydagi jami */}
               {monthSegments.map((m: any, idx) => (
                  <g key={idx}>
                     {idx > 0 && (
                        <line
                           x1={padL + m.startI * barW} x2={padL + m.startI * barW}
                           y1={padT} y2={padT + plotH + 4}
                           className="text-gray-200 dark:text-gray-700" stroke="currentColor" strokeWidth={1}
                        />
                     )}
                     <text x={m.center} y={H - 20} textAnchor="middle" className="fill-gray-400 dark:fill-gray-500" fontSize={10}>{m.label}</text>
                     <text
                        x={m.center} y={H - 6} textAnchor="middle" fontSize={11} fontWeight={700}
                        className={m.total > 0 ? 'fill-indigo-600 dark:fill-indigo-400' : 'fill-gray-300 dark:fill-gray-600'}
                     >
                        {m.total}
                     </text>
                  </g>
               ))}
               {/* Kunlik ustunlar */}
               {days.map((d, i) => {
                  const x = padL + i * barW;
                  const isHovered = hover?.i === i;
                  return (
                     <g key={i}>
                        {d.count > 0 && (
                           <rect
                              x={x + 0.5} width={Math.max(1, barW - 1)}
                              y={yFor(d.count)} height={padT + plotH - yFor(d.count)}
                              rx={1}
                              fill={isHovered ? '#4338CA' : '#6366F1'}
                           />
                        )}
                        {/* Hover uchun butun ustun balandligidagi ko'rinmas zona */}
                        <rect
                           x={x} width={barW} y={padT} height={plotH}
                           fill="transparent"
                           onMouseEnter={() => setHover({
                              i,
                              xPct: ((x + barW / 2) / W) * 100,
                              count: d.count,
                              label: `${d.date.getDate()}-${tLabel(t, UZ_MONTHS_SHORT[d.date.getMonth()]).toLowerCase()} ${d.date.getFullYear()}`
                           })}
                        />
                     </g>
                  );
               })}
               {/* Hover krosshayr */}
               {hover && (
                  <line
                     x1={padL + hover.i * barW + barW / 2} x2={padL + hover.i * barW + barW / 2}
                     y1={padT} y2={padT + plotH}
                     className="text-gray-300 dark:text-gray-600" stroke="currentColor" strokeWidth={1}
                  />
               )}
            </svg>
            {hover && (
               <div
                  className="absolute -top-1 pointer-events-none px-2.5 py-1.5 rounded-lg bg-gray-900 dark:bg-gray-700 text-white text-xs shadow-lg whitespace-nowrap"
                  style={{ left: `${Math.min(92, Math.max(8, hover.xPct))}%`, transform: 'translateX(-50%)' }}
               >
                  <span className="font-bold">{hover.count} ta</span> · {hover.label}
               </div>
            )}
         </div>
      </Card>
   );
};

interface SuperAdminDashboardProps {
   clinics: Clinic[];
   plans: SubscriptionPlan[];
   onAddClinic: (clinic: Omit<Clinic, 'id'>) => void;
   onUpdateClinic: (id: string, data: Partial<Clinic>) => void;
   onUpdatePlan: (id: string, data: Partial<SubscriptionPlan>) => void;
   onDeleteClinic: (id: string) => void;
   salesAgentMode?: boolean;
}

export const SuperAdminDashboard: React.FC<SuperAdminDashboardProps> = ({
   clinics, plans, onAddClinic, onUpdateClinic, onUpdatePlan, onDeleteClinic, salesAgentMode = false
}) => {
   const { t } = useLanguage();
   // Bo'lim URL da turadi (`?tab=`), komponent holatida emas.
   //
   // Sabab: tanlagich endi yuqoridagi navigatsiya qatorida — boshqa
   // komponentda. Holatni ikkalasida saqlash ularni sinxronlashtirishni
   // talab qilardi. URL esa ikkalasi uchun ham yagona manba, ustiga
   // brauzerning "orqaga" tugmasi ishlaydi va bo'limga havola yuborsa
   // bo'ladi.
   const [searchParams, setSearchParams] = useSearchParams();
   const TABS = ['overview', 'clinics', 'plans', 'blocked', 'sales', 'leads', 'leadStats', 'calendar', 'support', 'tasks'] as const;
   type TabId = typeof TABS[number];

   const fallbackTab: TabId = salesAgentMode ? 'clinics' : 'overview';
   const urlTab = searchParams.get('tab') as TabId | null;
   // Lidlar statistikasi va yordam boti — faqat superadmin bo'limlari. Sotuvchi
   // shu havolani ochsa, bo'sh sahifa ko'rinmasin: o'zining odatdagi bo'limiga tushadi.
   const requestedTab: TabId | null = urlTab && TABS.includes(urlTab) ? urlTab : null;
   const activeTab: TabId = !requestedTab
      || (salesAgentMode && (requestedTab === 'leadStats' || requestedTab === 'support'))
      || (!salesAgentMode && requestedTab === 'calendar')
      ? fallbackTab
      : requestedTab;

   // Bo'lim almashganda qidiruv, filtr va sahifa raqami tozalanadi.
   //
   // Ilgari buni tanlagich bosilganda bajaradigan funksiya qilardi. Endi
   // bo'lim URL dan keladi va u yuqoridagi navigatsiyadan ham, "orqaga"
   // tugmasidan ham o'zgarishi mumkin — ya'ni bitta bosish nuqtasi yo'q.
   // Shuning uchun tozalash bo'limning O'ZGARISHIGA bog'landi.
   useEffect(() => {
      setCurrentPage(1);
      setFilterStatus('All');
      setSearchQuery('');
   }, [activeTab]);

   // Demo Requests State
   const [demoRequests, setDemoRequests] = useState<any[]>([]);
   const [demoLoading, setDemoLoading] = useState(false);
   const [demoLoaded, setDemoLoaded] = useState(false);

   // Platform Facebook State
   const [fbStatus, setFbStatus] = useState<{ connected: boolean; pageName: string | null } | null>(null);
   const [fbPages, setFbPages] = useState<any[]>([]);
   const [isFBPageModalOpen, setIsFBPageModalOpen] = useState(false);
   const [isFBLoading, setIsFBLoading] = useState(false);

   // Tashqi lid manbasi (yuboraman.uz va h.k.) uchun platforma kaliti
   const [leadApiInfo, setLeadApiInfo] = useState<LeadApiKeyInfo | null>(null);
   const [leadApiLoading, setLeadApiLoading] = useState(false);
   const [leadKeyVisible, setLeadKeyVisible] = useState(false);
   const [leadCopied, setLeadCopied] = useState<string | null>(null);

   // Lidlarni sotuvchilarga taqsimlash: filtr ('All' | 'Unassigned' | agentId) va saqlanayotgan lid id'si
   const [leadAgentFilter, setLeadAgentFilter] = useState<string>('All');
   const [assigningLeadId, setAssigningLeadId] = useState<string | null>(null);

   // Sotuvchi rejimida backend allaqachon faqat o'ziga biriktirilgan lidlarni qaytaradi,
   // shuning uchun filtr faqat superadmin uchun ishlaydi.
   const visibleDemoRequests = (salesAgentMode || leadAgentFilter === 'All')
      ? demoRequests
      : leadAgentFilter === 'Unassigned'
         ? demoRequests.filter((r: any) => !r.salesAgentId)
         : demoRequests.filter((r: any) => r.salesAgentId === leadAgentFilter);

   // Sotuvchidan yashirish: superadmin "Oldi" / "Bekor" bo'lib sotuvchiga xalaqit berayotgan
   // lidlarni yashiradi. Sotuvchiga server ularni umuman bermaydi. Superadminning o'zida
   // esa karta joyida qoladi — faqat "Sotuvchiga ko'rinmaydi" belgisi bilan.

   const setLeadsHidden = async (ids: string[], hidden: boolean) => {
      if (ids.length === 0) return;
      const before = demoRequests;
      setDemoRequests(prev => prev.map((r: any) => ids.includes(r.id) ? { ...r, hidden } : r));
      try {
         await api.demoRequests.setHidden(ids, hidden);
      } catch (err: any) {
         // Saqlanmasa eski holatga qaytaramiz — sotuvchi ko'rayotgan narsa bilan farq qilmasin
         setDemoRequests(before);
         alert(err?.message || 'Saqlashda xatolik');
      }
   };

   // Lidni sotuvchiga biriktirish / bekor qilish (superadmin)
   const handleAssignLead = async (leadId: string, salesAgentId: string | null) => {
      setAssigningLeadId(leadId);
      try {
         await api.demoRequests.assign(leadId, salesAgentId);
         setDemoRequests(prev => prev.map((r: any) => r.id === leadId ? { ...r, salesAgentId } : r));

         // Biriktirilgan lid endi "Yangi lidlar" da turadi. Eski 'Inbox'
         // statusi bazada qolib ketmasin — u endi ishlatilmaydi va keyin
         // hisobotlarda tushunarsiz qiymat bo'lib chiqardi.
         const lead = demoRequests.find((r: any) => r.id === leadId);
         if (salesAgentId && (!lead?.status || lead.status === 'Inbox')) {
            setDemoRequests(prev => prev.map((r: any) => r.id === leadId ? { ...r, status: 'New' } : r));
            api.demoRequests.update(leadId, { status: 'New' }).catch(() => { /* ko'rinish o'zgarmaydi */ });
         }
      } catch (err: any) {
         alert(err?.message || 'Lidni biriktirishda xatolik');
      } finally {
         setAssigningLeadId(null);
      }
   };

   // Sotuvchida lidlar har doim yuklanadi: qo'ng'iroq eslatmasi qaysi bo'limda
   // turganidan qat'i nazar chiqishi kerak.
   const needsDemoRequests = salesAgentMode || activeTab === 'leads' || activeTab === 'leadStats';

   useEffect(() => {
      if (needsDemoRequests) {
         setDemoLoading(true);
         api.demoRequests.getAll()
            .then(rows => { setDemoRequests(rows); setDemoLoaded(true); })
            .catch(err => console.error('Demo so\'rovlarni yuklashda xatolik:', err))
            .finally(() => setDemoLoading(false));
         if (!salesAgentMode) {
            api.adminFacebook.status().then(setFbStatus).catch(() => {});
            api.adminLeads.getApiKey().then(setLeadApiInfo).catch(() => {});
         }
      }
   }, [activeTab]);

   // Lidlar ochiq turganda ro'yxat o'zi yangilanadi: superadmin lid o'tkazsa,
   // sotuvchida hech narsa bosmasdan paydo bo'ladi. Yashirin tabda so'rov ketmaydi.
   useEffect(() => {
      if (!needsDemoRequests) return;
      const refresh = () => {
         if (document.hidden) return;
         api.demoRequests.getAll().then(setDemoRequests).catch(() => { /* keyingi urinishda */ });
      };
      const timer = setInterval(refresh, 30000);
      document.addEventListener('visibilitychange', refresh);
      return () => {
         clearInterval(timer);
         document.removeEventListener('visibilitychange', refresh);
      };
   }, [activeTab]);

   const copyLeadValue = async (value: string, marker: string) => {
      try {
         await navigator.clipboard.writeText(value);
         setLeadCopied(marker);
         setTimeout(() => setLeadCopied(null), 1800);
      } catch {
         alert('Nusxalab bo\'lmadi. Qo\'lda belgilab oling.');
      }
   };

   const handleGeneratePlatformKey = async () => {
      if (leadApiInfo?.apiKey && !window.confirm('Yangi kalit yaratilsa, eski kalit darhol ishlamay qoladi. Davom etasizmi?')) return;
      setLeadApiLoading(true);
      try {
         setLeadApiInfo(await api.adminLeads.generateApiKey());
         setLeadKeyVisible(true);
      } catch (err: any) {
         alert(err?.message || 'Kalit yaratishda xatolik');
      } finally {
         setLeadApiLoading(false);
      }
   };

   const handleRevokePlatformKey = async () => {
      if (!window.confirm('Kalit o\'chirilsa, tashqi manbadan lid tushishi to\'xtaydi. Davom etasizmi?')) return;
      setLeadApiLoading(true);
      try {
         await api.adminLeads.revokeApiKey();
         setLeadApiInfo(prev => prev ? { ...prev, apiKey: null, createdAt: null } : prev);
      } catch (err: any) {
         alert(err?.message || 'Kalitni o\'chirishda xatolik');
      } finally {
         setLeadApiLoading(false);
      }
   };

   // Facebook OAuth popup'dan kelgan xabarni tinglash
   useEffect(() => {
      if (salesAgentMode) return;
      const handleMessage = (event: MessageEvent) => {
         if (event.data?.type === 'FB_CONNECTED') {
            handleFetchFBPages();
         }
      };
      window.addEventListener('message', handleMessage);
      return () => window.removeEventListener('message', handleMessage);
   }, [salesAgentMode]);

   const handleConnectFB = async () => {
      try {
         const { url } = await api.adminFacebook.getAuthUrl();
         const width = 600, height = 700;
         const left = window.screenX + (window.outerWidth - width) / 2;
         const top = window.screenY + (window.outerHeight - height) / 2;
         window.open(url, 'FacebookLogin', `width=${width},height=${height},left=${left},top=${top}`);
      } catch (error: any) {
         console.error('Failed to get FB auth URL:', error);
         alert('Facebook-ga bog\'lanishda xatolik: ' + (error.message || ''));
      }
   };

   const handleFetchFBPages = async () => {
      setIsFBLoading(true);
      try {
         const pages = await api.adminFacebook.getPages();
         setFbPages(pages);
         setIsFBPageModalOpen(true);
      } catch (error: any) {
         console.error('Failed to fetch FB pages:', error);
         alert('Facebook sahifalarini yuklashda xatolik yuz berdi');
      } finally {
         setIsFBLoading(false);
      }
   };

   const handleSelectFBPage = async (page: any) => {
      try {
         await api.adminFacebook.selectPage({
            pageId: page.id,
            pageAccessToken: page.access_token,
            pageName: page.name
         });
         setIsFBPageModalOpen(false);
         setFbStatus({ connected: true, pageName: page.name });
         alert(`"${page.name}" sahifasi muvaffaqiyatli ulandi! Endi undan kelgan lidlar shu yerga tushadi.`);
      } catch (error: any) {
         console.error('Failed to select FB page:', error);
         alert('Sahifani ulashda xatolik yuz berdi');
      }
   };

   const handleDisconnectFB = async () => {
      if (!window.confirm('Facebook-ni uzmoqchimisiz?')) return;
      try {
         await api.adminFacebook.disconnect();
         setFbStatus({ connected: false, pageName: null });
      } catch (error: any) {
         console.error('Failed to disconnect FB:', error);
         alert('Uzishda xatolik yuz berdi');
      }
   };

   // "Taqsimlanmagan" — barcha yangi lidlar SHU YERGA tushadi va superadmin
   // ularni sotuvchiga biriktiradi. Biriktirilgach karta o'zi "Yangi lidlar"
   // ustuniga o'tadi.
   //
   // Ustun STATUSGA emas, BIRIKTIRISHGA bog'langan. Sabab: "taqsimlanganmi"
   // degan savolning javobi allaqachon `salesAgentId` da turibdi va uni
   // alohida statusda takrorlash ikkita haqiqat manbai yaratardi — biri
   // ikkinchisidan orqada qolib, karta noto'g'ri ustunda turib qolishi
   // mumkin edi.
   //
   // Sotuvchiga bu ustun ko'rinmaydi (backend ham unga faqat o'ziga
   // biriktirilgan lidlarni beradi).
   const DEMO_STAGES = ['Inbox', 'New', 'Contacted', 'NoAnswer', 'Thinking', 'Booked', 'Cancelled'];
   const ADMIN_ONLY_STAGES = ['Inbox'];
   const DEMO_STAGE_LABELS: Record<string, string> = {
      Inbox: t('auto.Taqsimlanmagan'), New: t('auto.Yangi lidlar'), Contacted: t("auto.Bog'lashildi"),
      NoAnswer: "Trubkani ko'tarmadi",
      Thinking: t("auto.O'ylamoqda"), Booked: t('auto.Oldi'), Cancelled: t('auto.Bekor (lid)')
   };
   const DEMO_STAGE_COLORS: Record<string, string> = {
      Inbox: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
      New: 'bg-primary-100 text-primary-700', Contacted: 'bg-amber-100 text-amber-700',
      NoAnswer: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
      Thinking: 'bg-purple-100 text-purple-700', Booked: 'bg-emerald-100 text-emerald-700',
      Cancelled: 'bg-red-100 text-red-700'
   };
   // Ustun sarlavhasidagi rang chizig'i
   const DEMO_STAGE_BAR: Record<string, string> = {
      Inbox: 'bg-slate-400', New: 'bg-primary-500', Contacted: 'bg-amber-500',
      NoAnswer: 'bg-orange-500',
      Thinking: 'bg-purple-500', Booked: 'bg-emerald-500', Cancelled: 'bg-red-500'
   };

   /**
    * Lid qaysi ustunda turishini aniqlaydi.
    *
    * Biriktirilmagan lid — har doim "Taqsimlanmagan" ustunida, statusidan
    * qat'i nazar. Biriktirilgach o'z statusiga ko'ra o'tadi: yangi lid
    * "Yangi lidlar" ga tushadi, keyingi bosqichlar esa o'zgarmaydi.
    */
   const leadStage = (r: any): string => {
      if (!r.salesAgentId) return 'Inbox';
      const st = r.status || 'New';
      // 'Inbox' endi status sifatida ishlatilmaydi: biriktirilgan lid u
      // yerda qola olmaydi.
      return st === 'Inbox' ? 'New' : st;
   };

   // Sotuvchi "Taqsimlanmagan" ustunini ko'rmaydi
   const visibleStages = salesAgentMode
      ? DEMO_STAGES.filter(st => !ADMIN_ONLY_STAGES.includes(st))
      : DEMO_STAGES;

   // Kanban: kartochkani boshqa ustunga sudrash
   const [draggingLeadId, setDraggingLeadId] = useState<string | null>(null);
   /** Biriktirilmagan lidni surishga urinilganda ko'rsatiladigan izoh. */
   const [leadHint, setLeadHint] = useState<string | null>(null);
   /** Integratsiya kaliti paneli ochiqmi. Standart: yopiq. */
   const [leadApiOpen, setLeadApiOpen] = useState(false);
   const [dragOverStage, setDragOverStage] = useState<string | null>(null);

   /**
    * Lid izohi. Izoh DemoRequest.notes ustunida turadi — bazaga yangi
    * maydon kerak emas. Facebook lidlarida shu ustunda forma javoblari
    * yotadi, shuning uchun oyna mavjud matnni ochib beradi: sotuvchi uni
    * o'chirib yubormasdan, ostiga o'z izohini yozadi.
    */
   const [noteLead, setNoteLead] = useState<any | null>(null);
   const [noteText, setNoteText] = useState('');
   const [noteSaving, setNoteSaving] = useState(false);

   const openLeadNote = (req: any) => {
      setNoteLead(req);
      setNoteText(req.notes || '');
   };

   const saveLeadNote = async () => {
      if (!noteLead) return;
      setNoteSaving(true);
      try {
         await api.demoRequests.update(noteLead.id, { notes: noteText });
         setDemoRequests(prev => prev.map((r: any) => r.id === noteLead.id ? { ...r, notes: noteText } : r));
         setNoteLead(null);
      } catch (err: any) {
         alert(err?.message || 'Izohni saqlashda xatolik');
      } finally {
         setNoteSaving(false);
      }
   };

   const moveLeadToStage = (leadId: string, stage: string) => {
      const lead = demoRequests.find((r: any) => r.id === leadId);
      if (!lead || leadStage(lead) === stage) return;
      if (salesAgentMode && ADMIN_ONLY_STAGES.includes(stage)) return;

      // "Taqsimlanmagan" ga sudrash — biriktirishni BEKOR QILISH.
      // Ustun biriktirishga bog'langani uchun boshqacha bo'lishi mumkin
      // emas: statusni o'zgartirish kartani bu ustunga qaytarmasdi.
      if (stage === 'Inbox') {
         handleAssignLead(leadId, null);
         return;
      }

      // Biriktirilmagan lidni oldinga surib bo'lmaydi: u kimning ishi
      // ekani noma'lum. Sudrash o'rniga kartadagi ro'yxatdan sotuvchi
      // tanlanadi va karta o'zi keyingi ustunga o'tadi.
      if (!lead.salesAgentId) {
         setLeadHint(leadId);
         setTimeout(() => setLeadHint(prev => (prev === leadId ? null : prev)), 3000);
         return;
      }

      // "Bekor" — avval sabab so'raladi, karta sabab saqlangandagina ko'chadi
      if (stage === 'Cancelled') {
         setCancelLead(lead);
         setCancelChoice('');
         setCancelText('');
         return;
      }

      saveLeadStage(lead, stage);
   };

   const saveLeadStage = (lead: any, stage: string, cancelReason?: string) => {
      const patch = cancelReason ? { status: stage, cancelReason } : { status: stage };
      setDemoRequests(prev => prev.map((r: any) => r.id === lead.id ? { ...r, ...patch } : r));
      api.demoRequests.update(lead.id, patch).catch((err: any) => {
         // Saqlanmasa eski holatga qaytaramiz — ekranda yolg'on raqam turmasin
         setDemoRequests(prev => prev.map((r: any) => r.id === lead.id ? { ...r, status: lead.status, cancelReason: lead.cancelReason } : r));
         alert(err?.message || 'Saqlashda xatolik');
      });
   };

   // --- "Bekor" sababi ---
   const CANCEL_REASONS = ['Qimmat', 'Boshqa dasturdan foydalanadi', 'Hozir kerak emas', "Javob bermay qo'ydi", "Adashib ariza qoldirgan", 'Boshqa'];
   const [cancelLead, setCancelLead] = useState<any | null>(null);
   const [cancelChoice, setCancelChoice] = useState('');
   const [cancelText, setCancelText] = useState('');
   const cancelDetail = cancelText.trim();
   const cancelReasonValue = cancelChoice === 'Boshqa'
      ? cancelDetail
      : cancelChoice && [cancelChoice, cancelDetail].filter(Boolean).join(' — ');

   const confirmCancelLead = () => {
      if (!cancelLead || !cancelReasonValue) return;
      saveLeadStage(cancelLead, 'Cancelled', cancelReasonValue);
      setCancelLead(null);
   };

   // --- Sotuvchini chiqarish / qaytarish ---
   const [removeAgent, setRemoveAgent] = useState<any | null>(null);
   const [transferTo, setTransferTo] = useState<string[]>([]);
   const [transferClosed, setTransferClosed] = useState(false);
   const [removeSaving, setRemoveSaving] = useState(false);
   /** null — hali yuklanmoqda */
   const [removeLeads, setRemoveLeads] = useState<any[] | null>(null);

   const openRemoveAgent = (agent: any) => {
      setRemoveAgent(agent);
      setTransferTo([]);
      setTransferClosed(false);
      setRemoveLeads(null);
      api.demoRequests.getAll()
         .then(rows => setRemoveLeads(rows.filter((r: any) => r.salesAgentId === agent.id)))
         .catch((err: any) => { setRemoveAgent(null); alert(err?.message || 'Lidlarni yuklashda xatolik'); });
   };

   const isClosedLead = (r: any) => r.status === 'Booked' || r.status === 'Cancelled';
   const movingCount = (removeLeads || []).filter((r: any) => transferClosed || !isClosedLead(r)).length;

   const confirmRemoveAgent = async () => {
      if (!removeAgent) return;
      setRemoveSaving(true);
      try {
         await api.sales.deactivate(removeAgent.id, transferTo, transferClosed);
         setRemoveAgent(null);
         loadSalesAgents();
      } catch (err: any) {
         alert(err?.message || 'Sotuvchini chiqarishda xatolik');
      } finally {
         setRemoveSaving(false);
      }
   };

   const activateAgent = async (agent: any) => {
      if (!window.confirm(`${agent.name} qayta faollashtirilsinmi?`)) return;
      try {
         await api.sales.activate(agent.id);
         loadSalesAgents();
      } catch (err: any) {
         alert(err?.message || 'Sotuvchini qaytarishda xatolik');
      }
   };
   // Sales Agents State
   const [salesAgents, setSalesAgents] = useState<any[]>([]);

   /**
    * Sana kaliti mahalliy vaqt bo'yicha ("YYYY-MM-DD").
    * toISOString() UTC beradi — Toshkentda ertalab tushgan lid kechagi kunga
    * tushib qolardi.
    */
   const localDayKey = (d: any) => {
      const dt = new Date(d);
      const m = `${dt.getMonth() + 1}`.padStart(2, '0');
      const day = `${dt.getDate()}`.padStart(2, '0');
      return `${dt.getFullYear()}-${m}-${day}`;
   };
   const shiftDay = (daysBack: number) => localDayKey(Date.now() - daysBack * 86400000);

   // --- Qayta qo'ng'iroqlar: kalendar va eslatma ---
   const [nowTs, setNowTs] = useState(() => Date.now());
   useEffect(() => {
      if (!salesAgentMode) return;
      const timer = setInterval(() => setNowTs(Date.now()), 30000);
      return () => clearInterval(timer);
   }, [salesAgentMode]);

   const scheduledLeads = demoRequests
      .filter((r: any) => r.callbackAt)
      .sort((a: any, b: any) => new Date(a.callbackAt).getTime() - new Date(b.callbackAt).getTime());
   const isOverdue = (r: any) => !!r.callbackAt && new Date(r.callbackAt).getTime() <= nowTs;

   const formatCallback = (at: string) => {
      const d = new Date(at);
      const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      const key = localDayKey(d);
      if (key === shiftDay(0)) return `Bugun, ${time}`;
      if (key === shiftDay(-1)) return `Ertaga, ${time}`;
      if (key === shiftDay(1)) return `Kecha, ${time}`;
      return `${d.getDate()}-${tLabel(t, UZ_MONTHS_SHORT[d.getMonth()]).toLowerCase()}, ${time}`;
   };

   const toLocalInputValue = (d: Date) =>
      `${localDayKey(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

   // Rejalashtirish oynasi. lead=null bo'lsa, oynada lid tanlanadi (kalendardan ochilganda).
   const [scheduleOpen, setScheduleOpen] = useState(false);
   const [scheduleLeadId, setScheduleLeadId] = useState('');
   const [scheduleAt, setScheduleAt] = useState('');
   const [scheduleNote, setScheduleNote] = useState('');
   const [scheduleSaving, setScheduleSaving] = useState(false);

   const openSchedule = (lead: any | null, day?: string) => {
      setScheduleLeadId(lead?.id || '');
      setScheduleNote(lead?.callbackNote || '');
      let initial: Date;
      if (lead?.callbackAt) {
         initial = new Date(lead.callbackAt);
      } else {
         // Standart: tanlangan kun soat 10:00, bugun bo'lsa — keyingi to'liq soat
         initial = day ? new Date(`${day}T10:00`) : new Date();
         if (!day || day === shiftDay(0)) {
            const next = new Date();
            next.setMinutes(0, 0, 0);
            next.setHours(next.getHours() + 1);
            if (!day || next > initial) initial = next;
         }
      }
      setScheduleAt(toLocalInputValue(initial));
      setPickMonth(new Date(initial.getFullYear(), initial.getMonth(), 1));
      setScheduleOpen(true);
   };

   const applyCallback = (leadId: string, callbackAt: string | null, callbackNote: string | null) => {
      setDemoRequests(prev => prev.map((r: any) => r.id === leadId ? { ...r, callbackAt, callbackNote } : r));
   };

   const saveSchedule = async () => {
      if (!scheduleLeadId || !scheduleAt) return;
      const when = new Date(scheduleAt);
      if (isNaN(when.getTime())) return;
      setScheduleSaving(true);
      try {
         const res = await api.demoRequests.setCallback(scheduleLeadId, when.toISOString(), scheduleNote);
         applyCallback(scheduleLeadId, res.callbackAt, res.callbackNote);
         setScheduleOpen(false);
      } catch (err: any) {
         alert(err?.message || "Qo'ng'iroq vaqtini saqlashda xatolik");
      } finally {
         setScheduleSaving(false);
      }
   };

   const clearCallback = async (leadId: string) => {
      const lead = demoRequests.find((r: any) => r.id === leadId);
      applyCallback(leadId, null, null);
      try {
         await api.demoRequests.setCallback(leadId, null);
      } catch (err: any) {
         applyCallback(leadId, lead?.callbackAt || null, lead?.callbackNote || null);
         alert(err?.message || 'Xatolik yuz berdi');
      }
   };

   // Eslatma: kirishda bugungi va o'tib ketgan qo'ng'iroqlar ro'yxati, keyin har
   // bir qo'ng'iroq vaqti kelganda alohida. Bir marta ko'rsatilgani qayta chiqmaydi.
   const [reminder, setReminder] = useState<{ title: string; ids: string[] } | null>(null);
   const remindedKeys = React.useRef<Set<string> | null>(null);

   useEffect(() => {
      if (!salesAgentMode || !demoLoaded) return;
      const keyOf = (r: any) => `${r.id}|${r.callbackAt}`;

      if (remindedKeys.current === null) {
         remindedKeys.current = new Set();
         const todayKey = shiftDay(0);
         const agenda = scheduledLeads.filter((r: any) => localDayKey(r.callbackAt) <= todayKey);
         agenda.filter(isOverdue).forEach((r: any) => remindedKeys.current!.add(keyOf(r)));
         if (agenda.length > 0) {
            setReminder({ title: "Bugungi qo'ng'iroqlaringiz", ids: agenda.map((r: any) => r.id) });
         }
         return;
      }

      const due = scheduledLeads.filter((r: any) => isOverdue(r) && !remindedKeys.current!.has(keyOf(r)));
      if (due.length === 0) return;
      due.forEach((r: any) => remindedKeys.current!.add(keyOf(r)));
      setReminder(prev => ({
         title: "Qo'ng'iroq qilish vaqti keldi",
         ids: Array.from(new Set([...(prev?.ids || []), ...due.map((r: any) => r.id)])),
      }));
   }, [salesAgentMode, demoRequests, demoLoaded, nowTs]);

   const reminderLeads = (reminder?.ids || [])
      .map(id => demoRequests.find((r: any) => r.id === id))
      .filter((r: any) => r && r.callbackAt);

   // Kalendar: ko'rinayotgan oy va tanlangan kun
   const [calMonth, setCalMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
   const [calDay, setCalDay] = useState(() => shiftDay(0));

   const UZ_MONTHS_FULL = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr'];
   const UZ_WEEKDAYS = ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'];

   const callsByDay: Record<string, any[]> = {};
   scheduledLeads.forEach((r: any) => {
      const k = localDayKey(r.callbackAt);
      (callsByDay[k] ||= []).push(r);
   });

   // Oy to'ri dushanbadan boshlanadi; oldingi/keyingi oy kunlari bo'sh katak
   const monthCells = (first: Date): (string | null)[] => {
      const lead = (first.getDay() + 6) % 7;
      const daysInMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
      const cells: (string | null)[] = Array(lead).fill(null);
      for (let d = 1; d <= daysInMonth; d++) cells.push(localDayKey(new Date(first.getFullYear(), first.getMonth(), d)));
      while (cells.length % 7) cells.push(null);
      return cells;
   };

   const renderMonthGrid = (
      month: Date,
      setMonth: (fn: (m: Date) => Date) => void,
      selectedKey: string,
      onPick: (key: string) => void,
      opts: { disablePast?: boolean } = {}
   ) => {
      const todayKey = shiftDay(0);
      return (
         <div>
            <div className="flex items-center justify-between mb-2">
               <button type="button" onClick={() => setMonth(m => new Date(m.getFullYear(), m.getMonth() - 1, 1))} className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500" aria-label="Oldingi oy">
                  <ChevronLeft className="w-5 h-5" />
               </button>
               <p className="font-bold text-gray-900 dark:text-white">{UZ_MONTHS_FULL[month.getMonth()]} {month.getFullYear()}</p>
               <button type="button" onClick={() => setMonth(m => new Date(m.getFullYear(), m.getMonth() + 1, 1))} className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500" aria-label="Keyingi oy">
                  <ChevronRight className="w-5 h-5" />
               </button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center">
               {UZ_WEEKDAYS.map(w => <div key={w} className="text-[11px] font-semibold text-gray-400 py-1">{w}</div>)}
               {monthCells(month).map((key, i) => {
                  if (!key) return <div key={`e${i}`} />;
                  const calls = callsByDay[key] || [];
                  const hasOverdue = calls.some(isOverdue);
                  const selected = key === selectedKey;
                  const isToday = key === todayKey;
                  const disabled = !!opts.disablePast && key < todayKey;
                  return (
                     <button
                        type="button"
                        key={key}
                        disabled={disabled}
                        onClick={() => onPick(key)}
                        className={`relative aspect-square rounded-lg text-sm flex flex-col items-center justify-center transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${selected
                           ? 'bg-indigo-600 text-white'
                           : isToday
                              ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300 font-bold'
                              : 'text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700'}`}
                     >
                        {Number(key.slice(8))}
                        {calls.length > 0 && (
                           <span className={`mt-0.5 min-w-[18px] px-1 rounded-full text-[10px] font-bold leading-4 ${selected
                              ? 'bg-white text-indigo-700'
                              : hasOverdue ? 'bg-red-500 text-white' : 'bg-indigo-500 text-white'}`}>
                              {calls.length}
                           </span>
                        )}
                     </button>
                  );
               })}
            </div>
         </div>
      );
   };

   // Oynadagi kalendar: ko'rinayotgan oy
   const [pickMonth, setPickMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
   const TIME_SLOTS: string[] = [];
   for (let h = 9; h <= 20; h++) { TIME_SLOTS.push(`${String(h).padStart(2, '0')}:00`); TIME_SLOTS.push(`${String(h).padStart(2, '0')}:30`); }

   const renderCallRow = (r: any, onAfterAction?: () => void) => {
      const d = new Date(r.callbackAt);
      const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      const overdue = isOverdue(r);
      return (
         <div key={r.id} className={`flex flex-wrap items-start gap-3 p-3 rounded-xl border ${overdue
            ? 'border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-900/20'
            : 'border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800'}`}>
            <div className={`text-sm font-bold tabular-nums w-12 pt-0.5 ${overdue ? 'text-red-600 dark:text-red-400' : 'text-indigo-600 dark:text-indigo-400'}`}>{time}</div>
            <div className="flex-1 min-w-[140px]">
               <p className="font-semibold text-sm text-gray-900 dark:text-white">
                  {r.name}
                  {r.clinicName && <span className="font-normal text-gray-500"> · {r.clinicName}</span>}
               </p>
               <a href={`tel:${r.phone}`} className="text-sm text-gray-600 dark:text-gray-300 hover:text-primary-600">{r.phone}</a>
               {r.callbackNote && <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 whitespace-pre-line">{r.callbackNote}</p>}
               {overdue && localDayKey(r.callbackAt) !== shiftDay(0) && (
                  <p className="text-[11px] text-red-600 dark:text-red-400 mt-1">Muddati o'tgan: {formatCallback(r.callbackAt)}</p>
               )}
            </div>
            <div className="flex items-center gap-1.5">
               <a href={`tel:${r.phone}`} className="flex items-center gap-1 px-2.5 py-1.5 bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold rounded-lg">
                  <Phone className="w-3 h-3" /> {t('auto.Qo\'ng\'iroq')}
               </a>
               <button
                  onClick={() => { clearCallback(r.id); onAfterAction?.(); }}
                  title="Qo'ng'iroq qilindi — rejadan olib tashlash"
                  className="flex items-center gap-1 px-2.5 py-1.5 bg-emerald-100 hover:bg-emerald-200 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300 text-xs font-bold rounded-lg"
               >
                  <Check className="w-3 h-3" /> Qildim
               </button>
               <button
                  onClick={() => { openSchedule(r); onAfterAction?.(); }}
                  title="Boshqa vaqtga ko'chirish"
                  className="p-1.5 text-gray-500 hover:text-primary-600 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg"
               >
                  <Clock className="w-4 h-4" />
               </button>
            </div>
         </div>
      );
   };

   /** Tayyor oraliqlar: tugma bosilganda sanalar shunga qo'yiladi. */
   const LEAD_RANGE_PRESETS: { id: string; label: string; from: () => string; to: () => string }[] = [
      { id: 'today', label: t('auto.Bugun'), from: () => shiftDay(0), to: () => shiftDay(0) },
      { id: 'yesterday', label: t('auto.Kecha'), from: () => shiftDay(1), to: () => shiftDay(1) },
      { id: '7d', label: t('auto.7 kun'), from: () => shiftDay(6), to: () => shiftDay(0) },
      { id: '30d', label: t('auto.30 kun'), from: () => shiftDay(29), to: () => shiftDay(0) },
      { id: 'all', label: t('auto.Hammasi'), from: () => '2000-01-01', to: () => shiftDay(0) },
   ];

   // Statistika oralig'i. Standart — oxirgi 7 kun.
   const [leadFrom, setLeadFrom] = useState<string>(() => shiftDay(6));
   const [leadTo, setLeadTo] = useState<string>(() => shiftDay(0));

   // Lidlar statistikasi: tanlangan sana oralig'i bo'yicha. Hammasi allaqachon
   // yuklangan ro'yxatdan hisoblanadi — yangi so'rov yo'q.
   //
   // Eslatma: lid qachon biriktirilgani saqlanmaydi, shuning uchun sotuvchi
   // ustunidagi raqam lidning BUGUNGI egasini bildiradi.
   const leadStats = React.useMemo(() => {
      const todayKey = localDayKey(Date.now());
      const yesterdayKey = localDayKey(Date.now() - 86400000);
      const weekStart = localDayKey(Date.now() - 6 * 86400000);

      const scoped = demoRequests.filter((r: any) => {
         const d = localDayKey(r.createdAt);
         return d >= leadFrom && d <= leadTo;
      });

      const byStage: Record<string, number> = {};
      let unassigned = 0;
      scoped.forEach((r: any) => {
         const stage = leadStage(r);
         byStage[stage] = (byStage[stage] || 0) + 1;
         if (!r.salesAgentId) unassigned++;
      });

      const byAgent = salesAgents.map((a: any) => {
         const mine = scoped.filter((r: any) => r.salesAgentId === a.id);
         const stages: Record<string, number> = {};
         mine.forEach((r: any) => { const st = leadStage(r); stages[st] = (stages[st] || 0) + 1; });
         return { id: a.id, name: a.name, total: mine.length, stages };
      }).sort((x, y) => y.total - x.total);

      const booked = byStage['Booked'] || 0;
      return {
         scopedTotal: scoped.length,
         today: demoRequests.filter((r: any) => localDayKey(r.createdAt) === todayKey).length,
         yesterday: demoRequests.filter((r: any) => localDayKey(r.createdAt) === yesterdayKey).length,
         week: demoRequests.filter((r: any) => localDayKey(r.createdAt) >= weekStart).length,
         total: demoRequests.length,
         unassigned,
         byStage,
         byAgent,
         conversion: scoped.length ? Math.round((booked / scoped.length) * 100) : 0,
      };
   }, [demoRequests, salesAgents, leadFrom, leadTo]);

   const [isAddSalesModalOpen, setIsAddSalesModalOpen] = useState(false);
   const [newSalesForm, setNewSalesForm] = useState({
      name: '',
      username: '',
      password: '',
      phone: ''
   });
   const [createdSalesCreds, setCreatedSalesCreds] = useState<{ username: string, password: string, name: string } | null>(null);
   const [salesError, setSalesError] = useState<string | null>(null);

   const loadSalesAgents = () => {
      api.sales.getAll()
         .then(setSalesAgents)
         .catch(err => console.error('Sotuvchilarni yuklashda xatolik:', err));
   };

   // Sotuvchilar ro'yxati boshida yuklanadi (klinikani biriktirish dropdown'i uchun kerak),
   // 'sales' tabga o'tilganda esa qayta yangilanadi. Sotuvchi rejimida bu ma'lumot kerak emas
   // (va sotuvchining bu endpointga ruxsati yo'q).
   useEffect(() => {
      if (!salesAgentMode) loadSalesAgents();
   }, []);
   useEffect(() => {
      if (!salesAgentMode && activeTab === 'sales') loadSalesAgents();
   }, [activeTab]);

   // Create Clinic State
   const [isAddClinicModalOpen, setIsAddClinicModalOpen] = useState(false);
   const [newClinicForm, setNewClinicForm] = useState({
      name: '',
      adminName: '',
      username: '',
      password: '',
      phone: '',
      planId: plans.length > 0 ? plans[0].id : '',
      useCustomPrice: false,
      customPrice: 0,
      doctorCount: 1,
      subscriptionType: 'Paid' as 'Paid' | 'Trial'
   });

   // Success modal for credentials
   const [createdClinicCreds, setCreatedClinicCreds] = useState<{ username: string, password: string, name: string } | null>(null);

   // Detail/Edit Modal State
   const [selectedClinic, setSelectedClinic] = useState<Clinic | null>(null);
   const [editClinicData, setEditClinicData] = useState<{ status: string; expiryDate: string; planId: string; subscriptionType: 'Paid' | 'Trial'; customPrice: number; useCustomPrice: boolean; salesAgentId: string; username: string; newPassword: string } | null>(null);

   // Delete Confirmation Modal
   const [deleteConfirmClinic, setDeleteConfirmClinic] = useState<Clinic | null>(null);

   // Nusxa olingan qiymat uchun qisqa vaqtli belgi (qaysi tugma bosilganini bildiradi)
   const [copiedKey, setCopiedKey] = useState<string | null>(null);
   const handleCopy = async (text: string, key: string) => {
      try {
         await navigator.clipboard.writeText(text);
         setCopiedKey(key);
         setTimeout(() => setCopiedKey(null), 1500);
      } catch (e) {
         // Clipboard API yopiq bo'lsa (http yoki eski brauzer) — jimgina o'tkazib yuboramiz
      }
   };

   // Klinikani dentalocal ga ko'chirish fayli (backend/dentalocalExport.ts)
   const [exportingClinicId, setExportingClinicId] = useState<string | null>(null);
   const [dentalocalExportError, setDentalocalExportError] = useState('');
   const handleDentalocalExport = async (clinic: Clinic) => {
      setExportingClinicId(clinic.id);
      setDentalocalExportError('');
      try {
         const blob = await api.clinics.dentalocalExport(clinic.id);
         const slug = String(clinic.name || 'klinika').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'klinika';
         const url = URL.createObjectURL(blob);
         const link = document.createElement('a');
         link.href = url;
         link.download = `DentaCRM-${slug}-${new Date().toISOString().slice(0, 10)}.json.gz`;
         document.body.appendChild(link);
         link.click();
         link.remove();
         setTimeout(() => URL.revokeObjectURL(url), 10_000);
      } catch (e: any) {
         setDentalocalExportError(e?.message || 'Faylni tayyorlab bo\'lmadi');
      } finally {
         setExportingClinicId(null);
      }
   };

   // Password Change Modal
   const [passwordChangeClinic, setPasswordChangeClinic] = useState<Clinic | null>(null);
   const [newPassword, setNewPassword] = useState('');

   // Helper to calculate days remaining
   const getDaysRemaining = (expiry: string) => {
      const today = new Date();
      const exp = new Date(expiry);
      const diff = Math.ceil((exp.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
      return diff;
   };

   const [searchQuery, setSearchQuery] = useState('');
   const [filterStatus, setFilterStatus] = useState<'All' | 'Active' | 'Blocked' | 'Expiring' | 'Expired' | 'NotExpired'>('All');
   const [currentPage, setCurrentPage] = useState(1);
   const itemsPerPage = 10;

   // Sync edit data when selectedClinic changes
   useEffect(() => {
      if (selectedClinic) {
         setEditClinicData({
            status: selectedClinic.status,
            expiryDate: selectedClinic.expiryDate,
            planId: selectedClinic.planId,
            subscriptionType: selectedClinic.subscriptionType,
            customPrice: selectedClinic.customPrice || 0,
            useCustomPrice: selectedClinic.customPrice !== undefined && selectedClinic.customPrice !== null,
            salesAgentId: selectedClinic.salesAgentId || '',
            username: selectedClinic.username || '',
            newPassword: ''
         });
      } else {
         setEditClinicData(null);
      }
   }, [selectedClinic]);

   // Klinikaning oylik narxi: maxsus narx bo'lsa o'sha, bo'lmasa tarif narxi
   const clinicPrice = (c: Clinic) => {
      const plan = plans.find(p => p.id === c.planId);
      return (c.customPrice !== undefined && c.customPrice !== null) ? c.customPrice : (plan?.price || 0);
   };

   // Tushum tahlili (faol klinikalar bo'yicha)
   const activePaidClinics = clinics.filter(c => c.status === 'Active' && c.subscriptionType !== 'Trial');
   const payingClinics = activePaidClinics.filter(c => getDaysRemaining(c.expiryDate) > 0);
   const expiredActiveClinics = activePaidClinics.filter(c => getDaysRemaining(c.expiryDate) <= 0);
   const expiredActiveSum = expiredActiveClinics.reduce((acc, c) => acc + clinicPrice(c), 0);
   const trialActiveCount = clinics.filter(c => c.status === 'Active' && c.subscriptionType === 'Trial').length;
   const freePriceClinics = clinics.filter(c => c.status === 'Active' && c.customPrice === 0);

   // Faqat real to'lovchilar: Active + Paid (Trial emas) + muddati tugamagan
   const totalRevenue = payingClinics.reduce((acc, c) => acc + clinicPrice(c), 0);

   const activeClinics = clinics.filter(c => c.status === 'Active').length;
   const totalClinics = clinics.filter(c => c.status !== 'Blocked').length; // "Total" clinics are now only non-blocked ones
   const blockedCount = clinics.filter(c => c.status === 'Blocked').length;

   // Pre-calculate counts for filters
   const allCount = totalClinics;
   const activeCount = activeClinics;
   const expiringCount = clinics.filter(c => {
      const days = getDaysRemaining(c.expiryDate);
      return days <= 3 && days > 0;
   }).length;
   const expiredCount = clinics.filter(c => getDaysRemaining(c.expiryDate) <= 0).length;
   const notExpiredCount = clinics.filter(c => getDaysRemaining(c.expiryDate) > 0).length;

   // Analytics Calculations
   const expiringSoonCount = expiringCount;

   const newClinicsThisMonth = clinics.filter(c => {
      const start = new Date(c.subscriptionStartDate);
      const now = new Date();
      return start.getMonth() === now.getMonth() && start.getFullYear() === now.getFullYear();
   }).length;

   // Filter & Pagination Logic
   const filteredClinics = clinics.filter(clinic => {
      const matchesSearch =
         clinic.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
         clinic.adminName.toLowerCase().includes(searchQuery.toLowerCase()) ||
         (clinic.username || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
         clinic.phone.includes(searchQuery);

      const daysLeft = getDaysRemaining(clinic.expiryDate);
      const isExpiring = daysLeft <= 3 && daysLeft > 0;
      const isExpired = daysLeft <= 0;
      const isNotExpired = daysLeft > 0;

      // Tab specific filtering
      if (activeTab === 'clinics' && clinic.status === 'Blocked') return false;
      if (activeTab === 'blocked' && clinic.status !== 'Blocked') return false;

      if (filterStatus === 'All') return matchesSearch;
      if (filterStatus === 'Active') return matchesSearch && clinic.status === 'Active';
      if (filterStatus === 'Blocked') return matchesSearch && clinic.status === 'Blocked';
      if (filterStatus === 'Expiring') return matchesSearch && isExpiring;
      if (filterStatus === 'Expired') return matchesSearch && isExpired;
      if (filterStatus === 'NotExpired') return matchesSearch && isNotExpired;

      return matchesSearch;
   });

   const totalPages = Math.ceil(filteredClinics.length / itemsPerPage);
   const paginatedClinics = filteredClinics.slice(
      (currentPage - 1) * itemsPerPage,
      currentPage * itemsPerPage
   );

   const handleAddClinicSubmit = (e: React.FormEvent) => {
      e.preventDefault();

      // Auto generate expiry date
      const date = new Date();

      if (newClinicForm.subscriptionType === 'Trial') {
         date.setDate(date.getDate() + 14);
      } else {
         date.setMonth(date.getMonth() + 1); // Default 1 month for paid
      }

      const expiryDate = date.toISOString().split('T')[0];
      const startDate = new Date().toISOString().split('T')[0];

      onAddClinic({
         name: newClinicForm.name,
         adminName: newClinicForm.adminName,
         username: newClinicForm.username,
         password: newClinicForm.password,
         phone: newClinicForm.phone,
         planId: newClinicForm.planId,
         status: 'Active',
         subscriptionStartDate: startDate,
         expiryDate: expiryDate,
         monthlyRevenue: 0,
         customPrice: newClinicForm.useCustomPrice ? newClinicForm.customPrice : undefined,
         subscriptionType: newClinicForm.subscriptionType
      });

      setCreatedClinicCreds({
         username: newClinicForm.username,
         password: newClinicForm.password,
         name: newClinicForm.name
      });

      setIsAddClinicModalOpen(false);
      setNewClinicForm({ name: '', adminName: '', username: '', password: '', phone: '', planId: plans.length > 0 ? plans[0].id : '', useCustomPrice: false, customPrice: 0, doctorCount: 1, subscriptionType: 'Paid' });
   };

   const generatePassword = () => {
      const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$';
      let pass = '';
      for (let i = 0; i < 10; i++) {
         pass += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      setNewClinicForm(prev => ({ ...prev, password: pass }));
   };

   const handleAddSalesSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setSalesError(null);
      try {
         const res = await api.sales.create(newSalesForm);
         if (res.success) {
            setCreatedSalesCreds({
               username: newSalesForm.username,
               password: newSalesForm.password,
               name: newSalesForm.name
            });
            setIsAddSalesModalOpen(false);
            setNewSalesForm({ name: '', username: '', password: '', phone: '' });
            // Reload sales agents
            const updatedAgents = await api.sales.getAll();
            setSalesAgents(updatedAgents);
         }
      } catch (err: any) {
         setSalesError(err.message || 'Sotuvchini qo\'shishda xatolik yuz berdi');
      }
   };

   const generateSalesPassword = () => {
      const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
      let pass = '';
      for (let i = 0; i < 10; i++) {
         pass += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      setNewSalesForm(prev => ({ ...prev, password: pass }));
   };

   // Management Logic
   const handleExtendSubscription = (months: number) => {
      if (!editClinicData) return;

      const currentExpiry = new Date(editClinicData.expiryDate);
      const now = new Date();

      // If expired, start from today, else extend from current expiry
      const baseDate = currentExpiry < now ? now : currentExpiry;

      baseDate.setMonth(baseDate.getMonth() + months);
      setEditClinicData({
         ...editClinicData,
         expiryDate: baseDate.toISOString().split('T')[0]
      });
   };

   const handleSubscriptionTypeChange = (newType: 'Paid' | 'Trial') => {
      if (!selectedClinic || !editClinicData) return;

      const startDate = new Date(selectedClinic.subscriptionStartDate);
      const newExpiryDate = new Date(startDate);

      if (newType === 'Trial') {
         newExpiryDate.setDate(newExpiryDate.getDate() + 14); // 14 days for trial
      } else {
         newExpiryDate.setMonth(newExpiryDate.getMonth() + 1); // 1 month for paid
      }

      setEditClinicData({
         ...editClinicData,
         subscriptionType: newType,
         expiryDate: newExpiryDate.toISOString().split('T')[0]
      });
   };

   const handleSaveChanges = () => {
      if (selectedClinic && editClinicData) {
         onUpdateClinic(selectedClinic.id, {
            status: editClinicData.status as 'Active' | 'Blocked',
            expiryDate: editClinicData.expiryDate,
            planId: editClinicData.planId,
            subscriptionType: editClinicData.subscriptionType,
            customPrice: editClinicData.useCustomPrice ? editClinicData.customPrice : null,
            salesAgentId: editClinicData.salesAgentId || null,
            // Login/parol faqat super admin uchun; bo'sh parol — eskisi qoladi
            ...(!salesAgentMode && editClinicData.username.trim() && editClinicData.username.trim() !== selectedClinic.username
               ? { username: editClinicData.username.trim() } : {}),
            ...(!salesAgentMode && editClinicData.newPassword.trim() ? { password: editClinicData.newPassword.trim() } : {})
         });
         setSelectedClinic(null);
      }
   };



   const getProgressPercentage = (start: string, end: string) => {
      const startDate = new Date(start).getTime();
      const endDate = new Date(end).getTime();
      const today = new Date().getTime();

      const total = endDate - startDate;
      const elapsed = today - startDate;

      let percent = (elapsed / total) * 100;
      if (percent < 0) percent = 0;
      if (percent > 100) percent = 100;
      return percent;
   };

   return (
      <div className="space-y-6 animate-fade-in">
         {/* Sahifa sarlavhasi ataylab yo'q.
             Bo'limlar yuqoridagi navigatsiyaga ko'chgach, "SaaS Boshqaruv
             Paneli" sarlavhasi hech qanday ma'lumot bermay qo'ydi —
             foydalanuvchi qayerdaligini navigatsiyadagi faol bo'limdan
             ko'rib turadi. U faqat ish maydonini pastga surardi. */}
         {/* OVERVIEW TAB */}
         {activeTab === 'overview' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
               <Card className="p-6 bg-gradient-to-br from-indigo-600 to-purple-700 text-white border-none">
                  <div className="flex justify-between items-start">
                     <div>
                        <p className="text-indigo-100 font-medium">{t('superAdmin.stats.revenue')}</p>
                        <h3 className="text-3xl font-bold mt-2">{totalRevenue.toLocaleString()} UZS</h3>
                        <div className="text-xs text-indigo-200 mt-2 space-y-0.5">
                           <p>{t("auto.{n} ta to'lovchi klinika").replace('{n}', String(payingClinics.length))}</p>
                           {expiredActiveClinics.length > 0 && (
                              <p>Muddati o'tgan: {expiredActiveClinics.length} ta (+{expiredActiveSum.toLocaleString()} UZS kutilmoqda)</p>
                           )}
                           {(trialActiveCount > 0 || freePriceClinics.length > 0) && (
                              <p>Sinovda: {trialActiveCount} ta · Bepul (0 narx): {freePriceClinics.length} ta</p>
                           )}
                        </div>
                     </div>
                     <div className="p-3 bg-white/10 rounded-full backdrop-blur-sm">
                        <CreditCard className="w-6 h-6 text-white" />
                     </div>
                  </div>
               </Card>

               <Card className="p-6">
                  <div className="flex justify-between items-start">
                     <div>
                        <p className="text-gray-500 dark:text-gray-400 font-medium">{t('auto.Jami')} {t('superAdmin.tabs.clinics')}</p>
                        <h3 className="text-3xl font-bold mt-2 text-gray-900 dark:text-white">{totalClinics}</h3>
                        <div className="flex gap-3 mt-3 text-xs">
                           <span className="text-green-600 font-medium flex items-center"><CheckCircle className="w-3 h-3 mr-1" /> {activeClinics} Faol</span>
                           <span className="text-red-500 font-medium flex items-center"><Ban className="w-3 h-3 mr-1" /> {blockedCount} Bloklangan</span>
                        </div>
                     </div>
                     <div className="p-3 bg-primary-50 dark:bg-primary-900/30 rounded-full">
                        <Building2 className="w-6 h-6 text-primary-600 dark:text-primary-400" />
                     </div>
                  </div>
               </Card>

               <Card className="p-6">
                  <div className="flex justify-between items-start">
                     <div>
                        <p className="text-gray-500 dark:text-gray-400 font-medium">Faol {t('superAdmin.tabs.plans')}</p>
                        <div className="mt-3 space-y-2">
                           {plans.map(plan => {
                              const count = clinics.filter(c => c.planId === plan.id && c.status === 'Active').length;
                              return (
                                 <div key={plan.id} className="flex items-center justify-between text-sm w-full gap-8">
                                    <span className="text-gray-700 dark:text-gray-300">{plan.name}</span>
                                    <span className="font-bold text-gray-900 dark:text-white">{count} ta</span>
                                 </div>
                              );
                           })}
                        </div>
                     </div>
                     <div className="p-3 bg-green-50 dark:bg-green-900/30 rounded-full">
                        <TrendingUp className="w-6 h-6 text-green-600 dark:text-green-400" />
                     </div>
                  </div>
               </Card>

               {/* New Analytics Cards */}
               <Card className="p-6">
                  <div className="flex justify-between items-start">
                     <div>
                        <p className="text-gray-500 dark:text-gray-400 font-medium">{t('auto.Muddati Tugayotgan')}</p>
                        <h3 className="text-3xl font-bold mt-2 text-orange-600">{expiringSoonCount}</h3>
                        <p className="text-xs text-gray-500 mt-2">{t('auto.3 kun ichida tugaydiganlar')}</p>
                     </div>
                     <div className="p-3 bg-orange-50 dark:bg-orange-900/30 rounded-full">
                        <Clock className="w-6 h-6 text-orange-600" />
                     </div>
                  </div>
               </Card>

               <Card className="p-6">
                  <div className="flex justify-between items-start">
                     <div>
                        <p className="text-gray-500 dark:text-gray-400 font-medium">{t('auto.Yangi (Bu oy)')}</p>
                        <h3 className="text-3xl font-bold mt-2 text-primary-600">{newClinicsThisMonth}</h3>
                        <p className="text-xs text-gray-500 mt-2">{t("auto.O'tgan oyga nisbatan")} +{newClinicsThisMonth > 0 ? '100%' : '0%'}</p>
                     </div>
                     <div className="p-3 bg-primary-50 dark:bg-primary-900/30 rounded-full">
                        <Users className="w-6 h-6 text-primary-600" />
                     </div>
                  </div>
               </Card>

               <Card className="p-6">
                  <div className="flex justify-between items-start">
                     <div>
                        <p className="text-gray-500 dark:text-gray-400 font-medium">Muddati O'tgan (Faol)</p>
                        <h3 className="text-3xl font-bold mt-2 text-red-600">{expiredActiveClinics.length}</h3>
                        <p className="text-xs text-gray-500 mt-2">
                           {t('auto.Yangilansa oyiga')} +{expiredActiveSum.toLocaleString()} UZS
                        </p>
                        {freePriceClinics.length > 0 && (
                           <p className="text-xs text-gray-400 mt-1">Bepul (maxsus narx 0): {freePriceClinics.length} ta</p>
                        )}
                     </div>
                     <div className="p-3 bg-red-50 dark:bg-red-900/30 rounded-full">
                        <Ban className="w-6 h-6 text-red-600" />
                     </div>
                  </div>
               </Card>

               <DailySignupsChart clinics={clinics} />
            </div>
         )}

         {/* CLINICS TAB */}
         {activeTab === 'clinics' && (
            <Card className="p-6">
               <div className="flex flex-col md:flex-row justify-between items-center mb-6 gap-4">
                  <h3 className="text-lg font-bold text-gray-900 dark:text-white">{t('superAdmin.tabs.clinics')} Ro'yxati</h3>

                  <div className="flex flex-1 w-full md:w-auto gap-3">
                     <div className="relative flex-1 md:w-64">
                        <Input
                           placeholder={t('superAdmin.clinics.search')}
                           value={searchQuery}
                           onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
                           className="w-full"
                        />
                     </div>
                     <select
                        className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm"
                        value={filterStatus}
                        onChange={(e) => { setFilterStatus(e.target.value as any); setCurrentPage(1); }}
                     >
                        <option value="All">Barchasi ({allCount})</option>
                        <option value="NotExpired">Hali tugamagan ({notExpiredCount})</option>
                        <option value="Active">Faol ({activeCount})</option>
                        <option value="Blocked">Bloklangan ({blockedCount})</option>
                        <option value="Expiring">Tugayotganlar ({expiringCount})</option>
                        <option value="Expired">Muddati tugagan ({expiredCount})</option>
                     </select>
                     <Button onClick={() => setIsAddClinicModalOpen(true)}>
                        <Plus className="w-4 h-4 mr-2" /> {t('superAdmin.clinics.add')}
                     </Button>
                  </div>
               </div>

               <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                     <thead className="bg-gray-50 dark:bg-gray-800">
                        <tr>
                           <th className="p-4 font-medium text-gray-500">{t('superAdmin.clinics.thName')}</th>
                           <th className="p-4 font-medium text-gray-500">Login / Telefon</th>
                           <th className="p-4 font-medium text-gray-500">{t('superAdmin.clinics.thPlan')}</th>
                           <th className="p-4 font-medium text-gray-500">{t('superAdmin.clinics.thExpiry')}</th>
                           <th className="p-4 font-medium text-gray-500">{t('superAdmin.clinics.thStatus')}</th>
                           {!salesAgentMode && <th className="p-4 font-medium text-gray-500">{t('auto.Sotuvchi')}</th>}
                           <th className="p-4 font-medium text-gray-500 text-right">{t('superAdmin.clinics.thAction')}</th>
                        </tr>
                     </thead>
                     <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                        {paginatedClinics.length === 0 ? (
                           <tr>
                              <td colSpan={salesAgentMode ? 6 : 7} className="p-8 text-center text-gray-500">
                                 {t('common.noData')}
                              </td>
                           </tr>
                        ) : (
                           paginatedClinics.map(clinic => {
                              const daysLeft = getDaysRemaining(clinic.expiryDate);
                              const isExpiring = daysLeft <= 3 && daysLeft > 0;
                              const isExpired = daysLeft <= 0;

                              return (
                                 <tr
                                    key={clinic.id}
                                    className="hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors cursor-pointer group"
                                    onClick={() => setSelectedClinic(clinic)}
                                 >
                                    <td className="p-4">
                                       <div className="font-medium text-gray-900 dark:text-white group-hover:text-primary-600 transition-colors">{clinic.name}</div>
                                       <div className="text-xs text-gray-500">{clinic.adminName}</div>
                                    </td>
                                    {/* Login va telefon. Qator bosilganda modal ochilgani uchun
                                        bu katakdagi bosishlarni yuqoriga o'tkazmaymiz. */}
                                    <td className="p-4" onClick={e => e.stopPropagation()}>
                                       <div className="flex items-center gap-1.5">
                                          <span className="font-mono text-xs text-gray-900 dark:text-gray-200">
                                             {clinic.username || '—'}
                                          </span>
                                          {clinic.username && (
                                             <button
                                                type="button"
                                                onClick={() => handleCopy(clinic.username, `login-${clinic.id}`)}
                                                title={t('auto.Login\'dan nusxa olish')}
                                                className="p-1 rounded text-gray-400 hover:text-primary-600 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                                             >
                                                {copiedKey === `login-${clinic.id}`
                                                   ? <Check className="w-3.5 h-3.5 text-green-600" />
                                                   : <Copy className="w-3.5 h-3.5" />}
                                             </button>
                                          )}
                                       </div>
                                       {clinic.phone && (
                                          telegramLinkFor(clinic.phone) ? (
                                             <a
                                                href={telegramLinkFor(clinic.phone)!}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                title={t('auto.Telegramda ochish')}
                                                className="mt-0.5 inline-flex items-center gap-1 text-xs text-sky-600 dark:text-sky-400 hover:underline"
                                             >
                                                <Send className="w-3 h-3" />
                                                {clinic.phone}
                                             </a>
                                          ) : (
                                             <div className="mt-0.5 text-xs text-gray-500">{clinic.phone}</div>
                                          )
                                       )}
                                    </td>
                                    <td className="p-4">
                                       <span className={`px-2 py-1 rounded-md text-xs font-bold uppercase
                                    ${clinic.planId === 'trial'
                                             ? 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300'
                                             : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300'
                                          }
                                  `}>
                                          {plans.find(p => p.id === clinic.planId)?.name}
                                       </span>
                                       {clinic.subscriptionType === 'Trial' && (
                                          <span className="ml-2 px-2 py-1 rounded-md text-xs font-bold uppercase bg-primary-100 text-primary-800 dark:bg-primary-900/30 dark:text-primary-300">
                                             {t('auto.TRIAL')}
                                          </span>
                                       )}
                                    </td>
                                    <td className="p-4">
                                       <div className="flex items-center gap-2">
                                          <Calendar className="w-3 h-3 text-gray-400" />
                                          <span className="text-gray-700 dark:text-gray-300 text-xs">
                                             {clinic.subscriptionStartDate} <ArrowRight className="inline w-3 h-3 mx-1" /> {clinic.expiryDate}
                                          </span>
                                       </div>
                                       <div className={`text-xs mt-1 font-medium ${isExpired ? 'text-red-500' : isExpiring ? 'text-orange-500' : 'text-green-500'}`}>
                                          {isExpired ? t('auto.Muddati tugagan') : t('auto.{n} kun qoldi').replace('{n}', String(daysLeft))}
                                       </div>
                                    </td>
                                    <td className="p-4">
                                       <Badge status={clinic.status === 'Active' ? 'active' : 'blocked'} />
                                    </td>
                                    {!salesAgentMode && (
                                       <td className="p-4">
                                          {(() => {
                                             const agent = salesAgents.find((a: any) => a.id === clinic.salesAgentId);
                                             return agent ? (
                                                <span className="px-2 py-1 rounded-md text-xs font-bold bg-violet-50 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300">
                                                   {agent.name}
                                                </span>
                                             ) : <span className="text-xs text-gray-400">—</span>;
                                          })()}
                                       </td>
                                    )}
                                    <td className="p-4 text-right" onClick={(e) => e.stopPropagation()}>
                                       <Button
                                          size="sm"
                                          variant="secondary"
                                          onClick={() => setSelectedClinic(clinic)}
                                       >
                                          {t('superAdmin.clinics.manage')}
                                       </Button>
                                    </td>
                                 </tr>
                              );
                           }))}
                     </tbody>
                  </table>
               </div>

               {/* Pagination Controls */}
               {totalPages > 1 && (
                  <div className="flex justify-between items-center mt-4 pt-4 border-t border-gray-100 dark:border-gray-700">
                     <div className="text-sm text-gray-500">
                        {t('auto.Jami: {n} ta klinika (Sahifa {p} / {t})').replace('{n}', String(filteredClinics.length)).replace('{p}', String(currentPage)).replace('{t}', String(totalPages))}
                     </div>
                     <div className="flex gap-2">
                        <Button
                           variant="secondary"
                           size="sm"
                           onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                           disabled={currentPage === 1}
                        >
                           {t('auto.Ortga')}
                        </Button>
                        <Button
                           variant="secondary"
                           size="sm"
                           onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                           disabled={currentPage === totalPages}
                        >
                           {t('auto.Oldinga')}
                        </Button>
                     </div>
                  </div>
               )}
            </Card>
         )}

         {/* BLOCKED/TRASH TAB */}
         {activeTab === 'blocked' && (
            <Card className="p-6">
               <div className="flex flex-col md:flex-row justify-between items-center mb-6 gap-4">
                  <div>
                     <h3 className="text-lg font-bold text-gray-900 dark:text-white">Bloklangan {t('superAdmin.tabs.clinics')} (Savat)</h3>
                     <p className="text-sm text-gray-500">{t('auto.Ushbu klinikalar bloklangan va tushum hisobiga kirmaydi.')}</p>
                  </div>

                  <div className="flex flex-1 w-full md:w-auto gap-3">
                     <div className="relative flex-1 md:w-64">
                        <Input
                           placeholder={t('superAdmin.clinics.search')}
                           value={searchQuery}
                           onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
                           className="w-full"
                        />
                     </div>
                  </div>
               </div>

               <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                     <thead className="bg-gray-50 dark:bg-gray-800">
                        <tr>
                           <th className="p-4 font-medium text-gray-500">{t('superAdmin.clinics.thName')}</th>
                           <th className="p-4 font-medium text-gray-500">{t('superAdmin.clinics.thPlan')}</th>
                           <th className="p-4 font-medium text-gray-500">{t('auto.Sana')}</th>
                           <th className="p-4 font-medium text-gray-500">{t('superAdmin.clinics.thStatus')}</th>
                           <th className="p-4 font-medium text-gray-500 text-right">{t('superAdmin.clinics.thAction')}</th>
                        </tr>
                     </thead>
                     <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                        {paginatedClinics.length === 0 ? (
                           <tr>
                              <td colSpan={5} className="p-8 text-center text-gray-500">
                                 {t('auto.Bloklangan klinikalar yo\'q')}
                              </td>
                           </tr>
                        ) : (
                           paginatedClinics.map(clinic => (
                              <tr key={clinic.id} className="hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors">
                                 <td className="p-4">
                                    <div className="font-medium text-gray-900 dark:text-white">{clinic.name}</div>
                                    <div className="text-xs text-gray-500">{clinic.phone}</div>
                                 </td>
                                 <td className="p-4">
                                    <span className="px-2 py-1 rounded-md text-xs font-bold uppercase bg-gray-100 text-gray-600">
                                       {plans.find(p => p.id === clinic.planId)?.name}
                                    </span>
                                 </td>
                                 <td className="p-4 text-xs text-gray-500">
                                    {clinic.expiryDate} (tugagan)
                                 </td>
                                 <td className="p-4">
                                    <Badge status="blocked" />
                                 </td>
                                 <td className="p-4 text-right">
                                    <div className="flex justify-end gap-2">
                                          <Button
                                             size="sm"
                                             variant="secondary"
                                             onClick={() => onUpdateClinic(clinic.id, { status: 'Active' })}
                                          >
                                             {t('superAdmin.clinics.activate')}
                                          </Button>
                                    </div>
                                 </td>
                              </tr>
                           ))
                        )}
                     </tbody>
                  </table>
               </div>

               {/* Pagination Controls for Blocked Tab */}
               {totalPages > 1 && (
                  <div className="flex justify-between items-center mt-4 pt-4 border-t border-gray-100 dark:border-gray-700">
                     <div className="text-sm text-gray-500">
                        {t('auto.Jami: {n} ta (Sahifa {p} / {t})').replace('{n}', String(filteredClinics.length)).replace('{p}', String(currentPage)).replace('{t}', String(totalPages))}
                     </div>
                     <div className="flex gap-2">
                        <Button
                           variant="secondary"
                           size="sm"
                           onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                           disabled={currentPage === 1}
                        >
                           {t('auto.Ortga')}
                        </Button>
                        <Button
                           variant="secondary"
                           size="sm"
                           onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                           disabled={currentPage === totalPages}
                        >
                           {t('auto.Oldinga')}
                        </Button>
                     </div>
                  </div>
               )}
            </Card>
         )}

         {/* PLANS TAB */}
         {activeTab === 'plans' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
               {plans.map(plan => {
                  const isStart = plan.id === 'basic'; // 'basic' is START
                  const isPro = plan.id === 'pro';
                  const isBusiness = plan.id === 'business';

                  return (
                     <Card key={plan.id} className="p-6 relative overflow-hidden flex flex-col">
                        <div className="absolute top-0 right-0 p-4 opacity-10">
                           <ShieldCheck className="w-24 h-24" />
                        </div>
                        <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">{plan.name}</h3>
                        <div className="text-3xl font-bold text-primary-600 dark:text-primary-400 mb-6">
                           {plan.price.toLocaleString()} <span className="text-sm text-gray-500 font-normal">{t('auto.UZS/oy')}</span>
                        </div>

                        <div className="space-y-3 flex-1">
                           <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
                              <Users className="w-4 h-4 text-primary-500" />
                              <span>{plan.maxDoctors} {t('superAdmin.plans.maxDoctors')}</span>
                           </div>
                           {plan.features.map((feat, i) => (
                              <div key={i} className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
                                 <CheckCircle className="w-4 h-4 text-green-500" />
                                 <span>{tPlanFeature(t, feat)}</span>
                              </div>
                           ))}

                           {/* Discount Details for START and PRO */}
                           {(isStart || isPro) && (
                              <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-700 space-y-2 text-sm">
                                 <div className="flex justify-between">
                                    <span className="text-gray-500">3 oy (-10%)</span>
                                    <span className="font-medium">{(plan.price * 0.9).toLocaleString()} / oy</span>
                                 </div>
                                 <div className="flex justify-between">
                                    <span className="text-gray-500">6 oy (-15%)</span>
                                    <span className="font-medium">{(plan.price * 0.85).toLocaleString()} / oy</span>
                                 </div>
                                 <div className="flex justify-between">
                                    <span className="text-gray-500">12 oy (-25%)</span>
                                    <span className="font-medium">{(plan.price * 0.75).toLocaleString()} / oy</span>
                                 </div>
                              </div>
                           )}

                           {/* Business Plan Note */}
                           {isBusiness && (
                              <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-700 text-sm text-gray-600 dark:text-gray-400">
                                 <p>10 tadan ortiq shifokor — har bir qo‘shimcha shifokor uchun <strong>50 000 so‘m / oy</strong></p>
                              </div>
                           )}
                        </div>

                        {/* Tarif narxini faqat superadmin o'zgartiradi; sotuvchi uchun ro'yxat ko'rish uchun */}
                        {!salesAgentMode && (
                           <div className="mt-6 pt-4 border-t border-gray-100 dark:border-gray-700">
                              <Button variant="secondary" className="w-full" onClick={() => alert('Tarifni tahrirlash hozircha mavjud emas')}>{t('common.edit')}</Button>
                           </div>
                        )}
                     </Card>
                  );
               })}
            </div>
         )}

         {/* SALES AGENT TAB */}
         {activeTab === 'sales' && (
            <Card className="p-6">
               <div className="flex flex-col md:flex-row justify-between items-center mb-6 gap-4">
                  <div>
                     <h3 className="text-lg font-bold text-gray-900 dark:text-white">Sotuvchilar (Resellers)</h3>
                     <p className="text-sm text-gray-500">{t('auto.Tizimni klinikalar uchun targ\'ib qiluvchi sotuvchilarni boshqarish bo\'limi')}</p>
                  </div>
                  <Button onClick={() => {
                     setSalesError(null);
                     setIsAddSalesModalOpen(true);
                  }}>
                     <Plus className="w-4 h-4 mr-2" /> {t('auto.Yangi Sotuvchi Qo\'shish')}
                  </Button>
               </div>

               <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                     <thead className="bg-gray-50 dark:bg-gray-800">
                        <tr>
                           <th className="p-4 font-medium text-gray-500">{t('auto.Sotuvchi')}</th>
                           <th className="p-4 font-medium text-gray-500">Login (Username)</th>
                           <th className="p-4 font-medium text-gray-500">{t('auto.Telefon')}</th>
                           <th className="p-4 font-medium text-gray-500 text-center">{t('auto.Biriktirilgan Klinikalar')}</th>
                           <th className="p-4 font-medium text-gray-500">{t('auto.Yaratilgan Sana')}</th>
                           <th className="p-4 font-medium text-gray-500">{t('auto.Holat')}</th>
                           <th className="p-4" />
                        </tr>
                     </thead>
                     <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                        {salesAgents.length === 0 ? (
                           <tr>
                              <td colSpan={7} className="p-8 text-center text-gray-500">
                                 {t('auto.Sotuvchilar mavjud emas')}
                              </td>
                           </tr>
                        ) : (
                           salesAgents.map(agent => (
                              <tr key={agent.id} className="hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors">
                                 <td className="p-4 font-medium text-gray-900 dark:text-white">
                                    {agent.name}
                                 </td>
                                 <td className="p-4 font-mono text-primary-600 dark:text-primary-400">
                                    {agent.username}
                                 </td>
                                 <td className="p-4">
                                    {agent.phone}
                                 </td>
                                 <td className="p-4 text-center font-bold text-indigo-600 dark:text-indigo-400">
                                    {agent.clinicCount || 0} ta
                                 </td>
                                 <td className="p-4 text-xs text-gray-500">
                                    {new Date(agent.createdAt).toLocaleDateString('uz-UZ')}
                                 </td>
                                 <td className="p-4">
                                    <Badge status={agent.status === 'Active' ? 'active' : 'blocked'} />
                                 </td>
                                 <td className="p-4 text-right">
                                    {agent.status === 'Active'
                                       ? <Button variant="secondary" onClick={() => openRemoveAgent(agent)}>Chiqarish</Button>
                                       : <Button variant="secondary" onClick={() => activateAgent(agent)}>Qaytarish</Button>}
                                 </td>
                              </tr>
                           ))
                        )}
                     </tbody>
                  </table>
               </div>
            </Card>
         )}

         {/* LEADS (DEMO REQUESTS) TAB */}
         {activeTab === 'leads' && (
            <div className="space-y-4">
               <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                     <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
                        <Inbox className="w-5 h-5 text-emerald-500" /> {salesAgentMode ? 'Mening lidlarim' : 'Lidlar'}
                     </h3>
                     <p className="text-sm text-gray-500">
                        {salesAgentMode
                           ? "Superadmin sizga biriktirgan lidlar. Bog'lanib, holatini yangilab boring."
                           : 'Landing sahifa, Facebook va tashqi manbalar (yuboraman.uz) orqali kelgan lidlar'}
                     </p>
                  </div>
                  <div className="flex items-center gap-2">
                     {/* Taqsimotni ko'rish uchun filtr — faqat superadmin */}
                     {!salesAgentMode && (
                        <select
                           value={leadAgentFilter}
                           onChange={e => setLeadAgentFilter(e.target.value)}
                           className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm text-gray-700 dark:text-gray-200"
                        >
                           <option value="All">Barcha lidlar ({demoRequests.length})</option>
                           <option value="Unassigned">Taqsimlanmagan ({demoRequests.filter((r: any) => !r.salesAgentId).length})</option>
                           {salesAgents.map((a: any) => (
                              <option key={a.id} value={a.id}>
                                 {a.name} ({demoRequests.filter((r: any) => r.salesAgentId === a.id).length})
                              </option>
                           ))}
                        </select>
                     )}
                     <button
                        onClick={() => { setDemoLoading(true); api.demoRequests.getAll().then(setDemoRequests).finally(() => setDemoLoading(false)); }}
                        className="flex items-center gap-2 px-3 py-2 text-sm bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
                     >
                        {t('auto.Yangilash')}
                     </button>
                  </div>
               </div>
               {demoLoading ? (
                  <Card className="p-10 text-center text-gray-400">{t('auto.Yuklanmoqda...')}</Card>
               ) : visibleDemoRequests.length === 0 ? (
                  <Card className="p-10 text-center">
                     <Inbox className="w-12 h-12 text-gray-300 mx-auto mb-3" />
                     <p className="text-gray-500">{salesAgentMode ? t('auto.Sizga hali lid biriktirilmagan') : t("auto.Hali so'rovlar yo'q")}</p>
                     <p className="text-xs text-gray-400 mt-1">
                        {salesAgentMode
                           ? "Superadmin lid biriktirganda shu yerda paydo bo'ladi"
                           : "Landing sahifadan demo so'rov yuborilganda bu yerda ko'rinadi"}
                     </p>
                  </Card>
               ) : (
                  <div className="flex gap-4 overflow-x-auto pb-2">
                     {visibleStages.map(stage => {
                        const stageLeads = visibleDemoRequests.filter((r: any) => leadStage(r) === stage);
                        const isTarget = dragOverStage === stage;
                        return (
                           <div
                              key={stage}
                              onDragOver={e => { e.preventDefault(); setDragOverStage(stage); }}
                              onDragLeave={() => setDragOverStage(prev => prev === stage ? null : prev)}
                              onDrop={e => {
                                 e.preventDefault();
                                 if (draggingLeadId) moveLeadToStage(draggingLeadId, stage);
                                 setDraggingLeadId(null);
                                 setDragOverStage(null);
                              }}
                              className={`w-[320px] shrink-0 rounded-2xl p-2 transition-colors ${isTarget
                                 ? 'bg-primary-50 dark:bg-primary-900/20 ring-2 ring-primary-400'
                                 : 'bg-gray-50 dark:bg-gray-800/50'}`}
                           >
                              <div className="flex items-center gap-2 px-2 py-2.5">
                                 <span className={`w-1.5 h-4 rounded-full ${DEMO_STAGE_BAR[stage]}`} />
                                 <h4 className="text-sm font-bold text-gray-900 dark:text-white">{DEMO_STAGE_LABELS[stage]}</h4>
                                 <span className="text-xs font-bold text-gray-400">{stageLeads.length}</span>
                                 {stage === 'Inbox' && (
                                    <span className="ml-auto text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase">
                                       faqat siz
                                    </span>
                                 )}
                                 {/* Tugagan lidlar sotuvchiga xalaqit bermasin — butun ustunni sotuvchidan yashirish
                                     (faqat superadmin). Hammasi yashirilgan bo'lsa, tugma ularni qaytaradi. */}
                                 {!salesAgentMode && (stage === 'Booked' || stage === 'Cancelled') && stageLeads.length > 0 && (() => {
                                    const open = stageLeads.filter((r: any) => !r.hidden).map((r: any) => r.id);
                                    const hiding = open.length > 0;
                                    const ids = hiding ? open : stageLeads.map((r: any) => r.id);
                                    const ask = hiding
                                       ? `"${DEMO_STAGE_LABELS[stage]}" ustunidagi ${ids.length} ta lid sotuvchidan yashirilsinmi?\n\nSizda ko'rinib turadi, sotuvchiga ko'rinmaydi. Istalgan payt qaytarasiz.`
                                       : `"${DEMO_STAGE_LABELS[stage]}" ustunidagi ${ids.length} ta lid sotuvchiga qaytarilsinmi?`;
                                    return (
                                       <button
                                          type="button"
                                          onClick={() => { if (window.confirm(ask)) setLeadsHidden(ids, hiding); }}
                                          title={hiding ? 'Ustundagi hamma lidni sotuvchidan yashirish' : 'Ustundagi hamma lidni sotuvchiga qaytarish'}
                                          className="ml-auto flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold text-gray-500 hover:text-gray-900 hover:bg-gray-200 dark:text-gray-400 dark:hover:text-white dark:hover:bg-gray-700 transition-colors"
                                       >
                                          {hiding ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                          {hiding ? 'Sotuvchidan yashirish' : 'Sotuvchiga qaytarish'}
                                       </button>
                                    );
                                 })()}
                              </div>

                              {stageLeads.length === 0 ? (
                                 <div className="px-3 py-8 text-center text-xs text-gray-400 border border-dashed border-gray-200 dark:border-gray-700 rounded-xl">
                                    {stage === 'Inbox' ? "Yangi lid yo'q" : "Bo'sh"}
                                 </div>
                              ) : (
                                 <div className="space-y-3">
                                    {stageLeads.map((req: any) => (
                        <Card
                           key={req.id}
                           draggable
                           onDragStart={() => setDraggingLeadId(req.id)}
                           onDragEnd={() => { setDraggingLeadId(null); setDragOverStage(null); }}
                           className={`relative p-4 hover:shadow-md transition-all cursor-grab active:cursor-grabbing ${getAdLeadPlan(req.source)?.border ?? ''} ${draggingLeadId === req.id ? 'opacity-40' : ''}`}
                        >
                           {(() => {
                              const plan = getAdLeadPlan(req.source);
                              // Shu raqamdan oldin nechta ariza bo'lgan: alohida kartalar + eski usulda izohga yozilganlari
                              const earlier = (Number(req.duplicateOf) || 0) + countLeadRepeats(req.notes);
                              if (!plan && earlier === 0 && !req.hidden) return null;
                              return (
                                 <div className="flex flex-wrap items-center gap-2 mb-3">
                                    {plan && (
                                       <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-extrabold tracking-wide ${plan.badge}`}>
                                          <plan.Icon className="w-3.5 h-3.5" /> {plan.label}
                                       </span>
                                    )}
                                    {plan?.russian && (
                                       <span
                                          title="Ruscha sahifadan ariza qoldirgan"
                                          className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[11px] font-extrabold tracking-wide bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300"
                                       >
                                          RU
                                       </span>
                                    )}
                                    {earlier > 0 && (
                                       <span
                                          title={`Shu raqamdan oldin ${earlier} ta ariza bo'lgan`}
                                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-bold bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300"
                                       >
                                          <Copy className="w-3 h-3" /> Dublikat{earlier > 1 ? ` · ${earlier + 1}-marta` : ''}
                                       </span>
                                    )}
                                    {req.hidden && (
                                       <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-bold bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300">
                                          <EyeOff className="w-3 h-3" /> Sotuvchiga ko'rinmaydi
                                       </span>
                                    )}
                                    {plan?.campaign && <span className="text-[11px] text-gray-400 truncate">{plan.campaign}</span>}
                                 </div>
                              );
                           })()}
                           <div className="flex items-start justify-between mb-3">
                              <div className="flex items-center gap-3">
                                 <div className="w-10 h-10 rounded-full bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center text-emerald-700 dark:text-emerald-300 font-bold text-sm">
                                    {req.name ? req.name[0].toUpperCase() : '?'}
                                 </div>
                                 <div>
                                    <p className="font-bold text-gray-900 dark:text-white text-sm flex items-center gap-1.5">
                                       {req.name}
                                       {req.source === 'Facebook' && <Facebook className="w-3.5 h-3.5 text-blue-500" />}                                    </p>
                                    <p className="text-xs text-gray-400">{new Date(req.createdAt).toLocaleDateString('uz-UZ', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' })}</p>
                                 </div>
                              </div>
                              {/* Sotuvchidan yashirish (superadminda karta qoladi) va o'chirish — faqat superadmin */}
                              {!salesAgentMode && (
                                 <div className="flex items-center gap-0.5 shrink-0">
                                    <button
                                       type="button"
                                       onClick={() => setLeadsHidden([req.id], !req.hidden)}
                                       title={req.hidden ? 'Sotuvchiga qaytarish' : 'Sotuvchidan yashirish — sizda ko\'rinib turadi'}
                                       aria-label={req.hidden ? 'Sotuvchiga qaytarish' : 'Sotuvchidan yashirish'}
                                       className="p-1.5 text-gray-400 hover:text-gray-800 hover:bg-gray-100 dark:hover:text-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors"
                                    >
                                       {req.hidden ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                                    </button>
                                    <button
                                       onClick={() => { if (window.confirm('O\'chirishni tasdiqlaysizmi?')) { api.demoRequests.remove(req.id).then(() => setDemoRequests(prev => prev.filter(r => r.id !== req.id))); } }}
                                       className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                                    >
                                       <Trash2 className="w-4 h-4" />
                                    </button>
                                 </div>
                              )}
                           </div>
                           <div className="space-y-1.5 mb-3">
                              <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
                                 <Phone className="w-3.5 h-3.5 text-primary-500 flex-shrink-0" />
                                 <a href={`tel:${req.phone}`} className="hover:text-primary-600 font-medium">{req.phone}</a>
                              </div>
                              {req.clinicName && (
                                 <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
                                    <Building2 className="w-3.5 h-3.5 text-indigo-500 flex-shrink-0" />
                                    <span>{req.clinicName}</span>
                                 </div>
                              )}
                              {req.city && (
                                 <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
                                    <MapPin className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />
                                    <span>{req.city}{req.doctorsCount ? ` · ${req.doctorsCount} ta shifokor` : ''}</span>
                                 </div>
                              )}
                              {/* Izoh — har qanday manba uchun. Bosilsa tahrirlanadi. */}
                              <button
                                 type="button"
                                 onClick={() => openLeadNote(req)}
                                 className="w-full text-left border-t border-gray-100 dark:border-gray-700 pt-1.5 mt-1.5 group/note"
                              >
                                 {req.notes ? (
                                    <span className="block text-xs text-gray-500 dark:text-gray-400 whitespace-pre-line max-h-20 overflow-y-auto group-hover/note:text-primary-600 dark:group-hover/note:text-primary-400" title={req.notes}>
                                       {req.notes}
                                    </span>
                                 ) : (
                                    <span className="flex items-center gap-1.5 text-xs text-gray-400 group-hover/note:text-primary-600 dark:group-hover/note:text-primary-400">
                                       <StickyNote className="w-3.5 h-3.5" /> {t('auto.Izoh qo\'shish')}
                                    </span>
                                 )}
                              </button>
                              {/* Qayta qo'ng'iroq vaqti. Bosilsa o'zgartiriladi. */}
                              <button
                                 type="button"
                                 onClick={() => openSchedule(req)}
                                 className={`w-full flex items-center gap-1.5 text-xs pt-1.5 border-t border-gray-100 dark:border-gray-700 ${req.callbackAt
                                    ? (isOverdue(req) ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-indigo-600 dark:text-indigo-400 font-semibold')
                                    : 'text-gray-400 hover:text-primary-600 dark:hover:text-primary-400'}`}
                              >
                                 <Clock className="w-3.5 h-3.5 flex-shrink-0" />
                                 {req.callbackAt
                                    ? <span className="truncate">Qo'ng'iroq: {formatCallback(req.callbackAt)}{req.callbackNote ? ` · ${req.callbackNote}` : ''}</span>
                                    : <span>Qo'ng'iroqni rejalashtirish</span>}
                              </button>
                           </div>

                           {leadStage(req) === 'Cancelled' && req.cancelReason && (
                              <p className="mb-3 px-2.5 py-1.5 rounded-lg text-xs bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-300 break-words">
                                 <span className="font-bold">Sababi:</span> {req.cancelReason}
                              </p>
                           )}

                           {/* Lidni sotuvchiga taqsimlash. Superadmin o'zgartiradi, sotuvchi faqat
                               o'ziga biriktirilganini ko'radi (backend baribir tekshiradi). */}
                           {!salesAgentMode && (
                              <div className="flex items-center gap-2 mb-3 pt-3 border-t border-gray-100 dark:border-gray-700">
                                 {/* Biriktirilmagan lidni sudrashga urinilganda: sabab shu
                                     yerda, tanlagichning yonida ko'rsatiladi — foydalanuvchi
                                     nima qilish kerakligini o'sha zahoti ko'radi. */}
                                 {leadHint === req.id && (
                                    <span className="absolute -mt-9 text-[11px] px-2 py-1 rounded-lg
                                                     bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                                       {t('auto.Avval sotuvchi tanlang')}
                                    </span>
                                 )}
                                 <Users className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
                                 <select
                                    value={req.salesAgentId || ''}
                                    disabled={assigningLeadId === req.id}
                                    onChange={e => handleAssignLead(req.id, e.target.value || null)}
                                    className={`flex-1 text-xs font-medium px-2 py-1.5 rounded-lg border cursor-pointer disabled:opacity-50 ${
                                       req.salesAgentId
                                          ? 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-300'
                                          : 'border-dashed border-gray-300 bg-transparent text-gray-500 dark:border-gray-600'
                                    }`}
                                 >
                                    <option value="">{t('auto.Taqsimlanmagan')}</option>
                                    {salesAgents.filter((a: any) => a.status === 'Active' || a.id === req.salesAgentId).map((a: any) => (
                                       <option key={a.id} value={a.id}>{a.name}</option>
                                    ))}
                                 </select>
                              </div>
                           )}

                           <div className="flex items-center justify-between">
                              {/* Ustunning o'zi holatni bildiradi; tanlagich sudrab bo'lmaydigan
                                  holatlar (telefon, tor ekran) uchun qoladi */}
                              <select
                                 value={leadStage(req)}
                                 onChange={e => moveLeadToStage(req.id, e.target.value)}
                                 className={`text-xs font-bold px-2.5 py-1 rounded-full border-0 cursor-pointer ${DEMO_STAGE_COLORS[req.status] || 'bg-gray-100 text-gray-700'}`}
                              >
                                 {visibleStages.map(st => (
                                    <option key={st} value={st}>{DEMO_STAGE_LABELS[st]}</option>
                                 ))}
                              </select>
                              <a
                                 href={`tel:${req.phone}`}
                                 className="flex items-center gap-1.5 px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold rounded-lg transition-colors"
                              >
                                 <Phone className="w-3 h-3" /> {t('auto.Qo\'ng\'iroq')}
                              </a>
                           </div>
                        </Card>
                                    ))}
                                 </div>
                              )}
                           </div>
                        );
                     })}
                  </div>
               )}
            </div>
         )}

         {/* --- Sotuvchining qo'ng'iroqlar kalendari --- */}
         {activeTab === 'calendar' && salesAgentMode && (() => {
            const todayKey = shiftDay(0);
            const overdueEarlier = scheduledLeads.filter((r: any) => isOverdue(r) && localDayKey(r.callbackAt) < todayKey);
            const dayCalls = callsByDay[calDay] || [];
            const dayDate = new Date(`${calDay}T00:00`);
            return (
               <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                     <div>
                        <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
                           <Calendar className="w-5 h-5 text-indigo-500" /> Qo'ng'iroqlar kalendari
                        </h3>
                        <p className="text-sm text-gray-500">Lidlarga qachon qayta qo'ng'iroq qilishni rejalashtiring — vaqti kelganda eslatma chiqadi.</p>
                     </div>
                     <Button onClick={() => openSchedule(null, calDay)}>
                        <Plus className="w-4 h-4 mr-1" /> Qo'ng'iroq qo'shish
                     </Button>
                  </div>

                  {overdueEarlier.length > 0 && (
                     <Card className="p-4 border-red-200 dark:border-red-900/60">
                        <p className="text-sm font-bold text-red-600 dark:text-red-400 mb-3">Muddati o'tgan qo'ng'iroqlar ({overdueEarlier.length})</p>
                        <div className="space-y-2">{overdueEarlier.map((r: any) => renderCallRow(r))}</div>
                     </Card>
                  )}

                  <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,420px)_1fr] gap-4">
                     <Card className="p-4">
                        {renderMonthGrid(calMonth, setCalMonth, calDay, setCalDay)}
                        <button
                           onClick={() => { const d = new Date(); setCalMonth(new Date(d.getFullYear(), d.getMonth(), 1)); setCalDay(todayKey); }}
                           className="mt-3 w-full text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                        >
                           Bugunga qaytish
                        </button>
                     </Card>

                     <Card className="p-4">
                        <p className="font-bold text-gray-900 dark:text-white mb-3">
                           {calDay === todayKey ? 'Bugun' : calDay === shiftDay(-1) ? 'Ertaga' : `${dayDate.getDate()}-${UZ_MONTHS_FULL[dayDate.getMonth()].toLowerCase()}`}
                           <span className="ml-2 text-sm font-normal text-gray-400">{dayCalls.length} ta qo'ng'iroq</span>
                        </p>
                        {dayCalls.length === 0 ? (
                           <div className="py-10 text-center">
                              <PhoneCall className="w-10 h-10 text-gray-300 mx-auto mb-2" />
                              <p className="text-sm text-gray-500">Bu kunga qo'ng'iroq rejalashtirilmagan</p>
                              <button onClick={() => openSchedule(null, calDay)} className="mt-2 text-sm font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">
                                 + Qo'ng'iroq qo'shish
                              </button>
                           </div>
                        ) : (
                           <div className="space-y-2">{dayCalls.map((r: any) => renderCallRow(r))}</div>
                        )}
                     </Card>
                  </div>
               </div>
            );
         })()}

         {/* --- Vazifalar: sotuvchi yozadi, superadmin ko'radi --- */}
         {activeTab === 'tasks' && (
            <React.Suspense fallback={<div className="py-14 text-center text-sm text-gray-500 dark:text-gray-400">{t('auto.Yuklanmoqda...')}</div>}>
               <DevTasksPanel isAdmin={!salesAgentMode} />
            </React.Suspense>
         )}

         {/* --- Yordam boti (faqat superadmin) --- */}
         {activeTab === 'support' && !salesAgentMode && (
            <React.Suspense fallback={<div className="py-14 text-center text-sm text-gray-500 dark:text-gray-400">{t('auto.Yuklanmoqda...')}</div>}>
               <SupportPanel />
            </React.Suspense>
         )}

         {/* --- Lidlar statistikasi --- */}
         {/* Lidlar taxtasi kundalik ish uchun; raqamlar va sozlamalar esa
             shu yerda. Ilgari kalit taxtaning tepasida turib, ish maydonini
             pastga surib yuborardi. */}
         {activeTab === 'leadStats' && !salesAgentMode && (
            <div className="space-y-4">
               <div>
                  <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
                     <BarChart3 className="w-5 h-5 text-primary-500" /> {t('auto.Lidlar statistikasi')}
                  </h3>
                  <p className="text-sm text-gray-500">{t('auto.Lidlar oqimi, sotuvchilar bo\'yicha taqsimot va tashqi manba sozlamasi')}</p>
               </div>

               {/* Sana oralig'i: kartalar, bosqichlar va sotuvchilar jadvali shunga qaraydi */}
               <Card className="p-4">
                  <div className="flex flex-wrap items-center gap-3">
                     <div className="flex flex-wrap items-center gap-2">
                        {LEAD_RANGE_PRESETS.map(p => {
                           const active = leadFrom === p.from() && leadTo === p.to();
                           return (
                              <button
                                 key={p.id}
                                 onClick={() => { setLeadFrom(p.from()); setLeadTo(p.to()); }}
                                 className={`px-3 py-1.5 rounded-lg text-sm font-semibold transition-colors ${active
                                    ? 'bg-primary-600 text-white'
                                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600'}`}
                              >
                                 {p.label}
                              </button>
                           );
                        })}
                     </div>
                     <div className="flex items-center gap-2 sm:ml-auto">
                        <input
                           type="date"
                           value={leadFrom}
                           max={leadTo}
                           onChange={e => setLeadFrom(e.target.value)}
                           className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-1.5 text-sm text-gray-700 dark:text-gray-200"
                        />
                        <span className="text-gray-400">—</span>
                        <input
                           type="date"
                           value={leadTo}
                           min={leadFrom}
                           onChange={e => setLeadTo(e.target.value)}
                           className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-1.5 text-sm text-gray-700 dark:text-gray-200"
                        />
                     </div>
                  </div>
               </Card>

               <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  {[
                     { label: t('auto.Oraliqda tushgan'), value: leadStats.scopedTotal, hint: t('auto.Bugun: {a} · Kecha: {b}').replace('{a}', String(leadStats.today)).replace('{b}', String(leadStats.yesterday)), tone: 'text-primary-600 dark:text-primary-400' },
                     { label: t('auto.Taqsimlanmagan'), value: leadStats.unassigned, hint: t('auto.Sotuvchi kutmoqda'), tone: 'text-amber-600 dark:text-amber-400' },
                     { label: t('auto.Oldi (sotuv)'), value: leadStats.byStage['Booked'] || 0, hint: leadStats.conversion + t('auto.% konversiya'), tone: 'text-emerald-600 dark:text-emerald-400' },
                     { label: t('auto.Jami (butun vaqt)'), value: leadStats.total, hint: t('auto.Oxirgi 7 kun: {n}').replace('{n}', String(leadStats.week)), tone: 'text-indigo-600 dark:text-indigo-400' },
                  ].map(card => (
                     <Card key={card.label} className="p-4">
                        <p className="text-xs font-medium text-gray-500 dark:text-gray-400">{card.label}</p>
                        <p className={`mt-1 text-2xl font-bold tabular-nums ${card.tone}`}>{card.value}</p>
                        <p className="text-xs text-gray-400 mt-0.5">{card.hint}</p>
                     </Card>
                  ))}
               </div>

               {/* Bosqichlar bo'yicha */}
               <Card className="p-5">
                  <h4 className="font-bold text-gray-900 dark:text-white mb-3">{t('auto.Bosqichlar bo\'yicha')}</h4>
                  <div className="space-y-2">
                     {DEMO_STAGES.map(stage => {
                        const count = stage === 'Inbox' ? leadStats.unassigned : (leadStats.byStage[stage] || 0);
                        const share = leadStats.scopedTotal ? Math.round((count / leadStats.scopedTotal) * 100) : 0;
                        return (
                           <div key={stage} className="flex items-center gap-3">
                              <span className="w-40 shrink-0 text-sm text-gray-600 dark:text-gray-300">{DEMO_STAGE_LABELS[stage]}</span>
                              <div className="flex-1 h-2 rounded-full bg-gray-100 dark:bg-gray-700 overflow-hidden">
                                 <div className={`h-full rounded-full ${DEMO_STAGE_BAR[stage]}`} style={{ width: `${share}%` }} />
                              </div>
                              <span className="w-16 text-right text-sm font-bold text-gray-900 dark:text-white tabular-nums">{count}</span>
                              <span className="w-12 text-right text-xs text-gray-400 tabular-nums">{share}%</span>
                           </div>
                        );
                     })}
                  </div>
               </Card>

               {/* Sotuvchilar bo'yicha */}
               <Card className="overflow-hidden">
                  <div className="p-4 border-b border-gray-200 dark:border-gray-700">
                     <h4 className="font-bold text-gray-900 dark:text-white">{t('auto.Sotuvchilar bo\'yicha')}</h4>
                     <p className="text-xs text-gray-500">{t('auto.Kimga nechta lid berilgan va ular qaysi bosqichda')}</p>
                  </div>
                  <div className="overflow-x-auto">
                     <table className="w-full text-sm text-left">
                        <thead className="bg-gray-50 dark:bg-gray-800">
                           <tr>
                              <th className="p-3 font-medium text-gray-500">{t('auto.Sotuvchi')}</th>
                              <th className="p-3 font-medium text-gray-500 text-right">{t('auto.Jami')}</th>
                              {['Contacted', 'NoAnswer', 'Thinking', 'Booked', 'Cancelled'].map(st => (
                                 <th key={st} className="p-3 font-medium text-gray-500 text-right whitespace-nowrap">{DEMO_STAGE_LABELS[st]}</th>
                              ))}
                           </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                           {leadStats.byAgent.map(row => (
                              <tr key={row.id} className="hover:bg-gray-50 dark:hover:bg-gray-800/50">
                                 <td className="p-3 font-medium text-gray-900 dark:text-white whitespace-nowrap">{row.name}</td>
                                 <td className="p-3 text-right font-bold tabular-nums text-gray-900 dark:text-white">{row.total}</td>
                                 {['Contacted', 'NoAnswer', 'Thinking', 'Booked', 'Cancelled'].map(st => (
                                    <td key={st} className="p-3 text-right tabular-nums text-gray-600 dark:text-gray-300">{row.stages[st] || 0}</td>
                                 ))}
                              </tr>
                           ))}
                           {leadStats.byAgent.length === 0 && (
                              <tr><td colSpan={7} className="p-6 text-center text-gray-400">{t('auto.Sotuvchi qo\'shilmagan')}</td></tr>
                           )}
                        </tbody>
                     </table>
                  </div>
               </Card>

               {/* Lid manbalari sozlamasi — taxtadan shu yerga ko'chirildi */}
               <Card className="p-5">
                  <h4 className="font-bold text-gray-900 dark:text-white mb-1">{t('auto.Lid manbalari')}</h4>
                  <p className="text-xs text-gray-500 mb-3">{t('auto.Facebook sahifasi va tashqi manba (yuboraman.uz) kaliti')}</p>
                  <div className="flex flex-wrap items-center gap-2">
                     {!salesAgentMode && (
                        fbStatus?.connected ? (
                           <div className="flex items-center gap-2">
                              <span className="flex items-center gap-1.5 px-3 py-2 text-sm bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded-lg font-medium">
                                 <Facebook className="w-4 h-4" /> {fbStatus.pageName}
                              </span>
                              <button
                                 onClick={handleDisconnectFB}
                                 className="px-3 py-2 text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                              >
                                 {t('auto.Uzish')}
                              </button>
                           </div>
                        ) : (
                           <button
                              onClick={handleConnectFB}
                              disabled={isFBLoading}
                              className="flex items-center gap-2 px-3 py-2 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors disabled:opacity-50"
                           >
                              <Facebook className="w-4 h-4" /> {t('auto.Facebook ulash')}
                           </button>
                        )
                     )}
                  </div>
               {/* Tashqi lid manbasi uchun platforma kaliti.
                   Klinika kalitlaridan farqi: bu kalit bilan kelgan lid klinikaning
                   doskasiga emas, shu ro'yxatga (DemoRequest) tushadi. */}
               {/* Integratsiya kaliti amalda bir marta sozlanadi va keyin
                   deyarli ochilmaydi. Lekin u ekran yuqorisidan katta joy
                   egallab, asosiy ish maydonini — lidlar taxtasini — pastga
                   surib yuborardi. Endi yig'ilgan holda turadi. */}
               {!salesAgentMode && <SalesInstagramPanel />}

               {!salesAgentMode && <MetaSignalsPanel />}

               {!salesAgentMode && !leadApiOpen && (
                  <button
                     onClick={() => setLeadApiOpen(true)}
                     className="w-full flex items-center gap-2 px-4 py-2.5 rounded-xl text-left
                                bg-gray-50 dark:bg-gray-800/50 hover:bg-gray-100 dark:hover:bg-gray-800
                                border border-gray-200 dark:border-gray-700 transition-colors"
                  >
                     <Link2 className="w-4 h-4 text-primary-500 shrink-0" />
                     <span className="text-sm font-semibold text-gray-700 dark:text-gray-200">
                        {t('auto.Tashqi lid manbasi')}
                     </span>
                     {leadApiInfo?.apiKey && (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700
                                         dark:bg-emerald-900/40 dark:text-emerald-300">
                           ulangan
                        </span>
                     )}
                     <span className="ml-auto flex items-center gap-1 text-xs text-gray-400">
                        ochish <ChevronDown className="w-3.5 h-3.5" />
                     </span>
                  </button>
               )}

               {!salesAgentMode && leadApiOpen && (
                  <Card className="p-5">
                     <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                        <div className="flex items-center gap-2">
                           <Link2 className="w-5 h-5 text-primary-500" />
                           <div>
                              <h4 className="font-bold text-gray-900 dark:text-white">Tashqi lid manbasi (yuboraman.uz)</h4>
                              <p className="text-xs text-gray-500">{t('auto.Bu kalit orqali kelgan lidlar shu ro\'yxatga tushadi')}</p>
                           </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                           {leadApiInfo?.apiKey ? (
                              <>
                                 <Button variant="secondary" onClick={handleGeneratePlatformKey} disabled={leadApiLoading}>
                                    <RefreshCw className={`w-4 h-4 mr-2 ${leadApiLoading ? 'animate-spin' : ''}`} /> {t('auto.Yangilash')}
                                 </Button>
                                 <Button variant="danger" onClick={handleRevokePlatformKey} disabled={leadApiLoading}>
                                    <Trash2 className="w-4 h-4 mr-2" /> {t('auto.O\'chirish')}
                                 </Button>
                              </>
                           ) : (
                              <Button onClick={handleGeneratePlatformKey} disabled={leadApiLoading}>
                                 <KeyRound className="w-4 h-4 mr-2" /> {t('auto.Kalit yaratish')}
                              </Button>
                           )}

                           {/* Yopish "ochish" bilan BIR XIL joyda — o'ng chekkada.
                               Ilgari u sarlavha yonidagi kichkina havola edi va
                               ko'zga tashlanmasdi: panelni ochish oson, yopish esa
                               qidirishni talab qilardi. */}
                           <button
                              onClick={() => setLeadApiOpen(false)}
                              aria-label={t('auto.Yopish')}
                              className="flex items-center gap-1 px-3 py-2 rounded-lg text-sm
                                         text-gray-500 dark:text-gray-400
                                         hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                           >
                              yopish
                              <ChevronUp className="w-4 h-4" />
                           </button>
                        </div>
                     </div>

                     <label className="block text-xs font-medium text-gray-500 mb-1">{t('auto.So\'rov manzili')}</label>
                     <div className="flex gap-2 mb-3">
                        <code className="flex-1 px-3 py-2 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-xs text-gray-900 dark:text-gray-100 break-all">
                           POST {leadApiInfo?.endpoint || '—'}
                        </code>
                        <Button variant="secondary" onClick={() => leadApiInfo?.endpoint && copyLeadValue(leadApiInfo.endpoint, 'endpoint')} disabled={!leadApiInfo?.endpoint}>
                           {leadCopied === 'endpoint' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                        </Button>
                     </div>

                     <label className="block text-xs font-medium text-gray-500 mb-1">API kalit (X-API-Key)</label>
                     {leadApiInfo?.apiKey ? (
                        <>
                           <div className="flex gap-2">
                              <code className="flex-1 px-3 py-2 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-xs text-gray-900 dark:text-gray-100 break-all">
                                 {leadKeyVisible
                                    ? leadApiInfo.apiKey
                                    : `${leadApiInfo.apiKey.slice(0, 8)}${'•'.repeat(24)}${leadApiInfo.apiKey.slice(-4)}`}
                              </code>
                              <Button variant="secondary" onClick={() => setLeadKeyVisible(v => !v)}>
                                 {leadKeyVisible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                              </Button>
                              <Button variant="secondary" onClick={() => copyLeadValue(leadApiInfo.apiKey as string, 'key')}>
                                 {leadCopied === 'key' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                              </Button>
                           </div>
                           <p className="text-xs text-gray-400 mt-2">
                              Tanib olinadigan maydonlar: ism, telefon, klinika nomi, shahar, shifokorlar soni.
                              Boshqa har qanday maydon lid izohida saqlanadi.
                           </p>
                        </>
                     ) : (
                        <p className="text-sm text-gray-500 px-3 py-2 border border-dashed border-gray-300 dark:border-gray-700 rounded-lg">
                           Kalit yaratilmagan — tashqi manbadan lid qabul qilinmaydi.
                        </p>
                     )}
                  </Card>
               )}
               </Card>
            </div>
         )}

         {/* Lid izohi */}
         <Modal isOpen={!!noteLead} onClose={() => setNoteLead(null)} title={t('auto.Lid izohi')}>
            <div className="space-y-3">
               <p className="text-sm text-gray-500 dark:text-gray-400">
                  <span className="font-semibold text-gray-900 dark:text-white">{noteLead?.name}</span>
                  {noteLead?.phone ? ` · ${noteLead.phone}` : ''}
               </p>
               {noteLead?.source === 'Facebook' && (
                  <p className="text-xs px-3 py-2 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-900/20 dark:text-amber-200 dark:border-amber-800">
                     Bu lid Facebook formasidan kelgan. Quyidagi matn — forma javoblari; o'chirmasdan, ostiga o'z izohingizni yozing.
                  </p>
               )}
               <textarea
                  rows={7}
                  value={noteText}
                  onChange={e => setNoteText(e.target.value)}
                  placeholder="Masalan: ertaga soat 15:00 da qayta qo'ng'iroq qilish kerak"
                  className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-primary/20 outline-none resize-y"
               />
               <div className="flex justify-end gap-2">
                  <Button variant="secondary" onClick={() => setNoteLead(null)} disabled={noteSaving}>{t('auto.Bekor qilish')}</Button>
                  <Button onClick={saveLeadNote} disabled={noteSaving}>{noteSaving ? 'Saqlanmoqda...' : 'Saqlash'}</Button>
               </div>
            </div>
         </Modal>

         {/* "Bekor" sababi — yozilmaguncha lid ko'chmaydi */}
         <Modal isOpen={!!cancelLead} onClose={() => setCancelLead(null)} title="Nega bekor bo'ldi?">
            <div className="space-y-3">
               <p className="text-sm text-gray-500 dark:text-gray-400">
                  <span className="font-semibold text-gray-900 dark:text-white">{cancelLead?.name}</span>
                  {cancelLead?.phone ? ` · ${cancelLead.phone}` : ''}
               </p>
               <div className="flex flex-wrap gap-2">
                  {CANCEL_REASONS.map(reason => (
                     <button
                        key={reason}
                        type="button"
                        onClick={() => setCancelChoice(reason)}
                        aria-pressed={cancelChoice === reason}
                        className={`px-3 py-1.5 rounded-lg text-sm border transition-colors ${cancelChoice === reason
                           ? 'border-red-500 bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300'
                           : 'border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'}`}
                     >
                        {reason}
                     </button>
                  ))}
               </div>
               <textarea
                  rows={3}
                  maxLength={250}
                  value={cancelText}
                  onChange={e => setCancelText(e.target.value)}
                  placeholder={cancelChoice === 'Boshqa' ? 'Sababini yozing (majburiy)' : 'Izoh (ixtiyoriy)'}
                  className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-primary/20 outline-none resize-y"
               />
               <div className="flex justify-end gap-2">
                  <Button variant="secondary" onClick={() => setCancelLead(null)}>Ortga</Button>
                  <Button onClick={confirmCancelLead} disabled={!cancelReasonValue}>Bekorga o'tkazish</Button>
               </div>
            </div>
         </Modal>

         {/* Sotuvchini chiqarish va lidlarini bo'lish */}
         <Modal isOpen={!!removeAgent} onClose={() => setRemoveAgent(null)} title="Sotuvchini chiqarish">
            {(() => {
               const others = salesAgents.filter((a: any) => a.status === 'Active' && a.id !== removeAgent?.id);
               const closedCount = (removeLeads || []).filter(isClosedLead).length;
               return (
                  <div className="space-y-4 text-sm text-gray-600 dark:text-gray-300">
                     <p>
                        <span className="font-semibold text-gray-900 dark:text-white">{removeAgent?.name}</span> tizimga kira olmaydi.
                        Ulagan klinikalari va tarixi saqlanadi.
                     </p>
                     {removeLeads === null ? (
                        <p className="text-gray-400">Lidlar yuklanmoqda...</p>
                     ) : (
                        <>
                           <p>Ochiq lidlar: <b>{removeLeads.length - closedCount}</b> · Oldi va Bekor: <b>{closedCount}</b></p>
                           <div>
                              <p className="mb-2 font-medium text-gray-900 dark:text-white">Lidlari kimga bo'lib berilsin?</p>
                              {others.length === 0 ? (
                                 <p className="text-gray-400">Boshqa faol sotuvchi yo'q.</p>
                              ) : others.map((a: any) => (
                                 <label key={a.id} className="flex items-center gap-2 py-1 cursor-pointer">
                                    <input
                                       type="checkbox"
                                       checked={transferTo.includes(a.id)}
                                       onChange={e => setTransferTo(prev => e.target.checked ? [...prev, a.id] : prev.filter(x => x !== a.id))}
                                    />
                                    {a.name}
                                 </label>
                              ))}
                           </div>
                           {closedCount > 0 && (
                              <label className="flex items-center gap-2 cursor-pointer">
                                 <input type="checkbox" checked={transferClosed} onChange={e => setTransferClosed(e.target.checked)} />
                                 Oldi va Bekor lidlarni ham o'tkazish
                              </label>
                           )}
                           <p className="px-3 py-2 rounded-lg bg-gray-50 dark:bg-gray-800">
                              {transferTo.length > 0
                                 ? `${movingCount} ta lid ${transferTo.length} ta sotuvchiga teng bo'linadi.`
                                 : `Hech kim tanlanmadi: ${movingCount} ta lid "Taqsimlanmagan" ga qaytadi.`}
                           </p>
                        </>
                     )}
                     <div className="flex justify-end gap-2">
                        <Button variant="secondary" onClick={() => setRemoveAgent(null)} disabled={removeSaving}>Ortga</Button>
                        <Button onClick={confirmRemoveAgent} disabled={removeSaving || removeLeads === null}>
                           {removeSaving ? 'Saqlanmoqda...' : 'Chiqarish'}
                        </Button>
                     </div>
                  </div>
               );
            })()}
         </Modal>

         {/* Qayta qo'ng'iroqni rejalashtirish */}
         <Modal isOpen={scheduleOpen} onClose={() => setScheduleOpen(false)} title="Qo'ng'iroqni rejalashtirish" className="max-w-xl">
            {(() => {
               const lead = demoRequests.find((r: any) => r.id === scheduleLeadId);
               const pickable = demoRequests.filter((r: any) => leadStage(r) !== 'Inbox');
               return (
                  <div className="space-y-4">
                     <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Lid</label>
                        <select
                           value={scheduleLeadId}
                           onChange={e => {
                              setScheduleLeadId(e.target.value);
                              const picked = demoRequests.find((r: any) => r.id === e.target.value);
                              if (picked?.callbackNote) setScheduleNote(picked.callbackNote);
                           }}
                           className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm text-gray-900 dark:text-white"
                        >
                           <option value="">Lidni tanlang…</option>
                           {pickable.map((r: any) => (
                              <option key={r.id} value={r.id}>
                                 {r.name} · {r.phone}{r.callbackAt ? ` (${formatCallback(r.callbackAt)})` : ''}
                              </option>
                           ))}
                        </select>
                     </div>
                     {(() => {
                        const pickDay = scheduleAt.slice(0, 10);
                        const pickTime = scheduleAt.slice(11, 16);
                        const nowMs = Date.now();
                        // Shu kunda boshqa lidlarga band qilingan vaqtlar
                        const busy: Record<string, string> = {};
                        (callsByDay[pickDay] || []).forEach((r: any) => {
                           if (r.id === scheduleLeadId) return;
                           const d = new Date(r.callbackAt);
                           busy[`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`] = r.name;
                        });
                        const pickedDate = new Date(`${pickDay}T00:00`);
                        return (
                           <div>
                              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Kun</label>
                              <div className="rounded-xl border border-gray-200 dark:border-gray-700 p-3">
                                 {renderMonthGrid(pickMonth, setPickMonth, pickDay, key => setScheduleAt(`${key}T${pickTime || '10:00'}`), { disablePast: true })}
                              </div>

                              <div className="flex items-center justify-between mt-4 mb-2">
                                 <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
                                    Vaqt{!isNaN(pickedDate.getTime()) && <span className="font-normal text-gray-400"> · {pickedDate.getDate()}-{UZ_MONTHS_FULL[pickedDate.getMonth()].toLowerCase()}</span>}
                                 </label>
                                 <input
                                    type="time"
                                    value={pickTime}
                                    onChange={e => e.target.value && setScheduleAt(`${pickDay}T${e.target.value}`)}
                                    className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-2 py-1 text-sm text-gray-900 dark:text-white"
                                    aria-label="Boshqa vaqt"
                                 />
                              </div>
                              <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
                                 {TIME_SLOTS.map(slot => {
                                    const past = new Date(`${pickDay}T${slot}`).getTime() <= nowMs;
                                    const selected = slot === pickTime;
                                    const busyBy = busy[slot];
                                    return (
                                       <button
                                          key={slot}
                                          type="button"
                                          disabled={past}
                                          onClick={() => setScheduleAt(`${pickDay}T${slot}`)}
                                          title={busyBy ? `Band: ${busyBy}` : undefined}
                                          className={`py-1.5 rounded-lg text-xs font-semibold tabular-nums transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${selected
                                             ? 'bg-indigo-600 text-white'
                                             : busyBy
                                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                                                : 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200 hover:bg-indigo-50 hover:text-indigo-700 dark:hover:bg-indigo-900/40'}`}
                                       >
                                          {slot}
                                       </button>
                                    );
                                 })}
                              </div>
                              {Object.keys(busy).length > 0 && (
                                 <p className="text-[11px] text-gray-400 mt-1.5">Sariq — bu vaqtda boshqa lidga qo'ng'iroq belgilangan</p>
                              )}
                           </div>
                        );
                     })()}
                     <div>
                        <div className="flex flex-wrap gap-1.5">
                           {[
                              { label: '1 soatdan keyin', make: () => { const d = new Date(); d.setHours(d.getHours() + 1); return d; } },
                              { label: 'Ertaga 10:00', make: () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0); return d; } },
                              { label: 'Ertaga 15:00', make: () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(15, 0, 0, 0); return d; } },
                              { label: '3 kundan keyin', make: () => { const d = new Date(); d.setDate(d.getDate() + 3); d.setHours(10, 0, 0, 0); return d; } },
                           ].map(p => (
                              <button key={p.label} type="button" onClick={() => {
                                 const d = p.make();
                                 setScheduleAt(toLocalInputValue(d));
                                 setPickMonth(new Date(d.getFullYear(), d.getMonth(), 1));
                              }}
                                 className="px-2.5 py-1 text-xs rounded-lg bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-indigo-50 hover:text-indigo-700 dark:hover:bg-indigo-900/40">
                                 {p.label}
                              </button>
                           ))}
                        </div>
                     </div>
                     <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Eslatma (ixtiyoriy)</label>
                        <input
                           value={scheduleNote}
                           onChange={e => setScheduleNote(e.target.value)}
                           maxLength={500}
                           placeholder="Masalan: narxlarni so'radi, demo ko'rsatish kerak"
                           className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm text-gray-900 dark:text-white"
                        />
                     </div>
                     <div className="flex flex-wrap justify-between gap-2">
                        {lead?.callbackAt ? (
                           <Button variant="secondary" onClick={() => { clearCallback(lead.id); setScheduleOpen(false); }} disabled={scheduleSaving}>
                              Rejani olib tashlash
                           </Button>
                        ) : <span />}
                        <div className="flex gap-2">
                           <Button variant="secondary" onClick={() => setScheduleOpen(false)} disabled={scheduleSaving}>{t('auto.Bekor qilish')}</Button>
                           <Button onClick={saveSchedule} disabled={scheduleSaving || !scheduleLeadId || !scheduleAt}>
                              {scheduleSaving ? 'Saqlanmoqda...' : 'Saqlash'}
                           </Button>
                        </div>
                     </div>
                  </div>
               );
            })()}
         </Modal>

         {/* Qo'ng'iroq eslatmasi */}
         <Modal isOpen={!!reminder && reminderLeads.length > 0} onClose={() => setReminder(null)} title={reminder?.title || ''} className="max-w-2xl">
            <div className="space-y-3">
               <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
                  <BellRing className="w-4 h-4 text-amber-500" />
                  Quyidagi lidlarga qo'ng'iroq qilishingiz kerak:
               </div>
               <div className="space-y-2">{reminderLeads.map((r: any) => renderCallRow(r, () => {
                  setReminder(prev => prev ? { ...prev, ids: prev.ids.filter(id => id !== r.id) } : prev);
               }))}</div>
               <div className="flex justify-end gap-2 pt-1">
                  <Button variant="secondary" onClick={() => { setReminder(null); setSearchParams({ tab: 'calendar' }); }}>Kalendarni ochish</Button>
                  <Button onClick={() => setReminder(null)}>Tushunarli</Button>
               </div>
            </div>
         </Modal>

         {/* Add Clinic Modal */}
         <Modal isOpen={isAddClinicModalOpen} onClose={() => setIsAddClinicModalOpen(false)} title={t('superAdmin.modals.addClinic')}>
            <form onSubmit={handleAddClinicSubmit} className="space-y-4">
               <Input label={t('superAdmin.clinics.thName')} value={newClinicForm.name} onChange={e => setNewClinicForm({ ...newClinicForm, name: e.target.value })} required />
               <div className="grid grid-cols-2 gap-4">
                  <Input label={t('superAdmin.forms.adminName')} value={newClinicForm.adminName} onChange={e => setNewClinicForm({ ...newClinicForm, adminName: e.target.value })} required />
                  <Input label={t('common.phone')} value={newClinicForm.phone} onChange={e => setNewClinicForm({ ...newClinicForm, phone: e.target.value })} required />
               </div>

               <div className="p-4 bg-gray-50 dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 space-y-4">
                  <h4 className="font-medium text-sm text-gray-900 dark:text-white flex items-center gap-2"><Lock className="w-4 h-4" /> {t('auto.Kirish Ma\'lumotlari')}</h4>
                  <Input label={t('superAdmin.forms.login')} value={newClinicForm.username} onChange={e => setNewClinicForm({ ...newClinicForm, username: e.target.value })} required />
                  <div className="flex items-end gap-2">
                     <Input label={t('auto.Parol')} type="text" value={newClinicForm.password} onChange={e => setNewClinicForm({ ...newClinicForm, password: e.target.value })} required className="flex-1" />
                     <Button type="button" variant="secondary" onClick={generatePassword} className="mb-[1px]">{t('superAdmin.forms.generate')}</Button>
                  </div>
               </div>

               <div className="p-4 bg-primary-50 dark:bg-primary-900/20 rounded-lg border border-primary-200 dark:border-primary-800 space-y-4">
                  <h4 className="font-medium text-sm text-gray-900 dark:text-white flex items-center gap-2">
                     <CreditCard className="w-4 h-4" /> {t('auto.Tarif va Narx')}
                  </h4>

                  <div className="flex gap-4 p-3 bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
                     <label className="flex items-center gap-2 cursor-pointer">
                        <input
                           type="radio"
                           name="subscriptionType"
                           checked={newClinicForm.subscriptionType === 'Paid'}
                           onChange={() => setNewClinicForm({ ...newClinicForm, subscriptionType: 'Paid' })}
                           className="text-primary-600"
                        />
                        <span className="text-sm font-medium text-gray-900 dark:text-white">{t('superAdmin.forms.paid')}</span>
                     </label>
                     <label className="flex items-center gap-2 cursor-pointer">
                        <input
                           type="radio"
                           name="subscriptionType"
                           checked={newClinicForm.subscriptionType === 'Trial'}
                           onChange={() => setNewClinicForm({ ...newClinicForm, subscriptionType: 'Trial' })}
                           className="text-primary-600"
                        />
                        <span className="text-sm font-medium text-gray-900 dark:text-white">{t('superAdmin.forms.trial')}</span>
                     </label>
                  </div>

                  <Select
                     label={t('superAdmin.tabs.plans')}
                     options={plans.map(p => ({ value: p.id, label: `${p.name} - ${p.price.toLocaleString()} UZS` }))}
                     value={newClinicForm.planId}
                     onChange={e => {
                        const planId = e.target.value;
                        setNewClinicForm({
                           ...newClinicForm,
                           planId,
                           // Reset custom price if switching away from business, or set logic
                           useCustomPrice: planId === 'business',
                           customPrice: planId === 'business' ? 590000 : 0
                        });
                     }}
                  />

                  {newClinicForm.planId === 'business' && (
                     <div className="animate-fade-in">
                        <Input
                           label={t('superAdmin.forms.doctorCount')}
                           type="number"
                           value={newClinicForm.doctorCount}
                           onChange={e => {
                              const count = parseInt(e.target.value) || 1;
                              const basePrice = 590000;
                              const extraPrice = 50000;
                              const included = 10;
                              const price = count <= included ? basePrice : basePrice + (count - included) * extraPrice;

                              setNewClinicForm({
                                 ...newClinicForm,
                                 doctorCount: count,
                                 customPrice: price
                              });
                           }}
                           min={1}
                        />
                     </div>
                  )}

                  <div className="flex items-center gap-3 p-3 bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
                     <input
                        type="checkbox"
                        id="useCustomPrice"
                        checked={newClinicForm.useCustomPrice}
                        onChange={(e) => setNewClinicForm({ ...newClinicForm, useCustomPrice: e.target.checked })}
                        className="h-4 w-4 text-primary-600 focus:ring-primary-500 border-gray-300 rounded cursor-pointer"
                     />
                     <label htmlFor="useCustomPrice" className="text-sm font-medium text-gray-700 dark:text-gray-300 cursor-pointer flex-1">
                        {t('superAdmin.forms.customPrice')}
                     </label>
                  </div>

                  {newClinicForm.useCustomPrice && (
                     <div className="animate-fade-in">
                        <Input
                           label={t('superAdmin.forms.customPriceLabel')}
                           type="number"
                           value={newClinicForm.customPrice}
                           onChange={e => setNewClinicForm({ ...newClinicForm, customPrice: parseInt(e.target.value) || 0 })}
                           required
                           placeholder="Masalan: 800000"
                        />
                        <p className="text-xs text-gray-500 mt-1">
                           {t('superAdmin.forms.customPriceHint')}
                        </p>
                     </div>
                  )}
               </div>

               <div className="flex justify-end gap-2 pt-4">
                  <Button type="button" variant="secondary" onClick={() => setIsAddClinicModalOpen(false)}>{t('common.cancel')}</Button>
                  <Button type="submit">{t('superAdmin.forms.create')}</Button>
               </div>
            </form>
         </Modal>

         {/* Clinic Management Modal */}
         {selectedClinic && editClinicData && (
            <Modal isOpen={!!selectedClinic} onClose={() => setSelectedClinic(null)} title={t('superAdmin.modals.manageSubscription')}>
               <div className="space-y-6">
                  <div className="flex justify-between items-start border-b border-gray-100 dark:border-gray-700 pb-4">
                     <div>
                        <h3 className="text-xl font-bold text-gray-900 dark:text-white">{selectedClinic.name}</h3>
                        <p className="text-gray-500 text-sm">@{selectedClinic.username}</p>
                        <p className="text-gray-500 text-sm">{selectedClinic.phone}</p>
                     </div>
                     <div className="text-right">
                        <div className="text-xs text-gray-500">{t('auto.Joriy Holat')}</div>
                        <div className="flex gap-2 justify-end">
                           <Badge status={editClinicData.status === 'Active' ? 'active' : 'blocked'} />
                           {editClinicData.subscriptionType === 'Trial' && (
                              <span className="px-2 py-1 rounded-full text-xs font-bold bg-primary-100 text-primary-800">{t('auto.TRIAL')}</span>
                           )}
                        </div>
                     </div>
                  </div>

                  {/* Subscription Management Section */}
                  <div className="space-y-4">
                     <h4 className="font-medium text-gray-900 dark:text-white flex items-center gap-2">
                        <Clock className="w-4 h-4" /> {t('auto.Muddatni Uzaytirish')}
                     </h4>

                     <div className="grid grid-cols-3 gap-3">
                        <button
                           onClick={() => handleExtendSubscription(1)}
                           className="flex flex-col items-center justify-center p-3 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-primary-50 dark:hover:bg-primary-900/30 hover:border-primary-200 transition-all"
                        >
                           <span className="font-bold text-lg text-primary-600">+1 Oy</span>
                           <span className="text-xs text-gray-500">{t('auto.Uzaytirish')}</span>
                        </button>
                        <button
                           onClick={() => handleExtendSubscription(3)}
                           className="flex flex-col items-center justify-center p-3 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-primary-50 dark:hover:bg-primary-900/30 hover:border-primary-200 transition-all"
                        >
                           <span className="font-bold text-lg text-primary-600">+3 Oy</span>
                           <span className="text-xs text-gray-500">{t('auto.Uzaytirish')}</span>
                        </button>
                        <button
                           onClick={() => handleExtendSubscription(12)}
                           className="flex flex-col items-center justify-center p-3 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-primary-50 dark:hover:bg-primary-900/30 hover:border-primary-200 transition-all"
                        >
                           <span className="font-bold text-lg text-primary-600">+1 Yil</span>
                           <span className="text-xs text-gray-500">{t('auto.Uzaytirish')}</span>
                        </button>
                     </div>

                     <div className="grid grid-cols-2 gap-4 pt-2">
                        <Input
                           label={t('auto.Tugash Sanasi')}
                           type="date"
                           value={editClinicData.expiryDate}
                           onChange={(e) => setEditClinicData({ ...editClinicData, expiryDate: e.target.value })}
                        />
                        <Select
                           label={t('superAdmin.tabs.plans')}
                           value={editClinicData.planId}
                           onChange={(e) => setEditClinicData({ ...editClinicData, planId: e.target.value })}
                           options={plans.map(p => ({ value: p.id, label: p.name }))}
                        />
                     </div>

                     <div className="pt-2">
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">{t('auto.Obuna Turi')}</label>
                        <div className="flex gap-4 p-3 bg-gray-50 dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
                           <label className="flex items-center gap-2 cursor-pointer">
                              <input
                                 type="radio"
                                 name="editSubscriptionType"
                                 checked={editClinicData.subscriptionType === 'Paid'}
                                 onChange={() => handleSubscriptionTypeChange('Paid')}
                                 className="text-primary-600"
                              />
                              <span className="text-sm font-medium text-gray-900 dark:text-white">{t('superAdmin.forms.paid')}</span>
                           </label>
                           <label className="flex items-center gap-2 cursor-pointer">
                              <input
                                 type="radio"
                                 name="editSubscriptionType"
                                 checked={editClinicData.subscriptionType === 'Trial'}
                                 onChange={() => handleSubscriptionTypeChange('Trial')}
                                 className="text-primary-600"
                              />
                              <span className="text-sm font-medium text-gray-900 dark:text-white">Sinov Davri (Trial)</span>
                           </label>
                        </div>
                     </div>
                  </div>

                  <div className="p-4 bg-primary-50 dark:bg-primary-900/20 rounded-lg border border-primary-200 dark:border-primary-800 space-y-4">
                     <h4 className="font-medium text-sm text-gray-900 dark:text-white flex items-center gap-2">
                        <CreditCard className="w-4 h-4" /> {t('auto.Tarif va Narx')}
                     </h4>

                     <div className="flex items-center gap-3 p-3 bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
                        <input
                           type="checkbox"
                           id="editUseCustomPrice"
                           checked={editClinicData.useCustomPrice}
                           onChange={(e) => setEditClinicData({ ...editClinicData, useCustomPrice: e.target.checked })}
                           className="h-4 w-4 text-primary-600 focus:ring-primary-500 border-gray-300 rounded cursor-pointer"
                        />
                        <label htmlFor="editUseCustomPrice" className="text-sm font-medium text-gray-700 dark:text-gray-300 cursor-pointer flex-1">
                           {t('auto.Maxsus narx belgilash')}
                        </label>
                     </div>

                     {editClinicData.useCustomPrice && (
                        <div className="animate-fade-in">
                           <Input
                              label={t('auto.Maxsus oylik to\'lov summasi')}
                              type="number"
                              value={editClinicData.customPrice}
                              onChange={e => setEditClinicData({ ...editClinicData, customPrice: parseInt(e.target.value) || 0 })}
                              required
                              placeholder="Masalan: 800000"
                           />
                           <p className="text-xs text-gray-500 mt-1">
                              {t('auto.Ushbu klinika uchun tarif narxi o\'rniga shu summa hisoblanadi.')}
                           </p>
                        </div>
                     )}
                  </div>

                  {/* Access Control Section */}
                  <div className="p-4 bg-gray-50 dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 space-y-3">
                     <h4 className="font-medium text-sm text-gray-900 dark:text-white flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4" /> {t('auto.Kirish Huquqi')}
                     </h4>
                     <Select
                        label={t('auto.Klinika Statusi')}
                        value={editClinicData.status}
                        onChange={(e) => setEditClinicData({ ...editClinicData, status: e.target.value })}
                        options={[
                           { value: 'Active', label: 'Faol (Ruxsat berilgan)' },
                           { value: 'Blocked', label: 'Bloklangan (Taqiqlangan)' }
                        ]}
                     />
                     {!salesAgentMode && (
                        <>
                           <Select
                              label={t('auto.Sotuvchiga biriktirish')}
                              value={editClinicData.salesAgentId}
                              onChange={(e) => setEditClinicData({ ...editClinicData, salesAgentId: e.target.value })}
                              options={[
                                 { value: '', label: 'Biriktirilmagan' },
                                 ...salesAgents.filter((a: any) => a.status === 'Active' || a.id === editClinicData.salesAgentId).map((a: any) => ({ value: a.id, label: `${a.name} (@${a.username})` }))
                              ]}
                           />
                           <p className="text-xs text-gray-500">
                              {t('auto.Biriktirilgan sotuvchi ushbu klinikani o\'z panelida ko\'radi va obunasini boshqara oladi.')}
                           </p>
                           {/* Kirish ma'lumotlari: login va yangi parol (bo'sh qolsa — o'zgarmaydi) */}
                           <div className="grid grid-cols-2 gap-3 pt-2">
                              <Input
                                 label="Login"
                                 value={editClinicData.username}
                                 onChange={(e) => setEditClinicData({ ...editClinicData, username: e.target.value })}
                              />
                              <Input
                                 label="Yangi parol"
                                 type="text"
                                 placeholder="O'zgarmaydi"
                                 value={editClinicData.newPassword}
                                 onChange={(e) => setEditClinicData({ ...editClinicData, newPassword: e.target.value })}
                              />
                           </div>
                        </>
                     )}
                  </div>

                  {/* Stats Preview */}
                  <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 p-3 rounded-lg flex justify-between items-center text-sm">
                     <span className="text-gray-500">Joriy hisoblangan muddat:</span>
                     <span className={`font-bold ${getDaysRemaining(editClinicData.expiryDate) < 0 ? 'text-red-500' : 'text-green-600'}`}>
                        {editClinicData.expiryDate} ({getDaysRemaining(editClinicData.expiryDate)} kun)
                     </span>
                  </div>

                  {/* dentalocal (kompyuterdagi nusxa) ga ko'chirish — butun baza bitta faylda */}
                  <div className="border border-gray-200 dark:border-gray-700 p-3 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm">
                     <div className="min-w-0">
                        <p className="font-medium text-gray-900 dark:text-white">dentalocal ga ko'chirish</p>
                        <p className="text-gray-500 text-xs">
                           Bemorlar, to'lov va qarzlar, kassa, xodimlar loginlari bilan — bitta fayl. dentalocal: Sozlamalar → Import.
                           {dentalocalExportError && <span className="block text-red-600">{dentalocalExportError}</span>}
                        </p>
                     </div>
                     <Button
                        variant="secondary"
                        className="shrink-0"
                        disabled={exportingClinicId === selectedClinic.id}
                        onClick={() => handleDentalocalExport(selectedClinic)}
                     >
                        <Download className="w-4 h-4 mr-2" />
                        {exportingClinicId === selectedClinic.id ? 'Tayyorlanmoqda…' : 'Faylni yuklab olish'}
                     </Button>
                  </div>

                  {/* Actions */}
                  <div className="pt-4 border-t border-gray-100 dark:border-gray-800 flex justify-between gap-3">
                     <Button
                        variant="secondary"
                        className="bg-orange-50 text-orange-600 hover:bg-orange-100 border-orange-200"
                        onClick={() => {
                           setDeleteConfirmClinic(selectedClinic);
                           setSelectedClinic(null);
                        }}
                     >
                        {t('superAdmin.actions.blockAndTrash')}
                     </Button>
                     <div className="flex gap-3">
                        <Button
                           variant="secondary"
                           onClick={() => {
                              setPasswordChangeClinic(selectedClinic);
                              setSelectedClinic(null);
                           }}
                        >
                           <Lock className="w-4 h-4 mr-2" /> {t('superAdmin.modals.changePassword')}
                        </Button>
                        <Button variant="secondary" onClick={() => setSelectedClinic(null)}>{t('common.cancel')}</Button>
                        <Button variant="primary" onClick={handleSaveChanges}>
                           <Save className="w-4 h-4 mr-2" /> {t('superAdmin.actions.saveChanges')}
                        </Button>
                     </div>
                  </div>
               </div>
            </Modal>
         )
         }

         {/* Credentials Success Modal */}
         <Modal isOpen={!!createdClinicCreds} onClose={() => setCreatedClinicCreds(null)} title={t('superAdmin.modals.successTitle')}>
            <div className="text-center space-y-4">
               <div className="mx-auto w-12 h-12 bg-green-100 rounded-full flex items-center justify-center">
                  <CheckCircle className="w-6 h-6 text-green-600" />
               </div>
               <p className="text-gray-600 dark:text-gray-300">
                  {t('superAdmin.modals.successDesc')}
               </p>
               <div className="bg-gray-100 dark:bg-gray-800 p-4 rounded-lg text-left space-y-2 border border-gray-200 dark:border-gray-700">
                  <div className="flex justify-between">
                     <span className="text-gray-500 text-sm">{t('superAdmin.creds.clinic')}</span>
                     <span className="font-bold text-gray-900 dark:text-white">{createdClinicCreds?.name}</span>
                  </div>
                  <div className="flex justify-between">
                     <span className="text-gray-500 text-sm">{t('superAdmin.creds.login')}</span>
                     <span className="font-mono font-bold text-primary-600">{createdClinicCreds?.username}</span>
                  </div>
                  <div className="flex justify-between">
                     <span className="text-gray-500 text-sm">{t('superAdmin.creds.password')}</span>
                     <span className="font-mono font-bold text-red-600">{createdClinicCreds?.password}</span>
                  </div>
               </div>
               <div className="pt-2">
                  <Button onClick={() => setCreatedClinicCreds(null)} className="w-full">{t('superAdmin.actions.close')}</Button>
               </div>
            </div>
         </Modal>

         {/* Delete (Block) Confirmation Modal */}
         <Modal isOpen={!!deleteConfirmClinic} onClose={() => setDeleteConfirmClinic(null)} title={t('superAdmin.modals.blockClinic')}>
            <div className="text-center space-y-4">
               <div className="mx-auto w-12 h-12 bg-orange-100 rounded-full flex items-center justify-center">
                  <Ban className="w-6 h-6 text-orange-600" />
               </div>
               <h3 className="text-lg font-medium text-gray-900 dark:text-white">{t('common.confirm')}</h3>
               <p className="text-gray-600 dark:text-gray-300">
                  <strong>{deleteConfirmClinic?.name}</strong> {t('superAdmin.modals.blockConfirm')}
               </p>
               <div className="flex justify-center gap-3 pt-4">
                  <Button variant="secondary" onClick={() => setDeleteConfirmClinic(null)}>{t('common.cancel')}</Button>
                  <Button
                     className="bg-orange-600 hover:bg-orange-700 text-white border-none"
                     onClick={() => {
                        if (deleteConfirmClinic) {
                           onDeleteClinic(deleteConfirmClinic.id);
                           setDeleteConfirmClinic(null);
                        }
                     }}
                  >
                     {t('superAdmin.actions.yesBlock')}
                  </Button>
               </div>
            </div>
         </Modal>

         {/* Password Change Modal */}
         <Modal isOpen={!!passwordChangeClinic} onClose={() => { setPasswordChangeClinic(null); setNewPassword(''); }} title={t('superAdmin.modals.changePassword')}>
            <div className="space-y-4">
               <div className="bg-primary-50 dark:bg-primary-900/20 p-4 rounded-lg border border-primary-200 dark:border-primary-800">
                  <p className="text-sm text-primary-800 dark:text-primary-200">
                     <strong>{passwordChangeClinic?.name}</strong> {t('superAdmin.modals.passwordDesc')}
                  </p>
               </div>
               <div className="flex items-end gap-2">
                  <Input
                     label={t('superAdmin.forms.newPassword')}
                     type="text"
                     value={newPassword}
                     onChange={(e) => setNewPassword(e.target.value)}
                     required
                     className="flex-1"
                  />
                  <Button
                     type="button"
                     variant="secondary"
                     onClick={() => {
                        const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$';
                        let pass = '';
                        for (let i = 0; i < 10; i++) {
                           pass += chars.charAt(Math.floor(Math.random() * chars.length));
                        }
                        setNewPassword(pass);
                     }}
                     className="mb-[1px]"
                  >
                     {t('superAdmin.forms.generate')}
                  </Button>
               </div>
               <div className="flex justify-end gap-3 pt-4">
                  <Button variant="secondary" onClick={() => { setPasswordChangeClinic(null); setNewPassword(''); }}>{t('common.cancel')}</Button>
                  <Button
                     onClick={() => {
                        if (passwordChangeClinic && newPassword) {
                           onUpdateClinic(passwordChangeClinic.id, { password: newPassword });
                           setPasswordChangeClinic(null);
                           setNewPassword('');
                        }
                     }}
                     disabled={!newPassword}
                  >
                     {t('auto.Parolni Saqlash')}
                  </Button>
               </div>
            </div>
         </Modal>

         {/* Add Sales Agent Modal */}
         <Modal isOpen={isAddSalesModalOpen} onClose={() => setIsAddSalesModalOpen(false)} title="Yangi Sotuvchi (Reseller) Qo'shish">
            <form onSubmit={handleAddSalesSubmit} className="space-y-4">
               {salesError && (
                  <div className="p-3 bg-red-100 border border-red-200 text-red-700 text-sm rounded-lg">
                     {salesError}
                  </div>
               )}
               <Input
                  label={t('auto.F.I.SH.')}
                  value={newSalesForm.name}
                  onChange={e => setNewSalesForm({ ...newSalesForm, name: e.target.value })}
                  required
               />
               <div className="grid grid-cols-2 gap-4">
                  <Input
                     label={t('auto.Telefon raqami')}
                     value={newSalesForm.phone}
                     onChange={e => setNewSalesForm({ ...newSalesForm, phone: e.target.value })}
                     required
                  />
                  <Input
                     label="Login (Username)"
                     value={newSalesForm.username}
                     onChange={e => setNewSalesForm({ ...newSalesForm, username: e.target.value })}
                     required
                  />
               </div>
               
               <div className="flex items-end gap-2">
                  <Input
                     label={t('auto.Parol')}
                     type="text"
                     value={newSalesForm.password}
                     onChange={e => setNewSalesForm({ ...newSalesForm, password: e.target.value })}
                     required
                     className="flex-1"
                  />
                  <Button type="button" variant="secondary" onClick={generateSalesPassword} className="mb-[1px]">
                     {t('auto.Generatsiya qilish')}
                  </Button>
               </div>

               <div className="flex justify-end gap-3 pt-4 border-t border-gray-100 dark:border-gray-700">
                  <Button type="button" variant="secondary" onClick={() => setIsAddSalesModalOpen(false)}>
                     {t('auto.Bekor qilish')}
                  </Button>
                  <Button type="submit">
                     {t('auto.Saqlash')}
                  </Button>
               </div>
            </form>
         </Modal>

         {/* Sales Agent Created Credentials Modal */}
         <Modal isOpen={!!createdSalesCreds} onClose={() => setCreatedSalesCreds(null)} title={t('auto.Sotuvchi Muvaffaqiyatli Yaratildi')}>
            <div className="space-y-4 text-center">
               <div className="mx-auto w-12 h-12 bg-green-100 rounded-full flex items-center justify-center">
                  <ShieldCheck className="w-6 h-6 text-green-600" />
               </div>
               <div>
                  <h3 className="text-lg font-medium text-gray-900 dark:text-white flex items-center justify-center gap-1">{t('auto.Kirish Ma\'lumotlari')}</h3>
                  <p className="text-sm text-gray-500">Sotuvchi {createdSalesCreds?.name} uchun tizimga kirish ma'lumotlari:</p>
               </div>
               <div className="p-4 bg-gray-50 dark:bg-gray-800 rounded-lg text-left space-y-2 border border-gray-200 dark:border-gray-700">
                  <div>
                     <span className="text-xs text-gray-400">Login:</span>
                     <span className="block font-mono font-bold text-gray-800 dark:text-gray-200">{createdSalesCreds?.username}</span>
                  </div>
                  <div>
                     <span className="text-xs text-gray-400">Parol:</span>
                     <span className="block font-mono font-bold text-red-600">{createdSalesCreds?.password}</span>
                  </div>
               </div>
               <div className="pt-2">
                  <Button onClick={() => setCreatedSalesCreds(null)} className="w-full">{t('auto.Yopish')}</Button>
               </div>
            </div>
         </Modal>

         {/* Platform Facebook Page Selection Modal */}
         <Modal isOpen={isFBPageModalOpen} onClose={() => setIsFBPageModalOpen(false)} title={t('auto.Facebook Sahifasini Tanlang')}>
            <div className="space-y-3">
               <p className="text-sm text-gray-500">Lidlar qabul qilinadigan sahifani tanlang — undan kelgan Lead Ads murojaatlari shu paneldagi Lidlar bo'limiga tushadi.</p>
               <div className="space-y-2 max-h-80 overflow-y-auto">
                  {fbPages.map(page => (
                     <button
                        key={page.id}
                        onClick={() => handleSelectFBPage(page)}
                        className="w-full flex items-center gap-3 p-3 rounded-lg border border-gray-200 dark:border-gray-700 hover:border-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors text-left"
                     >
                        <div className="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-900/40 flex items-center justify-center text-blue-600 dark:text-blue-300 flex-shrink-0">
                           <Facebook className="w-5 h-5" />
                        </div>
                        <div>
                           <p className="font-medium text-gray-900 dark:text-white text-sm">{page.name}</p>
                           <p className="text-xs text-gray-400">ID: {page.id}</p>
                        </div>
                     </button>
                  ))}
                  {fbPages.length === 0 && (
                     <div className="text-center py-8">
                        <Facebook className="w-10 h-10 text-gray-300 mx-auto mb-2" />
                        <p className="text-sm text-gray-500">{t('auto.Sahifalar topilmadi. Facebook akkauntingizda sahifa administratori ekanligingizni tekshiring.')}</p>
                     </div>
                  )}
               </div>
               <div className="flex justify-end pt-2">
                  <Button variant="secondary" onClick={() => setIsFBPageModalOpen(false)}>{t('auto.Yopish')}</Button>
               </div>
            </div>
         </Modal>
      </div >
   );
};
