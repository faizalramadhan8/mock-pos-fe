import type { PesananOnlineDetail } from "@/api/pesananOnline";
import { escapeHtml as e, printViaIframe } from "@/utils";

/**
 * Label tempel paket 10×15 cm dari tab Pesanan Online kasir. Isinya sama
 * dengan label di panel toko online (AdminPesananPrint, mode "Label 10×15"):
 * kurir + nomor pesanan, resi, PENERIMA paling besar, pengirim kecil di bawah.
 * Daftar barang dan harga sengaja tidak ikut: harga di luar paket mengundang
 * risiko saat barang berpindah tangan.
 *
 * Pesanan ambil di toko mencetak "AMBIL DI TOKO" + nomor pesanan + atas nama,
 * untuk ditempel di barang yang menunggu di rak.
 */
export function cetakLabelPaket(o: PesananOnlineDetail) {
  const no = `#${o.id.slice(0, 8).toUpperCase()}`;
  const jumlah = (o.items ?? []).reduce((s, it) => s + it.quantity, 0);
  const a = o.shipping.address;

  const isi = o.fulfillment === "pickup"
    ? `
      <div class="big-title">AMBIL DI TOKO</div>
      <div class="sec"><div class="k">No. Pesanan</div><div class="no">${e(no)}</div></div>
      <div class="sec grow">
        <div class="k b">Atas nama</div>
        <div class="nama">${e(o.pickup?.customer_name || o.customer || "-")}</div>
        ${o.pickup?.customer_phone ? `<div class="hp">${e(o.pickup.customer_phone)}</div>` : ""}
      </div>
      <div class="foot"><span>${e(o.pickup?.store_name || o.pengirim.nama)}</span><b>${jumlah} barang</b></div>`
    : `
      <div class="row top">
        <div><div class="k">Kurir</div><div class="kurir">${e(o.shipping.courier || "-")}</div>
          ${o.shipping.service_name ? `<div class="s">${e(o.shipping.service_name)}</div>` : ""}</div>
        <div class="r"><div class="k">No. Pesanan</div><div class="no-s">${e(no)}</div></div>
      </div>
      ${o.shipping.awb
        ? `<div class="sec"><div class="k">No. Resi</div><div class="resi">${e(o.shipping.awb)}</div></div>`
        : `<div class="sec"><i class="s">Resi belum terbit — tempelkan resi kurir di sini</i></div>`}
      <div class="sec grow">
        <div class="k b">Penerima</div>
        <div class="nama">${e(a.recipient_name)}</div>
        <div class="hp">${e(a.recipient_phone)}</div>
        <div class="alamat">${e(a.street_address)}<br>${e([a.subdistrict, a.district].filter(Boolean).join(", "))}<br>${e([a.city, a.province].filter(Boolean).join(", "))} ${e(a.zipcode)}</div>
        ${a.notes ? `<div class="s"><i>Catatan: ${e(a.notes)}</i></div>` : ""}
      </div>
      <div class="foot">
        <div><div class="k b">Pengirim</div><div class="png">${e(o.pengirim.nama)}</div>
          <div class="s">${e(o.pengirim.alamat)}</div>${o.pengirim.telepon ? `<div class="s">${e(o.pengirim.telepon)}</div>` : ""}</div>
        <b>${jumlah} barang</b>
      </div>`;

  printViaIframe(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    @page { size: 100mm 150mm; margin: 0 }
    * { box-sizing: border-box; margin: 0; padding: 0 }
    body { font-family: Arial, Helvetica, sans-serif; color: #000; }
    .label { width: 100mm; height: 150mm; padding: 4mm; display: flex; flex-direction: column; }
    .k { font-size: 9pt; text-transform: uppercase; letter-spacing: .05em; line-height: 1 }
    .b { font-weight: 900; margin-bottom: 1mm }
    .s { font-size: 9pt; line-height: 1.25 }
    .row { display: flex; justify-content: space-between; gap: 2mm }
    .top { padding-bottom: 2mm; border-bottom: 2px solid #000 }
    .r { text-align: right }
    .kurir { font-size: 13pt; font-weight: 900 }
    .no-s { font-size: 12pt; font-weight: 900; font-family: monospace }
    .sec { padding: 2mm 0; border-bottom: 1px solid #000 }
    .grow { flex: 1; border-bottom: 0 }
    .resi { font-size: 15pt; font-weight: 900; font-family: monospace; word-break: break-all }
    .nama { font-size: 15pt; font-weight: 900; line-height: 1.15 }
    .hp { font-size: 12pt; font-weight: 700 }
    .alamat { font-size: 11pt; line-height: 1.35; margin-top: 1mm }
    .foot { border-top: 1px solid #000; padding-top: 1.5mm; display: flex; justify-content: space-between; align-items: flex-end; gap: 2mm; font-size: 9pt }
    .png { font-size: 9pt; font-weight: 700 }
    .big-title { font-size: 18pt; font-weight: 900; padding-bottom: 2mm; border-bottom: 2px solid #000 }
    .no { font-size: 20pt; font-weight: 900; font-family: monospace }
  </style></head><body><div class="label">${isi}</div></body></html>`);
}
