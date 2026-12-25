import { useState, useMemo, useEffect } from "react";
import { useCategoryStore, useProductStore, useInventoryStore, useBatchStore, useAuthStore, useLangStore, useSupplierStore, useSettingsStore, useNavIntentStore } from "@/stores";
import { INVENTORY_WRITE_ROLES, UNIT_OPTIONS, PAYMENT_TERMS_OPTIONS, PAYMENT_TERMS_LABELS } from "@/constants";
import { Modal } from "@/components/Modal";
import { ProductDetailModal } from "@/components/ProductDetailModal";
import { SupplierDetailModal } from "@/components/SupplierDetailModal";
import { PurchaseInvoiceTab } from "@/components/PurchaseInvoiceTab";
import { RedeemableCatalog } from "@/components/RedeemableCatalog";
import { PriceTierCatalog } from "@/components/PriceTierCatalog";
import { SearchableSelect } from "@/components/SearchableSelect";
import { useThemeClasses } from "@/hooks/useThemeClasses";
import { useDebounce } from "@/hooks/useDebounce";
import { usePageFetch } from "@/hooks/usePageFetch";
import { formatCurrency as $, formatTime, formatTimeRelative, formatDate, formatDateDMY, genId, genBatchNumber, calcDueDate, printBarcodeLabel, printBarcodeLabels } from "@/utils";
import { exportProducts } from "@/utils/export";
import { getDateRange, type DateRange, type CustomRange } from "@/utils/dateRange";
import { productApi } from "@/api";
import type { UnitType, StockMovement, PaymentTerms, PaymentStatus, UnitOfMeasure } from "@/types";
import toast from "react-hot-toast";
import {
  Package, Plus, ChevronDown, ArrowDownCircle, ArrowUpCircle, Barcode,
  LayoutGrid, AlertTriangle, Truck, Check, Receipt, Pencil, Download, Search, Printer, Trash2,
  Sliders, Gift, Tag, Activity, RefreshCw,
} from "lucide-react";

type InventoryTab = "overview" | "movements" | "expiry" | "invoices" | "suppliers" | "redeem" | "memberPricing";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function getDateLabel(dateStr: string, t: Record<string, any>): string {
  const date = new Date(dateStr);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return t.today as string;
  if (date.toDateString() === yesterday.toDateString()) return t.yesterday as string;
  return date.toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" });
}

// SKU prefix dari nama kategori — 3 huruf pertama (alphanumeric only),
// uppercase. Fallback "GEN" kalau tidak ada nama yang valid.
function skuPrefix(categoryId: string, categories: { id: string; name: string }[]): string {
  const cat = categories.find(c => c.id === categoryId);
  if (!cat) return "GEN";
  return cat.name.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() || "GEN";
}

// Async: ambil next SKU dari BE (aware soft-deleted rows supaya tidak collide
// dengan SKU yang stuck di tombstone). Fallback ke FE-side generate kalau
// API gagal (e.g. offline) — fallback hanya scan FE products, bisa collide
// dengan soft-deleted tapi minimal nggak block flow user offline.
async function fetchNextSku(
  categoryId: string,
  products: { sku: string }[],
  categories: { id: string; name: string }[]
): Promise<string> {
  const prefix = skuPrefix(categoryId, categories);
  try {
    const res = await productApi.getNextSku(prefix);
    if (res.body?.sku) return res.body.sku;
  } catch { /* fallback below */ }
  // Fallback FE-side (offline / API error)
  const existing = products
    .filter(p => p.sku.startsWith(prefix + "-"))
    .map(p => parseInt(p.sku.split("-")[1], 10))
    .filter(n => !isNaN(n));
  const next = existing.length > 0 ? Math.max(...existing) + 1 : 1;
  return `${prefix}-${String(next).padStart(3, "0")}`;
}

export function InventoryPage() {
  // Polling 30s — tab "Pergerakan Stok" jadi feed live (gak perlu refresh manual).
  // Bu Santi langsung lihat pergerakan baru saat ada penjualan / stok ditambah.
  usePageFetch([
    { key: "products",   fetch: () => useProductStore.getState().fetchProducts() },
    { key: "suppliers",  fetch: () => useSupplierStore.getState().fetchSuppliers() },
    { key: "batches",    fetch: () => useBatchStore.getState().fetchBatches() },
    { key: "movements",  fetch: () => useInventoryStore.getState().fetchMovements() },
    { key: "categories", fetch: () => useCategoryStore.getState().fetchCategories() },
  ], { pollMs: 30_000 });
  const th = useThemeClasses();
  const { t, lang } = useLangStore();
  const { categories, addCategory } = useCategoryStore();
  const products = useProductStore(s => s.products);
  const adjustStock = useProductStore(s => s.adjustStock);
  const addProduct = useProductStore(s => s.addProduct);
  const updateProduct = useProductStore(s => s.updateProduct);
  const toggleActive = useProductStore(s => s.toggleActive);
  const { movements, addMovement, updatePaymentStatus } = useInventoryStore();
  const { addBatch, consumeFIFO, getExpiringBatches, tandaiHabis } = useBatchStore();
  // Batch yang sedang ditanya "sudah habis?" di tab Kedaluwarsa.
  const [konfirmasiBatch, setKonfirmasiBatch] = useState<string | null>(null);
  const [batchDiproses, setBatchDiproses] = useState<string | null>(null);
  const batches = useBatchStore(s => s.batches);
  const user = useAuthStore(s => s.user)!;
  const canWrite = INVENTORY_WRITE_ROLES.includes(user.role);
  const { suppliers, addSupplier, updateSupplier, deleteSupplier } = useSupplierStore();
  const deleteProduct = useProductStore(s => s.deleteProduct);
  const canDeleteProduct = user.role === "superadmin" || user.role === "admin";
  const { labelWidth, labelHeight } = useSettingsStore();

  const [detailProductId, setDetailProductId] = useState<string | null>(null);
  const [detailSupplierId, setDetailSupplierId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<InventoryTab>("overview");
  const [form, setForm] = useState({
    prod: "", qty: "", unit: "individual" as UnitType, price: "", note: "", expiryDate: "",
    supplierId: "", paymentTerms: "COD" as PaymentTerms, paymentStatus: "unpaid" as PaymentStatus,
  });
  const [addProdOpen, setAddProdOpen] = useState(false);
  const defaultCatId = categories.length > 0 ? categories[0].id : "";
  const [newProd, setNewProd] = useState({
    name: "", nameId: "", sku: "", category: defaultCatId, supplier: "",
    purchasePrice: "", sellingPrice: "", memberPrice: "",
    qtyPerBox: "12", stock: "0", unit: "kg" as UnitOfMeasure, image: "", minStock: "10",
    expiryDate: "",
  });
  const [addCatOpen, setAddCatOpen] = useState(false);
  const [newCat, setNewCat] = useState({ name: "", nameId: "", color: "#F472B6" });
  const catColors = ["#F472B6", "#BE123C", "var(--color-cherry-500)", "#7D5A44", "var(--color-cherry-500)", "var(--color-cherry-500)", "var(--color-cherry-500)", "var(--color-cherry-500)", "#9B59B6", "#E74C3C"];
  const [overviewFilter, setOverviewFilter] = useState<"all" | "low" | "out" | "inactive" | "member">("all");

  // Dibuka dari kartu "Perlu Perhatian" di Beranda — langsung mendarat di tab
  // dan filter yang dimaksud, bukan di tampilan bawaan lalu user mencari
  // sendiri. Niatnya sekali pakai: dibaca lalu dikosongkan, supaya kunjungan
  // berikutnya ke halaman ini tidak ikut terfilter.
  useEffect(() => {
    const { inventoryFilter, inventoryTab } = useNavIntentStore.getState().consume();
    if (inventoryTab) setActiveTab(inventoryTab as InventoryTab);
    if (inventoryFilter) setOverviewFilter(inventoryFilter);
  }, []);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [productSearch, setProductSearch] = useState("");
  const debouncedProductSearch = useDebounce(productSearch, 150);
  const INV_PAGE_SIZE = 50;
  const [invPage, setInvPage] = useState(1);
  const [labelModalOpen, setLabelModalOpen] = useState(false);
  const [confirmDeleteProductId, setConfirmDeleteProductId] = useState<string | null>(null);
  const [labelIncludeExpiry, setLabelIncludeExpiry] = useState(false);
  const [labelExpiryDate, setLabelExpiryDate] = useState(() => {
    const d = new Date(); d.setMonth(d.getMonth() + 3);
    return d.toISOString().slice(0, 10);
  });
  const [confirmDeleteSupplierId, setConfirmDeleteSupplierId] = useState<string | null>(null);
  const [prodFormErrors, setProdFormErrors] = useState<Record<string, boolean>>({});
  const [editProdOpen, setEditProdOpen] = useState(false);
  const [editProdId, setEditProdId] = useState<string | null>(null);
  const [editProd, setEditProd] = useState({
    name: "", nameId: "", sku: "", category: defaultCatId, supplier: "",
    purchasePrice: "", sellingPrice: "", memberPrice: "",
    qtyPerBox: "12", stock: "0", unit: "kg" as UnitOfMeasure, image: "", minStock: "10",
    expiryDate: "", // ED baru; kalau diisi → auto-bikin batch tambahan
    addStock: "",  // qty yang mau ditambahkan ke stok + batch baru
  });

  // Supplier modal state
  const [supplierModal, setSupplierModal] = useState<"add" | "edit" | null>(null);
  const [editSupplierId, setEditSupplierId] = useState<string | null>(null);
  const [supForm, setSupForm] = useState({ name: "", phone: "", email: "", address: "" });

  // Stock Adjustment modal — owner: catat repack/hilang/rusak/opname.
  type AdjustReason = "repack" | "lost" | "damaged" | "opname" | "sample" | "other";
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustProductId, setAdjustProductId] = useState<string | null>(null);
  const [adjustForm, setAdjustForm] = useState<{ newStock: string; reason: AdjustReason; note: string }>({
    newStock: "", reason: "opname", note: "",
  });
  const [adjustSubmitting, setAdjustSubmitting] = useState(false);
  const adjustStockAction = useInventoryStore(s => s.adjustStock);

  // Filter pemasok — dropdown di toolbar Inventory list. Empty = semua.
  const [supplierFilter, setSupplierFilter] = useState<string>("");

  // Tab definitions
  const tabs: { id: InventoryTab; label: string; icon: React.ReactNode }[] = [
    { id: "overview", label: t.invOverview as string, icon: <LayoutGrid size={14} /> },
    { id: "movements", label: lang === "id" ? "Pergerakan Stok" : "Stock Activity", icon: <Activity size={14} /> },
    { id: "expiry", label: t.invExpiry as string, icon: <AlertTriangle size={14} /> },
    { id: "invoices", label: lang === "id" ? "Catat Faktur Barang Masuk" : "Stock-In Invoices", icon: <Receipt size={14} /> },
    { id: "suppliers", label: t.invSuppliers as string, icon: <Truck size={14} /> },
    { id: "redeem", label: lang === "id" ? "Katalog Tebus Poin" : "Redeemable Catalog", icon: <Gift size={14} /> },
    { id: "memberPricing", label: lang === "id" ? "Harga Khusus / Grosir" : "Tier Pricing", icon: <Tag size={14} /> },
  ];

  // Overview stats
  const lowStockCount = useMemo(() => products.filter(p => p.stock > 0 && p.stock <= p.minStock).length, [products]);
  const outOfStockCount = useMemo(() => products.filter(p => p.stock === 0).length, [products]);
  const inactiveCount = useMemo(() => products.filter(p => !p.isActive).length, [products]);
  const memberPriceCount = useMemo(() =>
    products.filter(p => typeof p.memberPrice === "number" && p.memberPrice > 0 && p.memberPrice < p.sellingPrice).length,
    [products]
  );

  const filteredProducts = useMemo(() => {
    let list = products;
    switch (overviewFilter) {
      case "low": list = list.filter(p => p.stock > 0 && p.stock <= p.minStock); break;
      case "out": list = list.filter(p => p.stock === 0); break;
      case "inactive": list = list.filter(p => !p.isActive); break;
      case "member": list = list.filter(p => typeof p.memberPrice === "number" && p.memberPrice > 0 && p.memberPrice < p.sellingPrice); break;
    }
    if (supplierFilter) {
      list = list.filter(p => p.supplierId === supplierFilter);
    }
    if (debouncedProductSearch.trim()) {
      const q = debouncedProductSearch.toLowerCase();
      list = list.filter(p =>
        p.name.toLowerCase().includes(q) || p.nameId.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)
      );
    }
    return list;
  }, [products, overviewFilter, supplierFilter, debouncedProductSearch]);

  // Reset page when filter or search changes
  useEffect(() => { setInvPage(1); }, [overviewFilter, supplierFilter, debouncedProductSearch]);

  const totalInvPages = Math.max(1, Math.ceil(filteredProducts.length / INV_PAGE_SIZE));
  const paginatedProducts = useMemo(
    () => filteredProducts.slice((invPage - 1) * INV_PAGE_SIZE, invPage * INV_PAGE_SIZE),
    [filteredProducts, invPage]
  );

  // Expiry data
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const expiringBatches = useMemo(() => getExpiringBatches(60), [batches, getExpiringBatches]);

  // Computed from movements (reactive)
  const unpaidInvoices = useMemo(() =>
    movements.filter(m => m.type === "in" && m.paymentStatus === "unpaid"),
    [movements]
  );
  const totalInCount = useMemo(() =>
    movements.filter(m => m.type === "in").reduce((s, m) => s + m.quantity, 0),
    [movements]
  );
  const totalOutCount = useMemo(() =>
    movements.filter(m => m.type === "out").reduce((s, m) => s + m.quantity, 0),
    [movements]
  );

  // Movement helpers
  const groupMovements = (list: StockMovement[]) => {
    const groups: { label: string; items: StockMovement[] }[] = [];
    list.forEach(m => {
      const label = getDateLabel(m.createdAt, t);
      const existing = groups.find(g => g.label === label);
      if (existing) existing.items.push(m);
      else groups.push({ label, items: [m] });
    });
    return groups;
  };

  const doAddCategory = () => {
    if (!newCat.name || !newCat.nameId) return;
    addCategory({ id: genId(), name: newCat.name, nameId: newCat.nameId, icon: "", color: newCat.color });
    setAddCatOpen(false);
    setNewCat({ name: "", nameId: "", color: "#F472B6" });
    toast.success(t.categoryAdded as string);
  };

  const doAddProduct = () => {
    const errs: Record<string, boolean> = {};
    if (!newProd.name.trim()) errs.name = true;
    if (!newProd.nameId.trim()) errs.nameId = true;
    if (!newProd.sku.trim()) errs.sku = true;
    if (Object.keys(errs).length) { setProdFormErrors(errs); return; }
    setProdFormErrors({});
    const memberPriceVal = parseInt(newProd.memberPrice);
    const prodId = genId();
    const stockQty = parseInt(newProd.stock) || 0;
    addProduct({
      id: prodId, sku: newProd.sku, name: newProd.name, nameId: newProd.nameId,
      category: newProd.category,
      ...(newProd.supplier ? { supplierId: newProd.supplier } : {}),
      purchasePrice: parseInt(newProd.purchasePrice) || 0,
      sellingPrice: parseInt(newProd.sellingPrice) || 0,
      ...(Number.isFinite(memberPriceVal) && memberPriceVal > 0 ? { memberPrice: memberPriceVal } : {}),
      qtyPerBox: parseInt(newProd.qtyPerBox) || 12,
      stock: stockQty, unit: newProd.unit,
      image: newProd.image || "", minStock: parseInt(newProd.minStock) || 10, isActive: true,
      createdAt: new Date().toISOString(),
    });
    // Auto-create an initial batch if ED + stock provided — so the expiry
    // notification (Dashboard + NotificationBell) works even when owner
    // inputs stock via Add Product instead of the Stock In tab.
    if (newProd.expiryDate && stockQty > 0) {
      addBatch({
        id: genId(),
        productId: prodId,
        quantity: stockQty,
        expiryDate: newProd.expiryDate,
        receivedAt: new Date().toISOString(),
        note: "Initial stock",
        batchNumber: genBatchNumber(),
      });
    }
    setAddProdOpen(false);
    setNewProd({ name: "", nameId: "", sku: "", category: defaultCatId, supplier: "", purchasePrice: "", sellingPrice: "", memberPrice: "", qtyPerBox: "12", stock: "0", unit: "kg", image: "", minStock: "10", expiryDate: "" });
    setProdFormErrors({});
    toast.success(t.productAdded as string);
  };

  const openAdjustStock = (productId: string) => {
    const p = products.find(pr => pr.id === productId);
    if (!p) return;
    setAdjustProductId(productId);
    setAdjustForm({ newStock: String(p.stock), reason: "opname", note: "" });
    setAdjustOpen(true);
  };

  const doAdjustStock = async () => {
    if (!adjustProductId) return;
    const newStock = parseInt(adjustForm.newStock);
    if (!Number.isFinite(newStock) || newStock < 0) {
      toast.error("Stok baru harus angka >= 0");
      return;
    }
    setAdjustSubmitting(true);
    try {
      await adjustStockAction(adjustProductId, newStock, adjustForm.reason, adjustForm.note);
      toast.success("Stok berhasil disesuaikan");
      setAdjustOpen(false);
      setAdjustProductId(null);
    } catch {
      // toast.error already shown in store
    } finally {
      setAdjustSubmitting(false);
    }
  };

  const openEditProduct = (productId: string) => {
    const p = products.find(pr => pr.id === productId);
    if (!p) return;
    setEditProdId(productId);
    setEditProd({
      name: p.name, nameId: p.nameId, sku: p.sku, category: p.category,
      supplier: p.supplierId || "",
      purchasePrice: String(p.purchasePrice), sellingPrice: String(p.sellingPrice),
      memberPrice: typeof p.memberPrice === "number" && p.memberPrice > 0 ? String(p.memberPrice) : "",
      qtyPerBox: String(p.qtyPerBox), stock: String(p.stock), unit: p.unit, image: p.image, minStock: String(p.minStock),
      expiryDate: "", addStock: "",
    });
    setEditProdOpen(true);
  };

  const doEditProduct = async () => {
    if (!editProdId || !editProd.name || !editProd.nameId || !editProd.sku) return;
    const memberPriceVal = parseInt(editProd.memberPrice);
    // 0 (or invalid) signals BE to clear member_price; positive number sets it
    const memberPriceToSend = Number.isFinite(memberPriceVal) && memberPriceVal > 0 ? memberPriceVal : 0;
    const addQty = parseInt(editProd.addStock) || 0;
    const purchasePrice = parseInt(editProd.purchasePrice) || 0;
    // Update header product. KALAU ada addQty, SKIP field stock di update —
    // biar stok di-increment via addMovement (yang juga insert audit trail +
    // batch). Cegah double-count: dulu stok di-set langsung di sini lalu
    // juga di-update lewat movement = 2x lipat.
    const productPatch: Parameters<typeof updateProduct>[1] = {
      name: editProd.name, nameId: editProd.nameId, sku: editProd.sku,
      category: editProd.category,
      supplierId: editProd.supplier,
      purchasePrice,
      sellingPrice: parseInt(editProd.sellingPrice) || 0,
      memberPrice: memberPriceToSend,
      qtyPerBox: parseInt(editProd.qtyPerBox) || 12,
      unit: editProd.unit, image: editProd.image || "", minStock: parseInt(editProd.minStock) || 10,
    };
    if (addQty === 0) {
      // No new stock — keep current value (no change to stock field).
      productPatch.stock = parseInt(editProd.stock) || 0;
    }
    await updateProduct(editProdId, productPatch);

    // Tambah Stok Baru → buat stock_movement type='in' (reason='restock').
    // BE atomic: increment products.stock + create stock_batches (kalau ED) +
    // insert stock_movements. Hasilnya: audit trail komplit di "Pergerakan
    // Terakhir" + ED ter-track untuk FIFO.
    if (addQty > 0) {
      await addMovement({
        id: genId(),
        productId: editProdId,
        type: "in" as const,
        quantity: addQty,
        unitType: "individual" as const,
        unitPrice: purchasePrice,
        note: "Tambah Stok Baru (Edit Produk)",
        expiryDate: editProd.expiryDate || undefined,
        createdAt: new Date().toISOString(),
        createdBy: user.id,
      });
    }
    setEditProdOpen(false);
    setEditProdId(null);
    toast.success(t.productUpdated as string);
  };

  const doAddSupplier = () => {
    if (!supForm.name.trim()) return;
    addSupplier({
      id: genId(), name: supForm.name.trim(), phone: supForm.phone.trim(),
      email: supForm.email.trim(), address: supForm.address.trim(),
      createdAt: new Date().toISOString(),
    });
    setSupplierModal(null);
    setSupForm({ name: "", phone: "", email: "", address: "" });
    toast.success(t.supplierAdded as string);
  };

  const doEditSupplier = () => {
    if (!editSupplierId || !supForm.name.trim()) return;
    updateSupplier(editSupplierId, {
      name: supForm.name.trim(), phone: supForm.phone.trim(),
      email: supForm.email.trim(), address: supForm.address.trim(),
    });
    setSupplierModal(null);
    setEditSupplierId(null);
    setSupForm({ name: "", phone: "", email: "", address: "" });
    toast.success(t.supplierUpdated as string);
  };

  // Render movement list (reused by stockIn & stockOut tabs)
  const renderMovementList = (list: StockMovement[], showAll: boolean, setShowAll: (v: boolean) => void, totalCount: number) => {
    const visible = showAll ? list : list.slice(0, 10);
    const grouped = groupMovements(visible);
    if (list.length === 0) {
      return (
        <div className={`py-10 text-center ${th.txm}`}>
          <Package size={36} className="mx-auto opacity-20 mb-2" />
          <p className="text-sm font-semibold">{t.noMovements}</p>
        </div>
      );
    }
    return (
      <>
        {grouped.map(group => (
          <div key={group.label}>
            <div className={`px-5 py-2 ${th.elev}`}>
              <p className={`text-xs font-bold uppercase tracking-wider ${th.txm}`}>{group.label}</p>
            </div>
            {group.items.map(m => {
              const prod = products.find(p => p.id === m.productId);
              return (
                <div key={m.id} onClick={() => setDetailProductId(m.productId)}
                  className={`flex items-center justify-between px-5 py-3 border-b last:border-0 cursor-pointer active:opacity-70 ${th.bdrSoft}`}>
                  <div className="flex items-center gap-2.5">
                    <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                      m.type === "in" ? (th.dark ? "bg-cherry-500/15" : "bg-cherry-100") : (th.dark ? "bg-[#C4504A]/15" : "bg-[#FCE4EC]")
                    }`}>
                      {m.type === "in" ? <ArrowDownCircle size={14} className="text-cherry-500" /> : <ArrowUpCircle size={14} className="text-[#C4504A]" />}
                    </div>
                    <div>
                      <p className={`text-sm font-semibold ${th.tx}`}>
                        {lang === "id" ? prod?.nameId : prod?.name}
                        <span className={`ml-1.5 ${th.txm}`}>{m.type === "in" ? "+" : "-"}{m.quantity}</span>
                      </p>
                      <p className={`text-xs ${th.txf}`}>{m.note}</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className={`text-sm font-semibold ${m.type === "in" ? "text-cherry-500" : "text-[#C4504A]"}`}>{$(m.unitPrice * m.quantity)}</p>
                    <p className={`text-xs ${th.txf}`}>{formatTime(m.createdAt)}</p>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
        {!showAll && totalCount > 10 && (
          <button onClick={() => setShowAll(true)}
            className={`w-full py-3 text-sm font-bold ${th.acc} hover:opacity-70`}>
            {t.loadMore} ({totalCount - 10})
          </button>
        )}
      </>
    );
  };

  // Tab Pergerakan Stok — feed style gabungan in+out + filter tanggal.
  // 25 Jun 2026 awalnya filter tanggal dihapus (gabung jadi 1 tab feed),
  // tapi 29 Jun 2026 Bu Santi clarify: filter yg dihapus harusnya di
  // Product Detail "Pergerakan Terakhir", bukan di tab utama ini. Restore.
  const [movementProductFilter, setMovementProductFilter] = useState("");
  const [movementsTypeFilter, setMovementsTypeFilter] = useState<"all" | "in" | "out">("all");
  const [movementsVisibleCount, setMovementsVisibleCount] = useState(30);
  const [movementDateRange, setMovementDateRange] = useState<DateRange>("all");
  const [movementCustomRange, setMovementCustomRange] = useState<CustomRange>({ from: "", to: "" });

  // Date bounds memo — derive Date objects dari dateRange + customRange.
  const movementDateBounds = useMemo(() => {
    return getDateRange(movementDateRange, movementCustomRange);
  }, [movementDateRange, movementCustomRange]);

  // Feed pergerakan stok — gabungan in+out, sorted newest first. Filter
  // product opsional, type via chip toggle, plus date range filter.
  const feedMovements = useMemo(() => {
    let list = movements.slice();
    if (movementProductFilter) {
      list = list.filter(m => m.productId === movementProductFilter);
    }
    if (movementsTypeFilter !== "all") {
      list = list.filter(m => m.type === movementsTypeFilter);
    }
    if (movementDateBounds) {
      list = list.filter(m => {
        const d = new Date(m.createdAt);
        return d >= movementDateBounds.start && d <= movementDateBounds.end;
      });
    }
    list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return list;
  }, [movements, movementProductFilter, movementsTypeFilter, movementDateBounds]);

  // Running balance map per movementId → stok setelah movement itu. Per
  // request Bu Santi 29 Jun 2026: "ga ngerti tambah/kurang tanpa tau sisa
  // stok" — banking statement pattern. Backward-derive dari products.stock
  // saat ini, traverse chronological.
  const balanceAfterByMovementId = useMemo(() => {
    const map = new Map<string, number>();
    // Group movements by product, urut kronologis (oldest first)
    const byProduct = new Map<string, StockMovement[]>();
    for (const m of movements) {
      const arr = byProduct.get(m.productId) || [];
      arr.push(m);
      byProduct.set(m.productId, arr);
    }
    for (const [pid, arr] of byProduct) {
      arr.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      const prod = products.find(p => p.id === pid);
      const currentStock = prod?.stock ?? 0;
      const totalDelta = arr.reduce((s, m) => s + (m.type === "in" ? m.quantity : -m.quantity), 0);
      let running = currentStock - totalDelta; // stok awal sebelum movement pertama
      for (const m of arr) {
        running += (m.type === "in" ? m.quantity : -m.quantity);
        map.set(m.id, running);
      }
    }
    return map;
  }, [movements, products]);

  // Aggregate feedMovements per (product + dateYMD + type + reason). Per
  // request Bu Santi 29 Jun 2026: "ga mau -1 -1 -1, mau nya count". Mis. 5x
  // sale produk X hari ini jadi 1 baris "−5 (5 transaksi)" bukan 5 baris "-1".
  interface FeedGroup {
    key: string;
    productId: string;
    productName: string;
    dateYMD: string;
    type: "in" | "out";
    reason: string;
    qty: number;
    count: number;
    lastCreatedAt: string;
    sampleMovement: StockMovement; // untuk akses note/supplierId
  }
  const feedGroups = useMemo<FeedGroup[]>(() => {
    const map = new Map<string, FeedGroup>();
    for (const m of feedMovements) {
      const dateYMD = m.createdAt.slice(0, 10);
      const reasonKey = m.reason || (m.type === "in" ? "in_default" : "out_default");
      const key = `${m.productId}|${dateYMD}|${m.type}|${reasonKey}`;
      const g = map.get(key);
      if (g) {
        g.qty += m.quantity;
        g.count += 1;
        if (m.createdAt > g.lastCreatedAt) {
          g.lastCreatedAt = m.createdAt;
          g.sampleMovement = m;
        }
      } else {
        const prod = products.find(p => p.id === m.productId);
        map.set(key, {
          key,
          productId: m.productId,
          productName: prod ? (lang === "id" ? prod.nameId : prod.name) : "",
          dateYMD,
          type: m.type,
          reason: m.reason || "",
          qty: m.quantity,
          count: 1,
          lastCreatedAt: m.createdAt,
          sampleMovement: m,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.lastCreatedAt.localeCompare(a.lastCreatedAt));
  }, [feedMovements, products, lang]);

  // Stats hari ini — visible di hero card, kasih sinyal "ada pergerakan hari
  // ini". Pakai date bounds today saja (00:00 - 23:59 local time WIB).
  const todayStats = useMemo(() => {
    const today = new Date();
    const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    let todayIn = 0, todayOut = 0, todayCount = 0;
    for (const m of movements) {
      if (movementProductFilter && m.productId !== movementProductFilter) continue;
      const d = new Date(m.createdAt);
      if (d < startToday) continue;
      todayCount += 1;
      if (m.type === "in") todayIn += m.quantity;
      else todayOut += m.quantity;
    }
    return { todayIn, todayOut, todayCount };
  }, [movements, movementProductFilter]);

  // Reason → bahasa natural untuk Bu Santi. Bukan "sale" tapi "Terjual ke
  // kasir", bukan "opname" tapi "Koreksi opname", dst.
  const reasonNatural = (m: StockMovement): string => {
    const r = (m.reason || "").toLowerCase();
    if (m.type === "in") {
      if (r === "restock") return "Stok masuk dari pemasok";
      if (r === "initial") return "Stok awal saat produk dibuat";
      if (r === "refund") return "Stok dikembalikan (refund)";
      return "Stok ditambah";
    }
    if (r === "sale") return "Terjual ke kasir";
    if (r === "repack") return "Repack jadi kemasan kecil";
    if (r === "lost") return "Hilang / dicuri";
    if (r === "damaged") return "Rusak / kedaluwarsa";
    if (r === "opname") return "Koreksi opname";
    if (r === "sample") return "Sample / promo";
    if (r === "cancel") return "Dibatalkan";
    if (r === "refund") return "Refund customer";
    return m.note || "Stok dikurangi";
  };

  const getDaysUntilExpiry = (dateStr: string) => {
    const now = new Date();
    const expiry = new Date(dateStr);
    return Math.ceil((expiry.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  };

  const inp = `w-full px-4 py-2.5 text-sm rounded-xl border ${th.inp}`;

  return (
    <div className="flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <h1 className={`text-[22px] font-black tracking-tight shrink-0 ${th.tx}`}>{t.inventory}</h1>
        <div className="flex gap-1.5 shrink-0">
          {activeTab === "overview" && (
            <>
              <button onClick={async () => { await exportProducts(products, "csv"); toast.success(t.exportSuccess as string); }}
                className={`flex items-center gap-1 px-2 py-1.5 rounded-xl text-xs font-bold ${th.elev} ${th.txm}`}>
                <Download size={11} /> CSV
              </button>
              <button onClick={async () => { await exportProducts(products, "xlsx"); toast.success(t.exportSuccess as string); }}
                className={`flex items-center gap-1 px-2 py-1.5 rounded-xl text-xs font-bold ${th.elev} ${th.txm}`}>
                <Download size={11} /> Excel
              </button>
            </>
          )}
        </div>
      </div>

      {/* Tab bar */}
      <div className="relative">
        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
          {tabs.map(tab => (
            <button key={tab.id} onClick={() => setActiveTab(tab.id)}
              className={`shrink-0 flex items-center gap-1.5 px-3.5 py-2.5 rounded-[14px] text-xs font-bold transition-all ${
                activeTab === tab.id
                  ? "text-white bg-gradient-to-r from-cherry-400 to-cherry-500"
                  : `border ${th.card} ${th.bdr} ${th.txm}`
              }`}>
              {tab.icon} {tab.label}
            </button>
          ))}
        </div>
        <div className={`absolute right-0 top-0 bottom-1 w-8 pointer-events-none bg-gradient-to-l ${th.dark ? "from-shade-bg" : "from-cherry-100"}`} />
      </div>

      {/* Admin-only action buttons — Tambah Produk is the primary action
          (solid pink, larger-weight), Tambah Kategori is secondary (outline
          pink). Previously both were equal-weight dashed outlines which
          buried the main CTA. */}
      {canWrite && activeTab === "overview" && (
        <div className="grid grid-cols-[1.5fr_1fr] gap-2.5">
          <button onClick={async () => {
              const catId = categories.length > 0 ? categories[0].id : "";
              // Buka modal dulu supaya UI responsive, lalu update SKU saat
              // datang dari BE. Hindari async tombol stuck.
              setNewProd(p => ({ ...p, category: catId, sku: "" }));
              setAddProdOpen(true);
              if (catId) {
                const sku = await fetchNextSku(catId, products, categories);
                setNewProd(p => ({ ...p, sku }));
              }
            }}
            className="press-spring py-3 rounded-2xl text-sm font-black flex items-center justify-center gap-2 text-white bg-gradient-to-br from-cherry-400 to-cherry-500 shadow-[0_4px_14px_-4px_rgba(225,29,72,0.45)]">
            <Plus size={16} strokeWidth={3} /> {t.addProduct}
          </button>
          <button onClick={() => setAddCatOpen(true)}
            className={`press-spring py-3 rounded-2xl text-sm font-bold border-2 border-cherry-300 flex items-center justify-center gap-2 ${th.acc}`}>
            <Plus size={16} strokeWidth={2.5} /> {t.addCategory}
          </button>
        </div>
      )}

      {/* ======= OVERVIEW TAB ======= */}
      {activeTab === "overview" && (
        <>
          {/* Nilai Stok — snapshot inventory valuation. Only owner/admin
              sees this (staff sebar kasir kerjanya barang masuk, bukan
              lihat modal toko). */}
          {canWrite && (() => {
            const active = products.filter(p => p.isActive);
            let totalModal = 0;
            let totalJual = 0;
            let totalItems = 0;
            // Produk berharga jual Rp 0 (stok gudang/rumah yang sengaja
            // "jangan dijual") dipisah. Kalau ikut dihitung, seluruh modalnya
            // terbaca sebagai rugi dan Potensi Gain jadi minus palsu
            // (Bu Santi, 25 Des 2026: 9 produk = −Rp 25,8 juta).
            let modalTanpaHarga = 0;
            let produkTanpaHarga = 0;
            for (const p of active) {
              totalItems += p.stock;
              if (p.sellingPrice <= 0) {
                if (p.stock > 0) {
                  modalTanpaHarga += p.purchasePrice * p.stock;
                  produkTanpaHarga += 1;
                }
                continue;
              }
              totalModal += p.purchasePrice * p.stock;
              totalJual += p.sellingPrice * p.stock;
            }
            const potensi = totalJual - totalModal;
            const margin = totalJual > 0 ? (potensi / totalJual) * 100 : 0;
            return (
              <div className={`rounded-[18px] border p-4 ${th.card} ${th.bdr}`}>
                <div className="flex items-center justify-between mb-3">
                  <p className={`text-xs font-bold uppercase tracking-wider ${th.txm}`}>Nilai Stok Saat Ini</p>
                  <p className={`text-xs ${th.txf}`}>{active.length} produk · {totalItems} item</p>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className={`rounded-xl border p-3 ${th.bdr} ${th.card2}`}>
                    <p className={`text-xs font-semibold ${th.txm}`}>Modal</p>
                    <p className={`font-display text-base font-black mt-1 ${th.tx}`} style={{ fontVariationSettings: '"wght" 800' }}>
                      {$(totalModal)}
                    </p>
                  </div>
                  <div className={`rounded-xl border p-3 ${th.bdr} ${th.card2}`}>
                    <p className={`text-xs font-semibold ${th.txm}`}>Harga Jual</p>
                    <p className={`font-display text-base font-black mt-1 ${th.tx}`} style={{ fontVariationSettings: '"wght" 800' }}>
                      {$(totalJual)}
                    </p>
                  </div>
                  <div className={`relative rounded-xl p-3 bg-gradient-to-br from-cherry-100 to-cherry-200 dark:from-cherry-500/15 dark:to-cherry-700/20 overflow-hidden`}>
                    <div
                      aria-hidden
                      className="pointer-events-none absolute -top-4 -right-3 w-16 h-16 rounded-full blur-xl opacity-60"
                      style={{ background: "radial-gradient(circle, var(--color-cherry-300) 0%, transparent 70%)" }}
                    />
                    <p className={`relative text-xs font-semibold ${th.acc}`}>Potensi Gain</p>
                    <p className={`relative font-display text-base font-black mt-1 ${th.acc}`} style={{ fontVariationSettings: '"wght" 800' }}>
                      {$(potensi)}
                    </p>
                    <p className={`relative text-xs mt-0.5 ${th.txm}`}>{margin.toFixed(1)}%</p>
                  </div>
                </div>
                {produkTanpaHarga > 0 && (
                  <div className={`mt-3 rounded-xl border border-dashed px-3 py-2.5 text-xs ${th.bdr} ${th.txm}`}>
                    <p>
                      <span className={`font-bold ${th.tx}`}>Stok belum dijual (harga jual Rp 0):</span>{" "}
                      {produkTanpaHarga} produk · modal {$(modalTanpaHarga)}
                    </p>
                    <p className={`mt-0.5 ${th.txf}`}>
                      Tidak dihitung di Potensi Gain. Total modal seluruh stok {$(totalModal + modalTanpaHarga)}.
                    </p>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Product search + filter pemasok */}
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search size={16} className={`absolute left-3.5 top-1/2 -translate-y-1/2 ${th.txf}`} />
              <input value={productSearch} onChange={e => setProductSearch(e.target.value)}
                placeholder={t.searchProducts as string}
                className={`w-full pl-10 pr-4 py-3 text-sm rounded-2xl border focus:outline-none focus:ring-2 focus:ring-cherry-500/20 font-medium ${th.inp}`} />
            </div>
            <select value={supplierFilter} onChange={e => setSupplierFilter(e.target.value)}
              className={`px-4 py-3 text-sm font-bold rounded-2xl border appearance-none cursor-pointer ${th.inp}`}>
              <option value="">{lang === "id" ? "Semua Pemasok" : "All Suppliers"}</option>
              {suppliers.map(s => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>

          {/* Filter chips — compact, inline with count badges. Replaces the
              5-tile stats grid which was cramped on mobile and mixed two
              concerns (display + filter). Now: filter only. */}
          <div className="flex flex-wrap gap-1.5">
            {[
              { l: t.all as string, v: products.length, f: "all" as const },
              { l: t.lowStock as string, v: lowStockCount, f: "low" as const, alert: lowStockCount > 0 },
              { l: t.outOfStock as string, v: outOfStockCount, f: "out" as const, alert: outOfStockCount > 0 },
              { l: t.inactive as string, v: inactiveCount, f: "inactive" as const },
              { l: "Punya Harga Member", v: memberPriceCount, f: "member" as const },
            ].map(s => {
              const active = overviewFilter === s.f;
              return (
                <button key={s.f} onClick={() => setOverviewFilter(s.f)}
                  className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-sm font-bold transition-all ${
                    active
                      ? "text-white bg-gradient-to-r from-cherry-400 to-cherry-500"
                      : `border ${th.bdr} ${s.alert ? "text-[#BE123C]" : th.txm}`
                  }`}>
                  <span>{s.l}</span>
                  <span className={`text-xs font-mono ${
                    active ? "bg-white/25 px-1.5 py-0.5 rounded-md" : "opacity-70"
                  }`}>{s.v}</span>
                </button>
              );
            })}
          </div>

          {/* Product list */}
          <div className={`rounded-[22px] border overflow-hidden ${th.card} ${th.bdr}`}>
            <div className={`px-5 py-3.5 border-b flex items-center justify-between ${th.bdr}`}>
              <div className="flex items-center gap-3">
                {canWrite && (
                  <input type="checkbox"
                    checked={filteredProducts.length > 0 && selectedIds.size === filteredProducts.length}
                    onChange={(e) => {
                      if (e.target.checked) setSelectedIds(new Set(filteredProducts.map(p => p.id)));
                      else setSelectedIds(new Set());
                    }}
                    className="w-4 h-4 rounded accent-cherry-500" />
                )}
                <p className={`text-sm font-extrabold tracking-tight ${th.tx}`}>
                  {t.product} ({filteredProducts.length})
                </p>
              </div>
              {canWrite && selectedIds.size > 0 && (
                <button onClick={() => setLabelModalOpen(true)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold ${th.accBg} ${th.acc}`}>
                  <Printer size={12} /> Print {selectedIds.size} Label
                </button>
              )}
            </div>
            {filteredProducts.length === 0 ? (
              products.length === 0 ? (
                <div className={`py-10 px-6 text-center ${th.txm}`}>
                  <Package size={40} className="mx-auto opacity-30 mb-3" />
                  <p className={`text-sm font-bold mb-1 ${th.tx}`}>
                    {lang === "id" ? "Belum ada produk" : "No products yet"}
                  </p>
                  <p className="text-xs mb-4">
                    {categories.length === 0
                      ? (lang === "id" ? "Mulai dengan tambah kategori dulu, lalu tambah produk." : "Start by adding a category, then add products.")
                      : (lang === "id" ? "Klik tombol + di atas untuk tambah produk pertama." : "Click the + button above to add the first product.")}
                  </p>
                  {canWrite && (
                    <button
                      onClick={() => categories.length === 0 ? setAddCatOpen(true) : setAddProdOpen(true)}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-cherry-400 to-cherry-500"
                    >
                      <Plus size={14} />
                      {categories.length === 0
                        ? (lang === "id" ? "Tambah Kategori" : "Add Category")
                        : (lang === "id" ? "Tambah Produk" : "Add Product")}
                    </button>
                  )}
                </div>
              ) : (
                <div className={`py-10 text-center ${th.txm}`}>
                  <Package size={36} className="mx-auto opacity-20 mb-2" />
                  <p className="text-sm font-semibold">{t.noResults}</p>
                </div>
              )
            ) : paginatedProducts.map(product => (
              <div key={product.id} onClick={() => setDetailProductId(product.id)}
                className={`flex items-center justify-between px-4 py-3 border-b last:border-0 cursor-pointer active:opacity-70 ${th.bdrSoft}`}>
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {canWrite && (
                    <input type="checkbox" checked={selectedIds.has(product.id)}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        const next = new Set(selectedIds);
                        if (e.target.checked) next.add(product.id);
                        else next.delete(product.id);
                        setSelectedIds(next);
                      }}
                      className="w-4 h-4 rounded accent-cherry-500 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className={`text-[11px] font-mono uppercase tracking-[0.14em] ${th.txf}`}>{product.sku}</p>
                    <p
                      className={`font-display text-lg font-black truncate mt-0.5 ${th.tx} ${!product.isActive ? "line-through opacity-50" : ""}`}
                      style={{ fontVariationSettings: '"wght" 900' }}
                    >
                      {lang === "id" ? product.nameId : product.name}
                    </p>
                    {product.supplierId && (() => {
                      const sup = suppliers.find(s => s.id === product.supplierId);
                      if (!sup) return null;
                      return (
                        <p className={`text-xs mt-1 font-semibold inline-flex items-center gap-1 ${th.txm}`}>
                          <Truck size={11} /> {sup.name}
                        </p>
                      );
                    })()}
                    {typeof product.memberPrice === "number" && product.memberPrice > 0 && product.memberPrice < product.sellingPrice && (
                      <p className={`text-xs mt-1 ${th.acc}`}>
                        Member {$(product.memberPrice)} · {$(product.sellingPrice)}
                        <span className={`ml-1 ${th.txm}`}>
                          (-{Math.round((1 - product.memberPrice / product.sellingPrice) * 100)}%)
                        </span>
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <div className="text-right">
                    <p className={`font-display text-2xl font-black leading-none ${
                      product.stock === 0 || product.stock <= product.minStock
                        ? "text-[#BE123C] dark:text-cherry-400"
                        : th.tx
                    }`} style={{ fontVariationSettings: '"opsz" 72, "wght" 800' }}>
                      {product.stock}
                      <span className={`text-xs font-bold ml-1 ${th.txm}`}>Stok</span>
                    </p>
                    <span className={`inline-block mt-1 text-xs font-bold px-2.5 py-1 rounded-lg ${
                      product.stock === 0 || product.stock <= product.minStock
                        ? (th.dark ? "bg-[#BE123C]/25 text-cherry-400" : "bg-[#FCE4EC] text-[#BE123C]")
                        : `${th.elev} ${th.txm}`
                    }`}>
                      {product.stock === 0 ? t.outOfStock : product.stock <= product.minStock ? t.lowStock : t.normalStock}
                    </span>
                  </div>
                  {canWrite && (
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={(e) => { e.stopPropagation(); openAdjustStock(product.id); }}
                        aria-label="Sesuaikan stok"
                        title="Sesuaikan stok (repack/hilang/opname)"
                        className={`w-7 h-7 rounded-lg flex items-center justify-center ${th.dark ? "bg-cherry-300/15 text-cherry-300" : "bg-cherry-200 text-[#BE123C]"}`}
                      >
                        <Sliders size={12} />
                      </button>
                      <button
                        onClick={(e) => { e.stopPropagation(); openEditProduct(product.id); }}
                        aria-label="Edit product"
                        className={`w-7 h-7 rounded-lg flex items-center justify-center ${th.dark ? "bg-cherry-500/15 text-cherry-500" : "bg-cherry-100 text-cherry-500"}`}
                      >
                        <Pencil size={12} />
                      </button>
                      {canDeleteProduct && (
                        <button
                          onClick={(e) => { e.stopPropagation(); setConfirmDeleteProductId(product.id); }}
                          aria-label="Delete product"
                          title="Hapus produk"
                          className={`w-7 h-7 rounded-lg flex items-center justify-center ${th.dark ? "bg-[#BE123C]/15 text-[#BE123C]" : "bg-[#FCE4EC] text-[#BE123C]"}`}
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleActive(product.id);
                          toast.success(product.isActive ? t.productHidden as string : t.productShown as string);
                        }}
                        className={`w-10 h-6 rounded-full transition-colors relative ${
                          product.isActive ? "bg-cherry-500" : (th.dark ? "bg-shade-elev" : "bg-cherry-200")
                        }`}
                        aria-label={product.isActive ? t.hideFromPOS as string : t.showInPOS as string}
                        title={product.isActive ? t.hideFromPOS as string : t.showInPOS as string}
                      >
                        <div className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                          product.isActive ? "translate-x-[18px]" : "translate-x-0.5"
                        }`} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          {filteredProducts.length > INV_PAGE_SIZE && (
            <div className={`flex items-center justify-between mt-3 px-4 py-2.5 rounded-[18px] border ${th.card} ${th.bdr}`}>
              <p className={`text-xs font-semibold ${th.txm}`}>
                {(invPage - 1) * INV_PAGE_SIZE + 1}–{Math.min(invPage * INV_PAGE_SIZE, filteredProducts.length)} / {filteredProducts.length}
              </p>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setInvPage(p => Math.max(1, p - 1))}
                  disabled={invPage === 1}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-30 ${th.bdr} border ${th.tx}`}
                >
                  Prev
                </button>
                <span className={`px-3 py-1.5 text-xs font-bold ${th.tx}`}>
                  {invPage} / {totalInvPages}
                </span>
                <button
                  onClick={() => setInvPage(p => Math.min(totalInvPages, p + 1))}
                  disabled={invPage >= totalInvPages}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-30 ${th.bdr} border ${th.tx}`}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* ======= STOCK IN / FAKTUR MASUK TAB ======= */}
      {activeTab === "movements" && (
        <>
          {/* Auto-refresh banner — sinyal "sistem hidup" untuk Bu Santi.
              Polling 30s di-handle via usePageFetch pollMs:30_000 di atas. */}
          <div className={`rounded-[18px] border p-3 ${th.card2} ${th.bdr} flex items-center gap-2`}>
            <RefreshCw size={14} className={`${th.acc} shrink-0`} />
            <p className={`text-sm ${th.txm}`}>
              <strong className={th.tx}>Update otomatis tiap 30 detik.</strong> Setiap penjualan di kasir atau perubahan stok akan langsung tampil di sini.
            </p>
          </div>

          {/* Hero hari ini — Bu Santi langsung lihat aktivitas hari ini.
              2 stat besar: masuk vs keluar. Empty kalau belum ada gerakan. */}
          <div className={`rounded-[22px] border p-4 ${th.card} ${th.bdr}`}>
            <p className={`text-xs font-bold uppercase tracking-wider mb-3 ${th.txm}`}>Hari Ini</p>
            {todayStats.todayCount === 0 ? (
              <p className={`text-base ${th.txm}`}>Belum ada pergerakan hari ini.</p>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div className="flex items-center gap-3">
                  <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${th.dark ? "bg-cherry-500/15" : "bg-cherry-100"}`}>
                    <ArrowDownCircle size={22} className={th.acc} />
                  </div>
                  <div>
                    <p className={`font-display text-2xl font-black ${th.acc}`} style={{ fontVariationSettings: '"wght" 900' }}>
                      +{todayStats.todayIn}
                    </p>
                    <p className={`text-sm ${th.txm}`}>masuk</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${th.dark ? "bg-[#C4504A]/15" : "bg-[#FCE4EC]"}`}>
                    <ArrowUpCircle size={22} className="text-[#C4504A]" />
                  </div>
                  <div>
                    <p className="font-display text-2xl font-black text-[#BE123C] dark:text-cherry-400" style={{ fontVariationSettings: '"wght" 900' }}>
                      −{todayStats.todayOut}
                    </p>
                    <p className={`text-sm ${th.txm}`}>keluar</p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Chip toggle + date filter + product filter opsional */}
          <div className={`rounded-[18px] border p-3 ${th.card} ${th.bdr} space-y-2.5`}>
            <div className="flex gap-1.5">
              {([
                { key: "all" as const, label: "Semua" },
                { key: "in" as const, label: "Masuk" },
                { key: "out" as const, label: "Keluar" },
              ]).map(opt => (
                <button
                  key={opt.key}
                  onClick={() => { setMovementsTypeFilter(opt.key); setMovementsVisibleCount(30); }}
                  className={`flex-1 min-h-[40px] rounded-xl text-sm font-bold transition-all ${
                    movementsTypeFilter === opt.key
                      ? "text-white bg-gradient-to-r from-cherry-400 to-cherry-500"
                      : `border ${th.bdr} ${th.txm}`
                  }`}>
                  {opt.label}
                </button>
              ))}
            </div>
            {/* Date filter — restore 29 Jun 2026 per Bu Santi clarify. */}
            <div className="flex flex-wrap items-center gap-2">
              <select value={movementDateRange} onChange={e => { setMovementDateRange(e.target.value as DateRange); setMovementsVisibleCount(30); }}
                aria-label="Filter periode"
                className={`px-3 py-2 text-sm font-bold rounded-lg border ${th.inp}`}>
                <option value="today">Hari Ini</option>
                <option value="yesterday">Kemarin</option>
                <option value="week">Minggu Ini</option>
                <option value="month">Bulan Ini</option>
                <option value="all">Semua</option>
                <option value="custom">Pilih Tanggal</option>
              </select>
              {movementDateRange === "custom" && (
                <>
                  <input type="date" value={movementCustomRange.from} max={movementCustomRange.to || undefined}
                    onChange={e => setMovementCustomRange(r => ({ ...r, from: e.target.value }))}
                    aria-label="Tanggal awal"
                    className={`px-3 py-2 text-sm font-bold rounded-lg border ${th.inp}`} />
                  <span className={`text-sm ${th.txm}`}>s/d</span>
                  <input type="date" value={movementCustomRange.to} min={movementCustomRange.from || undefined}
                    onChange={e => setMovementCustomRange(r => ({ ...r, to: e.target.value }))}
                    aria-label="Tanggal akhir"
                    className={`px-3 py-2 text-sm font-bold rounded-lg border ${th.inp}`} />
                </>
              )}
            </div>
            <SearchableSelect
              value={movementProductFilter}
              onChange={setMovementProductFilter}
              options={products.map(p => ({ id: p.id, label: `${lang === "id" ? p.nameId : p.name} (${p.sku})` }))}
              placeholder={lang === "id" ? "Cari produk tertentu (opsional)…" : "Find specific product (optional)…"}
            />
          </div>

          {/* Feed pergerakan — newest first, no date filter, scroll for more */}
          <div className={`rounded-[22px] border overflow-hidden ${th.card} ${th.bdr}`}>
            <div className={`px-5 py-3.5 border-b ${th.bdr} flex items-center justify-between`}>
              <p className={`text-base font-extrabold tracking-tight inline-flex items-center gap-2 ${th.tx}`}>
                <Activity size={16} className={th.acc} /> Pergerakan Stok
              </p>
              <p className={`text-sm ${th.txm}`}>
                {feedGroups.length} aktivitas
                {feedMovements.length !== feedGroups.length && (
                  <span className={`ml-1 ${th.txf}`}>({feedMovements.length} catatan)</span>
                )}
              </p>
            </div>
            {feedGroups.length === 0 ? (
              <div className={`py-12 text-center ${th.txm}`}>
                <Activity size={40} className="mx-auto opacity-20 mb-3" />
                <p className="text-base font-bold mb-1">Belum ada pergerakan</p>
                <p className="text-sm">
                  {movementsTypeFilter === "in"
                    ? "Tambah stok via Edit Produk untuk catat di sini."
                    : movementsTypeFilter === "out"
                    ? "Setiap penjualan di Kasir otomatis tercatat di sini."
                    : "Aktivitas barang masuk dan keluar akan muncul di sini secara otomatis."}
                </p>
              </div>
            ) : (
              <>
                {feedGroups.slice(0, movementsVisibleCount).map((g, idx) => {
                  const isIn = g.type === "in";
                  const balanceAfter = balanceAfterByMovementId.get(g.sampleMovement.id);
                  const prod = products.find(p => p.id === g.productId);
                  const minStock = prod?.minStock ?? 0;
                  const isLow = balanceAfter !== undefined && balanceAfter <= minStock && balanceAfter > 0;
                  const isEmpty = balanceAfter !== undefined && balanceAfter <= 0;
                  return (
                    <div
                      key={g.key}
                      onClick={() => setDetailProductId(g.productId)}
                      className={`flex items-start gap-3 px-5 py-3.5 cursor-pointer active:opacity-70 ${idx > 0 ? `border-t ${th.bdrSoft}` : ""}`}>
                      <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                        isIn
                          ? (th.dark ? "bg-cherry-500/15" : "bg-cherry-100")
                          : (th.dark ? "bg-[#C4504A]/15" : "bg-[#FCE4EC]")
                      }`}>
                        {isIn ? <ArrowDownCircle size={18} className={th.acc} /> : <ArrowUpCircle size={18} className="text-[#C4504A]" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className={`text-base font-bold truncate ${th.tx}`}>
                          {g.productName}
                          <span className={`ml-2 font-display font-black ${isIn ? th.acc : "text-[#BE123C] dark:text-cherry-400"}`}>
                            {isIn ? "+" : "−"}{g.qty}
                          </span>
                          {g.count > 1 && (
                            <span className={`ml-1.5 text-sm font-semibold ${th.txm}`}>
                              ({g.count} transaksi)
                            </span>
                          )}
                        </p>
                        <p className={`text-sm mt-0.5 ${th.txm}`}>
                          {reasonNatural(g.sampleMovement)} · {formatDateDMY(g.lastCreatedAt)} · {formatTime(g.lastCreatedAt, "id")}
                        </p>
                        {balanceAfter !== undefined && (
                          <p className={`text-sm mt-1 font-semibold inline-flex items-center gap-1 ${
                            isEmpty ? "text-[#BE123C] dark:text-cherry-400"
                            : isLow ? "text-[#BE123C] dark:text-cherry-400"
                            : th.tx
                          }`}>
                            <span className={th.txf}>→ Sisa stok:</span>
                            <span className="font-display font-black">{balanceAfter}</span>
                            {isEmpty && <span className="text-xs font-bold">(habis)</span>}
                            {!isEmpty && isLow && <span className="text-xs font-bold">(menipis)</span>}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
                {movementsVisibleCount < feedGroups.length && (
                  <button
                    onClick={() => setMovementsVisibleCount(c => c + 30)}
                    className={`w-full py-4 text-base font-bold ${th.acc} border-t ${th.bdrSoft}`}>
                    Lihat lebih banyak ({feedGroups.length - movementsVisibleCount} lagi)
                  </button>
                )}
              </>
            )}
          </div>
        </>
      )}

      {/* ======= EXPIRY TAB ======= */}
      {activeTab === "expiry" && (
        <>
          {expiringBatches.length === 0 ? (
            <div className={`text-center py-16 ${th.txm}`}>
              <AlertTriangle size={40} className="mx-auto opacity-20 mb-3" />
              <p className="font-semibold text-sm">{t.noExpiryAlerts}</p>
            </div>
          ) : (
            <div className={`rounded-[22px] border overflow-hidden ${th.card} ${th.bdr}`}>
              <div className={`px-5 py-3.5 border-b ${th.bdr}`}>
                <p className={`text-sm font-extrabold tracking-tight ${th.tx}`}>
                  {t.expiryAlerts} ({expiringBatches.length})
                </p>
              </div>
              {expiringBatches.map(batch => {
                const product = products.find(p => p.id === batch.productId);
                const days = getDaysUntilExpiry(batch.expiryDate);
                const isExpired = days <= 0;
                const isUrgent = days > 0 && days <= 14;

                const tanya = konfirmasiBatch === batch.id;
                return (
                  <div key={batch.id} className={`border-b last:border-0 ${th.bdrSoft}`}>
                  <div onClick={() => product && setDetailProductId(product.id)}
                    className="flex items-center justify-between gap-3 px-4 py-3 cursor-pointer active:opacity-70">
                    <div className="min-w-0 flex-1">
                      <p
                        className={`font-display text-base font-black truncate ${th.tx}`}
                        style={{ fontVariationSettings: '"wght" 800' }}
                      >
                        {product ? (lang === "id" ? product.nameId : product.name) : batch.productId}
                      </p>
                      <p className={`text-xs ${th.txf} mt-0.5`}>
                        {batch.batchNumber} · {batch.quantity} {product?.unit || "pcs"}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className={`text-xs font-mono ${th.txm}`}>
                        {new Date(batch.expiryDate).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" })}
                      </p>
                      <span className={`text-base font-black px-2.5 py-1 rounded-lg ${
                        isExpired || isUrgent
                          ? (th.dark ? "bg-[#BE123C]/20 text-[#BE123C]" : "bg-[#FCE4EC] text-[#BE123C]")
                          : "text-[#BE123C]"
                      }`}>
                        {isExpired ? t.alreadyExpired : `${t.expiringIn} ${days} ${t.days}`}
                      </span>
                    </div>
                    {canWrite && !tanya && (
                      <button
                        type="button"
                        onClick={e => { e.stopPropagation(); setKonfirmasiBatch(batch.id); }}
                        className={`shrink-0 px-3 py-2 rounded-xl border text-sm font-bold ${th.bdr} ${th.txm}`}
                        aria-label={`Keluarkan ${product ? product.nameId : "batch"} dari peringatan`}>
                        Sudah habis
                      </button>
                    )}
                  </div>
                  {/* Konfirmasi menyebut akibatnya: hilang dari daftar, stok
                      produk TIDAK berubah. Batch tetap tersimpan sebagai riwayat. */}
                  {tanya && (
                    <div className={`mx-4 mb-3 rounded-xl border p-3 ${th.bdr} ${th.card2}`} role="alert">
                      <p className={`text-sm font-bold ${th.tx}`}>Barang ini sudah tidak ada di rak?</p>
                      <p className={`text-sm mt-0.5 ${th.txm}`}>
                        Peringatannya hilang dari daftar. Angka stok produk tidak berubah; kalau stoknya juga perlu dikoreksi, pakai Sesuaikan Stok.
                      </p>
                      <div className="flex gap-2 mt-2.5">
                        <button
                          type="button"
                          disabled={batchDiproses === batch.id}
                          onClick={async () => {
                            setBatchDiproses(batch.id);
                            try {
                              await tandaiHabis(batch.id);
                              setKonfirmasiBatch(null);
                              toast.success("Dikeluarkan dari peringatan kedaluwarsa");
                            } catch {
                              toast.error("Gagal menyimpan. Coba lagi.");
                            } finally {
                              setBatchDiproses(null);
                            }
                          }}
                          className="px-4 py-2 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-cherry-400 to-cherry-500 disabled:opacity-50">
                          {batchDiproses === batch.id ? "Menyimpan..." : "Ya, sudah habis"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setKonfirmasiBatch(null)}
                          className={`px-4 py-2 rounded-xl text-sm font-bold ${th.elev} ${th.txm}`}>
                          Batal
                        </button>
                      </div>
                    </div>
                  )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* ======= PURCHASE INVOICES TAB ======= */}
      {activeTab === "invoices" && <PurchaseInvoiceTab />}

      {/* ======= SUPPLIERS TAB ======= */}
      {activeTab === "suppliers" && (
        <>
          {/* Unpaid Invoices */}
          {unpaidInvoices.length > 0 && (
            <div className={`rounded-[22px] border overflow-hidden ${th.card} ${th.bdr}`}>
              <div className={`px-5 py-3.5 border-b ${th.bdr} flex items-center gap-2`}>
                <Receipt size={14} className="text-cherry-500" />
                <p className={`text-sm font-extrabold tracking-tight ${th.tx}`}>{t.unpaidInvoices} ({unpaidInvoices.length})</p>
              </div>
              {unpaidInvoices.map(inv => {
                const prod = products.find(p => p.id === inv.productId);
                const sup = suppliers.find(s => s.id === inv.supplierId);
                const isOverdue = inv.dueDate ? new Date(inv.dueDate) < new Date() : false;
                return (
                  <div key={inv.id} className={`flex items-center justify-between px-4 py-3 border-b last:border-0 ${th.bdrSoft}`}>
                    <div className="min-w-0 flex-1">
                      <p className={`text-sm font-bold truncate ${th.tx}`}>{sup?.name || "\u2014"}</p>
                      <p className={`text-xs ${th.txf}`}>
                        {lang === "id" ? prod?.nameId : prod?.name} · {inv.quantity} · {$(inv.unitPrice * inv.quantity)}
                      </p>
                      <p className={`text-xs ${isOverdue ? "text-[#BE123C] font-bold" : th.txm}`}>
                        {t.dueDate}: {inv.dueDate ? formatDate(inv.dueDate) : "\u2014"}
                        {isOverdue && ` · ${t.overdue}`}
                      </p>
                    </div>
                    {canWrite && (
                      <button onClick={() => { updatePaymentStatus(inv.id, "paid"); toast.success(t.paid as string); }}
                        className={`shrink-0 ml-3 px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 ${
                          th.dark ? "bg-cherry-500/15 text-cherry-500" : "bg-cherry-100 text-cherry-500"
                        }`}>
                        <Check size={12} /> {t.markAsPaid}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {unpaidInvoices.length === 0 && (
            <div className={`rounded-[18px] border p-3.5 flex items-center gap-2 ${th.card} ${th.bdr}`}>
              <Check size={14} className="text-cherry-500" />
              <p className={`text-sm font-semibold ${th.txm}`}>{t.noUnpaid}</p>
            </div>
          )}

          {/* Supplier list */}
          <div className="flex items-center justify-between">
            <p className={`text-sm font-extrabold tracking-tight ${th.tx}`}>{t.suppliers}</p>
            {canWrite && (
              <button onClick={() => { setSupplierModal("add"); setSupForm({ name: "", phone: "", email: "", address: "" }); }}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-cherry-400 to-cherry-500">
                <Plus size={13} /> {t.addSupplier}
              </button>
            )}
          </div>

          {suppliers.length === 0 ? (
            <div className={`rounded-[22px] border p-8 text-center ${th.card} ${th.bdr}`}>
              <Truck size={36} className={`mx-auto opacity-20 mb-2 ${th.txm}`} />
              <p className={`text-sm font-semibold ${th.txm}`}>{t.noSuppliers}</p>
            </div>
          ) : (
            <div className={`rounded-[22px] border overflow-hidden ${th.card} ${th.bdr}`}>
              {suppliers.map((sup, i) => (
                <div key={sup.id} onClick={() => setDetailSupplierId(sup.id)}
                  className={`px-5 py-3.5 cursor-pointer active:opacity-70 ${i > 0 ? `border-t ${th.bdr}` : ""}`}>
                  <div className="flex items-center justify-between">
                    <div className="min-w-0 flex-1">
                      <p className={`text-sm font-bold ${th.tx}`}>{sup.name}</p>
                      <p className={`text-xs ${th.txm}`}>
                        {sup.phone}{sup.email ? ` · ${sup.email}` : ""}
                      </p>
                      {sup.address && <p className={`text-xs mt-0.5 ${th.txf}`}>{sup.address}</p>}
                    </div>
                    {canWrite && (
                      <div className="flex gap-1.5 shrink-0 ml-3">
                        <button onClick={(e) => {
                          e.stopPropagation();
                          setEditSupplierId(sup.id);
                          setSupForm({ name: sup.name, phone: sup.phone, email: sup.email, address: sup.address });
                          setSupplierModal("edit");
                        }}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-bold ${th.dark ? "bg-cherry-500/15 text-cherry-500" : "bg-cherry-100 text-cherry-500"}`}>
                          {t.editSupplier}
                        </button>
                        {confirmDeleteSupplierId === sup.id ? (
                          <div className="flex gap-1.5" onClick={e => e.stopPropagation()}>
                            <button onClick={() => setConfirmDeleteSupplierId(null)}
                              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border ${th.bdr} ${th.txm}`}>
                              {t.cancel}
                            </button>
                            <button onClick={() => { deleteSupplier(sup.id); setConfirmDeleteSupplierId(null); toast.success(t.supplierDeleted as string); }}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-bold text-white bg-[#C4504A]">
                              {t.confirm}
                            </button>
                          </div>
                        ) : (
                          <button onClick={(e) => { e.stopPropagation(); setConfirmDeleteSupplierId(sup.id); }}
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-bold ${th.dark ? "bg-[#C4504A]/15 text-[#C4504A]" : "bg-[#FCE4EC] text-[#C4504A]"}`}>
                            {t.deleteSupplier}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* ======= REDEEMABLE CATALOG TAB ======= */}
      {activeTab === "redeem" && (
        <RedeemableCatalog canWrite={canWrite} />
      )}

      {/* ======= MEMBER PRICING TAB ======= */}
      {activeTab === "memberPricing" && (
        <PriceTierCatalog canWrite={canWrite} />
      )}


      {/* ======= MODALS ======= */}


      {/* Add Product modal */}
      <Modal open={addProdOpen} onClose={() => setAddProdOpen(false)} title={t.addProduct as string}>
        <div className="flex flex-col gap-3">
          <div>
            <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{t.productName}</p>
            <input value={newProd.name} onChange={e => { setNewProd({ ...newProd, name: e.target.value }); setProdFormErrors(p => ({ ...p, name: false })); }}
              className={`${inp} ${prodFormErrors.name ? "!border-[#BE123C]" : ""}`} />
            {prodFormErrors.name && <p className="text-[#BE123C] text-xs mt-1 font-medium">{t.required}</p>}
          </div>
          <div>
            <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{t.productNameId}</p>
            <input value={newProd.nameId} onChange={e => { setNewProd({ ...newProd, nameId: e.target.value }); setProdFormErrors(p => ({ ...p, nameId: false })); }}
              className={`${inp} ${prodFormErrors.nameId ? "!border-[#BE123C]" : ""}`} />
            {prodFormErrors.nameId && <p className="text-[#BE123C] text-xs mt-1 font-medium">{t.required}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{t.sku}</p>
              <input value={newProd.sku} onChange={e => { setNewProd({ ...newProd, sku: e.target.value }); setProdFormErrors(p => ({ ...p, sku: false })); }}
                className={`${inp} ${prodFormErrors.sku ? "!border-[#BE123C]" : ""}`} />
              {prodFormErrors.sku && <p className="text-[#BE123C] text-xs mt-1 font-medium">{t.required}</p>}
            </div>
            <div>
              <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{lang === "id" ? "Kategori" : "Category"}</p>
              <SearchableSelect
                value={newProd.category}
                onChange={async (cat) => {
                  // Set kategori immediate, kosongkan SKU sambil await BE.
                  setNewProd(p => ({ ...p, category: cat, sku: "" }));
                  const sku = await fetchNextSku(cat, products, categories);
                  setNewProd(p => ({ ...p, sku }));
                }}
                placeholder={lang === "id" ? "Pilih kategori" : "Select category"}
                options={categories.map(c => ({
                  id: c.id,
                  label: lang === "id" ? c.nameId : c.name,
                }))}
              />
            </div>
          </div>
          {/* Supplier (optional) */}
          <div>
            <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>
              {lang === "id" ? "Supplier Utama" : "Primary Supplier"}{" "}
              <span className={`font-normal ${th.txm}`}>({lang === "id" ? "opsional" : "optional"})</span>
            </p>
            <SearchableSelect
              value={newProd.supplier}
              onChange={(sup) => setNewProd({ ...newProd, supplier: sup })}
              placeholder={lang === "id" ? "Tidak ada supplier" : "No supplier"}
              options={suppliers.map(s => ({ id: s.id, label: s.name, subtitle: s.phone || "" }))}
            />
          </div>
          {/* Pricing */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{t.purchasePrice}</p>
              <input type="number" value={newProd.purchasePrice} onChange={e => setNewProd({ ...newProd, purchasePrice: e.target.value })}
                className={inp} min="0" />
            </div>
            <div>
              <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{t.sellingPrice}</p>
              <input type="number" value={newProd.sellingPrice} onChange={e => setNewProd({ ...newProd, sellingPrice: e.target.value })}
                className={inp} min="0" />
            </div>
          </div>
          {/* Member price */}
          <div>
            <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>💎 Harga Member <span className={`font-normal ${th.txm}`}>(opsional)</span></p>
            <input type="number" value={newProd.memberPrice} onChange={e => setNewProd({ ...newProd, memberPrice: e.target.value })}
              className={inp} min="0" placeholder="Kosongkan = sama dengan harga jual" />
            {newProd.memberPrice && newProd.sellingPrice && parseInt(newProd.memberPrice) > 0 && (() => {
              const purchase = parseInt(newProd.purchasePrice) || 0;
              const member = parseInt(newProd.memberPrice) || 0;
              const sell = parseInt(newProd.sellingPrice) || 0;
              const memberMargin = purchase > 0 ? ((member - purchase) / purchase * 100) : 0;
              const memberDiscount = sell > 0 ? ((sell - member) / sell * 100) : 0;
              return (
                <p className={`text-xs mt-1 font-medium ${memberMargin < 0 ? "text-[#BE123C]" : memberMargin < 10 ? "text-cherry-500" : th.acc}`}>
                  Diskon member: {memberDiscount.toFixed(1)}% · Margin member: {memberMargin.toFixed(1)}%
                </p>
              );
            })()}
          </div>
          {/* Box price hint */}
          {newProd.sellingPrice && newProd.qtyPerBox && (
            <p className={`text-xs -mt-1 font-medium ${th.acc}`}>
              {t.boxPrice}: {$((parseInt(newProd.sellingPrice) || 0) * (parseInt(newProd.qtyPerBox) || 0))}
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{t.qtyPerBox}</p>
              <input type="number" value={newProd.qtyPerBox} onChange={e => setNewProd({ ...newProd, qtyPerBox: e.target.value })}
                className={inp} min="1" />
            </div>
            <div className="relative">
              <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{t.unitLabel}</p>
              <select value={newProd.unit} onChange={e => setNewProd({ ...newProd, unit: e.target.value as UnitOfMeasure })}
                className={`w-full px-4 py-2.5 text-sm rounded-xl border appearance-none ${th.inp}`}>
                {UNIT_OPTIONS.map(u => <option key={u} value={u}>{u}</option>)}
              </select>
              <ChevronDown size={14} className={`absolute right-4 bottom-3 ${th.txf}`} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{lang === "id" ? "Stok Awal" : "Initial Stock"}</p>
              <input type="number" value={newProd.stock} onChange={e => setNewProd({ ...newProd, stock: e.target.value })}
                className={inp} min="0" />
            </div>
            <div>
              <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{t.minStockLabel}</p>
              <input type="number" value={newProd.minStock} onChange={e => setNewProd({ ...newProd, minStock: e.target.value })}
                className={inp} min="0" />
            </div>
          </div>
          {/* Tanggal Kadaluarsa — optional. Kalau diisi + Stok Awal > 0,
              sistem auto-bikin batch dengan ED itu sehingga notifikasi
              "Segera Kadaluarsa" trigger 30 hari sebelum tanggal. */}
          <div>
            <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>
              Tanggal Kadaluarsa <span className={`font-normal ${th.txm}`}>(opsional)</span>
            </p>
            <input type="date" value={newProd.expiryDate}
              onChange={e => setNewProd({ ...newProd, expiryDate: e.target.value })}
              className={inp} />
            <p className={`text-xs mt-1 ${th.txf}`}>
              Notifikasi otomatis muncul 30 hari sebelum tanggal ini.
            </p>
          </div>
          <div className="flex gap-2 mt-1">
            <button onClick={() => setAddProdOpen(false)} className={`flex-1 py-3 rounded-2xl text-sm font-bold border ${th.bdr} ${th.txm}`}>{t.cancel}</button>
            <button onClick={doAddProduct} disabled={!newProd.name || !newProd.nameId || !newProd.sku}
              className="flex-1 py-3 rounded-2xl text-sm font-bold text-white bg-gradient-to-r from-cherry-400 to-cherry-500 disabled:opacity-40">{t.save}</button>
          </div>
        </div>
      </Modal>

      {/* Add Category modal */}
      <Modal open={addCatOpen} onClose={() => setAddCatOpen(false)} title={t.addCategory as string}>
        <div className="flex flex-col gap-3">
          <div>
            <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{t.categoryName}</p>
            <input value={newCat.name} onChange={e => setNewCat({ ...newCat, name: e.target.value })}
              className={inp} />
          </div>
          <div>
            <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{t.categoryNameId}</p>
            <input value={newCat.nameId} onChange={e => setNewCat({ ...newCat, nameId: e.target.value })}
              className={inp} />
          </div>
          <div>
            <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{t.categoryColor}</p>
            <div className="flex flex-wrap gap-2">
              {catColors.map(c => (
                <button key={c} onClick={() => setNewCat({ ...newCat, color: c })}
                  className={`w-8 h-8 rounded-xl border-2 ${newCat.color === c ? "border-current scale-110" : "border-transparent"}`}
                  style={{ background: c }} />
              ))}
            </div>
          </div>
          <div className="flex gap-2 mt-1">
            <button onClick={() => setAddCatOpen(false)} className={`flex-1 py-3 rounded-2xl text-sm font-bold border ${th.bdr} ${th.txm}`}>{t.cancel}</button>
            <button onClick={doAddCategory} disabled={!newCat.name || !newCat.nameId}
              className="flex-1 py-3 rounded-2xl text-sm font-bold text-white bg-gradient-to-r from-cherry-400 to-cherry-500 disabled:opacity-40">{t.save}</button>
          </div>
        </div>
      </Modal>

      {/* Supplier Add/Edit modal */}
      <Modal open={!!supplierModal} onClose={() => { setSupplierModal(null); setEditSupplierId(null); }}
        title={(supplierModal === "edit" ? t.editSupplier : t.addSupplier) as string}>
        <div className="flex flex-col gap-3">
          <div>
            <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{t.supplierName}</p>
            <input value={supForm.name} onChange={e => setSupForm({ ...supForm, name: e.target.value })}
              className={inp} />
          </div>
          <div>
            <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{t.supplierPhone}</p>
            <input value={supForm.phone} onChange={e => setSupForm({ ...supForm, phone: e.target.value })}
              className={inp} type="tel" />
          </div>
          <div>
            <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{t.supplierEmail}</p>
            <input value={supForm.email} onChange={e => setSupForm({ ...supForm, email: e.target.value })}
              className={inp} type="email" />
          </div>
          <div>
            <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{t.supplierAddress}</p>
            <textarea value={supForm.address} onChange={e => setSupForm({ ...supForm, address: e.target.value })} rows={2}
              className={`w-full px-4 py-2.5 text-sm rounded-xl border resize-none ${th.inp}`} />
          </div>
          <div className="flex gap-2 mt-1">
            <button onClick={() => { setSupplierModal(null); setEditSupplierId(null); }}
              className={`flex-1 py-3 rounded-2xl text-sm font-bold border ${th.bdr} ${th.txm}`}>{t.cancel}</button>
            <button onClick={supplierModal === "edit" ? doEditSupplier : doAddSupplier}
              disabled={!supForm.name.trim()}
              className="flex-1 py-3 rounded-2xl text-sm font-bold text-white bg-gradient-to-r from-cherry-400 to-cherry-500 disabled:opacity-40">{t.save}</button>
          </div>
        </div>
      </Modal>
      {/* Edit Product modal */}
      <Modal open={editProdOpen} onClose={() => setEditProdOpen(false)} title={t.editProduct as string}>
        <div className="flex flex-col gap-3">
          <div>
            <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{t.productName}</p>
            <input value={editProd.name} onChange={e => setEditProd({ ...editProd, name: e.target.value })}
              className={inp} />
          </div>
          <div>
            <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{t.productNameId}</p>
            <input value={editProd.nameId} onChange={e => setEditProd({ ...editProd, nameId: e.target.value })}
              className={inp} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{t.sku}</p>
              <input value={editProd.sku} onChange={e => setEditProd({ ...editProd, sku: e.target.value })}
                className={inp} />
            </div>
            <div>
              <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{lang === "id" ? "Kategori" : "Category"}</p>
              <SearchableSelect
                value={editProd.category}
                onChange={(cat) => setEditProd({ ...editProd, category: cat })}
                placeholder={lang === "id" ? "Pilih kategori" : "Select category"}
                options={categories.map(c => ({
                  id: c.id,
                  label: lang === "id" ? c.nameId : c.name,
                }))}
              />
            </div>
          </div>
          {/* Supplier (optional) */}
          <div>
            <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>
              {lang === "id" ? "Supplier Utama" : "Primary Supplier"}{" "}
              <span className={`font-normal ${th.txm}`}>({lang === "id" ? "opsional" : "optional"})</span>
            </p>
            <SearchableSelect
              value={editProd.supplier}
              onChange={(sup) => setEditProd({ ...editProd, supplier: sup })}
              placeholder={lang === "id" ? "Tidak ada supplier" : "No supplier"}
              options={suppliers.map(s => ({ id: s.id, label: s.name, subtitle: s.phone || "" }))}
            />
            {editProd.supplier && (
              <button
                type="button"
                onClick={() => setEditProd({ ...editProd, supplier: "" })}
                className={`text-xs mt-1 font-medium ${th.txm} underline`}
              >
                {lang === "id" ? "Hapus supplier" : "Clear supplier"}
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{t.purchasePrice}</p>
              <input type="number" value={editProd.purchasePrice} onChange={e => setEditProd({ ...editProd, purchasePrice: e.target.value })}
                className={inp} min="0" />
            </div>
            <div>
              <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{t.sellingPrice}</p>
              <input type="number" value={editProd.sellingPrice} onChange={e => setEditProd({ ...editProd, sellingPrice: e.target.value })}
                className={inp} min="0" />
            </div>
          </div>
          {/* Member price */}
          <div>
            <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>💎 Harga Member <span className={`font-normal ${th.txm}`}>(opsional)</span></p>
            <input type="number" value={editProd.memberPrice} onChange={e => setEditProd({ ...editProd, memberPrice: e.target.value })}
              className={inp} min="0" placeholder="Kosongkan = sama dengan harga jual" />
            {editProd.memberPrice && editProd.sellingPrice && parseInt(editProd.memberPrice) > 0 && (() => {
              const purchase = parseInt(editProd.purchasePrice) || 0;
              const member = parseInt(editProd.memberPrice) || 0;
              const sell = parseInt(editProd.sellingPrice) || 0;
              const memberMargin = purchase > 0 ? ((member - purchase) / purchase * 100) : 0;
              const memberDiscount = sell > 0 ? ((sell - member) / sell * 100) : 0;
              return (
                <p className={`text-xs mt-1 font-medium ${memberMargin < 0 ? "text-[#BE123C]" : memberMargin < 10 ? "text-cherry-500" : th.acc}`}>
                  Diskon member: {memberDiscount.toFixed(1)}% · Margin member: {memberMargin.toFixed(1)}%
                </p>
              );
            })()}
          </div>
          {editProd.sellingPrice && editProd.qtyPerBox && (
            <p className={`text-xs -mt-1 font-medium ${th.acc}`}>
              {t.boxPrice}: {$((parseInt(editProd.sellingPrice) || 0) * (parseInt(editProd.qtyPerBox) || 0))}
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{t.qtyPerBox}</p>
              <input type="number" value={editProd.qtyPerBox} onChange={e => setEditProd({ ...editProd, qtyPerBox: e.target.value })}
                className={inp} min="1" />
            </div>
            <div className="relative">
              <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{t.unitLabel}</p>
              <select value={editProd.unit} onChange={e => setEditProd({ ...editProd, unit: e.target.value as UnitOfMeasure })}
                className={`w-full px-4 py-2.5 text-sm rounded-xl border appearance-none ${th.inp}`}>
                {UNIT_OPTIONS.map(u => <option key={u} value={u}>{u}</option>)}
              </select>
              <ChevronDown size={14} className={`absolute right-4 bottom-3 ${th.txf}`} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>
                {lang === "id" ? "Stok Saat Ini" : "Current Stock"}
                <span className={`ml-1 font-normal ${th.txf}`}>(read-only)</span>
              </p>
              <input type="number" value={editProd.stock} readOnly disabled
                className={`${inp} opacity-60 cursor-not-allowed`} />
              <button type="button"
                onClick={(e) => {
                  e.preventDefault();
                  if (editProdId) {
                    setEditProdOpen(false);
                    setTimeout(() => openAdjustStock(editProdId), 100);
                  }
                }}
                className={`mt-1.5 inline-flex items-center gap-1 text-xs font-bold ${th.acc} hover:underline`}>
                <Sliders size={11} /> Sesuaikan stok dengan alasan
              </button>
            </div>
            <div>
              <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>{t.minStockLabel}</p>
              <input type="number" value={editProd.minStock} onChange={e => setEditProd({ ...editProd, minStock: e.target.value })}
                className={inp} min="0" />
            </div>
          </div>

          {/* Tambah Stok + ED baru — untuk barang yang baru datang dengan
              ED berbeda. Sistem bikin batch baru, stok total ditambah
              otomatis. "Current Stock" di atas tidak perlu diubah manual. */}
          {(() => {
            const addQty = parseInt(editProd.addStock) || 0;
            const hasED = !!editProd.expiryDate;
            // Status preview untuk kasih feedback jelas
            let preview = "";
            let previewTone: "info" | "warn" | "ok" = "info";
            if (addQty > 0 && hasED) {
              preview = `Stok akan jadi ${(parseInt(editProd.stock) || 0) + addQty} · batch baru dengan ED tersimpan · notifikasi aktif 30 hari sebelumnya.`;
              previewTone = "ok";
            } else if (addQty > 0 && !hasED) {
              preview = `Stok akan jadi ${(parseInt(editProd.stock) || 0) + addQty} · tanpa ED (tidak ada notifikasi kadaluarsa).`;
              previewTone = "warn";
            } else if (addQty === 0 && hasED) {
              preview = "ED diisi tapi jumlah 0 — tidak ada batch dibuat. Isi juga jumlah tambahan supaya ED tersimpan.";
              previewTone = "warn";
            } else {
              preview = "Isi kalau ada barang baru datang. Kalau hanya edit harga/nama, kosongkan saja.";
              previewTone = "info";
            }
            const toneClass = previewTone === "ok" ? th.acc
              : previewTone === "warn" ? "text-[#BE123C]"
              : th.txf;
            return (
              <div className={`rounded-xl border p-3.5 ${th.bdr} bg-cherry-100/30`}>
                <p className={`text-xs font-bold mb-2 ${th.acc}`}>+ Tambah Stok Baru dengan ED</p>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <p className={`text-xs font-semibold mb-1 ${th.txm}`}>Jumlah tambahan</p>
                    <input type="number" value={editProd.addStock}
                      onChange={e => setEditProd({ ...editProd, addStock: e.target.value })}
                      placeholder="0" className={inp} min="0" />
                  </div>
                  <div>
                    <p className={`text-xs font-semibold mb-1 ${th.txm}`}>Tanggal Kadaluarsa</p>
                    <input type="date" value={editProd.expiryDate}
                      onChange={e => setEditProd({ ...editProd, expiryDate: e.target.value })}
                      className={inp} />
                  </div>
                </div>
                <p className={`text-xs mt-2 ${toneClass}`}>{preview}</p>
              </div>
            );
          })()}

          <div className="flex gap-2 mt-1">
            <button onClick={() => setEditProdOpen(false)} className={`flex-1 py-3 rounded-2xl text-sm font-bold border ${th.bdr} ${th.txm}`}>{t.cancel}</button>
            <button onClick={doEditProduct} disabled={!editProd.name || !editProd.nameId || !editProd.sku}
              className="flex-1 py-3 rounded-2xl text-sm font-bold text-white bg-gradient-to-r from-cherry-400 to-cherry-500 disabled:opacity-40">{t.save}</button>
          </div>
        </div>
      </Modal>
      <ProductDetailModal productId={detailProductId} onClose={() => setDetailProductId(null)} />
      <SupplierDetailModal supplierId={detailSupplierId} onClose={() => setDetailSupplierId(null)} />

      {/* Modal Penyesuaian Stok — owner: catat repack/hilang/rusak/opname.
          Audit trail otomatis ke stock_movements via BE endpoint adjust-stock. */}
      <Modal open={adjustOpen} onClose={() => setAdjustOpen(false)} title="Sesuaikan Stok">
        {(() => {
          const p = adjustProductId ? products.find(pr => pr.id === adjustProductId) : null;
          if (!p) return null;
          const newStockN = parseInt(adjustForm.newStock);
          const diff = Number.isFinite(newStockN) ? newStockN - p.stock : 0;
          const reasonOptions: { v: AdjustReason; label: string; hint: string }[] = [
            { v: "repack", label: "Repack ke kemasan kecil", hint: "Stok kemasan besar dipecah jadi kemasan kecil" },
            { v: "lost", label: "Hilang / dicuri", hint: "Barang fisik tidak ada lagi di rak" },
            { v: "damaged", label: "Rusak / expired", hint: "Tidak bisa dijual lagi" },
            { v: "opname", label: "Koreksi opname", hint: "Hasil hitung fisik beda dengan sistem" },
            { v: "sample", label: "Sample / promo", hint: "Diberikan ke customer / event" },
            { v: "other", label: "Lainnya", hint: "Isi catatan untuk detail" },
          ];
          // Pergerakan terakhir untuk konteks audit. Bu Santi minta info
          // tanggal barang masuk supaya gampang trace selisih: "barang ini
          // terakhir masuk kapan, sudah berapa keluar, kenapa selisih".
          const productMovements = movements.filter(m => m.productId === p.id)
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
          const lastInMovement = productMovements.find(m => m.type === "in");
          const totalIn = productMovements.filter(m => m.type === "in").reduce((s, m) => s + m.quantity, 0);
          const totalOut = productMovements.filter(m => m.type === "out").reduce((s, m) => s + m.quantity, 0);

          return (
            <div className="flex flex-col gap-3">
              <div className={`rounded-xl border px-3 py-2.5 ${th.bdr} ${th.elev}`}>
                <p className={`font-bold text-sm ${th.tx}`}>{p.nameId || p.name}</p>
                <p className={`text-xs ${th.txm}`}>SKU {p.sku} · Stok saat ini: <b>{p.stock}</b> {p.unit}</p>
              </div>

              {/* Context audit: barang masuk + keluar history singkat. Bu Santi
                  bisa cross-check sebelum decide adjustment + alasan. */}
              <div className={`rounded-xl border px-3 py-2.5 ${th.bdr} ${th.card2}`}>
                <div className="flex items-center justify-between mb-1.5">
                  <p className={`text-xs font-bold uppercase tracking-wider ${th.txf}`}>
                    Riwayat Pergerakan
                  </p>
                  <button
                    type="button"
                    onClick={() => { setAdjustOpen(false); setDetailProductId(p.id); }}
                    className={`text-xs font-bold ${th.acc} underline`}>
                    Lihat lengkap →
                  </button>
                </div>
                {lastInMovement ? (
                  <p className={`text-xs ${th.txm}`}>
                    Terakhir masuk: <b className={th.tx}>{formatDateDMY(lastInMovement.createdAt)}</b> · +{lastInMovement.quantity} {p.unit}
                  </p>
                ) : (
                  <p className={`text-xs ${th.txf}`}>Belum ada riwayat barang masuk.</p>
                )}
                {(totalIn > 0 || totalOut > 0) && (
                  <p className={`text-xs mt-1 ${th.txm}`}>
                    Total: Masuk <b className={th.tx}>+{totalIn}</b> · Keluar <b className={th.tx}>−{totalOut}</b> · Sisa seharusnya <b className={th.tx}>{totalIn - totalOut}</b>
                  </p>
                )}
              </div>

              <div>
                <label className={`text-xs font-bold ${th.tx} block mb-1.5`}>Stok Setelah</label>
                <input type="number" min="0" value={adjustForm.newStock}
                  onChange={e => setAdjustForm({ ...adjustForm, newStock: e.target.value })}
                  className={`w-full px-3 py-3 text-sm font-bold rounded-2xl border ${th.inp}`} />
                {Number.isFinite(newStockN) && diff !== 0 && (
                  <p className={`text-xs mt-1 ${diff > 0 ? th.acc : "text-[#BE123C]"}`}>
                    {diff > 0 ? `+${diff}` : diff} {p.unit} dari sekarang
                  </p>
                )}
              </div>

              <div>
                <label className={`text-xs font-bold ${th.tx} block mb-1.5`}>Alasan</label>
                <div className="flex flex-col gap-1">
                  {reasonOptions.map(opt => (
                    <label key={opt.v}
                      className={`flex items-start gap-2.5 cursor-pointer px-3 py-2.5 rounded-xl border ${
                        adjustForm.reason === opt.v
                          ? `${th.accBg} border-cherry-500/30`
                          : `${th.bdr}`
                      }`}>
                      <input type="radio" name="adjust-reason"
                        checked={adjustForm.reason === opt.v}
                        onChange={() => setAdjustForm({ ...adjustForm, reason: opt.v })}
                        className="mt-0.5 w-4 h-4 accent-cherry-500" />
                      <div className="min-w-0">
                        <p className={`text-sm font-bold ${th.tx}`}>{opt.label}</p>
                        <p className={`text-xs ${th.txm}`}>{opt.hint}</p>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <label className={`text-xs font-bold ${th.tx} block mb-1.5`}>
                  Catatan {adjustForm.reason === "other" && <span className="text-[#BE123C]">*</span>}
                </label>
                <textarea value={adjustForm.note} rows={2}
                  onChange={e => setAdjustForm({ ...adjustForm, note: e.target.value })}
                  placeholder={adjustForm.reason === "repack"
                    ? "Misal: 1 dus jadi 8 pack 250gr"
                    : adjustForm.reason === "lost" ? "Detail kapan/dimana hilang"
                    : adjustForm.reason === "damaged" ? "Misal: kemasan rusak waktu bongkar"
                    : "Catatan tambahan (opsional)"}
                  className={`w-full px-3 py-2 text-sm rounded-xl border resize-none ${th.inp}`} />
              </div>

              <div className="flex gap-2 mt-1">
                <button onClick={() => setAdjustOpen(false)}
                  className={`flex-1 py-3 rounded-2xl text-sm font-bold border ${th.bdr} ${th.txm}`}>Batal</button>
                <button onClick={doAdjustStock}
                  disabled={adjustSubmitting || diff === 0 || !Number.isFinite(newStockN) || newStockN < 0 || (adjustForm.reason === "other" && !adjustForm.note.trim())}
                  className="flex-1 py-3 rounded-2xl text-sm font-bold text-white bg-gradient-to-r from-cherry-400 to-cherry-500 disabled:opacity-40">
                  {adjustSubmitting ? "Menyimpan..." : "Simpan"}
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Print Labels Modal — option to include expiry date */}
      {/* Confirm Delete Product — dua tombol aksi:
          1. Non-aktifkan (rekomendasi, reversible)
          2. Tetap Hapus (permanen, SKU terkunci) */}
      <Modal open={!!confirmDeleteProductId} onClose={() => setConfirmDeleteProductId(null)} title="Hapus Produk?">
        {(() => {
          const p = products.find(pr => pr.id === confirmDeleteProductId);
          return (
            <div className="flex flex-col gap-3">
              <p className={`text-sm ${th.tx}`}>
                {p ? <>Produk <b>{lang === "id" ? p.nameId : p.name}</b> (SKU <span className="font-mono">{p.sku}</span>)</> : "Produk ini"} akan dihapus.
              </p>

              {/* Konsekuensi hapus — penting agar owner paham SKU lock-nya */}
              <div className={`rounded-xl border px-3 py-3 text-xs flex items-start gap-2 ${th.dark ? "border-[#BE123C]/40 bg-cherry-900/40 text-cherry-400" : "border-[#BE123C]/30 bg-[#FCE4EC] text-[#BE123C]"}`}>
                <AlertTriangle size={14} className="shrink-0 mt-0.5" aria-hidden />
                <div>
                  <p className="font-bold mb-1">SKU akan terkunci selamanya.</p>
                  <p className="opacity-80">SKU "{p?.sku}" tidak bisa dipakai lagi untuk produk baru, walau nanti Bu Santi mau register ulang produk yang sama. Riwayat transaksi tetap aman.</p>
                </div>
              </div>

              {/* Rekomendasi alternatif — non-aktifkan saja kalau cuma stok habis */}
              <div className={`rounded-xl border px-3 py-3 text-xs ${th.bdr} ${th.elev}`}>
                <p className={`font-bold mb-1 ${th.tx}`}>Saran: Non-Aktifkan saja</p>
                <p className={th.txm}>Kalau cuma stok habis sementara atau discontinued, lebih aman non-aktifkan — produk hilang dari kasir tapi bisa diaktifkan lagi kapan saja tanpa input ulang.</p>
              </div>

              <div className="flex flex-col sm:flex-row gap-2 mt-1">
                <button onClick={() => setConfirmDeleteProductId(null)}
                  className={`flex-1 min-h-[44px] rounded-xl text-sm font-bold border ${th.bdr} ${th.txm}`}>
                  Batal
                </button>
                {p && p.isActive && (
                  <button
                    onClick={async () => {
                      if (confirmDeleteProductId) {
                        await toggleActive(confirmDeleteProductId);
                        toast.success("Produk dinon-aktifkan");
                      }
                      setConfirmDeleteProductId(null);
                    }}
                    className={`flex-1 min-h-[44px] rounded-xl text-sm font-bold ${th.accBg} ${th.acc}`}
                  >
                    Non-Aktifkan
                  </button>
                )}
                <button
                  onClick={async () => {
                    if (confirmDeleteProductId) {
                      await deleteProduct(confirmDeleteProductId);
                      toast.success("Produk dihapus permanen");
                    }
                    setConfirmDeleteProductId(null);
                  }}
                  className="flex-1 min-h-[44px] rounded-xl text-sm font-bold text-white bg-[#C4504A]"
                >
                  Tetap Hapus
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <Modal open={labelModalOpen} onClose={() => setLabelModalOpen(false)} title="Print Barcode Label">
        <div className="flex flex-col gap-3">
          <p className={`text-xs ${th.txm}`}>
            {selectedIds.size} produk akan dicetak.
          </p>

          <label className={`flex items-center gap-2 cursor-pointer px-3 py-2.5 rounded-xl border ${th.bdr}`}>
            <input type="checkbox" checked={labelIncludeExpiry}
              onChange={e => setLabelIncludeExpiry(e.target.checked)}
              className="w-4 h-4 rounded accent-cherry-500" />
            <span className={`text-sm font-bold ${th.tx}`}>Tampilkan tanggal kadaluarsa</span>
          </label>

          {labelIncludeExpiry && (
            <div>
              <p className={`text-xs font-bold mb-1.5 ${th.tx}`}>Tanggal kadaluarsa</p>
              <input type="date" value={labelExpiryDate}
                onChange={e => setLabelExpiryDate(e.target.value)}
                className={`w-full px-3 py-2.5 text-sm rounded-xl border ${th.inp}`} />
              <p className={`text-xs mt-1 ${th.txm}`}>
                Berlaku untuk semua {selectedIds.size} label yang dicetak.
              </p>
            </div>
          )}

          <div className="flex gap-2 mt-2">
            <button onClick={() => setLabelModalOpen(false)}
              className={`flex-1 py-2.5 rounded-xl text-sm font-bold border ${th.bdr} ${th.txm}`}>
              Batal
            </button>
            <button onClick={() => {
              const selected = products.filter(p => selectedIds.has(p.id));
              printBarcodeLabels(
                selected, lang,
                { width: labelWidth, height: labelHeight },
                labelIncludeExpiry && labelExpiryDate ? { expiryDate: labelExpiryDate } : undefined
              );
              setLabelModalOpen(false);
            }}
              className={`flex-1 py-2.5 rounded-xl text-sm font-bold text-white bg-cherry-500`}>
              Print
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
