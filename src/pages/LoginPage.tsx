import { useEffect, useRef, useState } from "react";
import { useAuthStore, useThemeStore, useLangStore, hydrateStores } from "@/stores";
import { authApi, setToken } from "@/api";
import { BakeryLogo } from "@/components/icons";
import { TombolGoogle } from "@/components/TombolGoogle";
import { useThemeClasses } from "@/hooks/useThemeClasses";
import { Sun, Moon, ArrowLeft, Eye, EyeOff, AlertCircle, ArrowRight } from "lucide-react";
import { alamatKembali, arahkanSesuaiRole, urlUtama } from "@/lib/alamat";

// Role-based redirect setelah login. Sejak 2 Des 2026 tujuannya bisa di
// alamat lain (POS di <cabang>.tbksanti.id/kasir); lihat lib/alamat.ts.
const redirectByRole = (role: string) =>
  arahkanSesuaiRole(role, useAuthStore.getState().user?.branchSlug);

const POLL_INTERVAL_MS = 3000;
const POLL_TIMEOUT_MS = 5 * 60 * 1000;

// Foto depan toko asli (salinan dari bakeshop-ecom/public/landing). Disimpan
// di POS sendiri supaya halaman login tetap utuh walau container toko online
// sedang mati.
const FOTO_TOKO = `${import.meta.env.BASE_URL}login/toko-depan.jpg`;

/**
 * Halaman login semua role (tbksanti.id/masuk dan <cabang>/kasir saat belum
 * masuk). Desain ulang 5 Des 2026: foto toko + form, warna merek payung
 * (santi-*), bukan cherry-* yang ikut warna merek POS (bisa biru).
 *
 * Mode gelap tetap memakai token tema POS (th.*), karena tombolnya ada di
 * sini dan kasir memakainya di malam hari.
 *
 * Semua logika (login, polling persetujuan perangkat, daftar, arah setelah
 * login) TIDAK diubah oleh desain ulang ini.
 */
export function LoginPage() {
  const th = useThemeClasses();
  const { t, lang, setLang } = useLangStore();
  const toggle = useThemeStore(s => s.toggle);
  const { login, loginGoogle } = useAuthStore();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const [lihatSandi, setLihatSandi] = useState(false);
  const [prosesGoogle, setProsesGoogle] = useState(false);
  const pollRef = useRef<number | null>(null);
  const timeoutRef = useRef<number | null>(null);

  // Register mode (Bu Santi 21 Jul 2026) — customer daftar akun untuk belanja.
  const [mode, setMode] = useState<"login" | "register">("login");
  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirm, setRegConfirm] = useState("");

  const id = lang === "id";

  const clearTimers = () => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    if (timeoutRef.current) { clearTimeout(timeoutRef.current); timeoutRef.current = null; }
  };

  useEffect(() => clearTimers, []);

  // Pengunjung baru dari landing page (berbahasa Indonesia) jangan disambut
  // bahasa Inggris. Hanya untuk peramban yang belum pernah memilih bahasa;
  // pilihan yang sudah tersimpan tidak diubah.
  useEffect(() => {
    try { if (!localStorage.getItem("bakeshop-lang")) setLang("id"); } catch { /* storage diblokir */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startPolling = (emailToCheck: string, pwToRetry: string) => {
    setPending(true);
    setErr("");
    pollRef.current = window.setInterval(async () => {
      try {
        const r = await authApi.deviceStatus(emailToCheck);
        const status = r.body?.status;
        if (status === "approved") {
          clearTimers();
          const result = await login(emailToCheck, pwToRetry);
          setPending(false);
          if (result === true) {
            const role = useAuthStore.getState().user?.role || "";
            if (redirectByRole(role)) return; // hard redirect ke /shop atau /shop/admin
            await hydrateStores();
          } else {
            setErr("Gagal login ulang setelah approval. Coba lagi.");
          }
        } else if (status === "rejected") {
          clearTimers();
          setPending(false);
          setErr("Device ditolak oleh owner.");
        }
      } catch { /* keep polling */ }
    }, POLL_INTERVAL_MS);

    timeoutRef.current = window.setTimeout(() => {
      clearTimers();
      setPending(false);
      setErr("Timeout menunggu approval. Coba login lagi atau minta owner cek WhatsApp.");
    }, POLL_TIMEOUT_MS);
  };

  const handleLogin = async () => {
    setLoading(true);
    setErr("");
    try {
      const result = await login(email, password);
      if (result === "inactive") setErr(t.accountInactive as string);
      else if (result === "pending") startPolling(email, password);
      else if (result === "rejected") setErr("Device ini ditolak. Hubungi owner.");
      else if (!result) setErr(t.invalidCred as string);
      else {
        // Role-based redirect (Bu Santi 21 Jul 2026). Customer role='user'
        // → storefront. Ecom admin → panel. POS staff → hydrate + normal.
        const role = useAuthStore.getState().user?.role || "";
        if (redirectByRole(role)) return;
        await hydrateStores();
      }
    } catch {
      setErr(t.invalidCred as string);
    } finally {
      setLoading(false);
    }
  };

  // Register customer — force role='user' di BE. Auto-login + redirect /shop.
  const handleRegister = async () => {
    setErr("");
    // Client-side validation.
    if (regName.trim().length < 3) { setErr("Nama minimal 3 karakter"); return; }
    if (!/^\S+@\S+\.\S+$/.test(regEmail)) { setErr("Email tidak valid"); return; }
    if (regPhone.trim().length < 8) { setErr("Nomor HP minimal 8 digit"); return; }
    if (regPassword.length < 6) { setErr("Password minimal 6 karakter"); return; }
    if (regPassword !== regConfirm) { setErr("Konfirmasi password tidak cocok"); return; }

    setLoading(true);
    try {
      const res = await authApi.registerCustomer({
        fullname: regName.trim(),
        email: regEmail.trim().toLowerCase(),
        phone: regPhone.trim(),
        password: regPassword,
      });
      const data = res.body as { access_token?: string } | undefined;
      if (!data?.access_token) throw new Error("Registrasi gagal");
      setToken(data.access_token);
      // Auto-redirect customer ke storefront setelah register.
      window.location.href = alamatKembali() || urlUtama("/shop/");
    } catch (e) {
      setErr((e instanceof Error && e.message) || "Registrasi gagal, coba lagi");
    } finally {
      setLoading(false);
    }
  };

  // Login Google (6 Des 2026). Akun baru otomatis dibuat sebagai customer;
  // akun karyawan ditolak backend dengan pesan "pakai kata sandi".
  const handleGoogle = async (credential: string) => {
    setProsesGoogle(true);
    setErr("");
    try {
      await loginGoogle(credential);
      const role = useAuthStore.getState().user?.role || "";
      if (redirectByRole(role)) return; // halaman pindah; biarkan pesan "Memproses"
      await hydrateStores();
      setProsesGoogle(false);
    } catch (e) {
      setErr((e instanceof Error && e.message) || (id ? "Login Google gagal. Coba lagi." : "Google sign-in failed. Try again."));
      setProsesGoogle(false);
    }
  };

  const handleCancelPending = () => {
    clearTimers();
    setPending(false);
    setErr("");
  };

  const gantiMode = (m: "login" | "register") => { setMode(m); setErr(""); };

  // ─── Kelas bersama ────────────────────────────────────────────────────
  const latar = th.dark ? th.bg : "bg-white";
  const teks = th.dark ? th.tx : "text-arang-900";
  const teksPelan = th.dark ? th.txm : "text-arang-700";
  const tautan = th.dark ? "text-santi-200 hover:text-white" : "text-santi-700 hover:text-santi-800";
  const garis = th.dark ? th.bdr : "border-garis";
  const kolom = th.dark
    ? th.inp
    : "bg-white border-arang-900/20 text-arang-900 placeholder:text-arang-500 hover:border-arang-900/35";
  const kelasKolom = `w-full h-11 px-3.5 text-sm rounded-md border transition-colors focus:outline-none focus:border-santi-600 focus:ring-2 focus:ring-santi-600/20 ${kolom}`;
  const kelasLabel = `block text-xs font-bold mb-1.5 ${teks}`;
  const tombolUtama = "w-full h-11 rounded-md bg-santi-600 hover:bg-santi-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-santi-600";
  const spinner = <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" aria-hidden />;

  return (
    <div className={`min-h-dvh lg:grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] ${latar}`}>
      {/* ─── Foto toko (desktop) ─────────────────────────────────────── */}
      <aside className="relative hidden lg:block overflow-hidden bg-arang-900" aria-hidden>
        <img src={FOTO_TOKO} alt="" className="absolute inset-0 w-full h-full object-cover object-[50%_30%]" />
        {/* Gradasi hanya di bawah, tempat tulisan, supaya fotonya tetap utuh. */}
        <div className="absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-arang-900/90 via-arang-900/55 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-10 xl:p-14 text-white max-w-[30rem]">
          <p className="flex items-center gap-3 text-xs font-bold uppercase tracking-[0.14em] text-white/80">
            <span className="h-px w-8 bg-white/70" />Toko Bahan Kue Santi
          </p>
          {/* Kalimat spanduk toko sendiri. */}
          <p className="mt-4 text-[1.75rem] leading-tight font-extrabold tracking-tight">
            Bahan kue terlengkap &amp; murah? Di sini aja.
          </p>
          <p className="mt-3 text-sm text-white/80 leading-relaxed">
            {id
              ? "Satu akun untuk belanja online di semua cabang."
              : "One account to shop online at every branch."}
          </p>
        </div>
      </aside>

      {/* ─── Form ────────────────────────────────────────────────────── */}
      <main className="min-h-dvh flex flex-col px-4 sm:px-8 py-4">
        <div className="flex items-center justify-between gap-3">
          <a href={urlUtama("/")} className={`inline-flex items-center gap-1.5 h-10 text-xs font-bold ${teksPelan} hover:opacity-80`}>
            <ArrowLeft size={14} aria-hidden /> {id ? "Beranda" : "Home"}
          </a>
          <div className="flex items-center gap-1.5">
            <button onClick={toggle} aria-label={th.dark ? "Mode terang" : "Mode gelap"}
              className={`w-10 h-10 rounded-md border inline-flex items-center justify-center ${garis} ${teksPelan}`}>
              {th.dark ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <button onClick={() => setLang(lang === "en" ? "id" : "en")}
              aria-label={id ? "Ganti bahasa ke English" : "Switch language to Indonesian"}
              className={`h-10 px-3 rounded-md border text-xs font-bold ${garis} ${teks}`}>
              {id ? "EN" : "ID"}
            </button>
          </div>
        </div>

        <div className="flex-1 flex items-center justify-center py-8">
          <div className="w-full max-w-[22rem]">
            <BakeryLogo size={40} />

            {pending ? (
              <div className="mt-8" role="status" aria-live="polite">
                <span className="inline-block w-9 h-9 border-4 border-santi-600 border-t-transparent rounded-full animate-spin" aria-hidden />
                <h1 className={`mt-5 text-xl font-extrabold tracking-tight ${teks}`}>Menunggu persetujuan owner</h1>
                <p className={`mt-2 text-sm leading-relaxed ${teksPelan}`}>
                  Device ini belum terdaftar. Owner akan menerima pesan WhatsApp untuk meng-approve. Mohon tunggu...
                </p>
                <button onClick={handleCancelPending} className={`mt-5 text-sm font-bold underline ${teksPelan}`}>
                  Batal
                </button>
              </div>
            ) : mode === "login" ? (
              <>
                <h1 className={`mt-7 text-[1.6rem] leading-tight font-extrabold tracking-tight ${teks}`}>
                  {id ? "Selamat datang" : "Welcome back"}
                </h1>
                <p className={`mt-1.5 text-sm leading-relaxed ${teksPelan}`}>
                  {id
                    ? "Masuk untuk belanja online, atau membuka kasir bagi karyawan toko."
                    : "Sign in to shop online, or to open the cashier if you work at the store."}
                </p>

                {err && <Galat pesan={err} />}

                <TombolGoogle onCredential={handleGoogle} gelap={th.dark} bahasa={id ? "id" : "en"}
                  labelAtau={id ? "atau pakai email" : "or use email"} />
                {prosesGoogle && <p role="status" className={`mt-3 text-xs text-center ${teksPelan}`}>{id ? "Memproses…" : "Working…"}</p>}

                {/* <form> supaya Enter mengirim + pengelola sandi mengenali
                    isiannya. noValidate: validasi tetap milik handleLogin. */}
                <form noValidate className="mt-6 flex flex-col gap-4"
                  onSubmit={e => { e.preventDefault(); if (!pending) handleLogin(); }}>
                  <div>
                    <label htmlFor="masuk-email" className={kelasLabel}>{t.email as string}</label>
                    <input id="masuk-email" value={email} onChange={e => setEmail(e.target.value)}
                      type="email" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false}
                      placeholder="nama@email.com" className={kelasKolom} />
                  </div>
                  <div>
                    <div className="flex items-baseline justify-between gap-3 mb-1.5">
                      <label htmlFor="masuk-sandi" className={`text-xs font-bold ${teks}`}>{t.password as string}</label>
                      <a href="/shop/lupa-password" className={`text-xs font-bold inline-flex items-center min-h-[44px] -my-3 ${tautan}`}>
                        {id ? "Lupa kata sandi?" : "Forgot password?"}
                      </a>
                    </div>
                    <KolomSandi id="masuk-sandi" value={password} onChange={setPassword} lihat={lihatSandi}
                      onLihat={() => setLihatSandi(v => !v)} autoComplete="current-password"
                      kelas={kelasKolom} warnaIkon={teksPelan} id_={id} />
                  </div>
                  <button type="submit" disabled={loading} className={`mt-1 ${tombolUtama}`}>
                    {loading ? spinner : <>{t.signIn as string} <ArrowRight size={16} aria-hidden /></>}
                  </button>
                </form>

                <p className={`mt-6 pt-6 border-t text-sm ${garis} ${teksPelan}`}>
                  {id ? "Belum punya akun?" : "No account yet?"}{" "}
                  <button onClick={() => gantiMode("register")} className={`font-bold min-h-[44px] -my-3 ${tautan}`}>
                    {id ? "Daftar sekarang" : "Create one"}
                  </button>
                </p>
              </>
            ) : (
              <>
                <h1 className={`mt-7 text-[1.6rem] leading-tight font-extrabold tracking-tight ${teks}`}>Daftar Akun Baru</h1>
                <p className={`mt-1.5 text-sm leading-relaxed ${teksPelan}`}>
                  Buat akun untuk belanja online. Setelah daftar akan otomatis masuk ke toko online.
                </p>

                {err && <Galat pesan={err} />}

                <TombolGoogle onCredential={handleGoogle} gelap={th.dark} bahasa={id ? "id" : "en"}
                  labelAtau={id ? "atau pakai email" : "or use email"} />
                {prosesGoogle && <p role="status" className={`mt-3 text-xs text-center ${teksPelan}`}>{id ? "Memproses…" : "Working…"}</p>}

                <form noValidate className="mt-6 flex flex-col gap-4"
                  onSubmit={e => { e.preventDefault(); handleRegister(); }}>
                  <div>
                    <label htmlFor="daftar-nama" className={kelasLabel}>Nama lengkap</label>
                    <input id="daftar-nama" value={regName} onChange={e => setRegName(e.target.value)}
                      autoComplete="name" className={kelasKolom} />
                  </div>
                  <div>
                    <label htmlFor="daftar-email" className={kelasLabel}>Email</label>
                    <input id="daftar-email" value={regEmail} onChange={e => setRegEmail(e.target.value)}
                      type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
                      placeholder="nama@email.com" className={kelasKolom} />
                  </div>
                  <div>
                    <label htmlFor="daftar-hp" className={kelasLabel}>No. HP</label>
                    <input id="daftar-hp" value={regPhone} onChange={e => setRegPhone(e.target.value)}
                      type="tel" inputMode="tel" autoComplete="tel" placeholder="08…" className={kelasKolom} />
                  </div>
                  <div>
                    <label htmlFor="daftar-sandi" className={kelasLabel}>Kata sandi <span className={`font-normal ${teksPelan}`}>(min. 6 karakter)</span></label>
                    <KolomSandi id="daftar-sandi" value={regPassword} onChange={setRegPassword} lihat={lihatSandi}
                      onLihat={() => setLihatSandi(v => !v)} autoComplete="new-password"
                      kelas={kelasKolom} warnaIkon={teksPelan} id_={id} />
                  </div>
                  <div>
                    <label htmlFor="daftar-ulang" className={kelasLabel}>Ulangi kata sandi</label>
                    <input id="daftar-ulang" value={regConfirm} onChange={e => setRegConfirm(e.target.value)}
                      type={lihatSandi ? "text" : "password"} autoComplete="new-password" className={kelasKolom} />
                  </div>
                  <button type="submit" disabled={loading} className={`mt-1 ${tombolUtama}`}>
                    {loading ? spinner : "Daftar & Belanja"}
                  </button>
                </form>

                <p className={`mt-6 pt-6 border-t text-sm ${garis} ${teksPelan}`}>
                  Sudah punya akun?{" "}
                  <button onClick={() => gantiMode("login")} className={`font-bold min-h-[44px] -my-3 ${tautan}`}>Masuk</button>
                </p>
              </>
            )}
          </div>
        </div>

        <p className={`text-xs text-center lg:text-left ${teksPelan}`}>© {new Date().getFullYear()} Toko Bahan Kue Santi</p>
      </main>
    </div>
  );
}

function Galat({ pesan }: { pesan: string }) {
  return (
    <p role="alert" className="mt-5 flex items-start gap-2 rounded-md border border-[#BE123C]/30 bg-[#FCE4EC] px-3 py-2.5 text-xs font-semibold text-[#9F1239]">
      <AlertCircle size={15} className="shrink-0 mt-px" aria-hidden /> {pesan}
    </p>
  );
}

function KolomSandi({ id, value, onChange, lihat, onLihat, autoComplete, kelas, warnaIkon, id_ }: {
  id: string; value: string; onChange: (v: string) => void; lihat: boolean; onLihat: () => void;
  autoComplete: string; kelas: string; warnaIkon: string; id_: boolean;
}) {
  return (
    <div className="relative">
      <input id={id} value={value} onChange={e => onChange(e.target.value)}
        type={lihat ? "text" : "password"} autoComplete={autoComplete} className={`${kelas} pr-11`} />
      <button type="button" onClick={onLihat}
        aria-label={lihat ? (id_ ? "Sembunyikan kata sandi" : "Hide password") : (id_ ? "Tampilkan kata sandi" : "Show password")}
        aria-pressed={lihat}
        className={`absolute right-0 top-0 h-11 w-11 inline-flex items-center justify-center ${warnaIkon} hover:opacity-80`}>
        {lihat ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
      </button>
    </div>
  );
}
