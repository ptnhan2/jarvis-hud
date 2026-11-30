// Mini App (HUD) helpers that run on the phone: filter by year/month/day, accent-insensitive search,
// a small safe Markdown renderer, usage ranges. Compiled into hud/lib/ by scripts/dang-hud.mjs.
// Self-contained (no node imports): it runs in Telegram's web view.
/** Lowercase, Vietnamese accents and đ folded: "Đau LƯNG" -> "dau lung". */
export function boDauTim(s) {
    return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase();
}
/** One folded character per original character, so positions match between the two. */
function gapTungKyTu(chu) {
    return chu.map((c) => boDauTim(c).slice(0, 1) || " ").join("");
}
const gon = (s) => s.replace(/\s+/g, " ").trim();
/** Markdown to plain text for snippets: no heading/list marks, bold or link syntax. */
function tron(md) {
    return md
        .split("\n")
        .map((l) => l.replace(/^\s*(#{1,6}|[-*]|\d+[.)])\s+/, ""))
        .join("\n")
        .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
        .replace(/\*\*/g, "");
}
function doanDau(md, toiDa = 160) {
    const than = gon(tron(md.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n")));
    return than.length > toiDa ? than.slice(0, toiDa).trimEnd() + "…" : than;
}
function doanQuanh(md, tu) {
    const chu = [...tron(md)];
    const i = gapTungKyTu(chu).indexOf(tu);
    if (i < 0)
        return doanDau(md);
    const a = Math.max(0, i - 60);
    const b = Math.min(chu.length, i + tu.length + 120);
    return (a > 0 ? "…" : "") + gon(chu.slice(a, b).join("")) + (b < chu.length ? "…" : "");
}
/** Học tab search: passages whose name or text holds every word (accents optional), book then passage order. */
export function timDoanSach(ke, tuKhoa, gioiHan = 60) {
    const tu = boDauTim(tuKhoa).split(/\s+/).filter(Boolean);
    if (!tu.length)
        return [];
    const ra = [];
    for (const s of ke)
        for (const p of s.phan)
            for (const d of p.doan) {
                const g = boDauTim(`${d.ten}\n${d.noiDung}`);
                if (!tu.every((t) => g.includes(t)))
                    continue;
                ra.push({ ma: s.ma, sach: s.ten, phan: p.ten, id: d.id, ten: d.ten, trich: doanQuanh(d.noiDung, tu[0]) });
                if (ra.length >= gioiHan)
                    return ra;
            }
    return ra;
}
/** Filter documents by a date prefix ("2026", "2026-11", "2026-11-28") and by words (all must appear). */
export function locTaiLieu(ds, o) {
    const tu = boDauTim(o.tuKhoa ?? "").split(/\s+/).filter(Boolean);
    return ds
        .filter((d) => !o.ky || d.ngay.startsWith(o.ky))
        .filter((d) => {
        if (!tu.length)
            return true;
        const g = boDauTim(d.noiDung);
        return tu.every((t) => g.includes(t));
    })
        .sort((x, y) => (x.ngay < y.ngay ? 1 : x.ngay > y.ngay ? -1 : 0))
        .map((d) => ({ ...d, doan: tu.length ? doanQuanh(d.noiDung, tu[0]) : doanDau(d.noiDung) }));
}
/** Years and, per year, months that have entries (newest first), for the filter menus. */
export function cacKy(ds) {
    const thang = {};
    for (const d of ds) {
        const n = d.ngay.slice(0, 4);
        const t = d.ngay.slice(5, 7);
        thang[n] ??= [];
        if (t && !thang[n].includes(t))
            thang[n].push(t);
    }
    const nam = Object.keys(thang).sort().reverse();
    for (const n of nam)
        thang[n].sort().reverse();
    return { nam, thang };
}
const thoat = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function noiDong(s) {
    const giu = [];
    const cat = (html) => `\u0000${giu.push(html) - 1}\u0000`;
    let t = thoat(s);
    t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, chu, url) => cat(`<a href="${url}">${chu}</a>`));
    t = t.replace(/https?:\/\/[^\s<)\u0000]+/g, (url) => cat(`<a href="${url}">${url}</a>`));
    t = t.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/(^|[\s(])_([^_]+)_(?=[\s).,]|$)/g, "$1<i>$2</i>");
    return t.replace(/\u0000(\d+)\u0000/g, (_m, i) => giu[Number(i)]);
}
/** A small Markdown subset as HTML. Everything is escaped first; only http(s) links are made. */
export function mdHtml(md) {
    const ra = [];
    let doan = [];
    let ds = null;
    const dongDoan = () => {
        if (doan.length)
            ra.push(`<p>${doan.map(noiDong).join("<br>")}</p>`);
        doan = [];
    };
    const dongDs = () => {
        if (ds)
            ra.push(`<${ds.the}>${ds.muc.map((m) => `<li>${noiDong(m)}</li>`).join("")}</${ds.the}>`);
        ds = null;
    };
    for (const dong of md.replace(/\r/g, "").split("\n")) {
        const h = /^(#{1,3})\s+(.*)$/.exec(dong);
        const ul = /^\s*[-*]\s+(.*)$/.exec(dong);
        const ol = /^\s*\d+[.)]\s+(.*)$/.exec(dong);
        if (h) {
            dongDoan();
            dongDs();
            const cap = h[1].length + 1;
            ra.push(`<h${cap}>${noiDong(h[2])}</h${cap}>`);
        }
        else if (ul || ol) {
            dongDoan();
            const the = ul ? "ul" : "ol";
            if (ds && ds.the !== the)
                dongDs();
            ds ??= { the, muc: [] };
            ds.muc.push((ul ?? ol)[1]);
        }
        else if (!dong.trim()) {
            dongDoan();
            dongDs();
        }
        else {
            dongDs();
            doan.push(dong.trim());
        }
    }
    dongDoan();
    dongDs();
    return ra.join("\n");
}
/** Usage rows whose period ("YYYY", "YYYY-MM" or "YYYY-MM-DD") falls inside [tu, den]. */
export function locUsage(rows, tu, den) {
    return rows.filter((r) => (!tu || r.ky >= tu.slice(0, r.ky.length)) && (!den || r.ky <= den.slice(0, r.ky.length)));
}
export function tongUsage(rows) {
    const t = { luot: 0, tokenVao: 0, tokenRa: 0, usd: 0, giayGiong: 0, luotGiong: 0 };
    for (const r of rows) {
        t.luot += r.luot;
        t.tokenVao += r.tokenVao;
        t.tokenRa += r.tokenRa;
        t.usd += r.usd;
        t.giayGiong += r.giayGiong;
        t.luotGiong += r.luotGiong;
    }
    return { ...t, usd: Math.round(t.usd * 1e6) / 1e6, giayGiong: Math.round(t.giayGiong * 10) / 10 };
}
