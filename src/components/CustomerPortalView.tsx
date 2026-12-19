import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  MessageCircle,
  Phone,
  Printer,
  ReceiptText,
  RotateCcw,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import type { CurrencyCode, DispatchStatus, InstallmentItem } from '../types/ledger';
import {
  buildWhatsAppTextUrl,
  formatDateAr,
  formatMoney,
  formatNumber,
  todayIsoDate,
} from '../utils/formatters';

interface PortalInvoiceItem {
  productName: string;
  unit: string;
  spec?: string;
  note?: string;
  quantity: number;
  unitPriceIQD: number;
  totalIQD: number;
}

interface PortalInvoice {
  id: string;
  invoiceNumber: string;
  type: 'sale' | 'purchase';
  date: string;
  dueDate?: string;
  items: PortalInvoiceItem[];
  subtotalIQD: number;
  discountIQD: number;
  totalIQD: number;
  paidIQD: number;
  remainingIQD: number;
  installments?: InstallmentItem[];
  carrierName?: string;
  stutaNumber?: string;
  driverPhone?: string;
  dispatchStatus?: DispatchStatus;
  dispatchedAt?: string;
  deliveredAt?: string;
  receiverName?: string;
  deliveryNote?: string;
  notes?: string;
  createdAt: string;
}

interface PortalTransaction {
  id: string;
  voucherNumber?: string;
  receiptNumber?: number;
  kind: string;
  amountIQD: number;
  title: string;
  notes?: string;
  date: string;
  createdAt: string;
  previousBalanceIQD?: number;
  remainingBalanceAfterIQD?: number;
}

interface PortalReturn {
  id: string;
  returnNumber: string;
  originalInvoiceNumber: string;
  date: string;
  totalRefundIQD: number;
  refundMethod: 'cash' | 'credit_balance';
  items: {
    productName: string;
    unit: string;
    quantity: number;
    unitPriceIQD: number;
    totalIQD: number;
  }[];
}

interface PortalPayload {
  isLiveCloud: boolean;
  syncedAt: string | null;
  business: {
    businessName: string;
    businessSubtitle: string;
    phone: string;
    address: string;
    defaultCurrency: CurrencyCode;
    usdToIqdRate: number;
  };
  party: {
    id: string;
    name: string;
    phone: string;
    cityOrArea: string;
    role: 'customer' | 'supplier';
    balanceIQD: number;
    creditLimitIQD?: number;
    isVip?: boolean;
    vipTier?: string;
    lastActivityAt: string;
  };
  invoices: PortalInvoice[];
  transactions: PortalTransaction[];
  returns: PortalReturn[];
}

const DISPATCH_LABELS: Record<DispatchStatus, string> = {
  pending_load: 'بانتظار التحميل',
  loading: 'قيد التحميل بالمخزن',
  on_the_way: 'بالطريق للتسليم',
  delivered: 'تم التسليم',
};

const KIND_LABELS: Record<string, string> = {
  sale_invoice: 'فاتورة مبيعات',
  purchase_invoice: 'فاتورة مشتريات',
  sale_return: 'إرجاع مبيعات',
  payment_in: 'سند قبض / دفعة مسددة',
  payment_out: 'سند صرف',
  debt_add: 'إضافة مبلغ',
  credit_add: 'خصم / تسوية',
};

export function CustomerPortalView({ token }: { token: string }) {
  const [data, setData] = useState<PortalPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [tab, setTab] = useState<'invoices' | 'installments' | 'payments' | 'returns'>('invoices');
  const [expandedInvoiceId, setExpandedInvoiceId] = useState<string | null>(null);

  const loadPortal = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(token)}`);
      const json = (await res.json()) as { ok?: boolean; data?: PortalPayload; error?: string };
      if (!res.ok || !json.ok || !json.data) {
        setErrorMsg(json.error || 'تعذر فتح كشف الحساب عبر هذا الرابط.');
        setData(null);
        return;
      }
      setData(json.data);
      if (json.data.invoices.length > 0) {
        setExpandedInvoiceId(json.data.invoices[0].id);
      }
    } catch {
      setErrorMsg('تعذر الاتصال بالخادم لتحميل كشف الحساب.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPortal();
  }, [token]);

  const upcomingInstallments = useMemo(() => {
    if (!data) return [];
    const list: {
      invoiceNumber: string;
      invoiceId: string;
      inst: InstallmentItem;
    }[] = [];
    for (const inv of data.invoices) {
      if (!inv.installments || inv.remainingIQD <= 0) continue;
      for (const inst of inv.installments) {
        if (inst.status !== 'paid') {
          list.push({ invoiceNumber: inv.invoiceNumber, invoiceId: inv.id, inst });
        }
      }
    }
    return list.sort((a, b) => a.inst.dueDate.localeCompare(b.inst.dueDate));
  }, [data]);

  if (loading) {
    return (
      <div dir="rtl" className="min-h-screen bg-[#F6F4FA] dark:bg-[#050408] p-4 sm:p-6">
        <div className="max-w-2xl mx-auto space-y-4 pt-6">
          <div className="h-24 rounded-3xl bg-[#0C0A14]/20 dark:bg-[#0C0A14] animate-pulse" />
          <div className="h-32 rounded-3xl bg-white dark:bg-[#0C0A14] animate-pulse" />
          <div className="h-48 rounded-3xl bg-white dark:bg-[#0C0A14] animate-pulse" />
        </div>
      </div>
    );
  }

  if (errorMsg || !data) {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-[#F6F4FA] dark:bg-[#050408] flex items-center justify-center p-5"
      >
        <div className="max-w-md w-full bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-3xl p-6 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-extrabold text-[#0C0A14] dark:text-[#F7F5FB]">
            رابط كشف الحساب غير متاح
          </h1>
          <p className="text-sm text-[#6B7280] dark:text-[#A699C2] leading-relaxed">
            {errorMsg || 'قد يكون هذا الرابط منتهياً أو تم إيقافه من قبل الشركة.'}
          </p>
          <button
            type="button"
            onClick={() => void loadPortal()}
            className="w-full py-3 rounded-2xl bg-[#0C0A14] text-[#F5D061] font-bold text-sm cursor-pointer"
          >
            إعادة المحاولة
          </button>
        </div>
      </div>
    );
  }

  const currency: CurrencyCode = 'IQD';
  const rate = data.business.usdToIqdRate || 1500;
  const today = todayIsoDate();
  const isCustomer = data.party.role === 'customer';
  const absBalance = Math.abs(data.party.balanceIQD);
  const balanceDirection =
    data.party.balanceIQD === 0
      ? 'الحساب خالص (0)'
      : isCustomer
        ? data.party.balanceIQD > 0
          ? 'المبلغ المستحق بذمتكم'
          : 'رصيدكم الدائن لدينا'
        : data.party.balanceIQD > 0
          ? 'المبلغ المستحق لكم بذمتنا'
          : 'الرصيد المودع لدينا عندكم';

  const whatsappSupportText = `السلام عليكم، أستفسر عن كشف حسابي (${data.party.name}) لدى ${data.business.businessName}. الرصيد الظاهر: ${formatMoney(absBalance, currency, rate)}`;

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-[#F6F4FA] dark:bg-[#050408] text-[#0C0A14] dark:text-[#F7F5FB] pb-14"
    >
      {/* Royal Black, Royal Purple & Gold Header */}
      <header className="bg-gradient-to-l from-[#050408] via-[#0C0A14] to-[#1A1033] text-white border-b-2 border-[#D4AF37] px-4 py-5">
        <div className="max-w-2xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-xs font-bold text-[#F5D061]">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>بوابة كشف الحساب المباشر</span>
              <span>·</span>
              <span>{data.isLiveCloud ? 'محدّث لحظياً' : 'نسخة معتمدة'}</span>
            </div>
            <h1 className="text-xl font-extrabold tracking-tight truncate">
              {data.business.businessName}
            </h1>
            {(data.business.address || data.business.phone) && (
              <p className="text-xs text-[#C4B5FD] truncate">
                {data.business.address}
                {data.business.address && data.business.phone ? ' · ' : ''}
                {data.business.phone}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 no-print">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white cursor-pointer"
            >
              <Printer className="w-4 h-4 text-[#F5D061]" />
              <span>طباعة</span>
            </button>
            {data.business.phone && (
              <a
                href={buildWhatsAppTextUrl(data.business.phone, whatsappSupportText)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] text-xs font-extrabold text-[#050408]"
              >
                <MessageCircle className="w-4 h-4" />
                <span>تواصل واتساب</span>
              </a>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 pt-5 space-y-5">
        {/* Customer Summary Card */}
        <section className="bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-3xl p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-[#6B7280] dark:text-[#A699C2]">
                صاحب الحساب
              </div>
              <h2 className="text-xl font-extrabold text-[#0C0A14] dark:text-white mt-0.5">
                {data.party.name}
              </h2>
              <div className="text-xs text-[#6B7280] dark:text-[#A699C2] mt-1 flex flex-wrap items-center gap-2">
                {data.party.cityOrArea && <span>{data.party.cityOrArea}</span>}
                {data.party.cityOrArea && data.party.phone && <span>·</span>}
                {data.party.phone && (
                  <span dir="ltr" className="tabular-nums">
                    {data.party.phone}
                  </span>
                )}
              </div>
            </div>

            {data.syncedAt && (
              <div className="text-[11px] font-semibold text-[#6B7280] dark:text-[#A699C2] tabular-nums">
                آخر تحديث: {formatDateAr(data.syncedAt)}
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-gradient-to-l from-[#08060F] to-[#140E26] text-white p-4 border border-[#7C3AED]/50 shadow-[0_6px_24px_rgba(91,33,182,0.18)] flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-[#C4B5FD]">{balanceDirection}</div>
              <div className="text-2xl sm:text-3xl font-extrabold text-[#F5D061] mt-1 tabular-nums">
                {formatMoney(absBalance, currency, rate)}
              </div>
            </div>

            <div className="text-left space-y-1 text-xs text-[#C4B5FD] tabular-nums">
              <div>الفواتير: {formatNumber(data.invoices.length)}</div>
              <div>الحركات: {formatNumber(data.transactions.length)}</div>
              {upcomingInstallments.length > 0 && (
                <div className="text-rose-300 font-bold">
                  أقساط متبقية: {formatNumber(upcomingInstallments.length)}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Tabs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 no-print">
          {(
            [
              { id: 'invoices', label: `الفواتير (${data.invoices.length})` },
              { id: 'installments', label: `الأقساط (${upcomingInstallments.length})` },
              { id: 'payments', label: `السندات (${data.transactions.length})` },
              { id: 'returns', label: `المرتجعات (${data.returns.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`py-2.5 px-3 rounded-2xl text-xs font-extrabold transition-colors cursor-pointer ${
                tab === item.id
                  ? 'bg-[#0C0A14] text-[#F5D061] border border-[#7C3AED] shadow-[0_2px_12px_rgba(124,58,237,0.2)]'
                  : 'bg-white dark:bg-[#0C0A14] text-[#4B5563] dark:text-[#C4B5FD] border border-[#DDD6EB] dark:border-[#241B3A]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Tab 1: Invoices */}
        {tab === 'invoices' && (
          <section className="space-y-3">
            {data.invoices.length === 0 ? (
              <div className="bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-3xl p-8 text-center text-sm text-[#6B7280] dark:text-[#A699C2]">
                لا توجد فواتير مسجلة في هذا الحساب حتى الآن.
              </div>
            ) : (
              data.invoices.map((inv) => {
                const expanded = expandedInvoiceId === inv.id;
                return (
                  <div
                    key={inv.id}
                    className="bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-3xl overflow-hidden shadow-sm"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedInvoiceId(expanded ? null : inv.id)}
                      className="w-full p-4 flex items-center justify-between gap-3 text-right cursor-pointer hover:bg-[#F3EFFA] dark:hover:bg-[#141022] transition-colors"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-extrabold text-sm text-[#0C0A14] dark:text-white tabular-nums">
                            فاتورة #{inv.invoiceNumber}
                          </span>
                          <span className="text-xs font-semibold text-[#6B7280] dark:text-[#A699C2] tabular-nums">
                            {formatDateAr(inv.date)}
                          </span>
                        </div>

                        {(inv.dispatchStatus || inv.carrierName || inv.stutaNumber) && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-[#9A7214] dark:text-[#F5D061]">
                            <Truck className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {inv.dispatchStatus
                                ? DISPATCH_LABELS[inv.dispatchStatus]
                                : 'تجهيز وتوصيل'}
                            </span>
                            {inv.carrierName && <span>· السائق: {inv.carrierName}</span>}
                            {inv.stutaNumber && <span>· ستوتة: {inv.stutaNumber}</span>}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-left tabular-nums">
                          <div className="font-extrabold text-sm text-[#0C0A14] dark:text-white">
                            {formatMoney(inv.totalIQD, currency, rate)}
                          </div>
                          {inv.remainingIQD > 0 ? (
                            <div className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                              متبقي: {formatMoney(inv.remainingIQD, currency, rate)}
                            </div>
                          ) : (
                            <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                              مدفوعة بالكامل
                            </div>
                          )}
                        </div>
                        {expanded ? (
                          <ChevronUp className="w-4 h-4 text-[#6B7280]" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-[#6B7280]" />
                        )}
                      </div>
                    </button>

                    {expanded && (
                      <div className="border-t border-[#E5E7EB] dark:border-[#241B3A] p-4 space-y-3 bg-[#FAFAFB] dark:bg-[#09070F]">
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="text-[#6B7280] dark:text-[#A699C2] border-b border-[#E5E7EB] dark:border-[#241B3A]">
                                <th className="text-right py-2 font-bold">المادة</th>
                                <th className="text-center py-2 font-bold">الكمية</th>
                                <th className="text-center py-2 font-bold">السعر</th>
                                <th className="text-left py-2 font-bold">الإجمالي</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E5E7EB] dark:divide-[#241B3A]">
                              {inv.items.map((item, idx) => (
                                <tr key={`${inv.id}-item-${idx}`}>
                                  <td className="py-2 pl-2">
                                    <div className="font-bold text-[#0C0A14] dark:text-white">
                                      {item.productName}
                                    </div>
                                    {item.spec && (
                                      <div className="text-[11px] text-[#6B7280] dark:text-[#A699C2]">
                                        {item.spec}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-2 text-center font-bold tabular-nums">
                                    {formatNumber(item.quantity)}
                                  </td>
                                  <td className="py-2 text-center tabular-nums">
                                    {formatMoney(item.unitPriceIQD, currency, rate)}
                                  </td>
                                  <td className="py-2 text-left font-extrabold tabular-nums">
                                    {formatMoney(item.totalIQD, currency, rate)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        <div className="pt-2 border-t border-[#E5E7EB] dark:border-[#241B3A] flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                          <div>
                            المدفوع:{' '}
                            <span className="font-extrabold text-emerald-600 dark:text-emerald-400">
                              {formatMoney(inv.paidIQD, currency, rate)}
                            </span>
                          </div>
                          {inv.discountIQD > 0 && (
                            <div>
                              الخصم:{' '}
                              <span className="font-bold">
                                {formatMoney(inv.discountIQD, currency, rate)}
                              </span>
                            </div>
                          )}
                          <div>
                            المتبقي:{' '}
                            <span className="font-extrabold text-rose-600 dark:text-rose-400">
                              {formatMoney(inv.remainingIQD, currency, rate)}
                            </span>
                          </div>
                        </div>

                        {inv.receiverName && (
                          <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-bold flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>استلمها: {inv.receiverName}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </section>
        )}

        {/* Tab 2: Installments */}
        {tab === 'installments' && (
          <section className="space-y-3">
            {upcomingInstallments.length === 0 ? (
              <div className="bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-3xl p-8 text-center text-sm text-[#6B7280] dark:text-[#A699C2]">
                لا توجد أقساط متبقية حالياً.
              </div>
            ) : (
              upcomingInstallments.map(({ invoiceNumber, inst }) => {
                const rem = Math.max(0, inst.amountIQD - inst.paidIQD);
                const isOverdue = inst.dueDate <= today;
                return (
                  <div
                    key={inst.id}
                    className="bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-3xl p-4 flex items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <CalendarClock
                          className={`w-4 h-4 ${isOverdue ? 'text-rose-600' : 'text-[#D4AF37]'}`}
                        />
                        <span className="font-extrabold text-sm">
                          فاتورة #{invoiceNumber}
                        </span>
                      </div>
                      <div className="text-xs text-[#6B7280] dark:text-[#A699C2] tabular-nums">
                        الاستحقاق: {formatDateAr(inst.dueDate)} ·{' '}
                        <span
                          className={
                            isOverdue
                              ? 'text-rose-600 dark:text-rose-400 font-bold'
                              : 'text-[#6B7280] dark:text-[#A699C2]'
                          }
                        >
                          {isOverdue ? 'مستحق للدفع' : 'موعد قادم'}
                        </span>
                      </div>
                    </div>
                    <div className="text-left tabular-nums">
                      <div className="font-extrabold text-sm text-[#0C0A14] dark:text-white">
                        {formatMoney(rem, currency, rate)}
                      </div>
                      {inst.paidIQD > 0 && (
                        <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                          مسدد جزئياً: {formatMoney(inst.paidIQD, currency, rate)}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </section>
        )}

        {/* Tab 3: Payments & Ledger Transactions */}
        {tab === 'payments' && (
          <section className="bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-3xl divide-y divide-[#E5E7EB] dark:divide-[#241B3A] overflow-hidden">
            {data.transactions.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#6B7280] dark:text-[#A699C2]">
                لا توجد سندات أو حركات مسجلة.
              </div>
            ) : (
              data.transactions.map((tx) => (
                <div key={tx.id} className="p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <ReceiptText className="w-4 h-4 text-[#D4AF37] shrink-0" />
                      <span className="font-extrabold text-sm truncate">
                        {tx.title || KIND_LABELS[tx.kind] || 'حركة حساب'}
                      </span>
                    </div>
                    <div className="text-xs text-[#6B7280] dark:text-[#A699C2] tabular-nums">
                      {formatDateAr(tx.date)}
                      {tx.voucherNumber ? ` · سند ${tx.voucherNumber}` : ''}
                      {typeof tx.receiptNumber === 'number' ? ` · وصل #${tx.receiptNumber}` : ''}
                    </div>
                  </div>
                  <div className="font-extrabold text-sm tabular-nums shrink-0">
                    {formatMoney(tx.amountIQD, currency, rate)}
                  </div>
                </div>
              ))
            )}
          </section>
        )}

        {/* Tab 4: Returns */}
        {tab === 'returns' && (
          <section className="space-y-3">
            {data.returns.length === 0 ? (
              <div className="bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-3xl p-8 text-center text-sm text-[#6B7280] dark:text-[#A699C2]">
                لا توجد مرتجعات مسجلة.
              </div>
            ) : (
              data.returns.map((ret) => (
                <div
                  key={ret.id}
                  className="bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-3xl p-4 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-extrabold text-sm">
                      <RotateCcw className="w-4 h-4 text-[#D4AF37]" />
                      <span>مرتجع #{ret.returnNumber}</span>
                    </div>
                    <span className="text-xs text-[#6B7280] tabular-nums">
                      {formatDateAr(ret.date)}
                    </span>
                  </div>
                  <div className="text-xs text-[#6B7280] dark:text-[#A699C2] flex items-center justify-between tabular-nums">
                    <span>عن فاتورة #{ret.originalInvoiceNumber}</span>
                    <span className="font-extrabold text-[#0C0A14] dark:text-white">
                      {formatMoney(ret.totalRefundIQD, currency, rate)}
                    </span>
                  </div>
                </div>
              ))
            )}
          </section>
        )}

        {/* Footer Info */}
        <footer className="pt-2 text-center text-xs text-[#6B7280] dark:text-[#A699C2] space-y-1">
          <div className="inline-flex items-center gap-1.5 font-semibold">
            <FileText className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>كشف إلكتروني للقراءة فقط — صادر من {data.business.businessName}</span>
          </div>
          {data.business.phone && (
            <div className="flex items-center justify-center gap-1 tabular-nums" dir="ltr">
              <Phone className="w-3 h-3" />
              <span>{data.business.phone}</span>
            </div>
          )}
        </footer>
      </main>
    </div>
  );
}
