import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Crown,
  FileDown,
  FileText,
  Layers,
  Loader2,
  Printer,
  ReceiptText,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  AccountParty,
  BusinessSettings,
  InvoiceRecord,
  LedgerTransaction,
  VipNotebookRecord,
} from '../types/ledger';
import { formatDateAr, formatNumber } from '../utils/formatters';

interface VipNotebookModalProps {
  notebook: VipNotebookRecord;
  parties: AccountParty[];
  transactions: LedgerTransaction[];
  invoices?: InvoiceRecord[];
  settings: BusinessSettings;
  onClose: () => void;
}

const ROWS_PER_SHEET = 16;

type NotebookViewTab = 'sheets' | 'detailed' | 'summary';

interface LedgerSheetRow {
  rowNum: number;
  date: string;
  partyName?: string;
  refLabel: string;
  refKind: 'invoice' | 'receipt' | 'payment' | 'return' | 'debt';
  title: string;
  itemDetails: string;
  debitIQD: number | null;
  creditIQD: number | null;
  runningBalanceIQD: number | null;
  notes: string;
}

export function VipNotebookModal({
  notebook,
  parties,
  transactions,
  invoices = [],
  settings,
  onClose,
}: VipNotebookModalProps) {
  const totalSheets = Math.max(1, notebook.totalPages || 60);
  const [selectedPartyId, setSelectedPartyId] = useState<string>(notebook.partyId || '');
  const [activeViewTab, setActiveViewTab] = useState<NotebookViewTab>('sheets');
  // pageView: 0 = Cover Page, 1..60 = Sheet 1..60
  const [currentPage, setCurrentPage] = useState<number>(0);
  const [templateStyle, setTemplateStyle] = useState<VipNotebookRecord['templateId']>(
    notebook.templateId || 'vip-gold'
  );
  const [exportScope, setExportScope] = useState<'full60' | 'active' | 'current'>('active');
  const [exportBusy, setExportBusy] = useState(false);
  const [exportProgress, setExportProgress] = useState<{ current: number; total: number } | null>(
    null
  );
  const [notice, setNotice] = useState<string | null>(null);
  const cancelExportRef = useRef(false);

  const [capturePageIndex, setCapturePageIndex] = useState<number | null>(null);
  const captureRef = useRef<HTMLDivElement | null>(null);
  const previewFrameRef = useRef<HTMLDivElement | null>(null);
  const previewSheetRef = useRef<HTMLDivElement | null>(null);
  const [previewFrameWidth, setPreviewFrameWidth] = useState<number>(340);
  const [measuredSheetHeight, setMeasuredSheetHeight] = useState<number>(1060);

  useEffect(() => {
    document.body.classList.add('is-printing-modal');
    return () => {
      document.body.classList.remove('is-printing-modal');
    };
  }, []);

  useEffect(() => {
    if (activeViewTab !== 'sheets') return;
    const frameEl = previewFrameRef.current;
    const sheetEl = previewSheetRef.current;
    if (!frameEl && !sheetEl) return;

    const updateSizes = () => {
      if (frameEl && frameEl.clientWidth > 0) {
        setPreviewFrameWidth(frameEl.clientWidth);
      }
      if (sheetEl && sheetEl.scrollHeight > 0) {
        setMeasuredSheetHeight(Math.max(1060, sheetEl.scrollHeight));
      }
    };

    updateSizes();
    const ro = new ResizeObserver(updateSizes);
    if (frameEl) ro.observe(frameEl);
    if (sheetEl) ro.observe(sheetEl);
    return () => ro.disconnect();
  }, [activeViewTab, currentPage, selectedPartyId, templateStyle]);

  const vipParties = useMemo(() => parties.filter((p) => p.isVip), [parties]);
  const customerParties = useMemo(
    () => parties.filter((p) => p.role === 'customer' || p.isVip),
    [parties]
  );

  const targetParty = useMemo(
    () => (selectedPartyId ? parties.find((p) => p.id === selectedPartyId) ?? null : null),
    [selectedPartyId, parties]
  );

  const activePartyTitle = targetParty ? targetParty.name : notebook.partyName || 'جميع عملاء VIP';

  const invoiceByIdMap = useMemo(() => {
    const map = new Map<string, InvoiceRecord>();
    for (const inv of invoices) {
      map.set(inv.id, inv);
    }
    return map;
  }, [invoices]);

  // Customer-specific or VIP-wide invoices & transactions sorted chronologically
  const scopedInvoices = useMemo(() => {
    const vipIdSet = new Set(vipParties.map((p) => p.id));
    return invoices
      .filter((inv) => {
        if (selectedPartyId) return inv.partyId === selectedPartyId;
        return inv.partyId ? vipIdSet.has(inv.partyId) : false;
      })
      .sort((a, b) => {
        if (a.date !== b.date) return a.date.localeCompare(b.date);
        return a.createdAt.localeCompare(b.createdAt);
      });
  }, [invoices, selectedPartyId, vipParties]);

  const scopedTransactions = useMemo(() => {
    const vipIdSet = new Set(vipParties.map((p) => p.id));
    return transactions
      .filter((tx) => {
        if (selectedPartyId) return tx.partyId === selectedPartyId;
        return tx.partyId ? vipIdSet.has(tx.partyId) : false;
      })
      .sort((a, b) => {
        if (a.date !== b.date) return a.date.localeCompare(b.date);
        return a.createdAt.localeCompare(b.createdAt);
      });
  }, [transactions, selectedPartyId, vipParties]);

  // Compute opening baseline & populated ledger rows with item breakdowns
  const { openingBalanceIQD, populatedRows, financialSummary } = useMemo(() => {
    let netDelta = 0;
    let totalDebitsIQD = 0;
    let totalCreditsIQD = 0;

    for (const tx of scopedTransactions) {
      const isDebit =
        tx.kind === 'sale_invoice' || tx.kind === 'purchase_invoice' || tx.kind === 'debt_add';
      if (isDebit) {
        totalDebitsIQD += tx.amountIQD;
        netDelta += tx.amountIQD;
      } else {
        totalCreditsIQD += tx.amountIQD;
        netDelta -= tx.amountIQD;
      }
    }

    const currentBalance = targetParty
      ? targetParty.balanceIQD
      : vipParties.reduce((sum, p) => sum + p.balanceIQD, 0);

    const baseline = targetParty ? targetParty.balanceIQD - netDelta : 0;
    let running = baseline;

    const rows: LedgerSheetRow[] = scopedTransactions.map((tx, idx) => {
      const isDebit =
        tx.kind === 'sale_invoice' || tx.kind === 'purchase_invoice' || tx.kind === 'debt_add';
      running += isDebit ? tx.amountIQD : -tx.amountIQD;

      const linkedInv = tx.invoiceId ? invoiceByIdMap.get(tx.invoiceId) : undefined;
      let refLabel = 'قيد حساب';
      let refKind: LedgerSheetRow['refKind'] = 'debt';
      if (tx.kind === 'sale_invoice' || tx.kind === 'purchase_invoice') {
        refLabel = linkedInv ? `فاتورة #${linkedInv.invoiceNumber}` : 'فاتورة';
        refKind = 'invoice';
      } else if (tx.kind === 'payment_in' || tx.kind === 'credit_add') {
        refLabel = tx.voucherNumber ? `سند قبض #${tx.voucherNumber}` : 'سند قبض';
        refKind = 'receipt';
      } else if (tx.kind === 'payment_out') {
        refLabel = tx.voucherNumber ? `سند دفع #${tx.voucherNumber}` : 'سند دفع';
        refKind = 'payment';
      } else if (tx.kind === 'sale_return') {
        refLabel = 'مرتجع مبيعات';
        refKind = 'return';
      } else if (tx.kind === 'debt_add') {
        refLabel = tx.voucherNumber ? `إضافة دين #${tx.voucherNumber}` : 'قيد دين';
        refKind = 'debt';
      }

      let itemDetails = '';
      if (linkedInv && linkedInv.items.length > 0) {
        const preview = linkedInv.items
          .slice(0, 2)
          .map((it) => `${it.productName} × ${it.quantity}`)
          .join('، ');
        itemDetails =
          linkedInv.items.length > 2 ? `${preview} (+${linkedInv.items.length - 2} مواد)` : preview;
      }

      return {
        rowNum: idx + 1,
        date: formatDateAr(tx.date),
        partyName: selectedPartyId ? undefined : tx.partyName,
        refLabel,
        refKind,
        title: tx.title,
        itemDetails,
        debitIQD: isDebit ? tx.amountIQD : null,
        creditIQD: !isDebit ? tx.amountIQD : null,
        runningBalanceIQD: targetParty ? running : null,
        notes: tx.notes?.trim() || (linkedInv ? `مدفوع: ${formatNumber(linkedInv.paidIQD)}` : ''),
      };
    });

    const totalInvoicedIQD = scopedInvoices.reduce((s, inv) => s + inv.totalIQD, 0);
    const totalPaidOnInvoicesIQD = scopedInvoices.reduce((s, inv) => s + inv.paidIQD, 0);
    const vouchersCount = scopedTransactions.filter(
      (t) => t.kind !== 'sale_invoice' && t.kind !== 'purchase_invoice'
    ).length;

    const grossObligation = Math.max(totalDebitsIQD, totalInvoicedIQD);
    const collectionRate =
      grossObligation > 0
        ? Math.min(100, Math.round((totalCreditsIQD / grossObligation) * 100))
        : currentBalance <= 0
          ? 100
          : 0;

    return {
      openingBalanceIQD: baseline,
      populatedRows: rows,
      financialSummary: {
        currentBalance,
        totalDebitsIQD,
        totalCreditsIQD,
        totalInvoicedIQD,
        totalPaidOnInvoicesIQD,
        invoiceCount: scopedInvoices.length,
        vouchersCount,
        collectionRate,
      },
    };
  }, [scopedTransactions, scopedInvoices, targetParty, vipParties, selectedPartyId, invoiceByIdMap]);

  const activeSheetCount = Math.max(1, Math.ceil(populatedRows.length / ROWS_PER_SHEET));

  const themePalette = useMemo(() => {
    if (templateStyle === 'vip-silver') {
      return {
        bg: 'bg-[#F8F9FA]',
        border: 'border-[#747B88]',
        headerBg: 'bg-[#20222B]',
        headerText: 'text-[#E9ECF0]',
        accentBg: 'bg-[#E9ECF0]',
        accentText: 'text-[#0C0A14]',
        rowEven: 'bg-[#F6F4FA]/75',
        lineBorder: 'border-[#C4B5FD]',
        badgeBg: 'bg-[#0C0A14] text-[#E9ECF0] border border-[#9AA0AD]',
        label: 'قالب VIP الفضي المصقول',
      };
    }
    if (templateStyle === 'cloud-executive') {
      return {
        bg: 'bg-white',
        border: 'border-[#0C0A14]',
        headerBg: 'bg-[#0C0A14]',
        headerText: 'text-[#F5D061]',
        accentBg: 'bg-[#F4F5F7]',
        accentText: 'text-[#0C0A14]',
        rowEven: 'bg-slate-50/70',
        lineBorder: 'border-slate-300',
        badgeBg: 'bg-[#D4AF37] text-[#050408] border border-[#9A7214]',
        label: 'قالب السحابة التنفيذي الموثق',
      };
    }
    return {
      bg: 'bg-[#FAF6EA]',
      border: 'border-[#D4AF37]',
      headerBg: 'bg-[#050408]',
      headerText: 'text-[#F2C96B]',
      accentBg: 'bg-[#F7E8C1]/65',
      accentText: 'text-[#050408]',
      rowEven: 'bg-[#FAF6EA]/60',
      lineBorder: 'border-[#D6B872]/70',
      badgeBg: 'bg-[#050408] text-[#F2C96B] border border-[#D4AF37]',
      label: 'قالب VIP الذهبي الملكي',
    };
  }, [templateStyle]);

  const formatSignedBalanceText = (val: number | null | undefined) => {
    if (val === null || val === undefined) return '';
    if (val === 0) return '0 (خالص)';
    return `${formatNumber(Math.abs(val))} ${val > 0 ? 'عليه' : 'له'}`;
  };

  const renderPageNode = (pageIdx: number) => {
    // Page 0: Reorganized Detailed Cover Page
    if (pageIdx === 0) {
      const recentInvoices = [...scopedInvoices].reverse().slice(0, 6);

      return (
        <div
          key="vip-cover"
          dir="rtl"
          className={`w-[760px] min-h-[1060px] ${themePalette.bg} text-slate-900 p-7 flex flex-col justify-between border-[3px] ${themePalette.border}`}
        >
          <div
            className={`border-2 ${themePalette.border} rounded-2xl p-6 flex-1 flex flex-col justify-between gap-5`}
          >
            {/* 1. Top Business & VIP Accreditation Header */}
            <div className="flex items-start justify-between gap-4 border-b-2 border-[#D4AF37]/45 pb-4">
              <div>
                <div className="text-xl font-extrabold text-slate-900">
                  {settings.businessName || 'نظام الحسابات السحابي'}
                </div>
                {settings.businessSubtitle && (
                  <div className="text-xs font-bold text-[#8B6210] mt-0.5">
                    {settings.businessSubtitle}
                  </div>
                )}
                {(settings.phone || settings.address) && (
                  <div className="text-xs text-slate-600 mt-1 tabular-nums">
                    {[settings.phone, settings.address].filter(Boolean).join(' · ')}
                  </div>
                )}
              </div>

              <div className="text-left space-y-1.5">
                <div
                  className={`px-4 py-2 rounded-2xl inline-flex items-center gap-2 ${themePalette.badgeBg}`}
                >
                  <Crown className="w-4 h-4" />
                  <span className="text-xs font-extrabold">سجل عملاء VIP المعتمد</span>
                </div>
                <div className="text-[11px] font-extrabold text-slate-600 tabular-nums">
                  رقم الدفتر: #{notebook.notebookNumber} · {totalSheets} ورقة
                </div>
              </div>
            </div>

            {/* 2. Customer Identity Card */}
            <div className="rounded-2xl bg-white border-2 border-[#D4AF37]/65 p-5 space-y-3">
              <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-3">
                <div className="flex items-center gap-3">
                  {targetParty?.photoDataUrl ? (
                    <img
                      src={targetParty.photoDataUrl}
                      alt={activePartyTitle}
                      className="w-14 h-14 rounded-2xl object-cover border-2 border-[#D4AF37] shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-2xl bg-[#050408] text-[#F5D061] border border-[#D4AF37] flex items-center justify-center shrink-0">
                      <BookOpen className="w-6 h-6" />
                    </div>
                  )}
                  <div>
                    <div className="text-[11px] font-bold text-[#8B6210]">اسم العميل / الجهة</div>
                    <h1 className="text-2xl font-extrabold text-slate-900">{activePartyTitle}</h1>
                  </div>
                </div>
                {targetParty?.isVip && (
                  <span className="px-3 py-1 rounded-full bg-[#050408] text-[#F5D061] border border-[#D4AF37] text-xs font-extrabold">
                    {targetParty.vipTier || 'عميل VIP ذهبي'}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-3 text-xs">
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-slate-500 font-semibold">رقم الهاتف</div>
                  <div className="font-extrabold text-slate-900 mt-0.5 tabular-nums">
                    {targetParty?.phone || 'متعدد / غير مسجل'}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-slate-500 font-semibold">العنوان / المنطقة</div>
                  <div className="font-extrabold text-slate-900 mt-0.5">
                    {targetParty?.cityOrArea && targetParty.cityOrArea !== 'غير محدد'
                      ? targetParty.cityOrArea
                      : 'حسب الفواتير'}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-slate-500 font-semibold">نطاق الأوراق</div>
                  <div className="font-extrabold text-slate-900 mt-0.5 tabular-nums">
                    من ورقة 1 إلى {totalSheets}
                  </div>
                </div>
              </div>
            </div>

            {/* 3. Financial Summary 4-Box KPI Grid */}
            <div className="grid grid-cols-4 gap-2.5">
              <div className="rounded-xl bg-white border border-slate-300 p-3 text-center">
                <div className="text-[10.5px] font-bold text-slate-500">إجمالي المسحوبات والديون</div>
                <div className="text-sm font-extrabold text-rose-700 mt-1 tabular-nums">
                  {formatNumber(financialSummary.totalDebitsIQD)} د.ع
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                  {financialSummary.invoiceCount} فاتورة
                </div>
              </div>

              <div className="rounded-xl bg-white border border-slate-300 p-3 text-center">
                <div className="text-[10.5px] font-bold text-slate-500">إجمالي المقبوضات والدفعات</div>
                <div className="text-sm font-extrabold text-emerald-700 mt-1 tabular-nums">
                  {formatNumber(financialSummary.totalCreditsIQD)} د.ع
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                  {financialSummary.vouchersCount} سند / دفعة
                </div>
              </div>

              <div className="rounded-xl bg-white border border-slate-300 p-3 text-center">
                <div className="text-[10.5px] font-bold text-slate-500">نسبة التحصيل</div>
                <div className="text-sm font-extrabold text-[#8B6210] mt-1 tabular-nums">
                  {financialSummary.collectionRate}%
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                  {populatedRows.length} حركة مقيدة
                </div>
              </div>

              <div className="rounded-xl bg-[#050408] text-[#F5D061] border border-[#D4AF37] p-3 text-center">
                <div className="text-[10.5px] font-bold text-slate-300">الرصيد الصافي النهائي</div>
                <div className="text-sm font-extrabold mt-1 tabular-nums">
                  {formatNumber(Math.abs(financialSummary.currentBalance))} د.ع
                </div>
                <div className="text-[10px] font-bold text-slate-200 mt-0.5">
                  {financialSummary.currentBalance > 0
                    ? 'بذمة العميل'
                    : financialSummary.currentBalance < 0
                      ? 'رصيد للعميل'
                      : 'الحساب خالص'}
                </div>
              </div>
            </div>

            {/* 4. Detailed Invoices Breakdown Table OR VIP Directory */}
            <div className="flex-1 flex flex-col justify-start space-y-2">
              {recentInvoices.length > 0 ? (
                <div className={`rounded-xl overflow-hidden border ${themePalette.border} bg-white`}>
                  <div className={`px-3.5 py-2 ${themePalette.headerBg} ${themePalette.headerText} flex items-center justify-between text-xs font-extrabold`}>
                    <span>ملخص أحدث الفواتير المفصلة</span>
                    <span className="tabular-nums">إجمالي الفواتير: {scopedInvoices.length}</span>
                  </div>
                  <table className="w-full border-collapse text-[11px]">
                    <thead>
                      <tr className={`${themePalette.accentBg} text-slate-800 border-b ${themePalette.lineBorder}`}>
                        <th className="py-1.5 px-2 text-right font-extrabold">رقم الفاتورة</th>
                        <th className="py-1.5 px-2 text-right font-extrabold">التاريخ</th>
                        <th className="py-1.5 px-2 text-right font-extrabold">المواد</th>
                        <th className="py-1.5 px-2 text-center font-extrabold">الإجمالي</th>
                        <th className="py-1.5 px-2 text-center font-extrabold">المدفوع</th>
                        <th className="py-1.5 px-2 text-center font-extrabold">المتبقي</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentInvoices.map((inv, idx) => (
                        <tr
                          key={inv.id}
                          className={`border-t ${themePalette.lineBorder} ${idx % 2 === 1 ? themePalette.rowEven : ''}`}
                        >
                          <td className="py-1.5 px-2 font-extrabold tabular-nums">
                            #{inv.invoiceNumber}
                          </td>
                          <td className="py-1.5 px-2 tabular-nums text-slate-600">
                            {formatDateAr(inv.date)}
                          </td>
                          <td className="py-1.5 px-2 text-slate-700 truncate max-w-[200px]">
                            {inv.items.map((i) => `${i.productName} (${i.quantity})`).join('، ') || '—'}
                          </td>
                          <td className="py-1.5 px-2 text-center font-bold tabular-nums">
                            {formatNumber(inv.totalIQD)}
                          </td>
                          <td className="py-1.5 px-2 text-center font-bold text-emerald-700 tabular-nums">
                            {formatNumber(inv.paidIQD)}
                          </td>
                          <td className="py-1.5 px-2 text-center font-extrabold text-rose-700 tabular-nums">
                            {inv.remainingIQD > 0 ? formatNumber(inv.remainingIQD) : 'مسددة'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : !selectedPartyId && vipParties.length > 0 ? (
                <div className="rounded-xl bg-white border border-slate-300 p-4 text-right">
                  <div className="text-xs font-extrabold text-slate-800 mb-2">
                    فهرس عملاء VIP المشمولين ({vipParties.length}):
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-xs">
                    {vipParties.slice(0, 12).map((vp, idx) => (
                      <div
                        key={vp.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200"
                      >
                        <span className="flex items-center gap-1.5 font-bold truncate">
                          {vp.photoDataUrl && (
                            <img
                              src={vp.photoDataUrl}
                              alt={vp.name}
                              className="w-5 h-5 rounded-full object-cover border border-[#D4AF37] shrink-0"
                            />
                          )}
                          <span className="truncate">
                            {idx + 1}. {vp.name}
                          </span>
                        </span>
                        <span className="tabular-nums font-semibold text-slate-600 shrink-0">
                          {formatNumber(vp.balanceIQD)} د.ع
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-white border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                  دفتر منظم ومهيأ لتقييد فواتير وسندات العميل على مدار 60 ورقة مرقمة بالترتيب الزمني.
                </div>
              )}
            </div>

            {/* 5. Official Cover Footer */}
            <div className="border-t-2 border-[#D4AF37]/45 pt-3.5 flex items-center justify-between text-[11px] font-bold text-slate-600">
              <span>تاريخ الإصدار: {formatDateAr(notebook.createdAt)}</span>
              <span>{themePalette.label}</span>
              <span>مصادقة الإدارة والختم: ______________</span>
            </div>
          </div>
        </div>
      );
    }

    // Reorganized Detailed Ledger Sheet 1..60
    const sheetNum = pageIdx;
    const startIdx = (sheetNum - 1) * ROWS_PER_SHEET;
    const sheetRows = populatedRows.slice(startIdx, startIdx + ROWS_PER_SHEET);
    const prevRow = startIdx > 0 ? populatedRows[startIdx - 1] : null;
    const sheetOpeningBalance =
      sheetNum === 1
        ? openingBalanceIQD
        : prevRow?.runningBalanceIQD ?? null;

    const pageDebitSum = sheetRows.reduce((s, r) => s + (r.debitIQD || 0), 0);
    const pageCreditSum = sheetRows.reduce((s, r) => s + (r.creditIQD || 0), 0);
    const lastSheetRow = [...sheetRows].reverse().find((r) => r.runningBalanceIQD !== null);
    const sheetClosingBalance =
      lastSheetRow?.runningBalanceIQD ??
      (sheetOpeningBalance !== null ? sheetOpeningBalance + pageDebitSum - pageCreditSum : null);

    return (
      <div
        key={`vip-sheet-${sheetNum}`}
        dir="rtl"
        className={`w-[760px] min-h-[1060px] ${themePalette.bg} text-slate-900 p-6 flex flex-col justify-between border-2 ${themePalette.border}`}
      >
        <div className="space-y-2.5">
          {/* Structured Sheet Top Header */}
          <div className="flex items-center justify-between gap-3 border-b-2 border-[#D4AF37]/60 pb-2.5">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#050408] text-[#F5D061] flex items-center justify-center shrink-0">
                <Crown className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-extrabold text-slate-900">
                  {settings.businessName || notebook.title} — كشف تفصيلي
                </div>
                <div className="text-[11px] font-bold text-slate-600 tabular-nums">
                  دفتر #{notebook.notebookNumber} · العميل: {activePartyTitle}
                  {targetParty?.phone ? ` (${targetParty.phone})` : ''}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`px-3.5 py-1 rounded-xl text-xs font-extrabold tabular-nums ${themePalette.badgeBg}`}
              >
                ورقة {sheetNum} من {totalSheets}
              </span>
            </div>
          </div>

          {/* Opening Carry-Forward Balance Strip */}
          <div className="rounded-xl bg-white border border-slate-300 px-3.5 py-2 flex items-center justify-between text-[11px]">
            <span className="font-extrabold text-slate-700">
              {sheetNum === 1 ? 'الرصيد الافتتاحي (أول المدة):' : `الرصيد المنقول من ورقة (${sheetNum - 1}):`}
            </span>
            <span className="font-extrabold text-[#8B6210] tabular-nums">
              {targetParty
                ? `${formatSignedBalanceText(sheetOpeningBalance)} د.ع`
                : 'دفتر مجمّع لعملاء VIP'}
            </span>
          </div>

          {/* 16-Row Organized 8-Column Ledger Table */}
          <div className={`rounded-xl overflow-hidden border-2 ${themePalette.border} bg-white`}>
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className={`${themePalette.headerBg} ${themePalette.headerText}`}>
                  <th className="py-2 px-1.5 text-center font-extrabold w-8 border-l border-white/15">
                    ت
                  </th>
                  <th className="py-2 px-1.5 text-right font-extrabold w-20 border-l border-white/15">
                    التاريخ
                  </th>
                  <th className="py-2 px-1.5 text-center font-extrabold w-24 border-l border-white/15">
                    المرجع / النوع
                  </th>
                  <th className="py-2 px-2 text-right font-extrabold border-l border-white/15">
                    البيان وتفاصيل المواد
                  </th>
                  <th className="py-2 px-1.5 text-center font-extrabold w-20 border-l border-white/15">
                    عليه
                  </th>
                  <th className="py-2 px-1.5 text-center font-extrabold w-20 border-l border-white/15">
                    له
                  </th>
                  <th className="py-2 px-1.5 text-center font-extrabold w-24 border-l border-white/15">
                    الرصيد
                  </th>
                  <th className="py-2 px-1.5 text-right font-extrabold w-20">ملاحظات</th>
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: ROWS_PER_SHEET }).map((_, rowOffset) => {
                  const rowData = sheetRows[rowOffset];
                  const globalLineNum = startIdx + rowOffset + 1;
                  return (
                    <tr
                      key={`sheet-${sheetNum}-row-${rowOffset}`}
                      className={`border-t ${themePalette.lineBorder} ${
                        rowOffset % 2 === 1 ? themePalette.rowEven : ''
                      } h-[45px]`}
                    >
                      <td
                        className={`px-1 text-center font-bold text-slate-600 ${themePalette.accentBg} border-l ${themePalette.lineBorder} tabular-nums`}
                      >
                        {globalLineNum}
                      </td>
                      <td
                        className={`px-1.5 text-right text-slate-700 border-l ${themePalette.lineBorder} tabular-nums whitespace-nowrap text-[10px]`}
                      >
                        {rowData ? rowData.date : ''}
                      </td>
                      <td
                        className={`px-1 text-center border-l ${themePalette.lineBorder}`}
                      >
                        {rowData ? (
                          <span
                            className={`inline-block px-1.5 py-0.5 rounded text-[9.5px] font-extrabold ${
                              rowData.refKind === 'invoice'
                                ? 'bg-[#050408] text-[#F5D061]'
                                : rowData.refKind === 'receipt'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : rowData.refKind === 'payment' || rowData.refKind === 'debt'
                                    ? 'bg-rose-100 text-rose-800'
                                    : 'bg-slate-200 text-slate-800'
                            }`}
                          >
                            {rowData.refLabel}
                          </span>
                        ) : (
                          ''
                        )}
                      </td>
                      <td
                        className={`px-2 py-1 text-right border-l ${themePalette.lineBorder}`}
                      >
                        {rowData ? (
                          <div className="leading-tight">
                            <div className="font-bold text-slate-900">
                              {rowData.partyName ? `${rowData.partyName} — ` : ''}
                              {rowData.title}
                            </div>
                            {rowData.itemDetails && (
                              <div className="text-[9.5px] text-slate-500 mt-0.5 truncate max-w-[190px]">
                                {rowData.itemDetails}
                              </div>
                            )}
                          </div>
                        ) : (
                          ''
                        )}
                      </td>
                      <td
                        className={`px-1.5 text-center font-bold text-rose-700 border-l ${themePalette.lineBorder} tabular-nums whitespace-nowrap`}
                      >
                        {rowData?.debitIQD !== null && rowData?.debitIQD !== undefined
                          ? formatNumber(rowData.debitIQD)
                          : ''}
                      </td>
                      <td
                        className={`px-1.5 text-center font-bold text-emerald-700 border-l ${themePalette.lineBorder} tabular-nums whitespace-nowrap`}
                      >
                        {rowData?.creditIQD !== null && rowData?.creditIQD !== undefined
                          ? formatNumber(rowData.creditIQD)
                          : ''}
                      </td>
                      <td
                        className={`px-1.5 text-center font-extrabold text-slate-900 border-l ${themePalette.lineBorder} tabular-nums whitespace-nowrap text-[10px]`}
                      >
                        {rowData ? formatSignedBalanceText(rowData.runningBalanceIQD) : ''}
                      </td>
                      <td className="px-1.5 text-right text-[9.5px] text-slate-600 truncate max-w-[85px]">
                        {rowData?.notes || ''}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr
                  className={`border-t-2 ${themePalette.border} ${themePalette.accentBg} font-extrabold text-[11px]`}
                >
                  <td colSpan={4} className="py-2 px-3 text-right text-slate-900">
                    خلاصة الورقة ({sheetNum}) — المنقول للورقة {sheetNum < totalSheets ? sheetNum + 1 : 'النهائية'}
                  </td>
                  <td className="py-2 px-1.5 text-center text-rose-700 tabular-nums">
                    {pageDebitSum > 0 ? formatNumber(pageDebitSum) : '—'}
                  </td>
                  <td className="py-2 px-1.5 text-center text-emerald-700 tabular-nums">
                    {pageCreditSum > 0 ? formatNumber(pageCreditSum) : '—'}
                  </td>
                  <td colSpan={2} className="py-2 px-2 text-center text-slate-900 tabular-nums">
                    {targetParty && sheetClosingBalance !== null
                      ? formatSignedBalanceText(sheetClosingBalance)
                      : '—'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Sheet Footer */}
        <div className="pt-2.5 border-t border-slate-300 flex items-center justify-between text-[11px] font-bold text-slate-600">
          <span>
            {settings.organizerName ? `المنظم: ${settings.organizerName}` : 'دفتر عملاء VIP'}
          </span>
          <span>ورقة {sheetNum} / {totalSheets}</span>
          <span>توقيع ومصادقة العميل: ______________</span>
        </div>
      </div>
    );
  };

  const pagesToExport = useMemo(() => {
    if (exportScope === 'current') return [currentPage];
    if (exportScope === 'active') {
      return [0, ...Array.from({ length: activeSheetCount }, (_, i) => i + 1)];
    }
    return Array.from({ length: totalSheets + 1 }, (_, i) => i);
  }, [exportScope, currentPage, activeSheetCount, totalSheets]);

  const handleExportPdf = async () => {
    cancelExportRef.current = false;
    setExportBusy(true);
    setNotice(null);
    const total = pagesToExport.length;
    setExportProgress({ current: 0, total });

    try {
      const pdf = new jsPDF({
        orientation: 'p',
        unit: 'mm',
        format: 'a4',
        compress: true,
      });

      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const margin = 5;
      const usableW = pageW - margin * 2;
      const usableH = pageH - margin * 2;

      for (let i = 0; i < total; i++) {
        if (cancelExportRef.current) {
          setNotice('تم إيقاف إنشاء ملف PDF.');
          return;
        }
        const pageIdx = pagesToExport[i];
        setCapturePageIndex(pageIdx);
        setExportProgress({ current: i + 1, total });

        // Wait 2 animation frames for DOM commit
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        );

        const node = captureRef.current;
        if (!node) continue;

        const canvas = await html2canvas(node, {
          scale: total > 20 ? 2.5 : 3.5,
          backgroundColor: '#ffffff',
          useCORS: true,
          logging: false,
          windowWidth: 760,
        });

        if (i > 0) {
          pdf.addPage('a4', 'p');
        }

        const ratio = Math.min(usableW / canvas.width, usableH / canvas.height);
        const drawW = canvas.width * ratio;
        const drawH = canvas.height * ratio;
        const offsetX = (pageW - drawW) / 2;

        const imgData = canvas.toDataURL('image/jpeg', 0.9);
        pdf.addImage(imgData, 'JPEG', offsetX, margin, drawW, drawH, undefined, 'FAST');
      }

      const safeTitle = `${notebook.title}_${activePartyTitle}`.replace(/[\\/:*?"<>|]+/g, '_');
      const fileName = `${safeTitle}_${total}_صفحة.pdf`;
      pdf.save(fileName);
      setNotice(`تم حفظ الدفتر بنجاح (${fileName})`);
      window.setTimeout(() => setNotice(null), 4000);
    } catch (err) {
      console.error('VIP Notebook PDF export error:', err);
      setNotice('تعذر إنشاء ملف PDF، يمكنك استخدام زر الطباعة المباشرة.');
    } finally {
      setCapturePageIndex(null);
      setExportProgress(null);
      setExportBusy(false);
    }
  };

  const modalContent = (
    <div
      dir="rtl"
      className="print-modal-root fixed inset-0 z-50 bg-[#F6F4FA] dark:bg-[#050408] text-slate-900 dark:text-white flex flex-col overflow-y-auto print:static print:bg-white print:p-0 print:overflow-visible"
    >
      <style>{`@page { size: A4 portrait; margin: 5mm; }`}</style>

      {/* Top Sticky Header */}
      <header className="no-print sticky top-0 z-30 bg-[#F6F4FA]/95 dark:bg-[#050408]/95 backdrop-blur border-b border-slate-200/70 dark:border-slate-800 px-4 py-3">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              cancelExportRef.current = true;
              onClose();
            }}
            className="w-10 h-10 rounded-full bg-white dark:bg-[#1C1E26] border border-slate-200 dark:border-slate-700 flex items-center justify-center cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="text-center min-w-0">
            <h2 className="text-sm sm:text-base font-extrabold truncate flex items-center justify-center gap-1.5">
              <Crown className="w-4 h-4 text-[#D4AF37]" />
              <span>دفتر العميل المفصل — {activePartyTitle}</span>
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
              #{notebook.notebookNumber} · {totalSheets} ورقة · {populatedRows.length} حركة
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={exportBusy}
              onClick={handleExportPdf}
              className="h-10 px-3.5 rounded-full bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/45 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {exportBusy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileDown className="w-4 h-4" />
              )}
              <span>PDF</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="w-10 h-10 rounded-full bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] flex items-center justify-center shadow-sm cursor-pointer"
              aria-label="طباعة"
              title="طباعة الدفتر"
            >
              <Printer className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Reorganized Controls, Tabs, Detailed Statement & Interactive Viewer */}
      <main className="no-print flex-1 w-full max-w-3xl mx-auto px-4 py-4 space-y-4">
        {notice && (
          <div className="px-4 py-2.5 rounded-2xl bg-[#0C0A14] text-[#F5D061] border border-[#D4AF37]/40 text-xs font-bold text-center">
            {notice}
          </div>
        )}

        {exportProgress && (
          <div className="p-3.5 rounded-2xl bg-[#0C0A14] border border-[#D4AF37]/45 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-[#F5D061]">
              <span>
                جاري تجهيز الدفتر PDF... صفحة {exportProgress.current} من {exportProgress.total}
              </span>
              <button
                type="button"
                onClick={() => {
                  cancelExportRef.current = true;
                }}
                className="px-2.5 py-0.5 rounded-lg bg-red-500/20 text-red-300 text-[11px] cursor-pointer"
              >
                إيقاف
              </button>
            </div>
            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-[#D4AF37] transition-all"
                style={{
                  width: `${Math.round((exportProgress.current / exportProgress.total) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* Top Bar: Customer Selector + 3 Organized View Tabs */}
        <div className="rounded-2xl bg-white dark:bg-[#0C0A14] border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
          {customerParties.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-extrabold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5">
                <UserCheck className="w-4 h-4 text-[#D4AF37]" />
                <span>العميل المعروض بالدفتر:</span>
              </label>
              <select
                value={selectedPartyId}
                onChange={(e) => {
                  setSelectedPartyId(e.target.value);
                  setCurrentPage(0);
                }}
                className="flex-1 min-w-[200px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#1C1E26] border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-[#D4AF37]"
              >
                <option value="">دفتر عام لجميع عملاء VIP ({vipParties.length})</option>
                {customerParties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.isVip ? '★ VIP' : ''} — الرصيد: {formatNumber(p.balanceIQD)} د.ع
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* 3 Reorganized Section Tabs */}
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-[#050408]">
            <button
              type="button"
              onClick={() => setActiveViewTab('sheets')}
              className={`py-2 px-2 rounded-lg text-[11px] sm:text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                activeViewTab === 'sheets'
                  ? 'bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408]'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>أوراق الدفتر ({totalSheets})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveViewTab('detailed')}
              className={`py-2 px-2 rounded-lg text-[11px] sm:text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                activeViewTab === 'detailed'
                  ? 'bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408]'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <ReceiptText className="w-3.5 h-3.5" />
              <span>الفواتير والسندات ({scopedInvoices.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveViewTab('summary')}
              className={`py-2 px-2 rounded-lg text-[11px] sm:text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                activeViewTab === 'summary'
                  ? 'bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408]'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>الملخص المالي</span>
            </button>
          </div>
        </div>

        {/* TAB 1: Interactive 60-Sheet A4 Viewer */}
        {activeViewTab === 'sheets' && (
          <>
            <div className="rounded-2xl bg-white dark:bg-[#0C0A14] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-600 dark:text-slate-300">
                  تصميم وقالب الدفتر
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'vip-gold', label: 'VIP ذهبي' },
                      { id: 'vip-silver', label: 'VIP فضي' },
                      { id: 'cloud-executive', label: 'تنفيذي' },
                    ] as const
                  ).map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setTemplateStyle(tpl.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                        templateStyle === tpl.id
                          ? 'bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408]'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <span className="text-xs font-extrabold text-slate-600 dark:text-slate-300">
                  نطاق التصدير / الطباعة
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'active', label: `الأوراق النشطة (${activeSheetCount})` },
                      { id: 'full60', label: `الدفتر كامل (${totalSheets})` },
                      { id: 'current', label: 'الصفحة الحالية' },
                    ] as const
                  ).map((sc) => (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => setExportScope(sc.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                        exportScope === sc.id
                          ? 'bg-[#D4AF37] text-[#050408]'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {sc.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Page Flipper */}
            <div className="rounded-2xl bg-white dark:bg-[#0C0A14] border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={currentPage <= 0}
                  onClick={() => setCurrentPage((p) => Math.max(0, p - 1))}
                  className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-35 cursor-pointer"
                  aria-label="السابق"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <span className="px-3 py-1.5 rounded-xl bg-[#0C0A14] text-[#F5D061] text-xs font-extrabold tabular-nums">
                  {currentPage === 0 ? 'الغلاف المفصل' : `ورقة ${currentPage} / ${totalSheets}`}
                </span>
                <button
                  type="button"
                  disabled={currentPage >= totalSheets}
                  onClick={() => setCurrentPage((p) => Math.min(totalSheets, p + 1))}
                  className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-35 cursor-pointer"
                  aria-label="التالي"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {[0, 1, activeSheetCount, 10, 20, 30, 60]
                  .filter((pg, i, arr) => pg <= totalSheets && arr.indexOf(pg) === i)
                  .sort((a, b) => a - b)
                  .map((pg) => (
                    <button
                      key={pg}
                      type="button"
                      onClick={() => setCurrentPage(pg)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold tabular-nums cursor-pointer ${
                        currentPage === pg
                          ? 'bg-[#D4AF37] text-[#050408]'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {pg === 0 ? 'الغلاف' : pg}
                    </button>
                  ))}
              </div>
            </div>

            {/* Interactive Scaled Page Preview */}
            {(() => {
              const sheetWidth = 760;
              const fitScale = Math.min(1, previewFrameWidth / sheetWidth);
              const scaledHeight = Math.max(
                Math.round(1060 * fitScale),
                Math.round(measuredSheetHeight * fitScale)
              );
              return (
                <div className="pb-4">
                  <div
                    ref={previewFrameRef}
                    style={{ height: `${scaledHeight}px` }}
                    className="relative w-full max-w-[760px] mx-auto overflow-hidden rounded-xl shadow-2xl bg-white"
                  >
                    {/* LTR coordinate container so centered scaling never drifts or clips in RTL */}
                    <div dir="ltr" className="relative w-full h-full">
                      <div
                        ref={previewSheetRef}
                        style={{
                          width: `${sheetWidth}px`,
                          position: 'absolute',
                          top: 0,
                          left: '50%',
                          transform: `translateX(-50%) scale(${fitScale})`,
                          transformOrigin: 'top center',
                        }}
                      >
                        {renderPageNode(currentPage)}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}
          </>
        )}

        {/* TAB 2: Detailed Breakdown of Customer Invoices & Vouchers */}
        {activeViewTab === 'detailed' && (
          <div className="space-y-4">
            {/* Customer Invoices with Item Details */}
            <div className="rounded-2xl bg-white dark:bg-[#0C0A14] border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-4 py-3 bg-[#0C0A14] text-[#F5D061] flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-xs font-extrabold">
                  <FileText className="w-4 h-4" />
                  <span>فواتير العميل وتفاصيل المواد ({scopedInvoices.length})</span>
                </span>
                <span className="text-xs font-extrabold tabular-nums">
                  {formatNumber(financialSummary.totalInvoicedIQD)} د.ع
                </span>
              </div>

              {scopedInvoices.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  لا توجد فواتير مسجلة ضمن نطاق هذا الدفتر بعد.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {[...scopedInvoices].reverse().map((inv) => (
                    <div key={inv.id} className="p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="px-2.5 py-0.5 rounded-lg bg-[#0C0A14] text-[#F5D061] text-xs font-extrabold tabular-nums">
                              #{inv.invoiceNumber}
                            </span>
                            <span className="text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                              {formatDateAr(inv.date)}
                            </span>
                          </div>
                          {!selectedPartyId && inv.partyName && (
                            <div className="text-xs font-extrabold mt-1 text-slate-800 dark:text-white">
                              {inv.partyName}
                            </div>
                          )}
                        </div>

                        <div className="text-left tabular-nums">
                          <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                            {formatNumber(inv.totalIQD)} د.ع
                          </div>
                          <div className="text-[11px] font-bold">
                            {inv.remainingIQD > 0 ? (
                              <span className="text-rose-500">
                                متبقي {formatNumber(inv.remainingIQD)} د.ع
                              </span>
                            ) : (
                              <span className="text-emerald-500">مدفوعة بالكامل</span>
                            )}
                          </div>
                        </div>
                      </div>

                      {inv.items.length > 0 && (
                        <div className="rounded-xl bg-slate-50 dark:bg-[#050408] border border-slate-200/80 dark:border-slate-800 p-2.5 space-y-1 text-xs">
                          {inv.items.map((item, idx) => (
                            <div
                              key={`${inv.id}-${item.productId}-${idx}`}
                              className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-300"
                            >
                              <span className="truncate font-semibold">
                                • {item.productName} ({item.quantity} {item.unit})
                              </span>
                              <span className="font-bold tabular-nums shrink-0">
                                {formatNumber(item.totalIQD)} د.ع
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Chronological Ledger Transactions */}
            <div className="rounded-2xl bg-white dark:bg-[#0C0A14] border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-4 py-3 bg-slate-100 dark:bg-[#1C1E26] flex items-center justify-between text-xs font-extrabold text-slate-800 dark:text-white">
                <span>سجل السندات والقيود ({populatedRows.length})</span>
                <span className="tabular-nums text-[#9A7214] dark:text-[#F5D061]">
                  موزعة على {activeSheetCount} ورقة
                </span>
              </div>
              {populatedRows.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  لا توجد حركات مالية مسجلة حتى الآن.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {[...populatedRows].reverse().map((row) => (
                    <div
                      key={row.rowNum}
                      className="px-4 py-3 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span
                          className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                            row.debitIQD
                              ? 'bg-rose-500/10 text-rose-500'
                              : 'bg-emerald-500/10 text-emerald-500'
                          }`}
                        >
                          {row.debitIQD ? (
                            <ArrowUpRight className="w-4 h-4" />
                          ) : (
                            <ArrowDownLeft className="w-4 h-4" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="font-extrabold text-slate-900 dark:text-white truncate">
                            {row.partyName ? `${row.partyName} — ` : ''}
                            {row.title}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                            {row.date} · {row.refLabel}
                            {row.itemDetails ? ` · ${row.itemDetails}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="text-left shrink-0 tabular-nums">
                        <div
                          className={`font-extrabold ${
                            row.debitIQD ? 'text-rose-500' : 'text-emerald-500'
                          }`}
                        >
                          {row.debitIQD
                            ? `+${formatNumber(row.debitIQD)} عليه`
                            : `-${formatNumber(row.creditIQD || 0)} له`}
                        </div>
                        {row.runningBalanceIQD !== null && (
                          <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                            الرصيد: {formatSignedBalanceText(row.runningBalanceIQD)}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: Financial Health Summary */}
        {activeViewTab === 'summary' && (
          <div className="space-y-4">
            <div className="rounded-[24px] bg-[#0C0A14] border border-[#D4AF37]/50 p-5 text-white space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs text-[#F5D061] font-bold">الرصيد الصافي الحالي</div>
                  <div className="text-2xl sm:text-3xl font-extrabold mt-1 tabular-nums">
                    {formatNumber(Math.abs(financialSummary.currentBalance))} د.ع
                  </div>
                </div>
                <span
                  className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold ${
                    financialSummary.currentBalance > 0
                      ? 'bg-rose-500/20 text-rose-300'
                      : financialSummary.currentBalance < 0
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-[#D4AF37]/20 text-[#F5D061]'
                  }`}
                >
                  {financialSummary.currentBalance > 0
                    ? 'مبلغ بذمة العميل'
                    : financialSummary.currentBalance < 0
                      ? 'رصيد مستحق للعميل'
                      : 'الحساب مصفّر بالكامل'}
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">نسبة التسديد والتحصيل</span>
                  <span className="font-extrabold text-[#F5D061] tabular-nums">
                    {financialSummary.collectionRate}%
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-[#D4AF37] rounded-full transition-all"
                    style={{ width: `${financialSummary.collectionRate}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-white dark:bg-[#0C0A14] border border-slate-200 dark:border-slate-800 p-4 space-y-1">
                <div className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  مجموع المسحوبات والديون (عليه)
                </div>
                <div className="text-lg font-extrabold text-rose-500 tabular-nums">
                  {formatNumber(financialSummary.totalDebitsIQD)} د.ع
                </div>
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#0C0A14] border border-slate-200 dark:border-slate-800 p-4 space-y-1">
                <div className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  إجمالي الدفعات والمقبوضات (له)
                </div>
                <div className="text-lg font-extrabold text-emerald-500 tabular-nums">
                  {formatNumber(financialSummary.totalCreditsIQD)} د.ع
                </div>
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#0C0A14] border border-slate-200 dark:border-slate-800 p-4 space-y-1">
                <div className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  عدد الفواتير والسندات
                </div>
                <div className="text-lg font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {financialSummary.invoiceCount} فاتورة · {financialSummary.vouchersCount} سند
                </div>
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#0C0A14] border border-slate-200 dark:border-slate-800 p-4 space-y-1">
                <div className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  الأوراق المستخدمة في الدفتر
                </div>
                <div className="text-lg font-extrabold text-[#9A7214] dark:text-[#F5D061] tabular-nums">
                  {activeSheetCount} من {totalSheets} ورقة
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setActiveViewTab('sheets');
                setCurrentPage(0);
              }}
              className="w-full py-3.5 px-4 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <BookOpen className="w-4 h-4" />
              <span>استعراض صفحات الدفتر المرقم (60 ورقة)</span>
            </button>
          </div>
        )}
      </main>

      {/* Off-screen Single-Page PDF Capture Node */}
      {capturePageIndex !== null && (
        <div aria-hidden="true" className="no-print fixed -left-[99999px] top-0 pointer-events-none">
          <div ref={captureRef}>{renderPageNode(capturePageIndex)}</div>
        </div>
      )}

      {/* Print Container */}
      <div className="hidden print:block print-container">
        {pagesToExport.map((pageIdx, idx) => (
          <div
            key={`print-vip-${pageIdx}`}
            className={idx < pagesToExport.length - 1 ? 'break-after-page' : undefined}
          >
            {renderPageNode(pageIdx)}
          </div>
        ))}
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}
