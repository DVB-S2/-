import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  History,
  Info,
  Plus,
  Printer,
  QrCode,
  ReceiptText,
  ScanLine,
  Search,
  Settings,
  Shapes,
  ShoppingCart,
  Tag,
  ToggleLeft,
  ToggleRight,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CurrencyCode,
  InvoiceRecord,
  LedgerState,
  ProductItem,
} from '../types/ledger';
import { formatDateAr, formatNumber, todayIsoDate } from '../utils/formatters';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { MoneyText } from './MoneyText';
import { PrintDocumentModal } from './PrintDocumentModal';

interface InventoryViewProps {
  state: LedgerState;
  currency: CurrencyCode;
  inventoryValueCostIQD: number;
  onBackToHome?: () => void;
  onOpenSettings?: () => void;
  onAddProduct: (product: Omit<ProductItem, 'id'>) => void;
  onUpdateProduct: (id: string, patch: Partial<Omit<ProductItem, 'id'>>) => void;
  onDeleteProduct: (id: string) => void;
  onCreatePurchaseInvoice?: () => void;
}

type InventorySubView = 'hub' | 'products' | 'purchases';
type StockFilterMode = 'all' | 'out' | 'low' | 'no_cost';
type SortMode = 'default' | 'az' | 'za' | 'low_stock';

export function InventoryView({
  state,
  currency,
  inventoryValueCostIQD,
  onBackToHome,
  onOpenSettings,
  onAddProduct,
  onUpdateProduct,
  onDeleteProduct,
  onCreatePurchaseInvoice,
}: InventoryViewProps) {
  const [viewMode, setViewMode] = useState<InventorySubView>('hub');
  const [stockFilter, setStockFilter] = useState<StockFilterMode>('all');
  const [sortMode, setSortMode] = useState<SortMode>('az');
  const [searchQuery, setSearchQuery] = useState('');
  const [purchaseSearch, setPurchaseSearch] = useState('');

  // Tools & Modals
  const [showScanner, setShowScanner] = useState(false);
  const [scannerTarget, setScannerTarget] = useState<'search' | 'product_barcode'>('search');
  const [showPriceList, setShowPriceList] = useState(false);
  const [historyProduct, setHistoryProduct] = useState<ProductItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProductItem | null>(null);
  const [printPurchaseInvoice, setPrintPurchaseInvoice] = useState<InvoiceRecord | null>(null);

  // Add / Edit Product View
  const [modalProduct, setModalProduct] = useState<ProductItem | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [name, setName] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [origin, setOrigin] = useState('تركي');
  const [spec, setSpec] = useState('');
  const [stockQty, setStockQty] = useState('0');
  const [minStockAlert, setMinStockAlert] = useState('5');
  const [costInput, setCostInput] = useState('');
  const [sellInput, setSellInput] = useState('');

  const counts = useMemo(() => {
    let out = 0;
    let low = 0;
    let noCost = 0;
    for (const p of state.products) {
      if (p.stockQty <= 0) out += 1;
      else if (p.stockQty < 5 || p.stockQty <= p.minStockAlert) low += 1;
      if (!p.costPriceIQD || p.costPriceIQD <= 0) noCost += 1;
    }
    return {
      all: state.products.length,
      out,
      low,
      noCost,
    };
  }, [state.products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = state.products
      .filter((p) => {
        if (stockFilter === 'out') return p.stockQty <= 0;
        if (stockFilter === 'low') return p.stockQty > 0 && (p.stockQty < 5 || p.stockQty <= p.minStockAlert);
        if (stockFilter === 'no_cost') return !p.costPriceIQD || p.costPriceIQD <= 0;
        return true;
      })
      .filter((p) => {
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.barcode?.toLowerCase().includes(q) ?? false) ||
          p.origin.toLowerCase().includes(q) ||
          p.spec.toLowerCase().includes(q)
        );
      });

    if (sortMode === 'az') {
      return [...list].sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    }
    if (sortMode === 'za') {
      return [...list].sort((a, b) => b.name.localeCompare(a.name, 'ar'));
    }
    if (sortMode === 'low_stock') {
      return [...list].sort((a, b) => a.stockQty - b.stockQty);
    }
    return list;
  }, [state.products, stockFilter, searchQuery, sortMode]);

  const purchaseInvoices = useMemo(() => {
    const q = purchaseSearch.trim().toLowerCase();
    return state.invoices
      .filter((inv) => inv.type === 'purchase')
      .filter((inv) => {
        if (!q) return true;
        return (
          inv.partyName.toLowerCase().includes(q) ||
          inv.invoiceNumber.toLowerCase().includes(q)
        );
      });
  }, [state.invoices, purchaseSearch]);

  const productMovements = useMemo(() => {
    if (!historyProduct) return [];
    const list: {
      id: string;
      date: string;
      docNumber: string;
      kindLabel: string;
      partyName: string;
      deltaQty: number;
      unitPriceIQD: number;
    }[] = [];

    for (const inv of state.invoices) {
      for (const line of inv.items) {
        if (line.productId === historyProduct.id) {
          list.push({
            id: `${inv.id}-${line.productId}`,
            date: inv.date,
            docNumber: inv.invoiceNumber,
            kindLabel: inv.type === 'sale' ? 'فاتورة بيع (صادر)' : 'فاتورة شراء (وارد)',
            partyName: inv.partyName,
            deltaQty: inv.type === 'sale' ? -line.quantity : line.quantity,
            unitPriceIQD: line.unitPriceIQD,
          });
        }
      }
    }

    for (const ret of state.returns) {
      for (const line of ret.items) {
        if (line.productId === historyProduct.id) {
          list.push({
            id: `${ret.id}-${line.productId}`,
            date: ret.date,
            docNumber: ret.returnNumber,
            kindLabel: 'إرجاع بيع (وارد للمخزن)',
            partyName: ret.partyName,
            deltaQty: line.quantity,
            unitPriceIQD: line.unitPriceIQD,
          });
        }
      }
    }

    return list.sort((a, b) => b.date.localeCompare(a.date));
  }, [historyProduct, state.invoices, state.returns]);

  const openCreateModal = () => {
    setModalProduct(null);
    setSku(`ST-${state.products.length + 101}`);
    setBarcode('');
    setName('');
    setIsActive(true);
    setOrigin('تركي');
    setSpec('');
    setStockQty('0');
    setMinStockAlert('5');
    setCostInput('');
    setSellInput('');
    setIsModalOpen(true);
  };

  const openEditModal = (prod: ProductItem) => {
    setModalProduct(prod);
    setSku(prod.sku);
    setBarcode(prod.barcode ?? '');
    setName(prod.name);
    setIsActive(prod.isActive !== false);
    setOrigin(prod.origin);
    setSpec(prod.spec);
    setStockQty(String(Math.max(0, Math.round(prod.stockQty || 0))));
    setMinStockAlert(String(Math.max(0, Math.round(prod.minStockAlert || 0))));
    setCostInput(prod.costPriceIQD > 0 ? String(prod.costPriceIQD) : '');
    setSellInput(prod.sellPriceIQD > 0 ? String(prod.sellPriceIQD) : '');
    setIsModalOpen(true);
  };

  const handleSaveProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const payload = {
      sku: sku.trim() || `ST-${Date.now().toString().slice(-4)}`,
      barcode: barcode.trim() || undefined,
      name: name.trim(),
      isActive,
      category: 'عام',
      origin: origin.trim() || 'محلي',
      spec: spec.trim() || '',
      unit: 'عدد' as const,
      stockQty: Math.max(0, Math.round(Number(stockQty) || 0)),
      minStockAlert: Math.max(0, Math.round(Number(minStockAlert) || 0)),
      costPriceIQD: Math.max(0, Math.round(Number(costInput) || 0)),
      sellPriceIQD: Math.max(0, Math.round(Number(sellInput) || 0)),
    };

    if (modalProduct) {
      onUpdateProduct(modalProduct.id, payload);
    } else {
      onAddProduct(payload);
    }
    setIsModalOpen(false);
  };

  const cycleSort = () => {
    setSortMode((prev) => {
      if (prev === 'az') return 'za';
      if (prev === 'za') return 'low_stock';
      return 'az';
    });
  };

  const sortLabel =
    sortMode === 'az' ? 'أ - ي' : sortMode === 'za' ? 'ي - أ' : 'الأقل رصيداً';

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F4FA] dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* ================= VIEW 1: المخزن HUB (IMG_5553) ================= */}
      {viewMode === 'hub' && (
        <div key="inv-hub" className="flex-1 flex flex-col">
          <header className="no-print sticky top-0 z-30 h-16 bg-[#F6F4FA]/95 dark:bg-slate-950/95 backdrop-blur px-4">
            <div className="max-w-lg mx-auto h-full flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onBackToHome}
                className="p-2 -mr-2 text-slate-900 dark:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                aria-label="رجوع"
              >
                <ChevronRight className="w-6 h-6" />
              </button>

              <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
                المخزن
              </h1>

              {onOpenSettings ? (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="p-2 -ml-2 text-slate-900 dark:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                  aria-label="الإعدادات"
                  title="الإعدادات"
                >
                  <Settings className="w-5 h-5" />
                </button>
              ) : (
                <div className="w-10" />
              )}
            </div>
          </header>

          <main className="flex-1 w-full max-w-lg mx-auto px-4 pt-3 pb-10 space-y-4">
            {/* Card 1: قائمة شراء */}
            <button
              type="button"
              onClick={() => onCreatePurchaseInvoice?.()}
              className="w-full bg-white dark:bg-slate-900 rounded-[24px] border border-slate-200/80 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] hover:border-[#D4AF37]/60 px-4 py-4 flex items-center justify-between gap-3 text-right transition-all active:scale-[0.99] cursor-pointer"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-12 h-12 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/35 flex items-center justify-center shrink-0">
                  <ShoppingCart className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                    قائمة شراء
                  </div>
                  <div className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                    إضافة فاتورة مورد جديدة
                  </div>
                </div>
              </div>
              <ChevronLeft className="w-5 h-5 text-slate-400 shrink-0" />
            </button>

            {/* Card 2: عرض المواد */}
            <button
              type="button"
              onClick={() => setViewMode('products')}
              className="w-full bg-white dark:bg-slate-900 rounded-[24px] border border-slate-200/80 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] hover:border-[#D4AF37]/60 px-4 py-4 flex items-center justify-between gap-3 text-right transition-all active:scale-[0.99] cursor-pointer"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-12 h-12 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/35 flex items-center justify-center shrink-0">
                  <Archive className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                    عرض المواد
                  </div>
                  <div className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                    إدارة المواد والأرصدة
                  </div>
                </div>
              </div>
              <ChevronLeft className="w-5 h-5 text-slate-400 shrink-0" />
            </button>

            {/* Card 3: سجل الشراء */}
            <button
              type="button"
              onClick={() => setViewMode('purchases')}
              className="w-full bg-white dark:bg-slate-900 rounded-[24px] border border-slate-200/80 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] hover:border-[#D4AF37]/60 px-4 py-4 flex items-center justify-between gap-3 text-right transition-all active:scale-[0.99] cursor-pointer"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-12 h-12 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/35 flex items-center justify-center shrink-0">
                  <ReceiptText className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                    سجل الشراء
                  </div>
                  <div className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                    عرض فواتير الموردين
                  </div>
                </div>
              </div>
              <ChevronLeft className="w-5 h-5 text-slate-400 shrink-0" />
            </button>
          </main>
        </div>
      )}

      {/* ================= VIEW 2: عرض المواد (IMG_5554) ================= */}
      {viewMode === 'products' && (
        <div key="inv-products" className="flex-1 flex flex-col">
          <header className="no-print sticky top-0 z-30 h-16 bg-[#F6F4FA]/95 dark:bg-slate-950/95 backdrop-blur px-4">
            <div className="max-w-lg mx-auto h-full flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setViewMode('hub')}
                className="p-2 -mr-2 text-slate-900 dark:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                aria-label="رجوع"
              >
                <ChevronRight className="w-6 h-6" />
              </button>

              <div className="flex items-center gap-2.5">
                <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
                  عرض المواد
                </h1>
                <span className="px-3 py-1 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs sm:text-sm font-bold tabular-nums">
                  {state.products.length}
                </span>
              </div>

              <button
                type="button"
                onClick={cycleSort}
                className="inline-flex items-center gap-1 px-2 py-1.5 text-xs sm:text-sm font-bold text-[#9A7214] dark:text-[#F5D061] hover:bg-[#D4AF37]/12 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                title="تغيير الترتيب"
              >
                <span>{sortLabel}</span>
                <ArrowUpDown className="w-4 h-4" />
              </button>
            </div>
          </header>

          <main className="flex-1 w-full max-w-lg mx-auto px-4 pt-2 pb-28 space-y-3.5">
            {/* Search Box + Barcode Scanner Button */}
            <div className="flex items-center gap-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3 focus-within:border-[#D4AF37] transition-colors">
              <Search className="w-5 h-5 text-slate-400 shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث عن مادة..."
                className="w-full bg-transparent text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label="مسح البحث"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setScannerTarget('search');
                  setShowScanner(true);
                }}
                className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-[#9A7214] dark:hover:text-[#F5D061] rounded-lg cursor-pointer shrink-0"
                aria-label="بحث بالباركود"
                title="بحث بالباركود"
              >
                <QrCode className="w-5 h-5" />
              </button>
            </div>

            {/* Horizontal Filter Chips Row matching IMG_5554 */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
              <button
                type="button"
                onClick={() => setStockFilter('all')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  stockFilter === 'all'
                    ? 'bg-[#0C0A14] dark:bg-[#D4AF37] border-[#D4AF37]/60 dark:border-[#D4AF37] text-[#F5D061] dark:text-[#050408]'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {stockFilter === 'all' && <Check className="w-3.5 h-3.5" />}
                <span>الكل · {counts.all}</span>
              </button>

              <button
                type="button"
                onClick={() => setStockFilter('out')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  stockFilter === 'out'
                    ? 'bg-[#0C0A14] dark:bg-[#D4AF37] border-[#D4AF37]/60 dark:border-[#D4AF37] text-[#F5D061] dark:text-[#050408]'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {stockFilter === 'out' && <Check className="w-3.5 h-3.5" />}
                <span>نفد · {counts.out}</span>
              </button>

              <button
                type="button"
                onClick={() => setStockFilter('low')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  stockFilter === 'low'
                    ? 'bg-[#0C0A14] dark:bg-[#D4AF37] border-[#D4AF37]/60 dark:border-[#D4AF37] text-[#F5D061] dark:text-[#050408]'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {stockFilter === 'low' && <Check className="w-3.5 h-3.5" />}
                <span>منخفض (&lt; 5) · {counts.low}</span>
              </button>
            </div>

            {/* Total Inventory Value Summary Card matching IMG_5554 */}
            <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/80 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] p-4 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400">
                  القيمة الإجمالية للمخزون
                </div>
                <div className="text-xl font-extrabold text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {formatNumber(inventoryValueCostIQD)} د.ع
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {counts.noCost > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setStockFilter((prev) => (prev === 'no_cost' ? 'all' : 'no_cost'))
                    }
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                      stockFilter === 'no_cost'
                        ? 'bg-amber-200/80 border-amber-400 text-amber-950'
                        : 'bg-[#FDF3DF] dark:bg-amber-950/50 border-[#F3DFB5] dark:border-amber-800 text-[#9A5B13] dark:text-amber-300'
                    }`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span className="tabular-nums">{counts.noCost} بلا سعر شراء</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowPriceList(true)}
                  className="p-2 rounded-xl border bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-[#F5D061] hover:border-[#D4AF37] hover:text-[#9A7214] transition-colors cursor-pointer"
                  title="طباعة قائمة الأسعار"
                  aria-label="طباعة قائمة الأسعار"
                >
                  <Printer className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Products List Cards matching IMG_5554 */}
            {filteredProducts.length === 0 ? (
              <div
                key="empty-products"
                className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/80 dark:border-slate-800 p-10 text-center space-y-2"
              >
                <Archive className="w-10 h-10 text-slate-400 mx-auto" />
                <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
                  لا توجد مواد مطابقة للبحث.
                </p>
              </div>
            ) : (
              <div key="products-cards" className="space-y-3">
                {filteredProducts.map((prod) => {
                  const hasCost = prod.costPriceIQD > 0;
                  const isOut = prod.stockQty <= 0;
                  const isLow = !isOut && (prod.stockQty < 5 || prod.stockQty <= prod.minStockAlert);

                  return (
                    <div
                      key={prod.id}
                      onClick={() => openEditModal(prod)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openEditModal(prod);
                        }
                      }}
                      className="w-full bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/80 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] hover:border-[#D4AF37]/60 px-4 py-3.5 space-y-2 transition-all cursor-pointer"
                    >
                      {/* Top Row: Name (Right) + Sell Price & Trash (Left) */}
                      <div className="flex items-center justify-between gap-3">
                        <div className="font-extrabold text-base text-slate-900 dark:text-white truncate">
                          {prod.name}
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <span className="font-extrabold text-base text-slate-900 dark:text-white tabular-nums">
                            {formatNumber(prod.sellPriceIQD)} د.ع
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeleteTarget(prod);
                            }}
                            className="p-1.5 -ml-1.5 text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 rounded-lg transition-colors cursor-pointer"
                            aria-label={`حذف ${prod.name}`}
                            title="حذف المادة"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Bottom Row: الرصيد (Right) + Cost Price (Left) */}
                      <div className="flex items-center justify-between gap-3 text-xs sm:text-sm">
                        <div
                          className={`inline-flex items-center gap-1.5 font-medium tabular-nums ${
                            isOut
                              ? 'text-red-600 dark:text-red-400'
                              : isLow
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <Archive className="w-4 h-4 shrink-0" />
                          <span>
                            الرصيد {formatNumber(prod.stockQty, 0)} (العدد)
                          </span>
                        </div>

                        <div className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-medium tabular-nums">
                          <ShoppingCart className="w-4 h-4 shrink-0" />
                          <span>
                            {hasCost ? `${formatNumber(prod.costPriceIQD)} د.ع` : 'بلا سعر شراء'}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </main>

          {/* Floating Gold "+ إضافة مادة" Button */}
          <button
            type="button"
            onClick={openCreateModal}
            className="no-print fixed bottom-6 left-4 sm:left-6 z-20 inline-flex items-center gap-2 px-5 py-3.5 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] font-extrabold text-sm shadow-lg shadow-[#D4AF37]/25 active:scale-[0.98] transition-all cursor-pointer"
          >
            <Plus className="w-5 h-5" />
            <span>إضافة مادة</span>
          </button>
        </div>
      )}

      {/* ================= VIEW 3: سجل الشراء ================= */}
      {viewMode === 'purchases' && (
        <div key="inv-purchases" className="flex-1 flex flex-col">
          <header className="no-print sticky top-0 z-30 h-16 bg-[#F6F4FA]/95 dark:bg-slate-950/95 backdrop-blur px-4">
            <div className="max-w-lg mx-auto h-full flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setViewMode('hub')}
                className="p-2 -mr-2 text-slate-900 dark:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                aria-label="رجوع"
              >
                <ChevronRight className="w-6 h-6" />
              </button>

              <div className="flex items-center gap-2.5">
                <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
                  سجل الشراء
                </h1>
                <span className="px-3 py-1 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs sm:text-sm font-bold tabular-nums">
                  {purchaseInvoices.length}
                </span>
              </div>

              <button
                type="button"
                onClick={() => onCreatePurchaseInvoice?.()}
                className="p-2 -ml-2 text-[#9A7214] dark:text-[#F5D061] hover:bg-[#D4AF37]/12 rounded-xl transition-colors cursor-pointer"
                aria-label="فاتورة شراء جديدة"
                title="فاتورة شراء جديدة"
              >
                <Plus className="w-6 h-6" />
              </button>
            </div>
          </header>

          <main className="flex-1 w-full max-w-lg mx-auto px-4 pt-2 pb-10 space-y-3.5">
            <div className="flex items-center gap-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3 focus-within:border-[#D4AF37] transition-colors">
              <Search className="w-5 h-5 text-slate-400 shrink-0" />
              <input
                type="text"
                value={purchaseSearch}
                onChange={(e) => setPurchaseSearch(e.target.value)}
                placeholder="ابحث باسم المورد أو رقم الفاتورة..."
                className="w-full bg-transparent text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
              />
            </div>

            {purchaseInvoices.length === 0 ? (
              <div
                key="empty-purchases"
                className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/80 dark:border-slate-800 p-10 text-center space-y-3"
              >
                <ReceiptText className="w-10 h-10 text-slate-400 mx-auto" />
                <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
                  لا توجد فواتير شراء مسجلة بعد.
                </p>
                {onCreatePurchaseInvoice && (
                  <button
                    type="button"
                    onClick={onCreatePurchaseInvoice}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>إضافة فاتورة شراء</span>
                  </button>
                )}
              </div>
            ) : (
              <div key="purchases-list" className="space-y-3">
                {purchaseInvoices.map((inv) => {
                  const isCredit = inv.remainingIQD > 0;
                  return (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() => setPrintPurchaseInvoice(inv)}
                      className="w-full text-right bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/80 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] p-4 hover:border-[#D4AF37]/60 transition-all cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <span className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                          {inv.partyName}
                        </span>
                        <span className="text-base font-extrabold text-slate-900 dark:text-white tabular-nums shrink-0">
                          {formatNumber(inv.totalIQD)} د.ع
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-2 text-xs text-slate-500 tabular-nums">
                        <div className="flex items-center gap-2">
                          <span>#{inv.invoiceNumber.replace(/^AF-/, '')}</span>
                          <span>· {inv.items.length} مواد</span>
                        </div>
                        <span>{formatDateAr(inv.date)}</span>
                      </div>
                      <div className="border-t border-slate-100 dark:border-slate-800 my-2.5" />
                      <div className="flex items-center justify-between text-xs sm:text-sm tabular-nums">
                        <span className="text-slate-500">
                          المدفوع {formatNumber(inv.paidIQD)} د.ع
                        </span>
                        {isCredit ? (
                          <span className="font-bold text-red-600 dark:text-red-400">
                            المتبقي {formatNumber(inv.remainingIQD)} د.ع
                          </span>
                        ) : (
                          <span className="font-bold text-emerald-600 dark:text-emerald-400">
                            ✓ مسددة
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </main>
        </div>
      )}

      {/* ================= DELETE CONFIRMATION SHEET ================= */}
      {deleteTarget && (
        <div
          key={`del-${deleteTarget.id}`}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 p-0 sm:p-4"
          onClick={() => setDeleteTarget(null)}
        >
          <div
            className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-t-[28px] sm:rounded-[28px] p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              حذف المادة؟
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              هل تريد حذف «{deleteTarget.name}» من قائمة المخزن؟
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  onDeleteProduct(deleteTarget.id);
                  setDeleteTarget(null);
                }}
                className="h-11 rounded-2xl bg-red-600 hover:bg-red-700 text-white font-extrabold text-sm cursor-pointer"
              >
                حذف
              </button>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="h-11 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-sm cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= PRODUCT MOVEMENTS HISTORY MODAL ================= */}
      {historyProduct && (
        <div
          key={`hist-${historyProduct.id}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={() => setHistoryProduct(null)}
        >
          <div
            className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[24px] shadow-xl overflow-hidden flex flex-col max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  حركات المادة: {historyProduct.name}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  الرصيد الحالي: {formatNumber(historyProduct.stockQty, 0)} {historyProduct.unit} ·{' '}
                  {historyProduct.sku}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryProduct(null)}
                className="p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto">
              {productMovements.length === 0 ? (
                <p className="text-center text-sm text-slate-500 py-8">
                  لا توجد حركات فواتير أو مرتجعات مسجلة لهذه المادة حتى الآن.
                </p>
              ) : (
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="py-2 px-2 text-right">التاريخ</th>
                      <th className="py-2 px-2 text-right">المستند</th>
                      <th className="py-2 px-2 text-right">النوع والطرف</th>
                      <th className="py-2 px-2 text-center">الكمية</th>
                      <th className="py-2 px-2 text-left">السعر</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {productMovements.map((m) => (
                      <tr key={m.id}>
                        <td className="py-2.5 px-2 text-slate-500 tabular-nums whitespace-nowrap">
                          {formatDateAr(m.date)}
                        </td>
                        <td className="py-2.5 px-2 font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                          #{m.docNumber}
                        </td>
                        <td className="py-2.5 px-2">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {m.kindLabel}
                          </div>
                          <div className="text-slate-500">{m.partyName}</div>
                        </td>
                        <td
                          className={`py-2.5 px-2 text-center font-bold tabular-nums ${
                            m.deltaQty > 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {m.deltaQty > 0 ? `+${m.deltaQty}` : m.deltaQty} {historyProduct.unit}
                        </td>
                        <td className="py-2.5 px-2 text-left">
                          <MoneyText
                            amountIQD={m.unitPriceIQD}
                            currency={currency}
                            usdToIqdRate={state.settings.usdToIqdRate}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= ADD / EDIT PRODUCT FULL-SCREEN VIEW ================= */}
      {isModalOpen && (
        <div
          key={modalProduct ? `edit-${modalProduct.id}` : 'create-product'}
          className="fixed inset-0 z-40 flex flex-col bg-[#F6F4FA] dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-y-auto"
        >
          {/* Sticky Header matching screenshot */}
          <header className="sticky top-0 z-10 h-16 bg-[#F6F4FA]/95 dark:bg-slate-950/95 backdrop-blur px-4">
            <div className="max-w-lg mx-auto h-full flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-2 -mr-2 text-slate-900 dark:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                aria-label="رجوع"
              >
                <ChevronRight className="w-6 h-6" />
              </button>

              <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
                {modalProduct ? 'تعديل بيانات المادة' : 'إضافة مادة جديدة'}
              </h2>

              {modalProduct ? (
                <button
                  type="button"
                  onClick={() => {
                    const target = modalProduct;
                    setIsModalOpen(false);
                    setHistoryProduct(target);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/35 cursor-pointer"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>الحركات</span>
                </button>
              ) : (
                <div className="w-10" />
              )}
            </div>
          </header>

          <form
            onSubmit={handleSaveProduct}
            className="flex-1 w-full max-w-lg mx-auto px-4 pt-2 pb-28 space-y-5"
          >
            {/* Section 1: المعلومات الأساسية */}
            <div className="space-y-2.5">
              <h3 className="text-sm font-bold text-slate-500 dark:text-slate-300 px-1">
                المعلومات الأساسية
              </h3>

              <div className="bg-white dark:bg-slate-900 rounded-[24px] border border-slate-200/80 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] p-4 space-y-3">
                {/* اسم المادة * */}
                <div className="flex items-center gap-3 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-950/40 px-4 py-3.5 focus-within:border-[#D4AF37] transition-colors">
                  <Shapes className="w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0" />
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="اسم المادة *"
                    className="w-full bg-transparent text-base font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
                    autoFocus={!modalProduct}
                  />
                </div>

                {/* الباركود */}
                <div className="flex items-center gap-3 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-950/40 px-4 py-3.5 focus-within:border-[#D4AF37] transition-colors">
                  <QrCode className="w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    placeholder="الباركود"
                    className="w-full bg-transparent text-base font-medium text-slate-900 dark:text-white placeholder:text-slate-400 tabular-nums focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setScannerTarget('product_barcode');
                      setShowScanner(true);
                    }}
                    className="p-1 text-slate-500 dark:text-slate-300 hover:text-[#9A7214] dark:hover:text-[#F5D061] rounded-lg cursor-pointer shrink-0"
                    aria-label="مسح الباركود"
                    title="مسح الباركود"
                  >
                    <ScanLine className="w-5 h-5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Section 2: حالة المادة Toggle Card */}
            <div className="bg-white dark:bg-slate-900 rounded-[24px] border border-slate-200/80 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/35 flex items-center justify-center shrink-0">
                  {isActive ? (
                    <ToggleRight className="w-5 h-5" />
                  ) : (
                    <ToggleLeft className="w-5 h-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-base font-extrabold text-slate-900 dark:text-white">
                    حالة المادة
                  </div>
                  <div className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                    {isActive ? 'المادة نشطة ومتاحة' : 'المادة غير نشطة'}
                  </div>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={isActive}
                onClick={() => setIsActive((v) => !v)}
                className={`relative w-14 h-8 rounded-full transition-colors shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-[#D4AF37]'
                    : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`absolute top-1 w-6 h-6 rounded-full bg-white shadow transition-all ${
                    isActive ? 'left-1' : 'left-7'
                  }`}
                />
              </button>
            </div>

            {/* Section 3: الأسعار (اختياري) */}
            <div className="space-y-2.5">
              <h3 className="text-sm font-bold text-slate-500 dark:text-slate-300 px-1">
                الأسعار (اختياري)
              </h3>

              <div className="bg-white dark:bg-slate-900 rounded-[24px] border border-slate-200/80 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] p-4 space-y-3">
                {/* سعر الشراء */}
                <div className="flex items-center gap-3 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-950/40 px-4 py-3.5 focus-within:border-[#D4AF37] transition-colors">
                  <ShoppingCart className="w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0" />
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={costInput}
                    onChange={(e) => setCostInput(e.target.value)}
                    placeholder="سعر الشراء"
                    className="w-full bg-transparent text-base font-medium text-slate-900 dark:text-white placeholder:text-slate-400 tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                  {costInput !== '' && (
                    <span className="text-xs font-bold text-slate-400 shrink-0">د.ع</span>
                  )}
                </div>

                {/* سعر البيع */}
                <div className="flex items-center gap-3 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-950/40 px-4 py-3.5 focus-within:border-[#D4AF37] transition-colors">
                  <Tag className="w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0" />
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={sellInput}
                    onChange={(e) => setSellInput(e.target.value)}
                    placeholder="سعر البيع"
                    className="w-full bg-transparent text-base font-medium text-slate-900 dark:text-white placeholder:text-slate-400 tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                  {sellInput !== '' && (
                    <span className="text-xs font-bold text-slate-400 shrink-0">د.ع</span>
                  )}
                </div>
              </div>
            </div>

            {/* Extra stock details when editing an existing product */}
            {modalProduct && (
              <div className="space-y-2.5">
                <h3 className="text-sm font-bold text-slate-500 dark:text-slate-300 px-1">
                  تفاصيل المخزون
                </h3>
                <div className="bg-white dark:bg-slate-900 rounded-[24px] border border-slate-200/80 dark:border-slate-800 p-4 space-y-3 text-sm">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 mb-1">
                        الرصيد الحالي (العدد)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        inputMode="numeric"
                        value={stockQty}
                        onChange={(e) => setStockQty(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-2xl tabular-nums font-bold focus:outline-none focus:border-[#D4AF37]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 mb-1">
                        حد التنبيه (العدد)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        inputMode="numeric"
                        value={minStockAlert}
                        onChange={(e) => setMinStockAlert(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-2xl tabular-nums font-bold focus:outline-none focus:border-[#D4AF37]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-1">
                      المنشأ (اختياري)
                    </label>
                    <input
                      type="text"
                      value={origin}
                      onChange={(e) => setOrigin(e.target.value)}
                      placeholder="تركي / عراقي"
                      className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-2xl text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Info Banner Card matching screenshot */}
            <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/80 dark:border-slate-800 p-4 flex items-start gap-3">
              <Info className="w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
              <p className="text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 leading-relaxed">
                يمكنك تحديد الأسعار لاحقاً عند إضافة فواتير الشراء أو البيع
              </p>
            </div>

            {/* Bottom Sticky CTA Button */}
            <div className="fixed bottom-0 inset-x-0 z-20 bg-[#F6F4FA]/95 dark:bg-slate-950/95 backdrop-blur px-4 py-4">
              <div className="max-w-lg mx-auto">
                <button
                  type="submit"
                  className="w-full h-13 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] font-extrabold text-base flex items-center justify-center gap-2 shadow-sm active:scale-[0.99] transition-all cursor-pointer"
                >
                  <Plus className="w-5 h-5" />
                  <span>{modalProduct ? 'حفظ التعديلات' : 'إضافة المادة'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* ================= BARCODE SCANNER MODAL ================= */}
      {showScanner && (
        <BarcodeScannerModal
          key="inv-scanner"
          products={state.products}
          onDetected={(code) => {
            if (scannerTarget === 'product_barcode') {
              setBarcode(code);
            } else {
              setSearchQuery(code);
            }
            setShowScanner(false);
          }}
          onClose={() => setShowScanner(false)}
        />
      )}

      {/* ================= PRINTABLE PRICE LIST MODAL ================= */}
      {showPriceList && (
        <PrintDocumentModal
          key="inv-pricelist"
          mode="pricelist"
          products={filteredProducts}
          settings={state.settings}
          currency={currency}
          onClose={() => setShowPriceList(false)}
        />
      )}

      {/* ================= PRINTABLE PURCHASE INVOICE MODAL ================= */}
      {printPurchaseInvoice && (
        <PrintDocumentModal
          key={`inv-purchase-print-${printPurchaseInvoice.id}`}
          mode="invoice"
          invoice={printPurchaseInvoice}
          party={
            printPurchaseInvoice.partyId
              ? state.parties.find((p) => p.id === printPurchaseInvoice.partyId) ?? null
              : null
          }
          products={state.products}
          transactions={state.transactions}
          settings={state.settings}
          currency={currency}
          onClose={() => setPrintPurchaseInvoice(null)}
        />
      )}
    </div>
  );
}
