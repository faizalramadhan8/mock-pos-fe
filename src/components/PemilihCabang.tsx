import { useEffect, useRef, useState } from "react";
import { ChevronDown, Check, MapPin } from "lucide-react";
import { useAuthStore } from "@/stores";
import { useThemeClasses } from "@/hooks/useThemeClasses";
import { branchApi } from "@/api/branches";
import { CABANG_BAWAAN, cabangDariHost, urlKasir } from "@/lib/alamat";

type CabangKasir = { slug: string; area: string };

/**
 * Nama cabang di header POS (Tahap 2b). Untuk superadmin sekaligus pemilih
 * cabang: berpindah cabang = berpindah ALAMAT (<slug>.tbksanti.id/kasir),
 * karena cabang aktif ditentukan dari alamat (keputusan "kasir per domain").
 * Tidak ada pilihan cabang yang disimpan di peramban, jadi tidak mungkin
 * header bilang Bekasi sementara data yang tampil milik cabang lain.
 *
 * Karyawan hanya melihat nama cabangnya; tidak ada yang bisa dipilih.
 */
export function PemilihCabang() {
  const th = useThemeClasses();
  const user = useAuthStore(s => s.user);
  const [daftar, setDaftar] = useState<CabangKasir[]>([]);
  // Posisi menu dihitung dari tombol dan dipasang `fixed`: baris subjudul
  // header memakai `truncate` (overflow hidden), jadi menu yang menempel di
  // dalamnya akan terpotong.
  const [buka, setBuka] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    branchApi.listPublic()
      .then(res => setDaftar((res.body || []).filter(b => b.type !== "online").map(b => ({ slug: b.slug, area: b.area }))))
      .catch(() => setDaftar([]));
  }, []);

  useEffect(() => {
    if (!buka) return;
    const tutup = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setBuka(null); };
    document.addEventListener("mousedown", tutup);
    return () => document.removeEventListener("mousedown", tutup);
  }, [buka]);

  if (!user) return null;
  const slugAktif = cabangDariHost() || user.branchSlug || CABANG_BAWAAN;
  const aktif = daftar.find(b => b.slug === slugAktif);
  const nama = aktif?.area || user.branchName || "";
  if (!nama) return null;

  if (user.role !== "superadmin" || daftar.length < 2) {
    return <span className={th.txm}> · {nama}</span>;
  }

  return (
    <span ref={ref}>
      <span className={th.txm}> · </span>
      <button aria-expanded={!!buka} aria-haspopup="listbox"
        onClick={e => {
          if (buka) { setBuka(null); return; }
          const r = e.currentTarget.getBoundingClientRect();
          setBuka({ top: r.bottom + 8, left: Math.max(8, Math.min(r.left, window.innerWidth - 216)) });
        }}
        className={`inline-flex items-center gap-0.5 font-bold underline decoration-dotted underline-offset-2 ${th.acc}`}>
        {nama} <ChevronDown size={14} aria-hidden />
      </button>
      {buka && (
        <ul role="listbox" aria-label="Pilih cabang"
          style={{ top: buka.top, left: buka.left }}
          className={`fixed z-50 w-[208px] rounded-2xl border p-1.5 shadow-lg ${th.card} ${th.bdr}`}>
          {daftar.map(b => (
            <li key={b.slug} role="option" aria-selected={b.slug === slugAktif}>
              <a href={urlKasir(b.slug)}
                className={`flex items-center gap-2 min-h-[44px] px-3 rounded-xl text-sm font-bold ${b.slug === slugAktif ? th.acc : th.tx} hover:${th.elev}`}>
                <MapPin size={15} aria-hidden className={th.txm} />
                <span className="flex-1">{b.area}</span>
                {b.slug === slugAktif && <Check size={15} aria-hidden />}
              </a>
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
