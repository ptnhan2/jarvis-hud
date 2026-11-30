// Read the JARVIS Google Sheet through the Apps Script read endpoint, and judge how fresh it is.
// Every value comes back as text, exactly as stored in the Sheet.
/** Data older than this many hours counts as "no data". */
export const NGUONG_CU_GIO = 12;
/** Parse 'YYYY-MM-DD HH:mm' (Vietnam time, UTC+7). */
export function parseLocal(s) {
    return new Date(`${s.trim().replace(" ", "T")}:00+07:00`);
}
/** Format a Date as 'YYYY-MM-DD HH:mm' in Vietnam time. */
export function formatLocal(d) {
    return new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
}
export function doMoi(status, now) {
    const moc = [status.last_health_data, status.last_screen_data]
        .filter((s) => typeof s === "string" && s.trim() !== "" && !isNaN(parseLocal(s).getTime()))
        .sort();
    const lanCuoi = moc.length ? moc[moc.length - 1] : null;
    if (lanCuoi === null)
        return { cu: true, lanCuoi: null, soGio: null };
    const soGio = Math.round(((now.getTime() - parseLocal(lanCuoi).getTime()) / 3600_000) * 10) / 10;
    return { cu: soGio > NGUONG_CU_GIO, lanCuoi, soGio };
}
export async function layDuLieu(url, token, days, fetchFn = fetch) {
    const q = new URLSearchParams({ read: token, days: String(days) }).toString();
    const full = `${url}${url.includes("?") ? "&" : "?"}${q}`;
    let res;
    try {
        res = await fetchFn(full, { redirect: "follow" });
    }
    catch (e) {
        throw new Error(`không lấy được dữ liệu: ${e.message}`);
    }
    if (res.status !== 200)
        throw new Error(`không lấy được dữ liệu: HTTP ${res.status}`);
    let body;
    try {
        body = JSON.parse(await res.text());
    }
    catch {
        throw new Error("không lấy được dữ liệu: phản hồi không phải JSON (sai địa chỉ hoặc chưa triển khai Apps Script)");
    }
    if (!body.ok)
        throw new Error(`không lấy được dữ liệu: ${body.error ?? "lỗi không rõ"}`);
    return {
        generated_at: body.generated_at ?? "",
        status: body.status ?? {},
        sleep: body.sleep ?? [],
        screen_apps: body.screen_apps ?? [],
        daily: body.daily ?? [],
    };
}
