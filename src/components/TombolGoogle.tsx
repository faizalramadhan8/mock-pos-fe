import { useEffect, useRef, useState } from "react";
import { authApi } from "@/api";
import { diDomainUtama } from "@/lib/alamat";

/**
 * Tombol "Lanjutkan dengan Google" (6 Des 2026, permintaan Bu Santi: customer
 * malas mengetik email + kata sandi). Tombolnya digambar Google sendiri
 * (Google Identity Services, mode popup), jadi tampilannya sesuai pedoman
 * merek Google dan tidak butuh redirect URI.
 *
 * Hanya tampil di domain utama (https://tbksanti.id, www) dan
 * http://localhost untuk uji:
 * itulah origin yang didaftarkan di Google Cloud Console. Di alamat cabang
 * (bekasi.tbksanti.id/kasir) Google akan menolak origin-nya, dan yang login
 * di sana memang karyawan, yang tetap memakai kata sandi.
 *
 * Tidak tampil sama sekali (termasuk garis "atau") kalau Client ID kosong
 * atau skrip Google gagal dimuat (pemblokir iklan, jaringan), supaya tidak
 * ada kotak kosong atau tombol mati.
 */

type Google = {
  accounts: {
    id: {
      initialize: (o: Record<string, unknown>) => void;
      renderButton: (el: HTMLElement, o: Record<string, unknown>) => void;
    };
  };
};
declare global { interface Window { google?: Google } }

let skrip: Promise<void> | null = null;
function muatSkrip(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!skrip) {
    skrip = new Promise((ok, gagal) => {
      const s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client";
      s.async = true;
      s.onload = () => ok();
      s.onerror = () => { skrip = null; gagal(new Error("skrip Google gagal dimuat")); };
      document.head.appendChild(s);
    });
  }
  return skrip;
}

// initialize() hanya sekali per halaman (Google memperingatkan kalau
// berulang). Penangan terbaru disimpan di sini supaya ganti mode
// Masuk ↔ Daftar tetap memanggil fungsi yang benar.
let diinisialisasi = "";
let penangan: (credential: string) => void = () => {};

// Google hanya menerima origin https, kecuali yang persis "localhost".
// http://tbksanti.localhost ditolak dengan "doesn't comply with Google's
// OAuth 2.0 policy" (Error 400 invalid_request), jadi di situ tombolnya
// disembunyikan; uji lokal di http://localhost:3333/masuk.
function hostDiizinkan(): boolean {
  if (window.location.hostname === "localhost") return true;
  return diDomainUtama() && window.location.protocol === "https:";
}

export function TombolGoogle({ onCredential, gelap, bahasa, labelAtau }: {
  onCredential: (credential: string) => void;
  gelap: boolean;
  bahasa: "id" | "en";
  labelAtau: string;
}) {
  const wadah = useRef<HTMLDivElement>(null);
  const [clientId, setClientId] = useState<string | null>(null);
  const [siap, setSiap] = useState(false);

  useEffect(() => { penangan = onCredential; }, [onCredential]);

  useEffect(() => {
    if (!hostDiizinkan()) return;
    let mati = false;
    authApi.googleConfig()
      .then(r => { if (!mati) setClientId(r.body?.client_id || ""); })
      .catch(() => { if (!mati) setClientId(""); });
    return () => { mati = true; };
  }, []);

  useEffect(() => {
    if (!clientId) return;
    let mati = false;
    muatSkrip().then(() => {
      const g = window.google;
      if (mati || !g || !wadah.current) return;
      if (diinisialisasi !== clientId) {
        g.accounts.id.initialize({
          client_id: clientId,
          callback: (r: { credential?: string }) => { if (r.credential) penangan(r.credential); },
          ux_mode: "popup",
          auto_select: false,
          cancel_on_tap_outside: true,
        });
        diinisialisasi = clientId;
      }
      const lebar = Math.max(200, Math.min(400, Math.floor(wadah.current.offsetWidth || 320)));
      wadah.current.innerHTML = "";
      g.accounts.id.renderButton(wadah.current, {
        type: "standard",
        theme: gelap ? "filled_black" : "outline",
        size: "large",
        text: "continue_with",
        shape: "rectangular",
        logo_alignment: "center",
        width: lebar,
        locale: bahasa,
      });
      setSiap(true);
    }).catch(() => { if (!mati) setClientId(""); });
    return () => { mati = true; };
  }, [clientId, gelap, bahasa]);

  if (!clientId) return null;

  return (
    <div className="mt-6">
      {/* Tinggi dipesan 44px supaya form di bawahnya tidak melompat saat
          tombol Google selesai digambar. */}
      <div ref={wadah} className="min-h-[44px] flex justify-center" aria-busy={!siap} />
      <div className="mt-5 flex items-center gap-3" aria-hidden>
        <span className="h-px flex-1 bg-current opacity-15" />
        <span className="text-xs font-semibold opacity-60">{labelAtau}</span>
        <span className="h-px flex-1 bg-current opacity-15" />
      </div>
    </div>
  );
}
