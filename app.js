// Sổ JARVIS — Telegram Mini App. Two data sources, both behind Telegram's signature check in Apps Script:
//   ?hud=<initData>         sheet snapshot (sleep, screen, steps) -> "Hôm nay", computed by lib/hud.js
//   ?hud=<initData>&kho=1   bundle the PC pushes (diary, news, notes, schedule, usage) -> other pages
// Schedule changes are queued with &lenh=<json>; the PC applies them within ~30 s (&lenh_tt=<id> = result).
import { duLieuHud } from "./lib/hud.js";
import { cacKy, locTaiLieu, locUsage, mdHtml, timDoanSach, tongUsage } from "./lib/hud-loc.js";
import { apLenhNgu, apSuaNgu } from "./lib/sua-ngu.js";
import { canTaiTruoc, chonXoa, doanSau, dongHo, TOC_DO, tocDoSau, khopBam } from "./lib/am-phat.js";

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const tg = window.Telegram?.WebApp;
const DEMO = q.has("demo");
const API = q.get("api");
const GIO_DAY = /^\d{2}:\d{2}$/.test(q.get("day") || "") ? q.get("day") : "08:00";
const NS = "http://www.w3.org/2000/svg";
const THU = ["Chủ nhật", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7"];
const THANG = ["", "tháng 1", "tháng 2", "tháng 3", "tháng 4", "tháng 5", "tháng 6", "tháng 7", "tháng 8", "tháng 9", "tháng 10", "tháng 11", "tháng 12"];

let KHO = null; // the PC bundle
const vnNow = () => new Date(Date.now() + 7 * 3600_000);
const homNayIso = () => vnNow().toISOString().slice(0, 10);
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const hm = (phut) => (phut == null ? "–" : `${Math.floor(phut / 60)}h${String(Math.round(phut % 60)).padStart(2, "0")}`);
const ngayNgan = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const ngayDu = (iso) => `${THU[new Date(iso + "T00:00:00Z").getUTCDay()]}, ${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const soVN = (n, le = 0) => Number(n ?? 0).toLocaleString("vi-VN", { minimumFractionDigits: le, maximumFractionDigits: le });
const usd = (n) => (n == null ? "–" : `$${Number(n) < 0.01 && Number(n) > 0 ? Number(n).toFixed(4) : Number(n).toFixed(2)}`);
const nghin = (n) => (n >= 1e6 ? `${soVN(n / 1e6, 2)} tr` : n >= 1e3 ? `${soVN(n / 1e3, 1)} k` : soVN(n));
const luu = {
  doc: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  ghi: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
};

// ---------- theme, links, tabs ----------
// Two looks (style.css): "jarvis" (default, always dark) and "so-mau" (light, dark follows Telegram).
// The choice is kept on this phone (localStorage, read before first paint in index.html) and in Telegram
// CloudStorage so it follows the owner to other devices.
const GIAO_DIEN = ["jarvis", "so-mau"];
/** Telegram CloudStorage when this Telegram supports it (Bot API 6.9+), else null. */
const cloud = () => (tg?.isVersionAtLeast?.("6.9") ? tg.CloudStorage : null);
function apTheme() {
  if (tg?.colorScheme) document.documentElement.dataset.theme = tg.colorScheme;
  try { tg?.setHeaderColor(css("--nen")); tg?.setBackgroundColor(css("--nen")); } catch {}
  for (const b of document.querySelectorAll(".lua-chon")) b.classList.toggle("dang", b.dataset.gd === document.documentElement.dataset.gd);
  if (window.__veLai) window.__veLai();
}
function chonGiaoDien(gd, luuLai = true) {
  if (!GIAO_DIEN.includes(gd)) return;
  document.documentElement.dataset.gd = gd;
  if (luuLai) {
    luu.ghi("jarvis-gd", gd);
    try { cloud()?.setItem("gd", gd); } catch {}
  }
  apTheme();
}
$("nutGd").addEventListener("click", () => {
  const tam = $("tamGd");
  tam.hidden = !tam.hidden;
  $("nutGd").setAttribute("aria-expanded", String(!tam.hidden));
});
$("tamGd").addEventListener("click", (e) => {
  const b = e.target.closest(".lua-chon");
  if (b) chonGiaoDien(b.dataset.gd);
});

// ---------- JARVIS voice (Gemini Live prebuilt voices) ----------
// The list and the current choice come from the PC bundle; the choice is applied on the PC
// (queued command, like schedule changes). Samples are generic sentences published with the page.
const loa = new Audio();
let dangNghe = null;
const ICON_NGHE = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.5v9l7-4.5z" fill="currentColor"/></svg>`;
const ICON_DUNG = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4h2.5v8H4.5zM9 4h2.5v8H9z" fill="currentColor"/></svg>`;
function veGiong() {
  const g = KHO?.giong;
  if (!g?.ds?.length) {
    $("dsGiong").innerHTML = `<p class="trong">PC chưa gửi danh sách giọng (JARVIS đang khởi động?).</p>`;
    return;
  }
  $("dsGiong").innerHTML = g.ds.map((v) => `<div class="giong-hang${v.ten === g.dang ? " dang" : ""}">
      <button class="nghe" data-nghe="${esc(v.ten)}" aria-label="Nghe thử ${esc(v.ten)}">${dangNghe === v.ten ? ICON_DUNG : ICON_NGHE}</button>
      <div class="giong-ten"><b>${esc(v.ten)}</b><span>${v.gioi === "nu" ? "nữ" : "nam"} · ${esc(v.mo)}</span></div>
      ${v.ten === g.dang ? `<span class="dang-dung">Đang dùng</span>` : `<button class="nut chon-giong" data-giong="${esc(v.ten)}">Chọn</button>`}
    </div>`).join("");
}
loa.addEventListener("ended", () => { dangNghe = null; veGiong(); });
$("dsGiong").addEventListener("click", async (e) => {
  const n = e.target.closest("[data-nghe]");
  if (n) {
    const ten = n.dataset.nghe;
    if (dangNghe === ten) { loa.pause(); dangNghe = null; }
    else {
      loa.src = `giong/${encodeURIComponent(ten)}.ogg`;
      dangNghe = ten;
      loa.play().catch(() => { dangNghe = null; trangThai("Điện thoại không phát được bản nghe thử.", true, "giong-tt"); veGiong(); });
    }
    veGiong();
    return;
  }
  const c = e.target.closest("[data-giong]");
  if (!c || !KHO?.giong) return;
  c.disabled = true;
  if (await guiLenh({ ten: c.dataset.giong }, { loai: "giong", tt: "giong-tt" })) {
    KHO.giong.dang = c.dataset.giong;
  }
  veGiong();
});
function napGiaoDienDaLuu() {
  try {
    cloud()?.getItem("gd", (loi, gd) => {
      if (!loi && gd && gd !== document.documentElement.dataset.gd) chonGiaoDien(gd, false), luu.ghi("jarvis-gd", gd);
    });
  } catch {}
}

// Tap (or hover) a chart mark to read its numbers. One floating box, placed near the finger.
const tip = $("tip");
function hienTip(e) {
  const m = e.target.closest?.("[data-tip]");
  if (!m) return void (tip.hidden = true);
  tip.innerHTML = m.dataset.tip;
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  const x = Math.min(window.innerWidth - r.width - 8, Math.max(8, e.clientX - r.width / 2));
  const y = e.clientY - r.height - 14 < 8 ? e.clientY + 18 : e.clientY - r.height - 14;
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
}
document.addEventListener("pointerdown", hienTip);
document.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") hienTip(e); });
window.addEventListener("scroll", () => { tip.hidden = true; }, { passive: true });

document.addEventListener("click", (e) => {
  const a = e.target.closest?.("a[href^='http']");
  if (!a) return;
  e.preventDefault();
  if (tg?.openLink) tg.openLink(a.href);
  else window.open(a.href, "_blank", "noopener");
});

const TRANG = ["hom-nay", "nhat-ky", "ban-tin", "hoc", "lich", "usage"];
function moTrang(ten) {
  if (!TRANG.includes(ten)) ten = "hom-nay";
  for (const t of TRANG) $(`t-${t}`).hidden = t !== ten;
  for (const b of $("tab").querySelectorAll("button")) b.classList.toggle("dang", b.dataset.trang === ten);
  luu.ghi("jarvis-trang", ten);
  window.scrollTo(0, 0);
  nutLui();
}
$("tab").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-trang]");
  if (b) moTrang(b.dataset.trang);
});

const LOI = {
  chua_gan: ["JARVIS chưa gắn sổ với bot", "PC sẽ tự gắn khi JARVIS chạy. Thử lại sau ít phút."],
  sai_chu_ky: ["Không xác minh được phiên Telegram", "Đóng sổ rồi mở lại từ nút HUD trong bot JARVIS."],
  het_han: ["Phiên đã quá 24 giờ", "Đóng sổ rồi mở lại từ bot."],
  khong_phai_chu: ["Sổ này chỉ dành cho chủ JARVIS", ""],
  ngoai_telegram: ["Mở sổ từ nút HUD trong bot JARVIS trên Telegram", ""],
  chua_co_du_lieu: ["PC chưa gửi dữ liệu lên", "JARVIS trên PC gửi mỗi 5 phút. Thử lại sau ít phút."],
  chua_co_sach: ["PC chưa gửi sách này lên", "JARVIS trên PC gửi sách lúc khởi động. Thử lại sau ít phút."],
};
function hienLoi(ma, chiTiet) {
  const [tieuDe, goiY] = LOI[ma] || ["Không tải được số liệu", chiTiet || ""];
  $("loi").innerHTML = `<b>${esc(tieuDe)}</b>${esc(goiY)}`;
  $("loi").hidden = false;
}

async function goi(them) {
  const url = `${API}${API.includes("?") ? "&" : "?"}hud=${encodeURIComponent(tg.initData)}${them}`;
  const r = await fetch(url);
  return r.json();
}

// ---------- SVG helpers ----------
const el = (tag, attrs = {}, text) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
};

/** A bar anchored on the baseline with a 4px rounded data-end (top). */
function cot_(x, y, w, h) {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}
const phutCua = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

// ---------- HÔM NAY ----------
/** The 24-hour dial: midnight at the top; where the owner should be asleep (put the phone away -> wake),
 *  last night's real sleep, and a needle for now. */
function veDongHo(n) {
  const S = 300, C = S / 2, R1 = 128, R2 = 108, R3 = 92;
  const goc = (phut) => ((phut / 1440) * 360 - 90) * (Math.PI / 180);
  const diem = (phut, r) => [C + r * Math.cos(goc(phut)), C + r * Math.sin(goc(phut))];
  const cung = (tu, den, r) => {
    const dai = (den - tu + 1440) % 1440;
    const [x1, y1] = diem(tu, r), [x2, y2] = diem(tu + dai, r);
    return `M${x1.toFixed(2)},${y1.toFixed(2)}A${r},${r} 0 ${dai > 720 ? 1 : 0} 1 ${x2.toFixed(2)},${y2.toFixed(2)}`;
  };
  const svg = el("svg", { viewBox: `0 0 ${S} ${S}`, role: "img", "aria-label": `Đồng hồ 24 giờ: nên cất máy lúc ${n.gioCatMay}, dậy ${n.gioDay}` });
  const jarvis = document.documentElement.dataset.gd !== "so-mau";
  // ticks: 24 hours, every 6 h longer and labelled
  const vach = el("g");
  for (let h = 0; h < 24; h++) {
    const dai = h % 6 === 0 ? 10 : h % 3 === 0 ? 6 : 3;
    const [x1, y1] = diem(h * 60, R1 + 6), [x2, y2] = diem(h * 60, R1 + 6 + dai);
    vach.append(el("line", { x1, y1, x2, y2, stroke: h % 6 === 0 ? css("--c-truc") : css("--c-luoi"), "stroke-width": h % 6 === 0 ? 2 : 1.5, "stroke-linecap": "round" }));
  }
  svg.append(vach);
  for (const h of [0, 6, 12, 18]) {
    const [x, y] = diem(h * 60, R2 - 22);
    svg.append(el("text", { x, y: y + 4, "text-anchor": "middle" }, `${String(h).padStart(2, "0")}h`));
  }
  if (jarvis) {
    svg.append(el("circle", { cx: C, cy: C, r: R1 + 24, fill: "none", stroke: css("--c-luoi"), "stroke-width": 1, "stroke-dasharray": "2 6", class: "xoay" }));
    svg.append(el("circle", { cx: C, cy: C, r: R3 - 12, fill: "none", stroke: css("--c-luoi"), "stroke-width": 1 }));
  }
  // tracks
  for (const r of [R1, R2]) svg.append(el("circle", { cx: C, cy: C, r, fill: "none", stroke: css("--c-luoi"), "stroke-width": jarvis ? 6 : 10 }));
  // the plan: phone away -> wake
  const cat = phutCua(n.gioCatMay), day = phutCua(n.gioDay);
  svg.append(el("path", { d: cung(cat, day, R1), fill: "none", stroke: css("--c-ke-hoach"), "stroke-width": jarvis ? 6 : 10, "stroke-linecap": "round", class: "phat",
    "data-tip": `Nên ngủ: cất máy <b>${n.gioCatMay}</b>, dậy <b>${n.gioDay}</b>` }));
  // last night
  const cuoi = [...n.dem].reverse().find((d) => d.ngu && d.day);
  if (cuoi) {
    svg.append(el("path", { d: cung(phutCua(cuoi.ngu), phutCua(cuoi.day), R2), fill: "none", stroke: css("--c-dem-qua"), "stroke-width": jarvis ? 6 : 10, "stroke-linecap": "round", class: "phat-cam",
      "data-tip": `Đêm ${ngayNgan(cuoi.ngay)}: ngủ <b>${cuoi.ngu}</b>, dậy <b>${cuoi.day}</b>${cuoi.nguPhut ? ` (${hm(cuoi.nguPhut)})` : ""}` }));
  }
  // now
  const v = vnNow();
  const bay = v.getUTCHours() * 60 + v.getUTCMinutes();
  const [kx1, ky1] = diem(bay, R3 - 4), [kx2, ky2] = diem(bay, R1 + 14);
  svg.append(el("line", { x1: kx1, y1: ky1, x2: kx2, y2: ky2, stroke: css("--chu"), "stroke-width": 2.5, "stroke-linecap": "round" }));
  const [dx, dy] = diem(bay, R1 + 14);
  svg.append(el("circle", { cx: dx, cy: dy, r: 4.5, fill: css("--chu") }));
  $("dongHo").querySelector("svg")?.remove();
  $("dongHo").prepend(svg);
}

function veNgu(ngu) {
  const W = 340, rowH = 16, left = 38, top = 14, H = top + ngu.dem.length * rowH + 6;
  const x = (f) => left + f * (W - left - 6);
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Giờ ngủ từng đêm" });
  [18, 21, 0, 3, 6, 9, 12].forEach((h) => {
    const f = (((h - 18 + 24) % 24) * 60) / 1200;
    svg.append(el("line", { x1: x(f), x2: x(f), y1: top - 2, y2: H - 4, stroke: css("--c-luoi"), "stroke-width": 1 }));
    svg.append(el("text", { x: x(f), y: 9, "text-anchor": "middle" }, String(h).padStart(2, "0")));
  });
  ngu.dem.forEach((d, i) => {
    const y = top + i * rowH;
    svg.append(el("text", { x: 0, y: y + 11 }, ngayNgan(d.ngay)));
    if (d.tu == null || d.den == null) {
      svg.append(el("text", { x: x(0.5), y: y + 11, "text-anchor": "middle", "font-style": "italic" }, "chưa có dữ liệu"));
      return;
    }
    svg.append(el("rect", { "data-ngay": d.ngay, x: x(d.tu), y: y + 3, width: Math.max(3, x(d.den) - x(d.tu)), height: rowH - 6, rx: 3, fill: d.dat ? css("--c-dat") : css("--c-truot"), color: d.dat ? css("--c-dat") : css("--c-truot"),
      "data-tip": `${ngayDu(d.ngay)}${SUA_NGAY.has(d.ngay) ? " · <i>đã sửa tay</i>" : ""}<br>Ngủ <b>${d.ngu ?? "?"}</b> → dậy <b>${d.day ?? "?"}</b>${d.nguPhut ? ` · ${hm(d.nguPhut)}` : ""}<br>${d.dat ? "Đạt giờ dậy" : `Trượt${d.lechPhut != null ? `, lệch ${d.lechPhut > 0 ? "+" : ""}${d.lechPhut} phút` : ""}`}` }));
  });
  for (const f of [ngu.mocCat, ngu.mocDay]) {
    svg.append(el("line", { x1: x(f), x2: x(f), y1: top - 2, y2: H - 4, stroke: css("--c-moc"), "stroke-width": 1.5, "stroke-dasharray": "3 3" }));
  }
  $("nguChart").replaceChildren(svg);
}

function veCot(target, ds, keys, mauVars, nhanCot, donVi, tenKey = keys) {
  const W = 340, H = 120, bottom = 16, top = 14;
  const max = Math.max(1e-9, ...ds.flatMap((d) => keys.map((k) => d[k] ?? 0)));
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}` });
  for (const f of [0.5, 1]) svg.append(el("line", { x1: 0, x2: W, y1: H - bottom - f * (H - bottom - top), y2: H - bottom - f * (H - bottom - top), stroke: css("--c-luoi"), "stroke-width": 1 }));
  svg.append(el("line", { x1: 0, x2: W, y1: H - bottom, y2: H - bottom, stroke: css("--c-truc"), "stroke-width": 1 }));
  const nhom = W / Math.max(1, ds.length);
  const pad = Math.min(5, nhom * 0.15);
  const cot = (nhom - 2 * pad) / keys.length;
  ds.forEach((d, i) => {
    const x0 = i * nhom + pad;
    if (nhanCot && (ds.length <= 14 || i % Math.ceil(ds.length / 6) === 0)) {
      svg.append(el("text", { x: Math.min(W - 12, Math.max(12, x0 + (nhom - 2 * pad) / 2)), y: H - 3, "text-anchor": "middle" }, nhanCot(d)));
    }
    keys.forEach((k, j) => {
      const v = d[k];
      if (v == null) return;
      const h = ((H - bottom - top) * v) / max;
      const w = Math.max(1, cot - 2), hh = Math.max(1, h);
      svg.append(el("path", { class: "cot", d: cot_(x0 + j * cot, H - bottom - hh, w, hh), fill: css(mauVars[j]), color: css(mauVars[j]),
        "data-tip": `${nhanCot ? esc(nhanCot(d)) + ": " : ""}${esc(tenKey[j])} <b>${esc(donVi ? donVi(v) : soVN(v))}</b>` }));
      if (donVi && (keys.length === 1 ? ds.length <= 10 : v === Math.max(...ds.map((z) => z[k] ?? 0)))) {
        svg.append(el("text", { x: x0 + j * cot + (cot - 1.5) / 2, y: H - bottom - h - 3, "text-anchor": "middle" }, donVi(v)));
      }
    });
  });
  target.replaceChildren(svg);
}

let demTimer;
let NGU = null; // the sleep block shown on Hôm nay, so the dial's needle can move with the countdown
function demNguoc(gioCat) {
  clearInterval(demTimer);
  const tick = () => {
    const vn = vnNow();
    const now = vn.getUTCHours() * 60 + vn.getUTCMinutes();
    const cat = Number(gioCat.slice(0, 2)) * 60 + Number(gioCat.slice(3));
    let con = cat - now;
    if (con < -360) con += 1440;
    const p = $("demNguoc");
    p.classList.toggle("tre", con < 0);
    p.textContent = con >= 0 ? (con > 180 ? `còn ${hm(con)}` : `còn ${con} phút`) : `đã quá ${hm(-con)}, cất máy ngay`;
    if (NGU) veDongHo(NGU);
  };
  tick();
  demTimer = setInterval(tick, 30_000);
}

function hienHomNay(snap) {
  SNAP_HN = snap;
  SUA_NGAY = new Set(snap.sleep.filter((r) => r.sua === "1").map((r) => r.wake_date));
  const h = duLieuHud(snap, new Date(), GIO_DAY);
  const n = h.ngu;
  NGU = n;
  // Drawn twice (saved bundle first, fresh one after): a warning from the old bundle must not stick.
  $("canhbao").textContent = h.canhBao ?? "";
  $("canhbao").hidden = !h.canhBao;
  $("gioCat").textContent = n.gioCatMay;
  $("chuoi").innerHTML = `${n.chuoiDat}<small> ngày</small>`;
  $("dat").textContent = `${n.soNgayDat}/${n.soNgayCoDuLieu}`;
  $("sd").textContent = n.doLechChuanGioDayPhut == null ? "–" : `±${n.doLechChuanGioDayPhut}′`;
  $("gioDay").textContent = n.gioDay;
  demNguoc(n.gioCatMay);
  veSuaNgu(n);
  const ve = () => {
    veNgu(n);
    veDongHo(n);
    veCot($("mxhChart"), h.ngay7, ["chrome", "grab"], ["--c-chrome", "--c-grab"], (d) => ngayNgan(d.ngay), hm, ["Chrome", "Grab"]);
    veCot($("buocChart"), h.ngay7, ["buoc"], ["--c-buoc"], (d) => ngayNgan(d.ngay), (v) => soVN(v), ["Bước chân"]);
  };
  ve();
  const t = h.ngay7[h.ngay7.length - 1];
  $("homNay").innerHTML = `<span>Hôm nay Chrome <b>${hm(t.chrome)}</b></span><span>Grab <b>${hm(t.grab)}</b></span><span>Màn hình <b>${hm(t.manHinh)}</b></span>`;
  const moi = h.doMoi.lanCuoi ? (h.doMoi.soGio < 1 ? `lúc ${h.doMoi.lanCuoi.slice(11)}` : `${h.doMoi.soGio} giờ trước`) : "chưa có";
  $("moi").textContent = `Số liệu điện thoại: ${moi} · bảng tính lúc ${snap.generated_at}${DEMO ? " · SỐ LIỆU MẪU" : ""}`;
  return ve;
}

// ---------- owner corrections to the phone's sleep record ----------
let SNAP_HN = null; // the snapshot Hôm nay is drawn from (corrections applied)
let SUA_NGAY = new Set();
const gioCua = (s) => (s ? s.slice(11, 16) : "");
function veSuaNgu(n) {
  const chon = $("sn-dem");
  if (!chon) return; // an old cached index.html without the panel
  const cu = chon.value;
  const dem = [...n.dem].reverse();
  chon.innerHTML = dem.map((d) => `<option value="${d.ngay}">${esc(ngayDu(d.ngay))}${SUA_NGAY.has(d.ngay) ? " · đã sửa" : ""}</option>`).join("");
  chon.value = dem.some((d) => d.ngay === cu) ? cu : dem[0]?.ngay ?? "";
  dienSuaNgu();
}
/** Fill the form for the chosen night: current times, and what the phone itself recorded. */
function dienSuaNgu() {
  const ngay = $("sn-dem").value;
  const rows = (SNAP_HN?.sleep ?? []).filter((r) => r.wake_date === ngay && r.wake_time);
  const sua = rows.find((r) => r.sua === "1");
  const chinh = sua ?? rows.reduce((a, r) => (!a || Number(r.asleep_min) > Number(a.asleep_min) ? r : a), undefined);
  $("sn-ngu").value = gioCua(chinh?.bed_time);
  $("sn-day").value = gioCua(chinh?.wake_time);
  const goc = sua ? { bed: sua.goc_bed, wake: sua.goc_wake } : chinh ? { bed: chinh.bed_time, wake: chinh.wake_time } : null;
  $("sn-goc").textContent = goc?.wake ? `Điện thoại ghi: ngủ ${gioCua(goc.bed) || "?"} → dậy ${gioCua(goc.wake)}${sua ? ". Đang dùng bản bạn sửa." : "."}` : "Điện thoại không ghi đêm này: nhập giờ để thêm.";
  $("sn-bo").hidden = !sua;
  trangThai("", false, "ngu-tt");
}
/** Show the change at once (the PC confirms and pushes the real bundle a few seconds later). */
function apNguTrenMay(lenh) {
  const ds = KHO?.suaNgu ?? [];
  const r = apLenhNgu(ds, lenh, new Date());
  if (r.loi) return r.loi;
  if (KHO) KHO.suaNgu = r.ds;
  if (SNAP_HN) {
    // drop the old correction's row first (back to the phone's own times), then apply the new list
    const goc = SNAP_HN.sleep.flatMap((x) =>
      x.sua === "1" && x.wake_date === lenh.ngay ? (x.goc_wake ? [{ ...x, uuid: "goc", bed_time: x.goc_bed, wake_time: x.goc_wake, asleep_min: x.goc_asleep ?? "", sua: undefined }] : []) : [x]);
    veHomNay({ ...SNAP_HN, sleep: apSuaNgu(goc, r.ds) });
  }
  return null;
}
$("sn-dem")?.addEventListener("change", dienSuaNgu);
$("nguChart").addEventListener("click", (e) => {
  const ngay = e.target.closest?.("[data-ngay]")?.dataset.ngay;
  if (!ngay || !$("suaNgu")?.open) return;
  $("sn-dem").value = ngay;
  dienSuaNgu();
});
async function guiNgu(lenh, nut) {
  const loi = apLenhNgu(KHO?.suaNgu ?? [], lenh, new Date()).loi;
  if (loi) return trangThai(loi, true, "ngu-tt");
  nut.disabled = true;
  const truoc = { suaNgu: KHO?.suaNgu, snap: SNAP_HN };
  apNguTrenMay(lenh);
  const ok = await guiLenh(lenh, { loai: "ngu", tt: "ngu-tt" });
  nut.disabled = false;
  if (!ok && !DEMO && truoc.snap) {
    if (KHO) KHO.suaNgu = truoc.suaNgu;
    veHomNay(truoc.snap);
  }
}
if ($("sn-luu")) $("sn-luu").onclick = (e) => {
  const lenh = { hanhDong: "sua", ngay: $("sn-dem").value, day: $("sn-day").value };
  if ($("sn-ngu").value) lenh.ngu = $("sn-ngu").value;
  guiNgu(lenh, e.currentTarget);
};
if ($("sn-bo")) $("sn-bo").onclick = (e) => guiNgu({ hanhDong: "bo", ngay: $("sn-dem").value }, e.currentTarget);

// ---------- entry lists (Nhật ký, Xem tuần, Ghi nhớ, Bản tin) ----------
function danhSach(root, layDs, { tieuDe, trong }) {
  const st = { nam: "", thang: "", ngay: "", tim: "", hien: 30 };
  root.innerHTML = `
    <div class="loc">
      <label>Năm <select data-k="nam"></select></label>
      <label>Tháng <select data-k="thang"></select></label>
      <label>Ngày <input type="date" data-k="ngay"></label>
      <label>&nbsp;<button type="button" class="nut" data-k="xoa-loc" style="margin:0;padding:5px 10px">Bỏ lọc</button></label>
      <label class="tim">Tìm <input type="search" data-k="tim" placeholder="có dấu hay không dấu đều được" enterkeyhint="search"></label>
    </div>
    <p class="dem"></p><div class="ds"></div>`;
  const o = (k) => root.querySelector(`[data-k="${k}"]`);

  function napMenu() {
    const ky = cacKy(layDs());
    o("nam").innerHTML = `<option value="">Mọi năm</option>` + ky.nam.map((n) => `<option ${n === st.nam ? "selected" : ""}>${n}</option>`).join("");
    const thang = st.nam ? ky.thang[st.nam] ?? [] : [];
    o("thang").innerHTML = `<option value="">${st.nam ? "Mọi tháng" : "chọn năm trước"}</option>` +
      thang.map((t) => `<option value="${t}" ${t === st.thang ? "selected" : ""}>${THANG[Number(t)]}</option>`).join("");
    o("thang").disabled = !st.nam;
  }

  function ve() {
    const ky = st.ngay || (st.nam && st.thang ? `${st.nam}-${st.thang}` : st.nam);
    const ds = locTaiLieu(layDs(), { ky, tuKhoa: st.tim });
    root.querySelector(".dem").textContent = ds.length ? `${ds.length} ${tieuDe}${ds.length > st.hien ? `, hiện ${st.hien} mục mới nhất` : ""}` : "";
    const khung = root.querySelector(".ds");
    if (!ds.length) {
      khung.innerHTML = `<p class="trong">${esc(st.tim || ky ? "Không có mục nào khớp bộ lọc." : trong)}</p>`;
      return;
    }
    khung.innerHTML = ds.slice(0, st.hien).map((d, i) => `
      <article class="muc" data-i="${i}">
        <button class="muc-dau" aria-expanded="false"><span class="muc-ngay so">${esc(ngayDu(d.ngay))}</span><span class="muc-doan">${esc(d.doan)}</span></button>
        <div class="muc-than" hidden></div>
      </article>`).join("") + (ds.length > st.hien ? `<button class="nut" data-k="them">Xem thêm</button>` : "");
    khung.onclick = (e) => {
      if (e.target.closest("[data-k=them]")) { st.hien += 30; ve(); return; }
      const nut = e.target.closest(".muc-dau");
      if (!nut) return;
      const muc = nut.parentElement;
      const than = muc.querySelector(".muc-than");
      const mo = than.hidden;
      if (mo && !than.innerHTML) than.innerHTML = mdHtml(ds[Number(muc.dataset.i)].noiDung);
      than.hidden = !mo;
      muc.classList.toggle("mo", mo);
      nut.setAttribute("aria-expanded", String(mo));
    };
  }

  o("nam").onchange = () => { st.nam = o("nam").value; st.thang = ""; st.ngay = ""; o("ngay").value = ""; st.hien = 30; napMenu(); ve(); };
  o("thang").onchange = () => { st.thang = o("thang").value; st.ngay = ""; o("ngay").value = ""; st.hien = 30; ve(); };
  o("ngay").onchange = () => { st.ngay = o("ngay").value; st.hien = 30; ve(); };
  let hen;
  o("tim").oninput = () => { clearTimeout(hen); hen = setTimeout(() => { st.tim = o("tim").value; st.hien = 30; ve(); }, 150); };
  o("xoa-loc").onclick = () => {
    Object.assign(st, { nam: "", thang: "", ngay: "", tim: "", hien: 30 });
    o("ngay").value = ""; o("tim").value = "";
    napMenu(); ve();
  };
  napMenu();
  ve();
  return () => { napMenu(); ve(); };
}

let loaiNk = "nhatKy";
let veNk = () => {};
function hienNhatKy() {
  const TEN = { nhatKy: ["ngày nhật ký", "Chưa có nhật ký. Tối nay 23:00 JARVIS sẽ mời bạn viết ngay trong Telegram (gõ hoặc gửi tin thoại)."],
    xemTuan: ["bản xem lại tuần", "Chưa có bản xem lại tuần nào."],
    ghiNho: ["điều JARVIS ghi nhớ", "JARVIS chưa ghi điều gì vào Ghi nhớ."] };
  const [tieuDe, trong] = TEN[loaiNk];
  veNk = danhSach($("nk"), () => KHO?.[loaiNk] ?? [], { tieuDe, trong });
}
$("nk-loai").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-loai]");
  if (!b) return;
  loaiNk = b.dataset.loai;
  for (const x of $("nk-loai").querySelectorAll("button")) x.classList.toggle("dang", x === b);
  hienNhatKy();
});

// ---------- HỌC ----------
// Read here, discuss in chat. The bundle carries only the table of contents and progress; a book's text is
// fetched on demand (&sach=<ma>, behind the same Telegram signature check) and kept in memory while the app is open.
const hoc = { xem: "ke", ma: null, doan: null, timKe: "", tim: "", cauCuoi: null };
const SACH = new Map();
const CO_CHU = [15, 16, 17, 18, 20, 22, 24];
let coChu = CO_CHU.includes(Number(luu.doc("jarvis-co-chu"))) ? Number(luu.doc("jarvis-co-chu")) : 18;
const H = () => KHO?.hoc;
const TD_TRONG = { dangDoc: null, daXong: {}, danhDau: {}, lanDocCuoi: null };
const tienDo = () => (H() ? (H().tienDo ??= { ...TD_TRONG, daXong: {}, danhDau: {} }) : { ...TD_TRONG });
const sachToc = (ma) => H()?.ke.find((s) => s.ma === ma);
const doanCua = (s) => s.phan.flatMap((p) => p.doan.map((d) => ({ ...d, phan: p.ten })));
const lucNay = () => vnNow().toISOString().slice(0, 16).replace("T", " ");

/** Where a passage sits: its book (table of contents), the book's passages in order, and its index. */
function viTri(id) {
  for (const s of H()?.ke ?? []) {
    const ds = doanCua(s);
    const i = ds.findIndex((d) => d.id === id);
    if (i >= 0) return { sach: s, ds, i };
  }
  return null;
}

/** Progress per book, from the same progress the PC keeps (so a local tick shows at once). */
function tienDoSach(s) {
  const td = tienDo();
  const ids = doanCua(s).map((d) => d.id);
  const daXong = ids.filter((id) => td.daXong[id]).length;
  const dang = td.dangDoc && ids.includes(td.dangDoc.doan) ? td.dangDoc.doan : null;
  let docTiep = null;
  if (dang && !td.daXong[dang]) docTiep = dang;
  else docTiep = ids.slice(dang ? ids.indexOf(dang) + 1 : 0).find((id) => !td.daXong[id]) ?? ids.find((id) => !td.daXong[id]) ?? null;
  return { tong: ids.length, daXong, docTiep };
}

// Books stay on this phone (IndexedDB) under the hash the PC last pushed; fetched again only when it changes.
const sachDb = () =>
  new Promise((ok, loi) => {
    try {
      const r = indexedDB.open("jarvis-sach", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("sach");
      r.onsuccess = () => ok(r.result);
      r.onerror = () => loi(r.error);
    } catch (e) {
      loi(e);
    }
  });
async function sachTrenMay(ma, bam) {
  try {
    const db = await sachDb();
    return await new Promise((ok) => {
      const g = db.transaction("sach").objectStore("sach").get(ma);
      g.onsuccess = () => ok(g.result?.bam === bam ? g.result.sach : null);
      g.onerror = () => ok(null);
    });
  } catch {
    return null;
  }
}
async function cerSach(ma, bam, sach) {
  try {
    (await sachDb()).transaction("sach", "readwrite").objectStore("sach").put({ bam, sach }, ma);
  } catch {}
}

async function laySach(ma) {
  if (SACH.has(ma)) return SACH.get(ma);
  const bam = H()?.bam?.[ma] || "";
  let s = DEMO ? sachMau() : bam ? await sachTrenMay(ma, bam) : null;
  if (!s) {
    s = await goi(`&sach=${encodeURIComponent(ma)}`);
    if (!s || s.ok === false || !Array.isArray(s.phan)) throw Object.assign(new Error(s?.error || "sách hỏng"), { ma: s?.error });
    if (bam) cerSach(ma, bam, s);
  }
  SACH.set(ma, s);
  return s;
}
const loiSach = (e) => LOI[e?.ma]?.join(". ") ?? `Không tải được sách: ${e?.message || e}`;

const theHtml = (t, coLink) => `<details class="the-on">
    <summary>${esc(t.cauHoi)}</summary>
    <p>${esc(t.dapAn)}</p>
    <p class="ghi-chu">Hộp ${Number(t.hop) + 1}/5 · ôn lại ngày ${esc(ngayNgan(t.lanToi))}${coLink && viTri(t.doan) ? ` · <button class="lien-ket" data-doc="${esc(t.doan)}">mở ${esc(viTri(t.doan).ds[viTri(t.doan).i].ten)}</button>` : ""}</p>
  </details>`;

function nutLui() {
  const b = tg?.BackButton;
  if (!b) return;
  if (!$("t-hoc").hidden && hoc.xem !== "ke") b.show();
  else b.hide();
}
function lui() {
  hoc.xem = hoc.xem === "doc" ? "ml" : "ke";
  hoc.tim = "";
  trangThai("", false, "hoc-tt");
  veHoc();
  window.scrollTo(0, 0);
}
tg?.BackButton?.onClick?.(lui);

function veHoc() {
  nutLui();
  if (!H()?.ke?.length) {
    $("hoc").innerHTML = `<p class="trong">${KHO ? "PC chưa gửi kệ sách (JARVIS đang khởi động?)." : "Đang tải…"}</p>`;
    return;
  }
  if (hoc.xem === "doc" && viTri(hoc.doan)) return veDoc();
  if (hoc.xem === "ml" && sachToc(hoc.ma)) return veMucLuc();
  hoc.xem = "ke";
  veKe();
}

function oTim(id, nhan, giaTri) {
  return `<label class="tim-hoc">${nhan}<input type="search" id="${id}" value="${esc(giaTri)}" placeholder="có dấu hay không dấu đều được" enterkeyhint="search"></label>`;
}
function ketQuaHtml(kq, coSach) {
  if (!kq.length) return `<p class="trong">Không có đoạn nào khớp.</p>`;
  return `<p class="dem">${kq.length >= 60 ? "Hơn 60" : kq.length} đoạn khớp</p><div class="ds">${kq.map((k) => `
      <button class="kq" data-doc="${esc(k.id)}"><b>${coSach ? `${esc(k.sach)} · ` : ""}${esc(k.ten)}</b><span>${esc(k.trich)}</span></button>`).join("")}</div>`;
}

/** Search box under a view: runs on typing (debounced), loads the books it needs first. */
function noiTim(id, layMa, coSach, khiDoi) {
  const o = $(id);
  if (!o) return;
  let hen, luot = 0;
  const chay = async () => {
    const tu = o.value.trim();
    khiDoi(tu);
    const kq = $("hoc-kq"), ml = $("hoc-ml");
    if (ml) ml.hidden = !!tu;
    if (!tu) return void (kq.innerHTML = "");
    const ma = layMa(), cua = ++luot;
    try {
      const ds = [];
      for (const [i, m] of ma.entries()) {
        if (!SACH.has(m)) kq.innerHTML = `<p class="trong">Đang tải sách (${i + 1}/${ma.length})…</p>`;
        ds.push(await laySach(m));
        if (cua !== luot) return;
      }
      kq.innerHTML = ketQuaHtml(timDoanSach(ds, tu, 60), coSach);
    } catch (e) {
      if (cua === luot) kq.innerHTML = `<p class="trong">${esc(loiSach(e))}</p>`;
    }
  };
  o.addEventListener("input", () => { clearTimeout(hen); hen = setTimeout(chay, 300); });
  if (o.value.trim()) chay();
}

function veKe() {
  const h = H();
  const den = (h.theOn ?? []).filter((t) => t.lanToi <= homNayIso());
  $("hoc").innerHTML = `
    ${oTim("hoc-tim-ke", "Tìm trong cả kệ", hoc.timKe)}
    <div id="hoc-kq"></div>
    <div id="hoc-ml">
      ${den.length ? `<section class="o" data-mang="nho"><h2>Thẻ ôn đến hạn</h2>${den.map((t) => theHtml(t, true)).join("")}
        <p class="ghi-chu">Chấm Nhớ/Quên ở tin nhắn JARVIS gửi trong chat.</p></section>` : ""}
      <div class="ke">${h.ke.map((s) => {
        const m = tienDoSach(s);
        const tiep = m.docTiep && viTri(m.docTiep);
        return `<article class="sach-the">
          <button class="sach-dau" data-ml="${esc(s.ma)}"><b>${esc(s.ten)}</b><span>${esc(s.tacGia)}${s.banDich ? ` · ${esc(s.banDich)}` : ""}</span></button>
          <div class="thanh" role="img" aria-label="Đã đọc ${m.daXong} trên ${m.tong} đoạn"><i style="width:${m.tong ? (100 * m.daXong) / m.tong : 0}%"></i></div>
          <div class="sach-cuoi">
            <span class="so">${m.daXong}/${m.tong} đoạn</span>
            ${tiep ? `<button class="nut chinh" data-doc="${esc(m.docTiep)}">${m.daXong || tienDo().dangDoc ? "Đọc tiếp" : "Bắt đầu"}: ${esc(tiep.ds[tiep.i].ten)}</button>` : `<span class="da-xong">Đã đọc hết</span>`}
          </div>
        </article>`;
      }).join("")}</div>
    </div>`;
  noiTim("hoc-tim-ke", () => h.ke.map((s) => s.ma), true, (tu) => { hoc.timKe = tu; });
}

function veMucLuc() {
  const s = sachToc(hoc.ma);
  const td = tienDo();
  const dang = td.dangDoc?.doan;
  $("hoc").innerHTML = `
    <div class="hoc-thanh"><button class="nut lui" data-ve="ke">‹ Kệ sách</button></div>
    <h2 class="hoc-tieu">${esc(s.ten)}</h2>
    <p class="ghi-chu hoc-phu">${esc(s.tacGia)}${s.banDich ? ` · ${esc(s.banDich)}` : ""}</p>
    ${oTim("hoc-tim", "Tìm trong sách này", hoc.tim)}
    <div id="hoc-kq"></div>
    <div id="hoc-ml">${s.phan.map((p) => `
      <section class="phan">
        <h3>${esc(p.ten)}</h3>
        ${p.dan ? `<details class="dan"><summary>Lời dẫn</summary><p>${esc(p.dan)}</p></details>` : ""}
        <ol class="ds-doan">${p.doan.map((d) => `
          <li><button data-doc="${esc(d.id)}" class="${td.daXong[d.id] ? "xong" : ""}${d.id === dang ? " dang" : ""}">
            <span class="so">${d.so}</span><span class="doan-ten">${esc(d.ten)}</span>
            ${td.daXong[d.id] ? `<span class="dau">đã đọc</span>` : d.id === dang ? `<span class="dau dang-doc">đang đọc</span>` : ""}
          </button></li>`).join("")}</ol>
      </section>`).join("")}</div>`;
  noiTim("hoc-tim", () => [s.ma], false, (tu) => { hoc.tim = tu; });
}

/** "Hiểu và làm": the passage's point, two everyday examples, one small practice (written once, kept with the book). */
function hieuHtml(h) {
  if (!h) return "";
  return `<section class="o hieu" data-mang="nho">
    <h2>Hiểu và làm</h2>
    <h3>Ý chính</h3><p>${esc(h.yChinh)}</p>
    <h3>Ví dụ đời thường</h3>${h.viDu.map((v) => `<p class="vi-du">${esc(v)}</p>`).join("")}
    <h3>Thực hành hôm nay</h3><p class="thuc-hanh">${esc(h.thucHanh)}</p>
    <h3>Tự hỏi</h3><p class="tu-hoi">${esc(h.tuHoi)}</p>
    ${h.luuY ? `<h3>Lưu ý</h3><p class="luu-y">${esc(h.luuY)}</p>` : ""}
  </section>`;
}

async function veDoc() {
  const v = viTri(hoc.doan);
  const id = hoc.doan;
  let s = SACH.get(v.sach.ma);
  if (!s) {
    $("hoc").innerHTML = `<div class="hoc-thanh"><button class="nut lui" data-ve="ml">‹ Mục lục</button></div><p class="trong">Đang tải sách…</p>`;
    try {
      s = await laySach(v.sach.ma);
    } catch (e) {
      if (hoc.xem === "doc" && hoc.doan === id) $("hoc").querySelector(".trong").textContent = loiSach(e);
      return;
    }
    if (hoc.xem !== "doc" || hoc.doan !== id) return;
  }
  const d = doanCua(s).find((x) => x.id === id);
  if (!d) return void ($("hoc").innerHTML = `<p class="trong">Bản sách trên PC không có đoạn này.</p>`);
  const van = d.noiDung.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  const td = tienDo();
  const dd = td.danhDau[id] ?? [];
  const ghi = H().ghiChu?.[id] ?? [];
  const the = (H().theOn ?? []).filter((t) => t.doan === id);
  const truoc = v.ds[v.i - 1], sau = v.ds[v.i + 1];
  $("hoc").innerHTML = `
    <div class="hoc-thanh">
      <button class="nut lui" data-ve="ml">‹ Mục lục</button>
      <span class="co-chu"><button class="nut" data-co="-1" aria-label="Chữ nhỏ hơn">A−</button><button class="nut" data-co="1" aria-label="Chữ to hơn">A+</button></span>
    </div>
    <p class="ghi-chu hoc-phu">${esc(v.sach.ten)} · ${esc(v.ds[v.i].phan)} · ${v.i + 1}/${v.ds.length}</p>
    <h2 class="hoc-tieu">${esc(d.ten)}</h2>
    <div class="am-doc" id="am-doc"></div>
    <div class="van" style="--co:${coChu}px">${van.map((t, i) => `<p data-cau="${i}"${dd.includes(i) ? ` class="danh-dau"` : ""}>${esc(t)}</p>`).join("")}</div>
    <p class="ghi-chu">Chạm một đoạn văn để đánh dấu (chạm lần nữa để bỏ). Khi bàn với JARVIS, đoạn đánh dấu gần nhất được gửi kèm.</p>
    ${hieuHtml(d.hieu)}
    <div class="doc-nut">
      <button class="nut" data-di="${esc(truoc?.id ?? "")}"${truoc ? "" : " disabled"}>‹ Trước</button>
      <button class="nut" data-di="${esc(sau?.id ?? "")}"${sau ? "" : " disabled"}>Sau ›</button>
      ${td.daXong[id] ? `<span class="da-xong">Đã đọc xong ${esc(ngayNgan(td.daXong[id]))}</span>` : `<button class="nut" data-xong>Đã đọc xong</button>`}
      <button class="nut chinh" data-ban>Bàn với JARVIS</button>
    </div>
    ${ghi.length ? `<section class="o" data-mang="nho"><h2>Ghi chú của tôi</h2>${ghi.map((g) => {
      const m = /^(\d{4}-\d{2}-\d{2}): (.*)$/s.exec(g);
      return `<p class="ghi">${m ? `<b class="so">${esc(ngayNgan(m[1]))}</b> ${esc(m[2])}` : esc(g)}</p>`;
    }).join("")}</section>` : ""}
    ${the.length ? `<section class="o" data-mang="nho"><h2>Thẻ ôn của đoạn này</h2>${the.map((t) => theHtml(t, false)).join("")}</section>` : ""}`;
  hoc.van = van;
  veAm();
}

// "mo" tells the PC what is being read: only after 20 s on a passage, at most one every 30 s,
// and not again for a passage already marked as being read today.
let moHen = null, moCuoi = 0;
function henMo(id) {
  clearTimeout(moHen);
  const batDau = Date.now();
  const thu = () => {
    if (hoc.xem !== "doc" || hoc.doan !== id || $("t-hoc").hidden) return;
    const doi = Math.max(batDau + 20_000, moCuoi + 30_000) - Date.now();
    if (doi > 0) return void (moHen = setTimeout(thu, doi));
    const td = tienDo();
    if (td.dangDoc?.doan === id && td.dangDoc.luc?.slice(0, 10) === homNayIso()) return;
    moCuoi = Date.now();
    td.dangDoc = { doan: id, luc: lucNay() };
    td.lanDocCuoi = td.dangDoc.luc;
    guiLenh({ hanhDong: "mo", doan: id }, { loai: "hoc", tt: "hoc-tt", im: true });
  };
  moHen = setTimeout(thu, 20_000);
}

function moDoan(id) {
  const v = viTri(id);
  if (!v) return;
  Object.assign(hoc, { xem: "doc", doan: id, ma: v.sach.ma, cauCuoi: null });
  trangThai("", false, "hoc-tt");
  veHoc();
  window.scrollTo(0, 0);
  henMo(id);
}

async function banVoiJarvis() {
  const id = hoc.doan;
  const dd = tienDo().danhDau[id] ?? [];
  const chiSo = hoc.cauCuoi != null && dd.includes(hoc.cauCuoi) ? hoc.cauCuoi : dd[dd.length - 1];
  const cau = chiSo != null ? hoc.van?.[chiSo]?.slice(0, 300) : undefined;
  if (DEMO) return trangThai("Số liệu mẫu: không gửi thật. Khi dùng thật, JARVIS sẽ nhắn trong chat khoảng 30 giây nữa.", false, "hoc-tt");
  trangThai("Đang gửi…", false, "hoc-tt");
  try {
    const r = await goi(`&lenh=${encodeURIComponent(JSON.stringify({ loai: "hoc", hanhDong: "ban", doan: id, ...(cau ? { cau } : {}) }))}`);
    if (!r.ok) throw new Error(r.error || "Apps Script từ chối lệnh");
    trangThai("JARVIS sẽ nhắn trong chat khoảng 30 giây nữa.", false, "hoc-tt");
    setTimeout(() => tg?.close(), 2500);
  } catch (e) {
    trangThai(`Không gửi được: ${e.message || e}`, true, "hoc-tt");
  }
}

$("hoc").addEventListener("click", async (e) => {
  const t = e.target;
  const ve = t.closest("[data-ve]");
  if (ve) { hoc.xem = ve.dataset.ve; hoc.tim = ""; trangThai("", false, "hoc-tt"); veHoc(); window.scrollTo(0, 0); return; }
  const ml = t.closest("[data-ml]");
  if (ml) { Object.assign(hoc, { xem: "ml", ma: ml.dataset.ml, tim: "" }); trangThai("", false, "hoc-tt"); veHoc(); window.scrollTo(0, 0); return; }
  const di = t.closest("[data-doc],[data-di]");
  if (di) { if (!di.disabled) moDoan(di.dataset.doc ?? di.dataset.di); return; }
  const co = t.closest("[data-co]");
  if (co) {
    coChu = CO_CHU[Math.max(0, Math.min(CO_CHU.length - 1, CO_CHU.indexOf(coChu) + Number(co.dataset.co)))];
    $("hoc").querySelector(".van")?.style.setProperty("--co", `${coChu}px`);
    luu.ghi("jarvis-co-chu", String(coChu));
    try { cloud()?.setItem("co_chu", String(coChu)); } catch {}
    return;
  }
  if (t.closest("[data-ban]")) return banVoiJarvis();
  const id = hoc.doan;
  const td = tienDo();
  if (t.closest("[data-xong]")) {
    const cu = td.daXong[id];
    td.daXong[id] = homNayIso();
    veHoc();
    const ok = await guiLenh({ hanhDong: "xong", doan: id }, { loai: "hoc", tt: "hoc-tt" });
    if (!ok && !DEMO) { if (cu) td.daXong[id] = cu; else delete td.daXong[id]; if (hoc.doan === id) veHoc(); }
    return;
  }
  const p = t.closest(".van p[data-cau]");
  if (p) {
    const i = Number(p.dataset.cau);
    const lat = () => {
      const ds = td.danhDau[id] ?? [];
      td.danhDau[id] = ds.includes(i) ? ds.filter((x) => x !== i) : [...ds, i].sort((a, b) => a - b);
      if (hoc.doan === id) $("hoc").querySelector(`.van p[data-cau="${i}"]`)?.classList.toggle("danh-dau", td.danhDau[id].includes(i));
    };
    lat();
    hoc.cauCuoi = td.danhDau[id].includes(i) ? i : null;
    const ok = await guiLenh({ hanhDong: "danh_dau", doan: id, chiSo: i }, { loai: "hoc", tt: "hoc-tt", im: true });
    if (!ok && !DEMO) lat();
  }
});

// ---------- NGHE: audio bài học (v5.4) ----------
// The PC reads every passage aloud (Edge HoaiMy) and pushes OGG/Opus to Drive; files come through Apps Script
// (&am=<id>, behind the Telegram signature check), are kept on this phone (IndexedDB "jarvis-am", at most 40),
// and play in one <audio> element, so listening goes on across tabs and, where the WebView allows, screen off.
const AM = $("am");
const ph = {
  id: null, // passage loaded in the player
  url: null,
  dangTai: false,
  tu: 0, // seek here once loaded (resume)
  sau: null, // passage after the current one (prefetched)
  baoSau: null, // next passage has no audio yet
  menu: false,
  tuChuyen: luu.doc("jarvis-am-tu") !== "0",
  toc: TOC_DO.includes(Number(luu.doc("jarvis-am-toc"))) ? Number(luu.doc("jarvis-am-toc")) : 1,
  taoLai: new Map(), // passage → version it had when "Tạo lại" was pressed
  cho: (() => { try { return JSON.parse(luu.doc("jarvis-am-vi-tri") || "null"); } catch { return null; } })(),
};
const amCua = (id) => H()?.am?.[id] ?? null;
const idsSach = (id) => viTri(id)?.ds.map((d) => d.id) ?? [];

const amDb = () =>
  new Promise((ok, loi) => {
    try {
      const r = indexedDB.open("jarvis-am", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("am");
      r.onsuccess = () => ok(r.result);
      r.onerror = () => loi(r.error);
    } catch (e) {
      loi(e);
    }
  });
async function amTrenMay(id, phienBan) {
  try {
    const db = await amDb();
    return await new Promise((ok) => {
      const g = db.transaction("am").objectStore("am").get(id);
      g.onsuccess = () => ok(g.result?.phienBan === phienBan ? g.result.blob : null);
      g.onerror = () => ok(null);
    });
  } catch {
    return null;
  }
}
/** Store (or touch) one file, then drop the least recently heard beyond 40, never the one playing or the next. */
async function cerAm(id, phienBan, blob) {
  try {
    const db = await amDb();
    await new Promise((ok) => {
      const t = db.transaction("am", "readwrite");
      t.objectStore("am").put({ phienBan, blob, luc: Date.now() }, id);
      t.oncomplete = ok;
      t.onerror = ok;
    });
    const ds = await new Promise((ok) => {
      const ra = [];
      const c = db.transaction("am").objectStore("am").openCursor();
      c.onsuccess = () => {
        const cur = c.result;
        if (!cur) return ok(ra);
        ra.push({ id: cur.key, luc: cur.value.luc });
        cur.continue();
      };
      c.onerror = () => ok(ra);
    });
    const xoa = chonXoa(ds, [id, ph.id, ph.sau].filter(Boolean));
    if (xoa.length) {
      const st = db.transaction("am", "readwrite").objectStore("am");
      for (const k of xoa) st.delete(k);
    }
  } catch {}
}
/** A playable URL for one passage: this phone's copy when its version matches, else fetched from Apps Script. */
async function layAm(id) {
  if (DEMO) return "am-mau.ogg";
  const a = amCua(id);
  if (!a) throw new Error("đoạn này chưa có audio");
  let blob = await amTrenMay(id, a[0]);
  let luuLai = true; // a local hit is touched (last heard), a fetched file only kept when it is the right version
  if (!blob) {
    const r = await goi(`&am=${encodeURIComponent(`sach/${id}`)}`);
    if (!r?.ok) throw new Error(r?.error === "chua_co_am" ? "PC chưa đẩy audio này lên" : r?.error || "không tải được audio");
    const bin = atob(r.b64);
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    blob = new Blob([u8], { type: r.mime || "audio/ogg" });
    luuLai = khopBam(a[0], r.bam);
  }
  if (luuLai) void cerAm(id, a[0], blob);
  return URL.createObjectURL(blob);
}

/** Listening to a passage counts as reading it (same rule as opening it: once a day, not more than every 30 s). */
function moKhiNghe(id) {
  const td = tienDo();
  if (td.dangDoc?.doan === id && td.dangDoc.luc?.slice(0, 10) === homNayIso()) return;
  if (Date.now() - moCuoi < 30_000) return;
  moCuoi = Date.now();
  td.dangDoc = { doan: id, luc: lucNay() };
  td.lanDocCuoi = td.dangDoc.luc;
  guiLenh({ hanhDong: "mo", doan: id }, { loai: "hoc", tt: "hoc-tt", im: true });
}

function datMediaSession(id) {
  if (!("mediaSession" in navigator)) return;
  const v = viTri(id);
  try {
    navigator.mediaSession.metadata = new MediaMetadata({ title: v?.ds[v.i]?.ten ?? id, artist: v?.sach.ten ?? "", album: "JARVIS · Học" });
  } catch {}
}
if ("mediaSession" in navigator) {
  const dat = (a, f) => { try { navigator.mediaSession.setActionHandler(a, f); } catch {} };
  dat("play", () => AM.play());
  dat("pause", () => AM.pause());
  dat("seekbackward", () => (AM.currentTime = Math.max(0, AM.currentTime - 15)));
  dat("nexttrack", () => { const s = doanSau(idsSach(ph.id), ph.id); if (s && amCua(s)) phat(s); });
  dat("previoustrack", () => (AM.currentTime = 0));
}

async function phat(id, tu = 0) {
  ph.id = id;
  ph.baoSau = null;
  ph.cho = null;
  ph.menu = false;
  ph.sau = doanSau(idsSach(id), id);
  if (!amCua(id)) return veAm();
  ph.dangTai = true;
  veAm();
  try {
    const url = await layAm(id);
    if (ph.id !== id) return URL.revokeObjectURL(url);
    if (ph.url?.startsWith("blob:")) URL.revokeObjectURL(ph.url);
    ph.url = url;
    ph.tu = tu;
    AM.src = url;
    AM.playbackRate = ph.toc;
    await AM.play();
    AM.playbackRate = ph.toc;
    datMediaSession(id);
    moKhiNghe(id);
  } catch (e) {
    trangThai(`Không phát được: ${e.message || e}`, true, "hoc-tt");
  } finally {
    ph.dangTai = false;
    veAm();
  }
}

AM.addEventListener("loadedmetadata", () => {
  if (ph.tu > 0 && ph.tu < AM.duration - 1) AM.currentTime = ph.tu;
  ph.tu = 0;
});
AM.addEventListener("play", () => veAm());
AM.addEventListener("pause", () => veAm());
AM.addEventListener("ended", () => {
  const xong = ph.id;
  luu.ghi("jarvis-am-vi-tri", "null");
  const sau = doanSau(idsSach(xong), xong);
  if (!ph.tuChuyen || !sau) return veAm();
  if (!amCua(sau)) {
    ph.baoSau = sau;
    return veAm();
  }
  // The reading page follows the voice when it shows the passage that just ended.
  if (hoc.xem === "doc" && hoc.doan === xong && !$("t-hoc").hidden) moDoan(sau);
  phat(sau);
});
let luuViTriCuoi = 0;
AM.addEventListener("timeupdate", () => {
  for (const e of document.querySelectorAll("[data-am-gio]")) e.textContent = gioAm();
  if (Date.now() - luuViTriCuoi > 5000 && ph.id) {
    luuViTriCuoi = Date.now();
    luu.ghi("jarvis-am-vi-tri", JSON.stringify({ id: ph.id, giay: Math.floor(AM.currentTime) }));
  }
  const sau = ph.sau;
  if (sau && sau !== ph.daTaiTruoc && canTaiTruoc(AM.duration - AM.currentTime) && amCua(sau) && !DEMO) {
    ph.daTaiTruoc = sau;
    layAm(sau).then((u) => URL.revokeObjectURL(u)).catch(() => {});
  }
});

const dangPhat = (id) => ph.id === id && !AM.paused && !AM.ended;
const tongGiay = (id) => (AM.src && ph.id === id && Number.isFinite(AM.duration) ? AM.duration : amCua(id)?.[1] ?? 0);
const gioAm = () => `${dongHo(ph.id ? AM.currentTime : ph.cho?.giay ?? 0)} / ${dongHo(tongGiay(ph.id ?? ph.cho?.id))}`;
const tocChu = () => `${String(ph.toc).replace(".", ",")}x`;
const tenNgan = (id) => { const v = viTri(id); return v ? v.ds[v.i].ten : id; };

/** The listening bar at the top of the reading page. */
function veAmDoc() {
  const o = $("am-doc");
  if (!o) return;
  const id = hoc.doan;
  if (ph.taoLai.has(id) && !(amCua(id) && amCua(id)[0] !== ph.taoLai.get(id))) {
    o.innerHTML = `<div class="am-thanh"><span class="am-ghi">Đang tạo lại audio đoạn này… (thường 1–2 phút)</span></div>`;
    return;
  }
  if (!amCua(id)) {
    const t = H()?.amTong;
    o.innerHTML = `<div class="am-thanh"><span class="am-ghi">Chưa có audio${t ? ` · đã có ${t.xong}/${t.tong} đoạn` : ""}</span>
      <button class="nut" data-am="tao-ngay">Tạo ngay</button></div>`;
    return;
  }
  const dang = dangPhat(id);
  const day = ph.id === id;
  o.innerHTML = `<div class="am-thanh">
      <button class="nut chinh am-phat" data-am="phat" aria-label="${dang ? "Tạm dừng" : "Nghe"}">${ph.dangTai && day ? "Đang tải…" : dang ? "❚❚ Tạm dừng" : day && AM.ended ? "▶ Nghe lại" : day ? "▶ Nghe tiếp" : "▶ Nghe"}</button>
      <span class="am-gio so" ${day ? "data-am-gio" : ""}>${day ? gioAm() : dongHo(tongGiay(id))}</span>
      <button class="nut" data-am="lui" aria-label="Lùi 15 giây"${day ? "" : " disabled"}>−15s</button>
      <button class="nut so" data-am="toc" aria-label="Tốc độ">${tocChu()}</button>
      <label class="am-tu"><input type="checkbox" data-am="tu"${ph.tuChuyen ? " checked" : ""}> Tự chuyển</label>
      <span class="am-menu-o">
        <button class="nut" data-am="menu" aria-label="Thêm" aria-expanded="${ph.menu}">⋯</button>
        ${ph.menu ? `<span class="am-menu"><button class="nut" data-am="tao-lai">Tạo lại audio đoạn này</button></span>` : ""}
      </span>
    </div>`;
}

/** The small bar stuck to the bottom of every tab while something is loaded (or can be resumed). */
function veAmNho() {
  const o = $("am-nho");
  const id = ph.id ?? ph.cho?.id;
  if (!id || !viTri(id)) {
    o.hidden = true;
    document.body.classList.remove("co-am");
    return;
  }
  o.hidden = false;
  document.body.classList.add("co-am");
  const dang = dangPhat(id);
  const sau = ph.baoSau;
  o.innerHTML = sau
    ? `<span class="am-nho-ten">Đoạn sau chưa có audio</span><button class="nut" data-am="tao-ngay-sau">Tạo ngay</button><button class="nut" data-am="dong" aria-label="Đóng">✕</button>`
    : `<button class="nut am-phat" data-am="phat-nho" aria-label="${dang ? "Tạm dừng" : "Nghe"}">${dang ? "❚❚" : "▶"}</button>
       <button class="am-nho-ten lien-ket" data-am="mo">${ph.cho && !ph.id ? "Nghe tiếp · " : ""}${esc(tenNgan(id))}</button>
       <span class="am-gio so" data-am-gio>${gioAm()}</span>
       <button class="nut" data-am="sau" aria-label="Đoạn sau"${doanSau(idsSach(id), id) ? "" : " disabled"}>›|</button>`;
}

function veAm() {
  if (hoc.xem === "doc") veAmDoc();
  veAmNho();
}

async function lenhAm(hanhDong, id) {
  return guiLenh({ hanhDong, id: `sach/${id}` }, { loai: "am", tt: "hoc-tt" });
}

document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-am]");
  if (!b || b.tagName === "INPUT") return;
  const viec = b.dataset.am;
  const id = b.closest("#am-nho") ? ph.id ?? ph.cho?.id : hoc.doan;
  switch (viec) {
    case "phat":
    case "phat-nho":
      if (ph.id === id && AM.src) return void (AM.paused ? AM.play() : AM.pause());
      return phat(id, ph.cho?.id === id ? ph.cho.giay : 0);
    case "lui":
      AM.currentTime = Math.max(0, AM.currentTime - 15);
      return;
    case "toc":
      ph.toc = tocDoSau(ph.toc);
      AM.playbackRate = ph.toc;
      luu.ghi("jarvis-am-toc", String(ph.toc));
      try { cloud()?.setItem("am_toc", String(ph.toc)); } catch {}
      return veAm();
    case "menu":
      ph.menu = !ph.menu;
      return veAm();
    case "tao-lai": {
      ph.menu = false;
      if (!confirm("Tạo lại audio đoạn này? PC đọc lại từ đầu, thường mất 1–2 phút.")) return veAm();
      ph.taoLai.set(id, amCua(id)?.[0] ?? null);
      veAm();
      if (!(await lenhAm("tao_lai", id))) ph.taoLai.delete(id);
      return veAm();
    }
    case "tao-ngay":
      return void lenhAm("tao_ngay", id);
    case "tao-ngay-sau":
      return void lenhAm("tao_ngay", ph.baoSau);
    case "dong":
      ph.baoSau = null;
      ph.id = null;
      ph.cho = null;
      return veAm();
    case "sau": {
      const s = doanSau(idsSach(id), id);
      if (!s) return;
      if (amCua(s)) return phat(s);
      ph.baoSau = s;
      return veAm();
    }
    case "mo":
      moTrang("hoc");
      return moDoan(id);
  }
});
document.addEventListener("change", (e) => {
  if (e.target.dataset?.am !== "tu") return;
  ph.tuChuyen = e.target.checked;
  luu.ghi("jarvis-am-tu", ph.tuChuyen ? "1" : "0");
});

// ---------- NHẮC CHỦ ĐỘNG (Tuỳ chọn) ----------
const TEN_CHU_DONG = {
  ngu_khuya: "Nhắc ngủ khuya (nhắc dồn 4 bậc)",
  cam_ket_den_han: "Lời hứa đến hạn",
  mu_du_lieu: "Báo khi mất số liệu điện thoại",
  on_tap: "Ôn tập và đọc tiếp sách",
  mxh_ban_ngay: "Mạng xã hội ban ngày quá mức (giai đoạn 2)",
  it_van_dong: "Ít vận động (giai đoạn 3)",
};
function veChuDong() {
  const bat = KHO?.chuDong?.bat;
  if (!bat) return void ($("dsCd").innerHTML = `<p class="trong">PC chưa gửi cài đặt nhắc (JARVIS đang khởi động?).</p>`);
  $("dsCd").innerHTML = Object.entries(TEN_CHU_DONG).map(([bo, ten]) => `<div class="cd-hang">
      <span>${esc(ten)}</span>
      <label class="cong-tac"><input type="checkbox" data-cd="${bo}"${bat[bo] ? " checked" : ""} aria-label="${esc(ten)}"><span></span></label>
    </div>`).join("");
}
$("dsCd").addEventListener("change", async (e) => {
  const bo = e.target.dataset?.cd;
  if (!bo) return;
  const bat = e.target.checked;
  e.target.disabled = true;
  const ok = await guiLenh({ bo, bat }, { loai: "chu_dong", tt: "cd-tt" });
  e.target.disabled = false;
  if (ok) KHO.chuDong.bat[bo] = bat;
  else e.target.checked = !bat;
});

// ---------- LỊCH ----------
let dangSua = null; // the schedule item being edited, or null for a new one
function veLich() {
  const ds = [...(KHO?.lich ?? [])].sort((a, b) => (a.ngay ?? "").localeCompare(b.ngay ?? "") || a.gio.localeCompare(b.gio));
  $("lich-ds").innerHTML = ds.length ? ds.map((v) => `
    <div class="lich-dong ${v.bat ? "" : "tat"}" data-id="${esc(v.id)}">
      <div class="gio so">${esc(v.gio)}</div>
      <button class="lich-giua" data-sua="${esc(v.id)}"><span class="lich-ten">${esc(v.ten || v.noiDung)}</span>
        <span class="lich-khi">${esc(v.khi)} · ${v.kieu === "nhac" ? "nhắn nguyên văn" : "giao JARVIS"}${v.coDinh ? " · cố định" : ""}</span></button>
      <label class="cong-tac" title="${v.bat ? "Đang bật" : "Đang tắt"}"><input type="checkbox" data-bat="${esc(v.id)}" ${v.bat ? "checked" : ""} aria-label="Bật ${esc(v.ten)}"><span></span></label>
    </div>`).join("") : `<p class="trong">Chưa có lịch nào.</p>`;
}

function trangThai(chu, loi = false, id = "lich-tt") {
  const p = $(id);
  if (!p) return;
  p.textContent = chu;
  p.classList.toggle("loi-tt", loi);
  p.hidden = !chu;
}

/** Queue a command for the PC and wait for its answer. `im`: only show the status line on failure. */
async function guiLenh(lenh, { loai = "lich", tt = "lich-tt", im = false } = {}) {
  const trangThai_ = (chu, loi = false) => { if (!im || loi) trangThai(chu, loi, tt); };
  trangThai_("Đang gửi tới PC… (thường dưới 30 giây)");
  if (DEMO) {
    await new Promise((r) => setTimeout(r, 600));
    trangThai_("Số liệu mẫu: không gửi thật.");
    return false;
  }
  try {
    const r = await goi(`&lenh=${encodeURIComponent(JSON.stringify({ loai, ...lenh }))}`);
    if (!r.ok) throw new Error(r.error || "Apps Script từ chối lệnh");
    const het = Date.now() + 120_000;
    while (Date.now() < het) {
      await new Promise((ok) => setTimeout(ok, 3000));
      const t = await goi(`&lenh_tt=${encodeURIComponent(r.id)}`);
      if (t.ok && t.trangThai === "xong") {
        trangThai_(t.ketQua?.thongBao || "Xong", !t.ketQua?.ok);
        if (t.ketQua?.ok) setTimeout(() => napKho().then(napHomNay).catch(() => {}), 5000);
        return !!t.ketQua?.ok;
      }
    }
    trangThai_("PC chưa trả lời sau 2 phút (máy tắt hoặc JARVIS đang khởi động). Lệnh vẫn nằm trong hàng đợi, PC bật lên sẽ làm.", true);
  } catch (e) {
    trangThai_(`Không gửi được: ${e.message || e}`, true);
  }
  return false;
}

$("lich-ds").addEventListener("change", async (e) => {
  const id = e.target.dataset?.bat;
  if (!id) return;
  const bat = e.target.checked;
  e.target.disabled = true;
  const ok = await guiLenh({ hanhDong: bat ? "bat" : "tat", id });
  e.target.disabled = false;
  if (!ok) e.target.checked = !bat;
  else { const v = KHO.lich.find((x) => x.id === id); if (v) v.bat = bat; veLich(); }
});
$("lich-ds").addEventListener("click", (e) => {
  const id = e.target.closest("[data-sua]")?.dataset.sua;
  if (id) moForm(KHO.lich.find((v) => v.id === id));
});
$("lich-them").onclick = () => moForm(null);

const F = $("lich-form");
function capNhatLap() {
  const lap = F.lap.value;
  $("lf-thu").hidden = lap !== "thu";
  $("lf-ngay").hidden = lap !== "mot";
}
F.addEventListener("change", (e) => { if (e.target.name === "lap") capNhatLap(); });

function moForm(v) {
  dangSua = v;
  F.reset();
  $("lf-tieu-de").textContent = v ? `Sửa: ${v.ten || v.noiDung}` : "Lịch nhắc mới";
  F.ten.value = v?.ten ?? "";
  F.noiDung.value = v?.noiDung ?? "";
  F.gio.value = v?.gio ?? "";
  F.lap.value = v?.ngay ? "mot" : v?.thu?.length ? "thu" : "ngay";
  for (const c of $("lf-thu").querySelectorAll("input")) c.checked = !!v?.thu?.includes(Number(c.value));
  F.ngay.value = v?.ngay ?? homNayIso();
  F.kieu.value = v?.kieu ?? "nhac";
  const coDinh = !!v?.coDinh;
  F.ten.disabled = F.noiDung.disabled = coDinh;
  for (const r of $("lf-kieu").querySelectorAll("input")) r.disabled = coDinh;
  F.querySelector('input[name=lap][value="mot"]').disabled = coDinh;
  $("lf-xoa").hidden = !v || coDinh;
  capNhatLap();
  F.hidden = false;
  $("lich-them").hidden = true;
  F.scrollIntoView({ behavior: "smooth", block: "start" });
}
function dongForm() {
  F.hidden = true;
  $("lich-them").hidden = false;
  dangSua = null;
}
$("lf-huy").onclick = dongForm;

F.addEventListener("submit", async (e) => {
  e.preventDefault();
  const lap = F.lap.value;
  const thu = lap === "thu" ? [...$("lf-thu").querySelectorAll("input:checked")].map((c) => Number(c.value)) : null;
  if (lap === "thu" && !thu.length) return trangThai("Chọn ít nhất một thứ trong tuần.", true);
  if (lap === "mot" && !F.ngay.value) return trangThai("Chọn ngày cho lịch một lần.", true);
  const lenh = {
    hanhDong: dangSua ? "sua" : "them",
    ...(dangSua ? { id: dangSua.id } : {}),
    gio: F.gio.value,
    thu,
    ...(dangSua?.coDinh
      ? {}
      : { ten: F.ten.value.trim() || F.noiDung.value.trim().slice(0, 60), noiDung: F.noiDung.value, kieu: F.kieu.value, ngay: lap === "mot" ? F.ngay.value : null }),
  };
  const nut = F.querySelector("[type=submit]");
  nut.disabled = true;
  const ok = await guiLenh(lenh);
  nut.disabled = false;
  if (ok) dongForm();
});

$("lf-xoa").onclick = async () => {
  const v = dangSua;
  if (!v) return;
  const dongY = await new Promise((ok) =>
    tg?.showConfirm ? tg.showConfirm(`Xoá lịch “${v.ten}”?`, ok) : ok(window.confirm(`Xoá lịch “${v.ten}”?`)));
  if (!dongY) return;
  if (await guiLenh({ hanhDong: "xoa", id: v.id })) {
    KHO.lich = KHO.lich.filter((x) => x.id !== v.id);
    dongForm();
    veLich();
  }
};

// ---------- USAGE ----------
let theo = "ngay";
const KIEU_O = { ngay: "date", thang: "month", nam: "number" };
function datKhoang() {
  const tu = $("us-tu"), den = $("us-den");
  tu.type = den.type = KIEU_O[theo];
  const nay = homNayIso();
  if (theo === "ngay") {
    tu.value = new Date(Date.now() + 7 * 3600_000 - 29 * 86400_000).toISOString().slice(0, 10);
    den.value = nay;
  } else if (theo === "thang") {
    tu.value = `${Number(nay.slice(0, 4)) - 1}-${nay.slice(5, 7)}`;
    den.value = nay.slice(0, 7);
  } else {
    tu.value = "2025"; den.value = nay.slice(0, 4);
    tu.min = den.min = "2025"; tu.max = den.max = "2100";
  }
}
$("us-theo").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-theo]");
  if (!b) return;
  theo = b.dataset.theo;
  for (const x of $("us-theo").querySelectorAll("button")) x.classList.toggle("dang", x === b);
  datKhoang();
  veUsage();
});
$("us-tu").onchange = $("us-den").onchange = () => veUsage();

function veUsage() {
  if (!KHO) return;
  const rows = locUsage(KHO.usage?.[theo] ?? [], $("us-tu").value, $("us-den").value);
  const t = tongUsage(rows);
  $("us-tong").innerHTML = `Trong khoảng: <b>${usd(t.usd)}</b> · ${soVN(t.luot)} lượt · ${nghin(t.tokenVao)} token vào, ${nghin(t.tokenRa)} ra · giọng ${soVN(t.luotGiong)} lượt, ${soVN(t.giayGiong / 60, 1)} phút`;
  const tangDan = [...rows].reverse().slice(-31);
  const nhan = { ngay: (d) => ngayNgan(d.ky), thang: (d) => `${d.ky.slice(5, 7)}/${d.ky.slice(2, 4)}`, nam: (d) => d.ky }[theo];
  if (tangDan.length) veCot($("us-chart"), tangDan, ["usd"], ["--c-usd"], nhan, (v) => usd(v), ["Chi phí"]);
  else $("us-chart").innerHTML = `<p class="trong">Không có lượt nào trong khoảng này.</p>`;
  const tenKy = { ngay: "Ngày", thang: "Tháng", nam: "Năm" }[theo];
  const hienKy = { ngay: (k) => ngayNgan(k), thang: (k) => `${k.slice(5, 7)}/${k.slice(0, 4)}`, nam: (k) => k }[theo];
  $("us-bang").innerHTML = `<thead><tr><th>${tenKy}</th><th>Lượt</th><th>Vào</th><th>Ra</th><th>USD</th><th>Giọng</th></tr></thead>
    <tbody>${rows.map((r) => `<tr><td>${hienKy(r.ky)}</td><td>${soVN(r.luot)}</td><td>${nghin(r.tokenVao)}</td><td>${nghin(r.tokenRa)}</td><td>${usd(r.usd)}</td><td>${r.luotGiong ? `${r.luotGiong} · ${soVN(r.giayGiong / 60, 1)}′` : "–"}</td></tr>`).join("")}</tbody>
    ${rows.length > 1 ? `<tfoot><tr><td>Tổng</td><td>${soVN(t.luot)}</td><td>${nghin(t.tokenVao)}</td><td>${nghin(t.tokenRa)}</td><td>${usd(t.usd)}</td><td>${t.luotGiong ? `${t.luotGiong} · ${soVN(t.giayGiong / 60, 1)}′` : "–"}</td></tr></tfoot>` : ""}`;
}

function veTaiKhoan() {
  const o = KHO.openrouter ?? {};
  $("us-or").innerHTML = o.loi
    ? `<p class="trong">Không đọc được số dư: ${esc(o.loi)}</p>`
    : `<dl class="dong-so so">
        <dt>Số dư tài khoản</dt><dd><b>${usd(o.soDu)}</b></dd>
        <dt>Đã nạp / đã dùng</dt><dd>${usd(o.daNap)} / ${usd(o.daDung)}</dd>
        <dt>Key này hôm nay</dt><dd>${usd(o.keyHomNay)}</dd>
        <dt>Key này 7 ngày</dt><dd>${usd(o.keyTuan)}</dd>
        <dt>Key này tháng này</dt><dd>${usd(o.keyThang)}</dd>
      </dl>
      <p class="ghi-chu">Số dư là của cả tài khoản OpenRouter. “Key này” gồm mọi nơi dùng chung key, không chỉ JARVIS; phần của riêng JARVIS là bảng phía trên.</p>`;
  const nay = homNayIso();
  const ngay = (KHO.usage?.ngay ?? []).find((r) => r.ky === nay);
  const thang = (KHO.usage?.thang ?? []).find((r) => r.ky === nay.slice(0, 7));
  const han = Number(luu.doc("jarvis-han-gemini")) || 0;
  const luotNay = ngay?.luotGiong ?? 0;
  const ptHan = han ? Math.min(100, (100 * luotNay) / han) : null;
  $("us-gg").innerHTML = `<dl class="dong-so so">
      <dt>Hôm nay</dt><dd>${luotNay}${han ? ` / ${han}` : ""} lượt · ${soVN((ngay?.giayGiong ?? 0) / 60, 1)} phút</dd>
      <dt>Tháng này</dt><dd>${thang?.luotGiong ?? 0} lượt · ${soVN((thang?.giayGiong ?? 0) / 60, 1)} phút</dd>
    </dl>
    ${ptHan == null ? "" : `<div class="thanh ${ptHan > 80 ? "gan" : ""}" role="img" aria-label="Đã dùng ${ptHan.toFixed(0)}% hạn mức hôm nay"><i style="width:${ptHan}%"></i></div>`}
    <label class="han-muc">Hạn mức mỗi ngày <input id="us-han" type="number" inputmode="numeric" min="0" step="1" value="${han || ""}" placeholder="lượt"> lượt</label>
    <p class="ghi-chu">Google không có API cho biết key còn bao nhiêu lượt, nên đây là số JARVIS tự đếm mỗi lần nghe hoặc đọc tin thoại. Hạn mức xem trong Google AI Studio (Rate limits) rồi nhập một lần ở đây.</p>`;
  $("us-han").addEventListener("change", (e) => {
    const v = String(Math.max(0, Math.round(Number(e.target.value) || 0)));
    luu.ghi("jarvis-han-gemini", v);
    try { cloud()?.setItem("han_gemini", v); } catch {}
    veTaiKhoan();
  });
  const c = KHO.context ?? {};
  const pt = c.token == null ? null : Math.min(100, (100 * c.token) / c.nguongCompact);
  $("us-ctx").innerHTML = `<dl class="dong-so so">
      <dt>Phiên chat hiện tại</dt><dd>${c.token == null ? "chưa đo" : `${soVN(c.token)} token`}</dd>
      <dt>Tự tóm tắt (compact) ở</dt><dd>${soVN(c.nguongCompact)} token</dd>
      <dt>Cửa sổ của model</dt><dd>${soVN(c.cuaSo)} token</dd>
    </dl>
    ${pt == null ? "" : `<div class="thanh ${pt > 85 ? "gan" : ""}" role="img" aria-label="${pt.toFixed(0)}% ngưỡng"><i style="width:${pt}%"></i></div>`}
    <p class="ghi-chu">Khi chạm ngưỡng, Pi tóm tắt phần cũ của cuộc chat. Nhật ký, bản tin, lịch và những điều JARVIS ghi vào Ghi nhớ nằm trong vault nên không mất.</p>`;
  $("us-moi").textContent = `PC gửi dữ liệu lúc ${KHO.taoLuc}${DEMO ? " · SỐ LIỆU MẪU" : ""}`;
}

// ---------- load ----------
function hienKho() {
  veGiong();
  veChuDong();
  hienNhatKy();
  veBt();
  // A refresh must not steal the cursor from a search box the owner is typing in.
  if (!$("hoc").contains(document.activeElement) || document.activeElement.tagName !== "INPUT") veHoc();
  veLich();
  veTaiKhoan();
  veUsage();
  veAm();
}
let veBt = () => {};

// ---------- this phone's copy: open instantly from it, then refresh in the background ----------
const KHO_LUU = "jarvis-kho-v1";
/** A bundle older than this means the PC is resting: the Hôm nay numbers then come straight from the Sheet. */
const KHO_MOI_PHUT = 15;
function khoTrenMay() {
  try {
    const s = luu.doc(KHO_LUU);
    return s ? JSON.parse(s) : null;
  } catch {
    return null;
  }
}
const tuoiPhut = (luc) => (luc ? (vnNow().getTime() - Date.parse(`${luc.replace(" ", "T")}:00Z`)) / 60_000 : Infinity);
function baoCapNhat(trangThai) {
  const e = $("capNhat");
  if (!e) return;
  clearTimeout(baoCapNhat.t);
  e.className = `cap-nhat ${trangThai}`;
  e.textContent =
    trangThai === "dang" ? "Đang cập nhật…" :
    trangThai === "cu" ? `Chưa cập nhật được · đang hiện bản lúc ${KHO?.taoLuc?.slice(11) ?? "?"}` :
    trangThai === "xong" ? "Đã cập nhật" : "";
  e.hidden = !e.textContent;
  if (trangThai === "xong") baoCapNhat.t = setTimeout(() => (e.hidden = true), 2500);
}

let veHomNayCuoi = null;
function veHomNay(snap) {
  veHomNayCuoi = hienHomNay(snap);
}
/** Hôm nay from the bundle when it is fresh, else from the Sheet (owner corrections applied on the phone). */
async function napHomNay() {
  if (KHO?.snap && tuoiPhut(KHO.taoLuc) <= KHO_MOI_PHUT) return veHomNay(KHO.snap);
  const raw = DEMO ? duLieuMau() : await goi("");
  if (raw.ok === false) throw Object.assign(new Error(raw.error), { ma: raw.error });
  veHomNay(KHO?.suaNgu?.length ? { ...raw, sleep: apSuaNgu(raw.sleep, KHO.suaNgu) } : raw);
}

async function napKho() {
  const k = DEMO ? khoMau() : await goi("&kho=1");
  if (k.ok === false) throw Object.assign(new Error(k.error), { ma: k.error });
  for (const [id, cu] of ph.taoLai) if ((k.hoc?.am?.[id]?.[0] ?? null) !== cu && k.hoc?.am?.[id]) ph.taoLai.delete(id);
  const bamCu = KHO?.hoc?.bam ?? {};
  for (const [ma, b] of Object.entries(k.hoc?.bam ?? {})) if (bamCu[ma] && bamCu[ma] !== b) SACH.delete(ma);
  KHO = k;
  if (!DEMO) luu.ghi(KHO_LUU, JSON.stringify(k));
  hienKho();
}

function ngayNay() {
  const v = vnNow();
  $("ngayNay").textContent = `${THU[v.getUTCDay()]}, ${v.getUTCDate()} ${THANG[v.getUTCMonth() + 1]}`;
}

async function main() {
  tg?.ready();
  tg?.expand();
  apTheme();
  napGiaoDienDaLuu();
  try {
    cloud()?.getItem("han_gemini", (loi, v) => {
      if (!loi && v && v !== luu.doc("jarvis-han-gemini")) { luu.ghi("jarvis-han-gemini", v); if (KHO) veTaiKhoan(); }
    });
  } catch {}
  try {
    cloud()?.getItem("co_chu", (loi, v) => {
      if (!loi && CO_CHU.includes(Number(v)) && Number(v) !== coChu) {
        coChu = Number(v);
        luu.ghi("jarvis-co-chu", v);
        $("hoc").querySelector(".van")?.style.setProperty("--co", `${coChu}px`);
      }
    });
  } catch {}
  try {
    cloud()?.getItem("am_toc", (loi, v) => {
      if (!loi && TOC_DO.includes(Number(v)) && Number(v) !== ph.toc) { ph.toc = Number(v); AM.playbackRate = ph.toc; luu.ghi("jarvis-am-toc", v); veAm(); }
    });
  } catch {}
  tg?.onEvent?.("themeChanged", apTheme);
  ngayNay();
  const doan0 = q.get("doan");
  const mo = doan0 ? "hoc" : (location.hash || "").slice(1) || luu.doc("jarvis-trang") || "hom-nay";
  moTrang(mo);
  veHoc();
  datKhoang();
  veBt = () => danhSach($("bt"), () => KHO?.banTin ?? [], { tieuDe: "bản tin", trong: "Chưa có bản tin. JARVIS làm bản tin lúc 11:30 mỗi ngày." });

  window.__veLai = () => { veHomNayCuoi?.(); if (KHO) veUsage(); };
  if (!DEMO && (!tg?.initData || !API)) return hienLoi("ngoai_telegram");
  // Draw from this phone's copy at once; the network only refreshes it.
  const cu = DEMO ? null : khoTrenMay();
  let daVe = false;
  if (cu) {
    KHO = cu;
    hienKho();
    if (cu.snap) { veHomNay(cu.snap); daVe = true; }
    if (doan0 && viTri(doan0)) moDoan(doan0);
    baoCapNhat("dang");
  }
  let loiKho = null;
  try {
    await napKho();
  } catch (e) {
    loiKho = e;
  }
  try {
    await napHomNay();
  } catch (e) {
    if (!daVe) e.ma ? hienLoi(e.ma) : hienLoi("mang", String(e?.message || e));
  }
  if (loiKho && !cu) {
    const thongBao = LOI[loiKho.ma]?.join(". ") ?? `Không tải được nhật ký, bản tin, lịch: ${loiKho.message || loiKho}`;
    for (const id of ["nk", "bt", "lich-ds", "us-tong", "hoc"]) $(id).innerHTML = `<p class="trong">${esc(thongBao)}</p>`;
  } else if (!cu && doan0 && viTri(doan0)) moDoan(doan0);
  baoCapNhat(loiKho ? (cu ? "cu" : "") : cu ? "xong" : "");
}

// ---------- sample data (?demo=1): made-up numbers for previewing the layout, never real data ----------
function duLieuMau() {
  const vn = vnNow();
  const d = (i) => new Date(vn.getTime() - i * 86400_000).toISOString().slice(0, 10);
  const sleep = [], screen_apps = [], daily = [];
  for (let i = 13; i >= 0; i--) {
    if (i === 5) continue;
    const bed = [1, 0, 2, 1, 4, 0, 23, 1][i % 8], m = (i * 17) % 60;
    const bedDate = bed >= 18 ? d(i + 1) : d(i);
    const wake = 7 + (i % 3);
    sleep.push({ uuid: String(i), wake_date: d(i), bed_time: `${bedDate} ${String(bed).padStart(2, "0")}:${String(m).padStart(2, "0")}`, wake_time: `${d(i)} ${String(wake).padStart(2, "0")}:${String((i * 11) % 60).padStart(2, "0")}`, asleep_min: "380" });
  }
  for (let i = 6; i >= 0; i--) {
    screen_apps.push({ date: d(i), app: "chrome", package: "com.android.chrome", minutes: String(90 + ((i * 53) % 220)), last_used: "" });
    screen_apps.push({ date: d(i), app: "driver2", package: "com.grabtaxi.driver2", minutes: String(200 + ((i * 97) % 400)), last_used: "" });
    daily.push({ date: d(i), steps: String(800 + ((i * 431) % 1500)) });
  }
  const now = vn.toISOString().slice(0, 16).replace("T", " ");
  return { generated_at: now, status: { last_health_data: now, last_screen_data: now }, sleep, screen_apps, daily };
}

function khoMau() {
  const vn = vnNow();
  const d = (i) => new Date(vn.getTime() - i * 86400_000).toISOString().slice(0, 10);
  const nhatKy = [0, 1, 2, 4, 9, 33, 40].map((i, j) => ({
    ngay: d(i), duongDan: `Nhật ký/${d(i)}.md`,
    noiDung: `# Nhật ký ${d(i)}\n\n## Hôm nay\n- Chạy ${6 + j} cuốc, ${j % 2 ? "đau lưng nhẹ" : "khá ổn"}.\n- Ngủ lúc ${j % 3 ? "01:20" : "23:40"}.\n\n## Ngày mai\nCất điện thoại trước **23:30**.`,
  }));
  const banTin = [0, 1, 2, 3].map((i) => ({
    ngay: d(i), duongDan: `Bản tin/${d(i)}.md`,
    noiDung: `# Bản tin ${d(i)}\n\n## 1. Ví dụ tin số một\n- **Chuyện gì:** mô tả mẫu.\n- **Ý tưởng nội dung:** video ngắn 60 giây.\n- Nguồn: [The Verge](https://www.theverge.com/ai-artificial-intelligence)\n\n## 2. Ví dụ tin số hai\n- **Chuyện gì:** mô tả mẫu khác.\n- Nguồn: https://simonwillison.net/`,
  }));
  const ghiNho = [{ ngay: d(0), duongDan: `Ghi nhớ/${d(0).slice(0, 7)}.md`, noiDung: `- ${d(0)} 13:05: (mẫu) thích nghe briefing ngắn, tối đa 8 dòng.` }];
  const xemTuan = [{ ngay: d(3), duongDan: `Nhật ký/tuần-${d(3)}.md`, noiDung: `# Xem lại tuần\n\nĐạt 3/7 đêm. Tuần tới giữ giờ dậy 08:00.` }];
  const lich = [
    { id: "sang", ten: "Briefing sáng", kieu: "viec", noiDung: "Briefing sáng…", gio: "08:50", thu: null, ngay: null, bat: true, coDinh: true, khi: "hằng ngày 08:50" },
    { id: "ban_tin", ten: "Bản tin AI", kieu: "viec", noiDung: "Bản tin…", gio: "11:30", thu: null, ngay: null, bat: true, coDinh: true, khi: "hằng ngày 11:30" },
    { id: "nhat_ky", ten: "Nhắc nhật ký", kieu: "viec", noiDung: "Nhắc nhật ký…", gio: "23:00", thu: null, ngay: null, bat: true, coDinh: true, khi: "hằng ngày 23:00" },
    { id: "abc123", ten: "Gọi mẹ", kieu: "nhac", noiDung: "Gọi mẹ hỏi chuyện nhà", gio: "19:30", thu: [1, 4], ngay: null, bat: false, khi: "thứ 2, thứ 5 hằng tuần 19:30" },
  ];
  const ngay = Array.from({ length: 40 }, (_, i) => ({ ky: d(i), luot: 5 + ((i * 7) % 20), tokenVao: 120000 + i * 3000, tokenRa: 2000 + i * 40, usd: 0.02 + ((i * 13) % 9) / 300, giayGiong: (i * 37) % 200, luotGiong: i % 4 }));
  const gom = (n) => Object.values(ngay.reduce((m, r) => {
    const k = r.ky.slice(0, n);
    m[k] ??= { ky: k, luot: 0, tokenVao: 0, tokenRa: 0, usd: 0, giayGiong: 0, luotGiong: 0 };
    for (const f of ["luot", "tokenVao", "tokenRa", "usd", "giayGiong", "luotGiong"]) m[k][f] += r[f];
    return m;
  }, {})).sort((a, b) => b.ky.localeCompare(a.ky));
  const s = sachMau();
  const hoc = {
    ke: [{ ma: s.ma, ten: s.ten, tacGia: s.tacGia, banDich: s.banDich, phan: s.phan.map((p) => ({ ten: p.ten, dan: p.dan, doan: p.doan.map(({ id, so, ten }) => ({ id, so, ten })) })) }],
    tienDo: { dangDoc: { doan: "mau-2", luc: `${d(0)} 09:10` }, daXong: { "mau-1": d(1) }, danhDau: { "mau-2": [0] }, lanDocCuoi: `${d(0)} 09:10` },
    // Sample audio: one generic sentence (am-mau.ogg); Đoạn 3 has none, to show "Chưa có audio".
    am: { "mau-1": ["mau.1", 10.2], "mau-2": ["mau.1", 10.2] },
    amTong: { xong: 2, tong: 3, loi: 0, dangCho: 1 },
    ghiChu: { "mau-1": [`${d(1)}: (mẫu) việc hôm nay chỉ cần làm cho tròn.`] },
    theOn: [{ id: "mau-the", doan: "mau-1", cauHoi: "Ý chính của Đoạn 1 là gì?", dapAn: "(mẫu) Làm cho tròn, không cần làm cho nhiều.", hop: 1, lanToi: d(0), lichSu: [] }],
  };
  const chuDong = { bat: { ngu_khuya: true, cam_ket_den_han: true, mu_du_lieu: true, on_tap: true, mxh_ban_ngay: false, it_van_dong: false } };
  return {
    taoLuc: vn.toISOString().slice(0, 16).replace("T", " "),
    nhatKy, banTin, ghiNho, xemTuan, lich, hoc, chuDong,
    usage: { ngay, thang: gom(7), nam: gom(4) },
    openrouter: { daNap: 100, daDung: 31.5, soDu: 68.5, keyHomNay: 0.04, keyTuan: 0.3, keyThang: 1.2 },
    context: { token: 41000, cuaSo: 1048576, nguongCompact: 400000 },
    giong: { dang: "Kore", ds: [["Kore", "nu", "chắc, rõ ràng"], ["Aoede", "nu", "nhẹ, thoáng"], ["Leda", "nu", "trẻ trung"], ["Zephyr", "nu", "sáng, tươi"], ["Achernar", "nu", "dịu, mềm"], ["Sulafat", "nu", "ấm áp"], ["Charon", "nam", "trầm, rõ (giọng cũ)"], ["Puck", "nam", "vui, nhanh"]].map(([ten, gioi, mo]) => ({ ten, gioi, mo })) },
  };
}

/** A made-up three-passage book for ?demo=1 (written for this page; never text from the real books). */
function sachMau() {
  return {
    ma: "mau", ten: "Sách mẫu", tacGia: "Tự viết để xem bố cục", banDich: "", nguon: "",
    phan: [{
      ten: "Phần một", dan: "Lời dẫn mẫu: ba đoạn ngắn để thử trang đọc.",
      doan: [
        { id: "mau-1", so: 1, ten: "Đoạn 1. Buổi sáng", noiDung: "Sáng nay trời mát. Người chạy xe dừng lại bên đường, uống một ngụm nước rồi nhìn dòng xe qua lại.\n\nAnh nghĩ: việc hôm nay chỉ cần làm cho tròn, không cần làm cho nhiều." },
        { id: "mau-2", so: 2, ten: "Đoạn 2. Biết đủ", noiDung: "Người biết đủ thì lúc nào cũng thấy mình có thừa. Người không biết đủ thì có bao nhiêu cũng thấy thiếu.\n\nĐây là đoạn văn mẫu, viết ra để thử cỡ chữ và cách đánh dấu. Chạm vào đoạn này để đánh dấu.\n\nĐoạn thứ ba của bài mẫu dài hơn một chút, để thấy chữ xuống dòng thế nào trên màn hình điện thoại nhỏ khi cỡ chữ được tăng lên mức lớn nhất.",
          hieu: { id: "mau-2", yChinh: "Đoạn mẫu: thấy đủ hay thiếu tuỳ ở cách nhìn, không tuỳ ở số đã có.", viDu: ["Ví dụ mẫu thứ nhất, viết để xem bố cục phần ví dụ.", "Ví dụ mẫu thứ hai, ở một mảng đời sống khác."], thucHanh: "Việc mẫu: viết ra ba thứ hôm nay đã đủ dùng.", tuHoi: "Câu tự hỏi mẫu?", luuY: "" } },
        { id: "mau-3", so: 3, ten: "Đoạn 3. Buổi tối", noiDung: "Tối về, cất điện thoại ở chỗ sạc rồi mới đi tắm.\n\nMột ngày như vậy là đủ." },
      ],
    }],
  };
}

main();
