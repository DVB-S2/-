import { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Download,
  FileSpreadsheet,
  Package,
  Printer,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { CurrencyCode, LedgerState, ZReportSummaryData } from '../types/ledger';
import {
  addDaysIso,
  downloadCsv,
  formatDateAr,
  formatNumber,
  todayIsoDate,
} from '../utils/formatters';
import { MoneyText } from './MoneyText';
import { PrintDocumentModal } from './PrintDocumentModal';

interface ReportsViewProps {
  state: LedgerState;
  currency: CurrencyCode;
  metrics: {
    totalReceivablesIQD: number;
    totalPayablesIQD: number;
    totalSalesIQD: number;
    totalPurchasesIQD: number;
    grossProfitFromInvoicesIQD: number;
    netProfitIQD: number;
    totalExpensesIQD: number;
    cashboxBalanceIQD: number;
    inventoryValueCostIQD: number;
  };
}

type ProductSortOption = 'profit' | 'qty' | 'revenue';

export function ReportsView({ state, currency, metrics }: ReportsViewProps) {
  const [period, setPeriod] = useState<'all' | 'today' | 'week' | 'month' | 'custom'>('all');
  const [fromDate, setFromDate] = useState(addDaysIso(todayIsoDate(), -30));
  const [toDate, setToDate] = useState(todayIsoDate());
  const [zReportDate, setZReportDate] = useState(todayIsoDate());
  const [showZReportPrint, setShowZReportPrint] = useState(false);
  const [productSort, setProductSort] = useState<ProductSortOption>('profit');

  const zReportData: ZReportSummaryData = useMemo(() => {
    const target = zReportDate || todayIsoDate();
    const salesOnDate = state.invoices.filter((i) => i.type === 'sale' && i.date === target);
    const purchasesOnDate = state.invoices.filter((i) => i.type === 'purchase' && i.date === target);
    const returnsOnDate = state.returns.filter((r) => r.date === target);

    const totalSalesIQD = salesOnDate.reduce((s, i) => s + i.totalIQD, 0);
    const cashSalesIQD = salesOnDate.reduce((s, i) => s + Math.min(i.paidIQD, i.totalIQD), 0);
    const creditSalesIQD = Math.max(0, totalSalesIQD - cashSalesIQD);

    const totalPurchasesIQD = purchasesOnDate.reduce((s, i) => s + i.totalIQD, 0);

    const cashReceiptsTxs = state.transactions.filter(
      (t) => t.kind === 'payment_in' && t.date === target
    );
    const cashReceiptsIQD = cashReceiptsTxs.reduce((s, t) => s + t.amountIQD, 0);

    const supplierAndGeneralOutIQD = state.transactions
      .filter((t) => t.kind === 'payment_out' && t.date === target)
      .reduce((s, t) => s + t.amountIQD, 0);

    const expenseTxs = state.transactions.filter((t) => t.kind === 'expense' && t.date === target);
    const expensesIQD = expenseTxs.reduce((s, t) => s + t.amountIQD, 0);

    const returnsTotalIQD = returnsOnDate.reduce((s, r) => s + r.totalRefundIQD, 0);
    const returnsCashIQD = returnsOnDate
      .filter((r) => r.refundMethod === 'cash')
      .reduce((s, r) => s + r.totalRefundIQD, 0);

    const netDailyCashIQD = cashReceiptsIQD - supplierAndGeneralOutIQD - expensesIQD;

    const grossDayProfitIQD =
      salesOnDate.reduce((sum, inv) => {
        const itemsProfit = inv.items.reduce(
          (acc, line) => acc + (line.unitPriceIQD - line.costPriceIQD) * line.quantity,
          0
        );
        return sum + itemsProfit - inv.discountIQD;
      }, 0) -
      returnsOnDate.reduce((sum, ret) => {
        return (
          sum +
          ret.items.reduce(
            (acc, line) => acc + (line.unitPriceIQD - line.costPriceIQD) * line.quantity,
            0
          )
        );
      }, 0);

    return {
      date: target,
      salesCount: salesOnDate.length,
      cashSalesIQD,
      creditSalesIQD,
      totalSalesIQD,
      purchasesCount: purchasesOnDate.length,
      totalPurchasesIQD,
      cashReceiptsIQD,
      cashReceiptsCount: cashReceiptsTxs.length,
      supplierAndGeneralOutIQD,
      expensesIQD,
      expensesCount: expenseTxs.length,
      returnsTotalIQD,
      returnsCashIQD,
      returnsCount: returnsOnDate.length,
      netDailyCashIQD,
      cumulativeCashboxIQD: metrics.cashboxBalanceIQD,
      grossDayProfitIQD,
    };
  }, [
    zReportDate,
    state.invoices,
    state.returns,
    state.transactions,
    metrics.cashboxBalanceIQD,
  ]);

  const periodMetrics = useMemo(() => {
    const today = todayIsoDate();
    const weekStart = addDaysIso(today, -6);
    const monthPrefix = today.slice(0, 7);

    const matchesPeriod = (d: string) => {
      if (period === 'today') return d === today;
      if (period === 'week') return d >= weekStart && d <= today;
      if (period === 'month') return d.startsWith(monthPrefix);
      if (period === 'custom') return d >= fromDate && d <= toDate;
      return true;
    };

    const sales = state.invoices.filter((i) => i.type === 'sale' && matchesPeriod(i.date));
    const purchases = state.invoices.filter((i) => i.type === 'purchase' && matchesPeriod(i.date));
    const returns = state.returns.filter((r) => matchesPeriod(r.date));
    const expenses = state.transactions.filter((t) => t.kind === 'expense' && matchesPeriod(t.date));

    const grossSalesIQD = sales.reduce((s, i) => s + i.totalIQD, 0);
    const totalReturnsIQD = returns.reduce((s, r) => s + r.totalRefundIQD, 0);
    const totalSalesIQD = Math.max(0, grossSalesIQD - totalReturnsIQD);
    const totalPurchasesIQD = purchases.reduce((s, i) => s + i.totalIQD, 0);
    const totalExpensesIQD = expenses.reduce((s, t) => s + t.amountIQD, 0);

    const grossProfitIQD =
      sales.reduce((sum, inv) => {
        const itemsProfit = inv.items.reduce(
          (acc, line) => acc + (line.unitPriceIQD - line.costPriceIQD) * line.quantity,
          0
        );
        return sum + itemsProfit - inv.discountIQD;
      }, 0) -
      returns.reduce((sum, ret) => {
        return (
          sum +
          ret.items.reduce(
            (acc, line) => acc + (line.unitPriceIQD - line.costPriceIQD) * line.quantity,
            0
          )
        );
      }, 0);

    const netProfitIQD = grossProfitIQD - totalExpensesIQD;

    const productStatsMap = new Map<
      string,
      {
        id: string;
        name: string;
        unit: string;
        qtySold: number;
        qtyReturned: number;
        revenueIQD: number;
        costIQD: number;
        profitIQD: number;
      }
    >();

    for (const inv of sales) {
      for (const line of inv.items) {
        const prev = productStatsMap.get(line.productId) ?? {
          id: line.productId,
          name: line.productName,
          unit: line.unit,
          qtySold: 0,
          qtyReturned: 0,
          revenueIQD: 0,
          costIQD: 0,
          profitIQD: 0,
        };
        productStatsMap.set(line.productId, {
          ...prev,
          qtySold: prev.qtySold + line.quantity,
          revenueIQD: prev.revenueIQD + line.totalIQD,
          costIQD: prev.costIQD + line.costPriceIQD * line.quantity,
          profitIQD:
            prev.profitIQD + (line.unitPriceIQD - line.costPriceIQD) * line.quantity,
        });
      }
    }

    for (const ret of returns) {
      for (const line of ret.items) {
        const prev = productStatsMap.get(line.productId);
        if (!prev) continue;
        productStatsMap.set(line.productId, {
          ...prev,
          qtyReturned: prev.qtyReturned + line.quantity,
          qtySold: Math.max(0, prev.qtySold - line.quantity),
          revenueIQD: Math.max(0, prev.revenueIQD - line.totalIQD),
          costIQD: Math.max(0, prev.costIQD - line.costPriceIQD * line.quantity),
          profitIQD:
            prev.profitIQD - (line.unitPriceIQD - line.costPriceIQD) * line.quantity,
        });
      }
    }

    const activeSoldProducts = Array.from(productStatsMap.values()).filter((p) => p.qtySold > 0);
    const maxSoldQty = activeSoldProducts.reduce((m, p) => Math.max(m, p.qtySold), 0);

    const productProfitRows = activeSoldProducts
      .map((p) => {
        const marginPct = p.revenueIQD > 0 ? Math.round((p.profitIQD / p.revenueIQD) * 100) : 0;
        let movementLabel: 'سريع الحركة' | 'متوسط الحركة' | 'بطيء الحركة' = 'بطيء الحركة';
        let movementTone: 'emerald' | 'amber' | 'slate' = 'slate';
        if (p.qtySold >= Math.max(10, Math.round(maxSoldQty * 0.5))) {
          movementLabel = 'سريع الحركة';
          movementTone = 'emerald';
        } else if (p.qtySold >= 3) {
          movementLabel = 'متوسط الحركة';
          movementTone = 'amber';
        }
        return {
          ...p,
          marginPct,
          movementLabel,
          movementTone,
        };
      })
      .sort((a, b) => {
        if (productSort === 'qty') return b.qtySold - a.qtySold;
        if (productSort === 'revenue') return b.revenueIQD - a.revenueIQD;
        return b.profitIQD - a.profitIQD;
      });

    // Stagnant items: items in stock with 0 sales during selected period
    const stagnantProducts = state.products
      .filter((prod) => {
        const sold = productStatsMap.get(prod.id)?.qtySold ?? 0;
        return prod.stockQty > 0 && sold === 0;
      })
      .sort((a, b) => b.stockQty * b.costPriceIQD - a.stockQty * a.costPriceIQD);

    const inventoryExpectedSellIQD = state.products.reduce(
      (sum, p) => sum + Math.max(0, p.stockQty) * p.sellPriceIQD,
      0
    );
    const inventoryExpectedProfitIQD = inventoryExpectedSellIQD - metrics.inventoryValueCostIQD;

    return {
      salesCount: sales.length,
      returnsCount: returns.length,
      totalSalesIQD,
      totalReturnsIQD,
      totalPurchasesIQD,
      totalExpensesIQD,
      grossProfitIQD,
      netProfitIQD,
      productProfitRows,
      stagnantProducts,
      inventoryExpectedSellIQD,
      inventoryExpectedProfitIQD,
    };
  }, [
    state.invoices,
    state.returns,
    state.transactions,
    state.products,
    period,
    fromDate,
    toDate,
    productSort,
    metrics.inventoryValueCostIQD,
  ]);

  const handleExportAllInvoicesCsv = () => {
    const headers = ['رقم الفاتورة', 'النوع', 'الطرف', 'التاريخ', 'الإجمالي', 'المدفوع', 'المتبقي'];
    const rows = state.invoices
      .filter((inv) => inv.type !== 'quote')
      .map((inv) => [
        inv.invoiceNumber,
        inv.type === 'sale' ? 'بيع' : 'شراء',
        inv.partyName,
        inv.date,
        inv.totalIQD,
        inv.paidIQD,
        inv.remainingIQD,
      ]);
    downloadCsv(`فواتير-المبيعات-والمشتريات-${todayIsoDate()}.csv`, headers, rows);
  };

  const handleExportVouchersCsv = () => {
    const kindLabels: Record<string, string> = {
      sale_invoice: 'فاتورة بيع',
      purchase_invoice: 'فاتورة شراء',
      sale_return: 'إرجاع بيع',
      payment_in: 'سند قبض',
      payment_out: 'سند دفع / صرف',
      debt_add: 'إضافة دين',
      credit_add: 'تنزيل رصيد',
      expense: 'مصروف تشغيلي',
    };
    const headers = ['الرقم المرجعي', 'النوع', 'الطرف', 'التاريخ', 'المبلغ', 'البيان', 'ملاحظات'];
    const rows = state.transactions.map((tx) => [
      tx.voucherNumber || (tx.receiptNumber ? `وصل ${tx.receiptNumber}` : tx.id.slice(-6)),
      kindLabels[tx.kind] ?? tx.kind,
      tx.partyName,
      tx.date,
      tx.amountIQD,
      tx.title,
      tx.notes ?? '',
    ]);
    downloadCsv(`السندات-والحركات-${todayIsoDate()}.csv`, headers, rows);
  };

  const handleExportProductsAndProfitsCsv = () => {
    const statsById = new Map(periodMetrics.productProfitRows.map((p) => [p.id, p]));
    const headers = [
      'الرمز',
      'اسم المادة',
      'المنشأ',
      'الرصيد الحالي',
      'سعر الشراء',
      'سعر البيع',
      'الكمية المباعة',
      'إيراد المبيعات',
      'صافي الربح',
      'هامش الربح %',
      'تقييم الحركة',
    ];
    const rows = state.products.map((prod) => {
      const stat = statsById.get(prod.id);
      return [
        prod.sku,
        prod.name,
        prod.origin,
        Math.round(prod.stockQty),
        prod.costPriceIQD,
        prod.sellPriceIQD,
        stat ? Math.round(stat.qtySold) : 0,
        stat ? stat.revenueIQD : 0,
        stat ? stat.profitIQD : 0,
        stat ? `${stat.marginPct}%` : '0%',
        stat ? stat.movementLabel : 'راكد',
      ];
    });
    downloadCsv(`المخزون-وارباح-الاصناف-${todayIsoDate()}.csv`, headers, rows);
  };

  const handleExportPartiesBalancesCsv = () => {
    const headers = ['الاسم', 'الصفة', 'الهاتف', 'العنوان', 'الرصيد الحالي', 'الحالة'];
    const rows = state.parties.map((p) => [
      p.name,
      p.role === 'customer' ? 'عميل' : 'مورد',
      p.phone,
      p.cityOrArea,
      p.balanceIQD,
      p.balanceIQD === 0
        ? 'خالص'
        : p.role === 'customer'
          ? p.balanceIQD > 0
            ? 'عليه دين لنا'
            : 'له رصيد عندنا'
          : p.balanceIQD > 0
            ? 'له بذمتنا'
            : 'لنا عنده',
    ]);
    downloadCsv(`ارصدة-العملاء-والموردين-${todayIsoDate()}.csv`, headers, rows);
  };

  return (
    <div className="space-y-6">
      {/* Daily Cashbox Closing (Z-Report) Section */}
      <div className="bg-white dark:bg-slate-900 border border-[#D4AF37]/40 rounded-xl p-5 sm:p-6 space-y-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#0C0A14] text-[#F5D061] flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                تقرير إغلاق الصندوق اليومي (Z-Report)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                جرد المبيعات النقدية والآجلة والمقبوضات والمصاريف ليوم {formatDateAr(zReportData.date)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={zReportDate}
              onChange={(e) => setZReportDate(e.target.value || todayIsoDate())}
              className="px-3 py-2 text-xs font-bold bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl tabular-nums text-slate-900 dark:text-white"
            />
            <button
              type="button"
              onClick={() => setShowZReportPrint(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold rounded-xl bg-[#0C0A14] hover:bg-[#23252E] text-[#F5D061] border border-[#D4AF37]/50 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة / PDF إغلاق الصندوق</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900/60">
            <div className="text-slate-500 dark:text-slate-400 font-semibold">المبيعات النقدية</div>
            <div className="text-base font-extrabold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
              <MoneyText
                amountIQD={zReportData.cashSalesIQD}
                currency={currency}
                usdToIqdRate={state.settings.usdToIqdRate}
              />
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/60">
            <div className="text-slate-500 dark:text-slate-400 font-semibold">المبيعات الآجلة (دين)</div>
            <div className="text-base font-extrabold text-amber-700 dark:text-amber-400 mt-1 tabular-nums">
              <MoneyText
                amountIQD={zReportData.creditSalesIQD}
                currency={currency}
                usdToIqdRate={state.settings.usdToIqdRate}
              />
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-slate-500 dark:text-slate-400 font-semibold">
              سندات القبض ({zReportData.cashReceiptsCount})
            </div>
            <div className="text-base font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
              +<MoneyText
                amountIQD={zReportData.cashReceiptsIQD}
                currency={currency}
                usdToIqdRate={state.settings.usdToIqdRate}
              />
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-slate-500 dark:text-slate-400 font-semibold">
              مصاريف وصرف ({zReportData.expensesCount})
            </div>
            <div className="text-base font-extrabold text-rose-600 dark:text-rose-400 mt-1 tabular-nums">
              -<MoneyText
                amountIQD={zReportData.expensesIQD + zReportData.supplierAndGeneralOutIQD}
                currency={currency}
                usdToIqdRate={state.settings.usdToIqdRate}
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-1">
          <div className="p-3.5 rounded-xl bg-slate-100/80 dark:bg-slate-800/60 flex items-center justify-between gap-2">
            <span className="font-bold text-slate-600 dark:text-slate-300">
              صافي حركة الصندوق اليومية
            </span>
            <span
              className={`text-sm font-extrabold tabular-nums ${
                zReportData.netDailyCashIQD >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              <MoneyText
                amountIQD={zReportData.netDailyCashIQD}
                currency={currency}
                usdToIqdRate={state.settings.usdToIqdRate}
              />
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-[#0C0A14] text-[#F7F5FB] flex items-center justify-between gap-2 border border-[#D4AF37]/40">
            <span className="font-bold text-[#C4B5FD]">رصيد الصندوق التراكمي</span>
            <span className="text-sm font-extrabold text-[#F5D061] tabular-nums">
              <MoneyText
                amountIQD={zReportData.cumulativeCashboxIQD}
                currency={currency}
                usdToIqdRate={state.settings.usdToIqdRate}
              />
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-100/80 dark:bg-slate-800/60 flex items-center justify-between gap-2">
            <span className="font-bold text-slate-600 dark:text-slate-300">
              مجمل ربح اليوم ({zReportData.salesCount} فاتورة)
            </span>
            <span className="text-sm font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
              <MoneyText
                amountIQD={zReportData.grossDayProfitIQD}
                currency={currency}
                usdToIqdRate={state.settings.usdToIqdRate}
              />
            </span>
          </div>
        </div>
      </div>

      {/* Period Summary + Multi-CSV Export Strip */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              تقارير المبيعات والأرباح والمواد الراكدة
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              تقارير يومية وشهرية للمبيعات والمصاريف وصافي الربح ورصيد الصندوق
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(
              [
                { id: 'all', label: 'الإجمالي العام' },
                { id: 'today', label: 'اليوم' },
                { id: 'week', label: 'آخر 7 أيام' },
                { id: 'month', label: 'هذا الشهر' },
                { id: 'custom', label: 'فترة مخصصة' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPeriod(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  period === tab.id
                    ? 'bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408] shadow-sm font-bold'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Excel / CSV Quick Exports */}
        <div className="flex flex-wrap items-center gap-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-700 dark:text-slate-300 ml-1">
            <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>تصدير Excel / CSV:</span>
          </span>
          <button
            type="button"
            onClick={handleExportAllInvoicesCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-[#D4AF37] rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>الفواتير</span>
          </button>
          <button
            type="button"
            onClick={handleExportVouchersCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-[#D4AF37] rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>السندات والحركات</span>
          </button>
          <button
            type="button"
            onClick={handleExportProductsAndProfitsCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-[#D4AF37] rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>المخزون والأرباح</span>
          </button>
          <button
            type="button"
            onClick={handleExportPartiesBalancesCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-[#D4AF37] rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>أرصدة العملاء والموردين</span>
          </button>
        </div>

        {period === 'custom' && (
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-slate-500">من:</span>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg tabular-nums"
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-slate-500">إلى:</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg tabular-nums"
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
          <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
            <div className="text-xs text-slate-500">
              صافي مبيعات الفترة ({periodMetrics.salesCount} فاتورة)
            </div>
            <div className="text-lg font-extrabold text-slate-900 dark:text-white mt-1">
              <MoneyText
                amountIQD={periodMetrics.totalSalesIQD}
                currency={currency}
                usdToIqdRate={state.settings.usdToIqdRate}
              />
            </div>
          </div>

          <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
            <div className="text-xs text-slate-500">
              مصاريف ومرتجعات ({periodMetrics.returnsCount} مرتجع)
            </div>
            <div className="text-lg font-extrabold text-red-600 dark:text-red-400 mt-1">
              <MoneyText
                amountIQD={periodMetrics.totalExpensesIQD + periodMetrics.totalReturnsIQD}
                currency={currency}
                usdToIqdRate={state.settings.usdToIqdRate}
              />
            </div>
          </div>

          <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
            <div className="text-xs text-slate-500">صافي الربح (بعد المصاريف والمرتجعات)</div>
            <div className="text-lg font-extrabold text-emerald-700 dark:text-emerald-400 mt-1">
              <MoneyText
                amountIQD={periodMetrics.netProfitIQD}
                currency={currency}
                usdToIqdRate={state.settings.usdToIqdRate}
              />
            </div>
          </div>

          <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
            <div className="text-xs text-slate-500">رصيد الصندوق الحالي</div>
            <div className="text-lg font-extrabold text-[#9A7214] dark:text-[#F5D061] mt-1">
              <MoneyText
                amountIQD={metrics.cashboxBalanceIQD}
                currency={currency}
                usdToIqdRate={state.settings.usdToIqdRate}
              />
            </div>
          </div>

          <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
            <div className="text-xs text-slate-500">مشتريات الفترة</div>
            <div className="text-lg font-extrabold text-slate-900 dark:text-white mt-1">
              <MoneyText
                amountIQD={periodMetrics.totalPurchasesIQD}
                currency={currency}
                usdToIqdRate={state.settings.usdToIqdRate}
              />
            </div>
          </div>

          <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
            <div className="text-xs text-slate-500">لنا بذمة العملاء</div>
            <div className="text-lg font-extrabold text-amber-700 dark:text-amber-400 mt-1">
              <MoneyText
                amountIQD={metrics.totalReceivablesIQD}
                currency={currency}
                usdToIqdRate={state.settings.usdToIqdRate}
              />
            </div>
          </div>

          <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
            <div className="text-xs text-slate-500">بذمتنا للموردين</div>
            <div className="text-lg font-extrabold text-red-600 dark:text-red-400 mt-1">
              <MoneyText
                amountIQD={metrics.totalPayablesIQD}
                currency={currency}
                usdToIqdRate={state.settings.usdToIqdRate}
              />
            </div>
          </div>

          <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
            <div className="text-xs text-slate-500">رأس المال في المخزون</div>
            <div className="text-lg font-extrabold text-slate-900 dark:text-white mt-1">
              <MoneyText
                amountIQD={metrics.inventoryValueCostIQD}
                currency={currency}
                usdToIqdRate={state.settings.usdToIqdRate}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Inventory Valuation Summary */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Package className="w-4 h-4 text-[#D4AF37]" />
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
            تقييم رأس مال المخزون والأرباح المتوقعة
          </h4>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-slate-500 dark:text-slate-400">التكلفة الإجمالية للمخزون</div>
            <div className="text-base font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
              <MoneyText
                amountIQD={metrics.inventoryValueCostIQD}
                currency={currency}
                usdToIqdRate={state.settings.usdToIqdRate}
              />
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-slate-500 dark:text-slate-400">القيمة البيعية المتوقعة</div>
            <div className="text-base font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
              <MoneyText
                amountIQD={periodMetrics.inventoryExpectedSellIQD}
                currency={currency}
                usdToIqdRate={state.settings.usdToIqdRate}
              />
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900/60">
            <div className="text-emerald-700 dark:text-emerald-300 font-semibold">
              الأرباح المتوقعة من المخزون
            </div>
            <div className="text-base font-extrabold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
              <MoneyText
                amountIQD={periodMetrics.inventoryExpectedProfitIQD}
                currency={currency}
                usdToIqdRate={state.settings.usdToIqdRate}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Item Profit & Movement Evaluation + Stagnant Items Split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                أرباح وتقييم حركة الأصناف
              </h4>
            </div>

            <div className="inline-flex items-center gap-1.5 text-xs">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={productSort}
                onChange={(e) => setProductSort(e.target.value as ProductSortOption)}
                className="px-2.5 py-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-bold text-slate-800 dark:text-slate-200"
              >
                <option value="profit">الأكثر ربحاً</option>
                <option value="qty">الأكثر مبيعاً</option>
                <option value="revenue">الأعلى إيراداً</option>
              </select>
            </div>
          </div>

          {periodMetrics.productProfitRows.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">
              لا توجد مبيعات مسجلة خلال هذه الفترة الزمنية.
            </p>
          ) : (
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2.5 px-3 text-right font-semibold">المادة</th>
                    <th className="py-2.5 px-3 text-center font-semibold">المباع</th>
                    <th className="py-2.5 px-3 text-left font-semibold">المبيعات</th>
                    <th className="py-2.5 px-3 text-left font-semibold">الربح والهامش</th>
                    <th className="py-2.5 px-3 text-center font-semibold">الحركة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {periodMetrics.productProfitRows.map((item) => (
                    <tr key={item.id}>
                      <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">
                        {item.name}
                      </td>
                      <td className="py-2.5 px-3 text-center tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {formatNumber(item.qtySold, 0)} {item.unit}
                      </td>
                      <td className="py-2.5 px-3 text-left font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                        <MoneyText
                          amountIQD={item.revenueIQD}
                          currency={currency}
                          usdToIqdRate={state.settings.usdToIqdRate}
                        />
                      </td>
                      <td className="py-2.5 px-3 text-left whitespace-nowrap">
                        <div className="font-bold text-emerald-700 dark:text-emerald-400">
                          <MoneyText
                            amountIQD={item.profitIQD}
                            currency={currency}
                            usdToIqdRate={state.settings.usdToIqdRate}
                          />
                        </div>
                        <div className="text-[10px] font-bold text-slate-400 tabular-nums">
                          هامش {item.marginPct}%
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                            item.movementTone === 'emerald'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : item.movementTone === 'amber'
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {item.movementLabel}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
            المواد الراكدة (لم تُبع خلال الفترة المحددة)
          </h4>
          {periodMetrics.stagnantProducts.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">
              جميع المواد المتوفرة في المخزن شهدت حركة بيع خلال هذه الفترة.
            </p>
          ) : (
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2.5 px-3 text-right font-semibold">المادة</th>
                    <th className="py-2.5 px-3 text-center font-semibold">الرصيد الراكد</th>
                    <th className="py-2.5 px-3 text-left font-semibold">قيمة التكلفة المجمدة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {periodMetrics.stagnantProducts.map((prod) => (
                    <tr key={prod.id}>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {prod.name}
                        </div>
                        <div className="text-[11px] text-slate-400">{prod.origin}</div>
                      </td>
                      <td className="py-2.5 px-3 text-center tabular-nums font-semibold text-amber-700 dark:text-amber-400">
                        {formatNumber(prod.stockQty, 0)} {prod.unit}
                      </td>
                      <td className="py-2.5 px-3 text-left font-bold text-slate-900 dark:text-white">
                        <MoneyText
                          amountIQD={prod.stockQty * prod.costPriceIQD}
                          currency={currency}
                          usdToIqdRate={state.settings.usdToIqdRate}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Z-Report Printable Modal */}
      {showZReportPrint && (
        <PrintDocumentModal
          mode="zreport"
          zReport={zReportData}
          settings={state.settings}
          currency={currency}
          onClose={() => setShowZReportPrint(false)}
        />
      )}
    </div>
  );
}
