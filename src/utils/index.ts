import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { Order, Product, PaymentTerms, ProductPriceTier, MemberClass } from "@/types";
import { kelasDariTarget, kelasMember } from "@/types";
import JsBarcode from "jsbarcode";
import { useSettingsStore } from "@/stores";

export function cn(...inputs: ClassValue[]) { return twMerge(clsx(inputs)); }
export function formatCurrency(n: number) { return "Rp " + n.toLocaleString("id-ID"); }

/**
 * salesTotal — omzet sebenarnya dari satu pesanan, yaitu `total` dikurangi
 * ongkos kirim.
 *
 * Kenapa perlu (Bu Santi 30 Sep 2026, "dengan arus kas kenapa tidak sama
 * jumlahnya"): checkout online menghitung `total = subtotal − voucher +
 * ongkir`, jadi `orders.total` pesanan online sudah termasuk ongkir. Ongkir
 * itu uang titipan untuk kurir, bukan hasil jualan Bu Santi. Selama pesanan
 * online masih disembunyikan dari laporan hal ini tidak kelihatan; begitu
 * laporan toko dan online digabung (29 Sep 2026), ongkir ikut terhitung
 * sebagai omzet dan menggelembungkan laba.
 *
 * Untuk pesanan POS `shippingCost` selalu 0, jadi hasilnya sama dengan
 * `total` — angka historis toko tidak bergeser sedikit pun.
 *
 * Pakai ini di SETIAP penjumlahan omzet/pendapatan. Kalau suatu saat ongkir
 * mau dihitung sebagai pendapatan, biaya kurirnya harus dicatat sebagai
 * pengeluaran juga — kalau tidak, labanya kelebihan terus.
 */
export function salesTotal(o: { total: number; shippingCost?: number }) {
  return o.total - (o.shippingCost ?? 0);
}
export function formatDate(d: string, lang: "en" | "id" = "en") {
  const locale = lang === "id" ? "id-ID" : "en";
  return new Date(d).toLocaleDateString(locale, { day: "numeric", month: "short" });
}

/**
 * Format tanggal: "4 Juni 2026" (Indonesian, bulan full).
 * Per request Bu Santi 29 Jun 2026 untuk laporan faktur — owner perlu
 * lihat bulan jelas dengan nama Indonesian, bukan singkatan "Jun".
 */
export function formatDateDMY(d: string): string {
  const date = new Date(d);
  const months = [
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember",
  ];
  return `${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}`;
}
export function formatTime(d: string, lang: "en" | "id" = "en") {
  const locale = lang === "id" ? "id-ID" : "en";
  return new Date(d).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
}

/**
 * Format relative time untuk feed/audit view — Bu Santi-friendly bahasa
 * harian (bukan "10:30" doang tapi konteks "berapa lama tadi").
 *
 *   < 1 menit       → "baru saja"
 *   < 60 menit      → "5 menit lalu"
 *   hari ini > 1jam → "Hari ini 10:30"
 *   kemarin         → "Kemarin 14:00"
 *   < 7 hari        → "3 hari lalu"
 *   sisanya         → "12 Jun 14:00"
 */
export function formatTimeRelative(iso: string, lang: "en" | "id" = "id"): string {
  const t = new Date(iso).getTime();
  const now = Date.now();
  const diffMs = now - t;
  const diffMin = Math.floor(diffMs / 60_000);
  const isID = lang === "id";

  if (diffMs < 60_000) return isID ? "baru saja" : "just now";
  if (diffMin < 60) return isID ? `${diffMin} menit lalu` : `${diffMin}m ago`;

  const d = new Date(iso);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const dDate = new Date(d); dDate.setHours(0, 0, 0, 0);
  const dayDiff = Math.round((today.getTime() - dDate.getTime()) / 86_400_000);

  const hhmm = d.toLocaleTimeString(isID ? "id-ID" : "en", { hour: "2-digit", minute: "2-digit" });

  if (dayDiff === 0) return isID ? `Hari ini ${hhmm}` : `Today ${hhmm}`;
  if (dayDiff === 1) return isID ? `Kemarin ${hhmm}` : `Yesterday ${hhmm}`;
  if (dayDiff > 1 && dayDiff < 7) return isID ? `${dayDiff} hari lalu` : `${dayDiff}d ago`;

  // Fallback untuk > 7 hari: pakai bulan full Indonesian (konsisten dengan
  // formatDateDMY) supaya Bu Santi gak bingung "Jun" itu Juni atau June.
  if (isID) {
    const months = [
      "Januari", "Februari", "Maret", "April", "Mei", "Juni",
      "Juli", "Agustus", "September", "Oktober", "November", "Desember",
    ];
    return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()} ${hhmm}`;
  }
  return `${d.toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" })} ${hhmm}`;
}
export function genId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

/**
 * Normalize phone number untuk comparison (cek duplikat).
 * Hilangkan semua non-digit, ganti awalan "62" → "0" supaya:
 *   "+62812-345-6789"  → "0812345 6789" → "081234567890"
 *   "0812 3456 7890"   → "081234567890"
 *   "62812345 67890"   → "081234567890"
 * Empty input → empty string. Dipakai di duplicate-member detection
 * (FE) dan akan dipakai BE saat add UNIQUE INDEX di migration berikut.
 */
export function normalizePhone(p: string): string {
  if (!p) return "";
  const clean = p.replace(/\D/g, "");
  if (clean.startsWith("62") && clean.length > 2) return "0" + clean.slice(2);
  return clean;
}

export function escapeHtml(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function genBatchNumber(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const seq = String(Math.floor(Math.random() * 999) + 1).padStart(3, "0");
  return `B-${y}${m}${d}-${seq}`;
}

export function calcDueDate(baseDate: string, terms: PaymentTerms): string {
  if (terms === "COD") return baseDate;
  const days = parseInt(terms.replace("NET", ""));
  const dt = new Date(baseDate);
  dt.setDate(dt.getDate() + days);
  return dt.toISOString();
}

export function compressImage(file: File, maxWidth = 400, quality = 0.7): Promise<string> {
  return new Promise((resolve) => {
    const canvas = document.createElement("canvas");
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxWidth / img.width);
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", quality));
      URL.revokeObjectURL(img.src);
    };
    img.src = URL.createObjectURL(file);
  });
}

function generateBarcodeSvg(value: string, opts?: { width?: number; height?: number; displayValue?: boolean; fontSize?: number }): string {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  try {
    JsBarcode(svg, value, {
      format: "CODE128",
      width: opts?.width ?? 1.5,
      height: opts?.height ?? 40,
      displayValue: opts?.displayValue ?? true,
      fontSize: opts?.fontSize ?? 11,
      font: "Courier New",
      margin: 0,
    });
    return new XMLSerializer().serializeToString(svg);
  } catch {
    return "";
  }
}

export function printReceipt(order: Order, opts?: { cashierName?: string }) {
  // Read from the live Zustand store, not localStorage — avoids stale reads
  // right after Save in Settings (persist write is async).
  const s = useSettingsStore.getState();
  const name = s.storeName || "Toko Bahan Kue Santi";
  const addr = s.storeAddress || "";
  const phone = s.storePhone || "";
  const cashier = opts?.cashierName || "-";
  const customerName = order.member ? order.member.name : (order.customer || "");

  // Format owner: thermal 58mm, font tipis (regular weight, no bold global).
  // Header centered, body left/right kolom, footer centered. NO Diskon /
  // Biaya Tambahan / Biaya CC / Pembulatan baris (owner: tidak perlu).
  const PAPER_W = "58mm";
  const BODY_W = "54mm"; // 2mm margin sisi

  // No # format YYYY.MM.DD.NNNNN — tahun-bulan-tanggal + 5 char terakhir id.
  const created = new Date(order.createdAt);
  const yyyy = created.getFullYear();
  const mm = String(created.getMonth() + 1).padStart(2, "0");
  const dd = String(created.getDate()).padStart(2, "0");
  const hh = String(created.getHours()).padStart(2, "0");
  const mi = String(created.getMinutes()).padStart(2, "0");
  const idTail = (order.id.replace(/[^0-9]/g, "") || order.id).slice(-5).padStart(5, "0").toUpperCase();
  const orderNo = `${yyyy}.${mm}.${dd}.${idTail}`;
  const dateStr = `${dd}-${mm}-${yyyy}  ${hh}:${mi}`;

  // Subtotal pakai harga normal (regular_price kalau ada, fallback unit_price).
  // memberSavings = total selisih (regular - member) × qty. Subtotal − Hemat
  // Member = total. Konsisten dengan format struk WA. Item yang ditebus
  // (redeemedWithPoints) di-exclude dari subtotal & savings supaya match
  // dengan total cash di BE — mereka muncul sebagai "Poin Dipakai" terpisah.
  let subtotal = 0;
  let memberSavings = 0;
  let pointsUsedFromItems = 0;
  for (const i of order.items) {
    if (i.redeemedWithPoints) {
      pointsUsedFromItems += i.unitPrice * i.quantity;
      continue;
    }
    const regular = i.regularPrice && i.regularPrice > i.unitPrice ? i.regularPrice : i.unitPrice;
    subtotal += regular * i.quantity;
    memberSavings += (regular - i.unitPrice) * i.quantity;
  }
  const pointsUsed = order.pointsUsed || pointsUsedFromItems;
  const pointsEarned = order.pointsEarned || 0;
  const fmt = (n: number) => "Rp " + Math.round(n).toLocaleString("id-ID");
  const barcodeSvg = generateBarcodeSvg(order.id, { width: 1.0, height: 30, fontSize: 8 });

  // Format mengikuti modal "Pesanan Selesai" di layar — single-line per item
  // (Nama xQty di kiri, harga di kanan), summary Subtotal/PPN/Total, barcode
  // di bawah, lalu disclaimer + terima kasih.
  const html = `<!DOCTYPE html>
<html><head><title>Struk ${orderNo}</title>
<style>
  @page{size:${PAPER_W} auto;margin:0}
  body{font-family:Arial,Helvetica,sans-serif;font-size:10px;line-height:1.4;
       width:${BODY_W};margin:0 auto;padding:2mm 0;color:#000;font-weight:400;
       -webkit-print-color-adjust:exact;print-color-adjust:exact}
  .c{text-align:center}
  .ln{border-top:1px dashed #000;margin:3px 0}
  .r{display:flex;justify-content:space-between;gap:4px;align-items:flex-start}
  .r .l{flex:1}
  .r .v{text-align:right;white-space:nowrap}
  .kv{display:flex;gap:4px}
  .kv .k{min-width:14mm}
  h2{margin:0;font-size:11px;font-weight:600;letter-spacing:.2px}
  p{margin:1px 0}
  .item{margin:2px 0}
  .total .l, .total .v{font-weight:700;font-size:12px}
  .bc{text-align:center;margin:3mm 0 1mm} .bc svg{max-width:100%;height:auto}
</style></head><body>
  <div class="c">
    <h2>${escapeHtml(name)}</h2>
    ${addr ? `<p>${escapeHtml(addr)}</p>` : ""}
    ${phone ? `<p>Telp. ${escapeHtml(phone)}</p>` : ""}
  </div>
  <div class="ln"></div>
  <div class="kv"><span class="k">No #</span><span>:</span><span>${orderNo}</span></div>
  <div class="kv"><span class="k">Kasir</span><span>:</span><span>${escapeHtml(cashier)}</span></div>
  <div class="kv"><span class="k">Tanggal</span><span>:</span><span>${dateStr}</span></div>
  ${customerName ? `<div class="kv"><span class="k">${order.member ? "Member" : "Pelanggan"}</span><span>:</span><span>${escapeHtml(customerName)}</span></div>` : ""}
  <div class="ln"></div>
  ${order.items.map(i => {
    const lineTotal = i.quantity * i.unitPrice;
    const valueStr = i.redeemedWithPoints
      ? `&minus;${Math.round(lineTotal).toLocaleString("id-ID")} poin`
      : fmt(lineTotal);
    const prefix = i.redeemedWithPoints ? "🎁 " : "";
    return `<div class="r item"><span class="l">${prefix}${escapeHtml(i.name)} ×${i.quantity}</span><span class="v">${valueStr}</span></div>`;
  }).join("")}
  <div class="ln"></div>
  <div class="r"><span class="l">Subtotal</span><span class="v">${fmt(subtotal)}</span></div>
  ${memberSavings > 0 ? `<div class="r"><span class="l">Hemat</span><span class="v">-${fmt(memberSavings)}</span></div>` : ""}
  ${pointsUsed > 0 ? `<div class="r"><span class="l">Poin Dipakai</span><span class="v">-${Math.round(pointsUsed).toLocaleString("id-ID")} poin</span></div>` : ""}
  <div class="r total"><span class="l">Total</span><span class="v">${fmt(order.total)}</span></div>
  ${pointsEarned > 0 ? `<div class="r" style="margin-top:1mm"><span class="l">Poin Diperoleh</span><span class="v">+${pointsEarned.toLocaleString("id-ID")} poin</span></div>` : ""}
  ${barcodeSvg ? `<div class="bc">${barcodeSvg}</div>` : ""}
  <div class="ln"></div>
  <p class="c" style="font-style:italic">Barang yang sudah dibeli tidak dapat ditukar atau dikembalikan.</p>
  <p class="c" style="margin-top:1.5mm">Terimakasih sudah berbelanja!</p>
</body></html>`;

  // Use hidden iframe to bypass pop-up blockers
  printViaIframe(html);
}

export function printViaIframe(html: string) {
  const id = "bakeshop-print-frame";
  let iframe = document.getElementById(id) as HTMLIFrameElement | null;
  if (!iframe) {
    iframe = document.createElement("iframe");
    iframe.id = id;
    iframe.style.cssText = "position:fixed;width:0;height:0;border:none;left:-9999px;top:-9999px";
    document.body.appendChild(iframe);
  }
  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) return;
  doc.open();
  doc.write(html);
  doc.close();
  // Wait for content to render then trigger print dialog
  setTimeout(() => {
    iframe!.contentWindow?.focus();
    iframe!.contentWindow?.print();
  }, 300);
}

export function printReport(orders: Order[], dateLabel: string) {
  const settings = JSON.parse(localStorage.getItem("bakeshop-settings") || "{}");
  const storeName = settings?.state?.storeName || "Toko Bahan Kue Santi";
  const completed = orders.filter(o => o.status === "completed");
  const cancelled = orders.filter(o => o.status === "cancelled");
  const revenue = completed.reduce((s, o) => s + o.total, 0);
  const avg = completed.length > 0 ? Math.round(revenue / completed.length) : 0;

  const html = `<!DOCTYPE html>
<html><head><title>Report - ${escapeHtml(storeName)}</title>
<style>
  body{font-family:'Courier New',monospace;font-size:12px;width:360px;margin:0 auto;padding:20px 0;color:#222}
  .c{text-align:center} .b{font-weight:bold}
  .ln{border-top:1px dashed #999;margin:8px 0}
  .r{display:flex;justify-content:space-between}
  h2{margin:0;font-size:16px} p{margin:2px 0}
  table{width:100%;border-collapse:collapse;font-size:11px}
  th,td{text-align:left;padding:3px 4px;border-bottom:1px solid #ddd}
  th{font-weight:bold} .right{text-align:right}
  @media print{body{width:100%}}
</style></head><body>
  <div class="c"><h2>${escapeHtml(storeName)}</h2><p>Transaction Report</p><p class="b">${escapeHtml(dateLabel)}</p></div>
  <div class="ln"></div>
  <div class="r"><span>Total Revenue</span><span class="b">Rp ${revenue.toLocaleString("id-ID")}</span></div>
  <div class="r"><span>Completed Orders</span><span class="b">${completed.length}</span></div>
  <div class="r"><span>Avg Order Value</span><span>Rp ${avg.toLocaleString("id-ID")}</span></div>
  <div class="r"><span>Cancelled</span><span>${cancelled.length}</span></div>
  <div class="ln"></div>
  <table>
    <tr><th>ID</th><th>Customer</th><th>Payment</th><th>Status</th><th class="right">Total</th></tr>
    ${orders.map(o => `<tr><td>${escapeHtml(o.id)}</td><td>${escapeHtml(o.customer)}</td><td>${o.payment.toUpperCase()}</td><td>${o.status}</td><td class="right">Rp ${o.total.toLocaleString("id-ID")}</td></tr>`).join("")}
  </table>
  <div class="ln"></div>
  <p class="c" style="font-size:10px">Generated ${new Date().toLocaleString("id-ID")}</p>
</body></html>`;

  printViaIframe(html);
}

export interface LabelSize {
  width: number;  // mm
  height: number; // mm
}

export const LABEL_PRESETS: Record<string, LabelSize> = {
  "40x30": { width: 40, height: 30 },
  "50x30": { width: 50, height: 30 },
  "60x40": { width: 60, height: 40 },
  "70x50": { width: 70, height: 50 },
  "80x50": { width: 80, height: 50 },
};

export interface LabelExtras {
  expiryDate?: string; // YYYY-MM-DD or any formatted string
}

function formatExpiry(d: string) {
  // Accept YYYY-MM-DD → DD-MM-YYYY for readability on sticker
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
    const [y, m, dd] = d.split("-");
    return `${dd}-${m}-${y}`;
  }
  return d;
}

function getStoreNameForLabel(): string {
  try {
    const raw = localStorage.getItem("bakeshop-settings");
    if (!raw) return "";
    const parsed = JSON.parse(raw);
    const n = parsed?.state?.storeName || "";
    return String(n).toUpperCase();
  } catch {
    return "";
  }
}

function buildLabelHtml(product: Product, lang: "en" | "id", size: LabelSize, extras?: LabelExtras) {
  const name = lang === "id" ? product.nameId : product.name;
  // Barcode sizing — bigger bars so it scans reliably and looks prominent
  const barcodeW = size.width <= 40 ? 2.0 : size.width <= 50 ? 2.4 : 2.8;
  const barcodeH = Math.round(Math.min(size.width, size.height) * 0.95);
  const barcodeSvg = generateBarcodeSvg(product.sku, { width: barcodeW, height: barcodeH, fontSize: 0, displayValue: false });
  if (!barcodeSvg) return "";
  const expDate = extras?.expiryDate ? formatExpiry(extras.expiryDate) : "";
  const storeName = getStoreNameForLabel();
  const hasFooter = expDate || storeName;
  const footer = hasFooter
    ? `<div class="foot"><span>${expDate ? "ED. " + escapeHtml(expDate) : ""}</span><span>${escapeHtml(storeName)}</span></div>`
    : "";
  return `<div class="label">
    <div class="top">
      <div class="name">${escapeHtml(name.toUpperCase())}</div>
      <div class="bc">${barcodeSvg}</div>
      <div class="price">Rp ${product.sellingPrice.toLocaleString("id-ID")}</div>
    </div>
    ${footer}
  </div>`;
}

function labelCss(size: LabelSize) {
  // Scale font based on label size. Sized to match target design (big & readable)
  const nameFont = size.width <= 40 ? 10 : size.width <= 50 ? 12 : 14;
  const priceFont = size.width <= 40 ? 11 : size.width <= 50 ? 13 : 15;
  const footFont = size.width <= 40 ? 9 : 10;
  // Use the SHORTER side as page width so the output stays portrait-oriented
  // (label exits the printer with content reading top-to-bottom).
  const pageW = Math.min(size.width, size.height);
  const pageH = Math.max(size.width, size.height);
  // Tinggi label dikurangi 0.5mm dari page-size untuk absorb sub-pixel
  // rounding — kalau persis sama browser sering anggap overflow → blank page.
  // Body TIDAK di-fix tingginya, biarkan grow sesuai jumlah label.
  return `
  *{margin:0;padding:0;box-sizing:border-box}
  @page{size:${pageW}mm ${pageH}mm;margin:0}
  html,body{width:${pageW}mm}
  body{font-family:Arial,sans-serif;color:#000;text-align:center;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .label{width:${pageW}mm;height:${pageH - 0.5}mm;display:flex;flex-direction:column;justify-content:space-between;break-after:page;page-break-after:always;break-inside:avoid;page-break-inside:avoid;overflow:hidden}
  .label:last-child{break-after:auto;page-break-after:auto}
  .top{flex:1;display:flex;flex-direction:column;justify-content:center;align-items:center;padding:0.8mm 1mm 0.5mm;gap:0.8mm}
  .name{font-size:${nameFont}px;font-weight:800;line-height:1.1;letter-spacing:-0.2px;max-height:${nameFont * 2.3}px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;word-break:break-word;text-align:center}
  .bc{width:100%;display:flex;justify-content:center}
  .bc svg{max-width:95%;height:auto;display:block}
  .price{font-size:${priceFont}px;font-weight:900;letter-spacing:-0.2px}
  .foot{background:#000;color:#fff;font-size:${footFont}px;font-weight:700;display:flex;justify-content:space-between;padding:0.8mm 1.8mm;letter-spacing:0.3px}`;
}

export function printBarcodeLabel(product: Product, lang: "en" | "id", size?: LabelSize, extras?: LabelExtras) {
  const s = size || { width: 40, height: 30 };
  const content = buildLabelHtml(product, lang, s, extras);
  if (!content) return;
  const html = `<!DOCTYPE html>
<html><head><title>Label ${product.sku}</title>
<style>${labelCss(s)}</style></head><body>${content}</body></html>`;
  printViaIframe(html);
}

export function printBarcodeLabels(products: Product[], lang: "en" | "id", size?: LabelSize, extras?: LabelExtras) {
  if (products.length === 0) return;
  const s = size || { width: 40, height: 30 };
  const labels = products.map(p => buildLabelHtml(p, lang, s, extras)).filter(Boolean).join("\n");
  if (!labels) return;
  const html = `<!DOCTYPE html>
<html><head><title>Batch Labels (${products.length})</title>
<style>${labelCss(s)}</style></head><body>${labels}</body></html>`;
  printViaIframe(html);
}

/**
 * Tempat usaha asal sebuah pesanan — BUKAN salurannya.
 *
 * `orderSource` menyimpan saluran: 'pos' (kasir Bekasi), 'ecom' (storefront
 * Bekasi, menyusul habis Lebaran), 'home' (storefront rumah). Yang Bu Santi
 * pisahkan saat closing adalah TEMPAT-nya, karena uang toko rumah masuk
 * rekening sendiri dan tidak pernah lewat laci kasir Bekasi.
 *
 * Pesanan lama tanpa `orderSource` dianggap Bekasi — kolomnya baru ada
 * setelah toko berjalan bertahun.
 */
export type Tempat = "store" | "home";

export function orderPlace(o: { orderSource?: string }): Tempat {
  return (o.orderSource ?? "pos") === "home" ? "home" : "store";
}

/**
 * SALURAN pesanan, bukan tempat. Dua sumbu yang berbeda:
 *
 *   saluran : pos · ecom · home   — lewat mana pesanannya masuk
 *   tempat  : store · home        — barangnya dari rak mana
 *
 * POS memakai SALURAN (`pos` saja) sejak 24 Nov 2026: Arus Kas kasir harus
 * cocok dengan uang di laci, dan penjualan online tidak pernah lewat laci.
 * Penyaring TEMPAT yang dipakai sebelumnya ikut memasukkan penjualan online
 * Bekasi, karena tempatnya memang sama-sama Bekasi.
 */
export type SaluranPesanan = "pos" | "ecom" | "home";

export function orderChannel(o: { orderSource?: string }): SaluranPesanan {
  const v = o.orderSource ?? "pos";
  return v === "ecom" || v === "home" ? v : "pos";
}

/** Saring menurut saluran. `null` = tanpa penyaringan. */
export function filterByChannel<T extends { orderSource?: string }>(
  orders: T[],
  saluran: SaluranPesanan[] | null,
): T[] {
  if (!saluran || saluran.length === 0) return orders;
  return orders.filter((o) => saluran.includes(orderChannel(o)));
}

/** Saring menurut tempat. `null` = gabungan, tanpa penyaringan. */
export function filterByPlace<T extends { orderSource?: string }>(
  orders: T[],
  tempat: Tempat | null,
): T[] {
  if (!tempat) return orders;
  return orders.filter((o) => orderPlace(o) === tempat);
}

export const LABEL_TEMPAT: Record<string, string> = {
  store: "Toko Bekasi",
  home: "Online Rumah",
  all: "Gabungan",
};

/**
 * tierBerlaku — apakah satu tier harga grosir berlaku sekarang, untuk customer
 * ini, pada qty ini.
 *
 * SATU-SATUNYA tempat aturan ini ditulis. Sebelum 30 Okt 2026 pemeriksaannya
 * disalin di empat tempat (penghitung harga, badge "Grosir", toast transisi,
 * hint "Tambah N lagi") dan ketiganya yang terakhir **lupa memeriksa masa
 * berlaku** — tier kedaluwarsa tetap berbadge "Grosir" dan tetap mengajak
 * kasir menawarkan harga yang tidak akan ditagih sistem.
 *
 * Kalau menambah pemeriksaan baru, tambahkan di sini saja.
 *
 * @param qtySatuan jumlah dalam satuan (sudah dikali qtyPerBox kalau per dus).
 *                  Lewatkan `null` untuk melihat kelayakan tanpa syarat qty —
 *                  dipakai hint "Tambah N lagi" yang justru mencari tier yang
 *                  BELUM tercapai.
 */
export function tierBerlaku(
  t: ProductPriceTier,
  member: { id: string; memberClass?: MemberClass | null; points?: number } | null,
  qtySatuan: number | null,
  nowMs: number = Date.now()
): boolean {
  if (qtySatuan !== null && qtySatuan < t.minQty) return false;
  // Jendela jadwal. `expiresAt` dari backend bersifat eksklusif — "sampai 31
  // Des" tersimpan sebagai 1 Januari 00:00.
  if (t.startsAt && new Date(t.startsAt).getTime() > nowMs) return false;
  if (t.expiresAt && new Date(t.expiresAt).getTime() <= nowMs) return false;
  if (t.target === "all_customers") return true;
  if (!member) return false;
  if (t.target === "all_members") return true;
  if (t.target === "member_specific") {
    return (t.members || []).some(m => m.id === member.id);
  }
  // Target kelas: kelas yang berlaku (kunci manual atau dari poin) harus ada
  // di daftar kelas target. Member tanpa kelas tidak pernah cocok, dan
  // Platinum tidak ikut kebagian tier Gold kecuali targetnya gabungan yang
  // memang menyebut Platinum. Lihat PriceTierTarget di types.
  const kelas = kelasDariTarget(t.target);
  if (kelas) {
    const km = kelasMember(member);
    return km !== null && kelas.includes(km);
  }
  return false;
}

/**
 * Tier mana yang menang kalau ada beberapa yang muat: minQty TERBESAR, seri
 * dimenangkan harga per-satuan terendah. Sama persis dengan backend.
 */
export function tierTerbaik<T extends { minQty: number; price: number }>(tiers: T[]): T | null {
  if (tiers.length === 0) return null;
  return tiers.reduce((a, b) => {
    if (a.minQty !== b.minQty) return a.minQty > b.minQty ? a : b;
    return a.price <= b.price ? a : b;
  });
}

/** Status jadwal tier untuk label di layar. */
export function statusJadwalTier(
  t: { startsAt?: string | null; expiresAt?: string | null },
  nowMs: number = Date.now()
): { kind: "aktif" | "terjadwal" | "berakhir"; hariLagi: number } {
  if (t.startsAt) {
    const mulai = new Date(t.startsAt).getTime();
    if (mulai > nowMs) {
      return { kind: "terjadwal", hariLagi: Math.ceil((mulai - nowMs) / 86400000) };
    }
  }
  if (t.expiresAt) {
    const habis = new Date(t.expiresAt).getTime();
    if (habis <= nowMs) return { kind: "berakhir", hariLagi: 0 };
    return { kind: "aktif", hariLagi: Math.ceil((habis - nowMs) / 86400000) };
  }
  return { kind: "aktif", hariLagi: Infinity };
}
