import { useEffect, useState } from "react";
import { Globe } from "lucide-react";
import { useThemeClasses } from "@/hooks/useThemeClasses";
import { pesananOnlineApi } from "@/api/pesananOnline";

/**
 * Tombol header "Pesanan Online" + angka yang menunggu tindakan toko (bukti
 * transfer perlu dicek + pesanan lunas yang belum dikemas). Bukan di bottom
 * nav: slotnya sudah penuh, dan kasir hanya punya Kasir di sana.
 *
 * Angkanya disegarkan tiap 60 detik selama tab terlihat, dan saat halaman
 * berganti (`segarkan`), supaya angka turun begitu kasir selesai mengurus.
 */
export function TombolPesananOnline({ aktif, onClick, segarkan }: { aktif: boolean; onClick: () => void; segarkan: unknown }) {
  const th = useThemeClasses();
  const [n, setN] = useState(0);

  useEffect(() => {
    let mati = false;
    const muat = () => {
      if (document.visibilityState !== "visible") return;
      pesananOnlineApi.ringkasan()
        .then(r => { if (!mati) setN(r.body?.perlu_tindakan ?? 0); })
        .catch(() => { /* angka lama dibiarkan; jangan ganggu kasir */ });
    };
    muat();
    const t = setInterval(muat, 60_000);
    document.addEventListener("visibilitychange", muat);
    return () => { mati = true; clearInterval(t); document.removeEventListener("visibilitychange", muat); };
  }, [segarkan]);

  const label = n > 0 ? `Pesanan Online, ${n} perlu diurus` : "Pesanan Online";
  return (
    <button onClick={onClick} aria-label={label} title={label}
      aria-current={aktif ? "page" : undefined}
      className={`relative min-w-[44px] min-h-[44px] rounded-2xl flex items-center justify-center transition-all ${aktif ? `${th.accBg} ${th.acc}` : th.txm}`}>
      <Globe size={22} />
      {n > 0 && (
        <span aria-hidden className="absolute top-1 right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#BE123C] text-white text-[11px] font-black flex items-center justify-center">
          {n > 99 ? "99+" : n}
        </span>
      )}
    </button>
  );
}
