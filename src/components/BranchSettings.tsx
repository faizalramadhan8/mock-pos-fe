import { useEffect, useRef, useState } from "react";
import { Loader2, MapPin, Camera, ExternalLink, ChevronDown, ChevronUp, Plus, CheckCircle2 } from "lucide-react";
import { urlKasir, urlPanelCabang } from "@/lib/alamat";
import toast from "react-hot-toast";
import { useThemeClasses } from "@/hooks/useThemeClasses";
import { branchApi, type BranchRes, type UpdateBranchBody } from "@/api/branches";
import { uploadApi } from "@/api/upload";

/**
 * Identitas cabang untuk landing page tbksanti.id (Tahap 1 multi-cabang,
 * 2 Des 2026). Superadmin saja.
 *
 * Yang diatur di sini HANYA yang tampil di landing page: nama, alamat toko,
 * WA, jam buka, titik peta, foto. Alamat jemput kurir tetap di panel toko
 * online, karena itu yang dipakai menghitung ongkir.
 */
export function BranchSettings() {
  const th = useThemeClasses();
  const [rows, setRows] = useState<BranchRes[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const ambil = () => branchApi.list()
    .then(res => setRows(res.body ?? []))
    .catch(e => setError(e instanceof Error ? e.message : "Gagal memuat cabang"));
  const load = () => { setError(null); ambil(); };
  useEffect(() => { ambil(); }, []);

  if (error) {
    return (
      <div className={`rounded-[22px] border p-5 ${th.card} ${th.bdr}`}>
        <p role="alert" className={`text-sm font-bold ${th.tx}`}>{error}</p>
        <button onClick={load} className="mt-3 min-h-[44px] px-4 rounded-xl text-sm font-bold text-white bg-cherry-500">
          Coba lagi
        </button>
      </div>
    );
  }
  if (!rows) {
    return (
      <div className={`rounded-[22px] border p-5 flex items-center gap-2 ${th.card} ${th.bdr} ${th.txm}`}>
        <Loader2 size={16} className="animate-spin" /> Memuat cabang…
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="mb-1">
        <h3 className={`text-sm font-extrabold tracking-tight ${th.tx}`}>Cabang</h3>
        <p className={`text-xs mt-0.5 ${th.txm}`}>
          Data ini tampil di halaman depan tbksanti.id. Isian yang kosong tidak ditampilkan.
        </p>
      </div>
      <BukaCabang onCreated={nb => { setRows([...rows, nb]); setOpen(null); }} />
      {rows.map(b => (
        <BranchCard key={b.id} b={b} open={open === b.id}
          onToggle={() => setOpen(open === b.id ? null : b.id)}
          onSaved={nb => setRows(rows.map(r => r.id === nb.id ? nb : r))} />
      ))}
    </div>
  );
}

const TIPE: Record<BranchRes["type"], string> = {
  hybrid: "Toko + online",
  online: "Online saja",
  offline: "Toko saja",
};

const PILIHAN_TIPE: { v: BranchRes["type"]; judul: string; ket: string }[] = [
  { v: "offline", judul: "Toko fisik", ket: "Kasir di toko, tanpa toko online" },
  { v: "hybrid", judul: "Toko + online", ket: "Kasir di toko dan toko online" },
  { v: "online", judul: "Online saja", ket: "Toko online, tanpa kasir" },
];

/**
 * Jenis cabang (toko online per cabang, 26 Des 2026). Toko online cabang
 * hanya menjual produk khusus online, dibayar transfer ke rekening cabang
 * itu; Midtrans sementara hanya untuk cabang pertama.
 */
function PilihTipe({ value, onChange, disabled }: {
  value: BranchRes["type"]; onChange: (v: BranchRes["type"]) => void; disabled?: boolean;
}) {
  const th = useThemeClasses();
  return (
    <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Jenis cabang">
      {PILIHAN_TIPE.map(o => {
        const aktif = value === o.v;
        return (
          <button key={o.v} type="button" role="radio" aria-checked={aktif} disabled={disabled}
            onClick={() => onChange(o.v)}
            className={`min-h-[56px] text-left rounded-2xl border px-4 py-3 disabled:opacity-55 disabled:cursor-not-allowed ${aktif ? "border-cherry-500 bg-cherry-50" : th.bdr}`}>
            <p className={`text-sm font-bold ${aktif ? "text-cherry-700" : th.tx}`}>{o.judul}</p>
            <p className={`text-xs ${aktif ? "text-cherry-700/80" : th.txm}`}>{o.ket}</p>
          </button>
        );
      })}
    </div>
  );
}

function BranchCard({ b, open, onToggle, onSaved }: {
  b: BranchRes; open: boolean; onToggle: () => void; onSaved: (b: BranchRes) => void;
}) {
  const th = useThemeClasses();
  const [form, setForm] = useState(() => dariCabang(b));
  const [titik, setTitik] = useState<{ lat: number | null; lng: number | null }>({ lat: b.latitude ?? null, lng: b.longitude ?? null });
  const [titikError, setTitikError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [ambil, setAmbil] = useState(b.pickup_enabled);
  const [aktif, setAktif] = useState(b.is_active !== false);
  // Cabang lama (Bekasi/Cilangkap) tidak bisa dinonaktifkan dari sini: toko
  // online dan seluruh riwayatnya bergantung padanya.
  const cabangLama = !!b.legacy_location;
  const fileRef = useRef<HTMLInputElement>(null);
  const [tipe, setTipe] = useState<BranchRes["type"]>(b.type);
  const tokoFisik = tipe !== "online";
  // Ambil di toko butuh toko fisik DAN toko online (checkout-nya di sana).
  const bisaAmbil = tipe === "hybrid";

  const set = (k: keyof ReturnType<typeof dariCabang>, v: string) => setForm(prev => ({ ...prev, [k]: v }));

  const upload = async (f: File) => {
    setUploading(true);
    try {
      const res = await uploadApi.uploadImage(f, "branch-photo");
      if (res.body?.url) set("photo_url", res.body.url);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal mengunggah foto");
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    if (titikError) { toast.error(titikError); return; }
    if (!form.name.trim() || !form.area.trim()) { toast.error("Nama dan wilayah wajib diisi"); return; }
    // Ambil di toko tanpa alamat/jam = customer datang tanpa tahu ke mana.
    if (bisaAmbil && ambil && (!form.address.trim() || !form.opening_hours.trim())) {
      toast.error("Isi alamat toko dan jam buka sebelum menyalakan ambil di toko");
      return;
    }
    const body: UpdateBranchBody = {
      name: form.name, area: form.area, address: form.address, phone: form.phone,
      opening_hours: form.opening_hours, photo_url: form.photo_url,
    };
    if (bisaAmbil) body.pickup_enabled = ambil;
    if (!cabangLama) body.is_active = aktif;
    if (!cabangLama && tipe !== b.type) body.type = tipe;
    if (titik.lat !== null && titik.lng !== null) { body.latitude = titik.lat; body.longitude = titik.lng; }
    else body.clear_point = true;
    setSaving(true);
    try {
      const res = await branchApi.update(b.id, body);
      if (res.body) {
        onSaved(res.body);
        toast.success(`${res.body.name} tersimpan`);
      }
    } catch (e) {
      // Form tetap terbuka dengan isian apa adanya: jangan pernah terlihat
      // tersimpan padahal belum (bug rekening 18 Okt 2026).
      toast.error(e instanceof Error ? e.message : "Gagal menyimpan");
    } finally {
      setSaving(false);
    }
  };

  const inp = `w-full px-4 py-3 text-base rounded-2xl border ${th.inp}`;
  const label = `text-sm font-bold mb-1.5 ${th.tx}`;

  return (
    <div className={`rounded-[22px] border overflow-hidden ${th.card} ${th.bdr}`}>
      <button onClick={onToggle} aria-expanded={open}
        className="w-full flex items-center gap-3 p-4 text-left min-h-[64px]">
        <span className={`shrink-0 w-11 h-11 rounded-2xl flex items-center justify-center ${th.accBg} ${th.acc}`}>
          <MapPin size={20} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block text-base font-extrabold truncate ${th.tx}`}>{b.area}</span>
          <span className={`block text-sm truncate ${th.txm}`}>{b.name} · {TIPE[b.type]}{b.is_active === false ? " · Nonaktif" : ""}</span>
        </span>
        {open ? <ChevronUp size={18} className={th.txm} /> : <ChevronDown size={18} className={th.txm} />}
      </button>

      {open && (
        <div className={`px-4 pb-4 pt-1 flex flex-col gap-4 border-t ${th.bdr}`}>
          <div className="grid gap-4 sm:grid-cols-2 pt-3">
            <div>
              <p className={label}>Nama toko</p>
              <input value={form.name} onChange={e => set("name", e.target.value)} className={inp} maxLength={120} />
            </div>
            <div>
              <p className={label}>Wilayah</p>
              <input value={form.area} onChange={e => set("area", e.target.value)} className={inp} maxLength={60}
                placeholder="mis. Bekasi" />
            </div>
          </div>

          <div>
            <p className={label}>Nomor WA</p>
            <input value={form.phone} onChange={e => set("phone", e.target.value)} className={inp} inputMode="tel"
              placeholder="08xxxxxxxxxx" maxLength={20} />
          </div>

          <div>
            <p className={label}>Jenis cabang</p>
            <PilihTipe value={tipe} onChange={setTipe} disabled={cabangLama} />
            <p className={`text-xs mt-1 ${th.txm}`}>
              {cabangLama
                ? "Jenis cabang pertama tidak bisa diubah dari sini."
                : tipe !== b.type && tipe === "online"
                  ? "Online saja = tanpa kasir. Pindahkan dulu karyawan kasir cabang ini ke cabang lain, kalau tidak penyimpanan ditolak."
                  : tipe !== b.type && b.type !== "offline" && tipe === "offline"
                    ? "Toko online cabang ini akan tertutup untuk customer. Produk dan pesanannya tetap tersimpan."
                    : tipe !== b.type
                      ? `Toko online cabang ini dibuka di ${b.slug}.tbksanti.id/shop. Isi pengaturannya di panel toko online, lalu nyalakan Tayang.`
                      : TIPE[tipe]}
            </p>
          </div>

          {tokoFisik ? (
            <>
              <div>
                <p className={label}>Alamat toko</p>
                <textarea value={form.address} onChange={e => set("address", e.target.value)} rows={2} className={inp}
                  placeholder="Alamat yang didatangi customer" />
                <p className={`text-xs mt-1 ${th.txm}`}>
                  Alamat jemput kurir diatur terpisah di panel toko online.
                </p>
              </div>
              <div>
                <p className={label}>Jam buka</p>
                <input value={form.opening_hours} onChange={e => set("opening_hours", e.target.value)} className={inp}
                  maxLength={300} placeholder="mis. Senin–Sabtu 08.00–17.00, Minggu tutup" />
              </div>
              {/* Ambil di toko. Saat menyala, checkout storefront cabang ini
                  menawarkan "Ambil di toko" tanpa ongkir, dan landing page
                  menyebutnya. Alamat dan jam buka di atas yang ditunjukkan
                  ke customer, jadi isi dulu sebelum menyalakan. */}
              {bisaAmbil ? (
              <label className={`flex items-start gap-3 rounded-2xl border p-3 cursor-pointer ${th.bdr}`}>
                <input type="checkbox" checked={ambil} onChange={e => setAmbil(e.target.checked)}
                  className="mt-1 w-5 h-5 accent-[var(--color-cherry-500)]" />
                <span>
                  <span className={`block text-base font-bold ${th.tx}`}>Customer bisa ambil di toko</span>
                  <span className={`block text-sm ${th.txm}`}>
                    Muncul sebagai pilihan di checkout toko online, tanpa ongkir. Pesanan baru boleh
                    diambil setelah ditandai "Siap Diambil" di panel toko online.
                  </span>
                  {ambil && (!form.address.trim() || !form.opening_hours.trim()) && (
                    <span role="alert" className="block text-sm font-semibold mt-1 text-[#BE123C]">
                      Isi alamat toko dan jam buka dulu, supaya customer tahu ke mana dan kapan datang.
                    </span>
                  )}
                </span>
              </label>
              ) : (
                <p className={`text-sm rounded-2xl p-3 ${th.elev} ${th.txm}`}>
                  Ambil di toko tersedia setelah cabang ini punya toko online: customer memesan di toko
                  online, lalu mengambilnya di sini.
                </p>
              )}
              <div>
                <p className={label}>Titik di peta</p>
                <TitikPeta lat={titik.lat} lng={titik.lng} onError={setTitikError}
                  onChange={(lat, lng) => setTitik({ lat, lng })} />
              </div>
            </>
          ) : (
            <p className={`text-sm rounded-2xl p-3 ${th.elev} ${th.txm}`}>
              Cabang online saja: alamat, jam buka, dan peta <strong>tidak ditampilkan</strong> di halaman
              depan, karena customer tidak datang ke sini.
            </p>
          )}

          <div>
            <p className={label}>Foto</p>
            <div className="flex items-center gap-3">
              {form.photo_url ? (
                <img src={form.photo_url} alt="" className="w-24 h-16 rounded-xl object-cover border" />
              ) : (
                <span className={`w-24 h-16 rounded-xl border border-dashed flex items-center justify-center text-xs ${th.bdr} ${th.txf}`}>
                  Belum ada
                </span>
              )}
              <input ref={fileRef} type="file" accept="image/*" className="hidden"
                onChange={e => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }} />
              <button onClick={() => fileRef.current?.click()} disabled={uploading}
                className={`min-h-[44px] px-4 rounded-xl text-sm font-bold border inline-flex items-center gap-2 ${th.bdr} ${th.tx}`}>
                {uploading ? <Loader2 size={16} className="animate-spin" /> : <Camera size={16} />}
                {form.photo_url ? "Ganti" : "Unggah"}
              </button>
              {form.photo_url && (
                <button onClick={() => set("photo_url", "")} className={`min-h-[44px] px-3 text-sm font-bold ${th.txm}`}>
                  Hapus
                </button>
              )}
            </div>
          </div>

          {!cabangLama && (
            <label className={`flex items-start gap-3 rounded-2xl border p-3 cursor-pointer ${th.bdr}`}>
              <input type="checkbox" checked={aktif} onChange={e => setAktif(e.target.checked)}
                className="mt-1 w-5 h-5 accent-[var(--color-cherry-500)]" />
              <span>
                <span className={`block text-base font-bold ${th.tx}`}>Cabang aktif</span>
                <span className={`block text-sm ${th.txm}`}>
                  Kalau dimatikan, karyawan cabang ini tidak bisa membuka kasir dan cabangnya hilang dari
                  halaman depan. Data cabang tidak dihapus.
                </span>
              </span>
            </label>
          )}

          <button onClick={save} disabled={saving || uploading}
            className="min-h-[48px] rounded-2xl text-base font-bold text-white bg-gradient-to-r from-cherry-400 to-cherry-500 disabled:opacity-50 inline-flex items-center justify-center gap-2">
            {saving && <Loader2 size={16} className="animate-spin" />}
            {saving ? "Menyimpan…" : "Simpan"}
          </button>
        </div>
      )}
    </div>
  );
}

function dariCabang(b: BranchRes) {
  return {
    name: b.name, area: b.area, address: b.address ?? "", phone: b.phone ?? "",
    opening_hours: b.opening_hours ?? "", photo_url: b.photo_url ?? "",
  };
}

/**
 * Satu kotak: link Google Maps ATAU "lintang, bujur". Sama dengan TitikLokasi
 * di panel toko online: dua kotak angka mentah gampang tertukar, dan titik
 * yang tertukar mendarat di luar negeri tanpa pesan salah.
 */
function TitikPeta({ lat, lng, onChange, onError }: {
  lat: number | null; lng: number | null;
  onChange: (lat: number | null, lng: number | null) => void;
  onError: (e: string | null) => void;
}) {
  const th = useThemeClasses();
  const [teks, setTeks] = useState(lat !== null && lng !== null ? `${lat}, ${lng}` : "");
  const [error, setError] = useState<string | null>(null);
  const salah = (e: string | null) => { setError(e); onError(e); };

  const baca = (nilai: string) => {
    setTeks(nilai);
    const v = nilai.trim();
    if (!v) { salah(null); onChange(null, null); return; }
    const m =
      v.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) ||
      v.match(/[?&]q=(-?\d+\.\d+),\s*(-?\d+\.\d+)/) ||
      v.match(/^(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)$/);
    if (!m) {
      salah(v.includes("goo.gl") || v.includes("maps.app")
        ? "Link pendek tidak memuat titik. Buka link itu di peta, lalu salin alamat dari bilah browser."
        : "Belum terbaca. Tempel link Google Maps, atau ketik seperti -6.2383, 106.9756");
      return;
    }
    const la = parseFloat(m[1]), ln = parseFloat(m[2]);
    if (la < -11 || la > 6 || ln < 95 || ln > 141) {
      salah("Titik di luar Indonesia. Mungkin lintang dan bujurnya tertukar?");
      return;
    }
    salah(null);
    onChange(la, ln);
  };

  return (
    <div>
      <input value={teks} onChange={e => baca(e.target.value)} placeholder="Tempel link Google Maps di sini"
        className={`w-full px-4 py-3 text-base rounded-2xl border ${th.inp}`} />
      {error && <p role="alert" className="mt-1.5 text-sm font-semibold text-[#BE123C]">{error}</p>}
      {!error && lat !== null && lng !== null && (
        <a href={`https://www.google.com/maps?q=${lat},${lng}`} target="_blank" rel="noopener noreferrer"
          className={`mt-1.5 inline-flex items-center gap-1 text-sm font-bold underline ${th.acc}`}>
          Periksa di peta <ExternalLink size={13} />
        </a>
      )}
    </div>
  );
}

// ─── Buka cabang baru (Tahap 4) ──────────────────────────────────────────

const POLA_SLUG = /^[a-z0-9][a-z0-9-]{0,28}[a-z0-9]$/;

function BukaCabang({ onCreated }: { onCreated: (b: BranchRes) => void }) {
  const th = useThemeClasses();
  const [buka, setBuka] = useState(false);
  const [form, setForm] = useState({ slug: "", name: "", area: "", address: "", phone: "", opening_hours: "" });
  const [tipe, setTipe] = useState<BranchRes["type"]>("offline");
  const [saving, setSaving] = useState(false);
  const [jadi, setJadi] = useState<BranchRes | null>(null);
  const slugSah = POLA_SLUG.test(form.slug);
  const set = (k: keyof typeof form, v: string) => setForm(f => ({ ...f, [k]: v }));
  const inp = `w-full px-4 py-3 text-base rounded-2xl border ${th.inp}`;
  const label = `text-sm font-bold mb-1.5 ${th.tx}`;

  const simpan = async () => {
    if (!slugSah || !form.name.trim() || !form.area.trim()) return;
    setSaving(true);
    try {
      const res = await branchApi.create({ ...form, slug: form.slug.trim(), type: tipe });
      if (res.body) {
        onCreated(res.body);
        setJadi(res.body);
        setForm({ slug: "", name: "", area: "", address: "", phone: "", opening_hours: "" });
        setTipe("offline");
      }
    } catch (e) {
      // Form tetap terbuka dengan isiannya; jangan pernah terlihat jadi
      // padahal ditolak (mis. alamat sudah dipakai).
      toast.error(e instanceof Error ? e.message : "Gagal membuka cabang");
    } finally {
      setSaving(false);
    }
  };

  if (jadi) {
    return (
      <div className={`rounded-[22px] border p-5 ${th.card} ${th.bdr}`}>
        <p className={`text-base font-black flex items-center gap-2 ${th.tx}`}>
          <CheckCircle2 size={20} className="text-emerald-600" aria-hidden /> Cabang {jadi.area} dibuka
        </p>
        <p className={`text-sm mt-1 ${th.txm}`}>Cabang baru mulai kosong. Langkah berikutnya:</p>
        {jadi.type === "online" ? (
          <ol className={`mt-3 flex flex-col gap-2 text-sm list-decimal pl-5 ${th.tx}`}>
            <li>Tambah admin toko online: Pengaturan → Tim → Daftar Staf, peran Admin Toko Online, cabang <b>{jadi.area}</b>.</li>
            <li>Tambah rekening cabang ini: Pengaturan → Toko → Rekening, pilih cabang <b>{jadi.area}</b>. Customer mentransfer ke rekening ini.</li>
            <li>Buka panel <a className={`underline font-bold ${th.acc}`} href={urlPanelCabang(jadi.slug)}>{jadi.slug}.tbksanti.id/shop/admin</a>: isi alamat jemput dan Biteship Area ID, tambah produk, lalu nyalakan Tayang.</li>
          </ol>
        ) : (
          <ol className={`mt-3 flex flex-col gap-2 text-sm list-decimal pl-5 ${th.tx}`}>
            <li>Tambah karyawan: Pengaturan → Tim → Daftar Staf, pilih cabang <b>{jadi.area}</b>.</li>
            <li>Buka kasir cabang di <a className={`underline font-bold ${th.acc}`} href={urlKasir(jadi.slug)}>{jadi.slug}.tbksanti.id/kasir</a>, lalu isi kategori, supplier, dan produk di menu Stok.</li>
            <li>Hitung stok awal (opname) lewat Sesuaikan Stok.</li>
            <li>Di kasir cabang itu: Pengaturan → Toko untuk rekening, dan Keuangan untuk saldo awal kas.</li>
            {jadi.type === "hybrid" && (
              <li>Toko online: buka panel <a className={`underline font-bold ${th.acc}`} href={urlPanelCabang(jadi.slug)}>{jadi.slug}.tbksanti.id/shop/admin</a>, isi alamat jemput dan Biteship Area ID, tambah produk khusus online, lalu nyalakan Tayang.</li>
            )}
          </ol>
        )}
        <button onClick={() => { setJadi(null); setBuka(false); }}
          className={`mt-4 min-h-[44px] px-4 rounded-xl text-sm font-bold border ${th.bdr} ${th.tx}`}>Selesai</button>
      </div>
    );
  }

  if (!buka) {
    return (
      <button onClick={() => setBuka(true)}
        className={`min-h-[52px] rounded-[22px] border-2 border-dashed text-base font-bold inline-flex items-center justify-center gap-2 ${th.bdr} ${th.acc}`}>
        <Plus size={18} aria-hidden /> Buka Cabang Baru
      </button>
    );
  }

  return (
    <div className={`rounded-[22px] border p-5 flex flex-col gap-4 ${th.card} ${th.bdr}`}>
      <div>
        <p className={`text-base font-black ${th.tx}`}>Buka Cabang Baru</p>
        <p className={`text-sm mt-1 ${th.txm}`}>
          Cabang baru mulai kosong: produk, harga, supplier, kategori, stok, member, dan rekening diisi
          sendiri.
        </p>
      </div>
      <div>
        <p className={label}>Domain cabang</p>
        <div className="flex items-center gap-2">
          <input value={form.slug} onChange={e => set("slug", e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
            className={inp} placeholder="mis. depok" maxLength={30} autoCapitalize="none" />
          <span className={`text-sm whitespace-nowrap ${th.txm}`}>.tbksanti.id</span>
        </div>
        <p className={`text-xs mt-1 ${th.txm}`}>
          {form.slug && !slugSah
            ? "Huruf kecil, angka, dan tanda hubung saja, minimal 2 huruf."
            : form.slug ? `Kasir cabang ini: ${form.slug}.tbksanti.id/kasir — tidak bisa diganti setelah dibuat.`
            : "Dipakai sebagai alamat kasir cabang. Tidak bisa diganti setelah dibuat."}
        </p>
      </div>
      <div>
        <p className={label}>Jenis cabang</p>
        <PilihTipe value={tipe} onChange={setTipe} />
        <p className={`text-xs mt-1 ${th.txm}`}>
          {tipe === "offline"
            ? "Toko online bisa dibuka belakangan dengan mengubah jenisnya."
            : "Toko online cabang ini hanya menjual produk khusus online, dengan stok sendiri. Customer membayar lewat transfer ke rekening cabang ini (pembayaran otomatis Midtrans menyusul)."}
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <p className={label}>Nama toko</p>
          <input value={form.name} onChange={e => set("name", e.target.value)} className={inp} maxLength={120}
            placeholder="Toko Bahan Kue Santi" />
        </div>
        <div>
          <p className={label}>Wilayah</p>
          <input value={form.area} onChange={e => set("area", e.target.value)} className={inp} maxLength={60}
            placeholder="mis. Depok" />
        </div>
      </div>
      <div>
        <p className={label}>Alamat toko (opsional)</p>
        <textarea value={form.address} onChange={e => set("address", e.target.value)} rows={2} className={inp} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <p className={label}>Nomor WA (opsional)</p>
          <input value={form.phone} onChange={e => set("phone", e.target.value)} className={inp} inputMode="tel" maxLength={20} />
        </div>
        <div>
          <p className={label}>Jam buka (opsional)</p>
          <input value={form.opening_hours} onChange={e => set("opening_hours", e.target.value)} className={inp} maxLength={300} />
        </div>
      </div>
      <div className="flex gap-2">
        <button onClick={simpan} disabled={saving || !slugSah || !form.name.trim() || !form.area.trim()}
          className="flex-1 min-h-[48px] rounded-2xl text-base font-bold text-white bg-gradient-to-r from-cherry-400 to-cherry-500 disabled:opacity-50 inline-flex items-center justify-center gap-2">
          {saving && <Loader2 size={16} className="animate-spin" />}
          {saving ? "Membuka cabang…" : "Buka Cabang"}
        </button>
        <button onClick={() => setBuka(false)} className={`min-h-[48px] px-4 rounded-2xl text-sm font-bold border ${th.bdr} ${th.tx}`}>
          Batal
        </button>
      </div>
    </div>
  );
}
