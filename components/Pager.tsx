import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

interface PagerProps {
  /** 0 dan boshlanadi */
  page: number;
  pageSize: number;
  total: number;
  onChange: (page: number) => void;
}

/** Uzun ro'yxat ostidagi sahifalash: "51–100 / 5234" va oldingi/keyingi. Bitta sahifaga sig'sa ko'rinmaydi. */
export const Pager: React.FC<PagerProps> = ({ page, pageSize, total, onChange }) => {
  const { t } = useLanguage();
  if (total <= pageSize) return null;
  const lastPage = Math.ceil(total / pageSize) - 1;
  const buttonClass = 'inline-flex items-center gap-1 h-9 px-3 rounded-md border border-gray-300 dark:border-gray-700 text-sm font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors disabled:opacity-40 disabled:pointer-events-none';
  return (
    <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3 border-t border-gray-200 dark:border-gray-700">
      <span className="text-sm text-gray-500 dark:text-gray-400 tabular-nums">
        {page * pageSize + 1}–{Math.min(total, (page + 1) * pageSize)} / {total}
      </span>
      <div className="flex gap-2">
        <button type="button" className={buttonClass} disabled={page === 0} onClick={() => onChange(page - 1)}>
          <ChevronLeft className="w-4 h-4" /> {t('pager.prev')}
        </button>
        <button type="button" className={buttonClass} disabled={page >= lastPage} onClick={() => onChange(page + 1)}>
          {t('pager.next')} <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
