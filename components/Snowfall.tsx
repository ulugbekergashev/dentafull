import React, { useMemo } from 'react';
import { isSnowSeason } from '../utils/snowSeason';

/**
 * Qor yuki o'lchangan (Intel UHD, 70 dona): sekundiga 60 kadr — grafik jarayon bitta yadroning ~44% ini oladi,
 * 24 kadr — ~13%; canvas esa asosiy oqimni ham band qiladi. Shuning uchun:
 *  - animatsiya faqat transform — uni brauzerning grafik qismi yuritadi, JavaScript ishlamaydi;
 *  - hamma dona bir paytda, sekundiga FPS marta siljiydi (steps va kechikish 1/FPS ga karrali);
 *  - tebranish CSS o'zgaruvchisi emas, tayyor yo'llar: o'zgaruvchi uslubni qayta hisoblatib, yukni 2 baravar oshirardi.
 */
const FPS = 24;
/** Yo'l bo'laklari: x — sinus bo'yicha tebranish, y — tepadan pastga */
const SEGMENTS = 16;
/** Tebranish kengligi, px — har biriga bitta yo'l; manfiysi teskari tomondan boshlaydi */
const SWAYS = [8, -12, 16, -20];
const pathCss = (sway: number) => Array.from({ length: SEGMENTS + 1 }, (_, i) => {
  const part = i / SEGMENTS;
  return `${part * 100}% { transform: translate3d(${(sway * Math.sin(part * Math.PI * 4)).toFixed(1)}px, ${(-3 + 106 * part).toFixed(2)}vh, 0); }`;
}).join(' ');
const SNOW_CSS = `
${SWAYS.map((sway, i) => `@keyframes denta-snow-${i} { ${pathCss(sway)} }`).join('\n')}
.denta-flake { position: absolute; top: 0; border-radius: 9999px; will-change: transform; animation-iteration-count: infinite; }
@media (prefers-reduced-motion: reduce) { .denta-snow { display: none; } }
`;

const between = (min: number, max: number) => min + Math.random() * (max - min);

const makeFlakeStyle = (color: string): React.CSSProperties => {
  const size = between(2.5, 7);
  // Kattasi "yaqinroq" — tezroq tushadi (22–42 s)
  const steps = Math.round(((46 - size * 3.4 + between(-4, 4)) * FPS) / SEGMENTS);
  const frames = steps * SEGMENTS;
  return {
    left: `${between(0, 100).toFixed(2)}%`,
    width: size,
    height: size,
    opacity: between(0.45, 0.95),
    background: `radial-gradient(circle, rgb(${color}) 55%, rgba(${color},0) 100%)`,
    animationName: `denta-snow-${Math.floor(Math.random() * SWAYS.length)}`,
    animationTimingFunction: `steps(${steps})`,
    animationDuration: `${(frames / FPS).toFixed(4)}s`,
    // Manfiy kechikish: qor boshidanoq butun ekranga sochilgan turadi
    animationDelay: `-${(Math.floor(between(0, frames)) / FPS).toFixed(4)}s`,
  };
};

interface SnowfallProps {
  /** Qor rangi "r,g,b": och fonda oq qor ko'rinmaydi, shuning uchun och ko'k beriladi */
  color: string;
  flakes: number;
  /** Qatlam (kontent orqasida yoki ustida) va qaysi ekranlarda ko'rinishi */
  className: string;
}

/**
 * Yog'ayotgan qor. Bosishlarni o'tkazib yuboradi, mavsumdan tashqarida chiqmaydi (utils/snowSeason),
 * "harakatni kamaytirish" yoqilgan qurilmada ko'rinmaydi.
 */
export const Snowfall: React.FC<SnowfallProps> = ({ color, flakes, className }) => {
  const styles = useMemo(() => (isSnowSeason() ? Array.from({ length: flakes }, () => makeFlakeStyle(color)) : []), [color, flakes]);
  if (styles.length === 0) return null;
  return (
    <div aria-hidden="true" data-snow="fall" className={`denta-snow fixed inset-0 overflow-hidden pointer-events-none ${className}`}>
      <style>{SNOW_CSS}</style>
      {styles.map((style, i) => <span key={i} className="denta-flake" style={style} />)}
    </div>
  );
};

/** Logotip (tish) ustidagi qor qalpog'i. Ota element `relative` bo'lishi kerak */
export const SnowCap: React.FC = () => (isSnowSeason() ? (
  <svg viewBox="0 0 100 100" aria-hidden="true" data-snow="" className="absolute inset-0 w-full h-full overflow-visible pointer-events-none">
    <path
      d="M3 24C0 10 12 -4 30 -4C39 -4 46 1 50 6C54 1 61 -4 70 -4C88 -4 100 10 97 24C95 31 88 31 86 25C83 33 74 34 71 26C68 31 61 30 59 24C56 32 46 33 43 25C40 30 33 30 31 25C27 34 18 33 15 25C12 31 5 31 3 24Z"
      fill="#FFFFFF" stroke="#BFDBFE" strokeWidth="3" strokeLinejoin="round"
    />
  </svg>
) : null);
