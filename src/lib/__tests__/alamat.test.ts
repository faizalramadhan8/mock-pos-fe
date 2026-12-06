import { describe, it, expect, beforeEach } from "vitest";
import { bacaBersama, bacaCookie, tulisCookie } from "@/lib/alamat";

function bersihkan() {
  for (const n of ["tbk_token", "tbk_sesi_pindah"]) tulisCookie(n, null);
  localStorage.clear();
}

describe("bacaBersama — token login lintas alamat", () => {
  beforeEach(bersihkan);

  it("memindahkan token lama dari localStorage ke cookie", () => {
    localStorage.setItem("bakeshop-token", "lama");
    expect(bacaBersama("tbk_token", "bakeshop-token", true)).toBe("lama");
    expect(bacaCookie("tbk_token")).toBe("lama");
    expect(localStorage.getItem("bakeshop-token")).toBeNull();
  });

  it("logout tidak dibatalkan oleh token lama di alamat lain", () => {
    localStorage.setItem("bakeshop-token", "lama");
    bacaBersama("tbk_token", "bakeshop-token", true);
    tulisCookie("tbk_token", null); // logout
    // Alamat lain yang masih menyimpan token lama di localStorage-nya.
    localStorage.setItem("bakeshop-token", "lama-di-alamat-lain");
    expect(bacaBersama("tbk_token", "bakeshop-token", true)).toBeNull();
    expect(bacaCookie("tbk_token")).toBeNull();
    expect(localStorage.getItem("bakeshop-token")).toBeNull();
  });

  it("ID perangkat tetap dipindah walau penanda sesi ada", () => {
    tulisCookie("tbk_sesi_pindah", "1");
    localStorage.setItem("bakeshop-device-id", "perangkat-1");
    expect(bacaBersama("tbk_device", "bakeshop-device-id", false)).toBe("perangkat-1");
    tulisCookie("tbk_device", null);
  });
});
