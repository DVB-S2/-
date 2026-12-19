import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BadgeCheck,
  Banknote,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardPen,
  LogOut,
  MessageCircle,
  Plus,
  Printer,
  ReceiptText,
  Search,
  Share2,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type { AccountParty, CurrencyCode, LedgerState, LedgerTransaction } from '../types/ledger';
import {
  buildVoucherWhatsAppText,
  buildWhatsAppTextUrl,
  formatNumber,
  todayIsoDate,
} from '../utils/formatters';
import { PrintDocumentModal } from './PrintDocumentModal';

interface VouchersViewProps {
  state: LedgerState;
  currency: CurrencyCode;
  metrics?: {
    totalCashInIQD: number;
    totalCashOutIQD: number;
    totalExpensesIQD: number;
    cashboxBalanceIQD: number;
  };
  onBackToHome?: () => void;
  onOpenPartyStatement?: (partyId: string) => void;
  onCreateVoucher: (input: {
    kind: 'payment_in' | 'payment_out' | 'expense';
    partyId?: string | null;
    partyName?: string;
    amountIQD: number;
    title: string;
    notes?: string;
    date: string;
    targetInvoiceId?: string | 'auto' | 'none';
    voucherStyle?: 'standard' | 'receipt_remaining';
    receivedFromName?: string;
    remainingBalanceOverrideIQD?: number;
    syncBalanceToRemaining?: boolean;
  }) => LedgerTransaction | null;
  onDeleteTransaction: (txId: string) => void;
}

type VoucherFilterTab =
  | 'all'
  | 'payment_in'
  | 'receipt_remaining'
  | 'payment_out'
  | 'expense'
  | 'sale_return';

function formatVoucherDateTime(dateStr: string, createdAt: string): string {
  const formattedDate = (dateStr || '').replace(/-/g, '/');
  const dt = new Date(createdAt);
  if (Number.isNaN(dt.getTime())) return formattedDate;
  let hours = dt.getHours();
  const minutes = String(dt.getMinutes()).padStart(2, '0');
  const period = hours >= 12 ? 'م' : 'ص';
  hours = hours % 12 || 12;
  return `${formattedDate} · ${String(hours).padStart(2, '0')}:${minutes} ${period}`;
}

function displayVoucherRef(tx: LedgerTransaction): string {
  if (tx.voucherNumber) {
    return `#${tx.voucherNumber.replace(/^V-/, '')}`;
  }
  return `#${tx.id.slice(-4).toUpperCase()}`;
}

function formatMonthPillLabel(monthKey: string): string {
  if (monthKey === 'all') return 'كل الأشهر';
  const parts = monthKey.split('-');
  const m = Number(parts[1]);
  return Number.isFinite(m) ? `شهر ${m}` : monthKey;
}

function formatMonthOptionLabel(monthKey: string): string {
  if (monthKey === 'all') return 'كل الأشهر';
  const [y, m] = monthKey.split('-');
  return `شهر ${Number(m)} / ${y}`;
}

export function VouchersView({
  state,
  currency,
  onBackToHome,
  onOpenPartyStatement,
  onCreateVoucher,
  onDeleteTransaction,
}: VouchersViewProps) {
  const currentMonth = todayIsoDate().slice(0, 7);

  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonth);
  const [showMonthMenu, setShowMonthMenu] = useState(false);
  const [filterKind, setFilterKind] = useState<VoucherFilterTab>('all');
  const [search, setSearch] = useState('');

  // Bottom sheets & modals
  const [showNewSheet, setShowNewSheet] = useState(false);
  const [voucherModalKind, setVoucherModalKind] = useState<
    'payment_in' | 'payment_out' | 'expense' | 'receipt_remaining' | null
  >(null);
  const [sheetTx, setSheetTx] = useState<LedgerTransaction | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [printVoucherTx, setPrintVoucherTx] = useState<LedgerTransaction | null>(null);
  const [statementParty, setStatementParty] = useState<AccountParty | null>(null);
  const [copiedVoucherShare, setCopiedVoucherShare] = useState(false);

  // Create voucher form fields
  const [partyId, setPartyId] = useState('');
  const [partyInput, setPartyInput] = useState('');
  const [showPartyDropdown, setShowPartyDropdown] = useState(false);
  const [targetInvoiceId, setTargetInvoiceId] = useState<string>('auto');
  const [receivedFromName, setReceivedFromName] = useState('');
  const [remainingAmount, setRemainingAmount] = useState('');
  const [remainingManuallyEdited, setRemainingManuallyEdited] = useState(false);
  const [syncBalanceToRemaining, setSyncBalanceToRemaining] = useState(true);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIsoDate());
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const allVoucherKinds = useMemo(
    () =>
      state.transactions.filter(
        (t) =>
          t.kind === 'payment_in' ||
          t.kind === 'payment_out' ||
          t.kind === 'expense' ||
          t.kind === 'sale_return'
      ),
    [state.transactions]
  );

  const availableMonths = useMemo(() => {
    const set = new Set<string>([currentMonth]);
    for (const tx of allVoucherKinds) {
      if (tx.date && tx.date.length >= 7) {
        set.add(tx.date.slice(0, 7));
      }
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [allVoucherKinds, currentMonth]);

  const monthScopedTransactions = useMemo(() => {
    if (selectedMonth === 'all') return allVoucherKinds;
    return allVoucherKinds.filter((t) => t.date.startsWith(selectedMonth));
  }, [allVoucherKinds, selectedMonth]);

  const monthStats = useMemo(() => {
    let inSum = 0;
    let inCount = 0;
    let outSum = 0;
    let outCount = 0;
    let expSum = 0;
    let expCount = 0;
    let retSum = 0;
    let retCount = 0;

    for (const tx of monthScopedTransactions) {
      if (tx.kind === 'payment_in') {
        inSum += tx.amountIQD;
        inCount += 1;
      } else if (tx.kind === 'payment_out') {
        outSum += tx.amountIQD;
        outCount += 1;
      } else if (tx.kind === 'expense') {
        expSum += tx.amountIQD;
        expCount += 1;
      } else if (tx.kind === 'sale_return') {
        retSum += tx.amountIQD;
        retCount += 1;
      }
    }

    return {
      totalCount: monthScopedTransactions.length,
      inSum,
      inCount,
      outSum,
      outCount,
      expSum,
      expCount,
      retSum,
      retCount,
    };
  }, [monthScopedTransactions]);

  const visibleTransactions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return monthScopedTransactions
      .filter((t) => {
        if (filterKind === 'all') return true;
        if (filterKind === 'receipt_remaining') return t.voucherStyle === 'receipt_remaining';
        return t.kind === filterKind;
      })
      .filter((t) => {
        if (!q) return true;
        return (
          t.partyName.toLowerCase().includes(q) ||
          (t.receivedFromName?.toLowerCase().includes(q) ?? false) ||
          t.title.toLowerCase().includes(q) ||
          (t.voucherNumber?.toLowerCase().includes(q) ?? false) ||
          (typeof t.receiptNumber === 'number' &&
            (`وصل ${t.receiptNumber}`.includes(q) ||
              String(t.receiptNumber).padStart(4, '0').includes(q) ||
              String(t.receiptNumber).includes(q))) ||
          (t.notes?.toLowerCase().includes(q) ?? false)
        );
      });
  }, [monthScopedTransactions, filterKind, search]);

  const relevantParties = useMemo(() => {
    if (voucherModalKind === 'payment_in' || voucherModalKind === 'receipt_remaining') {
      return state.parties.filter((p) => p.role === 'customer');
    }
    if (voucherModalKind === 'payment_out') {
      return state.parties.filter((p) => p.role === 'supplier');
    }
    return [];
  }, [state.parties, voucherModalKind]);

  const matchingParties = useMemo(() => {
    const q = partyInput.trim().toLowerCase();
    if (!q) return relevantParties.slice(0, 12);
    return relevantParties
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.phone && p.phone.toLowerCase().includes(q))
      )
      .slice(0, 12);
  }, [relevantParties, partyInput]);

  const selectedCustomer = useMemo(() => {
    if (partyId) {
      return state.parties.find((p) => p.id === partyId) ?? null;
    }
    const q = partyInput.trim().toLowerCase();
    if (!q || voucherModalKind === 'expense') return null;
    return (
      relevantParties.find((p) => p.name.trim().toLowerCase() === q) ?? null
    );
  }, [state.parties, partyId, partyInput, voucherModalKind, relevantParties]);

  const effectivePartyId = selectedCustomer?.id ?? '';

  const openCustomerInvoices = useMemo(() => {
    if (
      (voucherModalKind !== 'payment_in' && voucherModalKind !== 'receipt_remaining') ||
      !effectivePartyId
    ) {
      return [];
    }
    return state.invoices.filter(
      (inv) => inv.type === 'sale' && inv.partyId === effectivePartyId && inv.remainingIQD > 0
    );
  }, [state.invoices, voucherModalKind, effectivePartyId]);

  const openCreateModal = (
    kind: 'payment_in' | 'payment_out' | 'expense' | 'receipt_remaining'
  ) => {
    setShowNewSheet(false);
    setVoucherModalKind(kind);
    setPartyId('');
    setPartyInput('');
    setShowPartyDropdown(false);
    setTargetInvoiceId('auto');
    setReceivedFromName('');
    setRemainingAmount('');
    setRemainingManuallyEdited(false);
    setSyncBalanceToRemaining(true);
    setAmount('');
    setDate(todayIsoDate());
    setNotes('');
    setFormError(null);
    setTitle(
      kind === 'receipt_remaining'
        ? 'وذلك مقابل تسديد جزء من المبلغ المستحق لدينا'
        : kind === 'payment_in'
          ? 'سند قبض نقدية'
          : kind === 'payment_out'
            ? 'سند دفع للمورد'
            : ''
    );
  };

  const handleSaveVoucher = (printAfter = false) => {
    if (!voucherModalKind) return;

    if (voucherModalKind !== 'expense' && !partyInput.trim() && !partyId) {
      setFormError(
        voucherModalKind === 'payment_in' || voucherModalKind === 'receipt_remaining'
          ? 'يرجى إدخال اسم الزبون أو اختياره.'
          : 'يرجى إدخال اسم المورد أو اختياره.'
      );
      return;
    }

    if (voucherModalKind === 'expense' && !title.trim()) {
      setFormError('يرجى إدخال البيان أو سبب الصرف.');
      return;
    }

    let resolvedPartyId: string | null = effectivePartyId || null;
    if (!resolvedPartyId && voucherModalKind !== 'expense' && partyInput.trim()) {
      const exactMatch = relevantParties.find(
        (p) => p.name.trim().toLowerCase() === partyInput.trim().toLowerCase()
      );
      if (exactMatch) {
        resolvedPartyId = exactMatch.id;
      }
    }

    if (voucherModalKind === 'receipt_remaining') {
      const paidVal = amount.trim() === '' ? 0 : Number(amount);
      if (!Number.isFinite(paidVal) || paidVal < 0) {
        setFormError('يرجى إدخال مبلغ مستلم صحيح (صفر أو أكثر).');
        return;
      }
      const roundedPaid = Math.round(paidVal);
      const matchedPartyObj = resolvedPartyId
        ? state.parties.find((p) => p.id === resolvedPartyId) ?? null
        : null;
      const computedAutoRem = matchedPartyObj
        ? Math.max(0, matchedPartyObj.balanceIQD - roundedPaid)
        : 0;
      const remVal =
        remainingAmount.trim() !== '' ? Number(remainingAmount) : computedAutoRem;
      if (!Number.isFinite(remVal) || remVal < 0) {
        setFormError('يرجى إدخال مبلغ متبقي صحيح.');
        return;
      }
      const roundedRem = Math.round(remVal);
      if (roundedPaid <= 0 && roundedRem <= 0 && !matchedPartyObj) {
        setFormError('يرجى إدخال المبلغ المستلم أو المبلغ المتبقي.');
        return;
      }

      const created = onCreateVoucher({
        kind: 'payment_in',
        partyId: resolvedPartyId,
        partyName: partyInput.trim(),
        amountIQD: roundedPaid,
        title: title.trim() || 'وصل استلام متبقي',
        notes: notes.trim() || undefined,
        date,
        targetInvoiceId: roundedPaid > 0 ? targetInvoiceId : 'none',
        voucherStyle: 'receipt_remaining',
        receivedFromName: receivedFromName.trim() || partyInput.trim(),
        remainingBalanceOverrideIQD: roundedRem,
        syncBalanceToRemaining: Boolean(resolvedPartyId) && syncBalanceToRemaining,
      });

      setVoucherModalKind(null);
      setFormError(null);
      if (printAfter && created) {
        setPrintVoucherTx(created);
      }
      return;
    }

    const raw = Number(amount);
    if (!Number.isFinite(raw) || raw <= 0) {
      setFormError('يرجى إدخال مبلغ صحيح أكبر من صفر.');
      return;
    }

    const created = onCreateVoucher({
      kind: voucherModalKind,
      partyId: resolvedPartyId,
      partyName: partyInput.trim(),
      amountIQD: Math.round(raw),
      title:
        title.trim() ||
        (voucherModalKind === 'payment_in'
          ? 'سند قبض نقدية'
          : voucherModalKind === 'payment_out'
            ? 'سند دفع للمورد'
            : 'سند صرف تشغيلي'),
      notes: notes.trim() || undefined,
      date,
      targetInvoiceId: voucherModalKind === 'payment_in' ? targetInvoiceId : 'none',
      voucherStyle: 'standard',
    });

    setVoucherModalKind(null);
    setFormError(null);
    if (printAfter && created) {
      setPrintVoucherTx(created);
    }
  };

  const getKindMeta = (
    kind: LedgerTransaction['kind'],
    voucherStyle?: LedgerTransaction['voucherStyle']
  ) => {
    if (voucherStyle === 'receipt_remaining') {
      return {
        shortLabel: 'وصل متبقي',
        fullLabel: 'وصل استلام متبقي',
        partyLabel: 'الزبون',
        icon: BadgeCheck,
        iconBoxClass: 'bg-[#D4AF37]/20 text-[#9A6E14] dark:text-[#F5D061]',
        textClass: 'text-[#9A7214] dark:text-[#F5D061]',
        primaryBtnClass: 'bg-[#0C0A14] hover:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/40',
      };
    }
    switch (kind) {
      case 'payment_in':
        return {
          shortLabel: 'قبض',
          fullLabel: 'سند قبض',
          partyLabel: 'العميل',
          icon: ArrowDown,
          iconBoxClass: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
          textClass: 'text-emerald-600 dark:text-emerald-400',
          primaryBtnClass: 'bg-[#2E8555] hover:bg-[#256E46] text-white',
        };
      case 'payment_out':
        return {
          shortLabel: 'دفع',
          fullLabel: 'سند دفع',
          partyLabel: 'المورد',
          icon: ArrowUp,
          iconBoxClass: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
          textClass: 'text-amber-600 dark:text-amber-400',
          primaryBtnClass: 'bg-[#D97706] hover:bg-[#B45309] text-white',
        };
      case 'expense':
        return {
          shortLabel: 'صرف',
          fullLabel: 'سند صرف',
          partyLabel: 'الطرف',
          icon: ReceiptText,
          iconBoxClass: 'bg-rose-500/15 text-rose-600 dark:text-rose-400',
          textClass: 'text-rose-600 dark:text-rose-400',
          primaryBtnClass: 'bg-[#E11D48] hover:bg-[#BE123C] text-white',
        };
      default:
        return {
          shortLabel: 'مرتجع',
          fullLabel: 'سند إرجاع بيع',
          partyLabel: 'العميل',
          icon: LogOut,
          iconBoxClass: 'bg-blue-500/15 text-blue-600 dark:text-blue-400',
          textClass: 'text-blue-600 dark:text-blue-400',
          primaryBtnClass: 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white',
        };
    }
  };

  const handleShareVoucher = async (tx: LedgerTransaction) => {
    const meta = getKindMeta(tx.kind, tx.voucherStyle);
    const amountLabel =
      tx.kind === 'payment_in'
        ? 'المبلغ المستلم'
        : tx.kind === 'payment_out'
          ? 'المبلغ المدفوع'
          : tx.kind === 'expense'
            ? 'المبلغ المصروف'
            : 'المبلغ';
    const lines = [
      state.settings.businessName,
      `${meta.fullLabel} (${displayVoucherRef(tx)})`,
      typeof tx.receiptNumber === 'number'
        ? `رقم الوصل: ${String(tx.receiptNumber).padStart(4, '0')}`
        : '',
      typeof tx.previousBalanceIQD === 'number'
        ? `الحساب السابق: ${formatNumber(tx.previousBalanceIQD)} د.ع`
        : '',
      tx.amountIQD > 0 || tx.voucherStyle === 'receipt_remaining'
        ? `${amountLabel}: ${formatNumber(tx.amountIQD)} د.ع`
        : '',
      typeof tx.remainingBalanceAfterIQD === 'number' &&
      (tx.voucherStyle === 'receipt_remaining' || tx.kind === 'payment_in' || tx.kind === 'payment_out')
        ? `مبلغ المتبقي: ${formatNumber(tx.remainingBalanceAfterIQD)} د.ع`
        : '',
      `التاريخ: ${formatVoucherDateTime(tx.date, tx.createdAt)}`,
      tx.partyName && tx.partyName !== 'عام' ? `${meta.partyLabel}: ${tx.partyName}` : '',
      tx.receivedFromName && tx.receivedFromName !== tx.partyName
        ? `أستلم من السيد: ${tx.receivedFromName}`
        : '',
      tx.notes || tx.title ? `الملاحظات: ${tx.notes || tx.title}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    if (navigator.share) {
      try {
        await navigator.share({ title: `${meta.fullLabel} ${displayVoucherRef(tx)}`, text: lines });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(lines);
      setCopiedVoucherShare(true);
      window.setTimeout(() => setCopiedVoucherShare(false), 2000);
    } catch {
      // ignore
    }
  };

  const filterTabs: { id: VoucherFilterTab; label: string; dotClass?: string }[] = [
    { id: 'all', label: 'الكل' },
    { id: 'payment_in', label: 'سند قبض', dotClass: 'bg-emerald-500' },
    { id: 'receipt_remaining', label: 'وصل متبقي', dotClass: 'bg-[#D4AF37]' },
    { id: 'payment_out', label: 'سند دفع', dotClass: 'bg-amber-500' },
    { id: 'expense', label: 'سند صرف', dotClass: 'bg-rose-500' },
    { id: 'sale_return', label: 'مرتجع', dotClass: 'bg-blue-500' },
  ];

  const matchedReturnForPrint = useMemo(() => {
    if (!printVoucherTx?.returnId) return null;
    return state.returns.find((r) => r.id === printVoucherTx.returnId) ?? null;
  }, [printVoucherTx, state.returns]);

  // ================= FULL-SCREEN CREATE VOUCHER VIEW =================
  if (voucherModalKind) {
    const isRemainingMode = voucherModalKind === 'receipt_remaining';
    const createConfig = isRemainingMode
      ? {
          headerTitle: 'وصل استلام متبقي',
          subtitle: 'استلام دفعة وإصدار وصل بالمبلغ المتبقي للزبون',
          icon: BadgeCheck,
          iconBoxClass: 'bg-[#D4AF37]/20 text-[#9A6E14] dark:text-[#F5D061]',
          subtitleClass: 'text-[#9A7214] dark:text-[#F5D061]',
          focusClass: 'focus-within:border-[#D4AF37]',
          ctaClass: 'bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] shadow-[#D4AF37]/25',
          ctaText: 'حفظ وطباعة الوصل',
          primaryPlaceholder: 'اسم الزبون *',
        }
      : voucherModalKind === 'payment_in'
        ? {
            headerTitle: 'سند قبض',
            subtitle: 'تسجيل استلام مبلغ من عميل',
            icon: ArrowDown,
            iconBoxClass: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
            subtitleClass: 'text-emerald-600 dark:text-emerald-400',
            focusClass: 'focus-within:border-emerald-500',
            ctaClass: 'bg-[#2E8555] hover:bg-[#256E46] shadow-emerald-900/20 text-white',
            ctaText: 'حفظ سند القبض',
            primaryPlaceholder: 'اسم العميل *',
          }
        : voucherModalKind === 'payment_out'
          ? {
              headerTitle: 'سند دفع',
              subtitle: 'تسجيل دفع مبلغ لمورد',
              icon: ArrowUp,
              iconBoxClass: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
              subtitleClass: 'text-amber-600 dark:text-amber-400',
              focusClass: 'focus-within:border-amber-500',
              ctaClass: 'bg-[#D97706] hover:bg-[#B45309] shadow-amber-900/20 text-white',
              ctaText: 'حفظ سند الدفع',
              primaryPlaceholder: 'اسم المورد *',
            }
          : {
              headerTitle: 'سند صرف',
              subtitle: 'تسجيل مصروف نقدي من الصندوق',
              icon: ReceiptText,
              iconBoxClass: 'bg-rose-500/15 text-rose-600 dark:text-rose-400',
              subtitleClass: 'text-rose-600 dark:text-rose-400',
              focusClass: 'focus-within:border-rose-500',
              ctaClass: 'bg-[#E11D48] hover:bg-[#BE123C] shadow-rose-900/20 text-white',
              ctaText: 'حفظ سند الصرف',
              primaryPlaceholder: 'البيان / سبب الصرف *',
            };

    const SubtitleIcon = createConfig.icon;
    const nextReceiptFormatted = String(state.settings.nextReceiptSeq ?? 1).padStart(4, '0');

    return (
      <div
        dir="rtl"
        className="min-h-screen flex flex-col bg-[#F6F4FA] dark:bg-slate-950 text-slate-900 dark:text-slate-100"
      >
        {/* Top Header */}
        <header className="no-print sticky top-0 z-30 h-16 bg-white/95 dark:bg-slate-950/95 backdrop-blur border-b border-slate-200/70 dark:border-slate-900 px-4">
          <div className="max-w-lg mx-auto h-full flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                setVoucherModalKind(null);
                setFormError(null);
              }}
              className="p-2 -mr-2 text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
              aria-label="رجوع"
            >
              <ChevronRight className="w-6 h-6" />
            </button>

            <h1 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              {createConfig.headerTitle}
            </h1>

            <div className="w-10" aria-hidden="true" />
          </div>
        </header>

        {/* Form Body */}
        <main className="flex-1 w-full max-w-lg mx-auto px-4 pt-4 pb-28 space-y-4">
          {/* Subtitle Banner */}
          <div className="flex items-center justify-between gap-3 px-0.5">
            <div className="flex items-center gap-3">
              <div
                className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${createConfig.iconBoxClass}`}
              >
                <SubtitleIcon className="w-5 h-5" />
              </div>
              <span className={`text-sm sm:text-base font-bold ${createConfig.subtitleClass}`}>
                {createConfig.subtitle}
              </span>
            </div>
            {(voucherModalKind === 'payment_in' ||
              voucherModalKind === 'payment_out' ||
              isRemainingMode) && (
              <span className="px-3 py-1 rounded-xl bg-[#0C0A14] text-[#F5D061] border border-[#D4AF37]/40 text-xs font-extrabold tabular-nums">
                وصل #{nextReceiptFormatted}
              </span>
            )}
          </div>

          {formError && (
            <div className="p-3.5 text-xs font-bold bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 rounded-2xl flex items-center justify-between gap-2">
              <span>{formError}</span>
              <button
                type="button"
                onClick={() => setFormError(null)}
                className="p-1 hover:opacity-75 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Field 1: Party Name or Expense Title */}
          {voucherModalKind !== 'expense' ? (
            <div className="relative">
              <div
                className={`rounded-[20px] border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 px-4 min-h-[60px] flex items-center gap-3.5 transition-colors ${createConfig.focusClass}`}
              >
                <User className="w-5 h-5 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={partyInput}
                  onFocus={() => setShowPartyDropdown(true)}
                  onChange={(e) => {
                    const nextInput = e.target.value;
                    setPartyInput(nextInput);
                    setPartyId('');
                    setShowPartyDropdown(true);
                    setFormError(null);
                    if (isRemainingMode && !remainingManuallyEdited) {
                      const q = nextInput.trim().toLowerCase();
                      const exact = q
                        ? relevantParties.find((p) => p.name.trim().toLowerCase() === q) ?? null
                        : null;
                      if (exact) {
                        const paidNum = Math.round(Number(amount) || 0);
                        setRemainingAmount(
                          String(Math.max(0, Math.round(exact.balanceIQD - paidNum)))
                        );
                      } else {
                        setRemainingAmount('');
                      }
                    }
                  }}
                  placeholder={createConfig.primaryPlaceholder}
                  className="w-full bg-transparent text-base font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
                />
                {partyInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setPartyInput('');
                      setPartyId('');
                      setShowPartyDropdown(true);
                      if (isRemainingMode && !remainingManuallyEdited) {
                        setRemainingAmount('');
                      }
                    }}
                    className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    aria-label="مسح"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {showPartyDropdown && matchingParties.length > 0 && (
                <div className="absolute inset-x-0 top-full mt-1.5 z-30 rounded-[20px] border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {matchingParties.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setPartyId(p.id);
                        setPartyInput(p.name);
                        setShowPartyDropdown(false);
                        setFormError(null);
                        if (isRemainingMode) {
                          setRemainingManuallyEdited(false);
                          setSyncBalanceToRemaining(true);
                          const paidVal = Math.round(Number(amount) || 0);
                          setRemainingAmount(
                            String(Math.max(0, Math.round(p.balanceIQD - paidVal)))
                          );
                        }
                      }}
                      className="w-full px-4 py-3 text-right hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {p.name}
                        </div>
                        {p.phone && (
                          <div className="text-xs text-slate-400 tabular-nums">{p.phone}</div>
                        )}
                      </div>
                      <span className="text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                        {formatNumber(Math.abs(p.balanceIQD))} د.ع
                        {p.balanceIQD < 0 ? ' (له)' : ''}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div
              className={`rounded-[20px] border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 px-4 min-h-[60px] flex items-center gap-3.5 transition-colors ${createConfig.focusClass}`}
            >
              <ReceiptText className="w-5 h-5 text-slate-400 shrink-0" />
              <input
                type="text"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setFormError(null);
                }}
                placeholder={createConfig.primaryPlaceholder}
                className="w-full bg-transparent text-base font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
              />
            </div>
          )}

          {/* Customer Balance Live Summary for Remaining Receipt */}
          {isRemainingMode &&
            (selectedCustomer || amount.trim() !== '' || remainingAmount.trim() !== '') &&
            (() => {
              const paidNum = Math.max(0, Math.round(Number(amount) || 0));
              const autoRem = selectedCustomer
                ? Math.max(0, selectedCustomer.balanceIQD - paidNum)
                : 0;
              const displayedRem =
                remainingAmount.trim() !== ''
                  ? Math.max(0, Math.round(Number(remainingAmount) || 0))
                  : autoRem;
              const prevDisplayed = selectedCustomer
                ? selectedCustomer.balanceIQD
                : paidNum + displayedRem;
              const hasManualDiff =
                Boolean(selectedCustomer) &&
                remainingManuallyEdited &&
                displayedRem !== autoRem;

              return (
                <div className="rounded-[20px] bg-[#0C0A14] text-white border border-[#D4AF37]/40 px-4 py-3 space-y-2.5 text-xs">
                  <div className="grid grid-cols-3 gap-2 items-center">
                    <div className="text-right">
                      <div className="text-slate-400 text-[11px]">الحساب السابق</div>
                      <div className="font-extrabold text-sm text-slate-100 tabular-nums mt-0.5">
                        {formatNumber(Math.abs(prevDisplayed))} د.ع
                      </div>
                      {prevDisplayed < 0 && (
                        <div className="text-[10px] text-emerald-400 font-bold">(رصيد مقدم له)</div>
                      )}
                    </div>
                    <div className="text-center border-x border-slate-700/80 px-1">
                      <div className="text-slate-400 text-[11px]">المبلغ المستلم</div>
                      <div className="font-extrabold text-sm text-emerald-400 tabular-nums mt-0.5">
                        {formatNumber(paidNum)} د.ع
                      </div>
                    </div>
                    <div className="text-left">
                      <div className="text-slate-400 text-[11px]">المتبقي بالوصل</div>
                      <div className="font-extrabold text-sm text-[#F5D061] tabular-nums mt-0.5">
                        {formatNumber(displayedRem)} د.ع
                      </div>
                    </div>
                  </div>

                  {hasManualDiff && selectedCustomer && (
                    <button
                      type="button"
                      onClick={() => setSyncBalanceToRemaining((v) => !v)}
                      className="w-full pt-2 border-t border-slate-800 flex items-center justify-between gap-2 text-right cursor-pointer"
                    >
                      <span className="text-[11px] font-bold text-slate-300">
                        تحديث رصيد حساب ({selectedCustomer.name}) ليطابق المتبقي
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold shrink-0 ${
                          syncBalanceToRemaining
                            ? 'bg-[#D4AF37] text-[#050408]'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {syncBalanceToRemaining ? 'مفعّل' : 'إيقاف'}
                      </span>
                    </button>
                  )}
                </div>
              );
            })()}

          {/* Received From Name (أستلم من السيد) for Remaining Receipt */}
          {isRemainingMode && (
            <div
              className={`rounded-[20px] border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 px-4 min-h-[60px] flex items-center gap-3.5 transition-colors ${createConfig.focusClass}`}
            >
              <User className="w-5 h-5 text-[#D4AF37] shrink-0" />
              <input
                type="text"
                value={receivedFromName}
                onFocus={() => setShowPartyDropdown(false)}
                onChange={(e) => setReceivedFromName(e.target.value)}
                placeholder="أستلم من السيد (اختياري — يُترك فارغاً إذا كان الزبون نفسه)"
                className="w-full bg-transparent text-sm sm:text-base font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
              />
            </div>
          )}

          {/* Field 2: Amount */}
          <div
            className={`rounded-[20px] border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 px-4 min-h-[60px] flex items-center gap-3.5 transition-colors ${createConfig.focusClass}`}
          >
            <Banknote className="w-5 h-5 text-slate-400 shrink-0" />
            <input
              type="number"
              min="0"
              step="any"
              inputMode="decimal"
              value={amount}
              onFocus={() => setShowPartyDropdown(false)}
              onChange={(e) => {
                const nextVal = e.target.value;
                setAmount(nextVal);
                setFormError(null);
                if (isRemainingMode && selectedCustomer && !remainingManuallyEdited) {
                  const paidNum = Math.round(Number(nextVal) || 0);
                  setRemainingAmount(
                    String(Math.max(0, Math.round(selectedCustomer.balanceIQD - paidNum)))
                  );
                }
              }}
              placeholder={
                isRemainingMode
                  ? 'المبلغ المستلم الآن (اختياري أو 0 للمتبقي فقط)'
                  : 'المبلغ *'
              }
              className="w-full bg-transparent text-base font-bold text-slate-900 dark:text-white placeholder:text-slate-400 placeholder:font-semibold focus:outline-none tabular-nums"
            />
            {amount && (
              <span className="text-xs font-bold text-slate-400 shrink-0">د.ع</span>
            )}
          </div>

          {/* Field 2b: Remaining Balance (مبلغ المتبقي) for Remaining Receipt */}
          {isRemainingMode && (
            <div className="rounded-[20px] border-2 border-[#D4AF37]/65 bg-white dark:bg-slate-900/60 px-4 min-h-[60px] flex items-center gap-3.5 transition-colors focus-within:border-[#D4AF37]">
              <BadgeCheck className="w-5 h-5 text-[#D4AF37] shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="text-[11px] font-bold text-[#9A6E14] dark:text-[#F5D061] pt-1.5">
                  مبلغ المتبقي الظاهر في الوصل
                </div>
                <input
                  type="number"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  value={remainingAmount}
                  onFocus={() => setShowPartyDropdown(false)}
                  onChange={(e) => {
                    setRemainingManuallyEdited(true);
                    setRemainingAmount(e.target.value);
                    setFormError(null);
                  }}
                  placeholder="أدخل المبلغ المتبقي..."
                  className="w-full bg-transparent pb-1.5 text-base font-extrabold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none tabular-nums"
                />
              </div>
              {selectedCustomer && remainingManuallyEdited && (
                <button
                  type="button"
                  onClick={() => {
                    setRemainingManuallyEdited(false);
                    const paidNum = Math.round(Number(amount) || 0);
                    setRemainingAmount(
                      String(Math.max(0, Math.round(selectedCustomer.balanceIQD - paidNum)))
                    );
                  }}
                  className="px-2.5 py-1 rounded-xl bg-[#D4AF37]/15 text-[#9A6E14] dark:text-[#F5D061] text-[11px] font-extrabold shrink-0 hover:bg-[#D4AF37]/25 cursor-pointer"
                >
                  تلقائي
                </button>
              )}
              <span className="text-xs font-extrabold text-[#9A7214] dark:text-[#F5D061] shrink-0">
                د.ع
              </span>
            </div>
          )}

          {/* Optional Open Invoice Allocation when customer payment_in has unpaid invoices */}
          {(voucherModalKind === 'payment_in' ||
            (isRemainingMode && (Number(amount) || 0) > 0)) &&
            openCustomerInvoices.length > 0 && (
              <div className="rounded-[20px] border border-[#D4AF37]/40 bg-white dark:bg-slate-900/50 p-4 space-y-2">
                <label className="block text-xs font-extrabold text-slate-700 dark:text-slate-200">
                  تخصيص الوصل لفاتورة مفتوحة ({openCustomerInvoices.length})
                </label>
                <select
                  value={targetInvoiceId}
                  onChange={(e) => setTargetInvoiceId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-[#D4AF37]"
                >
                  <option value="auto">تسديد تلقائي (الأقدم فالأحدث - FIFO)</option>
                  {openCustomerInvoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      فاتورة #{inv.invoiceNumber.replace(/^AF-/, '')} — المتبقي:{' '}
                      {formatNumber(inv.remainingIQD)} د.ع
                    </option>
                  ))}
                  <option value="none">دفعة على الحساب العام دون ربط بفاتورة</option>
                </select>
              </div>
            )}

          {/* Date Field for Remaining Receipt */}
          {isRemainingMode && (
            <div className="rounded-[20px] border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 px-4 min-h-[56px] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-sm font-bold text-slate-600 dark:text-slate-300">
                <Calendar className="w-5 h-5 text-[#D4AF37]" />
                <span>تاريخ الوصل</span>
              </div>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="bg-transparent text-sm font-extrabold text-slate-900 dark:text-white focus:outline-none tabular-nums"
              />
            </div>
          )}

          {/* Field 3: Optional Notes */}
          <div
            className={`rounded-[20px] border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 px-4 py-4 min-h-[124px] flex items-start gap-3.5 transition-colors ${createConfig.focusClass}`}
          >
            <ClipboardPen className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" />
            <textarea
              rows={3}
              value={notes}
              onFocus={() => setShowPartyDropdown(false)}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="الملاحظات (اختياري)"
              className="w-full bg-transparent text-base font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none resize-none"
            />
          </div>
        </main>

        {/* Bottom Sticky CTA */}
        <div className="no-print fixed bottom-0 inset-x-0 z-20 px-4 pb-5 pt-3 bg-gradient-to-t from-[#F6F4FA] via-[#F6F4FA]/95 to-transparent dark:from-slate-950 dark:via-slate-950/95">
          {isRemainingMode ? (
            <div className="max-w-lg mx-auto grid grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => handleSaveVoucher(true)}
                className={`col-span-2 h-13 rounded-2xl font-extrabold text-sm sm:text-base shadow-lg flex items-center justify-center gap-2 transition-all active:scale-[0.99] cursor-pointer ${createConfig.ctaClass}`}
              >
                <Printer className="w-5 h-5" />
                <span>حفظ وطباعة الوصل</span>
              </button>
              <button
                type="button"
                onClick={() => handleSaveVoucher(false)}
                className="col-span-1 h-13 rounded-2xl bg-[#0C0A14] hover:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/40 font-extrabold text-sm flex items-center justify-center gap-1.5 transition-all cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>حفظ فقط</span>
              </button>
            </div>
          ) : (
            <div className="max-w-lg mx-auto">
              <button
                type="button"
                onClick={() => handleSaveVoucher(false)}
                className={`w-full h-13 rounded-2xl font-extrabold text-base shadow-lg flex items-center justify-center gap-2 transition-all active:scale-[0.99] cursor-pointer ${createConfig.ctaClass}`}
              >
                <CheckCircle2 className="w-5 h-5" />
                <span>{createConfig.ctaText}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F4FA] dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Header */}
      <header className="no-print sticky top-0 z-30 bg-[#F6F4FA]/95 dark:bg-slate-950/95 backdrop-blur border-b border-slate-200/70 dark:border-slate-800/80">
        <div className="max-w-lg mx-auto px-4 h-16 flex items-center justify-between gap-2">
          {/* Right: Back Arrow */}
          {onBackToHome ? (
            <button
              type="button"
              onClick={onBackToHome}
              className="p-2 -mr-2 text-slate-900 dark:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
              aria-label="رجوع"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          ) : (
            <div className="w-10" />
          )}

          {/* Center: Title */}
          <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
            السندات
          </h1>

          {/* Left: Month Selector Pill (شهر 12 + Calendar icon) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowMonthMenu((v) => !v)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:border-[#D4AF37] text-sm font-bold text-slate-900 dark:text-white transition-colors cursor-pointer"
            >
              <Calendar className="w-4 h-4 text-[#9A7214] dark:text-[#F5D061]" />
              <span className="tabular-nums">{formatMonthPillLabel(selectedMonth)}</span>
            </button>

            {showMonthMenu && (
              <div className="absolute left-0 top-full mt-2 z-40 w-44 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedMonth('all');
                    setShowMonthMenu(false);
                  }}
                  className={`w-full px-4 py-2.5 text-right text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer ${
                    selectedMonth === 'all'
                      ? 'text-[#9A7214] dark:text-[#F5D061] bg-[#D4AF37]/12 dark:bg-[#D4AF37]/15'
                      : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  كل الأشهر
                </button>
                {availableMonths.map((mk) => (
                  <button
                    key={mk}
                    type="button"
                    onClick={() => {
                      setSelectedMonth(mk);
                      setShowMonthMenu(false);
                    }}
                    className={`w-full px-4 py-2.5 text-right text-xs font-bold tabular-nums hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer ${
                      selectedMonth === mk
                        ? 'text-[#9A7214] dark:text-[#F5D061] bg-[#D4AF37]/12 dark:bg-[#D4AF37]/15'
                        : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {formatMonthOptionLabel(mk)}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Filter Tabs Strip matching IMG_5557 */}
        <div className="max-w-lg mx-auto px-4 flex items-center gap-5 overflow-x-auto no-scrollbar">
          {filterTabs.map((tab) => {
            const active = filterKind === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterKind(tab.id)}
                className={`relative py-3 inline-flex items-center gap-1.5 text-sm font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'text-slate-900 dark:text-white'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {tab.dotClass && (
                  <span className={`w-2 h-2 rounded-full ${tab.dotClass} shrink-0`} />
                )}
                <span>{tab.label}</span>
                {active && (
                  <span className="absolute inset-x-0 bottom-0 h-[3px] rounded-full bg-[#D4AF37] dark:bg-[#F5D061]" />
                )}
              </button>
            );
          })}
        </div>
      </header>

      <main className="flex-1 w-full max-w-lg mx-auto px-4 pt-4 pb-28 space-y-4">
        {/* Monthly Statistics Card matching IMG_5557 */}
        <section className="bg-white dark:bg-slate-900 rounded-[24px] border border-slate-200/80 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] p-4 space-y-3.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              {selectedMonth === 'all'
                ? 'إحصائيات كل الأشهر'
                : `إحصائيات ${formatMonthPillLabel(selectedMonth)}`}
            </h2>
            <span className="text-xs sm:text-sm font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
              {monthStats.totalCount} سند
            </span>
          </div>

          <div className="grid grid-cols-4 divide-x divide-x-reverse divide-slate-100 dark:divide-slate-800 text-center">
            {/* 1. القبض */}
            <div className="px-1 space-y-1">
              <ArrowDown className="w-4 h-4 text-emerald-500 mx-auto" />
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                القبض
              </div>
              <div className="text-xs sm:text-sm font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums truncate">
                {formatNumber(monthStats.inSum)} د.ع
              </div>
              <div className="text-xs font-bold text-slate-400 tabular-nums">
                {monthStats.inCount}
              </div>
            </div>

            {/* 2. الدفع */}
            <div className="px-1 space-y-1">
              <ArrowUp className="w-4 h-4 text-amber-500 mx-auto" />
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                الدفع
              </div>
              <div className="text-xs sm:text-sm font-extrabold text-amber-600 dark:text-amber-400 tabular-nums truncate">
                {formatNumber(monthStats.outSum)} د.ع
              </div>
              <div className="text-xs font-bold text-slate-400 tabular-nums">
                {monthStats.outCount}
              </div>
            </div>

            {/* 3. الصرف */}
            <div className="px-1 space-y-1">
              <ReceiptText className="w-4 h-4 text-rose-500 mx-auto" />
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                الصرف
              </div>
              <div className="text-xs sm:text-sm font-extrabold text-rose-600 dark:text-rose-400 tabular-nums truncate">
                {formatNumber(monthStats.expSum)} د.ع
              </div>
              <div className="text-xs font-bold text-slate-400 tabular-nums">
                {monthStats.expCount}
              </div>
            </div>

            {/* 4. المرتجعات */}
            <div className="px-1 space-y-1">
              <LogOut className="w-4 h-4 text-blue-500 mx-auto" />
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                المرتجعات
              </div>
              <div className="text-xs sm:text-sm font-extrabold text-blue-600 dark:text-blue-400 tabular-nums truncate">
                {formatNumber(monthStats.retSum)} د.ع
              </div>
              <div className="text-xs font-bold text-slate-400 tabular-nums">
                {monthStats.retCount}
              </div>
            </div>
          </div>
        </section>

        {/* Search Box */}
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3.5 focus-within:border-[#D4AF37] transition-colors">
          <Search className="w-5 h-5 text-slate-400 shrink-0" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث في السندات..."
            className="w-full bg-transparent text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              aria-label="مسح البحث"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Vouchers Cards List matching IMG_5557 */}
        {visibleTransactions.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/80 dark:border-slate-800 p-10 text-center space-y-2">
            <ReceiptText className="w-10 h-10 text-slate-400 mx-auto" />
            <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
              لا توجد سندات مطابقة في هذه الفترة.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {visibleTransactions.map((tx) => {
              const meta = getKindMeta(tx.kind, tx.voucherStyle);
              const IconComp = meta.icon;
              const primaryName =
                tx.partyName && tx.partyName !== 'عام' ? tx.partyName : tx.title;

              return (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => {
                    setConfirmDeleteId(null);
                    setSheetTx(tx);
                  }}
                  className="w-full text-right bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/80 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] hover:border-[#D4AF37]/60 px-4 py-3.5 flex items-center justify-between gap-3 transition-all active:scale-[0.99] cursor-pointer"
                >
                  {/* Right side: Icon + Name + Kind/Ref/Date */}
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div
                      className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${meta.iconBoxClass}`}
                    >
                      <IconComp className="w-5 h-5" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                        {primaryName}
                      </div>
                      <div className="flex items-center gap-2 mt-1 text-xs tabular-nums flex-wrap">
                        <span className={`font-bold ${meta.textClass}`}>
                          {meta.shortLabel}
                        </span>
                        {typeof tx.receiptNumber === 'number' && (
                          <span className="px-2 py-0.5 rounded-md bg-[#0C0A14] text-[#F5D061] text-[10px] font-extrabold">
                            وصل {String(tx.receiptNumber).padStart(4, '0')}
                          </span>
                        )}
                        <span className="font-semibold text-slate-500 dark:text-slate-400">
                          {displayVoucherRef(tx)}
                        </span>
                        <span className="text-slate-400 dark:text-slate-500">
                          {formatVoucherDateTime(tx.date, tx.createdAt)}
                        </span>
                      </div>
                      {tx.appliedInvoices && tx.appliedInvoices.length > 0 && (
                        <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                          {tx.appliedInvoices.map((app) => (
                            <span
                              key={`${tx.id}-app-${app.invoiceId}`}
                              className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold tabular-nums"
                            >
                              فاتورة #{app.invoiceNumber.replace(/^AF-/, '')} (
                              {formatNumber(app.amountIQD)})
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Left side: Amount (+ Remaining if receipt_remaining) */}
                  <div className="text-left shrink-0 space-y-0.5">
                    {tx.voucherStyle === 'receipt_remaining' ? (
                      tx.amountIQD > 0 ? (
                        <>
                          <div className={`text-sm sm:text-base font-extrabold tabular-nums ${meta.textClass}`}>
                            استلام: {formatNumber(tx.amountIQD)} د.ع
                          </div>
                          {typeof tx.remainingBalanceAfterIQD === 'number' && (
                            <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                              المتبقي: {formatNumber(tx.remainingBalanceAfterIQD)} د.ع
                            </div>
                          )}
                        </>
                      ) : (
                        <>
                          <div className={`text-sm sm:text-base font-extrabold tabular-nums ${meta.textClass}`}>
                            المتبقي: {formatNumber(tx.remainingBalanceAfterIQD ?? 0)} د.ع
                          </div>
                          <div className="text-[11px] font-bold text-slate-400 tabular-nums">
                            استلام: 0 د.ع
                          </div>
                        </>
                      )
                    ) : (
                      <div className={`text-base font-extrabold tabular-nums ${meta.textClass}`}>
                        {formatNumber(tx.amountIQD)} د.ع
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </main>

      {/* Floating Gold "+ سند جديد" Button */}
      <button
        type="button"
        onClick={() => setShowNewSheet(true)}
        className="no-print fixed bottom-6 left-4 sm:left-6 z-20 inline-flex items-center gap-2 px-5 py-3.5 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] font-extrabold text-sm shadow-lg shadow-[#D4AF37]/20 active:scale-[0.98] transition-all cursor-pointer"
      >
        <Plus className="w-5 h-5" />
        <span>سند جديد</span>
      </button>

      {/* ================= BOTTOM SHEET: إضافة سند جديد ================= */}
      {showNewSheet && (
        <div
          key="new-voucher-sheet"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4"
          onClick={() => setShowNewSheet(false)}
        >
          <div
            className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-t-[28px] sm:rounded-[28px] px-5 pt-3 pb-8 shadow-2xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-600 mx-auto" />

            <h3 className="text-xl font-extrabold text-slate-900 dark:text-white text-right">
              إضافة سند جديد
            </h3>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-700/80 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden bg-slate-50/40 dark:bg-slate-950/30">
              {/* 1. وصل استلام متبقي */}
              <button
                type="button"
                onClick={() => openCreateModal('receipt_remaining')}
                className="w-full px-4 py-4 flex items-center justify-between bg-[#D4AF37]/10 hover:bg-[#D4AF37]/20 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 text-right">
                  <BadgeCheck className="w-5 h-5 text-[#9A7214] dark:text-[#F5D061] shrink-0" />
                  <div>
                    <div className="text-base font-extrabold text-slate-900 dark:text-white">
                      وصل استلام متبقي
                    </div>
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      إصدار وصل استلام مع المبلغ المتبقي للطباعة الرسمية
                    </div>
                  </div>
                </div>
                <ChevronLeft className="w-5 h-5 text-[#9A7214] dark:text-[#F5D061] shrink-0" />
              </button>

              {/* 2. سند قبض */}
              <button
                type="button"
                onClick={() => openCreateModal('payment_in')}
                className="w-full px-4 py-4 flex items-center justify-between hover:bg-slate-100/70 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5">
                  <ArrowDown className="w-5 h-5 text-emerald-500 shrink-0" />
                  <span className="text-base font-bold text-slate-900 dark:text-white">
                    سند قبض
                  </span>
                </div>
                <ChevronLeft className="w-5 h-5 text-slate-400 shrink-0" />
              </button>

              {/* 3. سند دفع */}
              <button
                type="button"
                onClick={() => openCreateModal('payment_out')}
                className="w-full px-4 py-4 flex items-center justify-between hover:bg-slate-100/70 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5">
                  <ArrowUp className="w-5 h-5 text-amber-500 shrink-0" />
                  <span className="text-base font-bold text-slate-900 dark:text-white">
                    سند دفع
                  </span>
                </div>
                <ChevronLeft className="w-5 h-5 text-slate-400 shrink-0" />
              </button>

              {/* 4. سند صرف */}
              <button
                type="button"
                onClick={() => openCreateModal('expense')}
                className="w-full px-4 py-4 flex items-center justify-between hover:bg-slate-100/70 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5">
                  <ReceiptText className="w-5 h-5 text-rose-500 shrink-0" />
                  <span className="text-base font-bold text-slate-900 dark:text-white">
                    سند صرف
                  </span>
                </div>
                <ChevronLeft className="w-5 h-5 text-slate-400 shrink-0" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= VOUCHER DETAILS / PRINT / SHARE / DELETE SHEET ================= */}
      {sheetTx && (
        <div
          key={`tx-sheet-${sheetTx.id}`}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 p-0 sm:p-4"
          onClick={() => {
            setSheetTx(null);
            setConfirmDeleteId(null);
            setCopiedVoucherShare(false);
          }}
        >
          <div
            className="w-full max-w-lg bg-white dark:bg-[#1E1F25] rounded-t-[28px] sm:rounded-[28px] px-5 pt-3 pb-7 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-600 mx-auto" />

            {(() => {
              const meta = getKindMeta(sheetTx.kind, sheetTx.voucherStyle);
              const HeaderIcon = meta.icon;
              const matchedParty = sheetTx.partyId
                ? state.parties.find((p) => p.id === sheetTx.partyId) ?? null
                : null;
              const hasParty = Boolean(sheetTx.partyName && sheetTx.partyName !== 'عام');
              const organizerName =
                sheetTx.createdBy ||
                (sheetTx.kind !== 'sale_return' ? state.settings.organizerName : '');
              const noteContent =
                sheetTx.notes?.trim() ||
                (sheetTx.kind === 'sale_return' || sheetTx.kind === 'expense'
                  ? sheetTx.title
                  : '');

              return (
                <>
                  {/* Sheet Header */}
                  <div className="flex items-center gap-3.5 pb-3 border-b border-slate-200 dark:border-slate-700/70">
                    <div
                      className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${meta.iconBoxClass}`}
                    >
                      <HeaderIcon className="w-6 h-6" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-xl font-extrabold text-slate-900 dark:text-white leading-tight flex items-center gap-2 flex-wrap">
                        <span>{meta.fullLabel}</span>
                        {typeof sheetTx.receiptNumber === 'number' && (
                          <span className="px-2.5 py-0.5 rounded-xl bg-[#0C0A14] text-[#F5D061] text-xs font-extrabold tabular-nums">
                            وصل {String(sheetTx.receiptNumber).padStart(4, '0')}
                          </span>
                        )}
                      </h3>
                      <div className="text-sm font-semibold text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                        رقم السند: {displayVoucherRef(sheetTx)}
                      </div>
                    </div>
                  </div>

                  {/* Detail Key-Value Rows */}
                  <div className="space-y-4 py-1">
                    {/* 0. الحساب السابق */}
                    {typeof sheetTx.previousBalanceIQD === 'number' && (
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                          <ClipboardPen className="w-5 h-5" />
                          <span>الحساب السابق</span>
                        </div>
                        <div className="text-base font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                          {formatNumber(Math.abs(sheetTx.previousBalanceIQD))} د.ع
                          {sheetTx.previousBalanceIQD < 0 ? ' (له رصيد)' : ''}
                        </div>
                      </div>
                    )}

                    {/* 1. المبلغ المستلم / المدفوع */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                        <Banknote className="w-5 h-5" />
                        <span>
                          {sheetTx.kind === 'payment_in'
                            ? 'المبلغ المستلم'
                            : sheetTx.kind === 'payment_out'
                              ? 'المبلغ المدفوع'
                              : sheetTx.kind === 'expense'
                                ? 'المبلغ المصروف'
                                : 'المبلغ'}
                        </span>
                      </div>
                      <div className={`text-lg font-extrabold tabular-nums ${meta.textClass}`}>
                        {formatNumber(sheetTx.amountIQD)} د.ع
                      </div>
                    </div>

                    {/* 1b. مبلغ المتبقي */}
                    {typeof sheetTx.remainingBalanceAfterIQD === 'number' &&
                      (sheetTx.voucherStyle === 'receipt_remaining' ||
                        sheetTx.kind === 'payment_in' ||
                        sheetTx.kind === 'payment_out') && (
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                            <BadgeCheck className="w-5 h-5 text-[#D4AF37]" />
                            <span>
                              {sheetTx.voucherStyle === 'receipt_remaining'
                                ? 'مبلغ المتبقي'
                                : 'المتبقي بعد السند'}
                            </span>
                          </div>
                          <div className="text-lg font-extrabold tabular-nums text-[#9A7214] dark:text-[#F5D061]">
                            {formatNumber(sheetTx.remainingBalanceAfterIQD)} د.ع
                          </div>
                        </div>
                      )}

                    {/* 2. التاريخ */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                        <Calendar className="w-5 h-5" />
                        <span>التاريخ</span>
                      </div>
                      <div className="text-sm sm:text-base font-bold text-slate-900 dark:text-white tabular-nums">
                        {formatVoucherDateTime(sheetTx.date, sheetTx.createdAt)}
                      </div>
                    </div>

                    {/* 3. العميل / المورد + كشف الحساب */}
                    {hasParty && (
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                          <User className="w-5 h-5" />
                          <span>{meta.partyLabel}</span>
                        </div>
                        <div className="flex items-center gap-4 min-w-0 justify-end">
                          <span className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                            {sheetTx.partyName}
                          </span>
                          {matchedParty && (
                            <button
                              type="button"
                              onClick={() => {
                                setSheetTx(null);
                                if (onOpenPartyStatement) {
                                  onOpenPartyStatement(matchedParty.id);
                                } else {
                                  setStatementParty(matchedParty);
                                }
                              }}
                              className={`text-sm font-extrabold shrink-0 hover:underline cursor-pointer ${meta.textClass}`}
                            >
                              كشف الحساب
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* 3b. أستلم من السيد */}
                    {sheetTx.receivedFromName && sheetTx.receivedFromName !== sheetTx.partyName && (
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                          <User className="w-5 h-5" />
                          <span>أستلم من السيد</span>
                        </div>
                        <div className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                          {sheetTx.receivedFromName}
                        </div>
                      </div>
                    )}

                    {/* 4. المنظم */}
                    {organizerName && (
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                          <BadgeCheck className="w-5 h-5" />
                          <span>المنظم</span>
                        </div>
                        <div className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                          {organizerName}
                        </div>
                      </div>
                    )}

                    {/* 4b. الفواتير المسددة بهذا الوصل */}
                    {sheetTx.appliedInvoices && sheetTx.appliedInvoices.length > 0 && (
                      <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/25 p-3 space-y-1.5">
                        <div className="text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                          موزّع على الفواتير:
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {sheetTx.appliedInvoices.map((app) => (
                            <span
                              key={`sheet-app-${app.invoiceId}`}
                              className="px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 tabular-nums"
                            >
                              فاتورة #{app.invoiceNumber.replace(/^AF-/, '')} ·{' '}
                              {formatNumber(app.amountIQD)} د.ع
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 5. الملاحظات Box */}
                    {noteContent && (
                      <div className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/35 p-3.5 space-y-2">
                        <div className="flex items-center gap-2 text-sm font-semibold text-slate-500 dark:text-slate-400">
                          <ClipboardPen className="w-4 h-4" />
                          <span>الملاحظات</span>
                        </div>
                        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 leading-relaxed">
                          {noteContent}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Action Buttons */}
                  <div className="space-y-2.5 pt-1">
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          const target = sheetTx;
                          setSheetTx(null);
                          setPrintVoucherTx(target);
                        }}
                        className={`h-12 rounded-2xl font-extrabold text-base flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer ${meta.primaryBtnClass}`}
                      >
                        <Printer className="w-5 h-5" />
                        <span>طباعة</span>
                      </button>

                      <a
                        href={buildWhatsAppTextUrl(
                          matchedParty?.phone,
                          buildVoucherWhatsAppText({
                            businessName: state.settings.businessName,
                            businessPhone: state.settings.phone,
                            voucherNumber: displayVoucherRef(sheetTx),
                            receiptNumber: sheetTx.receiptNumber,
                            kindLabel: meta.fullLabel,
                            partyName: matchedParty?.name || sheetTx.partyName,
                            receivedFromName: sheetTx.receivedFromName,
                            date: sheetTx.date,
                            amountIQD: sheetTx.amountIQD,
                            amountLabel:
                              sheetTx.kind === 'payment_in'
                                ? 'المبلغ المستلم'
                                : sheetTx.kind === 'payment_out'
                                  ? 'المبلغ المدفوع'
                                  : sheetTx.kind === 'expense'
                                    ? 'المبلغ المصروف'
                                    : 'المبلغ',
                            previousBalanceIQD: sheetTx.previousBalanceIQD,
                            remainingAfterIQD:
                              typeof sheetTx.remainingBalanceAfterIQD === 'number'
                                ? sheetTx.remainingBalanceAfterIQD
                                : matchedParty
                                  ? Math.max(0, matchedParty.balanceIQD)
                                  : undefined,
                            title: sheetTx.title,
                            notes: sheetTx.notes,
                            currency,
                            usdToIqdRate: state.settings.usdToIqdRate,
                          })
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
                      >
                        <MessageCircle className="w-5 h-5" />
                        <span>واتساب</span>
                      </a>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleShareVoucher(sheetTx)}
                      className={`w-full h-12 rounded-2xl bg-white dark:bg-transparent border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/40 font-extrabold text-base flex items-center justify-center gap-2 transition-colors cursor-pointer ${meta.textClass}`}
                    >
                      {copiedVoucherShare ? (
                        <>
                          <Check className="w-5 h-5" />
                          <span>تم نسخ بيانات السند</span>
                        </>
                      ) : (
                        <>
                          <Share2 className="w-5 h-5" />
                          <span>مشاركة</span>
                        </>
                      )}
                    </button>

                    {confirmDeleteId === sheetTx.id ? (
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteTransaction(sheetTx.id);
                            setConfirmDeleteId(null);
                            setSheetTx(null);
                          }}
                          className="h-12 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-sm cursor-pointer"
                        >
                          تأكيد الحذف
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-sm cursor-pointer"
                        >
                          إلغاء
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(sheetTx.id)}
                        className="w-full h-12 rounded-2xl bg-white dark:bg-transparent border border-slate-200 dark:border-slate-700/80 hover:bg-rose-50/60 dark:hover:bg-rose-950/30 text-rose-500 font-extrabold text-base flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-5 h-5" />
                        <span>حذف</span>
                      </button>
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* Printable Voucher or Return */}
      {printVoucherTx && (
        matchedReturnForPrint ? (
          <PrintDocumentModal
            mode="return"
            salesReturn={matchedReturnForPrint}
            party={
              matchedReturnForPrint.partyId
                ? state.parties.find((p) => p.id === matchedReturnForPrint.partyId) ?? null
                : null
            }
            settings={state.settings}
            currency={currency}
            onClose={() => setPrintVoucherTx(null)}
          />
        ) : (
          <PrintDocumentModal
            mode="voucher"
            transaction={printVoucherTx}
            party={
              printVoucherTx.partyId
                ? state.parties.find((p) => p.id === printVoucherTx.partyId) ?? null
                : null
            }
            settings={state.settings}
            currency={currency}
            onClose={() => setPrintVoucherTx(null)}
          />
        )
      )}

      {/* Printable Customer/Supplier Account Statement from Voucher Sheet */}
      {statementParty && (
        <PrintDocumentModal
          mode="statement"
          party={statementParty}
          transactions={state.transactions.filter((t) => t.partyId === statementParty.id)}
          settings={state.settings}
          currency={currency}
          onClose={() => setStatementParty(null)}
        />
      )}
    </div>
  );
}
