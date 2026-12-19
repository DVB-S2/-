import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  BellRing,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Mail,
  MessageCircle,
  PackagePlus,
  Users,
} from 'lucide-react';
import { getCachedAccessToken } from '../lib/firebaseGoogleAuth';
import { sendGmailMessage } from '../lib/gmailService';
import type {
  AccountParty,
  CurrencyCode,
  InstallmentItem,
  InvoiceRecord,
  LedgerState,
  ProductItem,
} from '../types/ledger';
import {
  addDaysIso,
  buildInstallmentAlertWhatsAppText,
  buildWhatsAppReminderUrl,
  buildWhatsAppTextUrl,
  formatDateAr,
  formatMoney,
  formatNumber,
  todayIsoDate,
} from '../utils/formatters';

interface AlertsCenterViewProps {
  state: LedgerState;
  currency: CurrencyCode;
  onBackToHome: () => void;
  onPayInstallment: (input: {
    invoiceId: string;
    installmentId?: string;
    amountIQD: number;
    date?: string;
  }) => unknown;
  onOpenPartyStatement: (partyId: string) => void;
  onCreatePurchaseInvoice: () => void;
}

interface InstallmentAlertItem {
  invoice: InvoiceRecord;
  party: AccountParty | null;
  inst: InstallmentItem;
  remainingIQD: number;
  isOverdue: boolean;
}

export function AlertsCenterView({
  state,
  currency,
  onBackToHome,
  onPayInstallment,
  onOpenPartyStatement,
  onCreatePurchaseInvoice,
}: AlertsCenterViewProps) {
  const [tab, setTab] = useState<'installments' | 'credit' | 'stock'>('installments');
  const [payingTarget, setPayingTarget] = useState<InstallmentAlertItem | null>(null);
  const [payAmountInput, setPayAmountInput] = useState('');
  const [emailPromptTarget, setEmailPromptTarget] = useState<{
    partyName: string;
    subject: string;
    body: string;
  } | null>(null);
  const [emailInput, setEmailInput] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const today = todayIsoDate();
  const soonThreshold = addDaysIso(today, 3);
  const rate = state.settings.usdToIqdRate || 1500;

  const installmentAlerts = useMemo<InstallmentAlertItem[]>(() => {
    const items: InstallmentAlertItem[] = [];
    for (const inv of state.invoices) {
      if (inv.type !== 'sale' || inv.remainingIQD <= 0 || !inv.installments) continue;
      const party = inv.partyId ? state.parties.find((p) => p.id === inv.partyId) ?? null : null;
      for (const inst of inv.installments) {
        if (inst.status === 'paid') continue;
        if (inst.dueDate <= soonThreshold) {
          items.push({
            invoice: inv,
            party,
            inst,
            remainingIQD: Math.max(0, inst.amountIQD - inst.paidIQD),
            isOverdue: inst.dueDate <= today,
          });
        }
      }
    }
    return items.sort((a, b) => a.inst.dueDate.localeCompare(b.inst.dueDate));
  }, [state.invoices, state.parties, today, soonThreshold]);

  const creditLimitAlerts = useMemo(() => {
    return state.parties
      .filter((p) => p.role === 'customer' && (p.creditLimitIQD ?? 0) > 0 && p.balanceIQD > 0)
      .map((p) => {
        const limit = p.creditLimitIQD ?? 0;
        const ratio = limit > 0 ? p.balanceIQD / limit : 0;
        return { party: p, limit, ratio, exceeded: p.balanceIQD >= limit };
      })
      .filter((entry) => entry.ratio >= 0.85)
      .sort((a, b) => b.ratio - a.ratio);
  }, [state.parties]);

  const lowStockProducts = useMemo<ProductItem[]>(() => {
    return state.products
      .filter((p) => p.isActive !== false && p.stockQty <= p.minStockAlert)
      .sort((a, b) => a.stockQty - b.stockQty);
  }, [state.products]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 3000);
  };

  const handleConfirmPayInstallment = () => {
    if (!payingTarget) return;
    const amt = Math.round(Number(payAmountInput) || 0);
    if (amt <= 0) return;
    onPayInstallment({
      invoiceId: payingTarget.invoice.id,
      installmentId: payingTarget.inst.id,
      amountIQD: amt,
      date: today,
    });
    showToast(`تم تسجيل تحصيل ${formatMoney(amt, currency, rate)} بنجاح.`);
    setPayingTarget(null);
    setPayAmountInput('');
  };

  const handleSendEmailReminder = async () => {
    if (!emailPromptTarget || !emailInput.trim()) return;
    const accessToken = getCachedAccessToken();
    if (!accessToken) {
      window.location.href = `mailto:${encodeURIComponent(emailInput.trim())}?subject=${encodeURIComponent(emailPromptTarget.subject)}&body=${encodeURIComponent(emailPromptTarget.body)}`;
      setEmailPromptTarget(null);
      setEmailInput('');
      return;
    }
    try {
      await sendGmailMessage(accessToken, {
        to: emailInput.trim(),
        subject: emailPromptTarget.subject,
        body: emailPromptTarget.body,
      });
      showToast(`تم إرسال التذكير عبر Gmail إلى ${emailInput.trim()}`);
      setEmailPromptTarget(null);
      setEmailInput('');
    } catch {
      showToast('تعذر الإرسال عبر Gmail، تأكد من صلاحيات Gmail في الإعدادات.');
    }
  };

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-[#F6F4FA] dark:bg-[#050408] text-[#0C0A14] dark:text-[#F7F5FB] flex flex-col"
    >
      <header className="sticky top-0 z-30 h-16 bg-white/95 dark:bg-[#0C0A14]/95 backdrop-blur border-b border-[#DDD6EB]/80 dark:border-[#241B3A] px-4">
        <div className="max-w-3xl mx-auto h-full flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onBackToHome}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0C0A14] dark:text-[#E5E7EB] bg-[#EEEAF6] dark:bg-[#141022] hover:bg-[#DDD6EB] dark:hover:bg-[#211936] rounded-xl cursor-pointer"
            >
              <ArrowRight className="w-4 h-4 text-[#9A7214] dark:text-[#F5D061]" />
              <span>الرئيسية</span>
            </button>
            <h1 className="font-extrabold text-sm sm:text-base flex items-center gap-2">
              <BellRing className="w-4 h-4 text-[#D4AF37]" />
              <span>مركز التنبيهات والمتابعة</span>
            </h1>
          </div>

          <div className="text-xs font-bold text-[#6B7280] dark:text-[#A699C2] tabular-nums">
            {formatNumber(
              installmentAlerts.length + creditLimitAlerts.length + lowStockProducts.length
            )}{' '}
            تنبيه
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 py-5 space-y-5">
        {toastMsg && (
          <div className="p-3 rounded-2xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-2 shadow-sm">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{toastMsg}</span>
          </div>
        )}

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => setTab('installments')}
            className={`p-3.5 rounded-2xl border text-right transition-colors cursor-pointer ${
              tab === 'installments'
                ? 'bg-[#140E24] text-white border-[#7C3AED] shadow-[0_4px_16px_rgba(124,58,237,0.2)]'
                : 'bg-white dark:bg-[#0C0A14] border-[#DDD6EB] dark:border-[#241B3A]'
            }`}
          >
            <div className="flex items-center justify-between">
              <CalendarClock className="w-4 h-4 text-[#F5D061]" />
              <span className="text-lg font-extrabold tabular-nums">
                {formatNumber(installmentAlerts.length)}
              </span>
            </div>
            <div className="text-xs font-bold mt-1.5">الأقساط المستحقة</div>
          </button>

          <button
            type="button"
            onClick={() => setTab('credit')}
            className={`p-3.5 rounded-2xl border text-right transition-colors cursor-pointer ${
              tab === 'credit'
                ? 'bg-[#140E24] text-white border-[#7C3AED] shadow-[0_4px_16px_rgba(124,58,237,0.2)]'
                : 'bg-white dark:bg-[#0C0A14] border-[#DDD6EB] dark:border-[#241B3A]'
            }`}
          >
            <div className="flex items-center justify-between">
              <CreditCard className="w-4 h-4 text-[#F5D061]" />
              <span className="text-lg font-extrabold tabular-nums">
                {formatNumber(creditLimitAlerts.length)}
              </span>
            </div>
            <div className="text-xs font-bold mt-1.5">تجاوز سقف الدين</div>
          </button>

          <button
            type="button"
            onClick={() => setTab('stock')}
            className={`p-3.5 rounded-2xl border text-right transition-colors cursor-pointer ${
              tab === 'stock'
                ? 'bg-[#140E24] text-white border-[#7C3AED] shadow-[0_4px_16px_rgba(124,58,237,0.2)]'
                : 'bg-white dark:bg-[#0C0A14] border-[#DDD6EB] dark:border-[#241B3A]'
            }`}
          >
            <div className="flex items-center justify-between">
              <Archive className="w-4 h-4 text-[#F5D061]" />
              <span className="text-lg font-extrabold tabular-nums">
                {formatNumber(lowStockProducts.length)}
              </span>
            </div>
            <div className="text-xs font-bold mt-1.5">نواقص المخزن</div>
          </button>
        </div>

        {/* Tab 1: Overdue / Upcoming Installments */}
        {tab === 'installments' && (
          <section className="space-y-3">
            {installmentAlerts.length === 0 ? (
              <div className="bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-3xl p-8 text-center text-sm text-[#6B7280] dark:text-[#A699C2]">
                ممتاز! لا توجد أقساط متأخرة أو مستحقة خلال الأيام الثلاثة القادمة.
              </div>
            ) : (
              installmentAlerts.map((entry) => {
                const whatsappMsg = buildInstallmentAlertWhatsAppText({
                  businessName: state.settings.businessName,
                  businessPhone: state.settings.phone,
                  partyName: entry.invoice.partyName,
                  invoiceNumber: entry.invoice.invoiceNumber,
                  dueDate: entry.inst.dueDate,
                  amountRemainingIQD: entry.remainingIQD,
                  currency,
                  usdToIqdRate: rate,
                  isOverdue: entry.isOverdue,
                });

                return (
                  <div
                    key={entry.inst.id}
                    className="bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-3xl p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-sm">{entry.invoice.partyName}</span>
                          <span
                            className={`text-[11px] font-extrabold ${
                              entry.isOverdue
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {entry.isOverdue ? '· متأخر / مستحق اليوم' : '· يستحق قريباً'}
                          </span>
                        </div>
                        <div className="text-xs text-[#6B7280] dark:text-[#A699C2] mt-0.5 tabular-nums">
                          فاتورة #{entry.invoice.invoiceNumber} · موعد الاستحقاق:{' '}
                          {formatDateAr(entry.inst.dueDate)}
                        </div>
                      </div>
                      <div className="text-left tabular-nums">
                        <div className="text-base font-extrabold text-rose-600 dark:text-rose-400">
                          {formatMoney(entry.remainingIQD, currency, rate)}
                        </div>
                        <div className="text-[11px] text-[#6B7280] dark:text-[#A699C2]">
                          من أصل {formatMoney(entry.inst.amountIQD, currency, rate)}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setPayingTarget(entry);
                          setPayAmountInput(String(entry.remainingIQD));
                        }}
                        className="px-3.5 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold cursor-pointer"
                      >
                        تحصيل القسط
                      </button>

                      <a
                        href={buildWhatsAppTextUrl(entry.party?.phone, whatsappMsg)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>تذكير واتساب</span>
                      </a>

                      <button
                        type="button"
                        onClick={() =>
                          setEmailPromptTarget({
                            partyName: entry.invoice.partyName,
                            subject: `تذكير بقسط فاتورة #${entry.invoice.invoiceNumber} — ${state.settings.businessName}`,
                            body: whatsappMsg,
                          })
                        }
                        className="px-3 py-2 rounded-xl bg-[#EEEAF6] dark:bg-[#141022] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Mail className="w-3.5 h-3.5 text-[#D4AF37]" />
                        <span>بريد إلكتروني</span>
                      </button>

                      {entry.party && (
                        <button
                          type="button"
                          onClick={() => onOpenPartyStatement(entry.party!.id)}
                          className="px-3 py-2 rounded-xl text-xs font-bold text-[#6B7280] hover:text-[#0C0A14] dark:text-[#A699C2] dark:hover:text-white cursor-pointer"
                        >
                          كشف الحساب
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </section>
        )}

        {/* Tab 2: Credit Limit Alerts */}
        {tab === 'credit' && (
          <section className="space-y-3">
            {creditLimitAlerts.length === 0 ? (
              <div className="bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-3xl p-8 text-center text-sm text-[#6B7280] dark:text-[#A699C2]">
                لا يوجد عملاء متجاوزون لسقف الائتمان المحدد حالياً.
              </div>
            ) : (
              creditLimitAlerts.map(({ party, limit, ratio, exceeded }) => {
                const pct = Math.min(100, Math.round(ratio * 100));
                return (
                  <div
                    key={party.id}
                    className="bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-3xl p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <Users className="w-4 h-4 text-[#D4AF37]" />
                          <span className="font-extrabold text-sm">{party.name}</span>
                          <span
                            className={`text-[11px] font-extrabold ${
                              exceeded ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600'
                            }`}
                          >
                            {exceeded ? '· متجاوز للسقف' : '· قريب من السقف'}
                          </span>
                        </div>
                        <div className="text-xs text-[#6B7280] dark:text-[#A699C2] mt-0.5 tabular-nums">
                          الرصيد: {formatMoney(party.balanceIQD, currency, rate)} / السقف:{' '}
                          {formatMoney(limit, currency, rate)}
                        </div>
                      </div>
                      <span className="text-sm font-extrabold tabular-nums">{pct}%</span>
                    </div>

                    <div className="h-2 rounded-full bg-[#E5E7EB] dark:bg-[#141022] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${exceeded ? 'bg-rose-600' : 'bg-[#D4AF37]'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenPartyStatement(party.id)}
                        className="px-3.5 py-2 rounded-xl bg-[#0C0A14] text-[#F5D061] text-xs font-extrabold cursor-pointer"
                      >
                        فتح كشف الحساب
                      </button>
                      <a
                        href={buildWhatsAppReminderUrl(party, state.settings, currency)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>مطالبة واتساب</span>
                      </a>
                    </div>
                  </div>
                );
              })
            )}
          </section>
        )}

        {/* Tab 3: Low Stock Products */}
        {tab === 'stock' && (
          <section className="space-y-3">
            {lowStockProducts.length === 0 ? (
              <div className="bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-3xl p-8 text-center text-sm text-[#6B7280] dark:text-[#A699C2]">
                جميع المواد في المخزن فوق حد التنبيه الأدنى.
              </div>
            ) : (
              lowStockProducts.map((prod) => (
                <div
                  key={prod.id}
                  className="bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-3xl p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <AlertTriangle
                        className={`w-4 h-4 ${
                          prod.stockQty === 0 ? 'text-rose-600' : 'text-amber-500'
                        }`}
                      />
                      <span className="font-extrabold text-sm">{prod.name}</span>
                    </div>
                    <div className="text-xs text-[#6B7280] dark:text-[#A699C2] tabular-nums">
                      المتوفر: {formatNumber(prod.stockQty)} · الحد الأدنى:{' '}
                      {formatNumber(prod.minStockAlert)} · سعر التكلفة:{' '}
                      {formatMoney(prod.costPriceIQD, currency, rate)}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={onCreatePurchaseInvoice}
                    className="px-3.5 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <PackagePlus className="w-4 h-4" />
                    <span>شراء وتجهيز</span>
                  </button>
                </div>
              ))
            )}
          </section>
        )}
      </main>

      {/* Quick Installment Payment Modal */}
      {payingTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => setPayingTarget(null)}
        >
          <div
            className="w-full max-w-sm bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-3xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-extrabold text-sm">
              تحصيل قسط — {payingTarget.invoice.partyName}
            </h3>
            <div className="text-xs text-[#6B7280] dark:text-[#A699C2] tabular-nums">
              فاتورة #{payingTarget.invoice.invoiceNumber} · المتبقي من القسط:{' '}
              {formatMoney(payingTarget.remainingIQD, currency, rate)}
            </div>
            <input
              type="number"
              min={1}
              max={payingTarget.remainingIQD}
              value={payAmountInput}
              onChange={(e) => setPayAmountInput(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-2xl bg-[#F6F4FA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#241B3A] text-sm font-extrabold tabular-nums outline-none"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleConfirmPayInstallment}
                className="flex-1 py-2.5 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold cursor-pointer"
              >
                حفظ السند والقبض
              </button>
              <button
                type="button"
                onClick={() => setPayingTarget(null)}
                className="px-4 py-2.5 rounded-2xl bg-[#EEEAF6] dark:bg-[#141022] text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Email Prompt Modal */}
      {emailPromptTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => setEmailPromptTarget(null)}
        >
          <div
            className="w-full max-w-sm bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-3xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-extrabold text-sm">
              إرسال تذكير بالبريد — {emailPromptTarget.partyName}
            </h3>
            <input
              type="email"
              dir="ltr"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="customer@email.com"
              className="w-full px-3.5 py-2.5 rounded-2xl bg-[#F6F4FA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#241B3A] text-xs outline-none"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!emailInput.trim()}
                onClick={() => void handleSendEmailReminder()}
                className="flex-1 py-2.5 rounded-2xl bg-[#0C0A14] text-[#F5D061] text-xs font-extrabold disabled:opacity-50 cursor-pointer"
              >
                إرسال التذكير
              </button>
              <button
                type="button"
                onClick={() => setEmailPromptTarget(null)}
                className="px-4 py-2.5 rounded-2xl bg-[#EEEAF6] dark:bg-[#141022] text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
