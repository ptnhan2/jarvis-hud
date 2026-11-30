// Shrink a Sheet snapshot to what JARVIS needs, so a tool call stays cheap in tokens.
import { doMoi } from "./sheet.js";
/** Apps always kept, however small: Chrome is mostly Facebook, driver2 is time on the Grab app. */
export const APP_LUON_GIU = ["com.android.chrome", "com.grabtaxi.driver2", "com.facebook.katana", "com.facebook.lite"];
const SO_APP_MOI_NGAY = 10;
export function tomTat(snap, now) {
    const moi = doMoi(snap.status, now);
    const ngayApps = new Map();
    for (const r of snap.screen_apps) {
        const list = ngayApps.get(r.date) ?? [];
        list.push({ app: r.app, package: r.package, phut: Number(r.minutes) || 0, last_used: r.last_used });
        ngayApps.set(r.date, list);
    }
    const ungDung = {};
    const tongPhutManHinh = {};
    for (const [ngay, list] of [...ngayApps].sort(([a], [b]) => (a < b ? -1 : 1))) {
        list.sort((a, b) => b.phut - a.phut);
        tongPhutManHinh[ngay] = list.reduce((s, a) => s + a.phut, 0);
        ungDung[ngay] = list.filter((a, i) => i < SO_APP_MOI_NGAY || APP_LUON_GIU.includes(a.package));
    }
    const buocChan = {};
    for (const d of snap.daily)
        if (d.steps !== "")
            buocChan[d.date] = Number(d.steps);
    return {
        canhBao: moi.cu
            ? `Dữ liệu điện thoại ngừng về từ ${moi.lanCuoi ?? "(chưa từng có)"} — kiểm tra app Life Dashboard`
            : null,
        doMoi: moi,
        ungDung,
        tongPhutManHinh,
        buocChan,
    };
}
