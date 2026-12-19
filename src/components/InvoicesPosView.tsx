import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Banknote,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleMinus,
  CirclePlus,
  Clock,
  Crown,
  Eye,
  FileText,
  Hash,
  MapPin,
  MessageCircle,
  PackagePlus,
  Pencil,
  Phone,
  Plus,
  Printer,
  QrCode,
  ReceiptText,
  RotateCcw,
  Save,
  Search,
  Share2,
  ShoppingCart,
  SlidersHorizontal,
  Trash2,
  Truck,
  User,
  X,
} from 'lucide-react';
import type {
  AccountParty,
  AccountRole,
  CurrencyCode,
  InvoiceLine,
  InvoiceRecord,
  InvoiceType,
  LedgerState,
  LedgerTransaction,
  ProductItem,
} from '../types/ledger';
import {
  addDaysIso,
  buildInvoiceWhatsAppText,
  buildWhatsAppTextUrl,
  formatGregorianDateAr,
  formatHijriDateAr,
  formatMoney,
  formatNumber,
  formatTimeAr,
  todayIsoDate,
} from '../utils/formatters';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { PrintDocumentModal, type PrintTemplateId } from './PrintDocumentModal';

interface InvoicesPosViewProps {
  state: LedgerState;
  currency: CurrencyCode;
  initialMode?: 'create' | 'archive';
  initialInvoiceType?: InvoiceType;
  preselectedPartyId?: string | null;
  onClearPreselectedParty?: () => void;
  onBackToHome?: () => void;
  onOpenInvoiceSettings?: () => void;
  onAddParty?: (input: {
    name: string;
    phone: string;
    cityOrArea: string;
    role: AccountRole;
    initialBalanceIQD: number;
    creditLimitIQD?: number;
    notes?: string;
  }) => AccountParty;
  onAddProduct?: (product: Omit<ProductItem, 'id'>) => ProductItem;
  onUpdateProduct?: (id: string, patch: Partial<Omit<ProductItem, 'id'>>) => void;
  onCreateInvoice: (input: {
    type: InvoiceType;
    partyId: string | null;
    walkInName?: string;
    date: string;
    dueDate?: string;
    installmentCount?: number;
    installmentIntervalDays?: number;
    items: InvoiceLine[];
    discountIQD: number;
    paidIQD: number;
    currencyDisplay: CurrencyCode;
    carrierName?: string;
    stutaNumber?: string;
    notes?: string;
    updateProductPricesOnPurchase?: boolean;
    saveSpecialPrices?: boolean;
  }) => InvoiceRecord;
  onConvertQuoteToSale?: (quoteId: string, paidIQD?: number) => InvoiceRecord | null;
  onUpdateInvoice?: (
    invoiceId: string,
    input: {
      type: InvoiceType;
      partyId: string | null;
      walkInName?: string;
      date: string;
      dueDate?: string;
      installmentCount?: number;
      installmentIntervalDays?: number;
      items: InvoiceLine[];
      discountIQD: number;
      paidIQD: number;
      currencyDisplay: CurrencyCode;
      carrierName?: string;
      stutaNumber?: string;
      notes?: string;
      updateProductPricesOnPurchase?: boolean;
      saveSpecialPrices?: boolean;
    }
  ) => InvoiceRecord | null;
  onPayInvoiceRemaining: (input: {
    invoiceId: string;
    amountIQD: number;
    date?: string;
  }) => LedgerTransaction | null;
  onDeleteInvoice: (invoiceId: string) => void;
  onOpenReturnForInvoice?: (invoiceId: string) => void;
  onOpenPartyStatement?: (partyId: string) => void;
}

function displayInvNum(invoiceNumber: string): string {
  return invoiceNumber.replace(/^AF-/, '');
}

function formatInvDateTime(dateStr: string, createdAt: string): string {
  const formattedDate = dateStr.replace(/-/g, '/');
  const dt = new Date(createdAt);
  if (Number.isNaN(dt.getTime())) return formattedDate;
  let hours = dt.getHours();
  const minutes = String(dt.getMinutes()).padStart(2, '0');
  const period = hours >= 12 ? 'م' : 'ص';
  hours = hours % 12 || 12;
  return `${formattedDate} · ${String(hours).padStart(2, '0')}:${minutes} ${period}`;
}

export function InvoicesPosView({
  state,
  currency,
  initialMode = 'create',
  initialInvoiceType = 'sale',
  preselectedPartyId,
  onClearPreselectedParty,
  onBackToHome,
  onOpenInvoiceSettings,
  onAddParty,
  onAddProduct,
  onUpdateProduct,
  onCreateInvoice,
  onConvertQuoteToSale,
  onUpdateInvoice,
  onPayInvoiceRemaining,
  onDeleteInvoice,
  onOpenReturnForInvoice,
  onOpenPartyStatement,
}: InvoicesPosViewProps) {
  const [subTab, setSubTab] = useState<'create' | 'archive'>(initialMode);
  const [editingInvoiceId, setEditingInvoiceId] = useState<string | null>(null);

  // Invoice builder state
  const [invoiceType, setInvoiceType] = useState<InvoiceType>(initialInvoiceType);
  const [partyId, setPartyId] = useState<string>(preselectedPartyId ?? '');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [showPartySuggestions, setShowPartySuggestions] = useState(false);
  const [isCustomerCardOpen, setIsCustomerCardOpen] = useState(true);

  const [date, setDate] = useState(todayIsoDate());
  const [nowIso, setNowIso] = useState(() => new Date().toISOString());
  const [lines, setLines] = useState<InvoiceLine[]>([]);

  useEffect(() => {
    if (subTab !== 'create') return;
    const timer = window.setInterval(() => setNowIso(new Date().toISOString()), 1000);
    return () => window.clearInterval(timer);
  }, [subTab]);
  const [showDiscountInput, setShowDiscountInput] = useState(false);
  const [discountInput, setDiscountInput] = useState<string>('');
  const [paidInput, setPaidInput] = useState<string>('');
  const [paymentAutoMode, setPaymentAutoMode] = useState(true);
  const [dueDate, setDueDate] = useState<string>(addDaysIso(todayIsoDate(), 30));
  const [installmentCount, setInstallmentCount] = useState<number>(1);
  const [installmentIntervalDays, setInstallmentIntervalDays] = useState<number>(30);
  const [carrierName, setCarrierName] = useState('');
  const [stutaNumber, setStutaNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [updatePricesOnPurchase, setUpdatePricesOnPurchase] = useState(true);
  const [saveSpecialPrices, setSaveSpecialPrices] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [showDraftPreview, setShowDraftPreview] = useState(false);

  // Modals
  const [showScanner, setShowScanner] = useState(false);
  const [showAddItemModal, setShowAddItemModal] = useState(false);
  const [showOptionsModal, setShowOptionsModal] = useState(false);

  // Unified AddItemModal state (matching IMG_5556)
  const [editingLineIdx, setEditingLineIdx] = useState<number | null>(null);
  const [modalItemName, setModalItemName] = useState('');
  const [modalSelectedProductId, setModalSelectedProductId] = useState<string | null>(null);
  const [modalQty, setModalQty] = useState('1');
  const [modalPrice, setModalPrice] = useState('');
  const [modalNote, setModalNote] = useState('');
  const [showModalNoteInput, setShowModalNoteInput] = useState(false);
  const [modalSaveAsNewProduct, setModalSaveAsNewProduct] = useState(true);
  const [modalBarcode, setModalBarcode] = useState('');
  const [showItemSuggestions, setShowItemSuggestions] = useState(false);

  // Archive filter & sheet state
  const [archiveSearchMode, setArchiveSearchMode] = useState<'customer' | 'number'>('customer');
  const [archiveSearch, setArchiveSearch] = useState('');
  const [archiveFilter, setArchiveFilter] = useState<
    'all' | 'sale' | 'quote' | 'purchase' | 'credit' | 'paid'
  >('all');
  const [showFilterMenu, setShowFilterMenu] = useState(false);
  const [sheetInvoice, setSheetInvoice] = useState<InvoiceRecord | null>(null);
  const [confirmDeleteSheetId, setConfirmDeleteSheetId] = useState<string | null>(null);
  const [archiveToast, setArchiveToast] = useState<string | null>(null);
  const [printInvoice, setPrintInvoice] = useState<InvoiceRecord | null>(null);
  const [printTemplateOverride, setPrintTemplateOverride] = useState<PrintTemplateId | undefined>(
    undefined
  );
  const [printVoucher, setPrintVoucher] = useState<{
    tx: LedgerTransaction;
    partyId: string | null;
  } | null>(null);

  // Sync preselected party
  useEffect(() => {
    if (preselectedPartyId) {
      const target = state.parties.find((p) => p.id === preselectedPartyId);
      if (target) {
        setInvoiceType(target.role === 'supplier' ? 'purchase' : 'sale');
        setPartyId(target.id);
        setCustomerName(target.name);
        setCustomerPhone(target.phone);
        setCustomerAddress(target.cityOrArea === 'غير محدد' ? '' : target.cityOrArea);
        setSaveSpecialPrices(Boolean(target.isVip));
        setSubTab('create');
      }
      onClearPreselectedParty?.();
    }
  }, [preselectedPartyId, state.parties, onClearPreselectedParty]);

  const relevantParties = useMemo(() => {
    const targetRole = invoiceType === 'purchase' ? 'supplier' : 'customer';
    return state.parties.filter((p) => p.role === targetRole);
  }, [state.parties, invoiceType]);

  const partySuggestions = useMemo(() => {
    const q = customerName.trim().toLowerCase();
    if (!q) return relevantParties.slice(0, 6);
    return relevantParties
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.phone.toLowerCase().includes(q) ||
          p.cityOrArea.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [relevantParties, customerName]);

  const selectedParty = useMemo(
    () => (partyId ? state.parties.find((p) => p.id === partyId) ?? null : null),
    [partyId, state.parties]
  );

  const matchingProducts = useMemo(() => {
    const q = modalItemName.trim().toLowerCase();
    return state.products.filter((p) => {
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode?.toLowerCase().includes(q) ?? false) ||
        p.origin.toLowerCase().includes(q) ||
        p.spec.toLowerCase().includes(q)
      );
    });
  }, [state.products, modalItemName]);

  const subtotalIQD = useMemo(
    () => lines.reduce((sum, item) => sum + item.totalIQD, 0),
    [lines]
  );

  const discountIQD = useMemo(() => {
    if (state.settings.enableDiscount === false) return 0;
    return Math.max(0, Math.round(Number(discountInput) || 0));
  }, [discountInput, state.settings.enableDiscount]);

  const netTotalIQD = Math.max(0, subtotalIQD - discountIQD);

  useEffect(() => {
    if (editingInvoiceId) return;
    if (lines.length === 0) {
      setPaidInput('');
      setPaymentAutoMode(true);
      return;
    }
    if (paymentAutoMode && state.settings.autoFillPaidAmount !== false) {
      setPaidInput(String(netTotalIQD));
    }
  }, [netTotalIQD, lines.length, state.settings.autoFillPaidAmount, editingInvoiceId, paymentAutoMode]);

  const paidIQD = useMemo(() => {
    if (invoiceType === 'quote') return 0;
    const rawIQD = Math.round(Number(paidInput) || 0);
    return Math.max(0, Math.min(netTotalIQD, rawIQD));
  }, [paidInput, netTotalIQD, invoiceType]);

  const remainingIQD = invoiceType === 'quote' ? 0 : Math.max(0, netTotalIQD - paidIQD);

  const projectedBalanceIQD = selectedParty ? selectedParty.balanceIQD + remainingIQD : remainingIQD;
  const exceedsCreditLimit =
    invoiceType === 'sale' &&
    Boolean(selectedParty?.creditLimitIQD) &&
    projectedBalanceIQD > (selectedParty?.creditLimitIQD ?? 0);

  const selectExistingParty = (party: AccountParty) => {
    setPartyId(party.id);
    setCustomerName(party.name);
    setCustomerPhone(party.phone);
    setCustomerAddress(party.cityOrArea === 'غير محدد' ? '' : party.cityOrArea);
    setSaveSpecialPrices(Boolean(party.isVip));
    setShowPartySuggestions(false);
    if (invoiceType !== 'purchase' && party.specialPricesByProduct) {
      setLines((prev) =>
        prev.map((l) => {
          const special = party.specialPricesByProduct?.[l.productId];
          if (!special || special <= 0) return l;
          return {
            ...l,
            unitPriceIQD: special,
            totalIQD: Math.round(l.quantity * special),
          };
        })
      );
    }
  };

  const handleCustomerNameChange = (value: string) => {
    setCustomerName(value);
    if (partyId) {
      const current = state.parties.find((p) => p.id === partyId);
      if (!current || current.name !== value) {
        setPartyId('');
        setSaveSpecialPrices(false);
      }
    }
    setShowPartySuggestions(true);
  };

  const handleSwitchInvoiceType = (nextType: InvoiceType) => {
    if (nextType === invoiceType) return;
    setInvoiceType(nextType);
    // Clear selected party only if role doesn't match the new invoice type
    const activePartyAfterSwitch =
      selectedParty && selectedParty.role === (nextType === 'purchase' ? 'supplier' : 'customer')
        ? selectedParty
        : null;
    if (selectedParty && !activePartyAfterSwitch) {
      setPartyId('');
      setCustomerName('');
      setCustomerPhone('');
      setCustomerAddress('');
      setSaveSpecialPrices(false);
    }
    // Smartly convert catalog item unit prices without losing items in the cart
    setLines((prev) =>
      prev.map((l) => {
        const prod = state.products.find((p) => p.id === l.productId);
        if (!prod) return l;
        const special =
          nextType !== 'purchase' ? activePartyAfterSwitch?.specialPricesByProduct?.[prod.id] : undefined;
        const nextPrice =
          nextType === 'purchase' ? prod.costPriceIQD : special ?? prod.sellPriceIQD;
        return {
          ...l,
          unit: 'عدد',
          unitPriceIQD: nextPrice,
          totalIQD: Math.round(l.quantity * nextPrice),
        };
      })
    );
    setFeedbackMsg(
      nextType === 'purchase'
        ? 'تم التبديل إلى فاتورة مشتريات — ستُضاف الكميات إلى المخزن وتُحدَّث أسعار الشراء تلقائياً.'
        : nextType === 'quote'
          ? 'تم التبديل إلى وضع عرض السعر — لا يؤثر على المخزن أو الحسابات ويمكن تحويله لفاتورة بيع بضغطة واحدة.'
          : 'تم التبديل إلى فاتورة مبيعات — ستُخصم الكميات من المخزن.'
    );
  };

  const openAddItemModal = (prefill?: { barcode?: string; name?: string }) => {
    setEditingLineIdx(null);
    setModalItemName(prefill?.name ?? '');
    setModalSelectedProductId(null);
    setModalQty('1');
    setModalPrice('');
    setModalNote('');
    setShowModalNoteInput(false);
    setModalSaveAsNewProduct(state.settings.autoSaveNewProducts !== false);
    setModalBarcode(prefill?.barcode ?? '');
    setShowItemSuggestions(false);
    setShowAddItemModal(true);
  };

  const openEditLineModal = (idx: number) => {
    const line = lines[idx];
    if (!line) return;
    setEditingLineIdx(idx);
    setModalItemName(line.productName);
    setModalSelectedProductId(
      line.productId.startsWith('adhoc-') ? null : line.productId
    );
    setModalQty(String(line.quantity));
    setModalPrice(String(line.unitPriceIQD));
    setModalNote(line.note ?? '');
    setShowModalNoteInput(Boolean(line.note));
    setModalSaveAsNewProduct(false);
    setModalBarcode('');
    setShowItemSuggestions(false);
    setShowAddItemModal(true);
  };

  const addProductToLines = (
    prod: ProductItem,
    qtyToAdd: number,
    overrides?: { unitPriceIQD?: number; note?: string }
  ) => {
    const qty = Math.max(1, Math.round(Number(qtyToAdd) || 1));
    const specialPrice =
      invoiceType !== 'purchase' ? selectedParty?.specialPricesByProduct?.[prod.id] : undefined;
    const defaultPrice =
      invoiceType === 'purchase' ? prod.costPriceIQD : specialPrice ?? prod.sellPriceIQD;
    const unitPriceIQD =
      overrides?.unitPriceIQD !== undefined ? overrides.unitPriceIQD : defaultPrice;

    if (
      invoiceType === 'sale' &&
      state.settings.warnLowStock !== false &&
      qty > prod.stockQty
    ) {
      setFeedbackMsg(
        `تنبيه نقص المخزون: الكمية المطلوبة من "${prod.name}" (${qty}) أكبر من الرصيد المتاح (${prod.stockQty}).`
      );
    }

    setLines((prev) => {
      if (state.settings.mergeDuplicateItems && !overrides?.note) {
        const existingIdx = prev.findIndex(
          (l) => l.productId === prod.id && l.unitPriceIQD === unitPriceIQD
        );
        if (existingIdx >= 0) {
          return prev.map((l, idx) => {
            if (idx !== existingIdx) return l;
            const nextQty = Math.max(1, Math.round(l.quantity + qty));
            return {
              ...l,
              quantity: nextQty,
              totalIQD: Math.round(nextQty * l.unitPriceIQD),
            };
          });
        }
      }
      return [
        ...prev,
        {
          productId: prod.id,
          productName: prod.name,
          unit: 'عدد',
          quantity: qty,
          unitPriceIQD,
          costPriceIQD: prod.costPriceIQD,
          totalIQD: Math.round(qty * unitPriceIQD),
          note: overrides?.note,
        },
      ];
    });
  };

  const handleBarcodeLookup = (rawCode: string) => {
    const code = rawCode.trim().toLowerCase();
    if (!code) return;
    const match = state.products.find(
      (p) =>
        (p.barcode && p.barcode.toLowerCase() === code) ||
        p.sku.toLowerCase() === code
    );
    if (match) {
      addProductToLines(match, 1);
      setFeedbackMsg(`تمت إضافة "${match.name}" عبر الباركود (${rawCode}).`);
      setShowScanner(false);
    } else {
      setShowScanner(false);
      if (state.settings.openAddProductOnUnknownBarcode !== false) {
        openAddItemModal({ barcode: rawCode.trim() });
      } else {
        setFeedbackMsg(`لم يتم العثور على مادة مسجلة بالباركود: ${rawCode}`);
      }
    }
  };

  const handleConfirmAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = modalItemName.trim();
    if (!trimmedName) return;

    const qty = Math.max(1, Math.round(Number(modalQty) || 1));
    const hasCustomPrice = modalPrice.trim() !== '';
    const enteredPrice = Math.max(0, Math.round(Number(modalPrice) || 0));
    const trimmedNote = modalNote.trim() || undefined;

    if (editingLineIdx !== null && lines[editingLineIdx]) {
      const targetLine = lines[editingLineIdx];
      const existingProduct =
        (modalSelectedProductId
          ? state.products.find((p) => p.id === modalSelectedProductId)
          : null) ??
        state.products.find(
          (p) => p.name.trim().toLowerCase() === trimmedName.toLowerCase()
        ) ??
        null;

      const resolvedPrice = hasCustomPrice
        ? enteredPrice
        : existingProduct
          ? invoiceType === 'purchase'
            ? existingProduct.costPriceIQD
            : selectedParty?.specialPricesByProduct?.[existingProduct.id] ??
              existingProduct.sellPriceIQD
          : targetLine.unitPriceIQD;

      if (
        invoiceType === 'sale' &&
        state.settings.warnLowStock !== false &&
        existingProduct &&
        qty > existingProduct.stockQty
      ) {
        setFeedbackMsg(
          `تنبيه نقص المخزون: الكمية المطلوبة من "${existingProduct.name}" (${qty}) أكبر من المتوفر (${existingProduct.stockQty}).`
        );
      }
      if (
        invoiceType === 'sale' &&
        state.settings.warnBelowCost !== false &&
        resolvedPrice > 0 &&
        resolvedPrice < (existingProduct?.costPriceIQD ?? targetLine.costPriceIQD)
      ) {
        setFeedbackMsg(
          `تنبيه: سعر البيع المدخل (${formatNumber(resolvedPrice)}) أقل من تكلفة الشراء (${formatNumber(existingProduct?.costPriceIQD ?? targetLine.costPriceIQD)} د.ع).`
        );
      }

      setLines((prev) =>
        prev.map((l, i) =>
          i === editingLineIdx
            ? {
                ...l,
                productId: existingProduct ? existingProduct.id : l.productId,
                productName: existingProduct ? existingProduct.name : trimmedName,
                unit: existingProduct ? existingProduct.unit : l.unit,
                quantity: qty,
                unitPriceIQD: resolvedPrice,
                costPriceIQD: existingProduct
                  ? existingProduct.costPriceIQD
                  : l.costPriceIQD,
                totalIQD: Math.round(qty * resolvedPrice),
                note: trimmedNote,
              }
            : l
        )
      );
      setEditingLineIdx(null);
      setShowAddItemModal(false);
      return;
    }

    const existingProduct =
      (modalSelectedProductId
        ? state.products.find((p) => p.id === modalSelectedProductId)
        : null) ??
      state.products.find(
        (p) => p.name.trim().toLowerCase() === trimmedName.toLowerCase()
      ) ??
      null;

    if (existingProduct) {
      const defaultPrice =
        invoiceType === 'purchase'
          ? existingProduct.costPriceIQD
          : selectedParty?.specialPricesByProduct?.[existingProduct.id] ??
            existingProduct.sellPriceIQD;
      const resolvedPrice = hasCustomPrice ? enteredPrice : defaultPrice;

      if (
        state.settings.savePriceForUnpricedItems !== false &&
        resolvedPrice > 0 &&
        onUpdateProduct
      ) {
        if (invoiceType === 'sale' && existingProduct.sellPriceIQD === 0) {
          onUpdateProduct(existingProduct.id, { sellPriceIQD: resolvedPrice });
        } else if (invoiceType === 'purchase' && existingProduct.costPriceIQD === 0) {
          onUpdateProduct(existingProduct.id, { costPriceIQD: resolvedPrice });
        }
      }

      addProductToLines(existingProduct, qty, {
        unitPriceIQD: resolvedPrice,
        note: trimmedNote,
      });
    } else if (modalSaveAsNewProduct && onAddProduct) {
      const created = onAddProduct({
        sku: `AF-${Date.now().toString().slice(-4)}`,
        barcode: modalBarcode.trim() || undefined,
        name: trimmedName,
        category: 'عام',
        origin: 'محلي',
        spec: '',
        unit: 'عدد',
        stockQty: invoiceType === 'sale' ? qty : 0,
        minStockAlert: 5,
        costPriceIQD:
          invoiceType === 'purchase' ? enteredPrice : Math.round(enteredPrice * 0.85),
        sellPriceIQD:
          invoiceType !== 'purchase' ? enteredPrice : Math.round(enteredPrice * 1.12),
      });
      addProductToLines(created, qty, {
        unitPriceIQD: enteredPrice,
        note: trimmedNote,
      });
    } else {
      setLines((prev) => [
        ...prev,
        {
          productId: `adhoc-${Date.now()}`,
          productName: trimmedName,
          unit: 'عدد',
          quantity: qty,
          unitPriceIQD: enteredPrice,
          costPriceIQD: enteredPrice,
          totalIQD: Math.round(qty * enteredPrice),
          note: trimmedNote,
        },
      ]);
    }

    setShowAddItemModal(false);
  };

  const handleRemoveLine = (idx: number) => {
    setLines((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmitInvoice = (shouldPrint: boolean) => {
    if (lines.length === 0) {
      setFeedbackMsg('يرجى إضافة مادة واحدة على الأقل قبل حفظ الفاتورة.');
      return;
    }

    let resolvedPartyId: string | null = partyId || null;
    const isQuote = invoiceType === 'quote';

    if (!isQuote && remainingIQD > 0 && !resolvedPartyId) {
      const trimmedName = customerName.trim();
      if (!trimmedName) {
        setFeedbackMsg(
          invoiceType === 'purchase'
            ? 'عند وجود مبلغ متبقي للمورد (آجل)، يرجى إدخال اسم المورد أو اختياره من القائمة.'
            : 'عند وجود مبلغ متبقي (آجل)، يرجى إدخال اسم العميل أو اختياره من القائمة لتسجيل الدين عليه.'
        );
        return;
      }
      if (onAddParty) {
        const createdParty = onAddParty({
          name: trimmedName,
          phone: customerPhone.trim(),
          cityOrArea: customerAddress.trim() || 'غير محدد',
          role: invoiceType === 'purchase' ? 'supplier' : 'customer',
          initialBalanceIQD: 0,
        });
        resolvedPartyId = createdParty.id;
      } else {
        setFeedbackMsg('يرجى اختيار حساب مسجل عند وجود مبلغ متبقي.');
        return;
      }
    }

    if (editingInvoiceId && onUpdateInvoice) {
      const updated = onUpdateInvoice(editingInvoiceId, {
        type: invoiceType,
        partyId: resolvedPartyId,
        walkInName: customerName.trim() || undefined,
        date,
        dueDate: !isQuote && remainingIQD > 0 ? dueDate : undefined,
        installmentCount: !isQuote && remainingIQD > 0 ? installmentCount : undefined,
        installmentIntervalDays:
          !isQuote && remainingIQD > 0 ? installmentIntervalDays : undefined,
        items: lines,
        discountIQD,
        paidIQD: isQuote ? 0 : paidIQD,
        currencyDisplay: currency,
        carrierName,
        stutaNumber,
        notes,
        updateProductPricesOnPurchase: invoiceType === 'purchase' ? updatePricesOnPurchase : false,
        saveSpecialPrices: invoiceType === 'sale' ? saveSpecialPrices : false,
      });

      setEditingInvoiceId(null);
      setLines([]);
      setDiscountInput('');
      setShowDiscountInput(false);
      setPaidInput('');
      setPaymentAutoMode(true);
      setInstallmentCount(1);
      setPartyId('');
      setCustomerName('');
      setCustomerPhone('');
      setCustomerAddress('');
      setCarrierName('');
      setStutaNumber('');
      setNotes('');
      setSaveSpecialPrices(false);
      if (updated) {
        setArchiveToast(
          updated.type === 'quote'
            ? `تم تعديل عرض السعر #${displayInvNum(updated.invoiceNumber)} بنجاح.`
            : `تم تعديل الفاتورة #${displayInvNum(updated.invoiceNumber)} بنجاح.`
        );
        setSubTab('archive');
        if (shouldPrint) {
          setPrintTemplateOverride(undefined);
          setPrintInvoice(updated);
        }
      }
      return;
    }

    const created = onCreateInvoice({
      type: invoiceType,
      partyId: resolvedPartyId,
      walkInName: customerName.trim() || undefined,
      date,
      dueDate: !isQuote && remainingIQD > 0 ? dueDate : undefined,
      installmentCount: !isQuote && remainingIQD > 0 ? installmentCount : undefined,
      installmentIntervalDays:
        !isQuote && remainingIQD > 0 ? installmentIntervalDays : undefined,
      items: lines,
      discountIQD,
      paidIQD: isQuote ? 0 : paidIQD,
      currencyDisplay: currency,
      carrierName,
      stutaNumber,
      notes,
      updateProductPricesOnPurchase: invoiceType === 'purchase' ? updatePricesOnPurchase : false,
      saveSpecialPrices: invoiceType === 'sale' ? saveSpecialPrices : false,
    });

    setLines([]);
    setDiscountInput('');
    setShowDiscountInput(false);
    setPaidInput('');
    setPaymentAutoMode(true);
    setInstallmentCount(1);
    setPartyId('');
    setCustomerName('');
    setCustomerPhone('');
    setCustomerAddress('');
    setCarrierName('');
    setStutaNumber('');
    setNotes('');
    setSaveSpecialPrices(false);
    setFeedbackMsg(
      isQuote
        ? `تم حفظ عرض السعر #${displayInvNum(created.invoiceNumber)} بنجاح دون التأثير على المخزن أو الحسابات.`
        : invoiceType === 'purchase' && updatePricesOnPurchase
          ? `تم حفظ فاتورة الشراء #${displayInvNum(created.invoiceNumber)} وتحديث المخزون وأسعار الشراء تلقائياً.`
          : `تم حفظ الفاتورة #${displayInvNum(created.invoiceNumber)} وتحديث المخزون والصندوق بنجاح.`
    );

    if (shouldPrint) {
      setPrintTemplateOverride(undefined);
      setPrintInvoice(created);
    }
  };

  const handleStartEditInvoice = (inv: InvoiceRecord) => {
    const linkedParty = inv.partyId
      ? state.parties.find((p) => p.id === inv.partyId) ?? null
      : null;
    setEditingInvoiceId(inv.id);
    setInvoiceType(inv.type);
    setPartyId(inv.partyId ?? '');
    setCustomerName(linkedParty?.name ?? inv.partyName);
    setCustomerPhone(linkedParty?.phone ?? '');
    setCustomerAddress(
      linkedParty && linkedParty.cityOrArea !== 'غير محدد' ? linkedParty.cityOrArea : ''
    );
    setDate(inv.date);
    setLines(inv.items.map((item) => ({ ...item })));
    setDiscountInput(inv.discountIQD > 0 ? String(inv.discountIQD) : '');
    setShowDiscountInput(inv.discountIQD > 0);
    setPaidInput(String(inv.paidIQD));
    setDueDate(inv.dueDate || addDaysIso(inv.date, 30));
    setInstallmentCount(inv.installments?.length || 1);
    setCarrierName(inv.carrierName ?? '');
    setStutaNumber(inv.stutaNumber ?? '');
    setNotes(inv.notes ?? '');
    setSheetInvoice(null);
    setSubTab('create');
  };

  const handleShareInvoice = async (inv: InvoiceRecord) => {
    const linesText = inv.items
      .map(
        (item, idx) =>
          `${idx + 1}. ${item.productName} (${formatNumber(item.quantity, 0)} عدد) = ${formatNumber(item.totalIQD)} د.ع`
      )
      .join('\n');
    const timeStr = formatTimeAr(inv.createdAt);
    const summaryText = [
      `${state.settings.businessName}`,
      `فاتورة #${displayInvNum(inv.invoiceNumber)}`,
      `العميل: ${inv.partyName}`,
      ...(inv.carrierName ? [`ناقل البضاعة: ${inv.carrierName}`] : []),
      ...(inv.stutaNumber ? [`رقم الستوتة: ${inv.stutaNumber}`] : []),
      `الميلادي: ${formatGregorianDateAr(inv.date)}`,
      `الهجري: ${formatHijriDateAr(inv.date)}`,
      ...(timeStr ? [`الساعة: ${timeStr}`] : []),
      `---`,
      linesText,
      `---`,
      `الإجمالي: ${formatNumber(inv.totalIQD)} د.ع`,
      `الواصل: ${formatNumber(inv.paidIQD)} د.ع`,
      `الباقي: ${formatNumber(inv.remainingIQD)} د.ع`,
    ].join('\n');

    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({
          title: `فاتورة #${displayInvNum(inv.invoiceNumber)}`,
          text: summaryText,
        });
        setSheetInvoice(null);
        return;
      }
    } catch {
      // User cancelled share or share failed -> fallback to clipboard
    }

    try {
      await navigator.clipboard.writeText(summaryText);
      setArchiveToast(`تم نسخ تفاصيل الفاتورة #${displayInvNum(inv.invoiceNumber)} للمشاركة.`);
    } catch {
      setArchiveToast('تعذر النسخ التلقائي، يمكنك طباعة الفاتورة أو حفظها.');
    }
    setSheetInvoice(null);
  };

  const handlePayRemaining = (inv: InvoiceRecord) => {
    const tx = onPayInvoiceRemaining({
      invoiceId: inv.id,
      amountIQD: inv.remainingIQD,
      date: todayIsoDate(),
    });
    setSheetInvoice(null);
    if (tx) {
      setPrintVoucher({ tx, partyId: inv.partyId });
    }
  };

  const filteredInvoices = useMemo(() => {
    const q = archiveSearch.trim().toLowerCase();
    return state.invoices
      .filter((inv) => {
        if (archiveFilter === 'sale') return inv.type === 'sale';
        if (archiveFilter === 'quote') return inv.type === 'quote';
        if (archiveFilter === 'purchase') return inv.type === 'purchase';
        if (archiveFilter === 'credit') return inv.type !== 'quote' && inv.remainingIQD > 0;
        if (archiveFilter === 'paid') return inv.type !== 'quote' && inv.remainingIQD === 0;
        return true;
      })
      .filter((inv) => {
        if (!q) return true;
        if (archiveSearchMode === 'number') {
          const plainNum = displayInvNum(inv.invoiceNumber).toLowerCase();
          return (
            inv.invoiceNumber.toLowerCase().includes(q) ||
            plainNum.includes(q.replace(/^#/, ''))
          );
        }
        return (
          inv.partyName.toLowerCase().includes(q) ||
          (inv.carrierName?.toLowerCase().includes(q) ?? false) ||
          (inv.stutaNumber?.toLowerCase().includes(q) ?? false)
        );
      });
  }, [state.invoices, archiveFilter, archiveSearch, archiveSearchMode]);

  const printInvoiceParty = useMemo(() => {
    if (!printInvoice?.partyId) return null;
    return state.parties.find((p) => p.id === printInvoice.partyId) ?? null;
  }, [printInvoice, state.parties]);

  const editingInvoice = useMemo(
    () => (editingInvoiceId ? state.invoices.find((i) => i.id === editingInvoiceId) ?? null : null),
    [editingInvoiceId, state.invoices]
  );

  const draftPreviewInvoice = useMemo<InvoiceRecord | null>(() => {
    if (!showDraftPreview) return null;
    const invNum = editingInvoice
      ? editingInvoice.invoiceNumber
      : invoiceType === 'quote'
        ? `Q-${state.settings.nextQuoteSeq ?? 5001}`
        : `AF-${state.settings.nextInvoiceSeq}`;
    return {
      id: 'draft-preview',
      invoiceNumber: invNum,
      type: invoiceType,
      partyId: selectedParty?.id ?? null,
      partyName:
        selectedParty?.name ||
        customerName.trim() ||
        (invoiceType === 'purchase' ? 'مورد نقدي مباشر' : 'زبون نقدي مباشر'),
      date,
      items: lines,
      subtotalIQD,
      discountIQD,
      totalIQD: netTotalIQD,
      paidIQD,
      remainingIQD,
      previousPartyBalanceIQD: selectedParty?.balanceIQD,
      currencyDisplay: currency,
      carrierName: carrierName.trim() || undefined,
      stutaNumber: stutaNumber.trim() || undefined,
      notes: notes.trim() || undefined,
      createdAt: new Date().toISOString(),
    };
  }, [
    showDraftPreview,
    editingInvoice,
    state.settings.nextInvoiceSeq,
    invoiceType,
    selectedParty,
    customerName,
    date,
    lines,
    subtotalIQD,
    discountIQD,
    netTotalIQD,
    paidIQD,
    remainingIQD,
    currency,
    carrierName,
    stutaNumber,
    notes,
  ]);

  const totalUnitsQty = useMemo(
    () => lines.reduce((sum, l) => sum + l.quantity, 0),
    [lines]
  );

  const saveAction = state.settings.invoiceSaveAction ?? 'both';
  const hasLines = lines.length > 0;

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F4FA] dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* TOFA Top Header */}
      <header className="no-print sticky top-0 z-30 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200/75 dark:border-slate-800 px-4">
        <div className="max-w-lg mx-auto h-full flex items-center justify-between gap-2">
          {/* Right (RTL Start): Back button */}
          <button
            type="button"
            onClick={() => {
              if (editingInvoiceId) {
                setEditingInvoiceId(null);
                setLines([]);
                setDiscountInput('');
                setShowDiscountInput(false);
                setPaidInput('');
                setPartyId('');
                setCustomerName('');
                setCustomerPhone('');
                setCustomerAddress('');
                setCarrierName('');
                setStutaNumber('');
                setNotes('');
                setSubTab('archive');
                return;
              }
              if (onBackToHome) {
                onBackToHome();
              } else if (subTab === 'archive') {
                setSubTab('create');
              }
            }}
            className="p-2 -mr-2 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
            aria-label="رجوع"
          >
            <ChevronRight className="w-6 h-6" />
          </button>

          {/* Center: Title + Count/Invoice # Pill */}
          {subTab === 'create' ? (
            <div key="hdr-title-create" className="flex items-center gap-2.5">
              <h1 className="text-lg font-extrabold text-slate-900 dark:text-white tracking-tight">
                {editingInvoice
                  ? editingInvoice.type === 'quote'
                    ? 'تعديل عرض سعر'
                    : 'تعديل فاتورة'
                  : invoiceType === 'quote'
                    ? 'إنشاء عرض سعر'
                    : invoiceType === 'sale'
                      ? 'إنشاء فاتورة'
                      : 'فاتورة شراء'}
              </h1>
              <span className="px-3 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-sm font-bold tabular-nums">
                #
                {editingInvoice
                  ? displayInvNum(editingInvoice.invoiceNumber)
                  : invoiceType === 'quote'
                    ? `Q-${state.settings.nextQuoteSeq ?? 5001}`
                    : state.settings.nextInvoiceSeq}
              </span>
            </div>
          ) : (
            <div key="hdr-title-archive" className="flex items-center gap-2.5">
              <h1 className="text-lg font-extrabold text-slate-900 dark:text-white tracking-tight">
                قائمة الفواتير
              </h1>
              <span className="px-3 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-sm font-bold tabular-nums">
                {state.invoices.length}
              </span>
            </div>
          )}

          {/* Left (RTL End): Options or Spacer */}
          {subTab === 'create' ? (
            <button
              key="hdr-opt-btn"
              type="button"
              onClick={() => setShowOptionsModal(true)}
              className="p-2 -ml-2 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
              aria-label="خيارات الفاتورة"
              title="خيارات الفاتورة"
            >
              <SlidersHorizontal className="w-5 h-5" />
            </button>
          ) : (
            <div key="hdr-opt-spacer" className="w-10" />
          )}
        </div>
      </header>

      {subTab === 'create' ? (
        <div key="pane-create" className="flex-1 flex flex-col">
          <main className="flex-1 w-full max-w-lg mx-auto px-4 pt-3 pb-36 space-y-4">
            {/* Smart Sale / Quote / Purchase Switcher + Live A4 Preview Strip */}
            <div className="flex items-center gap-2">
              <div
                className="flex-1 grid grid-cols-3 gap-1 p-1 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-[0_2px_8px_rgba(15,23,42,0.03)]"
                role="group"
                aria-label="نوع المستند"
              >
                <button
                  type="button"
                  onClick={() => handleSwitchInvoiceType('sale')}
                  className={`py-2.5 px-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                    invoiceType === 'sale'
                      ? 'bg-[#D4AF37] text-[#050408] shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <ReceiptText className="w-3.5 h-3.5 shrink-0" />
                  <span>مبيعات</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchInvoiceType('quote')}
                  className={`py-2.5 px-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                    invoiceType === 'quote'
                      ? 'bg-[#0C0A14] text-[#F5D061] border border-[#D4AF37] shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  <span>عرض سعر</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchInvoiceType('purchase')}
                  className={`py-2.5 px-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                    invoiceType === 'purchase'
                      ? 'bg-[#0C0A14] text-[#F5D061] border border-[#D4AF37] shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <PackagePlus className="w-3.5 h-3.5 shrink-0" />
                  <span>مشتريات</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (lines.length === 0) {
                    setFeedbackMsg('أضف مادة واحدة على الأقل لمعاينة الفاتورة A4.');
                    return;
                  }
                  setShowDraftPreview(true);
                }}
                className="h-[46px] px-3.5 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] border border-[#D4AF37]/60 text-[#F5D061] hover:bg-[#D4AF37] hover:text-[#050408] text-xs font-extrabold flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer"
                title="معاينة الفاتورة A4"
              >
                <Eye className="w-4 h-4 shrink-0" />
                <span>وصل A4</span>
              </button>
            </div>

            {/* Live Clock + Gregorian & Hijri Calendar Strip */}
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold shadow-[0_2px_8px_rgba(15,23,42,0.03)]">
              <div className="flex items-center gap-1.5 text-[#9A7214] dark:text-[#F5D061] tabular-nums">
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>الساعة: {formatTimeAr(nowIso, true)}</span>
              </div>
              <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300 flex-wrap">
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>{formatGregorianDateAr(date)}</span>
                </span>
                <span className="text-slate-300 dark:text-slate-700">|</span>
                <span className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {formatHijriDateAr(date)}
                </span>
              </div>
            </div>

            {feedbackMsg && (
              <div className="p-3.5 text-xs font-semibold bg-[#D4AF37]/12 dark:bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[#8A6314] dark:text-[#F2C96B] rounded-2xl flex items-center justify-between gap-2">
                <span>{feedbackMsg}</span>
                <button
                  type="button"
                  onClick={() => setFeedbackMsg(null)}
                  className="text-[#9A7214] dark:text-[#F5D061] font-bold hover:underline shrink-0 cursor-pointer"
                >
                  إخفاء
                </button>
              </div>
            )}

            {/* Card 1: Customer Card (العميل) */}
            <section className="bg-white dark:bg-slate-900 rounded-[24px] border border-slate-200/80 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] p-4 sm:p-5">
              <button
                type="button"
                onClick={() => setIsCustomerCardOpen((prev) => !prev)}
                className="w-full flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/35 flex items-center justify-center shrink-0">
                    <User className="w-5 h-5" />
                  </div>
                  <div className="text-right min-w-0">
                    <div className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <span>{invoiceType === 'purchase' ? 'المورد' : 'العميل'}</span>
                      {selectedParty?.isVip && (
                        <Crown className="w-4 h-4 text-[#D4AF37] shrink-0" />
                      )}
                    </div>
                    {selectedParty && (
                      <div className="text-xs font-semibold text-[#9A7214] dark:text-[#F5D061] truncate tabular-nums">
                        رصيد الحساب: {formatNumber(selectedParty.balanceIQD)} د.ع
                      </div>
                    )}
                  </div>
                </div>
                {isCustomerCardOpen ? (
                  <ChevronUp className="w-5 h-5 text-slate-500 shrink-0" />
                ) : (
                  <ChevronDown className="w-5 h-5 text-slate-500 shrink-0" />
                )}
              </button>

              {isCustomerCardOpen && (
                <div className="mt-4 space-y-3">
                  {/* Field 1: اسم حضرة السيد * */}
                  <div className="relative">
                    <div className="flex items-center gap-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-3 focus-within:border-[#D4AF37] transition-colors">
                      <User className="w-5 h-5 text-slate-500 shrink-0" />
                      <input
                        type="text"
                        value={customerName}
                        onFocus={() => setShowPartySuggestions(true)}
                        onBlur={() => {
                          window.setTimeout(() => setShowPartySuggestions(false), 180);
                        }}
                        onChange={(e) => handleCustomerNameChange(e.target.value)}
                        placeholder={
                          invoiceType === 'purchase' ? 'اسم المورد / المعمل *' : 'اسم حضرة السيد *'
                        }
                        className="w-full bg-transparent text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
                      />
                      {customerName && (
                        <button
                          type="button"
                          onClick={() => {
                            setPartyId('');
                            setCustomerName('');
                            setCustomerPhone('');
                            setCustomerAddress('');
                          }}
                          className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                          aria-label="مسح اسم العميل"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    {showPartySuggestions && partySuggestions.length > 0 && (
                      <div className="absolute inset-x-0 top-full mt-1.5 z-20 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-lg max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                        {partySuggestions.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onMouseDown={() => selectExistingParty(p)}
                            className="w-full px-4 py-2.5 text-right hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                {p.name}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {p.phone || 'بدون هاتف'} · {p.cityOrArea}
                              </div>
                            </div>
                            <span
                              className={`text-xs font-bold tabular-nums shrink-0 ${
                                p.balanceIQD > 0
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {formatNumber(p.balanceIQD)} د.ع
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Field 2: الهاتف */}
                  <div className="flex items-center gap-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-3 focus-within:border-[#D4AF37] transition-colors">
                    <Phone className="w-5 h-5 text-slate-500 shrink-0" />
                    <input
                      type="tel"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="الهاتف"
                      className="w-full bg-transparent text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none tabular-nums"
                    />
                  </div>

                  {/* Field 3: العنوان */}
                  <div className="flex items-center gap-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-3 focus-within:border-[#D4AF37] transition-colors">
                    <MapPin className="w-5 h-5 text-slate-500 shrink-0" />
                    <input
                      type="text"
                      value={customerAddress}
                      onChange={(e) => setCustomerAddress(e.target.value)}
                      placeholder="العنوان"
                      className="w-full bg-transparent text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
                    />
                  </div>

                  {/* Field 4 & 5: اسم ناقل البضاعة + رقم الستوتة */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
                    <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-3 focus-within:border-[#D4AF37] transition-colors">
                      <Truck className="w-4 h-4 text-[#9A7214] dark:text-[#F5D061] shrink-0" />
                      <input
                        type="text"
                        value={carrierName}
                        onChange={(e) => setCarrierName(e.target.value)}
                        placeholder="اسم ناقل البضاعة"
                        className="w-full bg-transparent text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-3 focus-within:border-[#D4AF37] transition-colors">
                      <Hash className="w-4 h-4 text-[#9A7214] dark:text-[#F5D061] shrink-0" />
                      <input
                        type="text"
                        value={stutaNumber}
                        onChange={(e) => setStutaNumber(e.target.value)}
                        placeholder="رقم الستوتة"
                        className="w-full bg-transparent text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Card 2: Items Card (المواد) */}
            <section className="bg-white dark:bg-slate-900 rounded-[24px] border border-slate-200/80 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] overflow-hidden">
              <div className="px-5 py-4 flex items-center justify-between border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                    {invoiceType === 'purchase' ? 'مواد الشراء' : 'المواد'}
                  </h2>
                  {hasLines && (
                    <span className="px-2 py-0.5 text-xs font-bold rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 tabular-nums">
                      {lines.length}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowScanner(true)}
                    className="p-2 text-slate-700 dark:text-[#F5D061] hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                    aria-label="مسح الباركود"
                    title="مسح الباركود"
                  >
                    <QrCode className="w-6 h-6" />
                  </button>

                  <button
                    type="button"
                    onClick={() => openAddItemModal()}
                    className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl font-extrabold text-sm transition-colors cursor-pointer ${
                      invoiceType === 'purchase'
                        ? 'bg-[#0C0A14] hover:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/70'
                        : 'bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408]'
                    }`}
                  >
                    <Plus className="w-4 h-4" />
                    <span>{invoiceType === 'purchase' ? 'إضافة للمشتريات' : 'إضافة'}</span>
                  </button>
                </div>
              </div>

              {/* Smart Purchase Bar inside Items Card */}
              {invoiceType === 'purchase' && (
                <div
                  key="purchase-smart-strip"
                  className="px-4 py-2.5 bg-[#FAF6EA] dark:bg-amber-950/20 border-b border-[#D4AF37]/40 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <label className="inline-flex items-center gap-2 font-bold text-slate-800 dark:text-amber-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={updatePricesOnPurchase}
                      onChange={(e) => setUpdatePricesOnPurchase(e.target.checked)}
                      className="rounded border-amber-500 text-amber-600 focus:ring-amber-500"
                    />
                    <span>تحديث سعر الشراء في المخزن تلقائياً</span>
                  </label>
                  {hasLines && (
                    <span className="font-extrabold text-[#8B6210] dark:text-[#F2C96B] tabular-nums">
                      + {formatNumber(totalUnitsQty, 0)} عدد للمخزن
                    </span>
                  )}
                </div>
              )}

              {lines.length === 0 ? (
                <div key="empty-lines" className="py-10 px-4 flex flex-col items-center justify-center gap-3 text-center">
                  <ShoppingCart className="w-12 h-12 text-slate-700 dark:text-slate-300 stroke-[2.1]" />
                  <p className="text-base font-extrabold text-slate-900 dark:text-white">
                    {invoiceType === 'purchase' ? 'لم تُضف مواد مشتريات بعد' : 'لا توجد مواد'}
                  </p>
                </div>
              ) : (
                <div key="lines-list" className="divide-y divide-slate-100 dark:divide-slate-800">
                  {lines.map((line, idx) => (
                    <button
                      key={`${line.productId}-${idx}`}
                      type="button"
                      onClick={() => openEditLineModal(idx)}
                      className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-right hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                          {line.productName}
                        </div>
                        <div className="text-sm font-medium text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                          {formatNumber(line.quantity, 0)} عدد × {formatNumber(line.unitPriceIQD)}
                        </div>
                        {line.note && (
                          <div className="text-xs text-[#9A7214] dark:text-[#F5D061] mt-0.5 truncate">
                            {line.note}
                          </div>
                        )}
                      </div>

                      <div className="text-base font-extrabold text-slate-900 dark:text-white tabular-nums shrink-0">
                        {formatNumber(line.totalIQD)} د.ع
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Card 3: Totals & Payment Card */}
            <section className="bg-white dark:bg-slate-900 rounded-[24px] border border-slate-200/80 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-base font-medium text-slate-500 dark:text-slate-400">
                  المجموع
                </span>
                <span className="text-xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {formatNumber(netTotalIQD)} د.ع
                </span>
              </div>

              {state.settings.enableDiscount !== false && (
                <div>
                  {!showDiscountInput && discountIQD === 0 ? (
                    <div key="discount-trigger" className="flex justify-start">
                      <button
                        type="button"
                        onClick={() => setShowDiscountInput(true)}
                        className="inline-flex items-center gap-1.5 text-sm font-bold text-[#9A7214] dark:text-[#F5D061] hover:underline cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>إضافة خصم</span>
                      </button>
                    </div>
                  ) : (
                    <div key="discount-editor" className="space-y-1.5">
                      <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-4 py-3 focus-within:border-[#D4AF37] transition-colors">
                        <span className="text-sm font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                          الخصم
                        </span>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={discountInput}
                          onChange={(e) => setDiscountInput(e.target.value)}
                          placeholder="0"
                          dir="ltr"
                          className="flex-1 bg-transparent text-left text-base font-bold text-slate-900 dark:text-white tabular-nums focus:outline-none"
                        />
                        <span className="text-xs font-bold text-slate-400 shrink-0">د.ع</span>
                        <button
                          type="button"
                          onClick={() => {
                            setDiscountInput('');
                            setShowDiscountInput(false);
                          }}
                          className="p-1 text-slate-400 hover:text-red-500 cursor-pointer"
                          aria-label="إلغاء الخصم"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      {discountIQD > 0 && (
                        <div className="text-xs text-slate-500 flex justify-between px-1 tabular-nums">
                          <span>المجموع قبل الخصم</span>
                          <span>{formatNumber(subtotalIQD)} د.ع</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Floating-label الواصل input box (hidden for quotes) */}
              {invoiceType === 'quote' ? (
                <div className="p-3.5 rounded-2xl bg-[#0C0A14]/5 dark:bg-[#D4AF37]/10 border border-[#D4AF37]/35 text-xs font-bold text-[#8A6314] dark:text-[#F2C96B]">
                  عرض سعر استرشادي — لا يؤثر على المخزن أو حساب العميل ويمكن تحويله لفاتورة بيع لاحقاً.
                </div>
              ) : (
                <>
                  <div className="space-y-3">
                    <div className="relative pt-2">
                      <label
                        htmlFor="invoice-paid-input"
                        className="absolute right-4 top-0 px-1.5 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-500 dark:text-slate-400 z-10"
                      >
                        {invoiceType === 'purchase' ? 'المدفوع للمورد' : 'الواصل'}
                      </label>
                      <div className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-transparent px-4 py-3.5 focus-within:border-[#D4AF37] transition-colors">
                        <input
                          id="invoice-paid-input"
                          type="number"
                          min="0"
                          step="any"
                          value={paidInput}
                          onChange={(e) => {
                            setPaymentAutoMode(false);
                            setPaidInput(e.target.value);
                          }}
                          placeholder="0"
                          dir="ltr"
                          className="w-full bg-transparent text-center text-lg font-extrabold text-slate-900 dark:text-white tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-start gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentAutoMode(true);
                          setPaidInput(String(netTotalIQD));
                        }}
                        className={`px-4 py-2 rounded-xl border text-sm font-bold transition-colors cursor-pointer ${
                          hasLines && remainingIQD === 0
                            ? 'border-[#D4AF37] bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408]'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        كامل المبلغ
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentAutoMode(false);
                          setPaidInput('0');
                        }}
                        className={`px-4 py-2 rounded-xl border text-sm font-bold transition-colors cursor-pointer ${
                          hasLines && paidIQD === 0
                            ? 'border-[#D4AF37] bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408]'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        آجل
                      </button>
                    </div>
                  </div>

                  <div className="border-t border-slate-100 dark:border-slate-800 pt-3 flex items-center justify-between">
                    <span className="text-base font-medium text-slate-500 dark:text-slate-400">
                      {invoiceType === 'purchase' ? 'المتبقي للمورد' : 'الباقي'}
                    </span>
                    <span
                      className={`text-lg font-extrabold tabular-nums ${
                        remainingIQD > 0
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {formatNumber(remainingIQD)} د.ع
                    </span>
                  </div>

                  {/* Installments schedule if remainingIQD > 0 */}
                  {remainingIQD > 0 && (
                    <div className="p-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-2.5 text-xs">
                      <div className="font-bold text-slate-700 dark:text-slate-300">
                        جدولة المتبقي (الاستحقاق والأقساط)
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-1">
                            تاريخ الاستحقاق
                          </label>
                          <input
                            type="date"
                            value={dueDate}
                            onChange={(e) => setDueDate(e.target.value)}
                            className="w-full px-2.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-1">عدد الأقساط</label>
                          <select
                            value={installmentCount}
                            onChange={(e) => setInstallmentCount(Number(e.target.value))}
                            className="w-full px-2.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl"
                          >
                            <option value={1}>دفعة واحدة</option>
                            <option value={2}>قسطين (2)</option>
                            <option value={3}>3 أقساط</option>
                            <option value={4}>4 أقساط</option>
                            <option value={6}>6 أقساط</option>
                          </select>
                        </div>
                      </div>
                      {installmentCount > 1 && (
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="text-[11px] text-slate-500">كل:</span>
                          <select
                            value={installmentIntervalDays}
                            onChange={(e) => setInstallmentIntervalDays(Number(e.target.value))}
                            className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                          >
                            <option value={7}>أسبوع</option>
                            <option value={15}>نصف شهر</option>
                            <option value={30}>شهر</option>
                          </select>
                          <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                            القسط ≈ {formatNumber(Math.round(remainingIQD / installmentCount))} د.ع
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {selectedParty && hasLines && (
                    <div className="pt-2 border-t border-dashed border-slate-200 dark:border-slate-800 text-xs space-y-1 tabular-nums">
                      <div className="flex justify-between text-slate-500">
                        <span>الدين السابق للحساب</span>
                        <span>{formatNumber(selectedParty.balanceIQD)} د.ع</span>
                      </div>
                      <div className="flex justify-between font-bold text-slate-900 dark:text-white">
                        <span>الرصيد الكلي بعد الفاتورة</span>
                        <span>{formatNumber(projectedBalanceIQD)} د.ع</span>
                      </div>
                    </div>
                  )}

                  {selectedParty && invoiceType === 'sale' && hasLines && (
                    <label className="flex items-center gap-2.5 pt-1 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={saveSpecialPrices}
                        onChange={(e) => setSaveSpecialPrices(e.target.checked)}
                        className="rounded border-slate-300 text-[#D4AF37]"
                      />
                      <span>
                        حفظ أسعار المواد هذه كأسعار خاصة لـ ({selectedParty.name})
                      </span>
                    </label>
                  )}

                  {exceedsCreditLimit && (
                    <div className="flex items-center gap-2 p-3 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-2xl">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>تنبيه: الرصيد الكلي يتجاوز سقف الدين المحدد لهذا العميل.</span>
                    </div>
                  )}
                </>
              )}
            </section>
          </main>

          {/* Bottom Sticky Action Buttons */}
          <div className="no-print fixed bottom-0 inset-x-0 z-20 bg-[#F6F4FA]/95 dark:bg-slate-950/95 backdrop-blur border-t border-slate-200/70 dark:border-slate-800 px-4 py-3">
            <div className="max-w-lg mx-auto space-y-2.5">
              {saveAction !== 'save_only' && (
                <button
                  type="button"
                  onClick={() => handleSubmitInvoice(true)}
                  className={`w-full h-12 rounded-2xl font-extrabold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    hasLines
                      ? invoiceType === 'purchase' || invoiceType === 'quote'
                        ? 'bg-[#0C0A14] hover:bg-[#140E24] text-[#F5D061] border border-[#D4AF37] shadow-sm'
                        : 'bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] shadow-sm'
                      : 'bg-[#E2E4EA] dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Printer className="w-4 h-4" />
                  <span>
                    {editingInvoice
                      ? 'حفظ التعديلات والطباعة'
                      : invoiceType === 'quote'
                        ? 'حفظ وطباعة عرض السعر'
                        : invoiceType === 'purchase'
                          ? 'شراء وطباعة الفاتورة A4'
                          : 'بيع وطباعة الفاتورة'}
                  </span>
                </button>
              )}

              {saveAction !== 'sell_and_print' && (
                <button
                  type="button"
                  onClick={() => handleSubmitInvoice(false)}
                  className={`w-full h-12 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-extrabold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    hasLines
                      ? 'text-slate-900 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  <Save className="w-4 h-4" />
                  <span>
                    {invoiceType === 'quote'
                      ? 'حفظ عرض السعر فقط'
                      : invoiceType === 'purchase'
                        ? 'حفظ الشراء بدون طباعة'
                        : 'حفظ بدون طباعة'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Invoices Archive (قائمة الفواتير) */
        <main key="pane-archive" className="flex-1 w-full max-w-lg mx-auto px-4 pt-4 pb-10 space-y-4">
          {archiveToast && (
            <div className="p-3.5 text-xs font-semibold bg-[#D4AF37]/12 dark:bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[#8A6314] dark:text-[#F2C96B] rounded-2xl flex items-center justify-between gap-2">
              <span>{archiveToast}</span>
              <button
                type="button"
                onClick={() => setArchiveToast(null)}
                className="text-[#9A7214] dark:text-[#F5D061] font-bold hover:underline shrink-0 cursor-pointer"
              >
                إخفاء
              </button>
            </div>
          )}

          {/* Search Mode Toggle */}
          <div className="flex justify-end">
            <div className="inline-flex items-center rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 overflow-hidden">
              <button
                type="button"
                onClick={() => setArchiveSearchMode('customer')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-[14px] transition-colors cursor-pointer ${
                  archiveSearchMode === 'customer'
                    ? 'bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408]'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {archiveSearchMode === 'customer' && <Check className="w-3.5 h-3.5" />}
                <span>بحث بالعميل</span>
              </button>
              <button
                type="button"
                onClick={() => setArchiveSearchMode('number')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-[14px] transition-colors cursor-pointer ${
                  archiveSearchMode === 'number'
                    ? 'bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408]'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {archiveSearchMode === 'number' ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Hash className="w-3.5 h-3.5" />
                )}
                <span>رقم الفاتورة</span>
              </button>
            </div>
          </div>

          {/* Search Input */}
          <div className="flex items-center gap-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3.5 focus-within:border-[#D4AF37] transition-colors">
            <Search className="w-5 h-5 text-slate-400 shrink-0" />
            <input
              type="text"
              value={archiveSearch}
              onChange={(e) => setArchiveSearch(e.target.value)}
              placeholder={
                archiveSearchMode === 'customer' ? 'ابحث عن عميل...' : 'ابحث برقم الفاتورة...'
              }
              className="w-full bg-transparent text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
            />
            {archiveSearch && (
              <button
                type="button"
                onClick={() => setArchiveSearch('')}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label="مسح البحث"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Count & Filter Header Strip */}
          <div className="flex items-center justify-between px-1 relative">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-slate-600 dark:text-slate-300">الفواتير</span>
              <span className="px-2.5 py-0.5 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold tabular-nums">
                {filteredInvoices.length}
              </span>
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => setShowFilterMenu((prev) => !prev)}
                className="inline-flex items-center gap-1 text-sm font-bold text-[#9A7214] dark:text-[#F5D061] cursor-pointer"
              >
                <span>
                  {archiveFilter === 'all'
                    ? 'عرض الكل'
                    : archiveFilter === 'sale'
                      ? 'المبيعات'
                      : archiveFilter === 'quote'
                        ? 'عروض الأسعار'
                        : archiveFilter === 'purchase'
                          ? 'المشتريات'
                          : archiveFilter === 'credit'
                            ? 'الآجل (دين)'
                            : 'المسددة'}
                </span>
                <ChevronDown className="w-4 h-4" />
              </button>

              {showFilterMenu && (
                <div className="absolute left-0 top-full mt-1.5 z-30 w-44 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-lg overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                  {(
                    [
                      { id: 'all', label: 'عرض الكل' },
                      { id: 'sale', label: 'المبيعات' },
                      { id: 'quote', label: 'عروض الأسعار' },
                      { id: 'purchase', label: 'المشتريات' },
                      { id: 'credit', label: 'الآجل (دين)' },
                      { id: 'paid', label: 'المسددة' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setArchiveFilter(opt.id);
                        setShowFilterMenu(false);
                      }}
                      className={`w-full px-3.5 py-2.5 text-right text-xs font-bold flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer ${
                        archiveFilter === opt.id
                          ? 'text-[#9A7214] dark:text-[#F5D061] bg-[#D4AF37]/12'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {archiveFilter === opt.id && <Check className="w-3.5 h-3.5" />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Invoice Cards List */}
          {filteredInvoices.length === 0 ? (
            <div key="empty-archive" className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/80 dark:border-slate-800 p-10 text-center space-y-2">
              <FileText className="w-10 h-10 text-slate-400 mx-auto" />
              <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
                لا توجد فواتير مطابقة للبحث.
              </p>
            </div>
          ) : (
            <div key="archive-list" className="space-y-3">
              {filteredInvoices.map((inv) => {
                const isCredit = inv.remainingIQD > 0;
                const linkedReceipts = state.transactions
                  .filter(
                    (t) =>
                      t.kind === 'payment_in' &&
                      Boolean(t.receiptNumber) &&
                      (t.invoiceId === inv.id ||
                        t.appliedInvoices?.some((a) => a.invoiceId === inv.id))
                  )
                  .sort((a, b) => (a.receiptNumber ?? 0) - (b.receiptNumber ?? 0));
                return (
                  <button
                    key={inv.id}
                    type="button"
                    onClick={() => {
                      setConfirmDeleteSheetId(null);
                      setSheetInvoice(inv);
                    }}
                    className="w-full text-right bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/80 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] p-4 hover:border-[#D4AF37]/60 transition-all active:scale-[0.99] cursor-pointer"
                  >
                    {/* Top row: Customer name + Total */}
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                        {inv.partyName}
                      </span>
                      <span className="text-base font-extrabold text-slate-900 dark:text-white tabular-nums shrink-0">
                        {formatNumber(inv.totalIQD)} د.ع
                      </span>
                    </div>

                    {/* Middle row: Badges + #num + Date & Time */}
                    <div className="flex items-center justify-between gap-2 mt-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {inv.type === 'quote' && (
                          <span className="px-2.5 py-0.5 rounded-lg bg-[#0C0A14] text-[#F5D061] border border-[#D4AF37]/40 text-xs font-extrabold">
                            عرض سعر
                          </span>
                        )}
                        {inv.convertedInvoiceNumber && (
                          <span className="px-2.5 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
                            محوّل #{displayInvNum(inv.convertedInvoiceNumber)}
                          </span>
                        )}
                        {inv.type !== 'quote' && isCredit && (
                          <span className="px-2.5 py-0.5 rounded-lg bg-[#FCECEC] dark:bg-red-950/60 text-red-600 dark:text-red-400 text-xs font-bold">
                            دين
                          </span>
                        )}
                        {inv.isEdited && (
                          <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold">
                            معدّلة
                          </span>
                        )}
                        {inv.type === 'purchase' && (
                          <span className="px-2.5 py-0.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 text-xs font-bold">
                            شراء
                          </span>
                        )}
                        <span className="text-sm font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                          #{displayInvNum(inv.invoiceNumber)}
                        </span>
                      </div>

                      <div className="text-left shrink-0">
                        <div className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatInvDateTime(inv.date, inv.createdAt)}
                        </div>
                        <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {formatHijriDateAr(inv.date)}
                        </div>
                      </div>
                    </div>

                    {(inv.carrierName || inv.stutaNumber) && (
                      <div className="flex items-center gap-2 flex-wrap mt-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-[#8B6210] dark:text-[#F2C96B]">
                          <Truck className="w-3 h-3" />
                          <span>
                            {inv.carrierName ? `الناقل: ${inv.carrierName}` : 'نقل بضاعة'}
                            {inv.stutaNumber ? ` · ستوتة: ${inv.stutaNumber}` : ''}
                          </span>
                        </span>
                      </div>
                    )}

                    {linkedReceipts.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap mt-2">
                        {linkedReceipts.map((r) => {
                          const appEntry = r.appliedInvoices?.find((a) => a.invoiceId === inv.id);
                          const shownAmt = appEntry ? appEntry.amountIQD : r.amountIQD;
                          return (
                            <span
                              key={r.id}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/45 border border-emerald-200 dark:border-emerald-800/60 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums"
                            >
                              <span>وصل {r.receiptNumber}</span>
                              <span>·</span>
                              <span>{formatNumber(shownAmt)} د.ع</span>
                            </span>
                          );
                        })}
                      </div>
                    )}

                    <div className="border-t border-slate-100 dark:border-slate-800 my-3" />

                    {/* Bottom row: Paid + Remaining */}
                    <div className="flex items-center justify-between gap-2 text-sm">
                      {inv.type === 'quote' ? (
                        <>
                          <span className="font-medium text-slate-500 dark:text-slate-400">
                            {inv.items.length} مواد
                          </span>
                          <span className="font-bold text-[#9A7214] dark:text-[#F5D061]">
                            عرض سعر استرشادي
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                            الواصل {formatNumber(inv.paidIQD)} د.ع
                          </span>
                          {isCredit ? (
                            <span className="font-bold text-red-600 dark:text-red-400 tabular-nums">
                              الباقي {formatNumber(inv.remainingIQD)} د.ع
                            </span>
                          ) : (
                            <span className="font-bold text-emerald-600 dark:text-emerald-400">
                              ✓ مسددة
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </main>
      )}

      {/* Invoice Bottom Action Sheet matching IMG_5552 */}
      {sheetInvoice && (
        <div
          key={`sheet-${sheetInvoice.id}`}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 p-0 sm:p-4"
          onClick={() => {
            setSheetInvoice(null);
            setConfirmDeleteSheetId(null);
          }}
        >
          <div
            className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-t-[28px] sm:rounded-[28px] px-5 pt-3 pb-7 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto" />

            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
                  فاتورة #{displayInvNum(sheetInvoice.invoiceNumber)}
                </h3>
                <p className="text-sm font-medium text-slate-500 dark:text-slate-400 mt-0.5">
                  {sheetInvoice.partyName}
                </p>
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                  {formatGregorianDateAr(sheetInvoice.date)} ·{' '}
                  <span className="text-emerald-700 dark:text-emerald-400">
                    {formatHijriDateAr(sheetInvoice.date)}
                  </span>
                  {formatTimeAr(sheetInvoice.createdAt)
                    ? ` · ${formatTimeAr(sheetInvoice.createdAt)}`
                    : ''}
                </p>
                {(sheetInvoice.carrierName || sheetInvoice.stutaNumber) && (
                  <p className="text-xs font-bold text-[#9A7214] dark:text-[#F5D061] mt-1 inline-flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5" />
                    <span>
                      {sheetInvoice.carrierName ? `ناقل البضاعة: ${sheetInvoice.carrierName}` : ''}
                      {sheetInvoice.carrierName && sheetInvoice.stutaNumber ? ' · ' : ''}
                      {sheetInvoice.stutaNumber ? `رقم الستوتة: ${sheetInvoice.stutaNumber}` : ''}
                    </span>
                  </p>
                )}
              </div>

              {sheetInvoice.type !== 'quote' && sheetInvoice.remainingIQD > 0 && (
                <button
                  type="button"
                  onClick={() => handlePayRemaining(sheetInvoice)}
                  className="px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold cursor-pointer"
                >
                  تسديد المتبقي ({formatNumber(sheetInvoice.remainingIQD)} د.ع)
                </button>
              )}
            </div>

            {(() => {
              const sheetReceipts = state.transactions
                .filter(
                  (t) =>
                    t.kind === 'payment_in' &&
                    Boolean(t.receiptNumber) &&
                    (t.invoiceId === sheetInvoice.id ||
                      t.appliedInvoices?.some((a) => a.invoiceId === sheetInvoice.id))
                )
                .sort((a, b) => (a.receiptNumber ?? 0) - (b.receiptNumber ?? 0));
              if (sheetReceipts.length === 0) return null;
              return (
                <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 p-3 space-y-2">
                  <div className="text-[11px] font-extrabold text-emerald-800 dark:text-emerald-300">
                    الوصولات المسددة ضمن هذه الفاتورة ({sheetReceipts.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {sheetReceipts.map((r) => {
                      const appEntry = r.appliedInvoices?.find(
                        (a) => a.invoiceId === sheetInvoice.id
                      );
                      const amt = appEntry ? appEntry.amountIQD : r.amountIQD;
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => {
                            const pid = sheetInvoice.partyId;
                            setSheetInvoice(null);
                            setPrintVoucher({ tx: r, partyId: pid });
                          }}
                          className="px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/60 cursor-pointer tabular-nums"
                        >
                          وصل {r.receiptNumber} · {formatNumber(amt)} د.ع
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            <div className="space-y-2.5">
              {/* 0. تحويل عرض السعر إلى فاتورة بيع */}
              {sheetInvoice.type === 'quote' &&
                !sheetInvoice.convertedInvoiceNumber &&
                onConvertQuoteToSale && (
                  <button
                    type="button"
                    onClick={() => {
                      const saleInv = onConvertQuoteToSale(sheetInvoice.id);
                      setSheetInvoice(null);
                      if (saleInv) {
                        setArchiveToast(
                          `تم تحويل عرض السعر #${displayInvNum(sheetInvoice.invoiceNumber)} إلى فاتورة بيع #${displayInvNum(saleInv.invoiceNumber)}.`
                        );
                        setPrintTemplateOverride(undefined);
                        setPrintInvoice(saleInv);
                      }
                    }}
                    className="w-full h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
                  >
                    <ArrowRightLeft className="w-4 h-4" />
                    <span>تحويل إلى فاتورة بيع معتمدة</span>
                  </button>
                )}

              {/* 1. طباعة + إرسال عبر واتساب */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    const target = sheetInvoice;
                    setSheetInvoice(null);
                    setPrintTemplateOverride(undefined);
                    setPrintInvoice(target);
                  }}
                  className="h-12 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] font-extrabold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>طباعة</span>
                </button>

                {(() => {
                  const linkedParty = sheetInvoice.partyId
                    ? state.parties.find((p) => p.id === sheetInvoice.partyId)
                    : undefined;
                  const waText = buildInvoiceWhatsAppText({
                    businessName: state.settings.businessName,
                    businessPhone: state.settings.phone,
                    invoiceNumber: sheetInvoice.invoiceNumber,
                    type: sheetInvoice.type,
                    partyName: sheetInvoice.partyName,
                    date: sheetInvoice.date,
                    totalIQD: sheetInvoice.totalIQD,
                    paidIQD: sheetInvoice.paidIQD,
                    remainingIQD: sheetInvoice.remainingIQD,
                    itemsCount: sheetInvoice.items.length,
                    currency,
                    usdToIqdRate: state.settings.usdToIqdRate,
                    itemsSummary: sheetInvoice.items.map(
                      (i) =>
                        `• ${i.productName} × ${formatNumber(i.quantity, 0)} = ${formatMoney(i.totalIQD, currency, state.settings.usdToIqdRate)}`
                    ),
                  });
                  return (
                    <a
                      href={buildWhatsAppTextUrl(linkedParty?.phone, waText)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>إرسال واتساب</span>
                    </a>
                  );
                })()}
              </div>

              {/* 1b. سند تجهيز وتحميل للسائق (بدون أسعار) */}
              {(sheetInvoice.type === 'sale' || sheetInvoice.type === 'quote') && (
                <button
                  type="button"
                  onClick={() => {
                    const target = sheetInvoice;
                    setSheetInvoice(null);
                    setPrintTemplateOverride('picking-slip');
                    setPrintInvoice(target);
                  }}
                  className="w-full h-12 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] hover:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/45 font-extrabold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Truck className="w-4 h-4" />
                  <span>سند تجهيز للسائق (بدون أسعار)</span>
                </button>
              )}

              {/* 2. مشاركة الفاتورة */}
              <button
                type="button"
                onClick={() => handleShareInvoice(sheetInvoice)}
                className="w-full h-12 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-[#D4AF37]/60 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#9A7214] dark:text-[#F5D061] font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
                <span>مشاركة / نسخ النص</span>
              </button>

              {/* 3. تعديل الفاتورة */}
              <button
                type="button"
                onClick={() => handleStartEditInvoice(sheetInvoice)}
                className="w-full h-12 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-[#D4AF37]/60 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#9A7214] dark:text-[#F5D061] font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Pencil className="w-4 h-4" />
                <span>{sheetInvoice.type === 'quote' ? 'تعديل عرض السعر' : 'تعديل الفاتورة'}</span>
              </button>

              {/* 4. إرجاع بيع */}
              {sheetInvoice.type === 'sale' && onOpenReturnForInvoice && (
                <button
                  type="button"
                  onClick={() => {
                    const id = sheetInvoice.id;
                    setSheetInvoice(null);
                    onOpenReturnForInvoice(id);
                  }}
                  className="w-full h-12 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-[#D4AF37]/60 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#9A7214] dark:text-[#F5D061] font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>إرجاع بيع</span>
                </button>
              )}

              {/* 5. كشف حساب الطرف */}
              <button
                type="button"
                onClick={() => {
                  if (sheetInvoice.partyId && onOpenPartyStatement) {
                    const pid = sheetInvoice.partyId;
                    setSheetInvoice(null);
                    onOpenPartyStatement(pid);
                  } else {
                    setSheetInvoice(null);
                    setArchiveToast(
                      sheetInvoice.type === 'purchase'
                        ? 'هذه الفاتورة لمورد نقدي غير مسجل في سجل الحسابات.'
                        : 'هذه الفاتورة لزبون نقدي غير مسجل في سجل العملاء.'
                    );
                  }
                }}
                className="w-full h-12 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-[#D4AF37]/60 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#9A7214] dark:text-[#F5D061] font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <ReceiptText className="w-4 h-4" />
                <span>
                  {sheetInvoice.type === 'purchase' ? 'كشف حساب المورد' : 'كشف حساب العميل'}
                </span>
              </button>

              {/* 6. حذف الفاتورة */}
              {confirmDeleteSheetId === sheetInvoice.id ? (
                <div key="confirm-del" className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteInvoice(sheetInvoice.id);
                      setConfirmDeleteSheetId(null);
                      setSheetInvoice(null);
                      setArchiveToast('تم حذف الفاتورة وعكس آثارها على المخزون والحسابات.');
                    }}
                    className="h-12 rounded-2xl bg-red-600 hover:bg-red-700 text-white font-extrabold text-sm cursor-pointer"
                  >
                    تأكيد الحذف
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteSheetId(null)}
                    className="h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-sm cursor-pointer"
                  >
                    تراجع
                  </button>
                </div>
              ) : (
                <button
                  key="ask-del"
                  type="button"
                  onClick={() => setConfirmDeleteSheetId(sheetInvoice.id)}
                  className="w-full h-12 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-red-50/50 dark:hover:bg-red-950/30 text-red-600 dark:text-red-400 font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>حذف الفاتورة</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add Item Dialog matching IMG_5556 */}
      {showAddItemModal && (
        <div
          key="add-item-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          onClick={() => setShowAddItemModal(false)}
        >
          <form
            onSubmit={handleConfirmAddItem}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[400px] bg-white dark:bg-slate-900 rounded-[28px] shadow-2xl p-6 space-y-4"
          >
            {/* 1. Item Name Search / Custom Entry */}
            <div className="relative">
              <div className="flex items-center gap-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-4 py-3.5 focus-within:border-[#D4AF37] transition-colors">
                <Search className="w-5 h-5 text-slate-600 dark:text-slate-400 shrink-0" />
                <input
                  type="text"
                  required
                  value={modalItemName}
                  onFocus={() => setShowItemSuggestions(true)}
                  onBlur={() => {
                    window.setTimeout(() => setShowItemSuggestions(false), 180);
                  }}
                  onChange={(e) => {
                    const val = e.target.value;
                    setModalItemName(val);
                    if (modalSelectedProductId) {
                      const currentProd = state.products.find(
                        (p) => p.id === modalSelectedProductId
                      );
                      if (!currentProd || currentProd.name !== val) {
                        setModalSelectedProductId(null);
                      }
                    }
                    setShowItemSuggestions(true);
                  }}
                  placeholder="اسم المادة *"
                  className="w-full bg-transparent text-base font-medium text-slate-900 dark:text-white placeholder:text-slate-500 focus:outline-none"
                  autoFocus
                />
                {modalItemName && (
                  <button
                    type="button"
                    onClick={() => {
                      setModalItemName('');
                      setModalSelectedProductId(null);
                      setModalPrice('');
                      setShowItemSuggestions(true);
                    }}
                    className="p-0.5 text-slate-400 hover:text-slate-600 cursor-pointer shrink-0"
                    aria-label="مسح اسم المادة"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {showItemSuggestions && matchingProducts.length > 0 && (
                <div className="absolute inset-x-0 top-full mt-1.5 z-30 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {matchingProducts.slice(0, 12).map((prod) => {
                    const specialPrice =
                      invoiceType !== 'purchase'
                        ? selectedParty?.specialPricesByProduct?.[prod.id]
                        : undefined;
                    const unitPrice =
                      invoiceType === 'purchase'
                        ? prod.costPriceIQD
                        : specialPrice ?? prod.sellPriceIQD;
                    return (
                      <button
                        key={prod.id}
                        type="button"
                        onMouseDown={() => {
                          setModalSelectedProductId(prod.id);
                          setModalItemName(prod.name);
                          setModalPrice(unitPrice > 0 ? String(unitPrice) : '');
                          setShowItemSuggestions(false);
                        }}
                        className="w-full px-4 py-2.5 text-right hover:bg-[#D4AF37]/10 dark:hover:bg-slate-800 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                            {prod.name}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate tabular-nums">
                            المتوفر: {formatNumber(prod.stockQty, 0)} عدد
                            {prod.origin ? ` · ${prod.origin}` : ''}
                            {specialPrice ? ' · سعر خاص للعميل' : ''}
                          </div>
                        </div>
                        <span className="text-xs font-extrabold text-[#9A7214] dark:text-[#F5D061] tabular-nums shrink-0">
                          {unitPrice > 0 ? `${formatNumber(unitPrice)} د.ع` : 'بلا سعر'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 2. Quantity Stepper Row (Count >= 1 only) */}
            <div className="flex items-center justify-between rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-4 py-3">
              <button
                type="button"
                onClick={() => {
                  const cur = Math.round(Number(modalQty) || 1);
                  const next = cur > 1 ? cur - 1 : 1;
                  setModalQty(String(next));
                }}
                className="p-1 text-[#9A7214] dark:text-[#F5D061] hover:bg-[#D4AF37]/12 rounded-full transition-colors cursor-pointer"
                aria-label="إنقاص العدد"
              >
                <CircleMinus className="w-6 h-6" strokeWidth={1.75} />
              </button>

              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={modalQty}
                  onChange={(e) => {
                    const cleaned = e.target.value.replace(/[^\d]/g, '');
                    setModalQty(cleaned);
                  }}
                  onBlur={() => {
                    const parsed = Math.max(1, Math.round(Number(modalQty) || 1));
                    setModalQty(String(parsed));
                  }}
                  dir="ltr"
                  className="w-20 bg-transparent text-center text-lg font-extrabold text-[#9A7214] dark:text-[#F5D061] tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
                <span className="text-xs font-bold text-slate-400">عدد</span>
              </div>

              <button
                type="button"
                onClick={() => {
                  const cur = Math.max(0, Math.round(Number(modalQty) || 0));
                  const next = Math.max(1, cur + 1);
                  setModalQty(String(next));
                }}
                className="p-1 text-[#9A7214] dark:text-[#F5D061] hover:bg-[#D4AF37]/12 rounded-full transition-colors cursor-pointer"
                aria-label="زيادة العدد"
              >
                <CirclePlus className="w-6 h-6" strokeWidth={1.75} />
              </button>
            </div>

            {/* 3. Unit Price Input */}
            <div className="flex items-center gap-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-4 py-3.5 focus-within:border-[#D4AF37] transition-colors">
              <Banknote className="w-5 h-5 text-slate-600 dark:text-slate-400 shrink-0" />
              <input
                type="number"
                min="0"
                step="any"
                value={modalPrice}
                onChange={(e) => setModalPrice(e.target.value)}
                placeholder="السعر"
                className="w-full bg-transparent text-base font-medium text-slate-900 dark:text-white placeholder:text-slate-500 tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              />
              {modalPrice !== '' && (
                <span className="text-xs font-bold text-slate-400 shrink-0">د.ع</span>
              )}
            </div>

            {/* 4. Optional Note Toggle / Input */}
            <div className="pt-0.5">
              {!showModalNoteInput ? (
                <button
                  type="button"
                  onClick={() => setShowModalNoteInput(true)}
                  className="inline-flex items-center gap-2 text-base font-bold text-[#9A7214] dark:text-[#F5D061] hover:opacity-80 transition-opacity cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>إضافة ملاحظة</span>
                </button>
              ) : (
                <div className="flex items-center gap-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 px-3.5 py-2.5 focus-within:border-[#D4AF37]">
                  <input
                    type="text"
                    value={modalNote}
                    onChange={(e) => setModalNote(e.target.value)}
                    placeholder="اكتب ملاحظة للمادة..."
                    className="w-full bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setModalNote('');
                      setShowModalNoteInput(false);
                    }}
                    className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer shrink-0"
                    aria-label="إلغاء الملاحظة"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            {/* 5. Save as New Product Checkbox (when adding new item) */}
            {editingLineIdx === null && (
              <label className="inline-flex items-center gap-3 pt-0.5 cursor-pointer select-none">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={modalSaveAsNewProduct}
                  onClick={() => setModalSaveAsNewProduct((v) => !v)}
                  className={`w-5 h-5 rounded-[5px] flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                    modalSaveAsNewProduct
                      ? 'bg-[#D4AF37] text-[#050408]'
                      : 'border-2 border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950'
                  }`}
                >
                  {modalSaveAsNewProduct && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                </button>
                <span className="text-base font-medium text-slate-800 dark:text-slate-200">
                  حفظ كمادة جديدة
                </span>
              </label>
            )}

            {/* 6. Action Buttons (حذف إن وجد + إلغاء + إضافة/حفظ) */}
            <div className="flex items-center justify-between gap-3 pt-2">
              {editingLineIdx !== null ? (
                <button
                  type="button"
                  onClick={() => {
                    handleRemoveLine(editingLineIdx);
                    setEditingLineIdx(null);
                    setShowAddItemModal(false);
                  }}
                  className="h-12 px-4 rounded-2xl border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/40 hover:bg-red-100 text-red-600 dark:text-red-400 font-bold text-sm inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>حذف</span>
                </button>
              ) : (
                <div />
              )}

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setEditingLineIdx(null);
                    setShowAddItemModal(false);
                  }}
                  className="h-12 px-5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-base inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                  <span>إلغاء</span>
                </button>

                <button
                  type="submit"
                  className="h-12 px-6 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] font-extrabold text-base inline-flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
                >
                  {editingLineIdx !== null ? (
                    <>
                      <Check className="w-4 h-4" />
                      <span>حفظ</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-4 h-4" />
                      <span>إضافة</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Invoice Options Sheet (opened from top-left Sliders icon) */}
      {showOptionsModal && (
        <div key="options-modal" className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 p-0 sm:p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-t-[28px] sm:rounded-[28px] border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                خيارات الفاتورة
              </h3>
              <button
                type="button"
                onClick={() => setShowOptionsModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-xl cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Invoice Type Switch */}
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl">
              <button
                type="button"
                onClick={() => handleSwitchInvoiceType('sale')}
                className={`py-2.5 text-xs font-extrabold rounded-xl transition-colors cursor-pointer ${
                  invoiceType === 'sale'
                    ? 'bg-[#D4AF37] text-[#050408] shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                فاتورة بيع
              </button>
              <button
                type="button"
                onClick={() => handleSwitchInvoiceType('quote')}
                className={`py-2.5 text-xs font-extrabold rounded-xl transition-colors cursor-pointer ${
                  invoiceType === 'quote'
                    ? 'bg-[#0C0A14] text-[#F5D061] border border-[#D4AF37] shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                عرض سعر
              </button>
              <button
                type="button"
                onClick={() => handleSwitchInvoiceType('purchase')}
                className={`py-2.5 text-xs font-extrabold rounded-xl transition-colors cursor-pointer ${
                  invoiceType === 'purchase'
                    ? 'bg-[#0C0A14] text-[#F5D061] border border-[#D4AF37] shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                فاتورة شراء
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  تاريخ الفاتورة
                </label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-2xl tabular-nums focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  ملاحظات الفاتورة
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="عنوان التوصيل أو رقم السيارة..."
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-2xl focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              {invoiceType === 'purchase' && (
                <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={updatePricesOnPurchase}
                    onChange={(e) => setUpdatePricesOnPurchase(e.target.checked)}
                    className="rounded border-slate-300 text-[#D4AF37]"
                  />
                  <span>تحديث سعر الشراء في المخزن تلقائياً</span>
                </label>
              )}
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setShowOptionsModal(false);
                  setSubTab('archive');
                }}
                className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-white text-xs font-bold cursor-pointer"
              >
                <FileText className="w-4 h-4" />
                <span>قائمة الفواتير</span>
              </button>

              {onOpenInvoiceSettings && (
                <button
                  type="button"
                  onClick={() => {
                    setShowOptionsModal(false);
                    onOpenInvoiceSettings();
                  }}
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/35 text-xs font-bold cursor-pointer"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  <span>إعدادات الفاتورة</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Barcode Camera/Manual Scanner Modal */}
      {showScanner && (
        <BarcodeScannerModal
          key="scanner-modal"
          products={state.products}
          onDetected={handleBarcodeLookup}
          onClose={() => setShowScanner(false)}
        />
      )}

      {/* Printable Invoice Modal */}
      {printInvoice && (
        <PrintDocumentModal
          key={`print-inv-${printInvoice.id}-${printTemplateOverride ?? 'default'}`}
          mode="invoice"
          invoice={printInvoice}
          party={printInvoiceParty}
          products={state.products}
          transactions={state.transactions}
          settings={state.settings}
          currency={currency}
          initialTemplate={printTemplateOverride}
          onClose={() => {
            setPrintInvoice(null);
            setPrintTemplateOverride(undefined);
          }}
        />
      )}

      {/* Live Al-Furaidawi A4 Draft Preview Modal */}
      {draftPreviewInvoice && (
        <PrintDocumentModal
          key="print-inv-draft-preview"
          mode="invoice"
          invoice={draftPreviewInvoice}
          party={selectedParty}
          products={state.products}
          transactions={state.transactions}
          settings={state.settings}
          currency={currency}
          isDraftPreview
          onConfirmSaveAndPrint={() => {
            setShowDraftPreview(false);
            handleSubmitInvoice(true);
          }}
          onClose={() => setShowDraftPreview(false)}
        />
      )}

      {/* Printable Payment Voucher Modal */}
      {printVoucher && (
        <PrintDocumentModal
          key={`print-vch-${printVoucher.tx.id}`}
          mode="voucher"
          transaction={printVoucher.tx}
          party={
            printVoucher.partyId
              ? state.parties.find((p) => p.id === printVoucher.partyId) ?? null
              : null
          }
          settings={state.settings}
          currency={currency}
          onClose={() => setPrintVoucher(null)}
        />
      )}
    </div>
  );
}
