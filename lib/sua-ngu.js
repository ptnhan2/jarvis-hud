const NGAY = /^\d{4}-\d{2}-\d{2}$/;
const GIO = /^([01]\d|2[0-3]):[0-5]\d$/;
const NGAY_TOI_DA = 60;
const NGU_IT_NHAT_PHUT = 60;
const NGU_NHIEU_NHAT_PHUT = 16 * 60;
const vn = (d) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
const ms = (s) => Date.parse(`${s.replace(" ", "T")}:00+07:00`);
const truNgay = (ngay, n) => new Date(Date.parse(`${ngay}T00:00:00Z`) - n * 86400_000).toISOString().slice(0, 10);
const phutGiua = (tu, den) => Math.round((ms(den) - ms(tu)) / 60_000);
/** Apply a HUD/chat command to the list of corrections. */
export function apLenhNgu(ds, lenh, now) {
    if (!NGAY.test(lenh.ngay ?? ""))
        return { ds, loi: "Ngày phải dạng YYYY-MM-DD." };
    const conLai = ds.filter((x) => x.ngay !== lenh.ngay);
    if (lenh.hanhDong === "bo") {
        if (conLai.length === ds.length)
            return { ds, loi: "Đêm này chưa sửa." };
        return { ds: conLai };
    }
    const homNay = vn(now).slice(0, 10);
    if (lenh.ngay > homNay)
        return { ds, loi: "Không sửa được ngày chưa tới." };
    if (lenh.ngay < truNgay(homNay, NGAY_TOI_DA))
        return { ds, loi: `Chỉ sửa được ${NGAY_TOI_DA} ngày gần đây.` };
    if (!GIO.test(lenh.day ?? ""))
        return { ds, loi: "Giờ dậy phải dạng HH:mm." };
    const day = `${lenh.ngay} ${lenh.day}`;
    if (ms(day) > now.getTime())
        return { ds, loi: "Giờ dậy chưa tới." };
    let ngu = null;
    if (lenh.ngu) {
        if (!GIO.test(lenh.ngu))
            return { ds, loi: "Giờ ngủ phải dạng HH:mm." };
        ngu = `${lenh.ngu >= "12:00" ? truNgay(lenh.ngay, 1) : lenh.ngay} ${lenh.ngu}`;
        const dai = phutGiua(ngu, day);
        if (dai < NGU_IT_NHAT_PHUT || dai > NGU_NHIEU_NHAT_PHUT)
            return { ds, loi: "Giấc ngủ phải dài từ 1 tới 16 tiếng." };
    }
    const muc = { ngay: lenh.ngay, ngu, day, luc: vn(now) };
    return { ds: [...conLai, muc].sort((a, b) => (a.ngay < b.ngay ? -1 : 1)), muc };
}
/**
 * Sleep rows with the corrections applied: a corrected wake date keeps one row, carrying the phone's own
 * times (goc_bed / goc_wake) so the HUD can show what the phone recorded. Phone rows are never changed.
 */
export function apSuaNgu(rows, ds) {
    if (!ds.length)
        return rows;
    const theoNgay = new Map(ds.map((x) => [x.ngay, x]));
    const ra = rows.filter((r) => !theoNgay.has(r.wake_date));
    for (const s of ds) {
        // A row corrected before (the HUD re-applies on its cached, already corrected data) stands for the phone's own times.
        const cua = rows
            .filter((r) => r.wake_date === s.ngay)
            .map((r) => (r.sua === "1" ? { ...r, bed_time: r.goc_bed ?? "", wake_time: r.goc_wake ?? "", asleep_min: r.goc_asleep ?? "" } : r))
            .filter((r) => r.wake_time);
        const chinh = cua.reduce((a, r) => (!a || Number(r.asleep_min) > Number(a.asleep_min) ? r : a), undefined);
        const bed = s.ngu ?? (chinh?.bed_time || "");
        const dai = bed ? phutGiua(bed, s.day) : NaN;
        const asleep = Number.isFinite(dai) && dai > 0 ? String(dai) : "";
        ra.push({
            uuid: `sua:${s.ngay}`,
            wake_date: s.ngay,
            bed_time: bed,
            wake_time: s.day,
            in_bed_min: asleep,
            asleep_min: asleep,
            sua: "1",
            goc_bed: chinh?.bed_time ?? "",
            goc_wake: chinh?.wake_time ?? "",
            goc_asleep: chinh?.asleep_min ?? "",
        });
    }
    return ra;
}
