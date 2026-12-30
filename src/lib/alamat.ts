// Alamat lintas domain + sesi bersama (2 Des 2026, multi-cabang).
//
//   tbksanti.id/            landing page customer
//   tbksanti.id/masuk       SATU halaman login untuk semua role
//   tbksanti.id/shop        toko online (sampai Tahap 3)
//   <cabang>.tbksanti.id/kasir   POS cabang itu
//
// Token login dan ID perangkat disimpan di cookie ber-Domain=.tbksanti.id,
// jadi login di tbksanti.id/masuk langsung berlaku di bekasi.tbksanti.id/kasir.
// localStorage tidak bisa: isinya terpisah per alamat.
//
// SALINAN berkas ini ada di bakeshop-ecom/src/lib/alamat.ts. Keduanya harus
// sama: kalau nama cookie atau domainnya beda, login di satu aplikasi tidak
// terbaca aplikasi lainnya.

/** Domain utama yang dikenal. `.localhost` untuk uji lokal (selalu ke mesin sendiri). */
const DOMAIN_UTAMA = ["tbksanti.id", "tbksanti.localhost"];

/**
 * Cabang yang dituju setelah login, sampai Tahap 2 memberi tiap user
 * `branch_id`. Sekarang hanya Bekasi yang punya kasir.
 */
export const CABANG_BAWAAN = "bekasi";

/** "tbksanti.id" kalau host ini domain utama atau subdomainnya, selain itu null. */
export function domainUtama(): string | null {
  const h = window.location.hostname;
  for (const d of DOMAIN_UTAMA) {
    if (h === d || h.endsWith("." + d)) return d;
  }
  return null;
}

/** Sedang di tbksanti.id persis (bukan subdomain cabang). */
export function diDomainUtama(): boolean {
  const d = domainUtama();
  const h = window.location.hostname;
  // www.tbksanti.id = domain utama juga (nginx menyajikan landing untuknya).
  // Dulu dianggap cabang bernama "www", jadi /masuk di sana menampilkan
  // "Tidak ada kasir di alamat ini" alih-alih halaman login.
  return d !== null && (h === d || h === "www." + d);
}

/** "bekasi" untuk bekasi.tbksanti.id, null untuk domain utama / localhost. */
export function cabangDariHost(): string | null {
  const d = domainUtama();
  const h = window.location.hostname;
  if (!d || h === d) return null;
  const sub = h.slice(0, -(d.length + 1));
  return sub.includes(".") || sub === "www" ? null : sub;
}

function asal(host: string): string {
  const port = window.location.port ? ":" + window.location.port : "";
  return `${window.location.protocol}//${host}${port}`;
}

/** URL di domain utama. Di localhost/IP (tanpa domain utama) jatuh ke jalur relatif. */
export function urlUtama(path: string): string {
  const d = domainUtama();
  return d ? asal(d) + path : path;
}

/**
 * URL toko online cabang (Tahap 3): <slug>.tbksanti.id/shop/. Di
 * localhost/IP jatuh ke /shop/ di alamat yang sama.
 */
export function urlTokoCabang(cabang: string): string {
  const d = domainUtama();
  return d ? asal(`${cabang}.${d}`) + "/shop/" : "/shop/";
}

/**
 * URL panel toko online cabang (26 Des 2026: toko online per cabang):
 * <slug>.tbksanti.id/shop/admin. Di localhost/IP jatuh ke alamat yang sama.
 */
export function urlPanelCabang(cabang: string, path: string = "/shop/admin"): string {
  const d = domainUtama();
  return d ? asal(`${cabang}.${d}`) + path : path;
}

/** URL POS cabang. Di localhost/IP jatuh ke /kasir/ di alamat yang sama. */
export function urlKasir(cabang: string = CABANG_BAWAAN): string {
  const d = domainUtama();
  return d ? asal(`${cabang}.${d}`) + "/kasir/" : "/kasir/";
}

/**
 * Halaman login dengan alamat kembali (Tahap 3). Customer yang membuka
 * bekasi.tbksanti.id/shop tanpa login dikirim ke tbksanti.id/masuk, lalu
 * dikembalikan ke toko yang tadi dibukanya, bukan ke domain utama.
 */
export function urlMasuk(kembali: string = window.location.href): string {
  return urlUtama("/masuk?kembali=" + encodeURIComponent(kembali));
}

/**
 * Alamat kembali dari ?kembali=, HANYA kalau masih di keluarga domain kita.
 * Tanpa pemeriksaan ini halaman login bisa dipakai untuk melempar orang ke
 * situs lain setelah login (open redirect).
 */
export function alamatKembali(): string | null {
  const v = new URLSearchParams(window.location.search).get("kembali");
  if (!v) return null;
  try {
    const u = new URL(v, window.location.origin);
    const d = domainUtama();
    const sah = d ? (u.hostname === d || u.hostname.endsWith("." + d)) : u.origin === window.location.origin;
    // Di domain sungguhan hanya https: alamat http membuat token (cookie
    // tanpa Secure di sana) terkirim tanpa enkripsi. http hanya untuk uji
    // lokal di *.localhost.
    const protokolSah = u.protocol === "https:" || (u.protocol === "http:" && (!d || d.endsWith(".localhost")));
    return sah && protokolSah ? u.toString() : null;
  } catch {
    return null;
  }
}

// ─── Cookie bersama ──────────────────────────────────────────────────────

export function bacaCookie(nama: string): string | null {
  const awalan = nama + "=";
  for (const bagian of document.cookie.split("; ")) {
    if (bagian.startsWith(awalan)) return decodeURIComponent(bagian.slice(awalan.length));
  }
  return null;
}

/** null = hapus. Berlaku 1 tahun, sama dengan masa berlaku token. */
export function tulisCookie(nama: string, nilai: string | null) {
  const d = domainUtama();
  const atribut = [
    `${nama}=${nilai ? encodeURIComponent(nilai) : ""}`,
    "Path=/",
    "SameSite=Lax",
    `Max-Age=${nilai ? 31536000 : 0}`,
  ];
  if (d) atribut.push(`Domain=.${d}`);
  if (window.location.protocol === "https:") atribut.push("Secure");
  document.cookie = atribut.join("; ");
}

/**
 * Baca dari cookie bersama; kalau belum ada tapi localStorage alamat ini
 * punya nilai lama, pindahkan. Pemindahan inilah yang membuat perangkat
 * kasir yang sudah disetujui di tbksanti.id TIDAK perlu disetujui ulang
 * saat POS pindah ke bekasi.tbksanti.id/kasir: ID perangkatnya ikut.
 */
/**
 * Penanda bahwa sesi bersama sudah pernah ada di peramban ini. Tanpa ini,
 * logout bisa dibatalkan: token lama masih tersimpan di localStorage
 * ALAMAT LAIN (mis. kasir.tbksanti.id yang belum pernah dibuka sejak
 * deploy), dan membuka alamat itu memindahkannya kembali ke cookie, jadi
 * orang yang sudah keluar mendadak masuk lagi. Sekali penanda ada, token
 * di localStorage hanya dihapus, tidak pernah dipindah.
 */
const PENANDA_SESI = "tbk_sesi_pindah";

export function bacaBersama(nama: string, kunciLama: string, hapusLama: boolean): string | null {
  const c = bacaCookie(nama);
  if (c) {
    if (hapusLama && !bacaCookie(PENANDA_SESI)) tulisCookie(PENANDA_SESI, "1");
    return c;
  }
  try {
    const lama = localStorage.getItem(kunciLama);
    if (hapusLama && bacaCookie(PENANDA_SESI)) {
      // Cookie kosong padahal sesi bersama pernah ada = sudah logout.
      if (lama) localStorage.removeItem(kunciLama);
      return null;
    }
    if (lama) {
      tulisCookie(nama, lama);
      // Token lama WAJIB dihapus setelah dipindah: kalau tidak, logout
      // (yang menghapus cookie) akan dibatalkan oleh pemindahan berikutnya
      // dan orang tidak pernah bisa keluar.
      if (hapusLama) {
        localStorage.removeItem(kunciLama);
        tulisCookie(PENANDA_SESI, "1");
      }
      return lama;
    }
  } catch { /* localStorage tidak tersedia */ }
  return null;
}

// ─── Arah setelah login ──────────────────────────────────────────────────

/**
 * Satu halaman login untuk semua role (tbksanti.id/masuk). Setelah login:
 *   customer (user)        → toko online
 *   admin toko online      → panel toko online
 *   superadmin/admin/kasir → POS cabangnya (sampai Tahap 2: Bekasi)
 *
 * Mengembalikan true kalau halaman sedang dialihkan; pemanggil berhenti.
 * Karyawan yang SUDAH di alamat cabang tidak dialihkan ke mana-mana.
 */
export function arahkanSesuaiRole(role: string, cabang?: string): boolean {
  if (role === "user") {
    // Kembali ke toko yang tadi dibuka (alamat cabang), kalau ada.
    window.location.href = alamatKembali() || urlUtama("/shop/");
    return true;
  }
  // Admin toko online mengelola toko cabangnya, jadi panelnya dibuka di
  // alamat cabang itu (toko online per cabang, 26 Des 2026). Pengelola
  // semua toko masuk lewat domain utama (cabang bawaan) lalu pindah cabang.
  if (role === "ecom_admin" && cabang) {
    window.location.href = urlPanelCabang(cabang);
    return true;
  }
  if (role === "ecom_admin" || role === "ecom_superadmin") {
    window.location.href = urlUtama("/shop/admin");
    return true;
  }
  // Karyawan ke kasir cabangnya sendiri; superadmin (tanpa cabang) ke
  // cabang bawaan, lalu bisa pindah lewat alamat.
  if (diDomainUtama()) {
    window.location.href = urlKasir(cabang || CABANG_BAWAAN);
    return true;
  }
  return false;
}
