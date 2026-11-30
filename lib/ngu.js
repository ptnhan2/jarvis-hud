/** A wake-up counts as on target when it is at most this many minutes after the target time. */
export const NGUONG_DAT_PHUT = 30;
const phutTrongNgay = (hhmm) => {
    const [h, m] = hhmm.split(":").map(Number);
    return h * 60 + m;
};
/** 'YYYY-MM-DD' minus n days. */
const truNgay = (ngay, n) => new Date(Date.parse(`${ngay}T00:00:00Z`) - n * 86400_000).toISOString().slice(0, 10);
export function phanTichNgu(rows, gioDay, homNay, soNgay) {
    const giacChinh = new Map();
    for (const r of rows) {
        const cu = giacChinh.get(r.wake_date);
        if (!cu || Number(r.asleep_min) > Number(cu.asleep_min))
            giacChinh.set(r.wake_date, r);
    }
    const mucTieu = phutTrongNgay(gioDay);
    const dem = [];
    for (let i = soNgay - 1; i >= 0; i--) {
        const ngay = truNgay(homNay, i);
        const r = giacChinh.get(ngay);
        // A wake time that cannot be read is missing data, never a failed day.
        if (!r || !/^\d{2}:\d{2}$/.test(r.wake_time.slice(11, 16))) {
            dem.push({ ngay, ngu: null, day: null, nguPhut: null, lechPhut: null, dat: null });
            continue;
        }
        const day = r.wake_time.slice(11, 16);
        const lechPhut = phutTrongNgay(day) - mucTieu;
        dem.push({
            ngay,
            ngu: r.bed_time ? r.bed_time.slice(11, 16) : null,
            day,
            nguPhut: r.asleep_min === "" ? null : Number(r.asleep_min),
            lechPhut,
            dat: lechPhut <= NGUONG_DAT_PHUT,
        });
    }
    const coDuLieu = dem.filter((d) => d.dat !== null);
    let chuoiDat = 0;
    for (let i = coDuLieu.length - 1; i >= 0 && coDuLieu[i].dat; i--)
        chuoiDat++;
    const lech = coDuLieu.map((d) => d.lechPhut);
    const tb = lech.length ? lech.reduce((a, b) => a + b, 0) / lech.length : null;
    const gioDayPhut = coDuLieu.map((d) => phutTrongNgay(d.day));
    let doLechChuan = null;
    if (gioDayPhut.length >= 2) {
        const m = gioDayPhut.reduce((a, b) => a + b, 0) / gioDayPhut.length;
        doLechChuan = Math.round(Math.sqrt(gioDayPhut.reduce((a, x) => a + (x - m) ** 2, 0) / gioDayPhut.length));
    }
    return {
        dem,
        soNgayDat: coDuLieu.filter((d) => d.dat).length,
        soNgayCoDuLieu: coDuLieu.length,
        chuoiDat,
        lechTBPhut: tb === null ? null : Math.round(tb),
        doLechChuanGioDayPhut: doLechChuan,
    };
}
