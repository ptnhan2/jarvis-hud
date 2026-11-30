// Lesson audio player, the pure parts (compiled for the Mini App into hud/lib/am-phat.js, spec v5.4 §6).
export const TOC_DO = [1, 1.25, 1.5, 1.75, 2];
/** Next playback speed (2× wraps back to 1×; an unknown value restarts at 1×). */
export function tocDoSau(x) {
    const i = TOC_DO.indexOf(x);
    return i < 0 || i === TOC_DO.length - 1 ? TOC_DO[0] : TOC_DO[i + 1];
}
/** The passage after `id` in the book's reading order, or null at the end. */
export function doanSau(ids, id) {
    const i = ids.indexOf(id);
    return i >= 0 && i + 1 < ids.length ? ids[i + 1] : null;
}
/** Which stored files to drop to keep at most `max` on the phone: the least recently heard, never those in `giu`. */
export function chonXoa(ds, giu, max = 40) {
    const thua = ds.length - max;
    if (thua <= 0)
        return [];
    return ds
        .filter((d) => !giu.includes(d.id))
        .sort((a, b) => a.luc - b.luc)
        .slice(0, thua)
        .map((d) => d.id);
}
/** Fetch the next passage once this little is left. */
export const canTaiTruoc = (conLai) => Number.isFinite(conLai) && conLai <= 60;
export function dongHo(giay) {
    const s = Number.isFinite(giay) && giay > 0 ? Math.floor(giay) : 0;
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const ss = String(s % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
/** The file Drive sent is the version the bundle points at (`<bam>.<made>`): only then may the phone keep it under
 *  that key. A mismatch (a push still in flight) is played but not stored, so a stale copy never sticks. */
export const khopBam = (phienBan, bam) => typeof bam === "string" && phienBan.split(".")[0] === bam;
