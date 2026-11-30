// Numbers for the Telegram Mini App HUD. Same sleep/freshness code as the JARVIS tools, compiled for the browser.
import { phanTichNgu } from "./ngu.js";
import { formatLocal } from "./sheet.js";
import { tomTat } from "./tomtat.js";
/** The sleep chart axis runs from 18:00 the day before the wake date to 14:00 on it. */
const TRUC_TU_PHUT = 18 * 60;
const TRUC_DAI_PHUT = 20 * 60;
const SO_DEM = 14;
const GRAB = "com.grabtaxi.driver2";
const CHROME = "com.android.chrome";
const phut = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
/** Bed time for the phone: wake time minus 8 h 30 (Bộ nhớ rule). */
export function gioCatMay(gioDay) {
    const m = (phut(gioDay) - 510 + 1440) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
/** Position of a 'HH:mm' clock time on the axis (0..1); `homTruoc` = on the day before the wake date. */
function viTri(hhmm, homTruoc) {
    const m = phut(hhmm) + (homTruoc ? 0 : 1440) - TRUC_TU_PHUT;
    return Math.min(1, Math.max(0, m / TRUC_DAI_PHUT));
}
export function duLieuHud(snap, now, gioDay) {
    const homNay = formatLocal(now).slice(0, 10);
    const kq = phanTichNgu(snap.sleep, gioDay, homNay, SO_DEM);
    const giacChinh = new Map();
    for (const r of snap.sleep) {
        const cu = snap.sleep.find((x) => x.wake_date === r.wake_date && Number(x.asleep_min) > Number(r.asleep_min));
        if (!cu)
            giacChinh.set(r.wake_date, r.bed_time);
    }
    const dem = kq.dem.map((d) => {
        const bed = d.ngu === null ? null : giacChinh.get(d.ngay) ?? null;
        return {
            ...d,
            tu: bed === null || d.ngu === null ? null : viTri(d.ngu, bed.slice(0, 10) < d.ngay),
            den: d.day === null ? null : viTri(d.day, false),
        };
    });
    const t = tomTat(snap, now);
    const ngay7 = [];
    for (let i = 6; i >= 0; i--) {
        const ngay = new Date(Date.parse(`${homNay}T00:00:00Z`) - i * 86400_000).toISOString().slice(0, 10);
        const apps = snap.screen_apps.filter((r) => r.date === ngay);
        const coApp = apps.length > 0;
        const tong = (pkg) => apps.filter((r) => r.package === pkg).reduce((s, r) => s + (Number(r.minutes) || 0), 0);
        ngay7.push({
            ngay,
            chrome: coApp ? tong(CHROME) : null,
            grab: coApp ? tong(GRAB) : null,
            manHinh: coApp ? t.tongPhutManHinh[ngay] ?? 0 : null,
            buoc: t.buocChan[ngay] ?? null,
        });
    }
    return {
        canhBao: t.canhBao,
        doMoi: t.doMoi,
        ngu: {
            ...kq,
            dem,
            gioDay,
            gioCatMay: gioCatMay(gioDay),
            mocDay: viTri(gioDay, false),
            mocCat: viTri(gioCatMay(gioDay), phut(gioCatMay(gioDay)) >= TRUC_TU_PHUT),
        },
        ngay7,
    };
}
