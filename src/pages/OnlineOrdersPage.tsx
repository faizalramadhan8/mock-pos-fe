import { useCallback, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import {
  AlertTriangle, BadgeCheck, Ban, CheckCircle2, Copy, ExternalLink, Package, Printer,
  RefreshCw, Search, Store, Truck,
} from "lucide-react";
import { useAuthStore } from "@/stores";
import { useThemeClasses } from "@/hooks/useThemeClasses";
import { Modal } from "@/components/Modal";
import { formatCurrency as $, formatTimeRelative } from "@/utils";
import { cetakLabelPaket } from "@/utils/labelPaket";
import { urlBerkas } from "@/api/client";
import {
  pesananOnlineApi, type KelompokOnline, type PesananOnlineDetail, type PesananOnlineRingkas,
  type StatusOnline,
} from "@/api/pesananOnline";

/**
 * Pesanan Online di kasir (6 Des 2026). Bu Santi: kasir ikut mengurus pesanan
 * toko online — cek bukti transfer, kemas, siap diambil / kirim, serahkan.
 * Hanya pesanan cabang ini (disaring backend). Kasir tidak bisa membatalkan;
 * itu admin cabang / owner.
 */

const TABS: { id: KelompokOnline; label: string; kosong: string }[] = [
  { id: "perlu_konfirmasi", label: "Cek Transfer", kosong: "Tidak ada bukti transfer yang menunggu dicek." },
  { id: "dikemas", label: "Dikemas", kosong: "Tidak ada pesanan lunas yang perlu dikemas." },
  { id: "ready_pickup", label: "Siap Diambil", kosong: "Tidak ada pesanan yang menunggu diambil customer." },
  { id: "dikirim", label: "Dikirim", kosong: "Tidak ada paket dalam perjalanan." },
  { id: "completed", label: "Selesai", kosong: "Belum ada pesanan selesai." },
  { id: "all", label: "Semua", kosong: "Belum ada pesanan online." },
];

const LABEL_STATUS: Record<StatusOnline, string> = {
  pending_payment: "Menunggu bayar",
  paid: "Lunas, belum dikemas",
  processing: "Sedang dikemas",
  ready_pickup: "Siap diambil",
  shipped: "Dikirim",
  delivered: "Sampai",
  completed: "Selesai",
  cancelled: "Dibatalkan",
  expired: "Kedaluwarsa",
};

function nomor(id: string) {
  return `#${id.slice(0, 8).toUpperCase()}`;
}

export function OnlineOrdersPage({ bukaId, onBukaSelesai }: { bukaId?: string | null; onBukaSelesai?: () => void }) {
  const th = useThemeClasses();
  const [tab, setTab] = useState<KelompokOnline>("perlu_konfirmasi");
  const [cari, setCari] = useState("");
  const [cariAktif, setCariAktif] = useState("");
  const [items, setItems] = useState<PesananOnlineRingkas[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [memuat, setMemuat] = useState(true);
  const [galat, setGalat] = useState<string | null>(null);
  const [dipilih, setDipilih] = useState<string | null>(null);
  const permintaan = useRef(0);

  const muat = useCallback(async (diam = false) => {
    const no = ++permintaan.current;
    if (!diam) setMemuat(true);
    try {
      const res = await pesananOnlineApi.list(tab, cariAktif);
      if (no !== permintaan.current) return; // jawaban lama datang belakangan
      setItems(res.body?.items ?? []);
      setCounts(res.body?.counts_by_status ?? {});
      setGalat(null);
    } catch (e) {
      if (no !== permintaan.current) return;
      setGalat(e instanceof Error ? e.message : "Gagal memuat pesanan online");
    } finally {
      if (no === permintaan.current) setMemuat(false);
    }
  }, [tab, cariAktif]);

  useEffect(() => { muat(); }, [muat]);

  // Segarkan tiap 30 detik selama tab terlihat: pesanan baru dan bukti
  // transfer masuk tanpa ada yang menekan apa pun di kasir.
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") muat(true); }, 30_000);
    const onVis = () => { if (document.visibilityState === "visible") muat(true); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [muat]);

  // Dibuka dari notifikasi (?buka=online&pesanan=<id>).
  useEffect(() => {
    if (bukaId) { setDipilih(bukaId); onBukaSelesai?.(); }
  }, [bukaId, onBukaSelesai]);

  // Cari setelah berhenti mengetik, bukan tiap huruf.
  useEffect(() => {
    const t = setTimeout(() => setCariAktif(cari.trim()), 350);
    return () => clearTimeout(t);
  }, [cari]);

  const tabAktif = TABS.find(x => x.id === tab)!;

  return (
    <div className="space-y-4 max-w-5xl">
      <div className="relative">
        <Search size={18} className={`absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none ${th.txf}`} />
        <input
          value={cari} onChange={e => setCari(e.target.value)}
          inputMode="search" autoComplete="off"
          placeholder="Cari nomor pesanan, nama, HP, atau resi"
          aria-label="Cari pesanan online"
          className={`w-full pl-11 pr-4 py-3 rounded-2xl border text-base outline-none focus:ring-2 focus:ring-cherry-300 ${th.inp}`}
        />
      </div>

      {cariAktif ? (
        <p className={`text-sm ${th.txm}`}>Mencari di semua status.</p>
      ) : (
        <div role="tablist" aria-label="Kelompok pesanan" className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
          {TABS.map(x => {
            const n = x.id === "all" || x.id === "completed" ? null : (counts[x.id] ?? 0);
            const aktif = tab === x.id;
            const mendesak = (x.id === "perlu_konfirmasi" || x.id === "dikemas") && (n ?? 0) > 0;
            return (
              <button key={x.id} role="tab" aria-selected={aktif} onClick={() => setTab(x.id)}
                className={`shrink-0 min-h-[44px] px-4 rounded-2xl border text-sm font-bold flex items-center gap-2 transition-all ${
                  aktif ? "bg-cherry-500 border-cherry-500 text-white" : `${th.card} ${th.bdr} ${th.txm}`
                }`}>
                {x.label}
                {n !== null && n > 0 && (
                  <span className={`min-w-[22px] h-[22px] px-1.5 rounded-full text-xs font-black flex items-center justify-center ${
                    aktif ? "bg-white text-cherry-600" : mendesak ? "bg-[#BE123C] text-white" : `${th.elev} ${th.tx}`
                  }`}>{n}</span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {galat && (
        <div role="alert" className="rounded-2xl border border-[#BE123C]/30 bg-[#FCE4EC] text-[#BE123C] p-4 flex items-center gap-3">
          <AlertTriangle size={18} className="shrink-0" />
          <p className="text-sm font-semibold flex-1">{galat}</p>
          <button onClick={() => muat()} className="text-sm font-black underline min-h-[44px] px-2">Coba lagi</button>
        </div>
      )}

      {memuat && items.length === 0 ? (
        <div className="space-y-2" aria-busy>
          {[0, 1, 2].map(i => <div key={i} className={`h-20 rounded-2xl animate-pulse ${th.card}`} />)}
        </div>
      ) : items.length === 0 ? (
        <div className={`rounded-3xl border p-8 text-center ${th.card} ${th.bdr}`}>
          <Package size={32} className={`mx-auto mb-3 ${th.txf}`} />
          <p className={`font-bold ${th.tx}`}>{cariAktif ? "Tidak ada pesanan yang cocok." : tabAktif.kosong}</p>
          <p className={`text-sm mt-1 ${th.txm}`}>Daftar ini diperbarui otomatis tiap 30 detik.</p>
        </div>
      ) : (
        <ul className="space-y-2">
          {items.map(o => (
            <li key={o.id}>
              <button onClick={() => setDipilih(o.id)}
                className={`w-full text-left rounded-2xl border p-4 flex items-center gap-3 transition-all hover:border-cherry-300 ${th.card} ${th.bdr}`}>
                <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${th.accBg} ${th.acc}`}>
                  {o.fulfillment === "pickup" ? <Store size={20} /> : <Truck size={20} />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`font-mono font-black ${th.tx}`}>{nomor(o.id)}</span>
                    <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${th.elev} ${th.txm}`}>
                      {o.fulfillment === "pickup" ? "Ambil di toko" : (o.courier || "Kirim")}
                    </span>
                    {o.ecom_status === "pending_payment" && o.has_proof && (
                      <span className="text-xs font-black px-2 py-0.5 rounded-full bg-[#FCE4EC] text-[#BE123C]">Bukti masuk</span>
                    )}
                  </div>
                  <p className={`text-sm truncate mt-0.5 ${th.txm}`}>
                    {o.recipient || o.customer || "-"} · {o.item_count} barang · {formatTimeRelative(o.created_at, "id")}
                  </p>
                  {(tab === "all" || cariAktif) && (
                    <p className={`text-xs font-semibold mt-0.5 ${th.txf}`}>{LABEL_STATUS[o.ecom_status] ?? o.ecom_status}</p>
                  )}
                </div>
                <p className={`font-display font-black shrink-0 ${th.tx}`}>{$(o.total)}</p>
              </button>
            </li>
          ))}
        </ul>
      )}

      <DetailPesanan id={dipilih} onClose={() => setDipilih(null)} onBerubah={() => muat(true)} />
    </div>
  );
}

function DetailPesanan({ id, onClose, onBerubah }: { id: string | null; onClose: () => void; onBerubah: () => void }) {
  const th = useThemeClasses();
  const role = useAuthStore(s => s.user?.role);
  const bolehBatal = role === "admin" || role === "superadmin";
  const [o, setO] = useState<PesananOnlineDetail | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [proses, setProses] = useState<string | null>(null);
  const [tanya, setTanya] = useState<null | "paid" | "completed" | "cancelled">(null);
  const [resi, setResi] = useState("");

  useEffect(() => {
    if (!id) { setO(null); setTanya(null); setResi(""); setGalat(null); return; }
    let batal = false;
    setO(null); setGalat(null); setTanya(null); setResi("");
    pesananOnlineApi.get(id)
      .then(r => { if (!batal) setO(r.body ?? null); })
      .catch(e => { if (!batal) setGalat(e instanceof Error ? e.message : "Gagal memuat pesanan"); });
    return () => { batal = true; };
  }, [id]);

  const ubah = async (status: StatusOnline, pesanSukses: string) => {
    if (!o) return;
    setProses(status);
    try {
      const r = await pesananOnlineApi.ubahStatus(o.id, status);
      if (r.body) setO(r.body);
      setTanya(null);
      toast.success(pesanSukses);
      onBerubah();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal mengubah status");
    } finally {
      setProses(null);
    }
  };

  const simpanResi = async () => {
    if (!o || resi.trim().length < 3) return;
    setProses("resi");
    try {
      const r = await pesananOnlineApi.simpanResi(o.id, resi.trim());
      if (r.body) setO(r.body);
      setResi("");
      toast.success("Resi tersimpan, pesanan ditandai dikirim");
      onBerubah();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal menyimpan resi");
    } finally {
      setProses(null);
    }
  };

  // Label resmi Biteship (logo kurir, barcode resi, kode routing). Jendela
  // dibuka SEBELUM menunggu server: window.open setelah await diblokir
  // pemblokir pop-up. Kalau gagal (mis. paket Biteship belum mendukung),
  // jendelanya ditutup lagi dan label toko tetap bisa dicetak.
  const cetakBiteship = async () => {
    if (!o) return;
    const w = window.open("", "_blank");
    setProses("label");
    try {
      const r = await pesananOnlineApi.labelBiteship(o.id);
      const url = r.body?.file_url;
      if (!url) throw new Error("Label belum tersedia");
      if (w) w.location.href = url;
      else window.location.href = url;
    } catch (e) {
      w?.close();
      toast.error(e instanceof Error ? e.message : "Gagal mengambil label Biteship", { duration: 6000 });
    } finally {
      setProses(null);
    }
  };

  const salin = async (teks: string) => {
    try { await navigator.clipboard.writeText(teks); toast.success("Tersalin"); }
    catch { toast.error("Gagal menyalin"); }
  };

  const s = o?.ecom_status;
  const pickup = o?.fulfillment === "pickup";
  const a = o?.shipping.address;
  const bisaCetak = !!o && !["pending_payment", "cancelled", "expired"].includes(o.ecom_status);
  // Label resmi Biteship butuh paket Grow; backend yang memutuskan lewat
  // label_biteship (saklar BITESHIP_LABEL_API). Di paket Starter tombolnya
  // tidak tampil sama sekali, bukan tampil lalu selalu ditolak.
  const adaLabelBiteship = bisaCetak && !pickup && !!o?.label_biteship;
  const tombol = "min-h-[48px] px-5 rounded-2xl font-black text-sm flex items-center justify-center gap-2 disabled:opacity-50";
  const utama = `${tombol} text-white bg-gradient-to-r from-cherry-400 to-cherry-500`;
  const kedua = `${tombol} border ${th.bdr} ${th.tx}`;

  return (
    <Modal open={!!id} onClose={onClose} title={o ? `Pesanan ${nomor(o.id)}` : "Pesanan online"} size="lg">
      {galat ? (
        <p role="alert" className="text-sm font-semibold text-[#BE123C]">{galat}</p>
      ) : !o ? (
        <div className="space-y-3" aria-busy>{[0, 1, 2].map(i => <div key={i} className={`h-16 rounded-2xl animate-pulse ${th.card2}`} />)}</div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`px-3 py-1 rounded-full text-sm font-black ${th.accBg} ${th.acc}`}>{LABEL_STATUS[o.ecom_status] ?? o.ecom_status}</span>
            <span className={`px-3 py-1 rounded-full text-sm font-bold ${th.elev} ${th.txm}`}>
              {pickup ? "Ambil di toko" : `${o.shipping.courier} ${o.shipping.service_name}`.trim() || "Kirim"}
            </span>
            <span className={`text-sm ${th.txf}`}>{formatTimeRelative(o.created_at, "id")}</span>
          </div>

          {/* ── Pembayaran ─────────────────────────────────────────── */}
          {s === "pending_payment" ? (
            <section className={`rounded-2xl border p-4 space-y-3 ${th.bdr}`}>
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className={`text-xs font-bold uppercase tracking-wider ${th.txf}`}>Harus masuk ke rekening</p>
                  <p className={`font-display text-2xl font-black ${th.tx}`}>{$(o.total)}</p>
                </div>
                {(o.rekening_tujuan ?? []).length > 0 && (
                  <div className={`text-right text-sm ${th.txm}`}>
                    {(o.rekening_tujuan ?? []).map(r => (
                      <p key={r.account_number}>{r.bank_name} {r.account_number}</p>
                    ))}
                  </div>
                )}
              </div>
              {o.payment_proof ? (
                <a href={urlBerkas(o.payment_proof)} target="_blank" rel="noreferrer" className="block">
                  <img src={urlBerkas(o.payment_proof)} alt="Bukti transfer dari customer"
                    className={`w-full max-h-80 object-contain rounded-xl border ${th.bdr} ${th.card2}`} />
                  <span className={`mt-1 inline-flex items-center gap-1 text-sm font-bold ${th.acc}`}>
                    Buka ukuran penuh <ExternalLink size={14} />
                  </span>
                </a>
              ) : (
                <p className={`text-sm ${th.txm}`}>
                  Customer belum mengirim bukti transfer.{o.payment.mode === "pg" ? " Pembayaran lewat Midtrans akan lunas otomatis." : ""}
                </p>
              )}

              {tanya === "paid" ? (
                <div className="rounded-2xl bg-[#FCE4EC] text-[#BE123C] p-4 space-y-3">
                  <p className="text-sm font-bold">
                    Sudah cek mutasi rekening dan ada uang masuk {$(o.total)}? Bukti transfer bisa diedit — yang pasti hanya mutasi bank.
                    Nama kamu tercatat sebagai yang mengonfirmasi.
                  </p>
                  <div className="flex gap-2 flex-wrap">
                    <button disabled={!!proses} onClick={() => ubah("paid", "Pembayaran dikonfirmasi")} className={utama}>
                      <BadgeCheck size={18} /> Ya, Sudah Masuk
                    </button>
                    <button disabled={!!proses} onClick={() => setTanya(null)} className={`${tombol} border border-[#BE123C]/40`}>Cek dulu</button>
                  </div>
                </div>
              ) : (o.payment_proof || bolehBatal) && (
                <button onClick={() => setTanya("paid")} className={utama}>
                  <BadgeCheck size={18} /> Uang Sudah Masuk
                </button>
              )}
            </section>
          ) : o.payment.paid_at && s !== "cancelled" && s !== "expired" ? (
            <p className={`text-sm flex items-center gap-2 ${th.txm}`}>
              <CheckCircle2 size={16} className={th.acc} />
              Lunas {o.payment_confirmed_by ? `· dikonfirmasi ${o.payment_confirmed_by}` : "· otomatis dari Midtrans"}
            </p>
          ) : null}

          {/* ── Barang ─────────────────────────────────────────────── */}
          <section className={`rounded-2xl border ${th.bdr}`}>
            <ul className={`divide-y ${th.dark ? "divide-shade-elev" : "divide-cherry-100"}`}>
              {(o.items ?? []).map((it, i) => (
                <li key={i} className="px-4 py-2.5 flex items-start justify-between gap-3">
                  <p className={`text-sm ${th.tx}`}><b className="font-black">{it.quantity}×</b> {it.name}</p>
                  <p className={`text-sm font-display shrink-0 ${th.txm}`}>{$(it.subtotal)}</p>
                </li>
              ))}
            </ul>
            <div className={`px-4 py-3 border-t text-sm space-y-1 ${th.bdr}`}>
              {o.shipping_cost > 0 && (
                <div className={`flex justify-between ${th.txm}`}><span>Ongkir</span><span className="font-display">{$(o.shipping_cost)}</span></div>
              )}
              <div className={`flex justify-between font-black ${th.tx}`}><span>Total</span><span className="font-display">{$(o.total)}</span></div>
            </div>
          </section>

          {/* ── Penerima / pengambil ────────────────────────────────── */}
          <section className={`rounded-2xl border p-4 text-sm ${th.bdr}`}>
            {pickup ? (
              <>
                <p className={`text-xs font-bold uppercase tracking-wider ${th.txf}`}>Diambil oleh</p>
                <p className={`font-black text-base ${th.tx}`}>{o.pickup?.customer_name || o.customer}</p>
                {o.pickup?.customer_phone && <p className={th.txm}>{o.pickup.customer_phone}</p>}
              </>
            ) : a ? (
              <>
                <p className={`text-xs font-bold uppercase tracking-wider ${th.txf}`}>Penerima</p>
                <p className={`font-black text-base ${th.tx}`}>{a.recipient_name} · {a.recipient_phone}</p>
                <p className={th.txm}>{a.street_address}, {[a.subdistrict, a.district, a.city].filter(Boolean).join(", ")} {a.zipcode}</p>
                {a.notes && <p className={`italic ${th.txm}`}>Catatan: {a.notes}</p>}
                {o.shipping.awb && (
                  <div className="mt-2 flex items-center gap-2 flex-wrap">
                    <span className={th.txm}>Resi</span>
                    <span className={`font-mono font-black ${th.tx}`}>{o.shipping.awb}</span>
                    <button onClick={() => salin(o.shipping.awb!)} aria-label="Salin resi" className={`min-w-[44px] min-h-[44px] flex items-center justify-center ${th.acc}`}><Copy size={16} /></button>
                    {o.shipping.tracking_url && (
                      <a href={o.shipping.tracking_url} target="_blank" rel="noreferrer" className={`font-bold inline-flex items-center gap-1 ${th.acc}`}>Lacak <ExternalLink size={14} /></a>
                    )}
                  </div>
                )}
              </>
            ) : null}
          </section>

          {/* ── Tindakan ───────────────────────────────────────────── */}
          <div className="space-y-3">
            {s === "paid" && (
              <button disabled={!!proses} onClick={() => ubah("processing", "Pesanan ditandai sedang dikemas")} className={`${kedua} w-full`}>
                <Package size={18} /> Mulai Kemas
              </button>
            )}

            {pickup && (s === "paid" || s === "processing") && (
              <button disabled={!!proses} onClick={() => ubah("ready_pickup", "Customer dikabari pesanannya siap diambil")} className={`${utama} w-full`}>
                <Store size={18} /> Siap Diambil
              </button>
            )}

            {!pickup && (s === "paid" || s === "processing" || s === "shipped") && (
              <div className={`rounded-2xl border p-4 space-y-2 ${th.bdr}`}>
                <label htmlFor="resi" className={`text-sm font-bold ${th.tx}`}>
                  {s === "shipped" ? "Ganti nomor resi" : "Nomor resi kurir"}
                </label>
                <div className="flex gap-2">
                  <input id="resi" value={resi} onChange={e => setResi(e.target.value)} autoComplete="off"
                    placeholder="Ketik atau scan resi"
                    className={`flex-1 min-w-0 px-4 py-3 rounded-2xl border text-base font-mono outline-none focus:ring-2 focus:ring-cherry-300 ${th.inp}`} />
                  <button disabled={!!proses || resi.trim().length < 3} onClick={simpanResi} className={utama}>
                    <Truck size={18} /> {s === "shipped" ? "Simpan" : "Kirim"}
                  </button>
                </div>
                <p className={`text-xs ${th.txf}`}>Menyimpan resi menandai pesanan dikirim dan mengabari customer lewat email.</p>
              </div>
            )}

            {s === "ready_pickup" && (tanya === "completed" ? (
              <div className={`rounded-2xl border p-4 space-y-3 ${th.bdr}`}>
                <p className={`text-sm font-bold ${th.tx}`}>
                  Pastikan yang datang adalah {o.pickup?.customer_name || o.customer}{o.pickup?.customer_phone ? ` (${o.pickup.customer_phone})` : ""}.
                </p>
                <div className="flex gap-2 flex-wrap">
                  <button disabled={!!proses} onClick={() => ubah("completed", "Pesanan selesai diambil")} className={utama}>
                    <CheckCircle2 size={18} /> Ya, Sudah Diambil
                  </button>
                  <button disabled={!!proses} onClick={() => setTanya(null)} className={kedua}>Batal</button>
                </div>
              </div>
            ) : (
              <button onClick={() => setTanya("completed")} className={`${utama} w-full`}>
                <CheckCircle2 size={18} /> Sudah Diambil Customer
              </button>
            ))}

            <div className="flex gap-2 flex-wrap">
              {adaLabelBiteship && (
                <button onClick={cetakBiteship} disabled={proses === "label"} className={kedua}
                  title="Label resmi kurir dari Biteship: barcode resi + kode routing">
                  {proses === "label" ? <RefreshCw size={18} className="animate-spin" /> : <Printer size={18} />} Label Biteship
                </button>
              )}
              {bisaCetak && (
                <button onClick={() => cetakLabelPaket(o)} className={kedua}>
                  <Printer size={18} /> {adaLabelBiteship ? "Label Toko" : "Cetak Label"}
                </button>
              )}
              <button onClick={async () => {
                try { const r = await pesananOnlineApi.get(o.id); if (r.body) setO(r.body); }
                catch (e) { toast.error(e instanceof Error ? e.message : "Gagal memuat ulang"); }
              }} className={kedua} aria-label="Muat ulang pesanan">
                <RefreshCw size={18} />
              </button>
            </div>

            {bolehBatal && s && !["completed", "cancelled", "expired"].includes(s) && (tanya === "cancelled" ? (
              <div className="rounded-2xl bg-[#FCE4EC] text-[#BE123C] p-4 space-y-3">
                <p className="text-sm font-bold">
                  Batalkan pesanan ini? Stok barangnya dikembalikan.
                  {o.payment.paid_at ? ` Customer sudah membayar ${$(o.total)} — kembalikan uangnya lewat panel toko online (Komplain → Refund).` : ""}
                </p>
                <div className="flex gap-2 flex-wrap">
                  <button disabled={!!proses} onClick={() => ubah("cancelled", "Pesanan dibatalkan")} className={`${tombol} text-white bg-[#C4504A]`}>
                    <Ban size={18} /> Ya, Batalkan
                  </button>
                  <button disabled={!!proses} onClick={() => setTanya(null)} className={`${tombol} border border-[#BE123C]/40`}>Jangan</button>
                </div>
              </div>
            ) : (
              <button onClick={() => setTanya("cancelled")} className="text-sm font-bold text-[#BE123C] min-h-[44px] underline">
                Batalkan pesanan
              </button>
            ))}

            {!pickup && !o.shipping.awb && (s === "paid" || s === "processing") && (
              <p className={`text-xs ${th.txf}`}>Pesan kurir otomatis (Biteship) dari panel toko online; resinya akan muncul di sini.</p>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
