import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { useAuthStore, useLangStore, hydrateStores } from "@/stores";
import { getToken, api } from "@/api/client";
import { BakeryLogo } from "@/components/icons";
import { PemilihCabang } from "@/components/PemilihCabang";
import { arahkanSesuaiRole, cabangDariHost, urlKasir, urlUtama } from "@/lib/alamat";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { ROLE_PERMISSIONS } from "@/constants";
import { useThemeClasses } from "@/hooks/useThemeClasses";
import type { PageId } from "@/types";
import { Toaster } from "react-hot-toast";
import { NotificationBell } from "@/components/NotificationBell";
import { TombolPesananOnline } from "@/components/TombolPesananOnline";
import {
  Home, ShoppingBag, Package, FileText, Settings, BarChart3, Wallet, Lock, Globe,
} from "lucide-react";

// Code-split pages
const LoginPage = lazy(() => import("@/pages/LoginPage").then(m => ({ default: m.LoginPage })));
const DashboardPage = lazy(() => import("@/pages/DashboardPage").then(m => ({ default: m.DashboardPage })));
const POSPage = lazy(() => import("@/pages/POSPage").then(m => ({ default: m.POSPage })));
const InventoryPage = lazy(() => import("@/pages/InventoryPage").then(m => ({ default: m.InventoryPage })));
const OrdersPage = lazy(() => import("@/pages/OrdersPage").then(m => ({ default: m.OrdersPage })));
const ReportsPage = lazy(() => import("@/pages/ReportsPage").then(m => ({ default: m.ReportsPage })));
const ExpensesPage = lazy(() => import("@/pages/ExpensesPage").then(m => ({ default: m.ExpensesPage })));
const FinancePage = lazy(() => import("@/pages/FinancePage").then(m => ({ default: m.FinancePage })));
const SettingsPage = lazy(() => import("@/pages/SettingsPage").then(m => ({ default: m.SettingsPage })));
const OnlineOrdersPage = lazy(() => import("@/pages/OnlineOrdersPage").then(m => ({ default: m.OnlineOrdersPage })));
const DeviceApprovalPage = lazy(() => import("@/pages/DeviceApprovalPage").then(m => ({ default: m.DeviceApprovalPage })));

const NAV_ICONS: Record<PageId, React.ReactNode> = {
  dashboard: <Home size={26} />,
  pos: <ShoppingBag size={26} />,
  inventory: <Package size={26} />,
  orders: <FileText size={26} />,
  reports: <BarChart3 size={26} />,
  expenses: <Wallet size={26} />,
  // "finance" tidak muncul di bottom nav — akses via header icon (superadmin
  // only). Entry tetap ada supaya Record<PageId, ...> exhaustive.
  finance: <Lock size={26} />,
  settings: <Settings size={26} />,
  // Pesanan Online — header icon, bukan bottom nav.
  online: <Globe size={26} />,
};

// Tautan dari notifikasi push: /kasir/?buka=online&pesanan=<id>. Dibaca
// sekali saat aplikasi dibuka, lalu dibuang dari alamat supaya muat ulang
// tidak membuka pesanan yang sama lagi.
function bacaTautanBuka(): { halaman: PageId | null; pesanan: string | null } {
  if (typeof window === "undefined") return { halaman: null, pesanan: null };
  const q = new URLSearchParams(window.location.search);
  if (q.get("buka") !== "online") return { halaman: null, pesanan: null };
  const pesanan = q.get("pesanan");
  q.delete("buka"); q.delete("pesanan");
  const sisa = q.toString();
  window.history.replaceState(null, "", window.location.pathname + (sisa ? `?${sisa}` : "") + window.location.hash);
  return { halaman: "online", pesanan };
}

function PageLoader() {
  const th = useThemeClasses();
  return (
    <div className={`flex items-center justify-center py-20 ${th.txf}`}>
      <div className="w-6 h-6 border-2 border-current border-t-transparent rounded-full animate-spin" />
    </div>
  );
}

export default function App() {
  const th = useThemeClasses();
  const { t, lang } = useLangStore();
  const { user, defaultPage } = useAuthStore();
  const [tautan] = useState(bacaTautanBuka);
  const [page, setPage] = useState<PageId>(tautan.halaman ?? "pos");
  const [bukaPesanan, setBukaPesanan] = useState<string | null>(tautan.pesanan);
  const selesaiBuka = useCallback(() => setBukaPesanan(null), []);
  const [initializing, setInitializing] = useState(true);
  // Alamat cabang yang tidak punya kasir (tidak dikenal, atau cabang online
  // saja). Diisi setelah data cabang dimuat.
  const [cabangTanpaKasir, setCabangTanpaKasir] = useState<string | null>(null);

  // Standalone routes for device approval links (sent via WhatsApp to owners).
  // Short-circuit before the normal auth/session flow — no login required,
  // the token in the URL is the authn.
  // POS berjalan di bawah /kasir sejak 2 Des 2026, jadi awalannya dibuang
  // dulu: tautan persetujuan sekarang /kasir/approve.
  const path = typeof window !== "undefined"
    ? window.location.pathname.replace(/^\/kasir(?=\/|$)/, "") || "/"
    : "/";
  if (path === "/approve" || path === "/reject") {
    return (
      <ErrorBoundary>
        <Suspense fallback={<PageLoader />}>
          <DeviceApprovalPage kind={path === "/approve" ? "approve" : "reject"} />
        </Suspense>
      </ErrorBoundary>
    );
  }

  useEffect(() => {
    (async () => {
      // Alamat cabang tanpa kasir (mis. cilangkap.tbksanti.id/kasir, cabang
      // online saja) tidak boleh menampilkan POS. Sampai Tahap 2 semua
      // alamat cabang membaca data yang sama, jadi tanpa penjagaan ini
      // cabang mana pun akan menampilkan kasir Bekasi.
      const cabang = cabangDariHost();
      if (cabang) {
        try {
          const res = await api.get<{ slug: string; type: string }[]>("/branches/public");
          const b = (res.body || []).find(x => x.slug === cabang);
          if (!b || b.type === "online") {
            setCabangTanpaKasir(cabang);
            setInitializing(false);
            return;
          }
        } catch { /* gagal memuat: jangan kunci kasir hanya karena itu */ }
      }
      if (getToken()) {
        const valid = await useAuthStore.getState().checkSession();
        if (valid) {
          // Role-based redirect: customer ke toko online, admin toko online
          // ke panelnya, karyawan di domain utama ke POS cabangnya.
          const u = useAuthStore.getState().user;
          if (arahkanSesuaiRole(u?.role || "", u?.branchSlug)) return;
          await hydrateStores();
        }
      }
      setInitializing(false);
    })();
  }, []);

  const perms = user ? (ROLE_PERMISSIONS[user.role] || []) : [];
  // Bottom nav: top-level ops (Beranda/Kasir/Stok/Pesanan/Laporan/Pengeluaran).
  // Settings = utility/secondary nav → diakses via gear icon di header.
  // Mengikuti nav-hierarchy rule (Material): bottom nav untuk primary ops
  // sehari-hari (catat penjualan, stok, pesanan, laporan, pengeluaran),
  // secondary actions (config, profile) di header.
  const navItems = (["dashboard", "pos", "inventory", "orders", "reports", "expenses"] as PageId[]).filter(p => perms.includes(p));
  const canSeeSettings = perms.includes("settings");
  // Keuangan (Arus Kas + Laba Rugi) — header icon, superadmin only.
  // 8 Sep 2026 per Bu Santi: "selain saya tidak ada yang bisa lihat, termasuk
  // Pak Komar". Icon-nya sekalian hidden supaya admin tidak penasaran.
  const canSeeFinance = perms.includes("finance");
  const canSeeOnline = perms.includes("online");
  const currentPage = user ? (perms.includes(page) ? page : defaultPage()) : null;

  // Dynamic page title
  useEffect(() => {
    // Halaman login juga dipakai customer toko online (tbksanti.id/masuk),
    // jadi judulnya tanpa "POS".
    if (!currentPage) { document.title = `${t.signIn} — Toko Bahan Kue Santi`; return; }
    const pageName = t[currentPage as keyof typeof t] as string || t.appName;
    document.title = `${pageName} — Toko Bahan Kue Santi POS`;
  }, [currentPage, t]);

  // Keyboard nav for bottom nav (Arrow Left/Right cycles tabs)
  const handleNavKeyDown = useCallback((e: React.KeyboardEvent, idx: number) => {
    let next = -1;
    if (e.key === "ArrowRight") next = (idx + 1) % navItems.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + navItems.length) % navItems.length;
    if (next >= 0) {
      e.preventDefault();
      setPage(navItems[next]);
      (e.currentTarget.parentElement?.children[next] as HTMLElement)?.focus();
    }
  }, [navItems, setPage]);

  const renderPage = () => {
    switch (currentPage) {
      case "dashboard": return <DashboardPage onNavigate={setPage} />;
      case "pos": return <POSPage />;
      case "inventory": return <InventoryPage />;
      case "orders": return <OrdersPage />;
      case "reports": return <ReportsPage />;
      case "expenses": return <ExpensesPage />;
      case "finance": return <FinancePage />;
      case "settings": return <SettingsPage />;
      case "online": return <OnlineOrdersPage bukaId={bukaPesanan} onBukaSelesai={selesaiBuka} />;
      default: return <DashboardPage />;
    }
  };

  // Karyawan di alamat cabang yang bukan cabangnya (satu cabang per
  // karyawan). Superadmin boleh di cabang mana pun. Sampai Tahap 2b ini
  // penjagaan tampilan; datanya sendiri masih per `location`.
  const cabangHost = cabangDariHost();
  if (user && cabangHost && user.role !== "superadmin" && user.branchSlug && user.branchSlug !== cabangHost) return (
    <div className={`min-h-dvh flex items-center justify-center p-6 ${th.bg}`}>
      <div className={`max-w-sm w-full rounded-3xl border p-6 text-center ${th.card} ${th.bdr}`}>
        <p className={`text-lg font-black ${th.tx}`}>Akun ini untuk cabang {user.branchName || user.branchSlug}</p>
        <p className={`text-sm mt-2 ${th.txm}`}>
          Kamu sedang membuka kasir cabang “{cabangHost}”. Setiap karyawan hanya bekerja di satu cabang.
        </p>
        <a href={urlKasir(user.branchSlug)} className="mt-5 inline-flex min-h-[48px] px-5 items-center justify-center rounded-2xl text-white font-bold bg-gradient-to-r from-cherry-400 to-cherry-500">
          Buka kasir {user.branchName || user.branchSlug}
        </a>
      </div>
    </div>
  );

  if (cabangTanpaKasir) return (
    <div className={`min-h-dvh flex items-center justify-center p-6 ${th.bg}`}>
      <div className={`max-w-sm w-full rounded-3xl border p-6 text-center ${th.card} ${th.bdr}`}>
        <p className={`text-lg font-black ${th.tx}`}>Tidak ada kasir di alamat ini</p>
        <p className={`text-sm mt-2 ${th.txm}`}>
          Cabang “{cabangTanpaKasir}” tidak punya kasir, atau alamatnya salah ketik.
        </p>
        <a href={urlKasir()} className="mt-5 inline-flex min-h-[48px] px-5 items-center justify-center rounded-2xl text-white font-bold bg-gradient-to-r from-cherry-400 to-cherry-500">
          Buka kasir Bekasi
        </a>
      </div>
    </div>
  );

  if (initializing) return (
    <div className={`min-h-screen flex items-center justify-center ${th.bg}`}>
      <div className="flex flex-col items-center gap-4">
        <BakeryLogo size={56} />
        <div className="w-6 h-6 border-2 border-cherry-500 border-t-transparent rounded-full animate-spin" />
      </div>
    </div>
  );

  if (!user) return (
    <>
      <ErrorBoundary>
        <Suspense fallback={<PageLoader />}><LoginPage /></Suspense>
      </ErrorBoundary>
      <Toaster position="top-center" toastOptions={{ className: "!rounded-2xl !text-sm !font-semibold", duration: 2500 }} />
    </>
  );

  return (
    <div className={`min-h-screen ${th.bg}`}>
      {/* Header — max-width matches main so the logo/title line up with page
          content on wide screens, not floating at the extreme left edge. */}
      <header className={`fixed top-0 left-0 right-0 z-40 h-[72px] border-b backdrop-blur-xl ${th.dark ? "bg-shade-card/85" : "bg-white/90"} ${th.bdr}`}>
        <div className="h-full flex items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <BakeryLogo size={44} />
            <div className="min-w-0">
              <p className={`font-display text-lg font-black leading-tight tracking-tight truncate ${th.tx}`} style={{ fontVariationSettings: '"wght" 800' }}>
                {t[currentPage as keyof typeof t] as string || t.appName}
              </p>
              {/* Cabang SELALU terlihat: nama + peran yang dipotong, cabangnya
                  tidak. Dulu satu baris truncate, jadi di HP 360px cabang dan
                  pemilih cabang superadmin hilang ke luar layar, dan superadmin
                  tidak tahu sedang mengubah data cabang mana. */}
              <div className={`flex items-center min-w-0 text-sm ${th.txm}`}>
                <span className="truncate">
                  {user.name}<span className="hidden sm:inline"> · {(t.roles as Record<string, string>)[user.role]}</span>
                </span>
                <span className="shrink-0 whitespace-nowrap"><PemilihCabang /></span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {canSeeOnline && (
              <TombolPesananOnline aktif={currentPage === "online"} onClick={() => setPage("online")} segarkan={currentPage} />
            )}
            <NotificationBell />
            {/* Keuangan (Arus Kas + Laba Rugi) — superadmin only, 8 Sep 2026.
                Icon Wallet + gembok kecil sebagai signal "rahasia". Hidden
                total untuk admin/staff/kasir — bukan cuma disabled, supaya
                tidak memancing pertanyaan "itu menu apa Bu?". */}
            {canSeeFinance && (
              <button
                onClick={() => setPage("finance")}
                aria-label={lang === "id" ? "Keuangan (rahasia)" : "Finance (confidential)"}
                aria-current={currentPage === "finance" ? "page" : undefined}
                title={lang === "id" ? "Keuangan — Arus Kas & Laba Rugi (hanya Owner)" : "Finance — Cash Flow & P/L (Owner only)"}
                className={`relative min-w-[44px] min-h-[44px] rounded-2xl flex items-center justify-center transition-all ${
                  currentPage === "finance" ? `${th.accBg} ${th.acc}` : th.txm
                }`}>
                <Wallet size={22} />
                <Lock
                  size={10}
                  className={`absolute bottom-1.5 right-1.5 ${currentPage === "finance" ? th.acc : th.txf}`}
                  aria-hidden
                />
              </button>
            )}
            {/* Ecom Admin button — superadmin only (Bu Santi 21 Jul 2026).
                Quick-jump ke panel ecom tanpa harus login ulang (JWT shared). */}
            {user.role === "superadmin" && (
              <button
                onClick={() => { window.location.href = urlUtama("/shop/admin"); }}
                aria-label="Ecom Admin"
                title="Buka Ecom Admin Panel"
                className={`min-w-[44px] min-h-[44px] rounded-2xl flex items-center justify-center transition-all ${th.txm} hover:${th.acc}`}>
                <ShoppingBag size={22} />
              </button>
            )}
            {canSeeSettings && (
              <button
                onClick={() => setPage("settings")}
                aria-label={t.settings as string}
                aria-current={currentPage === "settings" ? "page" : undefined}
                title={t.settings as string}
                className={`min-w-[44px] min-h-[44px] rounded-2xl flex items-center justify-center transition-all ${
                  currentPage === "settings" ? `${th.accBg} ${th.acc}` : th.txm
                }`}>
                <Settings size={22} />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Content — full-width per owner request: maksimalkan ruang horizontal
          di tablet/desktop, padding sisi 16-24px supaya tidak menempel ke
          edge layar. Sebelumnya max-w-4xl (1280px) → ada empty space
          mencolok di kiri/kanan saat tablet ≥1280px. */}
      <main className="pt-[84px] pb-28 px-4 sm:px-6">
        <ErrorBoundary onReset={() => setPage("dashboard")}>
          <Suspense fallback={<PageLoader />}>
            <div key={currentPage} className="animate-page-enter">
              {renderPage()}
            </div>
          </Suspense>
        </ErrorBoundary>
      </main>

      {/* Bottom Nav — active tab now has a bottom-aligned pink indicator bar
          plus a subtle scale bounce, so location is spatially obvious even
          with glance-and-tap usage. */}
      <nav aria-label="Main navigation" className={`fixed bottom-0 left-0 right-0 z-40 border-t backdrop-blur-xl pb-safe ${th.dark ? "bg-shade-card/92" : "bg-white/95"} ${th.bdr}`}>
        <div role="tablist" className="flex items-center justify-around max-w-md mx-auto h-20">
          {navItems.map((id, idx) => {
            const active = currentPage === id;
            return (
              <button key={id} role="tab" aria-selected={active} tabIndex={active ? 0 : -1}
                onClick={() => setPage(id)} onKeyDown={(e) => handleNavKeyDown(e, idx)}
                className={`relative flex flex-col items-center gap-1 py-2 px-3 rounded-2xl transition-all ${active ? th.acc : th.txf}`}>
                <div className={`p-2 rounded-2xl transition-all ${active ? `${th.accBg} scale-110` : ""}`}>
                  {NAV_ICONS[id]}
                </div>
                <span className={`text-xs font-semibold transition-all ${active ? "font-black" : ""}`}>
                  {t[id as keyof typeof t] as string}
                </span>
                {active && (
                  <span
                    aria-hidden
                    className="absolute -top-px left-1/2 -translate-x-1/2 h-[3px] w-10 rounded-full bg-gradient-to-r from-cherry-300 to-cherry-500"
                  />
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Toast notifications */}
      <Toaster position="top-center" toastOptions={{
        className: "!rounded-2xl !text-sm !font-semibold",
        duration: 2500,
      }} />
    </div>
  );
}
