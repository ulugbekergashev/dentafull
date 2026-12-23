/**
 * Qishki bezak (qor) mavsumi: 15-dekabrdan 15-yanvargacha, ikkala kun ham kiradi.
 * Har yili o'zi yoqiladi va o'zi o'chadi — kodga tegish shart emas.
 */
export function isSnowSeason(date: Date = new Date()): boolean {
    const month = date.getMonth();
    const day = date.getDate();
    return (month === 11 && day >= 15) || (month === 0 && day <= 15);
}

const SNOW_KEY = 'denta_snow';

/** Shuncha yoki undan kam yadroli kompyuterda qor o'zi yoqilmaydi — bezak ishni sekinlashtirmasin */
const WEAK_CORES = 2;

/** Qor yoqiqmi: foydalanuvchi ❄ tugma bilan tanlagani, tanlamagan bo'lsa — kuchsiz bo'lmagan qurilmada yoqiq */
export function readSnowOn(cores: number = navigator.hardwareConcurrency || 4): boolean {
    const byDefault = cores > WEAK_CORES;
    try {
        const saved = localStorage.getItem(SNOW_KEY);
        return saved ? saved === 'on' : byDefault;
    } catch { return byDefault; }
}

export function saveSnowOn(on: boolean): void {
    try { localStorage.setItem(SNOW_KEY, on ? 'on' : 'off'); } catch { /* saqlanmasa ham ishlaydi */ }
}
