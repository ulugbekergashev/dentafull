import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle, Instagram, Loader2 } from 'lucide-react';
import { Button, Card } from './Common';
import { useLanguage } from '../context/LanguageContext';
import { api, type InstagramStatus } from '../services/api';

/**
 * Sozlamalar → Integratsiyalar → Xabarlar: klinika o'z Instagram'ini bir tugma bilan
 * ulaydi. Mijoz Direct'ga yozsa — DentaCRM AI javob beradi, telefon raqami yozilsa lid.
 * Meta ilovasi serverda sozlanmagan bo'lsa (IG_APP_ID) — karta ko'rinmaydi.
 */

const TEXT = {
    uz: {
        title: 'Instagram Direct',
        subtitle: "Mijozlar Direct'ga yozganda AI darhol javob beradi va qabulga yozadi",
        about: "Instagram professional (Business yoki Creator) akkauntingizni ulang. Mijoz yozsa, AI klinika narxlari va ish vaqti asosida javob beradi; telefon raqamini qoldirsa — Lidlar bo'limida yangi lid paydo bo'ladi va Telegram'ga xabar keladi.",
        connect: "Instagram'ni ulash",
        connecting: 'Instagram oynasi ochildi…',
        connected: 'ulangan',
        autoReply: 'AI avtomatik javob beradi',
        autoReplyHint: "O'chirsangiz, xabarlar faqat saqlanadi — javobni o'zingiz yozasiz. Siz Instagram'dan o'zingiz javob yozsangiz, AI o'sha suhbatda 2 soat jim turadi.",
        disconnect: 'Uzish',
        confirmDisconnect: "Instagram uzilsinmi? AI Direct'ga javob berishni to'xtatadi.",
        popupBlocked: "Brauzer oynani to'sib qo'ydi — qalqib chiquvchi oynalarga ruxsat bering.",
        error: 'Xatolik',
    },
    ru: {
        title: 'Instagram Direct',
        subtitle: 'ИИ сразу отвечает клиентам в Direct и записывает на приём',
        about: 'Подключите профессиональный аккаунт Instagram (Business или Creator). Когда клиент пишет, ИИ отвечает по ценам и графику клиники; если клиент оставит номер телефона — в разделе Лиды появится новый лид и придёт уведомление в Telegram.',
        connect: 'Подключить Instagram',
        connecting: 'Открыто окно Instagram…',
        connected: 'подключён',
        autoReply: 'ИИ отвечает автоматически',
        autoReplyHint: 'Если выключить — сообщения только сохраняются, отвечаете вы сами. Если вы сами ответите из Instagram, ИИ молчит в этом диалоге 2 часа.',
        disconnect: 'Отключить',
        confirmDisconnect: 'Отключить Instagram? ИИ перестанет отвечать в Direct.',
        popupBlocked: 'Браузер заблокировал окно — разрешите всплывающие окна.',
        error: 'Ошибка',
    },
};

interface Props {
    /** SUPER_ADMIN boshqa klinika nomidan ishlaganda kerak; oddiy foydalanuvchida server o'zi biladi */
    clinicId?: string;
    canEdit: boolean;
}

export const InstagramCard: React.FC<Props> = ({ clinicId, canEdit }) => {
    const { language } = useLanguage();
    const tx = TEXT[language === 'ru' ? 'ru' : 'uz'];
    const [status, setStatus] = useState<InstagramStatus | null>(null);
    const [busy, setBusy] = useState(false);
    const [waiting, setWaiting] = useState(false);
    const [error, setError] = useState('');

    const load = useCallback(async () => {
        try {
            setStatus(await api.instagram.status(clinicId));
        } catch {
            setStatus(null);
        }
    }, [clinicId]);

    useEffect(() => { load(); }, [load]);

    // Instagram oynasi natijani shu yerga xabar qiladi (instagram/routes.ts → resultPage)
    useEffect(() => {
        const onMessage = (e: MessageEvent) => {
            if (e.data?.type !== 'IG_CONNECTED') return;
            setWaiting(false);
            load();
        };
        window.addEventListener('message', onMessage);
        return () => window.removeEventListener('message', onMessage);
    }, [load]);

    const run = async (fn: () => Promise<unknown>) => {
        setBusy(true);
        setError('');
        try {
            await fn();
            await load();
        } catch (e: any) {
            setError(e?.message || tx.error);
        } finally {
            setBusy(false);
        }
    };

    const connect = () => {
        // Oyna bosish paytining o'zida ochiladi: so'rovdan keyin ochilsa Safari/iOS uni to'sadi
        const popup = window.open('about:blank', 'instagram-connect', 'width=520,height=720');
        if (!popup) { setError(tx.popupBlocked); return; }
        run(async () => {
            try {
                const { url } = await api.instagram.connectUrl(clinicId);
                popup.location.href = url;
            } catch (e) {
                popup.close();
                throw e;
            }
            setWaiting(true);
        // Oyna yopilsa (xabar kelmasa ham) — holat qayta o'qiladi
            const timer = window.setInterval(() => {
                if (popup.closed) { window.clearInterval(timer); setWaiting(false); load(); }
            }, 1000);
        });
    };

    if (!status?.available) return null;

    return (
        <Card className="p-6">
            <div className="flex items-center gap-4 mb-4">
                <div className="p-3 rounded-xl text-white" style={{ background: 'linear-gradient(45deg,#f58529,#dd2a7b,#8134af)' }}>
                    <Instagram className="w-8 h-8" />
                </div>
                <div>
                    <h3 className="text-xl font-bold text-gray-900 dark:text-white">{tx.title}</h3>
                    <p className="text-sm text-gray-500">{tx.subtitle}</p>
                </div>
            </div>

            {!status.connected ? (
                <div className="bg-gray-50 dark:bg-gray-800/50 p-6 rounded-2xl border border-gray-100 dark:border-gray-700">
                    <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">{tx.about}</p>
                    <div className="flex items-center gap-3">
                        <Button onClick={connect} disabled={!canEdit || busy || waiting}>
                            {busy || waiting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Instagram className="w-4 h-4 mr-2" />}
                            {tx.connect}
                        </Button>
                        {waiting && <span className="text-sm text-gray-500">{tx.connecting}</span>}
                    </div>
                </div>
            ) : (
                <div className="space-y-4">
                    <div className="flex items-center justify-between p-4 bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-100 dark:border-emerald-800/40 rounded-xl">
                        <div className="flex items-center gap-3">
                            <CheckCircle className="w-5 h-5 text-emerald-500" />
                            <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">@{status.username} — {tx.connected}</p>
                        </div>
                        {canEdit && (
                            <Button variant="secondary" disabled={busy} onClick={() => { if (window.confirm(tx.confirmDisconnect)) run(() => api.instagram.disconnect(clinicId)); }}>
                                {tx.disconnect}
                            </Button>
                        )}
                    </div>
                    {status.problem && (
                        <div className="flex items-start gap-2 p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/40 rounded-xl text-sm text-amber-800 dark:text-amber-200">
                            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                            <span>{status.problem}</span>
                        </div>
                    )}
                    <label className="flex items-start gap-3 cursor-pointer">
                        <input
                            type="checkbox"
                            className="mt-1 w-4 h-4"
                            checked={status.autoReply}
                            disabled={!canEdit || busy}
                            onChange={e => { const v = e.target.checked; run(() => api.instagram.setAutoReply(v, clinicId)); }}
                        />
                        <span>
                            <span className="block text-sm font-semibold text-gray-900 dark:text-white">{tx.autoReply}</span>
                            <span className="block text-xs text-gray-500">{tx.autoReplyHint}</span>
                        </span>
                    </label>
                </div>
            )}
            {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
        </Card>
    );
};
