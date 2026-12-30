import { create } from "zustand";
import { persist } from "zustand/middleware";
import toast from "react-hot-toast";
import type { User, Product, CartItem, Order, OrderItem, StockMovement, StockBatch, Category, Supplier, BankAccount, Member, Refund, RefundItem, CashSession, AuditEntry, PaymentMethod, PaymentStatus, DiscountType, UnitType, Lang, PageId, AuditAction, PurchaseInvoice, PurchaseInvoiceItem, RedeemableItem, PriceTierTarget, MemberClass } from "@/types";
import { translations } from "@/i18n";
import { ROLE_PERMISSIONS } from "@/constants";
import { genId, tierBerlaku, tierTerbaik } from "@/utils";
import { authApi, userApi, productApi, categoryApi, supplierApi, orderApi, refundApi, movementApi, batchApi, memberApi, cashSessionApi, auditApi, settingsApi, purchaseInvoiceApi, expenseApi, redeemableApi } from "@/api";
import type { CreatePurchaseInvoiceBody, PurchaseInvoiceRes, PurchaseInvoiceItemRes, ExpenseRes, ExpenseCategoryRes, CreateExpenseBody } from "@/api";
import { setToken, getToken } from "@/api/client";
import { pasangBrand } from "@/lib/brandTheme";

// ─── Mappers (BE → FE) ───
const mapUser = (u: any): User => ({
  id: u.id, name: u.fullname || u.full_name || '', email: u.email, password: '',
  role: u.role, initials: u.initials || '', nik: u.nik, phone: u.phone,
  dateOfBirth: u.date_of_birth, isActive: u.is_active !== false,
  branchId: u.branch_id || undefined, branchSlug: u.branch_slug || undefined,
  branchName: u.branch_name || undefined,
});

const mapPriceTier = (t: any) => ({
  id: t.id,
  productId: t.product_id,
  minQty: t.min_qty,
  price: t.price,
  // JANGAN menerjemahkan 'all_members' jadi 'all_customers' di sini.
  // Dulu ada terjemahan seperti itu sebagai sisa rename 20 Jun 2026; sejak
  // 30 Okt 2026 'all_members' adalah target yang SAH dan berbeda artinya —
  // menerjemahkannya berarti harga khusus member bocor ke walk-in, diam-diam.
  target: (t.target_type || 'all_customers') as PriceTierTarget,
  members: Array.isArray(t.members)
    ? t.members.map((m: any) => ({ id: m.id, name: m.name, phone: m.phone }))
    : [],
  note: t.note || undefined,
  startsAt: t.starts_at || undefined,
  expiresAt: t.expires_at || undefined,
  createdAt: t.created_at,
});

const mapProduct = (p: any): Product => ({
  id: p.id, sku: p.sku, barcode: p.barcode || '', name: p.name, nameId: p.name_id || '',
  category: p.category_id,
  supplierId: p.supplier_id || undefined,
  purchasePrice: p.purchase_price, sellingPrice: p.selling_price,
  memberPrice: typeof p.member_price === 'number' ? p.member_price : undefined,
  qtyPerBox: p.qty_per_box || 1, stock: p.stock, location: p.location ?? "store", unit: p.unit,
  image: p.image || '', minStock: p.min_stock || 0, isActive: p.is_active !== false,
  isRedeemable: !!p.is_redeemable,
  priceTiers: Array.isArray(p.price_tiers) ? p.price_tiers.map(mapPriceTier) : [],
  createdAt: p.created_at,
});

const mapCategory = (c: any): Category => ({
  id: c.id, name: c.name, nameId: c.name_id || '', icon: c.icon || '', color: c.color || '',
});

const mapSupplier = (s: any): Supplier => ({
  id: s.id, name: s.name, phone: s.phone || '', email: s.email || '',
  address: s.address || '', createdAt: s.created_at,
});

const mapOrderItem = (i: any): OrderItem => ({
  productId: i.product_id, name: i.name, quantity: i.quantity,
  unitType: i.unit_type || 'individual', unitPrice: i.unit_price,
  purchasePrice: typeof i.purchase_price === 'number' ? i.purchase_price : undefined,
  regularPrice: typeof i.regular_price === 'number' ? i.regular_price : undefined,
  discountType: i.discount_type, discountValue: i.discount_value,
  discountAmount: i.discount_amount,
  redeemedWithPoints: !!i.redeemed_with_points,
  priceSource: i.price_source || undefined,
  tierId: i.tier_id || undefined,
  paketCount: typeof i.paket_count === 'number' ? i.paket_count : undefined,
  extraCount: typeof i.extra_count === 'number' ? i.extra_count : undefined,
  redeemableItemId: i.redeemable_item_id || undefined,
});

const mapOrder = (o: any): Order => ({
  id: o.id, items: (o.items || []).map(mapOrderItem),
  payments: (o.payments || []).map((p: any) => ({ id: p.id, method: p.method, amount: p.amount })),
  subtotal: o.subtotal, ppnRate: o.ppn_rate, ppn: o.ppn, total: o.total,
  payment: o.payment, status: o.status, customer: o.customer || '',
  customerPhone: o.customer_phone || undefined,
  memberId: o.member_id || undefined,
  member: o.member ? { id: o.member.id, name: o.member.name, phone: o.member.phone } : undefined,
  memberSavings: o.member_savings || 0,
  pointsUsed: o.points_used || 0,
  pointsEarned: o.points_earned || 0,
  createdAt: o.created_at, createdBy: o.created_by,
  paymentProof: o.payment_proof, orderDiscountType: o.order_discount_type,
  orderDiscountValue: o.order_discount_value, orderDiscount: o.order_discount,
  // Tiga nilai sejak 21 Okt 2026. Versi lama memetakan apa pun selain
  // "ecom" menjadi "pos" — itu akan menelan "home" dan membuat SELURUH
  // pemisahan toko rumah tidak berfungsi, tanpa gejala apa pun di layar.
  orderSource: o.order_source === "ecom" ? "ecom" : o.order_source === "home" ? "home" : "pos",
  shippingCost: Number(o.shipping_cost) || 0,
  paymentsEditedAt: o.payments_edited_at || undefined,
  paymentsEditedBy: o.payments_edited_by || undefined,
  paymentsEditedReason: o.payments_edited_reason || undefined,
});

const mapMovement = (m: any): StockMovement => ({
  id: m.id, productId: m.product_id, type: m.type, quantity: m.quantity,
  unitType: m.unit_type || 'individual', unitPrice: m.unit_price,
  reason: m.reason || '', note: m.note || '',
  createdAt: m.created_at, createdBy: m.created_by,
  expiryDate: m.expiry_date, supplierId: m.supplier_id,
  paymentTerms: m.payment_terms, dueDate: m.due_date, paymentStatus: m.payment_status,
});

const mapBatch = (b: any): StockBatch => ({
  id: b.id, productId: b.product_id, quantity: b.quantity,
  expiryDate: b.expiry_date || '', receivedAt: b.received_at,
  note: b.note || '', batchNumber: b.batch_number,
});

const mapMember = (m: any): Member => ({
  id: m.id, name: m.name, phone: m.phone,
  address: m.address || '', memberNumber: m.member_number || '',
  points: typeof m.points === 'number' ? m.points : 0,
  memberClass: m.member_class || null,
  createdAt: m.created_at,
});

const mapCashSession = (s: any): CashSession => ({
  id: s.id, date: s.date, openingCash: s.opening_cash, openedBy: s.opened_by,
  openedAt: s.opened_at, expectedCash: s.expected_cash || 0,
  actualCash: s.actual_cash || 0, difference: s.difference || 0,
  notes: s.notes || '', closedBy: s.closed_by || '', closedAt: s.closed_at || '',
});

const mapAudit = (a: any): AuditEntry => ({
  id: a.id, action: a.action as AuditAction, userId: a.user_id,
  userName: a.user_name, details: a.details || '', createdAt: a.created_at,
});

// ─── Auth ───
export type LoginResult = true | false | "inactive" | "pending" | "rejected";

interface AuthState {
  user: User | null;
  users: User[];
  login: (email: string, pw: string) => Promise<LoginResult>;
  loginDirect: (user: User) => void;
  /** Login Google. Melempar galat berisi pesan server (mis. akun karyawan ditolak). */
  loginGoogle: (credential: string) => Promise<void>;
  logout: () => void;
  checkSession: () => Promise<boolean>;
  hasPerm: (page: PageId) => boolean;
  defaultPage: () => PageId;
  fetchUsers: () => Promise<void>;
  addUser: (user: User) => Promise<void>;
  updateUser: (id: string, data: Partial<Omit<User, "id">>) => Promise<void>;
  deleteUser: (id: string) => Promise<void>;
  toggleUserActive: (id: string) => Promise<void>;
  resetPassword: (id: string, pw: string) => Promise<void>;
}
export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  users: [],
  login: async (email, pw) => {
    try {
      const res = await authApi.login(email, pw);
      // HTTP 202 → device approval pending. Server sends `code: 202` in envelope.
      if (res.code === 202) return "pending";
      const data = res.body as any;
      if (!data?.access_token) return false;
      setToken(data.access_token);
      set({ user: mapUser(data.user) });
      return true;
    } catch (e: any) {
      const msg = (e.message || '').toLowerCase();
      if (msg.includes('deactivat') || msg.includes('inactive')) return "inactive";
      if (msg.includes('ditolak') || msg.includes('rejected')) return "rejected";
      return false;
    }
  },
  loginDirect: (user) => set({ user }),
  loginGoogle: async (credential) => {
    const res = await authApi.loginGoogle(credential);
    // Persetujuan perangkat tidak berlaku untuk customer; kalau suatu saat
    // dinyalakan untuk role user, jangan diam-diam gagal.
    if (res.code === 202) throw new Error("Perangkat ini menunggu persetujuan toko.");
    const data = res.body as any;
    if (!data?.access_token) throw new Error("Login Google gagal. Coba lagi.");
    setToken(data.access_token);
    set({ user: mapUser(data.user) });
  },
  logout: () => {
    authApi.logout().catch(() => {});
    setToken(null);
    set({ user: null, users: [] });
  },
  checkSession: async () => {
    if (!getToken()) return false;
    try {
      const res = await authApi.getSession();
      const s = res.body!;
      set({ user: {
        id: s.id, name: s.fullname, email: s.email || '', password: '', role: s.role as any, initials: '', isActive: s.is_active,
        branchId: s.branch_id || undefined, branchSlug: s.branch_slug || undefined, branchName: s.branch_name || undefined,
      } });
      return true;
    } catch (e) {
      // Hanya sesi yang DITOLAK server yang menghapus token. Dulu galat apa
      // pun (sinyal putus saat kasir membuka POS) ikut menghapusnya, dan
      // karena token kini cookie bersama, orangnya keluar di semua alamat.
      const status = (e as { status?: number }).status;
      if (status === 401 || status === 403) setToken(null);
      return false;
    }
  },
  hasPerm: (page) => {
    const u = get().user;
    return u ? (ROLE_PERMISSIONS[u.role] || []).includes(page) : false;
  },
  defaultPage: () => {
    const u = get().user;
    return u ? (ROLE_PERMISSIONS[u.role]?.[0] || "dashboard") : "dashboard";
  },
  fetchUsers: async () => {
    try {
      const res = await userApi.getAll();
      set({ users: (res.body || []).map(mapUser) });
    } catch { /* ignore */ }
  },
  // addUser / updateUser MELEMPAR ULANG galat (2 Des 2026). Dulu galatnya
  // ditelan, jadi form tertutup dengan toast "berhasil" walaupun server
  // menolak (mis. cabang belum dipilih). Pemanggil wajib await + try/catch.
  addUser: async (user) => {
    try {
      await userApi.create({
        email: user.email, password: user.password || 'bakeshop123',
        fullname: user.name, phone: user.phone, role: user.role,
        nik: user.nik, date_of_birth: user.dateOfBirth,
        branch_id: user.branchId,
      });
      await get().fetchUsers();
    } catch (e: any) { toast.error(e.message); throw e; }
  },
  updateUser: async (id, data) => {
    try {
      await userApi.update(id, {
        fullname: data.name, phone: data.phone, role: data.role,
        nik: data.nik, date_of_birth: data.dateOfBirth,
        branch_id: data.branchId,
      });
      await get().fetchUsers();
    } catch (e: any) { toast.error(e.message); throw e; }
  },
  deleteUser: async (id) => {
    try {
      await userApi.delete(id);
      set(s => ({ users: s.users.filter(u => u.id !== id) }));
    } catch (e: any) { toast.error(e.message); }
  },
  toggleUserActive: async (id) => {
    try {
      await userApi.toggleActive(id);
      set(s => ({ users: s.users.map(u => u.id === id ? { ...u, isActive: !u.isActive } : u) }));
    } catch (e: any) { toast.error(e.message); }
  },
  resetPassword: async (id, pw) => {
    try {
      await userApi.resetPassword(id, pw);
    } catch (e: any) { toast.error(e.message); throw e; }
  },
}));

// ─── Categories ───
interface CategoryState {
  categories: Category[];
  fetchCategories: () => Promise<void>;
  addCategory: (category: Category) => Promise<void>;
}
export const useCategoryStore = create<CategoryState>((set, get) => ({
  categories: [],
  fetchCategories: async () => {
    try {
      const res = await categoryApi.getAll();
      set({ categories: (res.body || []).map(mapCategory) });
    } catch { /* ignore */ }
  },
  addCategory: async (category) => {
    try {
      await categoryApi.create({ name: category.name, name_id: category.nameId, icon: category.icon, color: category.color });
      await get().fetchCategories();
    } catch (e: any) {
      set(s => ({ categories: [...s.categories, category] }));
      toast.error(e.message);
    }
  },
}));

// ─── Suppliers ───
interface SupplierState {
  suppliers: Supplier[];
  fetchSuppliers: () => Promise<void>;
  addSupplier: (supplier: Supplier) => Promise<void>;
  updateSupplier: (id: string, data: Partial<Omit<Supplier, "id" | "createdAt">>) => Promise<void>;
  deleteSupplier: (id: string) => Promise<void>;
}
export const useSupplierStore = create<SupplierState>((set, get) => ({
  suppliers: [],
  fetchSuppliers: async () => {
    try {
      const res = await supplierApi.getAll({ limit: 200 });
      set({ suppliers: (res.body || []).map(mapSupplier) });
    } catch { /* ignore */ }
  },
  addSupplier: async (supplier) => {
    try {
      await supplierApi.create({ name: supplier.name, phone: supplier.phone, email: supplier.email, address: supplier.address });
      await get().fetchSuppliers();
    } catch (e: any) {
      set(s => ({ suppliers: [...s.suppliers, supplier] }));
      toast.error(e.message);
    }
  },
  updateSupplier: async (id, data) => {
    try {
      await supplierApi.update(id, data);
      await get().fetchSuppliers();
    } catch (e: any) {
      set(s => ({ suppliers: s.suppliers.map(sup => sup.id === id ? { ...sup, ...data } : sup) }));
      toast.error(e.message);
    }
  },
  deleteSupplier: async (id) => {
    try {
      await supplierApi.delete(id);
      set(s => ({ suppliers: s.suppliers.filter(sup => sup.id !== id) }));
    } catch (e: any) { toast.error(e.message); }
  },
}));

// ─── Products ───
interface ProductState {
  products: Product[];
  fetchProducts: () => Promise<void>;
  addProduct: (product: Product) => Promise<void>;
  updateProduct: (id: string, data: Partial<Omit<Product, "id" | "createdAt">>) => Promise<void>;
  adjustStock: (id: string, delta: number) => void;
  toggleActive: (id: string) => Promise<void>;
  setRedeemable: (id: string, redeemable: boolean) => Promise<void>;
  deleteProduct: (id: string) => Promise<void>;
}
export const useProductStore = create<ProductState>((set, get) => ({
  products: [],
  fetchProducts: async () => {
    try {
      const res = await productApi.getAll({ limit: 10000 });
      set({ products: (res.body || []).map(mapProduct) });
    } catch { /* ignore */ }
  },
  addProduct: async (product) => {
    try {
      await productApi.create({
        sku: product.sku, name: product.name, name_id: product.nameId,
        category_id: product.category,
        supplier_id: product.supplierId || null,
        purchase_price: product.purchasePrice,
        selling_price: product.sellingPrice,
        member_price: product.memberPrice ?? null,
        qty_per_box: product.qtyPerBox,
        stock: product.stock, unit: product.unit, image: product.image,
        min_stock: product.minStock,
      });
      await get().fetchProducts();
    } catch (e: any) {
      set(s => ({ products: [product, ...s.products] }));
      toast.error(e.message);
    }
  },
  updateProduct: async (id, data) => {
    try {
      const send: any = {};
      if (data.name !== undefined) send.name = data.name;
      if (data.nameId !== undefined) send.name_id = data.nameId;
      if (data.sku !== undefined) send.sku = data.sku;
      if (data.category !== undefined) send.category_id = data.category;
      if (data.supplierId !== undefined) send.supplier_id = data.supplierId || "";
      if (data.purchasePrice !== undefined) send.purchase_price = data.purchasePrice;
      if (data.sellingPrice !== undefined) send.selling_price = data.sellingPrice;
      if (data.memberPrice !== undefined) send.member_price = data.memberPrice ?? null;
      if (data.qtyPerBox !== undefined) send.qty_per_box = data.qtyPerBox;
      if (data.unit !== undefined) send.unit = data.unit;
      if (data.image !== undefined) send.image = data.image;
      if (data.minStock !== undefined) send.min_stock = data.minStock;
      if (data.stock !== undefined) send.stock = data.stock;
      await productApi.update(id, send);
      set(s => ({ products: s.products.map(p => p.id === id ? { ...p, ...data } : p) }));
    } catch (e: any) {
      toast.error(e.message);
    }
  },
  // adjustStock: local-only for optimistic UI (BE handles actual stock during order/movement)
  adjustStock: (id, delta) => set(s => ({
    products: s.products.map(p => p.id === id ? { ...p, stock: Math.max(0, p.stock + delta) } : p),
  })),
  toggleActive: async (id) => {
    try {
      await productApi.toggleActive(id);
      set(s => ({ products: s.products.map(p => p.id === id ? { ...p, isActive: !p.isActive } : p) }));
    } catch (e: any) { toast.error(e.message); }
  },
  setRedeemable: async (id, redeemable) => {
    try {
      await productApi.setRedeemable(id, redeemable);
      set(s => ({ products: s.products.map(p => p.id === id ? { ...p, isRedeemable: redeemable } : p) }));
    } catch (e: any) { toast.error(e.message || "Gagal update katalog tebus"); throw e; }
  },
  deleteProduct: async (id) => {
    try {
      await productApi.delete(id);
      set(s => ({ products: s.products.filter(p => p.id !== id) }));
    } catch (e: any) {
      toast.error(e.message || "Failed to delete product");
    }
  },
}));

// ─── Cart (persisted, client-only — UNCHANGED) ───
// memberClass ikut dibawa karena harga tier kelas (Platinum/Gold/Silver)
// dihitung dari sini. Kalau terlewat, member Platinum yang dipilih kasir
// tetap ditagih harga biasa dan tidak ada yang memberi tahu.
interface ActiveMember {
  id: string; name: string; phone: string; points?: number;
  memberClass?: MemberClass | null;
}

interface CartState {
  items: CartItem[];
  customer: string;
  customerPhone: string;
  payment: PaymentMethod;
  member: ActiveMember | null;
  orderDiscountType: DiscountType | null;
  orderDiscountValue: number;
  setCustomer: (n: string) => void;
  setCustomerPhone: (p: string) => void;
  setPayment: (p: PaymentMethod) => void;
  setMember: (m: ActiveMember | null) => void;
  addItem: (product: Product, unitType: UnitType, lang: Lang) => void;
  addRedeemable: (item: RedeemableItem) => void;
  updateQty: (id: string, delta: number) => void;
  removeItem: (id: string) => void;
  setItemDiscount: (id: string, type: DiscountType | null, value: number) => void;
  setOrderDiscount: (type: DiscountType | null, value: number) => void;
  toggleRedeemPoints: (id: string) => void;
  clearCart: () => void;
  total: () => number;
  count: () => number;
}

// computeBestUnitPrice — pricing logic dengan tier-aware lookup (PAKET mode).
//
// Tiga target (lihat PriceTierTarget): 'all_customers' berlaku untuk siapa
// saja termasuk walk-in, 'all_members' untuk semua member terdaftar, dan
// 'member_specific' untuk member yang di-whitelist. Pemeriksaannya ada di
// `tierBerlaku` di utils, bukan di sini.
//
// PAKET SEMANTICS (21 Jun 2026, per request Bu Santi):
//   Tier berlaku HANYA dalam kelipatan minQty. Sisa unit (modulo) pakai harga
//   normal/member_price. Contoh tier "beli 2 = Rp 33.000":
//     qty=2 → 1 paket = 33rb (16.5rb/sat)
//     qty=3 → 1 paket + 1 satuan normal = 33rb + 18rb = 51rb
//     qty=4 → 2 paket = 66rb
//     qty=5 → 2 paket + 1 satuan = 84rb
//
// Logic:
//   1. Cari tier eligible (qty >= minQty + target match). Pilih tier dengan
//      minQty TERBESAR (pack lebih besar) yang masih muat — greedy fit.
//      Kalau pack sama-sama muat, pilih yang price lebih murah per-satuan.
//   2. paketCount = floor(qty / tier.minQty), extra = qty % tier.minQty.
//   3. lineTotal = paketCount × (tier.price × tier.minQty) + extra × baseline.
//      baseline = member_price kalau member punya, kalau gak ya regular.
//   4. unitPrice (untuk storage) = lineTotal / qty (averaged). BE pakai
//      unit_price × quantity = lineTotal, jadi total tetap akurat.
//   5. priceSource = tier_all / tier_member kalau paketCount > 0, kalau extra
//      yang dominan ya tetap tag tier (mayoritas dari tier).
//
// Tidak ada tier match: member pakai member_price (kalau ada), walk-in pakai
// sellingPrice. regularPrice = sellingPrice * boxMul untuk display "harga
// normal" + savings calc.
function computeBestUnitPrice(
  product: Product,
  unitType: UnitType,
  member: ActiveMember | null,
  qty: number
): { unitPrice: number; regularPrice: number; priceSource: "regular" | "member_price" | "tier_all" | "tier_member"; tierId?: string; paketCount?: number; extraCount?: number } {
  const boxMul = unitType === "box" ? product.qtyPerBox : 1;
  const regular = product.sellingPrice * boxMul;

  // Qty satuan untuk tier compare — kalau cart unit_type=box, hitung total
  // satuan terjual (qty × qtyPerBox).
  const qtySatuan = unitType === "box" ? qty * product.qtyPerBox : qty;

  const nowMs = Date.now();
  // Kelayakan tier (qty + jadwal + target) hidup di `tierBerlaku` — satu
  // tempat, dipakai juga oleh badge dan hint di POSPage supaya yang ditampilkan
  // ke kasir selalu sama dengan yang ditagih.
  const eligibleTiers = (product.priceTiers || [])
    .filter(t => tierBerlaku(t, member, qtySatuan, nowMs));

  // Baseline untuk "extra" unit (sisa modulo) — member pakai memberPrice
  // kalau ada, walk-in pakai regular. Tidak pernah mahal dari regular.
  let baseline = regular;
  let baselineSource: "regular" | "member_price" = "regular";
  if (member) {
    const mp = typeof product.memberPrice === "number" && product.memberPrice > 0
      ? (product.memberPrice as number) * boxMul
      : null;
    if (mp !== null && mp < regular) {
      baseline = mp;
      baselineSource = "member_price";
    }
  }

  if (eligibleTiers.length > 0) {
    // Greedy: pilih tier dengan minQty TERBESAR yang muat. Kalau seri, pilih
    // tier dengan price per-satuan paling murah. Trade-off vs MIN price:
    // greedy paket lebih natural ("kalau ada paket 5, kasih paket 5 dulu;
    // sisa 2 baru paket 2 — tapi karena kita ambil 1 tier saja, paket 5 win").
    // Untuk multi-tier optimization (mix paket 5 + paket 2) lihat TODO future.
    const best = tierTerbaik(eligibleTiers)!;
    const paketCount = Math.floor(qtySatuan / best.minQty);
    const extraSatuan = qtySatuan - paketCount * best.minQty;
    // best.price tersimpan per-satuan (sudah dibagi minQty saat save di editor).
    const paketTotal = paketCount * best.price * best.minQty;
    // extra di-priced per satuan (bukan per box), karena best.price per satuan.
    // Untuk unit_type=box, baseline adalah perBox, jadi konversi:
    //   extraPerSatuan = baseline / boxMul (price per single satuan)
    const baselinePerSatuan = baseline / boxMul;
    const extraTotal = extraSatuan * baselinePerSatuan;
    // Round ke rupiah bulat — DECIMAL(15,2) storage kadang bikin cents (.01)
    // di total. Contoh: tier "beli 3 = 29.000" → price stored 9666.67,
    // 3 × 9666.67 = 29.000,01. Round agar bulat seperti yang Bu Santi input.
    const lineTotal = Math.round(paketTotal + extraTotal);
    const unitPrice = lineTotal / qty;
    return {
      unitPrice,
      regularPrice: regular,
      // 'all_members' ikut ditandai tier_member: keduanya harga yang hanya
      // didapat karena customer-nya member, dan laporan Bundling membacanya
      // sebagai satu golongan.
      priceSource: best.target === "all_customers" ? "tier_all" : "tier_member",
      tierId: best.id,
      paketCount,
      extraCount: extraSatuan,
    };
  }

  return { unitPrice: baseline, regularPrice: regular, priceSource: baselineSource, paketCount: 0, extraCount: 0 };
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],
      customer: "",
      customerPhone: "",
      payment: "cash",
      member: null,
      orderDiscountType: null,
      orderDiscountValue: 0,
      setCustomer: (n) => set({ customer: n }),
      setCustomerPhone: (p) => set({ customerPhone: p }),
      setPayment: (p) => set({ payment: p }),
      setMember: (m) => {
        // Recompute existing cart items based on new member status.
        // When switching from non-member → member, clear the customer name/phone
        // (they're non-member fields; member info lives on `member`). When
        // clearing member, preserve any free-text note in `customer` dan
        // bersihkan flag tebus (poin hanya valid kalau member terpilih).
        const products = useProductStore.getState().products;
        set(s => ({
          member: m,
          customer: m ? "" : s.customer,
          customerPhone: m ? "" : s.customerPhone,
          items: s.items
            // Saat member dihapus, hapus item tebus poin (redeem hanya valid
            // kalau ada member terpilih).
            .filter(i => m || !i.redeemableItemId)
            .map(i => {
              // Redeem row: skip recompute (tidak ada product, harga = pointsCost).
              if (i.redeemableItemId) return i;
              const product = products.find(p => p.id === i.productId);
              const base = product
                ? (() => {
                    const r = computeBestUnitPrice(product, i.unitType, m, i.quantity);
                    return { ...i, unitPrice: r.unitPrice, regularPrice: r.regularPrice, priceSource: r.priceSource, tierId: r.tierId, paketCount: r.paketCount, extraCount: r.extraCount };
                  })()
                : i;
              return m ? base : { ...base, redeemWithPoints: false };
            }),
        }));
      },
      addItem: (product, unitType, lang) => {
        set(s => {
          const existing = s.items.find(i => i.productId === product.id && i.unitType === unitType);
          if (existing) {
            // Recompute price karena qty naik — tier bisa kick-in / lepas.
            return {
              items: s.items.map(i => {
                if (i.productId !== product.id || i.unitType !== unitType) return i;
                const nextQty = i.quantity + 1;
                const r = computeBestUnitPrice(product, unitType, s.member, nextQty);
                return { ...i, quantity: nextQty, unitPrice: r.unitPrice, regularPrice: r.regularPrice, priceSource: r.priceSource, tierId: r.tierId, paketCount: r.paketCount, extraCount: r.extraCount };
              }),
            };
          }
          const r = computeBestUnitPrice(product, unitType, s.member, 1);
          const item: CartItem = {
            id: genId(), productId: product.id,
            name: lang === "id" ? product.nameId : product.name,
            category: product.category, image: product.image,
            quantity: 1, unitType,
            unitPrice: r.unitPrice, regularPrice: r.regularPrice,
            priceSource: r.priceSource, tierId: r.tierId,
            paketCount: r.paketCount, extraCount: r.extraCount,
            qtyPerBox: product.qtyPerBox, unit: product.unit,
          };
          return { items: [...s.items, item] };
        });
      },
      addRedeemable: (item) => {
        set(s => {
          // Tebus row: tambah qty kalau sudah ada di cart, else create row baru.
          // unit_price = pointsCost (interpret 1 poin = Rp 1 untuk BE pointsToRedeem
          // calc yang baca lineTotal = unit_price × qty).
          const existing = s.items.find(i => i.redeemableItemId === item.id);
          if (existing) {
            return {
              items: s.items.map(i =>
                i.redeemableItemId === item.id
                  ? { ...i, quantity: i.quantity + 1 }
                  : i
              ),
            };
          }
          const cartItem: CartItem = {
            id: genId(),
            productId: "", // sentinel: empty string = redeem row
            redeemableItemId: item.id,
            name: item.name,
            category: "",
            image: item.image || "",
            quantity: 1,
            unitType: "individual",
            unitPrice: item.pointsCost,
            regularPrice: 0,
            qtyPerBox: 1,
            unit: "",
            redeemWithPoints: true,
          };
          return { items: [...s.items, cartItem] };
        });
      },
      updateQty: (id, delta) => {
        const products = useProductStore.getState().products;
        set(s => ({
          items: s.items
            .map(i => {
              if (i.id !== id) return i;
              const nextQty = i.quantity + delta;
              if (nextQty <= 0) return { ...i, quantity: 0 };
              // Recompute price — tier breakpoint mungkin di-cross.
              const product = products.find(p => p.id === i.productId);
              if (!product) return { ...i, quantity: nextQty };
              const r = computeBestUnitPrice(product, i.unitType, s.member, nextQty);
              return { ...i, quantity: nextQty, unitPrice: r.unitPrice, regularPrice: r.regularPrice, priceSource: r.priceSource, tierId: r.tierId, paketCount: r.paketCount, extraCount: r.extraCount };
            })
            .filter(i => i.quantity > 0),
        }));
      },
      removeItem: (id) => set(s => ({ items: s.items.filter(i => i.id !== id) })),
      setItemDiscount: (id, type, value) => set(s => ({
        items: s.items.map(i => i.id === id ? { ...i, discountType: type || undefined, discountValue: type ? value : undefined } : i),
      })),
      setOrderDiscount: (type, value) => set({ orderDiscountType: type, orderDiscountValue: type ? value : 0 }),
      toggleRedeemPoints: (id) => set(s => ({
        items: s.items.map(i => i.id === id ? { ...i, redeemWithPoints: !i.redeemWithPoints } : i),
      })),
      clearCart: () => set({ items: [], customer: "", customerPhone: "", payment: "cash", member: null, orderDiscountType: null, orderDiscountValue: 0 }),
      total: () => get().items.reduce((s, i) => s + i.unitPrice * i.quantity, 0),
      count: () => get().items.reduce((s, i) => s + i.quantity, 0),
    }),
    {
      name: "bakeshop-cart",
      version: 4,
      migrate: () => ({ items: [], customer: "", payment: "cash" as PaymentMethod, member: null, orderDiscountType: null, orderDiscountValue: 0 }),
      partialize: (state) => ({ items: state.items, customer: state.customer, payment: state.payment, member: state.member, orderDiscountType: state.orderDiscountType, orderDiscountValue: state.orderDiscountValue }),
    }
  )
);

// ─── Parked Carts (Bu Santi 12 Jul 2026) ──────────────────────────────
// Skenario: kasir hold cart Customer 1 (masih milih barang) supaya bisa
// layani Customer 2 dulu, nanti lanjut Customer 1. Beda dari "Pending WA"
// yang kirim invoice ke customer_phone — parkir cart 100% local (localStorage
// via zustand persist). Trade-off: hilang kalau tab close/refresh, tapi
// simple + tanpa BE change.
interface ParkedCart {
  id: string;
  name: string;
  items: CartItem[];
  customer: string;
  customerPhone: string;
  payment: PaymentMethod;
  member: ActiveMember | null;
  orderDiscountType: DiscountType | null;
  orderDiscountValue: number;
  createdAt: string;
}
interface ParkedCartState {
  parked: ParkedCart[];
  park: (name: string) => void;
  load: (id: string) => void;
  remove: (id: string) => void;
  count: () => number;
}
export const useParkedCartStore = create<ParkedCartState>()(
  persist(
    (set, get) => ({
      parked: [],
      park: (name) => {
        const cart = useCartStore.getState();
        if (cart.items.length === 0) {
          toast.error("Cart kosong, tidak ada yang bisa diparkir");
          return;
        }
        const entry: ParkedCart = {
          id: genId(),
          name: name.trim() || `Customer ${get().parked.length + 1}`,
          items: JSON.parse(JSON.stringify(cart.items)),
          customer: cart.customer,
          customerPhone: cart.customerPhone,
          payment: cart.payment,
          member: cart.member ? { ...cart.member } : null,
          orderDiscountType: cart.orderDiscountType,
          orderDiscountValue: cart.orderDiscountValue,
          createdAt: new Date().toISOString(),
        };
        set(s => ({ parked: [entry, ...s.parked] }));
        cart.clearCart();
        toast.success(`Cart diparkir sebagai "${entry.name}"`);
      },
      load: (id) => {
        const entry = get().parked.find(p => p.id === id);
        if (!entry) return;
        // Restore snapshot ke useCartStore. Pakai setState internal supaya
        // tidak trigger recompute tier — snapshot sudah punya price final.
        useCartStore.setState({
          items: JSON.parse(JSON.stringify(entry.items)),
          customer: entry.customer,
          customerPhone: entry.customerPhone,
          payment: entry.payment,
          member: entry.member ? { ...entry.member } : null,
          orderDiscountType: entry.orderDiscountType,
          orderDiscountValue: entry.orderDiscountValue,
        });
        set(s => ({ parked: s.parked.filter(p => p.id !== id) }));
        toast.success(`Cart "${entry.name}" dimuat`);
      },
      remove: (id) => {
        set(s => ({ parked: s.parked.filter(p => p.id !== id) }));
      },
      count: () => get().parked.length,
    }),
    { name: "bakeshop-parked-carts", version: 1 }
  )
);

// ─── Orders ───
interface OrderState {
  orders: Order[];
  fetchOrders: () => Promise<void>;
  addOrder: (order: Order) => Promise<Order>;
  cancelOrder: (id: string) => void;
  refundOrder: (id: string) => void;
  // Pending order actions — customer pesan online, bayar belakangan.
  createPendingOrder: (order: Order, bankAccountId?: string) => Promise<Order>;
  markAsPaid: (id: string, payments: { method: string; amount: number }[]) => Promise<void>;
  cancelPending: (id: string) => Promise<void>;
  resendInvoice: (id: string, bankAccountId?: string) => Promise<void>;
  /** Admin ubah metode pembayaran order completed (Bu Santi 12 Jul 2026). */
  editPayments: (id: string, payments: { method: string; amount: number }[], reason: string) => Promise<void>;
}
export const useOrderStore = create<OrderState>((set, get) => ({
  orders: [],
  fetchOrders: async () => {
    try {
      // Limit 100_000 — cover semua orders history Bu Santi (per Jul 2026
      // ~2000 orders total). Aggressive tinggi supaya Reports/Cashflow
      // "Bulan Ini" apapun accurate.
      //
      // Trade-off: query > 1s + heavy Preload transfer (~40-60MB kalau
      // volume tumbuh besar). Mitigation: polling 60s + composite index
      // 000046. Kalau nanti volume > 5000/bulan, harus refactor pakai
      // date-range fetch (Path B) — approach ini tidak scale.
      const res = await orderApi.getAll({ limit: 100_000 });
      set({ orders: (res.body || []).map(mapOrder) });
    } catch { /* ignore */ }
  },
  addOrder: async (order) => {
    try {
      const res = await orderApi.create({
        items: order.items.map(i => ({
          product_id: i.productId, name: i.name, quantity: i.quantity,
          unit_type: i.unitType || 'individual', unit_price: i.unitPrice,
          regular_price: i.regularPrice,
          discount_type: i.discountType, discount_value: i.discountValue,
          discount_amount: i.discountAmount,
          ...(i.redeemedWithPoints ? { redeem_with_points: true } : {}),
          ...(i.priceSource ? { price_source: i.priceSource } : {}),
          ...(i.tierId ? { tier_id: i.tierId } : {}),
          ...(i.paketCount ? { paket_count: i.paketCount } : {}),
          ...(i.extraCount ? { extra_count: i.extraCount } : {}),
          ...(i.redeemableItemId ? { redeemable_item_id: i.redeemableItemId } : {}),
        })),
        ...(order.clientRequestId ? { client_request_id: order.clientRequestId } : {}),
        subtotal: order.subtotal, ppn_rate: order.ppnRate, ppn: order.ppn, total: order.total,
        payment: order.payment,
        ...(order.payments && order.payments.length > 0 ? {
          payments: order.payments.map(p => ({ method: p.method, amount: p.amount })),
        } : {}),
        customer: order.customer, customer_phone: order.customerPhone,
        member_id: order.memberId,
        payment_proof: order.paymentProof,
        order_discount_type: order.orderDiscountType, order_discount_value: order.orderDiscountValue,
        order_discount: order.orderDiscount,
      });
      const saved = res.body ? mapOrder(res.body) : order;
      set(s => ({ orders: [saved, ...s.orders] }));
      // Refresh products and batches (stock was updated by BE)
      await useProductStore.getState().fetchProducts();
      await useBatchStore.getState().fetchBatches();
      return saved;
    } catch (e: any) {
      // JANGAN silent-fallback (anti-pattern di CLAUDE.md). Throw supaya
      // caller (doCheckout) bisa block UI + show real error ke kasir.
      // Dulu: local fallback bikin kasir kira sukses padahal DB kosong →
      // customer bayar tapi data hilang (kasus QRIS Rp 134rb).
      throw e instanceof Error ? e : new Error(e?.message || 'Failed to create order');
    }
  },
  cancelOrder: (id) => {
    orderApi.cancel(id).then(async () => {
      set(s => ({ orders: s.orders.map(o => o.id === id ? { ...o, status: "cancelled" as const } : o) }));
      await useProductStore.getState().fetchProducts();
      await useBatchStore.getState().fetchBatches();
    }).catch((e) => {
      // Fallback: local cancel with manual stock restore
      set(s => {
        const order = s.orders.find(o => o.id === id);
        if (order && order.status === "completed") {
          order.items.forEach(item => {
            const delta = item.unitType === "box"
              ? item.quantity * (useProductStore.getState().products.find(p => p.id === item.productId)?.qtyPerBox || 1)
              : item.quantity;
            useProductStore.getState().adjustStock(item.productId, delta);
          });
        }
        return { orders: s.orders.map(o => o.id === id ? { ...o, status: "cancelled" as const } : o) };
      });
      toast.error(e.message || 'Failed to cancel order');
    });
  },
  refundOrder: (id) => set(s => ({
    orders: s.orders.map(o => o.id === id ? { ...o, status: "refunded" as const } : o),
  })),

  // Pending order actions ──────────────────────────────────────────────
  createPendingOrder: async (order, bankAccountId) => {
    try {
      const res = await orderApi.createPending({
        items: order.items.map(i => ({
          product_id: i.productId, name: i.name, quantity: i.quantity,
          unit_type: i.unitType || 'individual', unit_price: i.unitPrice,
          regular_price: i.regularPrice,
          discount_type: i.discountType, discount_value: i.discountValue,
          discount_amount: i.discountAmount,
          ...(i.redeemedWithPoints ? { redeem_with_points: true } : {}),
          ...(i.priceSource ? { price_source: i.priceSource } : {}),
          ...(i.tierId ? { tier_id: i.tierId } : {}),
          ...(i.paketCount ? { paket_count: i.paketCount } : {}),
          ...(i.extraCount ? { extra_count: i.extraCount } : {}),
          ...(i.redeemableItemId ? { redeemable_item_id: i.redeemableItemId } : {}),
        })),
        subtotal: order.subtotal, ppn_rate: order.ppnRate, ppn: order.ppn, total: order.total,
        customer: order.customer, customer_phone: order.customerPhone || "",
        member_id: order.memberId,
        order_discount_type: order.orderDiscountType, order_discount_value: order.orderDiscountValue,
        order_discount: order.orderDiscount,
        bank_account_id: bankAccountId,
      });
      const saved = res.body ? mapOrder(res.body) : order;
      set(s => ({ orders: [saved, ...s.orders] }));
      return saved;
    } catch (e: any) {
      toast.error(e.message || 'Failed to create pending order');
      throw e;
    }
  },

  markAsPaid: async (id, payments) => {
    try {
      const res = await orderApi.markAsPaid(id, payments);
      const saved = res.body ? mapOrder(res.body) : null;
      set(s => ({
        orders: s.orders.map(o => o.id === id && saved ? saved : o),
      }));
      await useProductStore.getState().fetchProducts();
      await useBatchStore.getState().fetchBatches();
    } catch (e: any) {
      toast.error(e.message || 'Failed to mark paid');
      throw e;
    }
  },

  editPayments: async (id, payments, reason) => {
    try {
      const res = await orderApi.editPayments(id, payments, reason);
      const saved = res.body ? mapOrder(res.body) : null;
      set(s => ({
        orders: s.orders.map(o => o.id === id && saved ? saved : o),
      }));
    } catch (e: any) {
      toast.error(e.message || 'Failed to edit payment method');
      throw e;
    }
  },

  cancelPending: async (id) => {
    try {
      await orderApi.cancelPending(id);
      set(s => ({ orders: s.orders.map(o => o.id === id ? { ...o, status: "cancelled" as const } : o) }));
    } catch (e: any) {
      toast.error(e.message || 'Failed to cancel');
      throw e;
    }
  },

  resendInvoice: async (id, bankAccountId) => {
    try {
      await orderApi.resendInvoice(id, bankAccountId);
    } catch (e: any) {
      toast.error(e.message || 'Failed to send invoice');
      throw e;
    }
  },
}));

// ─── Inventory ───
interface InventoryState {
  movements: StockMovement[];
  fetchMovements: () => Promise<void>;
  addMovement: (m: StockMovement) => Promise<void>;
  updatePaymentStatus: (movementId: string, status: PaymentStatus) => Promise<void>;
  /** Stock Adjustment — set stok absolut + alasan. Sistem auto-record movement
   * dengan reason untuk audit trail (owner: repack, hilang, rusak, opname). */
  adjustStock: (productId: string, newStock: number, reason: "repack" | "lost" | "damaged" | "opname" | "sample" | "other", note?: string) => Promise<void>;
}
export const useInventoryStore = create<InventoryState>((set, get) => ({
  movements: [],
  fetchMovements: async () => {
    try {
      // Limit naik karena setiap sale insert 1 movement 'out' per item.
      // 439 orders × ~3 items = 1.3k+ movements. Limit lama 500 → miss
      // banyak data di tab "Barang Keluar" + Recent Movements per produk.
      const res = await movementApi.getAll({ limit: 5000 });
      set({ movements: (res.body || []).map(mapMovement) });
    } catch { /* ignore */ }
  },
  addMovement: async (m) => {
    try {
      await movementApi.create({
        product_id: m.productId, type: m.type, quantity: m.quantity,
        unit_type: m.unitType || 'individual', unit_price: m.unitPrice,
        note: m.note, expiry_date: m.expiryDate, supplier_id: m.supplierId,
        payment_terms: m.paymentTerms, due_date: m.dueDate, payment_status: m.paymentStatus,
      });
      await get().fetchMovements();
      // Refresh products and batches (stock was updated by BE)
      await useProductStore.getState().fetchProducts();
      await useBatchStore.getState().fetchBatches();
    } catch (e: any) {
      set(s => ({ movements: [m, ...s.movements] }));
      toast.error(e.message || 'Failed to create movement');
    }
  },
  updatePaymentStatus: async (id, status) => {
    try {
      await movementApi.updatePaymentStatus(id, status);
      set(s => ({ movements: s.movements.map(m => m.id === id ? { ...m, paymentStatus: status } : m) }));
    } catch (e: any) {
      set(s => ({ movements: s.movements.map(m => m.id === id ? { ...m, paymentStatus: status } : m) }));
      toast.error(e.message);
    }
  },
  adjustStock: async (productId, newStock, reason, note) => {
    try {
      await movementApi.adjustStock(productId, { new_stock: newStock, reason, note });
      // Refresh products + movements supaya UI sync.
      await Promise.all([
        useProductStore.getState().fetchProducts(),
        get().fetchMovements(),
      ]);
    } catch (e: any) {
      toast.error(e.message || 'Gagal menyesuaikan stok');
      throw e;
    }
  },
}));

// ─── Batches (FIFO) ───
interface BatchState {
  batches: StockBatch[];
  fetchBatches: () => Promise<void>;
  addBatch: (batch: StockBatch) => void;
  consumeFIFO: (productId: string, qty: number) => void;
  getNearestExpiry: (productId: string) => string | null;
  getExpiringBatches: (withinDays: number) => StockBatch[];
  /** Melempar galat kalau server menolak; state baru diubah setelah server setuju. */
  tandaiHabis: (id: string) => Promise<void>;
}
export const useBatchStore = create<BatchState>((set, get) => ({
  batches: [],
  fetchBatches: async () => {
    try {
      const res = await batchApi.getAll({ limit: 1000 });
      set({ batches: (res.body || []).map(mapBatch) });
    } catch { /* ignore */ }
  },
  // addBatch and consumeFIFO are local-only now (BE handles them during movements/orders)
  addBatch: (batch) => set(s => ({ batches: [...s.batches, batch] })),
  consumeFIFO: (productId, qty) => set(s => {
    let remaining = qty;
    const updated = s.batches
      .sort((a, b) => new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime())
      .map(b => {
        if (b.productId !== productId || remaining <= 0) return b;
        const deduct = Math.min(b.quantity, remaining);
        remaining -= deduct;
        return { ...b, quantity: b.quantity - deduct };
      }).filter(b => b.quantity > 0);
    return { batches: updated };
  }),
  getNearestExpiry: (productId) => {
    const batch = get().batches
      .filter(b => b.productId === productId && b.quantity > 0 && b.expiryDate)
      .sort((a, b) => new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime())[0];
    return batch?.expiryDate || null;
  },
  tandaiHabis: async (id) => {
    await batchApi.tandaiHabis(id);
    set(s => ({ batches: s.batches.map(b => (b.id === id ? { ...b, quantity: 0 } : b)) }));
  },
  getExpiringBatches: (withinDays) => {
    const now = new Date();
    const threshold = new Date(now.getTime() + withinDays * 24 * 60 * 60 * 1000);
    return get().batches
      .filter(b => b.quantity > 0 && b.expiryDate && new Date(b.expiryDate) <= threshold)
      .sort((a, b) => new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime());
  },
}));

// ─── Theme (persisted, client-only — UNCHANGED) ───
interface ThemeState {
  dark: boolean;
  toggle: () => void;
}
// ─── Niat navigasi (tidak disimpan) ─────────────────────────────────────────
// Bu Santi 1 Okt 2026: "Yang bertanda tidak bisa di klik ya. Tetap harus di
// lihat di tabelnya." Kartu "Perlu Perhatian" di Beranda cuma memberi tahu ada
// 243 produk habis, lalu dia harus pindah halaman dan mencari filternya
// sendiri. Sekarang barisnya bisa diklik dan langsung mendarat di daftar yang
// tepat.
//
// Halaman tujuan dipindahkan lewat prop `onNavigate` (routing ada di App.tsx),
// sementara "mau lihat yang mana" dititipkan di sini. Dipisah supaya tidak
// perlu membongkar routing: store ini hanya menyimpan satu niat sekali pakai,
// dibaca oleh halaman tujuan saat dibuka lalu langsung dikosongkan — kalau
// tidak, filternya akan menempel terus setiap kali halaman itu dibuka lagi.
interface NavIntentState {
  inventoryFilter: "low" | "out" | null;
  inventoryTab: string | null;
  set: (intent: { inventoryFilter?: "low" | "out"; inventoryTab?: string }) => void;
  consume: () => { inventoryFilter: "low" | "out" | null; inventoryTab: string | null };
  /** Tab yang dibuka di halaman Pesanan. Dipisah dari consume() milik Stok
   *  supaya halaman yang satu tidak menghabiskan niat milik halaman lain. */
  ordersTab: string | null;
  /** Kelas yang langsung disaring saat membuka tab Poin Member dari Beranda.
   *  "none" = member tanpa kelas. */
  ordersKelas: string | null;
  setOrdersTab: (tab: string, kelas?: string) => void;
  consumeOrdersTab: () => { tab: string | null; kelas: string | null };
}
export const useNavIntentStore = create<NavIntentState>()((set, get) => ({
  inventoryFilter: null,
  inventoryTab: null,
  ordersTab: null,
  ordersKelas: null,
  setOrdersTab: (tab, kelas) => set({ ordersTab: tab, ordersKelas: kelas ?? null }),
  consumeOrdersTab: () => {
    const { ordersTab: tab, ordersKelas: kelas } = get();
    if (tab !== null || kelas !== null) set({ ordersTab: null, ordersKelas: null });
    return { tab, kelas };
  },
  set: (intent) => set({
    inventoryFilter: intent.inventoryFilter ?? null,
    inventoryTab: intent.inventoryTab ?? null,
  }),
  consume: () => {
    const { inventoryFilter, inventoryTab } = get();
    if (inventoryFilter !== null || inventoryTab !== null) {
      set({ inventoryFilter: null, inventoryTab: null });
    }
    return { inventoryFilter, inventoryTab };
  },
}));

export const useThemeStore = create<ThemeState>()(
  persist(
    (set) => ({
      dark: false,
      toggle: () => set(s => {
        const next = !s.dark;
        document.documentElement.classList.toggle("dark", next);
        return { dark: next };
      }),
    }),
    {
      name: "bakeshop-theme",
      // Kelas `.dark` hanya dipasang di dalam toggle(), jadi setelah halaman
      // dimuat ulang pilihan yang tersimpan tidak pernah dipasang kembali:
      // token `th.*` ikut gelap (dari state) tapi kelas `dark:` tidak menyala.
      // Dipasang ulang di sini begitu state selesai dibaca dari localStorage.
      onRehydrateStorage: () => (state) => {
        document.documentElement.classList.toggle("dark", !!state?.dark);
      },
    }
  )
);

// ─── Language (persisted, client-only — UNCHANGED) ───
interface LangState {
  lang: Lang;
  t: Record<string, any>;
  setLang: (l: Lang) => void;
}
export const useLangStore = create<LangState>()(
  persist(
    (set) => ({
      lang: "en",
      t: translations.en as Record<string, any>,
      setLang: (l) => set({ lang: l, t: translations[l] as Record<string, any> }),
    }),
    {
      name: "bakeshop-lang",
      partialize: (state) => ({ lang: state.lang }),
      merge: (persisted, current) => {
        const p = persisted as { lang?: Lang };
        const lang = p?.lang || "en";
        return { ...current, lang, t: translations[lang] as Record<string, any> };
      },
    }
  )
);

// ─── Members ───
interface MemberState {
  members: Member[];
  fetchMembers: () => Promise<void>;
  addMember: (member: Member) => Promise<void>;
  deleteMember: (id: string) => Promise<void>;
  updateMember: (id: string, data: Partial<Omit<Member, "id" | "createdAt">>) => Promise<void>;
}
export const useMemberStore = create<MemberState>((set, get) => ({
  members: [],
  fetchMembers: async () => {
    try {
      const res = await memberApi.getAll({ limit: 500 });
      set({ members: (res.body || []).map(mapMember) });
    } catch { /* ignore */ }
  },
  addMember: async (member) => {
    try {
      await memberApi.create({
        name: member.name,
        phone: member.phone,
        address: member.address || undefined,
        member_number: member.memberNumber || undefined,
        member_class: member.memberClass || undefined,
      });
      await get().fetchMembers();
    } catch (e: any) {
      // Sengaja TIDAK menambahkan ke state saat gagal. Versi sebelumnya
      // melakukannya, jadi member yang gagal tersimpan tetap tampil di layar
      // dan baru ketahuan hilang setelah halaman dimuat ulang. Aturannya ada
      // di CLAUDE.md: jangan menampilkan hasil sebelum server menjawab.
      toast.error(e.message);
      throw e;
    }
  },
  updateMember: async (id, data) => {
    // HANYA kolom yang dikirim pemanggil yang ikut ke server. undefined =
    // jangan diubah, string kosong / null = kosongkan.
    //
    // Dulu address dan member_number selalu dikirim (`?? ''`). Pemilih kelas
    // yang cuma membawa memberClass karenanya ikut mengirim alamat dan nomor
    // member kosong, dan backend menerapkannya: setiap kali Bu Santi memilih
    // kelas, dua kolom itu terhapus. Backend sekarang juga memakai pointer,
    // jadi kesalahan yang sama di sini tidak lagi menghapus apa pun.
    const body: Record<string, string> = {};
    if (data.name !== undefined) body.name = data.name;
    if (data.phone !== undefined) body.phone = data.phone;
    if (data.address !== undefined) body.address = data.address ?? '';
    if (data.memberNumber !== undefined) body.member_number = data.memberNumber ?? '';
    if (data.memberClass !== undefined) body.member_class = data.memberClass ?? '';
    try {
      await memberApi.update(id, body);
      await get().fetchMembers();
    } catch (e: any) {
      // Dilempar ulang supaya pemanggil tidak menampilkan "berhasil" untuk
      // penyimpanan yang gagal (aturan yang sama dengan addMember).
      toast.error(e.message);
      throw e;
    }
  },
  deleteMember: async (id) => {
    try {
      await memberApi.delete(id);
      set(s => ({ members: s.members.filter(m => m.id !== id) }));
    } catch (e: any) {
      // Tarik ulang dari server, jangan ikut menghapus dari layar: kalau
      // penghapusannya gagal, membernya masih ada dan harus kelihatan lagi.
      toast.error(e.message);
      await get().fetchMembers();
    }
  },
}));

// ─── Refunds ───
interface RefundState {
  refunds: Refund[];
  addRefund: (refund: Refund) => Promise<void>;
}
export const useRefundStore = create<RefundState>((set) => ({
  refunds: [],
  addRefund: async (refund) => {
    try {
      await refundApi.create({
        order_id: refund.orderId,
        items: refund.items.map(i => ({
          product_id: i.productId, name: i.name, quantity: i.quantity,
          unit_type: i.unitType, unit_price: i.unitPrice, refund_amount: i.refundAmount,
        })),
        amount: refund.amount, reason: refund.reason,
      });
      set(s => ({ refunds: [refund, ...s.refunds] }));
      // Refresh products (stock was restored by BE)
      await useProductStore.getState().fetchProducts();
      await useBatchStore.getState().fetchBatches();
    } catch (e: any) {
      // Fallback: local with manual stock restore
      refund.items.forEach(item => {
        const delta = item.unitType === "box"
          ? item.quantity * (useProductStore.getState().products.find(p => p.id === item.productId)?.qtyPerBox || 1)
          : item.quantity;
        useProductStore.getState().adjustStock(item.productId, delta);
      });
      set(s => ({ refunds: [refund, ...s.refunds] }));
      toast.error(e.message || 'Failed to create refund');
    }
  },
}));

// ─── Cash Sessions ───
interface CashSessionState {
  sessions: CashSession[];
  activeSession: CashSession | null;
  fetchSessions: () => Promise<void>;
  openSession: (session: CashSession) => Promise<void>;
  closeSession: (data: { actualCash: number; expectedCash: number; difference: number; notes: string; closedBy: string }) => Promise<void>;
  addSession: (session: CashSession) => void;
}
export const useCashSessionStore = create<CashSessionState>((set, get) => ({
  sessions: [],
  activeSession: null,
  fetchSessions: async () => {
    try {
      const res = await cashSessionApi.getAll();
      const sessions = (res.body || []).map(mapCashSession);
      set({ sessions });
      // Check for open session
      try {
        const openRes = await cashSessionApi.getOpen();
        if (openRes.body) set({ activeSession: mapCashSession(openRes.body) });
      } catch { /* no open session */ }
    } catch { /* ignore */ }
  },
  openSession: async (session) => {
    try {
      const res = await cashSessionApi.open({
        date: session.date, opening_cash: session.openingCash, opened_by: session.openedBy,
      });
      if (res.body) set({ activeSession: mapCashSession(res.body) });
      else set({ activeSession: session });
    } catch (e: any) {
      set({ activeSession: session });
      toast.error(e.message);
    }
  },
  closeSession: async (data) => {
    const active = get().activeSession;
    if (!active) return;
    try {
      await cashSessionApi.close(active.id, {
        expected_cash: data.expectedCash, actual_cash: data.actualCash,
        difference: data.difference, notes: data.notes, closed_by: data.closedBy,
      });
      const closed: CashSession = { ...active, ...data, closedAt: new Date().toISOString() };
      set({ activeSession: null, sessions: [closed, ...get().sessions] });
    } catch (e: any) {
      const closed: CashSession = { ...active, ...data, closedAt: new Date().toISOString() };
      set({ activeSession: null, sessions: [closed, ...get().sessions] });
      toast.error(e.message);
    }
  },
  addSession: (session) => set(s => ({ sessions: [session, ...s.sessions] })),
}));

// ─── Audit Log ───
interface AuditState {
  entries: AuditEntry[];
  fetchEntries: () => Promise<void>;
  log: (action: AuditAction, userId: string, userName: string, details: string) => void;
}
export const useAuditStore = create<AuditState>((set) => ({
  entries: [],
  fetchEntries: async () => {
    try {
      const res = await auditApi.getAll({ limit: 200 });
      set({ entries: (res.body || []).map(mapAudit) });
    } catch { /* ignore */ }
  },
  log: (action, userId, userName, details) => {
    const entry: AuditEntry = { id: genId(), action, userId, userName, details, createdAt: new Date().toISOString() };
    set(s => ({ entries: [entry, ...s.entries] }));
    // Fire-and-forget to BE
    auditApi.create({ action, user_id: userId, user_name: userName, details }).catch(() => {});
  },
}));

// ─── Settings ───
interface SettingsState {
  storeName: string;
  storeAddress: string;
  storePhone: string;
  /** Nama palet warna merek. Kosong = merah muda bawaan. */
  brandColor: string;
  ppnRate: number;
  bankAccounts: BankAccount[];
  labelWidth: number;
  labelHeight: number;
  fetchSettings: () => Promise<void>;
  /**
   * Hanya untuk kolom skalar. `bankAccounts` SENGAJA tidak di sini — rekening
   * punya endpoint sendiri (`addBankAccount`/`deleteBankAccount`). Dulu
   * SettingsPage memanggil `update({ bankAccounts })`, state lokal berubah
   * sehingga rekeningnya tampak tersimpan, padahal PATCH-nya tidak pernah
   * membawa kolom itu — hilang begitu halaman dimuat ulang.
   */
  update: (data: Partial<Pick<SettingsState, "storeName" | "storeAddress" | "storePhone" | "ppnRate" | "labelWidth" | "labelHeight" | "brandColor">>) => Promise<void>;
  addBankAccount: (account: BankAccount) => Promise<void>;
  deleteBankAccount: (id: string) => Promise<void>;
}
export const useSettingsStore = create<SettingsState>((set, get) => ({
  storeName: "Toko Bahan Kue Santi",
  storeAddress: "Jl. Sudirman No. 123, Jakarta",
  storePhone: "+62 812-3456-7890",
  brandColor: "",
  ppnRate: 11,
  bankAccounts: [],
  labelWidth: 40,
  labelHeight: 30,
  fetchSettings: async () => {
    try {
      const res = await settingsApi.get();
      const s = res.body!;
      set({
        storeName: s.store_name || 'BakeShop',
        storeAddress: s.store_address || '',
        storePhone: s.store_phone || '',
        brandColor: s.brand_color || '',
        ppnRate: s.ppn_rate ?? 11,
        labelWidth: s.label_width || 40,
        labelHeight: s.label_height || 30,
        bankAccounts: (s.bank_accounts || []).map((ba: any) => ({
          id: ba.id, location: ba.location ?? "store", branchName: ba.branch_name || undefined,
          bankName: ba.bank_name, accountNumber: ba.account_number, accountHolder: ba.account_holder,
        })),
      });
      // Warnanya dipasang dari server, bukan cuma dari ingatan browser —
      // kalau Bu Santi menggantinya di laptop, tablet kasir ikut berubah
      // pada pemuatan berikutnya.
      pasangBrand(s.brand_color);
    } catch { /* keep defaults */ }
  },
  // Server dulu, baru layar. Versi lama mengubah state lalu mengirim tanpa
  // menunggu dan menelan galatnya: layar bilang tersimpan, PPN baru sudah
  // terpakai di kasir, padahal server menolak. Galat dilempar ke pemanggil.
  update: async (data) => {
    await settingsApi.update({
      store_name: data.storeName, store_address: data.storeAddress,
      store_phone: data.storePhone, ppn_rate: data.ppnRate,
      label_width: data.labelWidth, label_height: data.labelHeight,
      brand_color: data.brandColor,
    });
    set(s => ({ ...s, ...data }));
    if (data.brandColor !== undefined) pasangBrand(data.brandColor);
  },
  addBankAccount: async (account) => {
    // Gagal = JANGAN tampilkan rekeningnya. Versi lama tetap menambahkannya ke
    // state walau request gagal, jadi layar bilang tersimpan sementara server
    // tidak punya apa-apa. Lempar ulang supaya pemanggil bisa menahan modal
    // tetap terbuka dengan pesan salahnya.
    await settingsApi.addBankAccount({
      location: account.location ?? "store",
      branch_id: account.branchId || undefined,
      bank_name: account.bankName, account_number: account.accountNumber, account_holder: account.accountHolder,
    });
    await get().fetchSettings();
  },
  deleteBankAccount: async (id) => {
    await settingsApi.deleteBankAccount(id);
    await get().fetchSettings();
  },
}));

// ─── Purchase Invoices (Faktur Pembelian) ───
const mapPurchaseInvoiceItem = (i: PurchaseInvoiceItemRes): PurchaseInvoiceItem => ({
  id: i.id,
  productId: i.product_id,
  productName: i.product?.name,
  productSku: i.product?.sku,
  quantity: i.quantity,
  unitType: (i.unit_type as "box" | "individual") || "individual",
  unitPrice: i.unit_price,
  expiryDate: i.expiry_date,
  batchId: i.batch_id,
  movementId: i.movement_id,
  note: i.note,
});

const mapPurchaseInvoice = (p: PurchaseInvoiceRes): PurchaseInvoice => ({
  id: p.id,
  invoiceNumber: p.invoice_number,
  supplierId: p.supplier_id,
  supplierName: p.supplier?.name,
  invoiceDate: p.invoice_date,
  dueDate: p.due_date,
  paymentTerms: p.payment_terms,
  paymentStatus: p.payment_status,
  paidAt: p.paid_at,
  subtotalAmount: p.subtotal_amount,
  ppnAmount: p.ppn_amount,
  totalAmount: p.total_amount,
  reminderSentAt: p.reminder_sent_at,
  note: p.note,
  createdBy: p.created_by,
  createdAt: p.created_at,
  items: (p.items || []).map(mapPurchaseInvoiceItem),
});

export interface FetchInvoiceParams {
  status?: "paid" | "unpaid" | "all";
  supplierId?: string;
  from?: string;
  to?: string;
  /** "due" (jatuh tempo, default) atau "invoice" (tanggal faktur). */
  dateField?: "due" | "invoice";
  /** Cari nomor faktur / supplier / catatan. */
  search?: string;
  limit?: number;
}

interface PurchaseInvoiceState {
  invoices: PurchaseInvoice[];
  /** Faktur belum lunas yang jatuh tempo ≤ 7 hari (termasuk yang sudah
   *  telat). DIPISAH dari `invoices` karena yang itu mengikuti filter UI
   *  tab Faktur — kalau notifikasi ikut membacanya, isinya berubah-ubah
   *  tergantung filter yang sedang dipilih, dan halaman lain yang juga
   *  memanggil fetchInvoices() saling menimpa. */
  dueSoonInvoices: PurchaseInvoice[];
  /** Ambil faktur jatuh tempo ≤ 7 hari untuk lonceng notifikasi +
   *  kartu "Perlu Perhatian". Tidak menyentuh `invoices`. */
  fetchDueSoonInvoices: () => Promise<void>;
  /** Total di server untuk filter aktif — bisa > invoices.length kalau
   *  kena limit. Dipakai UI untuk kasih tau "menampilkan N dari M". */
  invoiceTotal: number;
  /** Error terakhir saat fetch. Sebelumnya di-swallow diam-diam, jadi
   *  fetch gagal tidak bisa dibedakan dari "tidak ada perubahan" — itu
   *  yang bikin Bu Santi lapor "terkadang tidak update" (29 Sep 2026). */
  invoiceError: string | null;
  invoiceLoading: boolean;
  fetchInvoices: (params?: FetchInvoiceParams) => Promise<void>;
  createInvoice: (body: CreatePurchaseInvoiceBody) => Promise<PurchaseInvoice | null>;
  updateInvoice: (id: string, body: CreatePurchaseInvoiceBody) => Promise<PurchaseInvoice | null>;
  markPaid: (id: string) => Promise<void>;
  deleteInvoice: (id: string) => Promise<void>;
}

export const usePurchaseInvoiceStore = create<PurchaseInvoiceState>((set, get) => ({
  invoices: [],
  dueSoonInvoices: [],
  invoiceTotal: 0,
  invoiceError: null,
  invoiceLoading: false,
  fetchDueSoonInvoices: async () => {
    try {
      // Tanpa batas bawah — tunggakan lama tetap perlu muncul. Batas atas
      // 7 hari ke depan supaya jadi peringatan dini, bukan kabar hari-H.
      const in7 = new Date();
      in7.setDate(in7.getDate() + 7);
      const ymd = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const res = await purchaseInvoiceApi.getAll({
        status: "unpaid",
        to: ymd(in7),
        date_field: "due",
        limit: 100,
      });
      set({ dueSoonInvoices: (res.body || []).map(mapPurchaseInvoice) });
    } catch {
      // Diamkan — ini data pendukung notifikasi, bukan alur utama.
      // Kegagalan cukup berarti lonceng tidak menampilkan apa-apa.
    }
  },
  fetchInvoices: async (params) => {
    set({ invoiceLoading: true });
    try {
      const res = await purchaseInvoiceApi.getAll({
        status: params?.status,
        supplier_id: params?.supplierId,
        from: params?.from,
        to: params?.to,
        date_field: params?.dateField,
        q: params?.search,
        limit: params?.limit ?? 200,
      });
      set({
        invoices: (res.body || []).map(mapPurchaseInvoice),
        invoiceTotal: res.meta?.total ?? (res.body || []).length,
        invoiceError: null,
        invoiceLoading: false,
      });
    } catch (e) {
      set({
        invoiceError: e instanceof Error ? e.message : "Gagal memuat faktur",
        invoiceLoading: false,
      });
    }
  },
  createInvoice: async (body) => {
    try {
      const res = await purchaseInvoiceApi.create(body);
      const created = res.body ? mapPurchaseInvoice(res.body) : null;
      // Refresh list + side-effects (stock/movements/batches updated by BE)
      await Promise.all([
        get().fetchInvoices(),
        useProductStore.getState().fetchProducts(),
        useInventoryStore.getState().fetchMovements(),
        useBatchStore.getState().fetchBatches(),
      ]);
      return created;
    } catch (e: any) {
      toast.error(e.message || "Gagal menyimpan faktur");
      return null;
    }
  },
  updateInvoice: async (id, body) => {
    try {
      const res = await purchaseInvoiceApi.update(id, body);
      const updated = res.body ? mapPurchaseInvoice(res.body) : null;
      if (updated) {
        set(s => ({ invoices: s.invoices.map(inv => inv.id === id ? updated : inv) }));
        toast.success("Faktur diperbarui");
      }
      return updated;
    } catch (e: any) {
      toast.error(e.message || "Gagal memperbarui faktur");
      return null;
    }
  },
  markPaid: async (id) => {
    try {
      await purchaseInvoiceApi.markPaid(id);
      set(s => ({
        invoices: s.invoices.map(inv =>
          inv.id === id ? { ...inv, paymentStatus: "paid", paidAt: new Date().toISOString() } : inv
        ),
      }));
      toast.success("Faktur ditandai lunas");
    } catch (e: any) {
      toast.error(e.message || "Gagal update status");
    }
  },
  deleteInvoice: async (id) => {
    try {
      await purchaseInvoiceApi.delete(id);
      set(s => ({ invoices: s.invoices.filter(inv => inv.id !== id) }));
      toast.success("Faktur dihapus");
    } catch (e: any) {
      toast.error(e.message || "Gagal menghapus faktur");
    }
  },
}));

interface ExpenseState {
  expenses: ExpenseRes[];
  categories: ExpenseCategoryRes[];
  fetchExpenses: (params?: { from?: string; to?: string; categoryId?: string }) => Promise<void>;
  fetchCategories: () => Promise<void>;
  createExpense: (body: CreateExpenseBody) => Promise<ExpenseRes | null>;
  updateExpense: (id: string, body: CreateExpenseBody) => Promise<ExpenseRes | null>;
  deleteExpense: (id: string) => Promise<void>;
}

export const useExpenseStore = create<ExpenseState>((set) => ({
  expenses: [],
  categories: [],
  fetchExpenses: async (params) => {
    try {
      const res = await expenseApi.list({
        from: params?.from,
        to: params?.to,
        category_id: params?.categoryId,
        limit: 2000,
      });
      set({ expenses: res.body || [] });
    } catch { /* silent */ }
  },
  fetchCategories: async () => {
    try {
      const res = await expenseApi.listCategories(false);
      set({ categories: res.body || [] });
    } catch { /* silent */ }
  },
  createExpense: async (body) => {
    try {
      const res = await expenseApi.create(body);
      const created = res.body || null;
      if (created) {
        set(s => ({ expenses: [created, ...s.expenses] }));
        toast.success("Pengeluaran disimpan");
      }
      return created;
    } catch (e: any) {
      toast.error(e.message || "Gagal menyimpan pengeluaran");
      return null;
    }
  },
  updateExpense: async (id, body) => {
    try {
      const res = await expenseApi.update(id, body);
      const updated = res.body || null;
      if (updated) {
        set(s => ({ expenses: s.expenses.map(e => e.id === id ? updated : e) }));
        toast.success("Pengeluaran diperbarui");
      }
      return updated;
    } catch (e: any) {
      toast.error(e.message || "Gagal memperbarui pengeluaran");
      return null;
    }
  },
  deleteExpense: async (id) => {
    try {
      await expenseApi.delete(id);
      set(s => ({ expenses: s.expenses.filter(e => e.id !== id) }));
      toast.success("Pengeluaran dihapus");
    } catch (e: any) {
      toast.error(e.message || "Gagal menghapus pengeluaran");
    }
  },
}));

// ─── Redeemable Items store (Katalog Tebus Poin) ───
// Barang khusus tebus poin yang admin set manual. TERPISAH dari `useProductStore`
// (katalog jual normal). Lihat migration 000040 + entity RedeemableItem.
interface RedeemableState {
  items: RedeemableItem[];
  loading: boolean;
  fetchItems: () => Promise<void>;
  fetchActive: () => Promise<void>;
  create: (data: Omit<RedeemableItem, "id" | "redeemed" | "createdAt" | "updatedAt">) => Promise<void>;
  update: (id: string, data: Partial<Omit<RedeemableItem, "id" | "redeemed" | "createdAt" | "updatedAt">>) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

const mapRedeemable = (r: any): RedeemableItem => ({
  id: r.id,
  name: r.name,
  description: r.description || undefined,
  image: r.image || undefined,
  pointsCost: r.points_cost,
  stock: r.stock,
  redeemed: r.redeemed,
  isActive: r.is_active !== false,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const useRedeemableStore = create<RedeemableState>((set, get) => ({
  items: [],
  loading: false,
  fetchItems: async () => {
    set({ loading: true });
    try {
      const res = await redeemableApi.getAll();
      set({ items: (res.body || []).map(mapRedeemable) });
    } catch {
      /* ignore */
    } finally {
      set({ loading: false });
    }
  },
  fetchActive: async () => {
    try {
      const res = await redeemableApi.getActive();
      set({ items: (res.body || []).map(mapRedeemable) });
    } catch { /* ignore */ }
  },
  create: async (data) => {
    try {
      const res = await redeemableApi.create({
        name: data.name,
        description: data.description,
        image: data.image,
        points_cost: data.pointsCost,
        stock: data.stock,
        is_active: data.isActive,
      });
      if (res.body) set(s => ({ items: [...s.items, mapRedeemable(res.body!)].sort((a, b) => a.name.localeCompare(b.name)) }));
    } catch (e: any) {
      toast.error(e?.message || "Gagal tambah item tebus");
      throw e;
    }
  },
  update: async (id, data) => {
    const existing = get().items.find(i => i.id === id);
    if (!existing) return;
    try {
      const res = await redeemableApi.update(id, {
        name: data.name ?? existing.name,
        description: data.description ?? existing.description,
        image: data.image ?? existing.image,
        points_cost: data.pointsCost ?? existing.pointsCost,
        stock: data.stock ?? existing.stock,
        is_active: data.isActive ?? existing.isActive,
      });
      if (res.body) {
        const updated = mapRedeemable(res.body);
        set(s => ({ items: s.items.map(i => i.id === id ? updated : i) }));
      }
    } catch (e: any) {
      toast.error(e?.message || "Gagal update item tebus");
      throw e;
    }
  },
  remove: async (id) => {
    try {
      await redeemableApi.delete(id);
      set(s => ({ items: s.items.filter(i => i.id !== id) }));
    } catch (e: any) {
      toast.error(e?.message || "Gagal hapus item tebus");
      throw e;
    }
  },
}));

// ─── Hydrate stores from API after login ───
// Critical data fetched first (blocks UI); non-critical deferred after paint.
export async function hydrateStores() {
  // Critical: needed for Dashboard & POS to render
  await Promise.allSettled([
    useCategoryStore.getState().fetchCategories(),
    useProductStore.getState().fetchProducts(),
    useSettingsStore.getState().fetchSettings(),
    useOrderStore.getState().fetchOrders(),
  ]);

  // Non-critical: fetch in background after first paint
  setTimeout(() => {
    Promise.allSettled([
      useSupplierStore.getState().fetchSuppliers(),
      useInventoryStore.getState().fetchMovements(),
      useBatchStore.getState().fetchBatches(),
      useMemberStore.getState().fetchMembers(),
      useCashSessionStore.getState().fetchSessions(),
      useAuditStore.getState().fetchEntries(),
      useAuthStore.getState().fetchUsers(),
      useExpenseStore.getState().fetchCategories(),
      // Faktur jatuh tempo — supaya lonceng notifikasi + "Perlu Perhatian"
      // punya isi sejak login, bukan hanya setelah tab Faktur dibuka.
      usePurchaseInvoiceStore.getState().fetchDueSoonInvoices(),
    ]);
  }, 100);
}
