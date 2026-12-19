import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowDownLeft,
  ArrowUp,
  ArrowUpRight,
  BellRing,
  BookOpen,
  CalendarClock,
  Camera,
  Check,
  ChevronRight,
  Clock,
  Crown,
  Download,
  Edit3,
  FilePlus2,
  FileSpreadsheet,
  MapPin,
  MessageCircle,
  MoreVertical,
  Phone,
  Printer,
  QrCode,
  ReceiptText,
  RefreshCw,
  Search,
  Share2,
  Tag,
  Trash2,
  TrendingUp,
  User,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react';
import type {
  AccountParty,
  AccountRole,
  CurrencyCode,
  InvoiceRecord,
  LedgerState,
  LedgerTransaction,
  VipNotebookRecord,
} from '../types/ledger';
import {
  addDaysIso,
  buildAccountStatementText,
  buildInstallmentAlertWhatsAppText,
  buildWhatsAppReminderUrl,
  buildWhatsAppTextUrl,
  downloadCsv,
  formatDateAr,
  formatMoney,
  formatNumber,
  todayIsoDate,
} from '../utils/formatters';
import { resizeImageFileToDataUrl } from '../utils/imageResize';
import { CustomerPortalModal } from './CustomerPortalModal';
import { MoneyText } from './MoneyText';
import { PrintDocumentModal } from './PrintDocumentModal';
import { VipNotebookModal } from './VipNotebookModal';

interface DebtsLedgerViewProps {
  state: LedgerState;
  currency: CurrencyCode;
  cloudSessionToken?: string | null;
  externalAddOpen?: boolean;
  onCloseExternalAdd?: () => void;
  preselectedPaymentParty?: AccountParty | null;
  onClearPreselectedPayment?: () => void;
  onBackToHome?: () => void;
  onAddParty: (input: {
    name: string;
    phone: string;
    cityOrArea: string;
    role: AccountRole;
    initialBalanceIQD: number;
    creditLimitIQD?: number;
    notes?: string;
    isVip?: boolean;
    photoDataUrl?: string;
  }) => AccountParty;
  onUpdateParty: (
    id: string,
    patch: Partial<Omit<AccountParty, 'id' | 'createdAt'>>
  ) => void;
  onDeleteParty: (id: string) => void;
  onRecordEntry: (input: {
    partyId: string;
    kind: 'payment_in' | 'payment_out' | 'debt_add' | 'credit_add';
    amountIQD: number;
    title: string;
    notes?: string;
    date: string;
    targetInvoiceId?: string | 'auto' | 'none';
  }) => LedgerTransaction | null;
  onPayInstallment?: (input: {
    invoiceId: string;
    installmentId?: string;
    amountIQD: number;
    date?: string;
  }) => LedgerTransaction | null;
  onCreateInvoiceForParty?: (partyId: string) => void;
  preselectedStatementPartyId?: string | null;
  onClearPreselectedStatementParty?: () => void;
  initialFilterMode?: 'all' | 'alerts';
  onClearInitialFilterMode?: () => void;
}

type SortOption = 'name' | 'debt' | 'invoices';

function formatRelativeLastActivity(isoDate: string): string {
  if (!isoDate) return 'اليوم';
  const todayParts = todayIsoDate().split('-').map(Number);
  const dateParts = isoDate.slice(0, 10).split('-').map(Number);
  if (
    todayParts.length !== 3 ||
    dateParts.length !== 3 ||
    dateParts.some((n) => !Number.isFinite(n))
  ) {
    return formatDateAr(isoDate);
  }
  const todayUtc = Date.UTC(todayParts[0], todayParts[1] - 1, todayParts[2]);
  const targetUtc = Date.UTC(dateParts[0], dateParts[1] - 1, dateParts[2]);
  const diffDays = Math.round((todayUtc - targetUtc) / (24 * 60 * 60 * 1000));

  if (diffDays <= 0) return 'اليوم';
  if (diffDays === 1) return 'أمس';
  if (diffDays === 2) return 'منذ يومين';
  if (diffDays >= 3 && diffDays <= 10) return `منذ ${diffDays} أيام`;
  return `منذ ${diffDays} يوماً`;
}

export function DebtsLedgerView({
  state,
  currency,
  cloudSessionToken = null,
  externalAddOpen,
  onCloseExternalAdd,
  preselectedPaymentParty,
  onClearPreselectedPayment,
  onBackToHome,
  onAddParty,
  onUpdateParty,
  onDeleteParty,
  onRecordEntry,
  onPayInstallment,
  onCreateInvoiceForParty,
  preselectedStatementPartyId,
  onClearPreselectedStatementParty,
  initialFilterMode,
  onClearInitialFilterMode,
}: DebtsLedgerViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('name');
  const [listFilter, setListFilter] = useState<'all' | 'vip' | 'alerts'>(
    initialFilterMode === 'alerts' ? 'alerts' : 'all'
  );
  const vipOnly = listFilter === 'vip';

  // Modals & sheets state
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingParty, setEditingParty] = useState<AccountParty | null>(null);
  const [menuParty, setMenuParty] = useState<AccountParty | null>(null);
  const [confirmMenuDelete, setConfirmMenuDelete] = useState(false);

  const [entryModal, setEntryModal] = useState<{
    party: AccountParty;
    mode: 'payment' | 'debt';
  } | null>(null);
  const [statementPartyId, setStatementPartyId] = useState<string | null>(null);
  const [statementFilter, setStatementFilter] = useState<'all' | 'invoices' | 'vouchers'>('all');
  const [refreshSpinning, setRefreshSpinning] = useState(false);
  const [printStatementParty, setPrintStatementParty] = useState<AccountParty | null>(null);
  const [printInvoiceRecord, setPrintInvoiceRecord] = useState<InvoiceRecord | null>(null);
  const [printVoucherData, setPrintVoucherData] = useState<{
    tx: LedgerTransaction;
    party?: AccountParty | null;
  } | null>(null);
  const [activeVipNotebook, setActiveVipNotebook] = useState<VipNotebookRecord | null>(null);
  const [portalParty, setPortalParty] = useState<AccountParty | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedStatement, setCopiedStatement] = useState(false);

  const hasActiveSubscription = Boolean(
    state.settings.cloudAccount &&
      new Date(state.settings.cloudAccount.expiresAt).getTime() >= Date.now()
  );

  const isPartyFormOpen = showAddModal || Boolean(externalAddOpen) || Boolean(editingParty);
  const activeEntryModal =
    entryModal ??
    (preselectedPaymentParty ? { party: preselectedPaymentParty, mode: 'payment' as const } : null);

  // Add / Edit customer form state (matching IMG_5566: Name*, Phone, Address, VIP, Photo)
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newCity, setNewCity] = useState('');
  const [newIsVip, setNewIsVip] = useState(false);
  const [newPhotoDataUrl, setNewPhotoDataUrl] = useState<string | undefined>(undefined);
  const [editingSpecialPrices, setEditingSpecialPrices] = useState<Record<string, number>>({});

  useEffect(() => {
    if (initialFilterMode === 'alerts') {
      setListFilter('alerts');
      onClearInitialFilterMode?.();
    }
  }, [initialFilterMode, onClearInitialFilterMode]);

  useEffect(() => {
    if (preselectedStatementPartyId) {
      const target = state.parties.find((p) => p.id === preselectedStatementPartyId);
      if (target) {
        setStatementPartyId(target.id);
      }
      onClearPreselectedStatementParty?.();
    }
  }, [preselectedStatementPartyId, state.parties, onClearPreselectedStatementParty]);

  // Entry form
  const [entryAmount, setEntryAmount] = useState('');
  const [entryCurrency, setEntryCurrency] = useState<CurrencyCode>(currency);
  const [entryTitle, setEntryTitle] = useState('');
  const [entryDate, setEntryDate] = useState(todayIsoDate());
  const [entryNotes, setEntryNotes] = useState('');
  const [entryTargetInvoiceId, setEntryTargetInvoiceId] = useState<string>('auto');

  useEffect(() => {
    if (preselectedPaymentParty) {
      setEntryAmount('');
      setEntryCurrency(currency);
      setEntryDate(todayIsoDate());
      setEntryNotes('');
      setEntryTargetInvoiceId('auto');
      setEntryTitle(
        preselectedPaymentParty.role === 'customer' ? 'قبض دفعة من الحساب' : 'تسديد دفعة للمورد'
      );
    }
  }, [preselectedPaymentParty, currency]);

  const statementParty = useMemo(
    () => (statementPartyId ? state.parties.find((p) => p.id === statementPartyId) ?? null : null),
    [statementPartyId, state.parties]
  );

  // Invoice & voucher counts per customer
  const partyStatsMap = useMemo(() => {
    const map = new Map<string, { invoiceCount: number; voucherCount: number }>();
    for (const inv of state.invoices) {
      if (!inv.partyId || inv.type === 'quote') continue;
      const cur = map.get(inv.partyId) ?? { invoiceCount: 0, voucherCount: 0 };
      cur.invoiceCount += 1;
      map.set(inv.partyId, cur);
    }
    for (const tx of state.transactions) {
      if (!tx.partyId) continue;
      if (
        tx.kind === 'payment_in' ||
        tx.kind === 'payment_out' ||
        tx.kind === 'debt_add' ||
        tx.kind === 'credit_add'
      ) {
        const cur = map.get(tx.partyId) ?? { invoiceCount: 0, voucherCount: 0 };
        cur.voucherCount += 1;
        map.set(tx.partyId, cur);
      }
    }
    return map;
  }, [state.invoices, state.transactions]);

  const allCustomers = useMemo(
    () => state.parties.filter((p) => p.role === 'customer'),
    [state.parties]
  );

  const vipCustomersCount = useMemo(
    () => allCustomers.filter((p) => p.isVip).length,
    [allCustomers]
  );

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = allCustomers.filter((p) => {
      if (vipOnly && !p.isVip) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.phone.toLowerCase().includes(q) ||
        p.cityOrArea.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'debt') {
        if (b.balanceIQD !== a.balanceIQD) return b.balanceIQD - a.balanceIQD;
        return a.name.localeCompare(b.name, 'ar');
      }
      if (sortBy === 'invoices') {
        const aInv = partyStatsMap.get(a.id)?.invoiceCount ?? 0;
        const bInv = partyStatsMap.get(b.id)?.invoiceCount ?? 0;
        if (bInv !== aInv) return bInv - aInv;
        if (b.balanceIQD !== a.balanceIQD) return b.balanceIQD - a.balanceIQD;
        return a.name.localeCompare(b.name, 'ar');
      }
      return a.name.localeCompare(b.name, 'ar');
    });
  }, [allCustomers, searchQuery, sortBy, vipOnly, partyStatsMap]);

  const dueInstallmentAlerts = useMemo(() => {
    const today = todayIsoDate();
    const upcomingLimit = addDaysIso(today, 3);
    const partyById = new Map(state.parties.map((p) => [p.id, p]));
    const todayMs = new Date(`${today}T00:00:00`).getTime();

    const items: Array<{
      key: string;
      invoice: InvoiceRecord;
      installmentId?: string;
      party: AccountParty | null;
      dueDate: string;
      amountRemainingIQD: number;
      isOverdue: boolean;
      diffDays: number;
    }> = [];

    for (const inv of state.invoices) {
      if (inv.type === 'quote' || inv.remainingIQD <= 0) continue;
      const party = inv.partyId ? partyById.get(inv.partyId) ?? null : null;

      if (inv.installments && inv.installments.length > 0) {
        for (const inst of inv.installments) {
          if (inst.status === 'paid' || inst.dueDate > upcomingLimit) continue;
          const remaining = Math.max(0, inst.amountIQD - inst.paidIQD);
          if (remaining <= 0) continue;
          const dueMs = new Date(`${inst.dueDate}T00:00:00`).getTime();
          const diffDays = Number.isFinite(dueMs)
            ? Math.round((dueMs - todayMs) / (24 * 60 * 60 * 1000))
            : 0;
          items.push({
            key: `${inv.id}-${inst.id}`,
            invoice: inv,
            installmentId: inst.id,
            party,
            dueDate: inst.dueDate,
            amountRemainingIQD: remaining,
            isOverdue: inst.dueDate <= today,
            diffDays,
          });
        }
      } else if (inv.dueDate && inv.dueDate <= upcomingLimit) {
        const dueMs = new Date(`${inv.dueDate}T00:00:00`).getTime();
        const diffDays = Number.isFinite(dueMs)
          ? Math.round((dueMs - todayMs) / (24 * 60 * 60 * 1000))
          : 0;
        items.push({
          key: `${inv.id}-due`,
          invoice: inv,
          installmentId: undefined,
          party,
          dueDate: inv.dueDate,
          amountRemainingIQD: inv.remainingIQD,
          isOverdue: inv.dueDate <= today,
          diffDays,
        });
      }
    }

    const q = searchQuery.trim().toLowerCase();
    return items
      .filter((item) => {
        if (!q) return true;
        return (
          item.invoice.partyName.toLowerCase().includes(q) ||
          item.invoice.invoiceNumber.toLowerCase().includes(q) ||
          (item.party?.phone ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [state.invoices, state.parties, searchQuery]);

  const openVipNotebookForParty = (party: AccountParty) => {
    const existing = state.settings.vipNotebooks?.find((n) => n.partyId === party.id);
    if (existing) {
      setActiveVipNotebook(existing);
      return;
    }
    const created: VipNotebookRecord = {
      id: `vipnb-${party.id}`,
      title: `دفتر VIP — ${party.name}`,
      partyId: party.id,
      partyName: party.name,
      totalPages: 60,
      templateId: 'vip-gold',
      notebookNumber: party.vipNotebookNumber || `VIP-${String(party.id).slice(-4).toUpperCase()}`,
      createdAt: new Date().toISOString(),
    };
    setActiveVipNotebook(created);
  };

  const getPartyTransactions = (partyId: string): LedgerTransaction[] => {
    return state.transactions.filter((t) => t.partyId === partyId);
  };

  // Chronological invoices & vouchers for the full-screen Account Statement (IMG_5571)
  const statementDetails = useMemo(() => {
    if (!statementParty) {
      return {
        invoices: [] as InvoiceRecord[],
        vouchers: [] as LedgerTransaction[],
        totalInvoicesIQD: 0,
        totalReceiptsIQD: 0,
        timeline: [] as Array<
          | { type: 'invoice'; sortKey: string; invoice: InvoiceRecord }
          | { type: 'voucher'; sortKey: string; tx: LedgerTransaction }
        >,
      };
    }

    const invoices = state.invoices
      .filter((inv) => inv.partyId === statementParty.id && inv.type !== 'quote')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const vouchers = state.transactions
      .filter(
        (t) =>
          t.partyId === statementParty.id &&
          t.kind !== 'sale_invoice' &&
          t.kind !== 'purchase_invoice'
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const totalInvoicesIQD = invoices.reduce((sum, inv) => sum + inv.totalIQD, 0);
    const totalReceiptsIQD = vouchers
      .filter((tx) => tx.kind === 'payment_in' || tx.kind === 'credit_add')
      .reduce((sum, tx) => sum + tx.amountIQD, 0);

    const combined: Array<
      | { type: 'invoice'; sortKey: string; invoice: InvoiceRecord }
      | { type: 'voucher'; sortKey: string; tx: LedgerTransaction }
    > = [
      ...invoices.map((invoice) => ({
        type: 'invoice' as const,
        sortKey: invoice.createdAt || invoice.date,
        invoice,
      })),
      ...vouchers.map((tx) => ({
        type: 'voucher' as const,
        sortKey: tx.createdAt || tx.date,
        tx,
      })),
    ].sort((a, b) => b.sortKey.localeCompare(a.sortKey));

    return {
      invoices,
      vouchers,
      totalInvoicesIQD,
      totalReceiptsIQD,
      timeline: combined,
    };
  }, [statementParty, state.invoices, state.transactions]);

  const openAddCustomerModal = () => {
    setEditingParty(null);
    setNewName('');
    setNewPhone('');
    setNewCity('');
    setNewIsVip(listFilter === 'vip');
    setNewPhotoDataUrl(undefined);
    setEditingSpecialPrices({});
    setShowAddModal(true);
  };

  const openEditModal = (party: AccountParty) => {
    setMenuParty(null);
    setConfirmMenuDelete(false);
    setEditingParty(party);
    setNewName(party.name);
    setNewPhone(party.phone);
    setNewCity(party.cityOrArea === 'غير محدد' ? '' : party.cityOrArea);
    setNewIsVip(Boolean(party.isVip));
    setNewPhotoDataUrl(party.photoDataUrl);
    setEditingSpecialPrices(
      party.specialPricesByProduct ? { ...party.specialPricesByProduct } : {}
    );
  };

  const closePartyModal = () => {
    setShowAddModal(false);
    setEditingParty(null);
    onCloseExternalAdd?.();
    setNewName('');
    setNewPhone('');
    setNewCity('');
    setNewIsVip(false);
    setNewPhotoDataUrl(undefined);
    setEditingSpecialPrices({});
  };

  const handleSaveParty = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;

    if (editingParty) {
      onUpdateParty(editingParty.id, {
        name: newName.trim(),
        phone: newPhone.trim(),
        cityOrArea: newCity.trim(),
        isVip: newIsVip,
        vipTier: newIsVip ? editingParty.vipTier || 'VIP ذهبي' : undefined,
        photoDataUrl: newPhotoDataUrl,
        specialPricesByProduct:
          Object.keys(editingSpecialPrices).length > 0 ? editingSpecialPrices : undefined,
      });
      closePartyModal();
      return;
    }

    onAddParty({
      name: newName.trim(),
      phone: newPhone.trim(),
      cityOrArea: newCity.trim(),
      role: 'customer',
      initialBalanceIQD: 0,
      isVip: newIsVip,
      photoDataUrl: newPhotoDataUrl,
    });
    closePartyModal();
  };

  const openEntryModal = (party: AccountParty, mode: 'payment' | 'debt') => {
    setMenuParty(null);
    setConfirmMenuDelete(false);
    setEntryModal({ party, mode });
    setEntryAmount('');
    setEntryCurrency(currency);
    setEntryDate(todayIsoDate());
    setEntryNotes('');
    setEntryTargetInvoiceId('auto');
    setEntryTitle(
      mode === 'payment'
        ? party.role === 'customer'
          ? 'قبض دفعة من الحساب'
          : 'تسديد دفعة للمورد'
        : party.role === 'customer'
          ? 'إضافة دين على الحساب'
          : 'إضافة مستحقات للمورد'
    );
  };

  const closeEntryModal = () => {
    setEntryModal(null);
    onClearPreselectedPayment?.();
  };

  const submitEntry = (printAfter: boolean) => {
    if (!activeEntryModal) return;
    const raw = Number(entryAmount);
    if (!Number.isFinite(raw) || raw <= 0) return;
    const amountIQD =
      entryCurrency === 'USD' ? Math.round(raw * state.settings.usdToIqdRate) : Math.round(raw);

    const kind =
      activeEntryModal.mode === 'payment'
        ? activeEntryModal.party.role === 'customer'
          ? 'payment_in'
          : 'payment_out'
        : 'debt_add';

    const createdTx = onRecordEntry({
      partyId: activeEntryModal.party.id,
      kind,
      amountIQD,
      title:
        entryTitle.trim() ||
        (activeEntryModal.mode === 'payment' ? 'دفعة مالية' : 'قيد دين مباشر'),
      notes: entryNotes,
      date: entryDate,
      targetInvoiceId: kind === 'payment_in' ? entryTargetInvoiceId : 'none',
    });

    const targetPartyId = activeEntryModal.party.id;
    closeEntryModal();

    if (printAfter && createdTx) {
      const updatedParty = state.parties.find((p) => p.id === targetPartyId);
      const balanceDelta = kind === 'debt_add' ? amountIQD : -amountIQD;
      setPrintVoucherData({
        tx: createdTx,
        party: updatedParty
          ? { ...updatedParty, balanceIQD: updatedParty.balanceIQD + balanceDelta }
          : null,
      });
    }
  };

  const handleShareStatement = async (party: AccountParty) => {
    const txs = getPartyTransactions(party.id);
    const text = buildAccountStatementText(party, state.settings, currency, 10, txs);
    if (navigator.share) {
      try {
        await navigator.share({ title: `كشف حساب: ${party.name}`, text });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopiedStatement(true);
      window.setTimeout(() => setCopiedStatement(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleExportStatementCsv = (party: AccountParty) => {
    const txs = [...getPartyTransactions(party.id)].sort((a, b) =>
      (a.createdAt || a.date).localeCompare(b.createdAt || b.date)
    );
    const signedDelta = (tx: LedgerTransaction) => {
      if (party.role === 'customer') {
        if (tx.kind === 'sale_invoice' || tx.kind === 'debt_add') return tx.amountIQD;
        if (
          tx.kind === 'payment_in' ||
          tx.kind === 'credit_add' ||
          tx.kind === 'sale_return'
        ) {
          return -tx.amountIQD;
        }
        return 0;
      }
      if (tx.kind === 'purchase_invoice' || tx.kind === 'debt_add') return tx.amountIQD;
      if (tx.kind === 'payment_out' || tx.kind === 'credit_add') return -tx.amountIQD;
      return 0;
    };
    const totalDelta = txs.reduce((sum, tx) => sum + signedDelta(tx), 0);
    let running = party.balanceIQD - totalDelta;

    const kindLabelMap: Record<LedgerTransaction['kind'], string> = {
      sale_invoice: 'فاتورة مبيعات',
      purchase_invoice: 'فاتورة مشتريات',
      sale_return: 'إرجاع مبيعات',
      payment_in: 'سند قبض',
      payment_out: 'سند دفع',
      debt_add: 'إضافة دين',
      credit_add: 'خصم / تنزيل',
      expense: 'مصروف',
    };

    const headers = ['التاريخ', 'نوع الحركة', 'البيان / المرجع', 'عليه (مدين)', 'له (دائن)', 'الرصيد التراكمي'];
    const rows: (string | number)[][] = [];
    if (running !== 0) {
      rows.push([
        party.createdAt.slice(0, 10),
        'رصيد افتتاحي',
        'رصيد أول المدة',
        running > 0 ? running : 0,
        running < 0 ? Math.abs(running) : 0,
        running,
      ]);
    }
    for (const tx of txs) {
      const delta = signedDelta(tx);
      running += delta;
      rows.push([
        tx.date,
        kindLabelMap[tx.kind] ?? tx.kind,
        tx.notes ? `${tx.title} — ${tx.notes}` : tx.title,
        delta > 0 ? delta : 0,
        delta < 0 ? Math.abs(delta) : 0,
        running,
      ]);
    }
    downloadCsv(`كشف-حساب-${party.name}-${todayIsoDate()}.csv`, headers, rows);
  };

  const formatCardDateTime = (dateStr: string, createdAt?: string) => {
    const d = (dateStr || '').replace(/-/g, '/');
    if (!createdAt) return d;
    const dt = new Date(createdAt);
    if (Number.isNaN(dt.getTime())) return d;
    let hours = dt.getHours();
    const minutes = String(dt.getMinutes()).padStart(2, '0');
    const period = hours >= 12 ? 'م' : 'ص';
    hours = hours % 12 || 12;
    return `${d} · ${String(hours).padStart(2, '0')}:${minutes} ${period}`;
  };

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-[#F6F4FA] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col"
    >
      {statementParty ? (
        /* ================= FULL-SCREEN CUSTOMER ACCOUNT STATEMENT ================= */
        <>
          <header className="no-print sticky top-0 z-30 h-16 bg-white/95 dark:bg-slate-950/95 backdrop-blur border-b border-slate-200/75 dark:border-slate-800 px-4">
            <div className="max-w-lg mx-auto h-full flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setStatementPartyId(null);
                  setStatementFilter('all');
                  setConfirmDeleteId(null);
                }}
                className="p-2 -mr-2 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                aria-label="رجوع"
              >
                <ChevronRight className="w-6 h-6" />
              </button>

              <h1 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                كشف حساب
              </h1>

              <div className="flex items-center gap-1">
                <a
                  href={buildWhatsAppTextUrl(
                    statementParty.phone,
                    buildAccountStatementText(
                      statementParty,
                      state.settings,
                      currency,
                      10,
                      getPartyTransactions(statementParty.id)
                    )
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-2 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 rounded-xl transition-colors"
                  aria-label="إرسال عبر واتساب"
                  title="إرسال كشف الحساب عبر واتساب"
                >
                  <MessageCircle className="w-5 h-5" />
                </a>
                <button
                  type="button"
                  onClick={() => handleExportStatementCsv(statementParty)}
                  className="p-2 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                  aria-label="تصدير Excel CSV"
                  title="تصدير كشف الحساب CSV"
                >
                  <Download className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStatementFilter('all');
                    setRefreshSpinning(true);
                    window.setTimeout(() => setRefreshSpinning(false), 450);
                  }}
                  className="p-2 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                  aria-label="تحديث"
                  title="تحديث"
                >
                  <RefreshCw className={`w-5 h-5 ${refreshSpinning ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => handleShareStatement(statementParty)}
                  className="p-2 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                  aria-label="مشاركة"
                  title="مشاركة / نسخ"
                >
                  {copiedStatement ? (
                    <Check className="w-5 h-5 text-emerald-500" />
                  ) : (
                    <Share2 className="w-5 h-5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setPortalParty(statementParty)}
                  className="p-2 text-[#9A7214] dark:text-[#F5D061] hover:bg-amber-50 dark:hover:bg-amber-950/30 rounded-xl transition-colors cursor-pointer"
                  aria-label="بوابة الزبون المباشرة QR"
                  title="بوابة الزبون المباشرة (رابط سري QR)"
                >
                  <QrCode className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setPrintStatementParty(statementParty)}
                  className="p-2 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                  aria-label="طباعة الكشف"
                  title="طباعة الكشف"
                >
                  <Printer className="w-5 h-5" />
                </button>
              </div>
            </div>
          </header>

          <main className="flex-1 w-full max-w-lg mx-auto px-4 pt-3 pb-16 space-y-3.5">
            {/* Party Name Card */}
            <div className="rounded-[20px] border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C0A14] px-4 py-4">
              <div className="flex items-center justify-between gap-2">
                <div className="text-lg font-extrabold text-slate-900 dark:text-white truncate">
                  {statementParty.name}
                </div>
                {statementParty.isVip && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#0C0A14] text-[#F5D061] border border-[#D4AF37]/50 text-[11px] font-extrabold shrink-0">
                    <Crown className="w-3 h-3" />
                    <span>{statementParty.vipTier || 'عميل VIP'}</span>
                  </span>
                )}
              </div>
              {(statementParty.phone ||
                (statementParty.cityOrArea && statementParty.cityOrArea !== 'غير محدد')) && (
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums flex items-center gap-3 flex-wrap">
                  {statementParty.phone && <span>{statementParty.phone}</span>}
                  {statementParty.cityOrArea && statementParty.cityOrArea !== 'غير محدد' && (
                    <span>{statementParty.cityOrArea}</span>
                  )}
                </div>
              )}
            </div>

            {/* Action Buttons: سند قبض + سند دفع / فاتورة جديدة / دفتر VIP 60 ورقة */}
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => openEntryModal(statementParty, 'payment')}
                  className="h-12 rounded-[18px] border border-slate-200 dark:border-slate-800 hover:border-[#D4AF37]/60 bg-white dark:bg-[#0C0A14] hover:bg-slate-50 dark:hover:bg-[#1E2028] text-slate-800 dark:text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <ArrowDown className="w-4 h-4 text-[#9A7214] dark:text-[#F5D061]" />
                  <span>سند قبض</span>
                </button>

                <button
                  type="button"
                  onClick={() => openEntryModal(statementParty, 'debt')}
                  className="h-12 rounded-[18px] border border-slate-200 dark:border-slate-800 hover:border-[#D4AF37]/60 bg-white dark:bg-[#0C0A14] hover:bg-slate-50 dark:hover:bg-[#1E2028] text-slate-800 dark:text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <ArrowUp className="w-4 h-4 text-[#9A7214] dark:text-[#F5D061]" />
                  <span>سند دفع</span>
                </button>
              </div>

              {onCreateInvoiceForParty && (
                <button
                  type="button"
                  onClick={() => {
                    const id = statementParty.id;
                    setStatementPartyId(null);
                    onCreateInvoiceForParty(id);
                  }}
                  className="w-full h-12 rounded-[18px] border border-[#D4AF37]/50 bg-[#0C0A14] hover:bg-[#140E24] text-[#F5D061] font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <FilePlus2 className="w-4 h-4" />
                  <span>فاتورة جديدة</span>
                </button>
              )}

              {statementParty.isVip && (
                <button
                  type="button"
                  onClick={() => openVipNotebookForParty(statementParty)}
                  className="w-full h-11 rounded-[18px] bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
                >
                  <BookOpen className="w-4 h-4" />
                  <span>فتح دفتر VIP الكامل (60 ورقة)</span>
                </button>
              )}
            </div>

            {/* Summary Debt & Stats Card */}
            <section className="rounded-[24px] border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C0A14] p-5 space-y-4">
              <div className="space-y-1.5">
                <div
                  className={`text-sm font-bold ${
                    statementParty.balanceIQD > 0
                      ? 'text-rose-500'
                      : statementParty.balanceIQD < 0
                        ? 'text-emerald-500'
                        : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {statementParty.balanceIQD > 0
                    ? 'الدين'
                    : statementParty.balanceIQD < 0
                      ? 'له رصيد'
                      : 'الرصيد (خالص)'}
                </div>
                <div
                  className={`text-3xl font-extrabold tabular-nums text-left ${
                    statementParty.balanceIQD > 0
                      ? 'text-rose-500'
                      : statementParty.balanceIQD < 0
                        ? 'text-emerald-500'
                        : 'text-slate-800 dark:text-white'
                  }`}
                >
                  <MoneyText
                    amountIQD={Math.abs(statementParty.balanceIQD)}
                    currency={currency}
                    usdToIqdRate={state.settings.usdToIqdRate}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 divide-x divide-x-reverse divide-slate-200 dark:divide-slate-800 text-center pt-1">
                <div className="px-2 space-y-1">
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    الفواتير
                  </div>
                  <div className="text-lg font-extrabold text-slate-900 dark:text-white tabular-nums">
                    {statementDetails.invoices.length}
                  </div>
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                    {formatNumber(statementDetails.totalInvoicesIQD)} د.ع
                  </div>
                </div>

                <div className="px-2 space-y-1">
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    السندات
                  </div>
                  <div className="text-lg font-extrabold text-slate-900 dark:text-white tabular-nums">
                    {statementDetails.vouchers.length}
                  </div>
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                    {formatNumber(statementDetails.totalReceiptsIQD)} قبض
                  </div>
                </div>
              </div>
            </section>

            {/* Segmented Filter Pill Group (الكل | الفواتير | السندات) */}
            <div className="flex justify-start">
              <div className="inline-flex items-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C0A14] overflow-hidden divide-x divide-x-reverse divide-slate-200 dark:divide-slate-800">
                {(
                  [
                    { id: 'all', label: 'الكل' },
                    { id: 'invoices', label: 'الفواتير' },
                    { id: 'vouchers', label: 'السندات' },
                  ] as const
                ).map((tab) => {
                  const active = statementFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setStatementFilter(tab.id)}
                      className={`px-4 py-2 text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408]'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      {active && <Check className="w-3.5 h-3.5" />}
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Activity Timeline Cards */}
            {(() => {
              const items = statementDetails.timeline.filter((item) => {
                if (statementFilter === 'invoices') return item.type === 'invoice';
                if (statementFilter === 'vouchers') return item.type === 'voucher';
                return true;
              });

              if (items.length === 0) {
                return (
                  <div className="rounded-[20px] border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C0A14] p-8 text-center text-xs font-bold text-slate-500 dark:text-slate-400">
                    لا توجد حركات مطابقة لهذا الحساب بعد.
                  </div>
                );
              }

              return (
                <div className="space-y-3">
                  {items.map((item) => {
                    if (item.type === 'invoice') {
                      const inv = item.invoice;
                      const isUnpaid = inv.remainingIQD >= inv.totalIQD && inv.remainingIQD > 0;
                      const isPartial = inv.paidIQD > 0 && inv.remainingIQD > 0;
                      const statusLabel = isUnpaid ? 'دين' : isPartial ? 'جزئي' : 'نقد';
                      const statusClass = isUnpaid
                        ? 'bg-rose-500/15 text-rose-500'
                        : isPartial
                          ? 'bg-amber-500/15 text-amber-500'
                          : 'bg-emerald-500/15 text-emerald-500';

                      return (
                        <button
                          key={`stmt-inv-${inv.id}`}
                          type="button"
                          onClick={() => setPrintInvoiceRecord(inv)}
                          className="w-full text-right rounded-[20px] border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C0A14] hover:border-[#D4AF37]/60 p-4 space-y-2.5 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-base font-extrabold text-slate-900 dark:text-white tabular-nums">
                              فاتورة #{inv.invoiceNumber.replace(/^AF-/, '')}
                            </span>
                            <span className="text-base font-extrabold text-slate-900 dark:text-white tabular-nums">
                              {formatNumber(inv.totalIQD)} د.ع
                            </span>
                          </div>

                          <div className="flex items-center gap-2.5 flex-wrap">
                            <span
                              className={`px-3 py-0.5 rounded-full text-xs font-bold ${statusClass}`}
                            >
                              {statusLabel}
                            </span>
                            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                              {formatCardDateTime(inv.date, inv.createdAt)}
                            </span>
                          </div>

                          <div className="border-t border-slate-100 dark:border-slate-800 pt-2.5 flex items-center justify-between text-xs font-bold tabular-nums">
                            <span className="text-slate-500 dark:text-slate-400">
                              الواصل {formatNumber(inv.paidIQD)} د.ع
                            </span>
                            <span
                              className={
                                inv.remainingIQD > 0 ? 'text-rose-500' : 'text-emerald-500'
                              }
                            >
                              الباقي {formatNumber(inv.remainingIQD)} د.ع
                            </span>
                          </div>
                        </button>
                      );
                    }

                    const tx = item.tx;
                    const isReceipt = tx.kind === 'payment_in' || tx.kind === 'credit_add';
                    const isReturn = tx.kind === 'sale_return';
                    const badgeLabel = isReceipt
                      ? 'قبض'
                      : isReturn
                        ? 'مرتجع'
                        : tx.kind === 'payment_out'
                          ? 'دفع'
                          : 'دين';
                    const badgeClass = isReceipt
                      ? 'bg-emerald-500/15 text-emerald-500'
                      : isReturn
                        ? 'bg-[#D4AF37]/15 text-[#9A7214] dark:text-[#F5D061]'
                        : tx.kind === 'payment_out'
                          ? 'bg-amber-500/15 text-amber-500'
                          : 'bg-rose-500/15 text-rose-500';
                    const amountClass = isReceipt
                      ? 'text-emerald-500'
                      : isReturn
                        ? 'text-[#9A7214] dark:text-[#F5D061]'
                        : 'text-rose-500';
                    const refLabel = tx.voucherNumber
                      ? `#${tx.voucherNumber.replace(/^V-/, '')}`
                      : `#${tx.id.slice(-4).toUpperCase()}`;

                    return (
                      <button
                        key={`stmt-tx-${tx.id}`}
                        type="button"
                        onClick={() => setPrintVoucherData({ tx, party: statementParty })}
                        className="w-full text-right rounded-[20px] border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C0A14] hover:border-[#D4AF37]/60 p-4 space-y-2 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-base font-extrabold text-slate-900 dark:text-white tabular-nums">
                            {isReceipt
                              ? 'سند قبض'
                              : isReturn
                                ? 'سند إرجاع بيع'
                                : tx.kind === 'payment_out'
                                  ? 'سند دفع'
                                  : 'قيد حساب'}{' '}
                            {refLabel}
                          </span>
                          <span className={`text-base font-extrabold tabular-nums ${amountClass}`}>
                            {formatNumber(tx.amountIQD)} د.ع
                          </span>
                        </div>

                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span
                            className={`px-3 py-0.5 rounded-full text-xs font-bold ${badgeClass}`}
                          >
                            {badgeLabel}
                          </span>
                          {typeof tx.receiptNumber === 'number' && (
                            <span className="px-2.5 py-0.5 rounded-full bg-[#0C0A14] text-[#F5D061] text-[11px] font-extrabold tabular-nums">
                              وصل {tx.receiptNumber}
                            </span>
                          )}
                          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                            {formatCardDateTime(tx.date, tx.createdAt)}
                          </span>
                        </div>

                        {tx.appliedInvoices && tx.appliedInvoices.length > 0 && (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {tx.appliedInvoices.map((app) => (
                              <span
                                key={`${tx.id}-stmt-app-${app.invoiceId}`}
                                className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold tabular-nums"
                              >
                                فاتورة #{app.invoiceNumber.replace(/^AF-/, '')} (
                                {formatNumber(app.amountIQD)})
                              </span>
                            ))}
                          </div>
                        )}

                        {(tx.notes || tx.title) && (
                          <div className="border-t border-slate-100 dark:border-slate-800 pt-2 text-xs text-slate-500 dark:text-slate-400 truncate">
                            {tx.notes || tx.title}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })()}
          </main>
        </>
      ) : (
        <>
          {/* Top Sticky Header matching IMG_5565 */}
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
              العملاء
            </h1>
            <span className="min-w-[30px] h-[28px] px-2.5 inline-flex items-center justify-center rounded-xl text-xs font-extrabold bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 tabular-nums">
              {allCustomers.length}
            </span>
          </div>

          <div className="w-10" aria-hidden="true" />
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-lg mx-auto px-4 pt-3 pb-28 space-y-3.5">
        {/* Search Bar matching IMG_5565 */}
        <div className="relative">
          <Search className="w-5 h-5 text-slate-400 dark:text-slate-500 absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث عن عميل..."
            className="w-full h-13 pr-12 pl-10 rounded-[18px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 absolute left-2.5 top-1/2 -translate-y-1/2 rounded-lg cursor-pointer"
              aria-label="مسح البحث"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Filter Tabs (VIP | تنبيهات الاستحقاق) + 3-Segment Sort Bar */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setListFilter((f) => (f === 'vip' ? 'all' : 'vip'))}
              className={`px-3 py-2 rounded-2xl border text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                listFilter === 'vip'
                  ? 'bg-[#0C0A14] border-[#D4AF37] text-[#F5D061] shadow-xs'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:border-[#D4AF37]/60'
              }`}
            >
              <Crown className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>VIP ({vipCustomersCount})</span>
            </button>

            <button
              type="button"
              onClick={() => setListFilter((f) => (f === 'alerts' ? 'all' : 'alerts'))}
              className={`px-3 py-2 rounded-2xl border text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                listFilter === 'alerts'
                  ? 'bg-rose-600 border-rose-600 text-white shadow-xs'
                  : dueInstallmentAlerts.length > 0
                    ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200'
              }`}
            >
              <BellRing className="w-3.5 h-3.5" />
              <span>تنبيهات الاستحقاق ({dueInstallmentAlerts.length})</span>
            </button>
          </div>

          {listFilter !== 'alerts' && (
            <div className="inline-flex items-center rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 overflow-hidden divide-x divide-x-reverse divide-slate-200 dark:divide-slate-700/80 shadow-xs">
              <button
                type="button"
                onClick={() => setSortBy('name')}
                className={`px-3.5 py-2 text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  sortBy === 'name'
                    ? 'bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408]'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
                <span>الاسم</span>
              </button>

              <button
                type="button"
                onClick={() => setSortBy('debt')}
                className={`px-3.5 py-2 text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  sortBy === 'debt'
                    ? 'bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408]'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <TrendingUp className="w-3.5 h-3.5" />
                <span>الدين</span>
              </button>

              <button
                type="button"
                onClick={() => setSortBy('invoices')}
                className={`px-3.5 py-2 text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  sortBy === 'invoices'
                    ? 'bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408]'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <ReceiptText className="w-3.5 h-3.5" />
                <span>الفواتير</span>
              </button>
            </div>
          )}
        </div>

        {/* Active VIP Maintenance Top Banner */}
        {vipOnly && state.settings.vipMaintenanceMode && (
          <div className="rounded-2xl border border-amber-300 dark:border-amber-700/60 bg-amber-50/90 dark:bg-amber-950/30 p-3.5 flex items-start gap-2.5 text-right shadow-xs">
            <Wrench className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-extrabold text-amber-900 dark:text-amber-200">
                  صيانة داخل حقل VIP
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-200/70 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200">
                  وضع الصيانة نشط
                </span>
              </div>
              <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300/90 mt-1">
                {state.settings.vipMaintenanceMessage?.trim() || 'قسم VIP قيد الصيانة والتحديث حالياً.'}
              </p>
            </div>
          </div>
        )}

        {/* Alerts Mode OR Customers Cards List */}
        {listFilter === 'alerts' ? (
          dueInstallmentAlerts.length === 0 ? (
            <div className="mt-6 bg-white dark:bg-slate-900 border border-dashed border-slate-200 dark:border-slate-800 rounded-[24px] p-10 text-center space-y-2">
              <CalendarClock className="w-8 h-8 text-emerald-500 mx-auto" />
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                لا توجد أقساط متأخرة أو مستحقة خلال 3 أيام
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                جميع الفواتير الآجلة والأقساط ضمن مواعيدها السليمة.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {dueInstallmentAlerts.map((alert) => {
                const statusText =
                  alert.diffDays < 0
                    ? `متأخر ${Math.abs(alert.diffDays)} يوم`
                    : alert.diffDays === 0
                      ? 'مستحق اليوم'
                      : `مستحق خلال ${alert.diffDays} يوم`;
                const waText = buildInstallmentAlertWhatsAppText({
                  businessName: state.settings.businessName,
                  businessPhone: state.settings.phone,
                  partyName: alert.invoice.partyName,
                  invoiceNumber: alert.invoice.invoiceNumber,
                  dueDate: alert.dueDate,
                  amountRemainingIQD: alert.amountRemainingIQD,
                  currency,
                  usdToIqdRate: state.settings.usdToIqdRate,
                  isOverdue: alert.isOverdue,
                });
                const waUrl = buildWhatsAppTextUrl(alert.party?.phone, waText);

                return (
                  <div
                    key={alert.key}
                    className={`bg-white dark:bg-slate-900 border rounded-[20px] p-4 shadow-xs space-y-3 ${
                      alert.isOverdue
                        ? 'border-rose-300 dark:border-rose-800/80'
                        : 'border-amber-300 dark:border-amber-800/80'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[15px] font-extrabold text-slate-900 dark:text-white truncate">
                          {alert.invoice.partyName}
                        </div>
                        <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                          فاتورة #{alert.invoice.invoiceNumber.replace(/^AF-/, '')} · الاستحقاق{' '}
                          {formatDateAr(alert.dueDate)}
                        </div>
                      </div>
                      <div className="text-left shrink-0">
                        <div className="text-sm font-extrabold text-rose-600 dark:text-rose-400 tabular-nums">
                          <MoneyText
                            amountIQD={alert.amountRemainingIQD}
                            currency={currency}
                            usdToIqdRate={state.settings.usdToIqdRate}
                          />
                        </div>
                        <span
                          className={`inline-block mt-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                            alert.isOverdue
                              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {statusText}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      {onPayInstallment && (
                        <button
                          type="button"
                          onClick={() =>
                            onPayInstallment({
                              invoiceId: alert.invoice.id,
                              installmentId: alert.installmentId,
                              amountIQD: alert.amountRemainingIQD,
                              date: todayIsoDate(),
                            })
                          }
                          className="flex-1 min-w-[110px] py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>تسديد القسط</span>
                        </button>
                      )}

                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="py-2 px-3 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>تذكير واتساب</span>
                      </a>

                      {alert.party && (
                        <button
                          type="button"
                          onClick={() => setStatementPartyId(alert.party!.id)}
                          className="py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                        >
                          الكشف
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : filteredCustomers.length === 0 ? (
          <div className="mt-6 bg-white dark:bg-slate-900 border border-dashed border-slate-200 dark:border-slate-800 rounded-[24px] p-10 text-center space-y-3">
            <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
              {searchQuery.trim()
                ? 'لا توجد نتائج مطابقة للبحث الحالي'
                : 'لا يوجد عملاء مسجلون حتى الآن'}
            </p>
            {!searchQuery.trim() && (
              <button
                type="button"
                onClick={openAddCustomerModal}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>إضافة أول عميل</span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredCustomers.map((party) => {
              const stats = partyStatsMap.get(party.id) ?? { invoiceCount: 0, voucherCount: 0 };
              const hasDebt = party.balanceIQD > 0;
              const isAdvance = party.balanceIQD < 0;
              const hasAddress =
                Boolean(party.cityOrArea?.trim()) && party.cityOrArea.trim() !== 'غير محدد';
              const showLastActivity =
                stats.invoiceCount > 0 || stats.voucherCount > 0 || party.balanceIQD !== 0;

              return (
                <div
                  key={party.id}
                  onClick={() => setStatementPartyId(party.id)}
                  className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-[20px] p-4 shadow-sm hover:border-slate-300 dark:hover:border-slate-700 transition-colors cursor-pointer"
                >
                  {/* Top Row: Name + Address (Right) | Balance + Menu (Left) */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2.5">
                        {party.photoDataUrl && (
                          <img
                            src={party.photoDataUrl}
                            alt={party.name}
                            className="w-10 h-10 rounded-xl object-cover border border-[#D4AF37]/60 shrink-0"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <div className="text-[16px] sm:text-[17px] font-extrabold text-slate-900 dark:text-white truncate">
                              {party.name}
                            </div>
                            {party.isVip && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#0C0A14] text-[#F5D061] border border-[#D4AF37]/50 text-[10px] font-extrabold shrink-0">
                                <Crown className="w-2.5 h-2.5" />
                                <span>VIP</span>
                              </span>
                            )}
                          </div>
                          {hasAddress && (
                            <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                              <MapPin className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{party.cityOrArea}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-start gap-2 shrink-0">
                      <div className="text-left">
                        <div
                          className={`text-[15px] sm:text-base font-extrabold tabular-nums ${
                            hasDebt
                              ? 'text-red-500 dark:text-[#FF6B5B]'
                              : isAdvance
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {formatMoney(
                            Math.abs(party.balanceIQD),
                            currency,
                            state.settings.usdToIqdRate
                          )}
                        </div>
                        {hasDebt && (
                          <div className="text-xs font-bold text-red-500 dark:text-[#FF6B5B] mt-0.5 text-right">
                            الدين
                          </div>
                        )}
                        {isAdvance && (
                          <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400 mt-0.5 text-right">
                            له رصيد
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmMenuDelete(false);
                          setMenuParty(party);
                        }}
                        className="p-1.5 -ml-1.5 -mt-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg transition-colors cursor-pointer"
                        aria-label="خيارات العميل"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Divider */}
                  <div className="border-t border-slate-100 dark:border-slate-800/80 my-3" />

                  {/* Bottom Row: Invoice/Voucher Count (Right) | Relative Last Activity (Left) */}
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>
                      {stats.invoiceCount} فاتورة · {stats.voucherCount} سند
                    </span>
                    {showLastActivity && (
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                        <span>آخر حركة: {formatRelativeLastActivity(party.lastActivityAt)}</span>
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Floating Action Button: إضافة عميل */}
      <button
        type="button"
        onClick={openAddCustomerModal}
        className="no-print fixed bottom-5 left-4 sm:left-6 z-30 inline-flex items-center gap-2.5 px-5 py-3.5 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] active:scale-[0.98] text-[#050408] font-extrabold text-sm shadow-lg shadow-[#D4AF37]/25 transition-all cursor-pointer"
      >
        <UserPlus className="w-5 h-5" />
        <span>إضافة عميل</span>
      </button>

      {/* Add / Edit Customer Modal */}
      {isPartyFormOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-[2px] p-4"
          onClick={closePartyModal}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#0C0A14] border border-slate-200/80 dark:border-slate-700/60 rounded-[28px] p-6 shadow-2xl space-y-5"
          >
            <h3 className="text-xl font-extrabold text-slate-900 dark:text-white text-center">
              {editingParty ? 'تعديل بيانات العميل' : 'إضافة عميل جديد'}
            </h3>

            <form onSubmit={handleSaveParty} className="space-y-4">
              {/* Name * */}
              <div className="flex items-center gap-3 px-4 py-3.5 rounded-2xl border border-slate-300 dark:border-slate-600/80 focus-within:border-[#D4AF37]">
                <User className="w-5 h-5 text-slate-500 dark:text-slate-300 shrink-0" />
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="الاسم *"
                  autoFocus
                  className="w-full bg-transparent text-sm sm:text-[15px] font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-400 outline-none"
                />
              </div>

              {/* Phone */}
              <div className="flex items-center gap-3 px-4 py-3.5 rounded-2xl border border-slate-300 dark:border-slate-600/80 focus-within:border-[#D4AF37]">
                <Phone className="w-5 h-5 text-slate-500 dark:text-slate-300 shrink-0" />
                <input
                  type="tel"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="رقم الهاتف"
                  className="w-full bg-transparent text-sm sm:text-[15px] font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-400 outline-none tabular-nums"
                />
              </div>

              {/* Address */}
              <div className="flex items-center gap-3 px-4 py-3.5 min-h-[88px] rounded-2xl border border-slate-300 dark:border-slate-600/80 focus-within:border-[#D4AF37]">
                <MapPin className="w-5 h-5 text-slate-500 dark:text-slate-300 shrink-0" />
                <textarea
                  rows={2}
                  value={newCity}
                  onChange={(e) => setNewCity(e.target.value)}
                  placeholder="العنوان"
                  className="w-full bg-transparent text-sm sm:text-[15px] font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-400 outline-none resize-none"
                />
              </div>

              {/* Optional Customer / VIP Photo Upload */}
              <div className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-900/60">
                {newPhotoDataUrl ? (
                  <img
                    src={newPhotoDataUrl}
                    alt="صورة العميل"
                    className="w-12 h-12 rounded-xl object-cover border border-[#D4AF37] shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center shrink-0">
                    <Camera className="w-5 h-5" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                    صورة العميل / البطاقة {newIsVip ? '(VIP)' : '(اختياري)'}
                  </div>
                  <div className="flex items-center gap-2 mt-1">
                    <label className="px-2.5 py-1 rounded-lg bg-[#0C0A14] text-[#F5D061] text-[11px] font-bold cursor-pointer">
                      <span>{newPhotoDataUrl ? 'تغيير الصورة' : 'رفع صورة'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          try {
                            const dataUrl = await resizeImageFileToDataUrl(file);
                            setNewPhotoDataUrl(dataUrl);
                          } catch {
                            // ignore resize failure
                          }
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {newPhotoDataUrl && (
                      <button
                        type="button"
                        onClick={() => setNewPhotoDataUrl(undefined)}
                        className="px-2 py-1 rounded-lg bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 text-[11px] font-bold cursor-pointer"
                      >
                        حذف
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* VIP Customer Toggle (Subscription Feature) */}
              <button
                type="button"
                onClick={() => setNewIsVip((v) => !v)}
                className={`w-full flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border transition-colors cursor-pointer ${
                  newIsVip
                    ? 'bg-[#0C0A14] border-[#D4AF37] text-[#F5D061]'
                    : 'bg-slate-50 dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                <span className="flex items-center gap-2.5 text-right">
                  <Crown className={`w-4 h-4 shrink-0 ${newIsVip ? 'text-[#F5D061]' : 'text-slate-400'}`} />
                  <span>
                    <span className="block text-xs font-extrabold">تصنيف كعميل VIP</span>
                    <span className="block text-[10px] opacity-80">
                      {hasActiveSubscription
                        ? 'مشمول بدفتر 60 ورقة وقوالب VIP (ضمن الاشتراك)'
                        : 'ميزة ضمن الاشتراك السحابي الشهري'}
                    </span>
                  </span>
                </span>
                <span
                  className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                    newIsVip ? 'border-[#F5D061] bg-[#D4AF37] text-[#050408]' : 'border-slate-400'
                  }`}
                >
                  {newIsVip && <Check className="w-3 h-3" />}
                </span>
              </button>

              {/* Saved VIP Special Prices for this Customer */}
              {editingParty && Object.keys(editingSpecialPrices).length > 0 && (
                <div className="rounded-2xl border border-[#D4AF37]/40 bg-[#D4AF37]/5 p-3 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#9A7214] dark:text-[#F5D061]">
                    <Tag className="w-3.5 h-3.5" />
                    <span>الأسعار الخاصة المحفوظة للعميل ({Object.keys(editingSpecialPrices).length})</span>
                  </div>
                  <div className="max-h-32 overflow-y-auto space-y-1.5">
                    {Object.entries(editingSpecialPrices).map(([productId, price]) => {
                      const prod = state.products.find((p) => p.id === productId);
                      return (
                        <div
                          key={productId}
                          className="flex items-center justify-between gap-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-2.5 py-1.5"
                        >
                          <span className="font-bold text-slate-800 dark:text-slate-200 truncate">
                            {prod?.name ?? 'صنف محذوف'}
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-extrabold text-[#9A7214] dark:text-[#F5D061] tabular-nums">
                              {formatMoney(price, currency, state.settings.usdToIqdRate)}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingSpecialPrices((prev) => {
                                  const next = { ...prev };
                                  delete next[productId];
                                  return next;
                                });
                              }}
                              className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg cursor-pointer"
                              aria-label="حذف السعر الخاص"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Action Buttons: إلغاء + حفظ */}
              <div className="flex items-center justify-end gap-3 pt-1">
                <button
                  type="button"
                  onClick={closePartyModal}
                  className="px-7 py-3 rounded-2xl border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-bold text-sm transition-colors cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-8 py-3 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] font-extrabold text-sm shadow-sm transition-colors cursor-pointer"
                >
                  حفظ
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Three-dots Customer Actions Bottom Sheet */}
      {menuParty && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={() => {
            setMenuParty(null);
            setConfirmMenuDelete(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-[28px] sm:rounded-[28px] p-5 shadow-2xl space-y-4"
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto sm:hidden" />

            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                  {menuParty.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  {menuParty.phone || 'بدون رقم هاتف'}
                  {menuParty.cityOrArea && menuParty.cityOrArea !== 'غير محدد'
                    ? ` · ${menuParty.cityOrArea}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMenuParty(null);
                  setConfirmMenuDelete(false);
                }}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-xl cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const target = menuParty;
                  setMenuParty(null);
                  setStatementPartyId(target.id);
                }}
                className="flex items-center gap-2.5 p-3 rounded-2xl bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-900 dark:text-white text-xs font-bold cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4 text-[#9A7214] dark:text-[#F5D061]" />
                <span>كشف الحساب</span>
              </button>

              <button
                type="button"
                onClick={() => openEntryModal(menuParty, 'payment')}
                className="flex items-center gap-2.5 p-3 rounded-2xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-xs font-bold cursor-pointer"
              >
                <ArrowDownLeft className="w-4 h-4" />
                <span>قبض دفعة</span>
              </button>

              <button
                type="button"
                onClick={() => openEntryModal(menuParty, 'debt')}
                className="flex items-center gap-2.5 p-3 rounded-2xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-400 text-xs font-bold cursor-pointer"
              >
                <ArrowUpRight className="w-4 h-4" />
                <span>إضافة دين</span>
              </button>

              {onCreateInvoiceForParty && (
                <button
                  type="button"
                  onClick={() => {
                    const id = menuParty.id;
                    setMenuParty(null);
                    onCreateInvoiceForParty(id);
                  }}
                  className="flex items-center gap-2.5 p-3 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] hover:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/35 text-xs font-bold cursor-pointer"
                >
                  <FilePlus2 className="w-4 h-4" />
                  <span>فاتورة جديدة</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => openEditModal(menuParty)}
                className="flex items-center gap-2.5 p-3 rounded-2xl bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-900 dark:text-white text-xs font-bold cursor-pointer"
              >
                <Edit3 className="w-4 h-4 text-slate-500" />
                <span>تعديل البيانات</span>
              </button>

              <a
                href={buildWhatsAppReminderUrl(menuParty, state.settings, currency)}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-2.5 p-3 rounded-2xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-xs font-bold"
              >
                <MessageCircle className="w-4 h-4" />
                <span>إشعار واتساب</span>
              </a>

              <button
                type="button"
                onClick={() => {
                  const target = menuParty;
                  setMenuParty(null);
                  if (!target.isVip) {
                    onUpdateParty(target.id, { isVip: true, vipTier: 'VIP ذهبي' });
                  }
                  openVipNotebookForParty({ ...target, isVip: true });
                }}
                className="col-span-2 flex items-center justify-center gap-2 p-3 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold cursor-pointer"
              >
                <BookOpen className="w-4 h-4" />
                <span>فتح / إنشاء دفتر VIP الكامل (60 ورقة)</span>
              </button>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              {confirmMenuDelete ? (
                <div className="flex items-center justify-between gap-2 p-3 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs">
                  <span className="font-bold text-red-700 dark:text-red-300">
                    تأكيد حذف العميل؟
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteParty(menuParty.id);
                        setMenuParty(null);
                        setConfirmMenuDelete(false);
                      }}
                      className="px-3.5 py-1.5 rounded-xl bg-red-600 text-white font-bold cursor-pointer"
                    >
                      حذف
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmMenuDelete(false)}
                      className="px-3.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmMenuDelete(true)}
                  className="w-full py-2.5 rounded-2xl text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>حذف العميل</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
        </>
      )}

      {/* Quick Payment / Debt Entry Modal */}
      {activeEntryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[24px] shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {activeEntryModal.mode === 'payment'
                    ? activeEntryModal.party.role === 'customer'
                      ? 'قبض دفعة من العميل'
                      : 'تسديد دفعة للمورد'
                    : 'إضافة دين على الحساب'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {activeEntryModal.party.name}
                </p>
              </div>
              <button
                type="button"
                onClick={closeEntryModal}
                className="p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitEntry(false);
              }}
              className="p-6 space-y-4 text-sm"
            >
              <div className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs">
                <span className="text-slate-500 dark:text-slate-400">الرصيد الحالي للحساب:</span>
                <span className="font-bold text-slate-900 dark:text-white">
                  <MoneyText
                    amountIQD={activeEntryModal.party.balanceIQD}
                    currency={currency}
                    usdToIqdRate={state.settings.usdToIqdRate}
                  />
                </span>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    المبلغ *
                  </label>
                  {activeEntryModal.mode === 'payment' && activeEntryModal.party.balanceIQD > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const val =
                          entryCurrency === 'USD'
                            ? (
                                activeEntryModal.party.balanceIQD / state.settings.usdToIqdRate
                              ).toFixed(2)
                            : String(activeEntryModal.party.balanceIQD);
                        setEntryAmount(val);
                      }}
                      className="text-xs font-semibold text-[#9A7214] dark:text-[#F5D061] hover:underline cursor-pointer"
                    >
                      تسديد كامل الرصيد
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="any"
                    value={entryAmount}
                    onChange={(e) => setEntryAmount(e.target.value)}
                    placeholder="أدخل المبلغ"
                    className="flex-1 px-3 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-[#D4AF37]"
                    autoFocus
                  />
                  <span className="px-3 py-2.5 text-xs font-bold bg-slate-100 dark:bg-slate-800 rounded-xl text-slate-700 dark:text-slate-300">
                    د.ع
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    البيان / الوصف
                  </label>
                  <input
                    type="text"
                    value={entryTitle}
                    onChange={(e) => setEntryTitle(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    التاريخ
                  </label>
                  <input
                    type="date"
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-900 dark:text-white tabular-nums focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
              </div>

              {activeEntryModal.mode === 'payment' &&
                activeEntryModal.party.role === 'customer' &&
                (() => {
                  const openInvoices = state.invoices.filter(
                    (inv) =>
                      inv.type === 'sale' &&
                      inv.partyId === activeEntryModal.party.id &&
                      inv.remainingIQD > 0
                  );
                  if (openInvoices.length === 0) return null;
                  return (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          تخصيص الوصل (#{state.settings.nextReceiptSeq ?? 1}) لفاتورة
                        </label>
                      </div>
                      <select
                        value={entryTargetInvoiceId}
                        onChange={(e) => setEntryTargetInvoiceId(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-[#D4AF37]"
                      >
                        <option value="auto">تسديد تلقائي لأقدم فاتورة مفتوحة</option>
                        {openInvoices.map((inv) => (
                          <option key={inv.id} value={inv.id}>
                            فاتورة #{inv.invoiceNumber.replace(/^AF-/, '')} — المتبقي:{' '}
                            {formatNumber(inv.remainingIQD)} د.ع
                          </option>
                        ))}
                        <option value="none">دفعة عامة على الحساب بدون ربط بفاتورة</option>
                      </select>
                    </div>
                  );
                })()}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  ملاحظات (اختياري)
                </label>
                <input
                  type="text"
                  value={entryNotes}
                  onChange={(e) => setEntryNotes(e.target.value)}
                  placeholder="رقم وصل القبض أو طريقة التحويل..."
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={closeEntryModal}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-xl cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-slate-900 dark:text-white bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 rounded-xl cursor-pointer"
                >
                  تثبيت فقط
                </button>
                <button
                  type="button"
                  onClick={() => submitEntry(true)}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold rounded-xl cursor-pointer ${
                    activeEntryModal.mode === 'payment'
                      ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                      : 'bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408]'
                  }`}
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>تثبيت وطباعة وصل</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Statement Modal */}
      {printStatementParty && (
        <PrintDocumentModal
          mode="statement"
          party={printStatementParty}
          transactions={getPartyTransactions(printStatementParty.id)}
          settings={state.settings}
          currency={currency}
          onClose={() => setPrintStatementParty(null)}
        />
      )}

      {/* Printable Invoice Modal from Statement */}
      {printInvoiceRecord && (
        <PrintDocumentModal
          mode="invoice"
          invoice={printInvoiceRecord}
          party={statementParty}
          products={state.products}
          transactions={state.transactions}
          settings={state.settings}
          currency={currency}
          onClose={() => setPrintInvoiceRecord(null)}
        />
      )}

      {/* Printable Receipt / Payment Voucher Modal */}
      {printVoucherData && (
        <PrintDocumentModal
          mode="voucher"
          transaction={printVoucherData.tx}
          party={printVoucherData.party}
          settings={state.settings}
          currency={currency}
          onClose={() => setPrintVoucherData(null)}
        />
      )}

      {/* Full 60-Page VIP Notebook Modal */}
      {activeVipNotebook && (
        <VipNotebookModal
          notebook={activeVipNotebook}
          parties={state.parties}
          transactions={state.transactions}
          invoices={state.invoices}
          settings={state.settings}
          onClose={() => setActiveVipNotebook(null)}
        />
      )}

      {/* Secret Customer Statement Portal (QR) Modal */}
      {portalParty && (
        <CustomerPortalModal
          party={portalParty}
          state={state}
          currency={currency}
          cloudSessionToken={cloudSessionToken}
          onClose={() => setPortalParty(null)}
        />
      )}
    </div>
  );
}
