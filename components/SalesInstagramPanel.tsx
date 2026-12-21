import React, { useEffect, useState } from 'react';
import { AlertCircle, ChevronDown, ChevronUp, Instagram, Trash2 } from 'lucide-react';
import { Button, Card } from './Common';
import { api } from '../services/api';
import { SalesInstagramMode, SalesInstagramStatus } from '../types';

// SuperAdmin > Lidlar: DentaCRM'ning o'z Instagram'iga yozganlarga AI javobi (Zernio orqali).
// Yangi ulanganda «Sinov» rejimida turadi — AI mijozlarga egasi ruxsat bermaguncha yozmaydi.

const MODES: { id: SalesInstagramMode; label: string; hint: string }[] = [
  { id: 'off', label: 'O\'chiq', hint: 'AI hech kimga yozmaydi. Telefon raqami yozilsa, baribir Lidlarga tushadi.' },
  { id: 'test', label: 'Sinov', hint: 'AI faqat sinov suhbatiga javob beradi. Boshlash uchun o\'z akkauntingizdan Direct\'ga «test» deb yozing.' },
  { id: 'all', label: 'Hammaga', hint: 'AI har bir yozganga javob beradi. Suhbatga o\'zingiz yozsangiz, AI o\'sha suhbatda 2 soat jim turadi.' },
];

const formatWhen = (iso: string) =>
  new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

const badgeOf = (status: SalesInstagramStatus | null): { text: string; className: string } => {
  const green = 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300';
  const amber = 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300';
  const red = 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300';
  if (!status?.connected) return { text: 'ulanmagan', className: amber };
  if (status.problem) return { text: 'muammo bor', className: red };
  if (status.mode === 'all') return { text: 'hammaga javob beryapti', className: green };
  return { text: status.mode === 'test' ? 'sinovda' : 'o\'chiq', className: amber };
};

export const SalesInstagramPanel: React.FC = () => {
  const [status, setStatus] = useState<SalesInstagramStatus | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isCancelled = false;
    api.adminSalesInstagram.status()
      .then((s) => { if (!isCancelled) setStatus(s); })
      .catch(() => { /* panel "ulanmagan" ko'rinishida qoladi */ });
    return () => { isCancelled = true; };
  }, [isOpen]);

  const run = async (action: () => Promise<SalesInstagramStatus>, failText: string): Promise<void> => {
    setIsSaving(true);
    setError(null);
    try {
      setStatus(await action());
      setApiKey('');
    } catch (err: any) {
      setError(err?.message || failText);
    } finally {
      setIsSaving(false);
    }
  };

  const connect = () => run(() => api.adminSalesInstagram.connect(apiKey.trim()), 'Ulab bo\'lmadi');

  const changeMode = (mode: SalesInstagramMode) => {
    if (mode === 'all' && !window.confirm('AI endi Instagram\'ga yozgan har bir odamga o\'zi javob beradi. Yoqamizmi?')) return;
    void run(() => api.adminSalesInstagram.setMode(mode), 'Rejim o\'zgarmadi');
  };

  const disconnect = () => {
    if (!window.confirm('Instagram uziladi: AI javob bermaydi va xabarlar DentaCRM\'ga kelmaydi. Davom etasizmi?')) return;
    void run(() => api.adminSalesInstagram.disconnect(), 'Uzib bo\'lmadi');
  };

  const badge = badgeOf(status);
  const currentMode = MODES.find((m) => m.id === status?.mode);

  if (!isOpen) {
    return (
      <button
        onClick={() => setIsOpen(true)}
        className="w-full flex items-center gap-2 px-4 py-2.5 rounded-xl text-left
                   bg-gray-50 dark:bg-gray-800/50 hover:bg-gray-100 dark:hover:bg-gray-800
                   border border-gray-200 dark:border-gray-700 transition-colors"
      >
        <Instagram className="w-4 h-4 text-primary-500 shrink-0" />
        <span className="text-sm font-semibold text-gray-700 dark:text-gray-200">Instagram AI javobchi</span>
        <span className={`text-[11px] px-2 py-0.5 rounded-full ${badge.className}`}>{badge.text}</span>
        <span className="ml-auto flex items-center gap-1 text-xs text-gray-400">
          ochish <ChevronDown className="w-3.5 h-3.5" />
        </span>
      </button>
    );
  }

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div className="flex items-start gap-2">
          <Instagram className="w-5 h-5 text-primary-500 mt-0.5" />
          <div>
            <h4 className="font-bold text-gray-900 dark:text-white flex flex-wrap items-center gap-2">
              Instagram AI javobchi
              <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${badge.className}`}>{badge.text}</span>
            </h4>
            <p className="text-xs text-gray-500 max-w-xl">
              {status?.connected && status.username ? `@${status.username}: ` : ''}
              Direct'ga yozganlarga AI sotuv menejeri javob beradi. Telefon raqamini yozsa, shu yerdagi Lidlarga tushadi.
            </p>
          </div>
        </div>
        <button
          onClick={() => setIsOpen(false)}
          aria-label="Yopish"
          className="flex items-center gap-1 px-3 py-2 rounded-lg text-sm text-gray-500 dark:text-gray-400
                     hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
        >
          yopish <ChevronUp className="w-4 h-4" />
        </button>
      </div>

      {status?.problem && (
        <p className="mb-4 flex items-start gap-1.5 text-sm text-red-600">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" /> {status.problem}
        </p>
      )}

      {status?.connected ? (
        <>
          <div role="group" aria-label="AI kimga javob beradi" className="flex flex-wrap gap-2">
            {MODES.map((m) => (
              <button
                key={m.id}
                onClick={() => changeMode(m.id)}
                disabled={isSaving || m.id === status.mode}
                aria-pressed={m.id === status.mode}
                className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium border transition-colors ${m.id === status.mode
                  ? 'bg-primary-600 border-primary-600 text-white'
                  : 'border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50'}`}
              >
                {m.label}
              </button>
            ))}
          </div>
          {currentMode && <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">{currentMode.hint}</p>}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-gray-500">
              {status.lastEventAt ? `Oxirgi xabar: ${formatWhen(status.lastEventAt)}` : 'Server ishga tushgandan beri hali xabar kelmadi'}
              {status.mode === 'test' && ` · sinov suhbatlari: ${status.testChats}`}
            </p>
            <Button variant="danger" onClick={disconnect} disabled={isSaving}>
              <Trash2 className="w-4 h-4 mr-2" /> Uzish
            </Button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          <input
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="Zernio API kaliti"
            aria-label="Zernio API kaliti"
            className="flex-1 min-w-[240px] px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-gray-700
                       bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 outline-none focus:border-primary-500"
          />
          <Button onClick={connect} disabled={isSaving || !apiKey.trim()}>
            {isSaving ? 'Tekshirilmoqda...' : 'Ulash'}
          </Button>
        </div>
      )}

      {error && (
        <p className="mt-3 flex items-start gap-1.5 text-sm text-red-600">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" /> {error}
        </p>
      )}
    </Card>
  );
};
