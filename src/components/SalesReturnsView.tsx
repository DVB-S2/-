import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronRight,
  FileOutput,
  Minus,
  MoreVertical,
  Plus,
  Printer,
  Search,
  User,
  X,
} from 'lucide-react';
import type {
  CurrencyCode,
  InvoiceRecord,
  LedgerState,
  ReturnLine,
  SalesReturnRecord,
} from '../types/ledger';
import { formatDateAr, formatMoney, formatNumber, todayIsoDate } from '../utils/formatters';
import { MoneyText } from './MoneyText';
import { PrintDocumentModal } from './PrintDocumentModal';

interface SalesReturnsViewProps {
  state: LedgerState;
  currency: CurrencyCode;
  preselectedInvoiceId?: string | null;
  onClearPreselectedInvoice?: () => void;
  onBackToHome?: () => void;
  onCreateSalesReturn: (input: {
    originalInvoiceId: string;
    items: ReturnLine[];
    refundMethod: 'cash' | 'credit_balance';
    date: string;
    notes?: string;
  }) => SalesReturnRecord | null;
}

function stripInvoicePrefix(val: string): string {
  return val.replace(/^(INV|RET)-?/i, '');
}

function formatSlashDate(isoDate: string): string {
  if (!isoDate) return '';
  return isoDate.replace(/-/g, '/');
}

export function SalesReturnsView({
  state,
  currency,
  preselectedInvoiceId,
  onClearPreselectedInvoice,
  onBackToHome,
  onCreateSalesReturn,
}: SalesReturnsViewProps) {
  const [subTab, setSubTab] = useState<'create' | 'list'>(
    preselectedInvoiceId ? 'create' : 'list'
  );
  const [openedFromExternal, setOpenedFromExternal] = useState(Boolean(preselectedInvoiceId));

  // Create form state
  const [searchMode, setSearchMode] = useState<'invoice_number' | 'customer_name'>(
    'invoice_number'
  );
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [showRecentInvoices, setShowRecentInvoices] = useState(false);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string>(preselectedInvoiceId ?? '');
  const [returnQuantities, setReturnQuantities] = useState<Record<string, number>>({});
  const [refundMethod, setRefundMethod] = useState<'cash' | 'credit_balance'>('credit_balance');
  const [returnDate, setReturnDate] = useState(todayIsoDate());
  const [notes, setNotes] = useState('');
  const [printAfterSave, setPrintAfterSave] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // List & detail sheet state
  const [activeReturnSheet, setActiveReturnSheet] = useState<SalesReturnRecord | null>(null);
  const [printReturn, setPrintReturn] = useState<SalesReturnRecord | null>(null);

  const saleInvoices = useMemo(
    () => state.invoices.filter((inv) => inv.type === 'sale'),
    [state.invoices]
  );

  useEffect(() => {
    if (preselectedInvoiceId) {
      setSelectedInvoiceId(preselectedInvoiceId);
      setSubTab('create');
      setOpenedFromExternal(true);
      onClearPreselectedInvoice?.();
    }
  }, [preselectedInvoiceId, onClearPreselectedInvoice]);

  const selectedInvoice = useMemo(
    () => saleInvoices.find((inv) => inv.id === selectedInvoiceId) ?? null,
    [saleInvoices, selectedInvoiceId]
  );

  // Filtered invoices for search card
  const matchingInvoices = useMemo<InvoiceRecord[]>(() => {
    const q = invoiceSearch.trim().toLowerCase();
    if (!q) {
      return showRecentInvoices ? saleInvoices.slice(0, 12) : [];
    }
    return saleInvoices
      .filter((inv) => {
        if (searchMode === 'invoice_number') {
          const cleanNum = stripInvoicePrefix(inv.invoiceNumber).toLowerCase();
          return (
            inv.invoiceNumber.toLowerCase().includes(q) ||
            cleanNum.includes(q)
          );
        }
        return inv.partyName.toLowerCase().includes(q);
      })
      .slice(0, 20);
  }, [saleInvoices, invoiceSearch, searchMode, showRecentInvoices]);

  // Track quantities already returned for selected invoice
  const previouslyReturnedByProd = useMemo(() => {
    const map = new Map<string, number>();
    if (!selectedInvoice) return map;
    for (const ret of state.returns) {
      if (ret.originalInvoiceId === selectedInvoice.id) {
        for (const item of ret.items) {
          map.set(item.productId, (map.get(item.productId) ?? 0) + item.quantity);
        }
      }
    }
    return map;
  }, [selectedInvoice, state.returns]);

  useEffect(() => {
    if (!selectedInvoice) {
      setReturnQuantities({});
      return;
    }
    const defaults: Record<string, number> = {};
    for (const line of selectedInvoice.items) {
      const prev = previouslyReturnedByProd.get(line.productId) ?? 0;
      const maxReturnable = Math.max(0, Math.round(line.quantity - prev));
      defaults[line.productId] = maxReturnable;
    }
    setReturnQuantities(defaults);
    setRefundMethod(selectedInvoice.partyId ? 'credit_balance' : 'cash');
    setFeedback(null);
  }, [selectedInvoice, previouslyReturnedByProd]);

  const returnLines = useMemo<ReturnLine[]>(() => {
    if (!selectedInvoice) return [];
    return selectedInvoice.items
      .map((line) => {
        const prev = previouslyReturnedByProd.get(line.productId) ?? 0;
        const maxQty = Math.max(0, Math.round(line.quantity - prev));
        const qty = Math.min(maxQty, Math.max(0, Math.round(Number(returnQuantities[line.productId] ?? 0))));
        return {
          productId: line.productId,
          productName: line.productName,
          unit: line.unit,
          quantity: qty,
          unitPriceIQD: line.unitPriceIQD,
          costPriceIQD: line.costPriceIQD,
          totalIQD: Math.round(qty * line.unitPriceIQD),
        };
      })
      .filter((l) => l.quantity >= 1);
  }, [selectedInvoice, returnQuantities, previouslyReturnedByProd]);

  const totalReturnIQD = useMemo(
    () => returnLines.reduce((sum, l) => sum + l.totalIQD, 0),
    [returnLines]
  );

  const handleSetFullReturn = () => {
    if (!selectedInvoice) return;
    const next: Record<string, number> = {};
    for (const line of selectedInvoice.items) {
      const prev = previouslyReturnedByProd.get(line.productId) ?? 0;
      next[line.productId] = Math.max(0, Math.round(line.quantity - prev));
    }
    setReturnQuantities(next);
  };

  const handleClearReturn = () => {
    setReturnQuantities({});
  };

  const handleSaveReturn = () => {
    if (!selectedInvoice) {
      setFeedback('يرجى البحث واختيار فاتورة بيع أولاً.');
      return;
    }
    if (returnLines.length === 0) {
      setFeedback('يرجى تحديد كمية واحدة على الأقل للإرجاع.');
      return;
    }

    const created = onCreateSalesReturn({
      originalInvoiceId: selectedInvoice.id,
      items: returnLines,
      refundMethod,
      date: returnDate,
      notes: notes.trim() || undefined,
    });

    if (created) {
      setNotes('');
      setInvoiceSearch('');
      setShowRecentInvoices(false);
      setSelectedInvoiceId('');
      setOpenedFromExternal(false);
      setFeedback(null);
      setSubTab('list');
      if (printAfterSave) {
        setPrintReturn(created);
      }
    }
  };

  const handleCreateBack = () => {
    setFeedback(null);
    setInvoiceSearch('');
    setShowRecentInvoices(false);
    setSelectedInvoiceId('');
    if (openedFromExternal && onBackToHome) {
      setOpenedFromExternal(false);
      onBackToHome();
    } else {
      setSubTab('list');
    }
  };

  const openCreateNew = () => {
    setOpenedFromExternal(false);
    setSelectedInvoiceId('');
    setInvoiceSearch('');
    setShowRecentInvoices(false);
    setNotes('');
    setReturnDate(todayIsoDate());
    setFeedback(null);
    setSubTab('create');
  };

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-[#F6F4FA] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col"
    >
      {subTab === 'list' ? (
        <>
          {/* Sticky Header matching IMG_5562 */}
          <header className="no-print sticky top-0 z-30 h-16 bg-white/95 dark:bg-slate-950/95 backdrop-blur border-b border-slate-200/70 dark:border-slate-900 px-4">
            <div className="max-w-lg mx-auto h-full flex items-center justify-between">
              <button
                type="button"
                onClick={onBackToHome}
                className="p-2 -mr-2 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                aria-label="رجوع"
              >
                <ChevronRight className="w-6 h-6" />
              </button>

              <div className="flex items-center gap-2.5">
                <h1 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                  قوائم إرجاع البيع
                </h1>
                <span className="min-w-[26px] h-[26px] px-2 inline-flex items-center justify-center rounded-full text-xs font-extrabold bg-slate-200/90 dark:bg-slate-800 text-slate-600 dark:text-slate-300 tabular-nums">
                  {state.returns.length}
                </span>
              </div>

              <div className="w-10" aria-hidden="true" />
            </div>
          </header>

          {/* Returns List Body */}
          <main className="flex-1 w-full max-w-lg mx-auto px-4 pt-3 pb-28 space-y-3">
            {state.returns.length === 0 ? (
              <div className="mt-8 bg-white dark:bg-slate-900 border border-dashed border-slate-200 dark:border-slate-800 rounded-[24px] p-10 text-center space-y-2">
                <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
                  لا توجد قوائم إرجاع مسجلة حتى الآن
                </p>
                <p className="text-xs text-slate-400">
                  اضغط على زر «+ إرجاع جديد» لإنشاء قائمة إرجاع بيع
                </p>
              </div>
            ) : (
              state.returns.map((ret) => {
                const retNum = stripInvoicePrefix(ret.returnNumber);
                const invNum = stripInvoicePrefix(ret.originalInvoiceNumber);
                const subNote = ret.notes?.trim() || ret.partyName;

                return (
                  <div
                    key={ret.id}
                    onClick={() => setActiveReturnSheet(ret)}
                    className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-[24px] p-4 shadow-sm hover:border-slate-300 dark:hover:border-slate-700 transition-colors cursor-pointer"
                  >
                    {/* Top row */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/35 flex items-center justify-center shrink-0">
                          <FileOutput className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[15px] font-extrabold text-slate-900 dark:text-white leading-snug tabular-nums">
                            إرجاع رقم {retNum} ·
                          </div>
                          <div className="text-[15px] font-bold text-slate-900 dark:text-white truncate leading-snug">
                            {ret.partyName}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-left">
                          <div className="text-[15px] font-extrabold text-slate-900 dark:text-white tabular-nums leading-snug">
                            {formatNumber(ret.totalRefundIQD)} د.ع
                          </div>
                          <div className="text-xs text-slate-400 dark:text-slate-400 mt-0.5">
                            المبلغ المسترد
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveReturnSheet(ret);
                          }}
                          className="p-1.5 -ml-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg cursor-pointer"
                          aria-label="خيارات القائمة"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Bottom metadata line */}
                    <div className="mt-3 text-xs text-slate-400 dark:text-slate-400 truncate tabular-nums">
                      فاتورة رقم {invNum} · {formatSlashDate(ret.date)} · {subNote}
                    </div>
                  </div>
                );
              })
            )}
          </main>

          {/* Floating Gold Action Button */}
          <div className="no-print fixed bottom-5 left-5 z-20">
            <button
              type="button"
              onClick={openCreateNew}
              className="bg-[#D4AF37] hover:bg-[#E6C453] active:scale-[0.98] text-[#050408] rounded-2xl px-5 py-3.5 shadow-lg shadow-[#D4AF37]/20 font-extrabold text-sm inline-flex items-center gap-2 transition-all cursor-pointer"
            >
              <Plus className="w-5 h-5" />
              <span>إرجاع جديد</span>
            </button>
          </div>
        </>
      ) : (
        <>
          {/* Sticky Header matching IMG_5563 */}
          <header className="no-print sticky top-0 z-30 h-16 bg-white/95 dark:bg-slate-950/95 backdrop-blur border-b border-slate-200/70 dark:border-slate-900 px-4">
            <div className="max-w-lg mx-auto h-full flex items-center justify-between">
              <button
                type="button"
                onClick={handleCreateBack}
                className="p-2 -mr-2 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                aria-label="رجوع"
              >
                <ChevronRight className="w-6 h-6" />
              </button>

              <h1 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                إرجاع بيع
              </h1>

              <div className="w-10" aria-hidden="true" />
            </div>
          </header>

          {/* Create Return Body matching IMG_5563 */}
          <main className="flex-1 w-full max-w-lg mx-auto px-4 pt-3 pb-28 space-y-4">
            {feedback && (
              <div className="p-3.5 text-xs font-bold bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 rounded-2xl flex items-center justify-between gap-2">
                <span>{feedback}</span>
                <button
                  type="button"
                  onClick={() => setFeedback(null)}
                  className="p-1 hover:opacity-75 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Section label */}
            <div className="space-y-2.5">
              <h2 className="text-sm font-bold text-slate-600 dark:text-slate-300 px-1">
                البحث عن الفاتورة
              </h2>

              {/* Search Card */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-[24px] p-4 space-y-3 shadow-sm">
                {/* Segmented Search Toggle */}
                <div className="flex justify-start">
                  <div className="inline-flex rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-50 dark:bg-slate-950/40">
                    <button
                      type="button"
                      onClick={() => {
                        setSearchMode('invoice_number');
                        setFeedback(null);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
                        searchMode === 'invoice_number'
                          ? 'bg-[#D4AF37]/18 text-[#9A7214] dark:text-[#F5D061]'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {searchMode === 'invoice_number' && <Check className="w-3.5 h-3.5" />}
                      <span>رقم الفاتورة</span>
                    </button>

                    <div className="w-px bg-slate-200 dark:bg-slate-700" />

                    <button
                      type="button"
                      onClick={() => {
                        setSearchMode('customer_name');
                        setFeedback(null);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
                        searchMode === 'customer_name'
                          ? 'bg-[#D4AF37]/18 text-[#9A7214] dark:text-[#F5D061]'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {searchMode === 'customer_name' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <User className="w-3.5 h-3.5" />
                      )}
                      <span>اسم العميل</span>
                    </button>
                  </div>
                </div>

                {/* Search Input */}
                <div className="flex items-center gap-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/30 px-4 py-3.5 focus-within:border-[#D4AF37] transition-colors">
                  <Search className="w-5 h-5 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={invoiceSearch}
                    onChange={(e) => {
                      setInvoiceSearch(e.target.value);
                      setFeedback(null);
                    }}
                    placeholder={
                      searchMode === 'invoice_number' ? 'رقم الفاتورة' : 'اسم العميل'
                    }
                    className="w-full bg-transparent text-sm font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
                  />
                  {invoiceSearch && (
                    <button
                      type="button"
                      onClick={() => setInvoiceSearch('')}
                      className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      aria-label="مسح البحث"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Quick toggle to browse invoices when not typing */}
                {!selectedInvoice && !invoiceSearch.trim() && saleInvoices.length > 0 && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setShowRecentInvoices((v) => !v)}
                      className="text-xs font-semibold text-[#9A7214] dark:text-[#F5D061] hover:underline cursor-pointer"
                    >
                      {showRecentInvoices ? 'إخفاء الفواتير' : 'عرض آخر الفواتير'}
                    </button>
                  </div>
                )}

                {/* Matching invoices results */}
                {!selectedInvoice && (invoiceSearch.trim() || showRecentInvoices) && (
                  <div className="space-y-2 pt-1 max-h-64 overflow-y-auto">
                    {matchingInvoices.length === 0 ? (
                      <div className="py-4 text-center text-xs text-slate-400">
                        لا توجد فواتير مطابقة للبحث
                      </div>
                    ) : (
                      matchingInvoices.map((inv) => (
                        <button
                          key={inv.id}
                          type="button"
                          onClick={() => {
                            setSelectedInvoiceId(inv.id);
                            setShowRecentInvoices(false);
                          }}
                          className="w-full text-right p-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 hover:border-[#D4AF37] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                              فاتورة #{stripInvoicePrefix(inv.invoiceNumber)} · {inv.partyName}
                            </div>
                            <div className="text-xs text-slate-400 mt-0.5 tabular-nums">
                              {formatSlashDate(inv.date)} · {inv.items.length} مواد
                            </div>
                          </div>
                          <div className="text-left shrink-0 text-sm font-extrabold text-[#9A7214] dark:text-[#F5D061] tabular-nums">
                            {formatMoney(inv.totalIQD, currency, state.settings.usdToIqdRate)}
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Selected Invoice Return Items & Settlement */}
            {selectedInvoice && (
              <>
                <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-[24px] p-4 space-y-4 shadow-sm">
                  <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                    <div>
                      <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                        فاتورة رقم {stripInvoicePrefix(selectedInvoice.invoiceNumber)}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        العميل: <strong className="text-slate-800 dark:text-slate-200">{selectedInvoice.partyName}</strong> · {formatDateAr(selectedInvoice.date)}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedInvoiceId('')}
                      className="text-xs font-bold text-[#9A7214] dark:text-[#F5D061] hover:underline shrink-0 cursor-pointer"
                    >
                      تغيير الفاتورة
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                      تحديد الكميات المرتجعة
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleSetFullReturn}
                        className="px-3 py-1.5 text-xs font-bold text-[#9A7214] dark:text-[#F5D061] bg-[#D4AF37]/12 hover:bg-[#D4AF37]/22 rounded-xl cursor-pointer"
                      >
                        إرجاع الكل
                      </button>
                      <button
                        type="button"
                        onClick={handleClearReturn}
                        className="px-3 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl cursor-pointer"
                      >
                        تصفير
                      </button>
                    </div>
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {selectedInvoice.items.map((line) => {
                      const prevRet = previouslyReturnedByProd.get(line.productId) ?? 0;
                      const maxQty = Math.max(0, Math.round(line.quantity - prevRet));
                      const currentVal = returnQuantities[line.productId] ?? 0;
                      const lineTotal = Math.round(currentVal * line.unitPriceIQD);

                      return (
                        <div key={line.productId} className="py-3 first:pt-1 last:pb-1 space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                                {line.productName}
                              </div>
                              <div className="text-xs text-slate-400 mt-0.5 tabular-nums">
                                المباع: {formatNumber(line.quantity, 0)} {line.unit}
                                {prevRet > 0 && ` · مرتجع سابقاً: ${formatNumber(prevRet, 0)}`}
                                {` · السعر: ${formatNumber(line.unitPriceIQD)} د.ع`}
                              </div>
                            </div>
                            <div className="text-left shrink-0 text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
                              <MoneyText
                                amountIQD={lineTotal}
                                currency={currency}
                                usdToIqdRate={state.settings.usdToIqdRate}
                              />
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              كمية الإرجاع (المتاح: {formatNumber(maxQty, 0)})
                            </span>
                            <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/50 overflow-hidden">
                              <button
                                type="button"
                                disabled={maxQty <= 0 || currentVal <= 0}
                                onClick={() => {
                                  const next = Math.max(0, Math.round(currentVal - 1));
                                  setReturnQuantities((prev) => ({
                                    ...prev,
                                    [line.productId]: next,
                                  }));
                                }}
                                className="p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                                aria-label="إنقاص"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <input
                                type="number"
                                min="0"
                                max={maxQty}
                                step="1"
                                inputMode="numeric"
                                disabled={maxQty <= 0}
                                value={currentVal}
                                onChange={(e) => {
                                  const raw = parseInt(e.target.value, 10);
                                  const clamped = Math.min(
                                    maxQty,
                                    Math.max(0, Number.isFinite(raw) ? raw : 0)
                                  );
                                  setReturnQuantities((prev) => ({
                                    ...prev,
                                    [line.productId]: clamped,
                                  }));
                                }}
                                className="w-16 py-1.5 text-center text-sm font-bold bg-transparent text-slate-900 dark:text-white focus:outline-none tabular-nums"
                              />
                              <button
                                type="button"
                                disabled={maxQty <= 0 || currentVal >= maxQty}
                                onClick={() => {
                                  const next = Math.min(
                                    maxQty,
                                    Math.round(currentVal + 1)
                                  );
                                  setReturnQuantities((prev) => ({
                                    ...prev,
                                    [line.productId]: next,
                                  }));
                                }}
                                className="p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                                aria-label="زيادة"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Settlement Card */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-[24px] p-4 space-y-4 shadow-sm">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-2">
                      طريقة تسوية المبلغ المرتجع
                    </label>
                    <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl text-xs">
                      <button
                        type="button"
                        disabled={!selectedInvoice.partyId}
                        onClick={() => setRefundMethod('credit_balance')}
                        className={`py-2.5 px-2 font-bold rounded-xl transition-colors cursor-pointer disabled:opacity-40 ${
                          refundMethod === 'credit_balance'
                            ? 'bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408] shadow-sm'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        خصم من حساب العميل
                      </button>
                      <button
                        type="button"
                        onClick={() => setRefundMethod('cash')}
                        className={`py-2.5 px-2 font-bold rounded-xl transition-colors cursor-pointer ${
                          refundMethod === 'cash'
                            ? 'bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408] shadow-sm'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        رد نقدي من الصندوق
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">
                        تاريخ الإرجاع
                      </label>
                      <input
                        type="date"
                        value={returnDate}
                        onChange={(e) => setReturnDate(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-2xl tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">
                        ملاحظات الإرجاع
                      </label>
                      <input
                        type="text"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="اختياري..."
                        className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-2xl"
                      />
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span>عدد الأصناف المرتجعة</span>
                      <span className="font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                        {returnLines.length}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-base font-extrabold text-slate-900 dark:text-white">
                      <span>إجمالي المبلغ المسترد</span>
                      <span className="text-[#9A7214] dark:text-[#F5D061] tabular-nums">
                        <MoneyText
                          amountIQD={totalReturnIQD}
                          currency={currency}
                          usdToIqdRate={state.settings.usdToIqdRate}
                        />
                      </span>
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 pt-1 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={printAfterSave}
                      onChange={(e) => setPrintAfterSave(e.target.checked)}
                      className="w-4 h-4 rounded accent-[#D4AF37]"
                    />
                    <span>طباعة إشعار الإرجاع تلقائياً بعد الحفظ</span>
                  </label>
                </div>
              </>
            )}
          </main>

          {/* Bottom Sticky Save CTA */}
          <div className="no-print fixed bottom-0 inset-x-0 z-20 px-4 pb-5 pt-3 bg-gradient-to-t from-[#F6F4FA] via-[#F6F4FA]/95 to-transparent dark:from-slate-950 dark:via-slate-950/95">
            <div className="max-w-lg mx-auto">
              <button
                type="button"
                onClick={handleSaveReturn}
                className="w-full h-13 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] active:scale-[0.99] text-[#050408] font-extrabold text-base shadow-lg shadow-[#D4AF37]/20 flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <CheckCircle2 className="w-5 h-5" />
                <span>حفظ قائمة الإرجاع</span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* Return Details & Print Bottom Sheet */}
      {activeReturnSheet && (
        <div
          className="no-print fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActiveReturnSheet(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-[28px] sm:rounded-[28px] p-5 space-y-4 max-h-[85vh] overflow-y-auto"
          >
            <div className="w-10 h-1 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto sm:hidden" />

            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  إرجاع رقم {stripInvoicePrefix(activeReturnSheet.returnNumber)}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {activeReturnSheet.partyName} · فاتورة رقم{' '}
                  {stripInvoicePrefix(activeReturnSheet.originalInvoiceNumber)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveReturnSheet(null)}
                className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-xl cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 divide-y divide-slate-200/60 dark:divide-slate-800">
              {activeReturnSheet.items.map((item, idx) => (
                <div key={`${item.productId}-${idx}`} className="p-3 flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 dark:text-white truncate">
                      {item.productName}
                    </div>
                    <div className="text-xs text-slate-400 tabular-nums">
                      {formatNumber(item.quantity, 0)} {item.unit} × {formatNumber(item.unitPriceIQD)} د.ع
                    </div>
                  </div>
                  <div className="font-extrabold text-slate-900 dark:text-white tabular-nums shrink-0">
                    {formatNumber(item.totalIQD)} د.ع
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-1.5 text-xs text-slate-500 dark:text-slate-400 px-1">
              <div className="flex justify-between">
                <span>التاريخ</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                  {formatSlashDate(activeReturnSheet.date)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>طريقة التسوية</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {activeReturnSheet.refundMethod === 'cash'
                    ? 'رد نقدي من الصندوق'
                    : 'خصم من حساب العميل'}
                </span>
              </div>
              {activeReturnSheet.notes && (
                <div className="flex justify-between gap-4">
                  <span>الملاحظات</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200 text-left">
                    {activeReturnSheet.notes}
                  </span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-sm font-extrabold text-slate-900 dark:text-white">
                <span>المبلغ المسترد</span>
                <span className="text-[#9A7214] dark:text-[#F5D061] tabular-nums">
                  {formatNumber(activeReturnSheet.totalRefundIQD)} د.ع
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                const target = activeReturnSheet;
                setActiveReturnSheet(null);
                setPrintReturn(target);
              }}
              className="w-full h-12 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة إشعار الإرجاع</span>
            </button>
          </div>
        </div>
      )}

      {printReturn && (
        <PrintDocumentModal
          key={`print-ret-${printReturn.id}`}
          mode="return"
          salesReturn={printReturn}
          party={
            printReturn.partyId
              ? state.parties.find((p) => p.id === printReturn.partyId) ?? null
              : null
          }
          settings={state.settings}
          currency={currency}
          onClose={() => setPrintReturn(null)}
        />
      )}
    </div>
  );
}
