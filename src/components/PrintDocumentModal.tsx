import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import {
  Bluetooth,
  Check,
  ChevronLeft,
  ClipboardList,
  Crown,
  FileDown,
  ImageDown,
  Loader2,
  MessageCircle,
  Minus,
  Plus,
  Printer,
  Share2,
  X,
} from 'lucide-react';
import {
  CompositeReceiptCard,
  renderOfficialReceiptBlob,
  type OfficialReceiptRenderData,
} from './CompositeReceiptCard';
import { COMPANY_EMBLEM_URL } from '../data/seedData';
import type {
  AccountParty,
  BusinessSettings,
  CurrencyCode,
  InvoiceRecord,
  LedgerTransaction,
  ProductItem,
  SalesReturnRecord,
  ZReportSummaryData,
} from '../types/ledger';
import {
  buildInvoiceWhatsAppText,
  buildVoucherWhatsAppText,
  buildWhatsAppTextUrl,
  formatDateAr,
  formatGregorianDateAr,
  formatHijriDateAr,
  formatMoney,
  formatNumber,
  formatTimeAr,
} from '../utils/formatters';
import { DocumentQrCode } from './DocumentQrCode';

const A4_LETTERHEAD_URL = '/assets/aistudio/28E2F655-9F1C-46A1-B93A-13D05C27DA7A_fbe8a6e0.png';

export type PrintTemplateId =
  | 'a4-simple'
  | 'a4-classic'
  | 'a4-modern'
  | 'vip-gold'
  | 'vip-silver'
  | 'cloud-executive'
  | 'a5-compact'
  | 'thermal-80'
  | 'thermal-58'
  | 'receipt-remaining-card'
  | 'receipt-voucher-card'
  | 'receipt-dual-card'
  | 'picking-slip';

type PaperSizeOption = 'A4' | 'A5' | 'thermal-80' | 'thermal-58';
type OrientationOption = 'portrait' | 'landscape';

const PAPER_SIZE_LABELS: Record<PaperSizeOption, string> = {
  A4: 'A4',
  A5: 'A5',
  'thermal-80': '80mm',
  'thermal-58': '58mm',
};

const TEMPLATE_OPTIONS: {
  id: PrintTemplateId;
  label: string;
  paper: PaperSizeOption;
  desc: string;
  isSubscription?: boolean;
  voucherOnly?: boolean;
  invoiceOnly?: boolean;
}[] = [
  {
    id: 'receipt-dual-card',
    label: 'وصل استلام + وصل متبقي (ورقة واحدة)',
    paper: 'A4',
    desc: 'بطاقتا وصل الاستلام ووصل المتبقي الرسميتان معاً في صفحة A4',
    voucherOnly: true,
  },
  {
    id: 'receipt-remaining-card',
    label: 'بطاقة وصل متبقي الرسمية',
    paper: 'A4',
    desc: 'التصميم الرسمي لوصل المبلغ المتبقي باسم الزبون ورقم الوصل',
    voucherOnly: true,
  },
  {
    id: 'receipt-voucher-card',
    label: 'بطاقة وصل استلام الرسمية',
    paper: 'A4',
    desc: 'التصميم الرسمي لوصل استلام المبلغ مع التوقيع',
    voucherOnly: true,
  },
  {
    id: 'picking-slip',
    label: 'سند تجهيز وتحميل للسائق (بدون أسعار)',
    paper: 'A4',
    desc: 'ورقة تجهيز للمخزن والسائق بالكميات فقط بدون أي أسعار أو أرصدة',
    invoiceOnly: true,
  },
  {
    id: 'a4-classic',
    label: 'النموذج الكلاسيكي (أسود وأبيض)',
    paper: 'A4',
    desc: 'تصميم واضح بإطار وجدول رمادي احترافي للطباعة',
  },
  {
    id: 'a4-simple',
    label: 'النموذج البسيط (اقتصادي)',
    paper: 'A4',
    desc: 'تصميم خفيف وموفر للحبر بإطار أسود واضح',
  },
  {
    id: 'a4-modern',
    label: 'وصل احترافي ذهبي (ملون)',
    paper: 'A4',
    desc: 'تصميم رسمي ملون مع الشعار',
  },
  {
    id: 'vip-gold',
    label: 'قالب VIP الذهبي الملكي',
    paper: 'A4',
    desc: 'قالب فاخر بالأسود الفحمي والذهب لعملاء VIP (ضمن الاشتراك)',
    isSubscription: true,
  },
  {
    id: 'vip-silver',
    label: 'قالب VIP الفضي المصقول',
    paper: 'A4',
    desc: 'قالب معدني أنيق بالفضي والأسود الفحمي للعقود والكشوف (ضمن الاشتراك)',
    isSubscription: true,
  },
  {
    id: 'cloud-executive',
    label: 'قالب السحابة التنفيذي الموثق',
    paper: 'A4',
    desc: 'تصميم تنفيذي معتمد بختم الاشتراك السحابي (ضمن الاشتراك)',
    isSubscription: true,
  },
  {
    id: 'a5-compact',
    label: 'نموذج نصف ورقة A5',
    paper: 'A5',
    desc: 'ورق نصف A4 مضغوط للفواتير السريعة',
  },
  {
    id: 'thermal-80',
    label: 'إيصال حراري 80mm',
    paper: 'thermal-80',
    desc: 'مناسب لطابعات الكاشير المكتبية',
  },
  {
    id: 'thermal-58',
    label: 'إيصال حراري 58mm',
    paper: 'thermal-58',
    desc: 'مناسب لطابعات البلوتوث المحمولة',
  },
];

interface PrintInvoiceProps {
  mode: 'invoice';
  invoice: InvoiceRecord;
  party?: AccountParty | null;
  products?: ProductItem[];
  transactions?: LedgerTransaction[];
  settings: BusinessSettings;
  currency: CurrencyCode;
  initialTemplate?: PrintTemplateId;
  isDraftPreview?: boolean;
  onConfirmSaveAndPrint?: () => void;
  onClose: () => void;
}

interface PrintStatementProps {
  mode: 'statement';
  party: AccountParty;
  transactions: LedgerTransaction[];
  settings: BusinessSettings;
  currency: CurrencyCode;
  onClose: () => void;
}

interface PrintVoucherProps {
  mode: 'voucher';
  transaction: LedgerTransaction;
  party?: AccountParty | null;
  settings: BusinessSettings;
  currency: CurrencyCode;
  onClose: () => void;
}

interface PrintPriceListProps {
  mode: 'pricelist';
  products: ProductItem[];
  settings: BusinessSettings;
  currency: CurrencyCode;
  onClose: () => void;
}

interface PrintReturnProps {
  mode: 'return';
  salesReturn: SalesReturnRecord;
  party?: AccountParty | null;
  settings: BusinessSettings;
  currency: CurrencyCode;
  onClose: () => void;
}

interface PrintZReportProps {
  mode: 'zreport';
  zReport: ZReportSummaryData;
  settings: BusinessSettings;
  currency: CurrencyCode;
  onClose: () => void;
}

type PrintDocumentModalProps =
  | PrintInvoiceProps
  | PrintStatementProps
  | PrintVoucherProps
  | PrintPriceListProps
  | PrintReturnProps
  | PrintZReportProps;

function formatBySetting(
  isoDate: string,
  fmt: BusinessSettings['dateFormat'] = 'DD-MM-YYYY'
): string {
  const clean = isoDate.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return formatDateAr(isoDate);
  const [y, m, d] = parts;
  if (fmt === 'YYYY-MM-DD') return `${y}-${m}-${d}`;
  if (fmt === 'DD/MM/YYYY') return `${d}/${m}/${y}`;
  return `${d}-${m}-${y}`;
}

function formatTimeFromCreatedAt(createdAt?: string): string {
  return formatTimeAr(createdAt);
}

function paperFromTemplate(tpl: PrintTemplateId): PaperSizeOption {
  if (tpl === 'a5-compact') return 'A5';
  if (tpl === 'thermal-80') return 'thermal-80';
  if (tpl === 'thermal-58') return 'thermal-58';
  return 'A4';
}

export function PrintDocumentModal(props: PrintDocumentModalProps) {
  const { settings, currency, onClose } = props;
  const isRemainingVoucherMode =
    props.mode === 'voucher' && props.transaction.voucherStyle === 'receipt_remaining';
  const resolvedInitialTemplate: PrintTemplateId =
    props.mode === 'invoice' && props.initialTemplate
      ? props.initialTemplate
      : isRemainingVoucherMode
        ? props.transaction.amountIQD > 0
          ? 'receipt-dual-card'
          : 'receipt-remaining-card'
        : settings.defaultPrintTemplate === 'thermal-80' && settings.paperWidthMm === 58
          ? 'thermal-58'
          : settings.defaultPrintTemplate ?? 'a4-classic';

  const [template, setTemplate] = useState<PrintTemplateId>(resolvedInitialTemplate);
  const [copies, setCopies] = useState(1);
  const [pageRangeMode, setPageRangeMode] = useState<'all' | 'first'>('all');
  const [orientation, setOrientation] = useState<OrientationOption>(
    resolvedInitialTemplate === 'receipt-remaining-card' ||
      resolvedInitialTemplate === 'receipt-voucher-card'
      ? 'landscape'
      : 'portrait'
  );
  const [scalePercent, setScalePercent] = useState(100);
  const [selectedPrinter, setSelectedPrinter] = useState(settings.printerName || '');

  // New PDF & print customization controls
  const [pdfMarginMm, setPdfMarginMm] = useState<4 | 6 | 10>(6);
  const [colorMode, setColorMode] = useState<'color' | 'bw'>('color');
  const [showPrevBalance, setShowPrevBalance] = useState(settings.showPreviousDebtOnPrint !== false);
  const [showOrganizer, setShowOrganizer] = useState(settings.showOrganizerOnPrint !== false);
  const [exportBusy, setExportBusy] = useState<'pdf' | 'share' | 'image' | null>(null);
  const [pdfNotice, setPdfNotice] = useState<string | null>(null);

  const [printerSheetOpen, setPrinterSheetOpen] = useState(false);
  const [paperSheetOpen, setPaperSheetOpen] = useState(false);
  const [printerInput, setPrinterInput] = useState(settings.printerName || '');
  const [printerNotice, setPrinterNotice] = useState<string | null>(null);

  const [emblemFailed, setEmblemFailed] = useState(false);
  const [copiedReceipt, setCopiedReceipt] = useState(false);

  const previewFrameRef = useRef<HTMLDivElement | null>(null);
  const previewSheetRef = useRef<HTMLDivElement | null>(null);
  const pdfCaptureRef = useRef<HTMLDivElement | null>(null);
  const [previewFrameWidth, setPreviewFrameWidth] = useState(300);
  const [measuredSheetHeight, setMeasuredSheetHeight] = useState(1010);

  useEffect(() => {
    document.body.classList.add('is-printing-modal');
    return () => {
      document.body.classList.remove('is-printing-modal');
    };
  }, []);

  const hasActiveSubscription = Boolean(
    settings.cloudAccount &&
      new Date(settings.cloudAccount.expiresAt).getTime() >= Date.now()
  );
  const currentPaper = paperFromTemplate(template);
  const isThermal = template === 'thermal-80' || template === 'thermal-58';
  const isThermal58 = template === 'thermal-58';
  const isVipGold = template === 'vip-gold';
  const isVipSilver = template === 'vip-silver';
  const isCloudExecutive = template === 'cloud-executive';
  const isSubscriptionTemplate = isVipGold || isVipSilver || isCloudExecutive;
  const isReceiptArtworkTemplate =
    template === 'receipt-remaining-card' ||
    template === 'receipt-voucher-card' ||
    template === 'receipt-dual-card';
  const isA4Modern = template === 'a4-modern' || isSubscriptionTemplate;
  const isA4ClassicOrSimple = template === 'a4-classic' || template === 'a4-simple';
  const isEconomicalSimple = template === 'a4-simple';
  const isA5 = template === 'a5-compact';
  const modernBgHex = isVipGold
    ? '#FDFBF5'
    : isVipSilver
      ? '#F4F6F9'
      : isCloudExecutive
        ? '#F8FAFC'
        : '#FAF6EA';

  const baseSheetWidth = isThermal58
    ? 220
    : isThermal
      ? 302
      : isA5
        ? orientation === 'landscape'
          ? 760
          : 540
        : orientation === 'landscape'
          ? 1060
          : 760;

  const baseSheetMinHeight = isThermal58
    ? 340
    : isThermal
      ? 440
      : isA5
        ? orientation === 'landscape'
          ? 520
          : 740
        : orientation === 'landscape'
          ? 720
          : 1010;

  useEffect(() => {
    const frameEl = previewFrameRef.current;
    const sheetEl = previewSheetRef.current;
    if (!frameEl && !sheetEl) return;

    const updateSizes = () => {
      if (frameEl && frameEl.clientWidth > 0) {
        setPreviewFrameWidth(frameEl.clientWidth);
      }
      if (sheetEl && sheetEl.scrollHeight > 0) {
        setMeasuredSheetHeight(Math.max(baseSheetMinHeight, sheetEl.scrollHeight));
      }
    };

    updateSizes();

    const ro = new ResizeObserver(updateSizes);
    if (frameEl) ro.observe(frameEl);
    if (sheetEl) ro.observe(sheetEl);
    return () => ro.disconnect();
  }, [baseSheetMinHeight, baseSheetWidth, template, orientation]);

  const paperDimensionsMm = useMemo(() => {
    if (isThermal58) return { width: 58, height: 220 };
    if (isThermal) return { width: 80, height: 260 };
    if (isA5) {
      return orientation === 'landscape'
        ? { width: 210, height: 148 }
        : { width: 148, height: 210 };
    }
    return orientation === 'landscape'
      ? { width: 297, height: 210 }
      : { width: 210, height: 297 };
  }, [isThermal58, isThermal, isA5, orientation]);

  const totalPages = useMemo(() => {
    if (isThermal) return 1;
    const usableW = Math.max(40, paperDimensionsMm.width - pdfMarginMm * 2);
    const usableH = Math.max(40, paperDimensionsMm.height - pdfMarginMm * 2);
    const singlePageHeightPx = (baseSheetWidth * usableH) / usableW / (scalePercent / 100);
    if (singlePageHeightPx <= 0) return 1;
    return Math.max(1, Math.ceil((measuredSheetHeight - 16) / singlePageHeightPx));
  }, [
    isThermal,
    paperDimensionsMm,
    pdfMarginMm,
    baseSheetWidth,
    scalePercent,
    measuredSheetHeight,
  ]);

  const statementData = useMemo(() => {
    if (props.mode !== 'statement') return { rows: [], totalDebit: 0, totalCredit: 0 };
    const sorted = [...props.transactions].sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return a.createdAt.localeCompare(b.createdAt);
    });

    let totalDebit = 0;
    let totalCredit = 0;
    for (const tx of sorted) {
      const isDebit =
        tx.kind === 'sale_invoice' || tx.kind === 'purchase_invoice' || tx.kind === 'debt_add';
      if (isDebit) totalDebit += tx.amountIQD;
      else totalCredit += tx.amountIQD;
    }

    const computedNet = totalDebit - totalCredit;
    let running = props.party.balanceIQD - computedNet;

    const rows = sorted.map((tx) => {
      const isDebit =
        tx.kind === 'sale_invoice' || tx.kind === 'purchase_invoice' || tx.kind === 'debt_add';
      running += isDebit ? tx.amountIQD : -tx.amountIQD;
      return {
        tx,
        isDebit,
        runningBalanceIQD: running,
      };
    });

    return { rows, totalDebit, totalCredit };
  }, [props]);

  const linkedInvoiceReceipts = useMemo(() => {
    if (props.mode !== 'invoice' || !props.transactions) return [];
    return props.transactions
      .filter(
        (t) =>
          t.kind === 'payment_in' &&
          Boolean(t.receiptNumber) &&
          (t.invoiceId === props.invoice.id ||
            t.appliedInvoices?.some((a) => a.invoiceId === props.invoice.id))
      )
      .sort((a, b) => (a.receiptNumber ?? 0) - (b.receiptNumber ?? 0));
  }, [props]);

  const isPickingSlip = props.mode === 'invoice' && template === 'picking-slip';

  const docTitle =
    props.mode === 'invoice'
      ? isPickingSlip
        ? 'سند تجهيز وتحميل للسائق'
        : props.invoice.type === 'quote'
          ? 'عرض سعر'
          : props.invoice.type === 'sale'
            ? 'فاتورة مبيعات'
            : 'فاتورة مشتريات'
      : props.mode === 'return'
        ? 'إشعار إرجاع مبيعات'
        : props.mode === 'statement'
          ? 'كشف حساب تفصيلي'
          : props.mode === 'zreport'
            ? 'تقرير إغلاق الصندوق اليومي'
            : props.mode === 'voucher'
              ? props.transaction.voucherStyle === 'receipt_remaining'
                ? 'وصل استلام متبقي'
                : props.transaction.kind === 'payment_in'
                  ? 'سند قبض نقدية'
                  : props.transaction.kind === 'payment_out'
                    ? 'سند صرف نقدية'
                    : 'سند مصروف تشغيلي'
              : 'قائمة أسعار المواد';

  const voucherReceiptLabel =
    props.mode === 'voucher' && props.transaction.receiptNumber
      ? `وصل ${String(props.transaction.receiptNumber).padStart(4, '0')}`
      : null;

  const voucherSummary = useMemo(() => {
    if (props.mode !== 'voucher') return null;
    const tx = props.transaction;
    const isIn = tx.kind === 'payment_in';
    const isOut = tx.kind === 'payment_out';
    const isExpense = tx.kind === 'expense';
    const isRemainingStyle = tx.voucherStyle === 'receipt_remaining';
    const customerName = props.party?.name || tx.partyName;
    const receivedFrom = tx.receivedFromName?.trim() || customerName;
    const remainingIQD =
      typeof tx.remainingBalanceAfterIQD === 'number'
        ? tx.remainingBalanceAfterIQD
        : props.party
          ? Math.max(0, props.party.balanceIQD)
          : undefined;
    const previousIQD =
      typeof tx.previousBalanceIQD === 'number'
        ? tx.previousBalanceIQD
        : isRemainingStyle && typeof remainingIQD === 'number'
          ? remainingIQD + tx.amountIQD
          : undefined;
    const amountLabel = isIn
      ? 'المبلغ المستلم'
      : isOut
        ? 'المبلغ المدفوع'
        : isExpense
          ? 'المبلغ المصروف'
          : 'المبلغ';
    const remainingLabel = isRemainingStyle ? 'مبلغ المتبقي' : 'المتبقي بعد السند';

    return {
      isIn,
      isOut,
      isExpense,
      isRemainingStyle,
      customerName,
      receivedFrom,
      remainingIQD,
      previousIQD,
      amountLabel,
      remainingLabel,
    };
  }, [props]);

  const docNumber =
    props.mode === 'invoice'
      ? `${props.invoice.invoiceNumber.replace(/^AF-/, '')}`
      : props.mode === 'return'
        ? `${props.salesReturn.returnNumber}`
        : props.mode === 'voucher'
          ? voucherReceiptLabel ||
            props.transaction.voucherNumber ||
            props.transaction.id.slice(-6).toUpperCase()
          : '';

  const rawIsoDate =
    props.mode === 'invoice'
      ? props.invoice.date
      : props.mode === 'return'
        ? props.salesReturn.date
        : props.mode === 'voucher'
          ? props.transaction.date
          : props.mode === 'zreport'
            ? props.zReport.date
            : new Date().toISOString();

  const docDate = formatBySetting(rawIsoDate, settings.dateFormat);
  const docGregorianDate = formatGregorianDateAr(rawIsoDate);
  const docHijriDate = formatHijriDateAr(rawIsoDate);

  const docTime =
    props.mode === 'invoice'
      ? formatTimeFromCreatedAt(props.invoice.createdAt) || formatTimeAr(new Date().toISOString())
      : props.mode === 'return'
        ? formatTimeFromCreatedAt(props.salesReturn.createdAt) || formatTimeAr(new Date().toISOString())
        : props.mode === 'voucher'
          ? formatTimeFromCreatedAt(props.transaction.createdAt) || formatTimeAr(new Date().toISOString())
          : formatTimeAr(new Date().toISOString());

  const qrPayloadText = useMemo(() => {
    const biz = settings.businessName || 'الفريداوي';
    if (props.mode === 'invoice') {
      if (isPickingSlip) {
        const qtySum = props.invoice.items.reduce((s, l) => s + l.quantity, 0);
        return `${biz} | تجهيز #${props.invoice.invoiceNumber} | ${props.invoice.partyName} | ${docDate} | مواد:${props.invoice.items.length} | قطع:${qtySum}`;
      }
      return `${biz} | ${docTitle} #${props.invoice.invoiceNumber} | ${props.invoice.partyName} | ${docDate} | الصافي:${formatNumber(props.invoice.totalIQD)} | الباقي:${formatNumber(props.invoice.remainingIQD)}`;
    }
    if (props.mode === 'voucher') {
      const remPart =
        voucherSummary && typeof voucherSummary.remainingIQD === 'number'
          ? ` | المتبقي:${formatNumber(voucherSummary.remainingIQD)}`
          : '';
      return `${biz} | ${docTitle} ${docNumber} | ${props.party?.name || props.transaction.partyName} | ${docDate} | ${voucherSummary?.amountLabel || 'المبلغ'}:${formatNumber(props.transaction.amountIQD)}${remPart}`;
    }
    if (props.mode === 'return') {
      return `${biz} | مرتجع #${props.salesReturn.returnNumber} | ${props.salesReturn.partyName} | ${docDate} | ${formatNumber(props.salesReturn.totalRefundIQD)}`;
    }
    if (props.mode === 'statement') {
      return `${biz} | كشف حساب | ${props.party.name} | ${docDate} | الرصيد:${formatNumber(Math.abs(props.party.balanceIQD))}`;
    }
    if (props.mode === 'zreport') {
      return `${biz} | إغلاق يومي | ${docDate} | المبيعات:${formatNumber(props.zReport.totalSalesIQD)} | الصندوق:${formatNumber(props.zReport.cumulativeCashboxIQD)}`;
    }
    return `${biz} | ${docTitle} | ${docDate}`;
  }, [props, settings.businessName, docTitle, docNumber, docDate, isPickingSlip]);

  const handlePrint = () => {
    if (props.mode === 'invoice' && props.isDraftPreview && props.onConfirmSaveAndPrint) {
      props.onConfirmSaveAndPrint();
      return;
    }
    window.print();
  };

  const buildShareText = () => {
    const lines = [settings.businessName, settings.phone];
    if (props.mode === 'invoice') {
      if (isPickingSlip) {
        lines.push(
          `سند تجهيز وتحميل للسائق #${props.invoice.invoiceNumber}`,
          `الزبون: ${props.invoice.partyName}`,
          ...(props.invoice.carrierName ? [`الناقل: ${props.invoice.carrierName}`] : []),
          ...(props.invoice.stutaNumber ? [`رقم الستوتة: ${props.invoice.stutaNumber}`] : []),
          `التاريخ: ${docGregorianDate}`,
          '---',
          ...props.invoice.items.map(
            (i, idx) =>
              `${idx + 1}. ${i.productName} × ${formatNumber(i.quantity, 0)} عدد${i.note ? ` (${i.note})` : ''}`
          )
        );
        return lines.filter(Boolean).join('\n');
      }
      return buildInvoiceWhatsAppText({
        businessName: settings.businessName,
        businessPhone: settings.phone,
        invoiceNumber: props.invoice.invoiceNumber,
        type: props.invoice.type,
        partyName: props.invoice.partyName,
        date: props.invoice.date,
        totalIQD: props.invoice.totalIQD,
        paidIQD: props.invoice.paidIQD,
        remainingIQD: props.invoice.remainingIQD,
        itemsCount: props.invoice.items.length,
        currency,
        usdToIqdRate: settings.usdToIqdRate,
        itemsSummary: props.invoice.items.map(
          (i) =>
            `• ${i.productName} × ${formatNumber(i.quantity, 0)} = ${formatMoney(i.totalIQD, currency, settings.usdToIqdRate)}`
        ),
      });
    } else if (props.mode === 'voucher') {
      const voucherHeading =
        props.transaction.voucherStyle === 'receipt_remaining'
          ? 'وصل استلام متبقي'
          : props.transaction.kind === 'payment_in'
            ? 'سند قبض'
            : props.transaction.kind === 'payment_out'
              ? 'سند دفع'
              : 'سند صرف';
      return buildVoucherWhatsAppText({
        businessName: settings.businessName,
        businessPhone: settings.phone,
        voucherNumber: props.transaction.voucherNumber?.replace(/^V-/, '') || docNumber,
        receiptNumber: props.transaction.receiptNumber,
        kindLabel: voucherHeading,
        partyName: voucherSummary?.customerName || props.transaction.partyName,
        receivedFromName: props.transaction.receivedFromName,
        date: props.transaction.date,
        amountIQD: props.transaction.amountIQD,
        amountLabel: voucherSummary?.amountLabel,
        previousBalanceIQD: voucherSummary?.previousIQD,
        remainingAfterIQD: voucherSummary?.remainingIQD,
        title: props.transaction.title,
        notes: props.transaction.notes,
        currency,
        usdToIqdRate: settings.usdToIqdRate,
      });
    } else if (props.mode === 'return') {
      lines.push(
        `إشعار مرتجع #${props.salesReturn.returnNumber}`,
        `الفاتورة الأصلية: #${props.salesReturn.originalInvoiceNumber}`,
        `الطرف: ${props.salesReturn.partyName}`,
        `الميلادي: ${docGregorianDate}`,
        `الهجري: ${docHijriDate}`,
        `إجمالي المرتجع: ${formatMoney(props.salesReturn.totalRefundIQD, currency, settings.usdToIqdRate)}`
      );
    } else if (props.mode === 'statement') {
      lines.push(
        `كشف حساب: ${props.party.name}`,
        `الميلادي: ${docGregorianDate}`,
        `الهجري: ${docHijriDate}`,
        `الرصيد الحالي: ${formatMoney(Math.abs(props.party.balanceIQD), currency, settings.usdToIqdRate)}`
      );
    } else if (props.mode === 'zreport') {
      lines.push(
        `تقرير إغلاق الصندوق اليومي (${docDate})`,
        `إجمالي المبيعات (${props.zReport.salesCount}): ${formatMoney(props.zReport.totalSalesIQD, currency, settings.usdToIqdRate)}`,
        `سندات القبض: ${formatMoney(props.zReport.cashReceiptsIQD, currency, settings.usdToIqdRate)}`,
        `المصاريف والصرف: ${formatMoney(props.zReport.expensesIQD + props.zReport.supplierAndGeneralOutIQD, currency, settings.usdToIqdRate)}`,
        `صافي حركة الصندوق اليومية: ${formatMoney(props.zReport.netDailyCashIQD, currency, settings.usdToIqdRate)}`,
        `رصيد الصندوق التراكمي: ${formatMoney(props.zReport.cumulativeCashboxIQD, currency, settings.usdToIqdRate)}`
      );
    }
    return lines.filter(Boolean).join('\n');
  };

  const whatsappUrl = useMemo(() => {
    const partyPhone = 'party' in props ? props.party?.phone : undefined;
    return buildWhatsAppTextUrl(partyPhone, buildShareText());
  }, [props, template, docDate, docGregorianDate, docHijriDate, currency, settings]);

  const buildPdfFileName = () => {
    const rawBase =
      props.mode === 'invoice'
        ? isPickingSlip
          ? `سند_تجهيز_${docNumber || 'سائق'}_${props.invoice.partyName}`
          : props.invoice.type === 'quote'
            ? `عرض_سعر_${docNumber || 'جديد'}_${props.invoice.partyName}`
            : `فاتورة_${docNumber || 'جديدة'}_${props.invoice.partyName}`
        : props.mode === 'statement'
          ? `كشف_حساب_${props.party.name}`
          : props.mode === 'zreport'
            ? `إغلاق_الصندوق_${docDate}`
            : props.mode === 'voucher'
              ? `سند_${docNumber || props.transaction.kind}`
              : props.mode === 'return'
                ? `مرتجع_${docNumber}`
                : 'قائمة_الأسعار';
    const sanitized = rawBase.replace(/[\\/:*?"<>|]+/g, '_').trim();
    return `${sanitized || 'document'}.pdf`;
  };

  const generatePdfBlob = async (): Promise<Blob> => {
    const captureNode = pdfCaptureRef.current;
    if (!captureNode) {
      throw new Error('CAPTURE_NODE_MISSING');
    }

    // Ensure web fonts & images inside the off-screen sheet are settled (including composited receipt cards)
    if ('fonts' in document) {
      await document.fonts.ready.catch(() => {});
    }
    for (let attempt = 0; attempt < 25; attempt++) {
      const pendingComposite = captureNode.querySelector('img[data-composite-ready="0"]');
      if (!pendingComposite) break;
      await new Promise((r) => setTimeout(r, 40));
    }
    const imgs = Array.from(captureNode.querySelectorAll('img'));
    await Promise.all(
      imgs.map(
        (img) =>
          img.complete ||
          new Promise<void>((resolve) => {
            img.onload = () => resolve();
            img.onerror = () => resolve();
          })
      )
    );

    const rawH = Math.max(captureNode.scrollHeight, captureNode.offsetHeight, 400);
    const maxSafeScale = Math.max(2, Math.floor(14000 / rawH));
    const exportScale = Math.min(isThermal ? 5 : 4, maxSafeScale);

    const canvas = await html2canvas(captureNode, {
      scale: exportScale,
      backgroundColor: isA4Modern ? modernBgHex : '#ffffff',
      useCORS: true,
      logging: false,
      windowWidth: baseSheetWidth,
    });

    // Apply pure grayscale conversion on canvas when B&W mode is selected
    if (colorMode === 'bw') {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const data = imgData.data;
        for (let i = 0; i < data.length; i += 4) {
          const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
          data[i] = lum;
          data[i + 1] = lum;
          data[i + 2] = lum;
        }
        ctx.putImageData(imgData, 0, 0);
      }
    }

    const scaleFactor = scalePercent / 100;

    if (isThermal) {
      const paperW = paperDimensionsMm.width;
      const margin = Math.min(2, pdfMarginMm);
      const usableW = (paperW - margin * 2) * scaleFactor;
      const renderedH = (canvas.height * usableW) / canvas.width;
      const totalPdfH = Math.max(60, renderedH + margin * 2);

      const pdf = new jsPDF({
        orientation: 'p',
        unit: 'mm',
        format: [paperW, totalPdfH],
        compress: true,
      });

      const imgUrl = canvas.toDataURL('image/png');
      const offsetX = (paperW - usableW) / 2;
      for (let c = 0; c < copies; c++) {
        if (c > 0) pdf.addPage([paperW, totalPdfH], 'p');
        pdf.addImage(imgUrl, 'PNG', offsetX, margin, usableW, renderedH, undefined, 'FAST');
      }
      return pdf.output('blob');
    }

    const pdf = new jsPDF({
      orientation: orientation === 'landscape' ? 'l' : 'p',
      unit: 'mm',
      format: isA5 ? 'a5' : 'a4',
      compress: true,
    });

    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const usableW = (pageW - pdfMarginMm * 2) * scaleFactor;
    const usableH = pageH - pdfMarginMm * 2;
    const offsetX = (pageW - usableW) / 2;

    const pxPerMm = canvas.width / usableW;
    const sliceHeightPx = Math.max(100, Math.floor(usableH * pxPerMm));
    const maxSlices = pageRangeMode === 'first' ? 1 : Math.max(1, Math.ceil(canvas.height / sliceHeightPx));

    let addedFirstPage = false;

    for (let c = 0; c < copies; c++) {
      for (let pageIdx = 0; pageIdx < maxSlices; pageIdx++) {
        const sy = pageIdx * sliceHeightPx;
        if (sy >= canvas.height) break;
        const sh = Math.min(sliceHeightPx, canvas.height - sy);

        const sliceCanvas = document.createElement('canvas');
        sliceCanvas.width = canvas.width;
        sliceCanvas.height = sh;
        const sCtx = sliceCanvas.getContext('2d');
        if (!sCtx) continue;
        sCtx.fillStyle = isA4Modern ? modernBgHex : '#ffffff';
        sCtx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
        sCtx.drawImage(canvas, 0, sy, canvas.width, sh, 0, 0, canvas.width, sh);

        if (addedFirstPage) {
          pdf.addPage(isA5 ? 'a5' : 'a4', orientation === 'landscape' ? 'l' : 'p');
        }
        addedFirstPage = true;

        const sliceImg = sliceCanvas.toDataURL('image/png');
        const sliceMmH = sh / pxPerMm;
        pdf.addImage(sliceImg, 'PNG', offsetX, pdfMarginMm, usableW, sliceMmH, undefined, 'FAST');
      }
    }

    return pdf.output('blob');
  };

  const handleDownloadPdf = async () => {
    setExportBusy('pdf');
    setPdfNotice(null);
    try {
      const blob = await generatePdfBlob();
      const fileName = buildPdfFileName();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      setPdfNotice(`تم حفظ ملف PDF (${fileName})`);
      window.setTimeout(() => setPdfNotice(null), 3200);
    } catch (err) {
      console.error('PDF export failed:', err);
      setPdfNotice('تعذر إنشاء ملف PDF، يمكنك استخدام زر الطباعة.');
      window.setTimeout(() => setPdfNotice(null), 3500);
    } finally {
      setExportBusy(null);
    }
  };

  const handleShareOrCopy = async () => {
    setExportBusy('share');
    setPdfNotice(null);
    const text = buildShareText();
    const fileName = buildPdfFileName();
    try {
      const navShare = navigator as Navigator & {
        canShare?: (data: { files?: File[] }) => boolean;
      };
      if (typeof navigator.share === 'function' && typeof File !== 'undefined') {
        try {
          const blob = await generatePdfBlob();
          const pdfFile = new File([blob], fileName, { type: 'application/pdf' });
          if (navShare.canShare?.({ files: [pdfFile] })) {
            await navigator.share({
              title: docTitle,
              text: `${docTitle} - ${settings.businessName || ''}`.trim(),
              files: [pdfFile],
            });
            return;
          }
        } catch {
          // Fallback to text sharing below
        }
        try {
          await navigator.share({ title: docTitle, text });
          return;
        } catch {
          // Fallback to clipboard
        }
      }
      await navigator.clipboard.writeText(text);
      setCopiedReceipt(true);
      setPdfNotice('تم نسخ تفاصيل الوصل للمشاركة.');
      window.setTimeout(() => {
        setCopiedReceipt(false);
        setPdfNotice(null);
      }, 2200);
    } catch {
      // ignore
    } finally {
      setExportBusy(null);
    }
  };

  const handleBluetoothPrinterScan = async () => {
    const navWithBt = navigator as Navigator & {
      bluetooth?: {
        requestDevice: (opts: { acceptAllDevices: boolean }) => Promise<{ name?: string }>;
      };
    };
    if (!navWithBt.bluetooth) {
      setPrinterNotice('المتصفح الحالي لا يدعم البحث المباشر بالبلوتوث، يمكنك كتابة اسم الطابعة أو استخدام طابعة النظام.');
      return;
    }
    try {
      const dev = await navWithBt.bluetooth.requestDevice({ acceptAllDevices: true });
      const name = dev.name || 'طابعة بلوتوث';
      setSelectedPrinter(name);
      setPrinterInput(name);
      setPrinterSheetOpen(false);
      setPrinterNotice(null);
    } catch {
      setPrinterNotice('لم يتم اختيار طابعة بلوتوث.');
    }
  };

  const dynamicPageCss = isThermal
    ? `@page { size: ${isThermal58 ? '58mm' : '80mm'} auto; margin: ${Math.min(2, pdfMarginMm)}mm; }`
    : `@page { size: ${isA5 ? 'A5' : 'A4'} ${orientation}; margin: ${pdfMarginMm}mm; }`;

  const buildOfficialReceiptData = (
    variant: 'receipt' | 'remaining'
  ): OfficialReceiptRenderData | null => {
    if (props.mode !== 'voucher') return null;
    const tx = props.transaction;
    const paddedReceiptNo = tx.receiptNumber
      ? String(tx.receiptNumber).padStart(4, '0')
      : (tx.voucherNumber?.replace(/^V-/, '') || '1').padStart(4, '0');
    const slashDate = (tx.date || rawIsoDate || '').slice(0, 10).replace(/-/g, ' / ');
    const customerName = voucherSummary?.customerName || props.party?.name || tx.partyName;
    const receivedFrom = voucherSummary?.receivedFrom || tx.receivedFromName?.trim() || customerName;
    const paidAmountText = formatNumber(tx.amountIQD);
    const remainingIQD = voucherSummary?.remainingIQD ?? 0;
    const remainingAmountText = formatNumber(remainingIQD);

    return {
      variant,
      paddedReceiptNo,
      slashDate,
      customerName,
      receivedFrom,
      paidAmountText,
      remainingAmountText,
      grayscale: colorMode === 'bw',
    };
  };

  const handleSaveOrShareReceiptImage = async () => {
    if (props.mode !== 'voucher' || !isReceiptArtworkTemplate) return;
    setExportBusy('image');
    setPdfNotice(null);
    try {
      const cards: OfficialReceiptRenderData[] = [];
      if (template === 'receipt-dual-card') {
        const rec = buildOfficialReceiptData('receipt');
        const rem = buildOfficialReceiptData('remaining');
        if (rec) cards.push(rec);
        if (rem) cards.push(rem);
      } else if (template === 'receipt-remaining-card') {
        const rem = buildOfficialReceiptData('remaining');
        if (rem) cards.push(rem);
      } else {
        const rec = buildOfficialReceiptData('receipt');
        if (rec) cards.push(rec);
      }
      if (cards.length === 0) return;

      const blob = await renderOfficialReceiptBlob(cards, settings.businessName);
      const baseName = `${docTitle}_${docNumber || cards[0].paddedReceiptNo}`
        .replace(/[\\/:*?"<>|]+/g, '_')
        .trim();
      const pngName = `${baseName || 'receipt'}.png`;
      const navShare = navigator as Navigator & {
        canShare?: (data: { files?: File[] }) => boolean;
      };

      if (typeof navigator.share === 'function' && typeof File !== 'undefined') {
        try {
          const pngFile = new File([blob], pngName, { type: 'image/png' });
          if (navShare.canShare?.({ files: [pngFile] })) {
            await navigator.share({
              title: `${docTitle} ${docNumber}`.trim(),
              files: [pngFile],
            });
            return;
          }
        } catch {
          // Fallback to download below
        }
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = pngName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      setPdfNotice(`تم حفظ صورة الوصل (${pngName})`);
      window.setTimeout(() => setPdfNotice(null), 3200);
    } catch (err) {
      console.error('Receipt image export failed:', err);
      setPdfNotice('تعذر تجهيز صورة الوصل، يمكنك الضغط مطولاً على الوصل لحفظه.');
      window.setTimeout(() => setPdfNotice(null), 3500);
    } finally {
      setExportBusy(null);
    }
  };

  const renderOfficialReceiptCard = (variant: 'receipt' | 'remaining') => {
    const data = buildOfficialReceiptData(variant);
    if (!data) return null;
    return <CompositeReceiptCard key={`official-card-${variant}`} {...data} />;
  };

  const renderPrintableSheet = (isForPrint = false) => {
    const pageMinHClass = isForPrint
      ? isThermal
        ? ''
        : isA5
          ? orientation === 'landscape'
            ? 'min-h-[126mm]'
            : 'min-h-[186mm]'
          : orientation === 'landscape'
            ? 'min-h-[186mm]'
            : 'min-h-[268mm]'
      : '';

    /* ================= 0B. DRIVER & WAREHOUSE PICKING SLIP (NO PRICES) ================= */
    if (props.mode === 'invoice' && template === 'picking-slip') {
      const totalQtyPieces = props.invoice.items.reduce((sum, l) => sum + l.quantity, 0);
      return (
        <div
          key="sheet-picking-slip"
          dir="rtl"
          style={isForPrint ? undefined : { minHeight: `${baseSheetMinHeight}px` }}
          className={`bg-white text-slate-900 px-8 py-7 flex flex-col justify-between text-[13px] ${pageMinHClass}`}
        >
          <div className="space-y-4">
            <div className="border-2 border-slate-900 px-6 py-4 flex items-center justify-between gap-4">
              <div className="space-y-1">
                <h1 className="text-[20px] font-extrabold text-slate-900 leading-tight">
                  {settings.businessName || 'الشركة'}
                </h1>
                {settings.businessSubtitle && (
                  <p className="text-xs font-semibold text-slate-600">{settings.businessSubtitle}</p>
                )}
                {(settings.phone || settings.address) && (
                  <p className="text-[11px] font-medium text-slate-600 tabular-nums">
                    {settings.phone ? `هاتف: ${settings.phone}` : ''}
                    {settings.phone && settings.address ? '  ·  ' : ''}
                    {settings.address || ''}
                  </p>
                )}
              </div>

              <div className="text-center border-2 border-slate-900 bg-slate-100 rounded-xl px-5 py-2">
                <div className="text-base font-extrabold text-slate-900">
                  سند تجهيز وتحميل للسائق
                </div>
                <div className="text-[11px] font-bold text-slate-700 mt-0.5">
                  نسخة المخزن والسائق — بدون أسعار أو مبالغ
                </div>
              </div>

              <DocumentQrCode value={qrPayloadText} size={56} caption="تحقق التجهيز" />
            </div>

            <div className="grid grid-cols-2 gap-4 border border-slate-400 rounded-lg p-3.5 bg-slate-50 text-xs">
              <div className="space-y-1">
                <div>
                  <span className="text-slate-500">العميل / المستلم: </span>
                  <span className="font-extrabold text-slate-900 text-sm">
                    {props.invoice.partyName}
                  </span>
                </div>
                <div className="tabular-nums">
                  <span className="text-slate-500">الهاتف والعنوان: </span>
                  <span className="font-bold text-slate-800">
                    {props.party?.phone || '—'}
                    {props.party?.cityOrArea ? ` · ${props.party.cityOrArea}` : ''}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">ناقل البضاعة / السائق: </span>
                  <span className="font-bold text-slate-900">
                    {props.invoice.carrierName || '……………………………'}
                  </span>
                </div>
                <div className="tabular-nums">
                  <span className="text-slate-500">رقم الستوتة / المركبة: </span>
                  <span className="font-bold text-slate-900">
                    {props.invoice.stutaNumber || '……………'}
                  </span>
                </div>
              </div>

              <div className="space-y-1 text-left tabular-nums">
                <div>
                  <span className="text-slate-500">رقم المرجع: </span>
                  <span className="font-extrabold text-slate-900">#{docNumber}</span>
                </div>
                <div>
                  <span className="text-slate-500">الميلادي: </span>
                  <span className="font-bold text-slate-900">
                    {docDate} ({docGregorianDate})
                  </span>
                </div>
                <div className="text-emerald-800">
                  <span className="text-slate-500">الهجري: </span>
                  <span className="font-bold">{docHijriDate}</span>
                </div>
                {docTime && (
                  <div>
                    <span className="text-slate-500">الوقت: </span>
                    <span className="font-bold text-slate-800">{docTime}</span>
                  </div>
                )}
              </div>
            </div>

            <table className="w-full border-collapse border-2 border-slate-900 text-[13px]">
              <thead>
                <tr className="bg-slate-900 text-white">
                  <th className="py-2.5 px-2.5 text-center font-extrabold w-12 border-l border-slate-700">
                    ت
                  </th>
                  <th className="py-2.5 px-3 text-right font-extrabold border-l border-slate-700">
                    المادة / الصنف المطلوب تجهيزه
                  </th>
                  <th className="py-2.5 px-3 text-center font-extrabold w-28 border-l border-slate-700">
                    الكمية (عدد)
                  </th>
                  <th className="py-2.5 px-3 text-right font-extrabold w-44">ملاحظات التحميل</th>
                  <th className="py-2.5 px-2 text-center font-extrabold w-14">فحص</th>
                </tr>
              </thead>
              <tbody>
                {props.invoice.items.map((line, idx) => (
                  <tr
                    key={`${line.productId}-${idx}`}
                    className="border-t border-slate-400 even:bg-slate-50"
                  >
                    <td className="py-2.5 px-2.5 text-center font-bold border-l border-slate-400 tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-3 font-extrabold text-slate-900 border-l border-slate-400">
                      {line.productName}
                      {line.spec ? (
                        <span className="block text-[11px] font-medium text-slate-500">
                          {line.spec}
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-3 text-center font-extrabold text-base border-l border-slate-400 tabular-nums">
                      {formatNumber(line.quantity, 0)} عدد
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-700 border-l border-slate-400">
                      {line.note?.trim() || 'جاهز للتحميل'}
                    </td>
                    <td className="py-2.5 px-2 text-center">
                      <span className="inline-block w-4 h-4 border-2 border-slate-700 rounded-xs" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="flex items-center justify-between px-4 py-2.5 border border-slate-800 bg-slate-100 rounded-lg text-xs font-extrabold tabular-nums">
              <span>إجمالي عدد الأصناف: {props.invoice.items.length} صنف</span>
              <span>إجمالي الكمية الكلية: {formatNumber(totalQtyPieces, 0)} عدد</span>
            </div>

            {props.invoice.notes && (
              <div className="p-3 border border-dashed border-slate-400 rounded-lg text-xs text-slate-800">
                <span className="font-extrabold">ملاحظات التجهيز والتوصيل: </span>
                {props.invoice.notes}
              </div>
            )}
          </div>

          <div className="pt-8 mt-6 border-t border-slate-400 grid grid-cols-3 gap-4 text-center text-xs font-bold text-slate-800">
            <div className="space-y-6">
              <div>توقيع أمين المخزن</div>
              <div className="border-b border-dotted border-slate-600 mx-4" />
            </div>
            <div className="space-y-6">
              <div>توقيع السائق / الناقل</div>
              <div className="border-b border-dotted border-slate-600 mx-4" />
            </div>
            <div className="space-y-6">
              <div>توقيع المستلم (استلام تام)</div>
              <div className="border-b border-dotted border-slate-600 mx-4" />
            </div>
          </div>
        </div>
      );
    }

    /* ================= 0. OFFICIAL RECEIPT & REMAINING ARTWORK CARDS ================= */
    if (props.mode === 'voucher' && isReceiptArtworkTemplate) {
      return (
        <div
          key={`sheet-receipt-card-${template}`}
          dir="rtl"
          style={isForPrint ? undefined : { minHeight: `${baseSheetMinHeight}px` }}
          className={`bg-white text-slate-900 p-4 flex flex-col items-center justify-center gap-3.5 ${pageMinHClass}`}
        >
          {template === 'receipt-dual-card' ? (
            <div className="w-full space-y-3.5">
              {renderOfficialReceiptCard('receipt')}
              <div className="flex items-center gap-3 px-2">
                <div className="flex-1 border-t-2 border-dashed border-[#D4AF37]/60" />
                <span className="text-[11px] font-extrabold text-[#8B6210] whitespace-nowrap">
                  وصل الاستلام ووصل المتبقي · {settings.businessName}
                </span>
                <div className="flex-1 border-t-2 border-dashed border-[#D4AF37]/60" />
              </div>
              {renderOfficialReceiptCard('remaining')}
            </div>
          ) : template === 'receipt-remaining-card' ? (
            <div className="w-full my-auto">{renderOfficialReceiptCard('remaining')}</div>
          ) : (
            <div className="w-full my-auto">{renderOfficialReceiptCard('receipt')}</div>
          )}
        </div>
      );
    }

    /* ================= 1. A4 MODERN & SUBSCRIPTION VIP TEMPLATES ================= */
    if (isA4Modern) {
      const sheetBgClass = isVipSilver
        ? 'bg-[#F4F6F9] print:bg-[#F4F6F9]'
        : isCloudExecutive
          ? 'bg-[#F8FAFC] print:bg-[#F8FAFC]'
          : isVipGold
            ? 'bg-[#FDFBF5] print:bg-[#FDFBF5]'
            : 'bg-[#FAF6EA] print:bg-[#FAF6EA]';

      const subBannerBg = isVipSilver
        ? 'bg-gradient-to-l from-[#1E222B] via-[#2A303D] to-[#171A21] border-b-4 border-[#CBD5E1] text-white'
        : isCloudExecutive
          ? 'bg-gradient-to-l from-[#09070F] via-[#1B202C] to-[#050408] border-b-4 border-[#D4AF37] text-white'
          : 'bg-gradient-to-l from-[#111216] via-[#1C1E26] to-[#050408] border-b-4 border-[#F5D061] text-white';

      const accentBadgeText = isVipSilver
        ? 'text-[#E2E8F0]'
        : 'text-[#F2C96B]';

      const accentSubText = isVipSilver
        ? 'text-slate-600'
        : isCloudExecutive
          ? 'text-[#7C5A10]'
          : 'text-[#9A6E14]';

      const cardBorderClass = isVipSilver
        ? 'border-[#94A3B8]/80'
        : 'border-[#D4AF37]/70';

      const tableBorderClass = isVipSilver
        ? 'border-2 border-[#64748B]'
        : 'border-2 border-[#D4AF37]';

      const tableHeadClass = isVipSilver
        ? 'bg-[#1E222B] text-[#E2E8F0]'
        : 'bg-[#111216] text-[#F2C96B]';

      const partyVipFlag = Boolean('party' in props && props.party?.isVip);

      return (
        <div
          key={`sheet-a4-modern-${template}`}
          dir="rtl"
          style={isForPrint ? undefined : { minHeight: `${baseSheetMinHeight}px` }}
          className={`${sheetBgClass} text-slate-900 flex flex-col justify-between ${pageMinHClass}`}
        >
          <div>
            {isSubscriptionTemplate ? (
              <div className={`px-6 py-5 flex items-center justify-between gap-4 ${subBannerBg}`}>
                <div className="flex items-center gap-3.5 min-w-0">
                  <div
                    className={`w-12 h-12 rounded-2xl border flex items-center justify-center shrink-0 ${
                      isVipSilver
                        ? 'bg-white/10 border-[#CBD5E1]/50 text-[#E2E8F0]'
                        : 'bg-[#D4AF37]/15 border-[#F5D061]/60 text-[#F5D061]'
                    }`}
                  >
                    <Crown className="w-6 h-6" />
                  </div>
                  <div className="min-w-0">
                    <div className={`text-lg font-extrabold truncate ${accentBadgeText}`}>
                      {settings.businessName || 'إدارة المبيعات والمخزون'}
                    </div>
                    <div className="text-[11px] text-slate-300 mt-0.5 truncate">
                      {settings.businessSubtitle || 'نسخة المشتركين المعتمدة'}
                    </div>
                  </div>
                </div>

                <div className="text-left shrink-0 space-y-1">
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold border ${
                      isVipSilver
                        ? 'bg-white/15 border-slate-300/40 text-white'
                        : 'bg-[#D4AF37]/20 border-[#F5D061]/50 text-[#F2C96B]'
                    }`}
                  >
                    <Crown className="w-3 h-3" />
                    <span>
                      {isVipGold
                        ? 'إصدار VIP الذهبي'
                        : isVipSilver
                          ? 'إصدار VIP الفضي'
                          : 'إصدار السحابة التنفيذي'}
                    </span>
                  </span>
                  {settings.phone && (
                    <div className="text-[11px] text-slate-300 tabular-nums">{settings.phone}</div>
                  )}
                </div>
              </div>
            ) : (
              <div className="relative w-full overflow-hidden" style={{ aspectRatio: '1024 / 332' }}>
                <img
                  src={A4_LETTERHEAD_URL}
                  alt={settings.businessName}
                  className="w-full h-auto block select-none"
                />
              </div>
            )}

            <div className="px-6 pt-3 pb-3 flex items-center justify-between gap-4">
              <div className="text-right">
                <div className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <span>{settings.businessName}</span>
                  {partyVipFlag && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#111216] text-[#F2C96B] text-[10px] font-extrabold">
                      <Crown className="w-3 h-3" />
                      <span>عميل VIP</span>
                    </span>
                  )}
                </div>
                <div className={`text-xs font-bold ${accentSubText}`}>
                  {settings.businessSubtitle || 'نظام إدارة المبيعات والمخزون'}
                </div>
              </div>

              <div
                className={`inline-flex items-center gap-2 px-6 py-1.5 rounded-2xl shadow-sm border-2 ${
                  isVipSilver
                    ? 'bg-[#1E222B] border-[#94A3B8] text-[#E2E8F0]'
                    : 'bg-[#111216] border-[#D4AF37] text-[#F2C96B]'
                }`}
              >
                <ClipboardList className="w-4 h-4 shrink-0" />
                <span className="font-extrabold text-base">{docTitle}</span>
              </div>

              <div className="flex items-center gap-3">
                <div className="text-left text-[11px] font-bold text-slate-800 tabular-nums space-y-0.5">
                  <div>
                    الميلادي : {docDate} · {docGregorianDate}
                  </div>
                  <div className="text-emerald-800">الهجري : {docHijriDate}</div>
                  {docTime && <div>الساعة : {docTime}</div>}
                  {docNumber && (
                    <div className={accentSubText}>
                      {voucherReceiptLabel
                        ? voucherReceiptLabel
                        : props.mode === 'invoice' && props.invoice.type === 'quote'
                          ? `عرض رقم : #${docNumber}`
                          : `رقم الوصل : #${docNumber}`}
                    </div>
                  )}
                </div>
                <DocumentQrCode value={qrPayloadText} size={52} />
              </div>
            </div>

            <div className="px-6 pb-4 space-y-3.5">
              {props.mode === 'invoice' && (
                <div key="a4-mode-invoice" className="space-y-3.5">
                  <div className={`grid grid-cols-4 gap-3 px-4 py-2.5 rounded-xl bg-white border ${cardBorderClass} text-xs`}>
                    <div className="col-span-2">
                      <span className="text-slate-500">
                        {props.invoice.type === 'purchase'
                          ? 'المورد / المعمل: '
                          : 'حضرة السيد / السادة: '}
                      </span>
                      <span className="font-extrabold text-slate-900">
                        {props.invoice.partyName}
                      </span>
                    </div>
                    <div className="tabular-nums">
                      <span className="text-slate-500">الهاتف: </span>
                      <span className="font-semibold text-slate-800">
                        {props.party?.phone || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">المنظم: </span>
                      <span className="font-semibold text-slate-800">
                        {showOrganizer && settings.organizerName
                          ? settings.organizerName
                          : showOrganizer
                            ? props.invoice.createdBy || 'الإدارة'
                            : '—'}
                      </span>
                    </div>
                    {(props.invoice.carrierName || props.invoice.stutaNumber) && (
                      <>
                        <div className="col-span-2 pt-1.5 border-t border-dashed border-slate-200">
                          <span className="text-slate-500">ناقل البضاعة: </span>
                          <span className="font-bold text-slate-900">
                            {props.invoice.carrierName || '—'}
                          </span>
                        </div>
                        <div className="col-span-2 pt-1.5 border-t border-dashed border-slate-200 tabular-nums">
                          <span className="text-slate-500">رقم الستوتة: </span>
                          <span className="font-bold text-slate-900">
                            {props.invoice.stutaNumber || '—'}
                          </span>
                        </div>
                      </>
                    )}
                  </div>

                  <div className={`rounded-xl overflow-hidden ${tableBorderClass} bg-white`}>
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className={tableHeadClass}>
                          <th className="py-2.5 px-2 text-center font-extrabold w-10 border-l border-[#D4AF37]/40">
                            ت
                          </th>
                          <th className="py-2.5 px-3 text-right font-extrabold border-l border-[#D4AF37]/40">
                            المادة / الصنف
                          </th>
                          <th className="py-2.5 px-2 text-center font-extrabold border-l border-[#D4AF37]/40">
                            العدد
                          </th>
                          <th className="py-2.5 px-2.5 text-left font-extrabold border-l border-[#D4AF37]/40">
                            سعر الوحدة
                          </th>
                          <th className="py-2.5 px-2.5 text-left font-extrabold border-l border-[#D4AF37]/40">
                            المجموع
                          </th>
                          <th className="py-2.5 px-2.5 text-right font-extrabold">الملاحظات</th>
                        </tr>
                      </thead>
                      <tbody>
                        {props.invoice.items.map((line, idx) => {
                          const resolvedNote = line.note?.trim() || 'عدد';
                          return (
                            <tr
                              key={`${line.productId}-${idx}`}
                              className="border-t border-[#D6B872]/55 even:bg-[#FAF6EA]/55"
                            >
                              <td className="py-2 px-2 text-center font-bold text-slate-800 bg-[#F7E8C1]/50 border-l border-[#D6B872]/55 tabular-nums">
                                {idx + 1}
                              </td>
                              <td className="py-2 px-3 font-bold text-slate-900 border-l border-[#D6B872]/55">
                                {line.productName}
                              </td>
                              <td className="py-2 px-2 text-center font-bold text-slate-900 border-l border-[#D6B872]/55 tabular-nums whitespace-nowrap">
                                {formatNumber(line.quantity, 0)}
                              </td>
                              <td className="py-2 px-2.5 text-left font-medium text-slate-800 border-l border-[#D6B872]/55 tabular-nums whitespace-nowrap">
                                {formatNumber(line.unitPriceIQD)} د.ع
                              </td>
                              <td className="py-2 px-2.5 text-left font-extrabold text-slate-900 border-l border-[#D6B872]/55 tabular-nums whitespace-nowrap">
                                {formatNumber(line.totalIQD)} د.ع
                              </td>
                              <td className="py-2 px-2.5 text-xs text-slate-600">{resolvedNote}</td>
                            </tr>
                          );
                        })}
                        {Array.from({
                          length: Math.max(0, 6 - props.invoice.items.length),
                        }).map((_, padIdx) => {
                          const rowNum = props.invoice.items.length + padIdx + 1;
                          return (
                            <tr
                              key={`pad-${rowNum}`}
                              className="border-t border-[#D6B872]/45 even:bg-[#FAF6EA]/45"
                            >
                              <td className="py-2 px-2 text-center font-bold text-slate-500 bg-[#F7E8C1]/45 border-l border-[#D6B872]/45 tabular-nums">
                                {rowNum}
                              </td>
                              <td className="py-2 px-3 border-l border-[#D6B872]/45">&nbsp;</td>
                              <td className="py-2 px-2 border-l border-[#D6B872]/45">&nbsp;</td>
                              <td className="py-2 px-2.5 border-l border-[#D6B872]/45">&nbsp;</td>
                              <td className="py-2 px-2.5 border-l border-[#D6B872]/45">&nbsp;</td>
                              <td className="py-2 px-2.5">&nbsp;</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="grid grid-cols-12 gap-3 items-stretch break-inside-avoid">
                    <div className="col-span-7 rounded-xl border border-[#D4AF37]/80 bg-white overflow-hidden flex flex-col">
                      <div className="flex justify-start">
                        <div className="bg-[#F5D061] text-slate-900 font-extrabold text-xs px-4 py-1 rounded-bl-xl">
                          ملاحظات إضافية :
                        </div>
                      </div>
                      <div className="p-3 text-xs text-slate-700 space-y-1.5 flex-1">
                        {props.invoice.notes ? (
                          <p className="font-semibold text-slate-900">{props.invoice.notes}</p>
                        ) : (
                          <p className="text-slate-400">
                            {props.invoice.type === 'purchase'
                              ? 'تم استلام البضاعة وإدخالها إلى المخزن أصولياً.'
                              : 'لا توجد ملاحظات إضافية مسجلة.'}
                          </p>
                        )}
                        {linkedInvoiceReceipts.length > 0 && (
                          <div className="pt-1.5 border-t border-dashed border-emerald-200 space-y-1">
                            <div className="text-[11px] font-extrabold text-emerald-800">
                              وصولات القبض المسددة:
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {linkedInvoiceReceipts.map((r) => {
                                const appEntry = r.appliedInvoices?.find(
                                  (a) => a.invoiceId === props.invoice.id
                                );
                                const amt = appEntry ? appEntry.amountIQD : r.amountIQD;
                                return (
                                  <span
                                    key={r.id}
                                    className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-extrabold text-emerald-800 tabular-nums"
                                  >
                                    وصل {r.receiptNumber} · {formatNumber(amt)} د.ع
                                  </span>
                                );
                              })}
                            </div>
                          </div>
                        )}
                        {settings.extraPrintInfo && (
                          <p className="text-[11px] text-slate-500 pt-1 border-t border-dashed border-slate-200">
                            {settings.extraPrintInfo}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="col-span-5 rounded-xl border-2 border-[#D4AF37] bg-white overflow-hidden text-xs">
                      <div className="divide-y divide-[#D6B872]/50">
                        <div className="px-3 py-1.5 flex justify-between text-slate-600">
                          <span>المجموع الفرعي</span>
                          <span className="font-bold tabular-nums">
                            {formatNumber(props.invoice.subtotalIQD)} د.ع
                          </span>
                        </div>
                        {props.invoice.discountIQD > 0 && (
                          <div className="px-3 py-1.5 flex justify-between text-slate-600">
                            <span>الخصم</span>
                            <span className="font-bold tabular-nums">
                              -{formatNumber(props.invoice.discountIQD)} د.ع
                            </span>
                          </div>
                        )}
                        <div className="px-3 py-2 flex justify-between bg-[#111216] text-[#F2C96B] font-extrabold text-sm">
                          <span>
                            {props.invoice.type === 'quote'
                              ? 'إجمالي عرض السعر'
                              : props.invoice.type === 'purchase'
                                ? 'صافي فاتورة الشراء'
                                : 'صافي الفاتورة'}
                          </span>
                          <span className="tabular-nums">
                            {formatNumber(props.invoice.totalIQD)} د.ع
                          </span>
                        </div>
                        {props.invoice.type !== 'quote' ? (
                          <>
                            <div className="px-3 py-1.5 flex justify-between text-emerald-700 font-bold">
                              <span>
                                {props.invoice.type === 'purchase'
                                  ? 'المدفوع للمورد'
                                  : 'الواصل (المدفوع)'}
                              </span>
                              <span className="tabular-nums">
                                {formatNumber(props.invoice.paidIQD)} د.ع
                              </span>
                            </div>
                            <div className="px-3 py-1.5 flex justify-between text-red-600 font-extrabold">
                              <span>
                                {props.invoice.type === 'purchase'
                                  ? 'المتبقي للمورد'
                                  : 'المتبقي من الفاتورة'}
                              </span>
                              <span className="tabular-nums">
                                {formatNumber(props.invoice.remainingIQD)} د.ع
                              </span>
                            </div>
                            {props.party && showPrevBalance && (
                              <>
                                {props.invoice.previousPartyBalanceIQD !== undefined && (
                                  <div className="px-3 py-1.5 flex justify-between text-slate-600 bg-[#FAF6EA]/70">
                                    <span>
                                      {props.invoice.type === 'purchase'
                                        ? 'الحساب السابق للمورد'
                                        : 'الدين السابق'}
                                    </span>
                                    <span className="font-semibold tabular-nums">
                                      {formatNumber(props.invoice.previousPartyBalanceIQD)} د.ع
                                    </span>
                                  </div>
                                )}
                                <div className="px-3 py-1.5 flex justify-between text-slate-900 font-extrabold bg-[#FAF6EA]">
                                  <span>
                                    {props.invoice.type === 'purchase'
                                      ? 'الرصيد الكلي للمورد'
                                      : 'الرصيد الكلي الحالي'}
                                  </span>
                                  <span className="tabular-nums">
                                    {formatNumber(props.party.balanceIQD)} د.ع
                                  </span>
                                </div>
                              </>
                            )}
                          </>
                        ) : (
                          <div className="px-3 py-2 text-[11px] font-bold text-slate-600 bg-[#FAF6EA]/70">
                            عرض سعر استرشادي — لا يترتب عليه قيد مالي أو خصم مخزني
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between px-3 pt-1 text-xs font-bold text-slate-700">
                    <span>
                      توقيع المسؤول:{' '}
                      <span className="inline-block w-28 border-b border-dotted border-slate-500" />
                    </span>
                    <span>
                      {props.invoice.type === 'purchase' ? 'توقيع المورد:' : 'توقيع المستلم:'}{' '}
                      <span className="inline-block w-28 border-b border-dotted border-slate-500" />
                    </span>
                  </div>
                </div>
              )}

              {props.mode === 'return' && (
                <div key="a4-mode-return" className="space-y-3.5">
                  <div className="grid grid-cols-2 gap-3 px-4 py-2.5 rounded-xl bg-white border border-[#D4AF37]/70 text-xs">
                    <div>
                      <span className="text-slate-500">العميل: </span>
                      <span className="font-extrabold text-slate-900">
                        {props.salesReturn.partyName}
                      </span>
                    </div>
                    <div className="text-left tabular-nums">
                      <span className="text-slate-500">الفاتورة الأصلية: </span>
                      <span className="font-bold text-slate-900">
                        #{props.salesReturn.originalInvoiceNumber}
                      </span>
                    </div>
                  </div>

                  <div className="rounded-xl overflow-hidden border-2 border-[#D4AF37] bg-white">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#111216] text-[#F2C96B]">
                          <th className="py-2.5 px-2.5 text-center font-extrabold w-10">ت</th>
                          <th className="py-2.5 px-3 text-right font-extrabold">المادة المرتجعة</th>
                          <th className="py-2.5 px-2.5 text-center font-extrabold">الكمية</th>
                          <th className="py-2.5 px-3 text-left font-extrabold">السعر</th>
                          <th className="py-2.5 px-3 text-left font-extrabold">قيمة الإرجاع</th>
                        </tr>
                      </thead>
                      <tbody>
                        {props.salesReturn.items.map((line, idx) => (
                          <tr
                            key={`${line.productId}-${idx}`}
                            className="border-t border-[#D6B872]/55 even:bg-[#FAF6EA]/55"
                          >
                            <td className="py-2 px-2.5 text-center font-bold bg-[#F7E8C1]/50 tabular-nums">
                              {idx + 1}
                            </td>
                            <td className="py-2 px-3 font-bold text-slate-900">
                              {line.productName} (عدد)
                            </td>
                            <td className="py-2 px-2.5 text-center font-bold tabular-nums">
                              {formatNumber(line.quantity, 0)}
                            </td>
                            <td className="py-2 px-3 text-left tabular-nums">
                              {formatNumber(line.unitPriceIQD)} د.ع
                            </td>
                            <td className="py-2 px-3 text-left font-extrabold tabular-nums">
                              {formatNumber(line.totalIQD)} د.ع
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="p-3 rounded-xl border-2 border-[#D4AF37] bg-white flex items-center justify-between text-sm font-extrabold">
                    <span>
                      طريقة التسوية:{' '}
                      {props.salesReturn.refundMethod === 'cash'
                        ? 'رد نقدي من الصندوق'
                        : 'خصم من حساب العميل'}
                    </span>
                    <span className="text-[#8B6210] tabular-nums">
                      الإجمالي: {formatNumber(props.salesReturn.totalRefundIQD)} د.ع
                    </span>
                  </div>
                </div>
              )}

              {props.mode === 'statement' && (
                <div key="a4-mode-statement" className="space-y-3.5">
                  <div className="grid grid-cols-3 gap-3 px-4 py-2.5 rounded-xl bg-white border border-[#D4AF37]/70 text-xs">
                    <div>
                      <div className="text-slate-500">اسم الحساب</div>
                      <div className="font-extrabold text-slate-900 mt-0.5">{props.party.name}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">الهاتف والمنطقة</div>
                      <div className="font-semibold text-slate-800 mt-0.5 tabular-nums">
                        {props.party.phone || '—'} · {props.party.cityOrArea}
                      </div>
                    </div>
                    <div className="text-left">
                      <div className="text-slate-500">الرصيد الصافي الحالي</div>
                      <div
                        className={`font-extrabold mt-0.5 tabular-nums ${
                          props.party.balanceIQD > 0 ? 'text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        {formatNumber(Math.abs(props.party.balanceIQD))} د.ع{' '}
                        {props.party.balanceIQD === 0
                          ? '(خالص)'
                          : props.party.balanceIQD > 0
                            ? '(بذمته)'
                            : '(له رصيد)'}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl overflow-hidden border-2 border-[#D4AF37] bg-white">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#111216] text-[#F2C96B]">
                          <th className="py-2.5 px-2 text-right font-extrabold">التاريخ</th>
                          <th className="py-2.5 px-2 text-right font-extrabold">البيان</th>
                          <th className="py-2.5 px-2 text-left font-extrabold">عليه</th>
                          <th className="py-2.5 px-2 text-left font-extrabold">له</th>
                          <th className="py-2.5 px-2 text-left font-extrabold">الرصيد</th>
                        </tr>
                      </thead>
                      <tbody>
                        {statementData.rows.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-6 text-center text-slate-500">
                              لا توجد حركات مسجلة لهذا الحساب حتى الآن
                            </td>
                          </tr>
                        ) : (
                          statementData.rows.map(({ tx, isDebit, runningBalanceIQD }) => (
                            <tr
                              key={tx.id}
                              className="border-t border-[#D6B872]/55 even:bg-[#FAF6EA]/55"
                            >
                              <td className="py-2 px-2 text-slate-600 tabular-nums whitespace-nowrap">
                                {formatBySetting(tx.date, settings.dateFormat)}
                              </td>
                              <td className="py-2 px-2 font-semibold text-slate-900">{tx.title}</td>
                              <td className="py-2 px-2 text-left text-red-700 tabular-nums whitespace-nowrap">
                                {isDebit ? `${formatNumber(tx.amountIQD)} د.ع` : '—'}
                              </td>
                              <td className="py-2 px-2 text-left text-emerald-700 tabular-nums whitespace-nowrap">
                                {!isDebit ? `${formatNumber(tx.amountIQD)} د.ع` : '—'}
                              </td>
                              <td className="py-2 px-2 text-left font-extrabold tabular-nums whitespace-nowrap">
                                {formatNumber(runningBalanceIQD)} د.ع
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      {statementData.rows.length > 0 && (
                        <tfoot>
                          <tr className="border-t-2 border-[#D4AF37] bg-[#FAF6EA] font-extrabold text-xs">
                            <td colSpan={2} className="py-2 px-2 text-right text-slate-900">
                              الإجمالي
                            </td>
                            <td className="py-2 px-2 text-left text-red-700 tabular-nums whitespace-nowrap">
                              {formatNumber(statementData.totalDebit)} د.ع
                            </td>
                            <td className="py-2 px-2 text-left text-emerald-700 tabular-nums whitespace-nowrap">
                              {formatNumber(statementData.totalCredit)} د.ع
                            </td>
                            <td className="py-2 px-2 text-left text-slate-900 tabular-nums whitespace-nowrap">
                              {formatNumber(Math.abs(props.party.balanceIQD))} د.ع
                            </td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>
                </div>
              )}

              {props.mode === 'voucher' && voucherSummary && (
                <div
                  key="a4-mode-voucher"
                  className="rounded-xl border-2 border-[#D4AF37] bg-white p-5 space-y-3.5 text-sm"
                >
                  {voucherReceiptLabel && (
                    <div className="flex items-center justify-between border-b border-[#D6B872]/60 pb-2">
                      <span className="text-slate-500 font-semibold text-xs">تسلسل الوصل:</span>
                      <span className="px-3 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-xs font-extrabold tabular-nums">
                        {voucherReceiptLabel}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between border-b border-[#D6B872]/60 pb-2.5">
                    <span className="text-slate-500 font-semibold">
                      {voucherSummary.isIn
                        ? 'استلمنا من السيد / السادة:'
                        : 'دفعنا إلى السيد / البند:'}
                    </span>
                    <span className="font-extrabold text-slate-900 text-base">
                      {voucherSummary.customerName}
                    </span>
                  </div>
                  {props.transaction.receivedFromName &&
                    props.transaction.receivedFromName.trim() !== voucherSummary.customerName && (
                      <div className="flex items-center justify-between text-xs text-slate-600">
                        <span>أستلم من السيد:</span>
                        <span className="font-bold text-slate-900">
                          {props.transaction.receivedFromName}
                        </span>
                      </div>
                    )}
                  {showPrevBalance && typeof voucherSummary.previousIQD === 'number' && (
                    <div className="flex items-center justify-between text-xs text-slate-600">
                      <span>الحساب السابق:</span>
                      <span className="font-bold text-slate-900 tabular-nums">
                        {formatNumber(Math.abs(voucherSummary.previousIQD))} د.ع
                        {voucherSummary.previousIQD < 0 ? ' (رصيد مقدم له)' : ''}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 font-semibold">
                      {voucherSummary.amountLabel}:
                    </span>
                    <span className="px-4 py-1.5 rounded-xl bg-[#111216] text-[#F2C96B] text-base font-extrabold tabular-nums">
                      {formatNumber(props.transaction.amountIQD)} د.ع
                    </span>
                  </div>
                  {typeof voucherSummary.remainingIQD === 'number' &&
                    (voucherSummary.isRemainingStyle || Boolean(props.party)) && (
                      <div className="flex items-center justify-between pt-2 border-t border-dashed border-[#D4AF37]/60">
                        <span className="text-slate-600 font-extrabold">
                          {voucherSummary.remainingLabel}:
                        </span>
                        <span className="px-4 py-1.5 rounded-xl bg-[#D4AF37]/20 border border-[#D4AF37] text-[#7C5A10] text-base font-extrabold tabular-nums">
                          {formatNumber(voucherSummary.remainingIQD)} د.ع{' '}
                          {voucherSummary.remainingIQD === 0 ? '(خالص)' : ''}
                        </span>
                      </div>
                    )}
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span>وذلك عن:</span>
                    <span className="font-bold text-slate-900">{props.transaction.title}</span>
                  </div>
                  {props.transaction.notes &&
                    props.transaction.notes.trim() !== props.transaction.title.trim() && (
                      <div className="flex items-start justify-between gap-4 text-xs text-slate-600 pt-1 border-t border-slate-200">
                        <span className="shrink-0">الملاحظات:</span>
                        <span className="font-semibold text-slate-800 text-left">
                          {props.transaction.notes}
                        </span>
                      </div>
                    )}
                  {props.transaction.appliedInvoices && props.transaction.appliedInvoices.length > 0 && (
                    <div className="pt-2 border-t border-dashed border-emerald-300 text-xs space-y-1">
                      <div className="font-extrabold text-emerald-800">
                        الفواتير المسددة ضمن هذا الوصل:
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {props.transaction.appliedInvoices.map((app) => (
                          <span
                            key={app.invoiceId}
                            className="px-2.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 font-bold text-emerald-800 tabular-nums"
                          >
                            فاتورة #{app.invoiceNumber.replace(/^AF-/, '')} · {formatNumber(app.amountIQD)} د.ع
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {props.mode === 'pricelist' && (
                <div className="rounded-xl overflow-hidden border-2 border-[#D4AF37] bg-white">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#111216] text-[#F2C96B]">
                        <th className="py-2.5 px-2.5 text-center font-extrabold w-10">ت</th>
                        <th className="py-2.5 px-3 text-right font-extrabold">المادة / الصنف</th>
                        <th className="py-2.5 px-2.5 text-right font-extrabold">المنشأ</th>
                        <th className="py-2.5 px-2.5 text-center font-extrabold">الوحدة</th>
                        <th className="py-2.5 px-3 text-left font-extrabold">سعر الوحدة</th>
                      </tr>
                    </thead>
                    <tbody>
                      {props.products.map((prod, idx) => (
                        <tr
                          key={prod.id}
                          className="border-t border-[#D6B872]/55 even:bg-[#FAF6EA]/55"
                        >
                          <td className="py-2 px-2.5 text-center font-bold bg-[#F7E8C1]/50 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="py-2 px-3 font-bold text-slate-900">{prod.name}</td>
                          <td className="py-2 px-2.5 text-slate-600">{prod.origin || '—'}</td>
                          <td className="py-2 px-2.5 text-center text-slate-700">عدد</td>
                          <td className="py-2 px-3 text-left font-extrabold tabular-nums">
                            {formatNumber(prod.sellPriceIQD)} د.ع
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {props.mode === 'zreport' && (
                <div key="a4-mode-zreport" className="space-y-3.5">
                  <div className="grid grid-cols-3 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-white border border-[#D4AF37]/70">
                      <div className="text-slate-500">المبيعات النقدية</div>
                      <div className="font-extrabold text-sm text-emerald-700 tabular-nums mt-0.5">
                        {formatNumber(props.zReport.cashSalesIQD)} د.ع
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-white border border-[#D4AF37]/70">
                      <div className="text-slate-500">المبيعات الآجلة</div>
                      <div className="font-extrabold text-sm text-amber-700 tabular-nums mt-0.5">
                        {formatNumber(props.zReport.creditSalesIQD)} د.ع
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-white border border-[#D4AF37]/70">
                      <div className="text-slate-500">إجمالي مبيعات اليوم ({props.zReport.salesCount})</div>
                      <div className="font-extrabold text-sm text-slate-900 tabular-nums mt-0.5">
                        {formatNumber(props.zReport.totalSalesIQD)} د.ع
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl overflow-hidden border-2 border-[#D4AF37] bg-white">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#111216] text-[#F2C96B]">
                          <th className="py-2.5 px-3 text-right font-extrabold">البند التشغيلي</th>
                          <th className="py-2.5 px-3 text-center font-extrabold">العدد</th>
                          <th className="py-2.5 px-3 text-left font-extrabold">المبلغ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#D6B872]/55">
                        <tr>
                          <td className="py-2 px-3 font-bold">مقبوضات الصندوق وسندات القبض</td>
                          <td className="py-2 px-3 text-center tabular-nums">{props.zReport.cashReceiptsCount}</td>
                          <td className="py-2 px-3 text-left font-extrabold text-emerald-700 tabular-nums">
                            +{formatNumber(props.zReport.cashReceiptsIQD)} د.ع
                          </td>
                        </tr>
                        <tr>
                          <td className="py-2 px-3 font-bold">تسديدات الموردين والصرف النقدي</td>
                          <td className="py-2 px-3 text-center tabular-nums">—</td>
                          <td className="py-2 px-3 text-left font-extrabold text-red-700 tabular-nums">
                            -{formatNumber(props.zReport.supplierAndGeneralOutIQD)} د.ع
                          </td>
                        </tr>
                        <tr>
                          <td className="py-2 px-3 font-bold">المصاريف التشغيلية اليومية</td>
                          <td className="py-2 px-3 text-center tabular-nums">{props.zReport.expensesCount}</td>
                          <td className="py-2 px-3 text-left font-extrabold text-red-700 tabular-nums">
                            -{formatNumber(props.zReport.expensesIQD)} د.ع
                          </td>
                        </tr>
                        <tr>
                          <td className="py-2 px-3 font-bold">مرتجعات المبيعات (منها نقدي)</td>
                          <td className="py-2 px-3 text-center tabular-nums">{props.zReport.returnsCount}</td>
                          <td className="py-2 px-3 text-left font-bold text-slate-800 tabular-nums">
                            {formatNumber(props.zReport.returnsTotalIQD)} د.ع
                          </td>
                        </tr>
                        <tr>
                          <td className="py-2 px-3 font-bold">فواتير المشتريات المسجلة</td>
                          <td className="py-2 px-3 text-center tabular-nums">{props.zReport.purchasesCount}</td>
                          <td className="py-2 px-3 text-left font-bold text-slate-800 tabular-nums">
                            {formatNumber(props.zReport.totalPurchasesIQD)} د.ع
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  <div className="grid grid-cols-3 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-[#111216] text-[#F2C96B] border border-[#D4AF37]">
                      <div className="text-[11px] opacity-80">صافي حركة الصندوق لليوم</div>
                      <div className="font-extrabold text-base tabular-nums mt-0.5">
                        {formatNumber(props.zReport.netDailyCashIQD)} د.ع
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-white border-2 border-[#D4AF37]">
                      <div className="text-slate-500">الرصيد التراكمي للصندوق</div>
                      <div className="font-extrabold text-base text-slate-900 tabular-nums mt-0.5">
                        {formatNumber(props.zReport.cumulativeCashboxIQD)} د.ع
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-white border border-emerald-500/60">
                      <div className="text-slate-500">مجمل أرباح اليوم</div>
                      <div className="font-extrabold text-base text-emerald-700 tabular-nums mt-0.5">
                        {formatNumber(props.zReport.grossDayProfitIQD)} د.ع
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {isSubscriptionTemplate ? (
            <div
              className={`px-6 py-3.5 border-t-2 flex items-center justify-between gap-3 text-xs ${
                isVipSilver
                  ? 'bg-[#1E222B] border-[#94A3B8] text-slate-200'
                  : 'bg-[#111216] border-[#D4AF37] text-slate-200'
              }`}
            >
              <div className="font-bold">
                {settings.address || 'العنوان غير مسجل'} {settings.phone ? `· ${settings.phone}` : ''}
              </div>
              <div className="font-extrabold text-[#F5D061]">
                {settings.cloudAccount
                  ? `موثق ضمن الاشتراك السحابي (${settings.cloudAccount.fullName})`
                  : 'نموذج مشتركين احترافي'}
              </div>
            </div>
          ) : (
            <div>
              <div className="px-6 pb-3">
                <div
                  className="relative w-full overflow-hidden rounded-2xl"
                  style={{ aspectRatio: '1024 / 172' }}
                >
                  <img
                    src={A4_LETTERHEAD_URL}
                    alt="أقسام الشركة"
                    className="w-full h-auto block select-none"
                    style={{ marginTop: '-100.98%' }}
                  />
                </div>
              </div>

              <div className="relative w-full overflow-hidden" style={{ aspectRatio: '1024 / 190' }}>
                <img
                  src={A4_LETTERHEAD_URL}
                  alt="العنوان ورقم التواصل"
                  className="w-full h-auto block select-none"
                  style={{ marginTop: '-131.45%' }}
                />
              </div>
            </div>
          )}
        </div>
      );
    }

    /* ================= 2. A4 CLASSIC / SIMPLE: CRISP B&W INVOICE (IMG_5568) ================= */
    if (isA4ClassicOrSimple) {
      const totalInvoiceQty =
        props.mode === 'invoice'
          ? props.invoice.items.reduce((acc, l) => acc + l.quantity, 0)
          : props.mode === 'return'
            ? props.salesReturn.items.reduce((acc, l) => acc + l.quantity, 0)
            : 0;

      const centerLabel =
        props.mode === 'invoice'
          ? props.invoice.type === 'quote'
            ? 'عرض سعر استرشادي'
            : `${props.invoice.type === 'sale' ? 'قائمة بيع' : 'قائمة شراء'} / ${
                props.invoice.remainingIQD > 0 ? 'آجل' : 'نقد'
              }`
          : docTitle;

      const headerRowClass = isEconomicalSimple
        ? 'bg-slate-100 text-slate-900 border-b-2 border-slate-900'
        : 'bg-[#4B4D52] text-white';

      const headerCellBorderClass = isEconomicalSimple
        ? 'border-l border-slate-700'
        : 'border-l border-slate-500';

      const summaryLabelBgClass = isEconomicalSimple ? 'bg-white' : 'bg-[#E5E7EB]';

      return (
        <div
          key={`sheet-${template}`}
          dir="rtl"
          style={isForPrint ? undefined : { minHeight: `${baseSheetMinHeight}px` }}
          className={`bg-white text-slate-900 px-8 py-7 flex flex-col justify-between text-[13px] ${pageMinHClass}`}
        >
          <div className="space-y-4">
            {/* 1. Framed Header Box */}
            <div className="border-[1.5px] border-slate-900 px-6 py-4 text-center space-y-1">
              <h1 className="text-[22px] font-extrabold text-slate-900 leading-tight">
                {settings.businessName || docTitle}
              </h1>
              {settings.businessSubtitle && (
                <p className="text-[13px] font-semibold text-slate-700">
                  {settings.businessSubtitle}
                </p>
              )}
              {(settings.phone || settings.address) && (
                <p className="text-[11px] font-medium text-slate-500 tabular-nums pt-0.5">
                  {settings.phone ? `هاتف: ${settings.phone}` : ''}
                  {settings.phone && settings.address ? '  ·  ' : ''}
                  {settings.address || ''}
                </p>
              )}
            </div>

            {/* 2. Customer + Invoice Meta Row */}
            <div className="flex items-start justify-between gap-6 pt-1 px-0.5 text-[13px] leading-relaxed">
              <div className="text-right font-semibold text-slate-800 space-y-0.5">
                {props.mode === 'invoice' && (
                  <>
                    <div>
                      {props.invoice.type === 'purchase' ? 'المورد: ' : 'حضرة السيد: '}
                      <span className="font-extrabold text-slate-900">
                        {props.invoice.partyName}
                      </span>
                    </div>
                    {props.party?.phone && (
                      <div className="text-xs text-slate-600 tabular-nums">
                        الهاتف: {props.party.phone}
                        {props.party.cityOrArea ? ` · ${props.party.cityOrArea}` : ''}
                      </div>
                    )}
                    {(props.invoice.carrierName || props.invoice.stutaNumber) && (
                      <div className="text-xs text-slate-700 tabular-nums">
                        {props.invoice.carrierName && (
                          <span>
                            ناقل البضاعة:{' '}
                            <span className="font-bold text-slate-900">
                              {props.invoice.carrierName}
                            </span>
                          </span>
                        )}
                        {props.invoice.carrierName && props.invoice.stutaNumber && ' · '}
                        {props.invoice.stutaNumber && (
                          <span>
                            رقم الستوتة:{' '}
                            <span className="font-bold text-slate-900">
                              {props.invoice.stutaNumber}
                            </span>
                          </span>
                        )}
                      </div>
                    )}
                  </>
                )}
                {props.mode === 'return' && (
                  <>
                    <div>
                      حضرة السيد:{' '}
                      <span className="font-extrabold text-slate-900">
                        {props.salesReturn.partyName}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 tabular-nums">
                      الفاتورة الأصلية: #{props.salesReturn.originalInvoiceNumber}
                    </div>
                  </>
                )}
                {props.mode === 'statement' && (
                  <>
                    <div>
                      الحساب:{' '}
                      <span className="font-extrabold text-slate-900">{props.party.name}</span>
                    </div>
                    <div className="text-xs text-slate-600 tabular-nums">
                      {props.party.phone || '—'} · {props.party.cityOrArea}
                    </div>
                  </>
                )}
                {props.mode === 'voucher' && voucherSummary && (
                  <div className="space-y-0.5">
                    <div>
                      {voucherSummary.isIn ? 'الزبون / السادة: ' : 'الطرف: '}
                      <span className="font-extrabold text-slate-900">
                        {voucherSummary.customerName}
                      </span>
                    </div>
                    {props.transaction.receivedFromName &&
                      props.transaction.receivedFromName.trim() !== voucherSummary.customerName && (
                        <div className="text-xs text-slate-700">
                          أستلم من السيد:{' '}
                          <span className="font-bold text-slate-900">
                            {props.transaction.receivedFromName}
                          </span>
                        </div>
                      )}
                  </div>
                )}
                {props.mode === 'pricelist' && (
                  <div>
                    البيان: <span className="font-extrabold text-slate-900">قائمة أسعار المواد</span>
                  </div>
                )}
                {props.mode === 'zreport' && (
                  <div>
                    البيان: <span className="font-extrabold text-slate-900">تقرير إغلاق الصندوق اليومي</span>
                  </div>
                )}
              </div>

              <div className="flex items-start gap-3 shrink-0">
                <div className="text-right tabular-nums text-slate-800 space-y-0.5 text-[12px]">
                  {docNumber && (
                    <div>
                      {voucherReceiptLabel
                        ? 'الوصل: '
                        : props.mode === 'invoice' && props.invoice.type === 'quote'
                          ? 'عرض السعر: '
                          : 'القائمة: '}
                      <span className="font-extrabold">
                        {voucherReceiptLabel ? voucherReceiptLabel : docNumber}
                      </span>
                    </div>
                  )}
                  <div>
                    الميلادي: <span className="font-bold">{docDate} ({docGregorianDate})</span>
                  </div>
                  <div className="text-emerald-800">
                    الهجري: <span className="font-bold">{docHijriDate}</span>
                  </div>
                  {docTime && (
                    <div>
                      الساعة: <span className="font-bold">{docTime}</span>
                    </div>
                  )}
                </div>
                <DocumentQrCode value={qrPayloadText} size={50} />
              </div>
            </div>

            {/* 3. Centered Boxed Document Title */}
            <div className="flex justify-center pt-0.5">
              <div className="inline-block border-[1.5px] border-slate-900 rounded-lg px-7 py-1 text-[14px] font-extrabold text-slate-900">
                {centerLabel}
              </div>
            </div>

            {/* 4. Body by Mode */}
            {props.mode === 'invoice' && (
              <div className="space-y-3">
                <table className="w-full border-collapse border border-slate-800 text-[12.5px]">
                  <thead>
                    <tr className={headerRowClass}>
                      <th
                        className={`py-2 px-2 text-center font-bold w-10 ${headerCellBorderClass}`}
                      >
                        ت
                      </th>
                      <th className={`py-2 px-3 text-right font-bold ${headerCellBorderClass}`}>
                        المادة
                      </th>
                      <th
                        className={`py-2 px-2 text-center font-bold w-20 ${headerCellBorderClass}`}
                      >
                        العدد
                      </th>
                      <th
                        className={`py-2 px-2.5 text-center font-bold w-24 ${headerCellBorderClass}`}
                      >
                        السعر
                      </th>
                      <th
                        className={`py-2 px-2.5 text-center font-bold w-28 ${headerCellBorderClass}`}
                      >
                        المجموع
                      </th>
                      <th className="py-2 px-2.5 text-right font-bold w-28">ملاحظات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {props.invoice.items.map((line, idx) => (
                      <tr
                        key={`${line.productId}-${idx}`}
                        className="border-t border-slate-500"
                      >
                        <td className="py-2 px-2 text-center font-semibold border-l border-slate-400 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="py-2 px-3 font-bold text-slate-900 border-l border-slate-400">
                          {line.productName}
                        </td>
                        <td className="py-2 px-2 text-center font-semibold border-l border-slate-400 tabular-nums whitespace-nowrap">
                          {formatNumber(line.quantity, 0)}
                        </td>
                        <td className="py-2 px-2.5 text-center border-l border-slate-400 tabular-nums whitespace-nowrap">
                          {formatNumber(line.unitPriceIQD)}
                        </td>
                        <td className="py-2 px-2.5 text-center font-bold border-l border-slate-400 tabular-nums whitespace-nowrap">
                          {formatNumber(line.totalIQD)}
                        </td>
                        <td className="py-2 px-2.5 text-slate-700">
                          {line.note?.trim() || 'عدد'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="text-[12.5px] font-bold text-slate-800 px-0.5 tabular-nums">
                  عدد المواد: {props.invoice.items.length} &nbsp;|&nbsp; إجمالي العدد:{' '}
                  {formatNumber(totalInvoiceQty, 0)}
                </div>

                <div className="flex items-start justify-between gap-8 pt-2 break-inside-avoid">
                  <div className="flex-1 space-y-2 text-[12.5px] pt-1">
                    {showOrganizer && (
                      <div className="font-semibold text-slate-700">
                        اسم المنظم:{' '}
                        <span className="font-extrabold text-slate-900">
                          {settings.organizerName
                            ? settings.organizerName
                            : props.invoice.createdBy || 'الإدارة'}
                        </span>
                      </div>
                    )}

                    {props.party && showPrevBalance && (
                      <div className="text-xs text-slate-700 space-y-0.5 tabular-nums pt-1">
                        {props.invoice.previousPartyBalanceIQD !== undefined && (
                          <div>
                            {props.invoice.type === 'purchase'
                              ? 'الحساب السابق للمورد: '
                              : 'الحساب السابق: '}
                            <span className="font-bold">
                              {formatNumber(props.invoice.previousPartyBalanceIQD)} د.ع
                            </span>
                          </div>
                        )}
                        <div>
                          {props.invoice.type === 'purchase'
                            ? 'الرصيد الكلي للمورد: '
                            : 'الرصيد الكلي الحالي: '}
                          <span className="font-extrabold text-slate-900">
                            {formatNumber(props.party.balanceIQD)} د.ع
                          </span>
                        </div>
                      </div>
                    )}

                    {linkedInvoiceReceipts.length > 0 && (
                      <div className="text-xs text-emerald-800 pt-1 space-y-1">
                        <div className="font-extrabold">وصولات القبض المسددة:</div>
                        <div className="flex flex-wrap gap-1.5">
                          {linkedInvoiceReceipts.map((r) => {
                            const appEntry = r.appliedInvoices?.find(
                              (a) => a.invoiceId === props.invoice.id
                            );
                            const amt = appEntry ? appEntry.amountIQD : r.amountIQD;
                            return (
                              <span
                                key={r.id}
                                className="px-2 py-0.5 border border-emerald-400 rounded text-[11px] font-bold tabular-nums"
                              >
                                وصل {r.receiptNumber} · {formatNumber(amt)} د.ع
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {props.invoice.notes && (
                      <div className="text-xs text-slate-700 pt-1">
                        <span className="font-bold text-slate-900">ملاحظة: </span>
                        {props.invoice.notes}
                      </div>
                    )}

                    {settings.extraPrintInfo && (
                      <div className="text-[11px] text-slate-500 pt-1">
                        {settings.extraPrintInfo}
                      </div>
                    )}
                  </div>

                  <table className="w-[260px] shrink-0 border-collapse border border-slate-700 text-[13px] tabular-nums">
                    <tbody>
                      {props.invoice.discountIQD > 0 && (
                        <>
                          <tr className="border-b border-slate-500">
                            <td
                              className={`py-1.5 px-3 ${summaryLabelBgClass} font-bold border-l border-slate-500 w-24`}
                            >
                              الفرعي
                            </td>
                            <td className="py-1.5 px-3 text-left font-bold whitespace-nowrap">
                              {formatNumber(props.invoice.subtotalIQD)} د.ع
                            </td>
                          </tr>
                          <tr className="border-b border-slate-500">
                            <td
                              className={`py-1.5 px-3 ${summaryLabelBgClass} font-bold border-l border-slate-500 w-24`}
                            >
                              الخصم
                            </td>
                            <td className="py-1.5 px-3 text-left font-bold whitespace-nowrap">
                              -{formatNumber(props.invoice.discountIQD)} د.ع
                            </td>
                          </tr>
                        </>
                      )}
                      <tr className="border-b border-slate-500">
                        <td
                          className={`py-2 px-3 ${summaryLabelBgClass} font-bold border-l border-slate-500 w-24`}
                        >
                          المجموع
                        </td>
                        <td className="py-2 px-3 text-left font-extrabold whitespace-nowrap">
                          {formatNumber(props.invoice.totalIQD)} د.ع
                        </td>
                      </tr>
                      {props.invoice.type !== 'quote' && (
                        <>
                          <tr className="border-b border-slate-500">
                            <td
                              className={`py-2 px-3 ${summaryLabelBgClass} font-bold border-l border-slate-500 w-24`}
                            >
                              الواصل
                            </td>
                            <td className="py-2 px-3 text-left font-bold whitespace-nowrap">
                              {formatNumber(props.invoice.paidIQD)} د.ع
                            </td>
                          </tr>
                          <tr>
                            <td
                              className={`py-2 px-3 ${summaryLabelBgClass} font-bold border-l border-slate-500 w-24`}
                            >
                              الباقي
                            </td>
                            <td className="py-2 px-3 text-left font-extrabold whitespace-nowrap">
                              {formatNumber(props.invoice.remainingIQD)} د.ع
                            </td>
                          </tr>
                        </>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {props.mode === 'return' && (
              <div className="space-y-3">
                <table className="w-full border-collapse border border-slate-800 text-[12.5px]">
                  <thead>
                    <tr className={headerRowClass}>
                      <th
                        className={`py-2 px-2 text-center font-bold w-10 ${headerCellBorderClass}`}
                      >
                        ت
                      </th>
                      <th className={`py-2 px-3 text-right font-bold ${headerCellBorderClass}`}>
                        المادة المرتجعة
                      </th>
                      <th
                        className={`py-2 px-2 text-center font-bold w-20 ${headerCellBorderClass}`}
                      >
                        الكمية
                      </th>
                      <th
                        className={`py-2 px-2.5 text-center font-bold w-24 ${headerCellBorderClass}`}
                      >
                        السعر
                      </th>
                      <th className="py-2 px-2.5 text-center font-bold w-28">المجموع</th>
                    </tr>
                  </thead>
                  <tbody>
                    {props.salesReturn.items.map((line, idx) => (
                      <tr key={`${line.productId}-${idx}`} className="border-t border-slate-500">
                        <td className="py-2 px-2 text-center border-l border-slate-400 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="py-2 px-3 font-bold border-l border-slate-400">
                          {line.productName} (عدد)
                        </td>
                        <td className="py-2 px-2 text-center border-l border-slate-400 tabular-nums">
                          {formatNumber(line.quantity, 0)}
                        </td>
                        <td className="py-2 px-2.5 text-center border-l border-slate-400 tabular-nums">
                          {formatNumber(line.unitPriceIQD)}
                        </td>
                        <td className="py-2 px-2.5 text-center font-bold tabular-nums">
                          {formatNumber(line.totalIQD)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="flex items-center justify-between pt-2 text-[13px] font-bold">
                  <span>
                    طريقة التسوية:{' '}
                    {props.salesReturn.refundMethod === 'cash'
                      ? 'رد نقدي من الصندوق'
                      : 'خصم من حساب العميل'}
                  </span>
                  <span className="border border-slate-700 px-4 py-1.5 font-extrabold tabular-nums">
                    إجمالي المرتجع: {formatNumber(props.salesReturn.totalRefundIQD)} د.ع
                  </span>
                </div>
              </div>
            )}

            {props.mode === 'statement' && (
              <div className="space-y-3">
                <table className="w-full border-collapse border border-slate-800 text-[12px]">
                  <thead>
                    <tr className={headerRowClass}>
                      <th className={`py-2 px-2.5 text-right ${headerCellBorderClass}`}>التاريخ</th>
                      <th className={`py-2 px-2.5 text-right ${headerCellBorderClass}`}>البيان</th>
                      <th className={`py-2 px-2.5 text-center ${headerCellBorderClass}`}>عليه</th>
                      <th className={`py-2 px-2.5 text-center ${headerCellBorderClass}`}>له</th>
                      <th className="py-2 px-2.5 text-center">الرصيد</th>
                    </tr>
                  </thead>
                  <tbody>
                    {statementData.rows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-slate-500">
                          لا توجد حركات مسجلة لهذا الحساب حتى الآن
                        </td>
                      </tr>
                    ) : (
                      statementData.rows.map(({ tx, isDebit, runningBalanceIQD }) => (
                        <tr key={tx.id} className="border-t border-slate-400">
                          <td className="py-2 px-2.5 border-l border-slate-300 tabular-nums whitespace-nowrap">
                            {formatBySetting(tx.date, settings.dateFormat)}
                          </td>
                          <td className="py-2 px-2.5 border-l border-slate-300 font-semibold">
                            {tx.title}
                          </td>
                          <td className="py-2 px-2.5 text-center border-l border-slate-300 tabular-nums whitespace-nowrap">
                            {isDebit ? formatNumber(tx.amountIQD) : '—'}
                          </td>
                          <td className="py-2 px-2.5 text-center border-l border-slate-300 tabular-nums whitespace-nowrap">
                            {!isDebit ? formatNumber(tx.amountIQD) : '—'}
                          </td>
                          <td className="py-2 px-2.5 text-center font-bold tabular-nums whitespace-nowrap">
                            {formatNumber(runningBalanceIQD)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  {statementData.rows.length > 0 && (
                    <tfoot>
                      <tr className="border-t-2 border-slate-800 bg-slate-100 font-extrabold">
                        <td colSpan={2} className="py-2 px-2.5 border-l border-slate-300 text-right">
                          المجموع
                        </td>
                        <td className="py-2 px-2.5 text-center border-l border-slate-300 tabular-nums whitespace-nowrap">
                          {formatNumber(statementData.totalDebit)}
                        </td>
                        <td className="py-2 px-2.5 text-center border-l border-slate-300 tabular-nums whitespace-nowrap">
                          {formatNumber(statementData.totalCredit)}
                        </td>
                        <td className="py-2 px-2.5 text-center tabular-nums whitespace-nowrap">
                          {formatNumber(Math.abs(props.party.balanceIQD))}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>

                <div className="flex justify-end pt-1">
                  <div className="border border-slate-700 px-4 py-2 text-[13px] font-extrabold tabular-nums">
                    الرصيد الحالي: {formatNumber(Math.abs(props.party.balanceIQD))} د.ع{' '}
                    {props.party.balanceIQD === 0
                      ? '(خالص)'
                      : props.party.balanceIQD > 0
                        ? '(بذمته)'
                        : '(له رصيد)'}
                  </div>
                </div>
              </div>
            )}

            {props.mode === 'voucher' && voucherSummary && (
              <div className="border border-slate-700 p-5 space-y-3 text-[13px]">
                {voucherReceiptLabel && (
                  <div className="flex justify-between border-b border-slate-300 pb-2">
                    <span className="font-semibold text-slate-600">رقم الوصل:</span>
                    <span className="font-extrabold text-emerald-800 tabular-nums">
                      {voucherReceiptLabel}
                    </span>
                  </div>
                )}
                {showPrevBalance && typeof voucherSummary.previousIQD === 'number' && (
                  <div className="flex justify-between border-b border-slate-200 pb-2">
                    <span className="font-semibold text-slate-600">الحساب السابق:</span>
                    <span className="font-bold tabular-nums">
                      {formatNumber(Math.abs(voucherSummary.previousIQD))} د.ع
                      {voucherSummary.previousIQD < 0 ? ' (رصيد مقدم له)' : ''}
                    </span>
                  </div>
                )}
                <div className="flex justify-between border-b border-slate-300 pb-2">
                  <span className="font-semibold text-slate-600">{voucherSummary.amountLabel}:</span>
                  <span className="font-extrabold text-base tabular-nums">
                    {formatNumber(props.transaction.amountIQD)} د.ع
                  </span>
                </div>
                {typeof voucherSummary.remainingIQD === 'number' &&
                  (voucherSummary.isRemainingStyle || Boolean(props.party)) && (
                    <div className="flex justify-between border-b border-slate-300 pb-2 font-extrabold">
                      <span className="text-slate-700">{voucherSummary.remainingLabel}:</span>
                      <span className="text-base tabular-nums">
                        {formatNumber(voucherSummary.remainingIQD)} د.ع{' '}
                        {voucherSummary.remainingIQD === 0 ? '(خالص)' : ''}
                      </span>
                    </div>
                  )}
                <div className="flex justify-between gap-4">
                  <span className="font-semibold text-slate-600 shrink-0">البيان:</span>
                  <span className="font-bold text-left">{props.transaction.title}</span>
                </div>
                {props.transaction.notes &&
                  props.transaction.notes.trim() !== props.transaction.title.trim() && (
                    <div className="flex justify-between gap-4 text-xs text-slate-700">
                      <span className="font-semibold text-slate-600 shrink-0">الملاحظات:</span>
                      <span className="text-left">{props.transaction.notes}</span>
                    </div>
                  )}
                {props.transaction.appliedInvoices && props.transaction.appliedInvoices.length > 0 && (
                  <div className="pt-2 border-t border-dashed border-slate-400 text-xs space-y-1">
                    <div className="font-bold text-slate-700">الفواتير المسددة:</div>
                    <div className="flex flex-wrap gap-1.5">
                      {props.transaction.appliedInvoices.map((app) => (
                        <span
                          key={app.invoiceId}
                          className="px-2 py-0.5 border border-slate-400 font-bold tabular-nums"
                        >
                          فاتورة #{app.invoiceNumber.replace(/^AF-/, '')} · {formatNumber(app.amountIQD)} د.ع
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {props.mode === 'pricelist' && (
              <table className="w-full border-collapse border border-slate-800 text-[12.5px]">
                <thead>
                  <tr className={headerRowClass}>
                    <th className={`py-2 px-2.5 text-right ${headerCellBorderClass}`}>المادة</th>
                    <th className={`py-2 px-2.5 text-center ${headerCellBorderClass}`}>المنشأ</th>
                    <th className={`py-2 px-2.5 text-center ${headerCellBorderClass}`}>الوحدة</th>
                    <th className="py-2 px-2.5 text-center">السعر</th>
                  </tr>
                </thead>
                <tbody>
                  {props.products.map((prod) => (
                    <tr key={prod.id} className="border-t border-slate-400">
                      <td className="py-2 px-2.5 font-bold border-l border-slate-300">
                        {prod.name}
                      </td>
                      <td className="py-2 px-2.5 text-center border-l border-slate-300">
                        {prod.origin || '—'}
                      </td>
                      <td className="py-2 px-2.5 text-center border-l border-slate-300">
                        عدد
                      </td>
                      <td className="py-2 px-2.5 text-center font-bold tabular-nums">
                        {formatNumber(prod.sellPriceIQD)} د.ع
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {props.mode === 'zreport' && (
              <div className="space-y-3 text-[12.5px]">
                <table className="w-full border-collapse border border-slate-800">
                  <thead>
                    <tr className={headerRowClass}>
                      <th className={`py-2 px-3 text-right ${headerCellBorderClass}`}>البند</th>
                      <th className={`py-2 px-3 text-center ${headerCellBorderClass}`}>العدد</th>
                      <th className="py-2 px-3 text-left">المبلغ</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-t border-slate-400">
                      <td className="py-2 px-3 border-l border-slate-300 font-bold">المبيعات النقدية</td>
                      <td className="py-2 px-3 border-l border-slate-300 text-center tabular-nums">—</td>
                      <td className="py-2 px-3 text-left tabular-nums font-bold">
                        {formatNumber(props.zReport.cashSalesIQD)} د.ع
                      </td>
                    </tr>
                    <tr className="border-t border-slate-400">
                      <td className="py-2 px-3 border-l border-slate-300 font-bold">المبيعات الآجلة</td>
                      <td className="py-2 px-3 border-l border-slate-300 text-center tabular-nums">—</td>
                      <td className="py-2 px-3 text-left tabular-nums font-bold">
                        {formatNumber(props.zReport.creditSalesIQD)} د.ع
                      </td>
                    </tr>
                    <tr className="border-t border-slate-400 bg-slate-50">
                      <td className="py-2 px-3 border-l border-slate-300 font-extrabold">إجمالي المبيعات</td>
                      <td className="py-2 px-3 border-l border-slate-300 text-center tabular-nums font-bold">
                        {props.zReport.salesCount}
                      </td>
                      <td className="py-2 px-3 text-left tabular-nums font-extrabold">
                        {formatNumber(props.zReport.totalSalesIQD)} د.ع
                      </td>
                    </tr>
                    <tr className="border-t border-slate-400">
                      <td className="py-2 px-3 border-l border-slate-300 font-bold">مقبوضات الصندوق وسندات القبض</td>
                      <td className="py-2 px-3 border-l border-slate-300 text-center tabular-nums">
                        {props.zReport.cashReceiptsCount}
                      </td>
                      <td className="py-2 px-3 text-left tabular-nums font-bold">
                        +{formatNumber(props.zReport.cashReceiptsIQD)} د.ع
                      </td>
                    </tr>
                    <tr className="border-t border-slate-400">
                      <td className="py-2 px-3 border-l border-slate-300 font-bold">الصرف النقدي وتسديد الموردين</td>
                      <td className="py-2 px-3 border-l border-slate-300 text-center tabular-nums">—</td>
                      <td className="py-2 px-3 text-left tabular-nums font-bold">
                        -{formatNumber(props.zReport.supplierAndGeneralOutIQD)} د.ع
                      </td>
                    </tr>
                    <tr className="border-t border-slate-400">
                      <td className="py-2 px-3 border-l border-slate-300 font-bold">المصاريف التشغيلية</td>
                      <td className="py-2 px-3 border-l border-slate-300 text-center tabular-nums">
                        {props.zReport.expensesCount}
                      </td>
                      <td className="py-2 px-3 text-left tabular-nums font-bold">
                        -{formatNumber(props.zReport.expensesIQD)} د.ع
                      </td>
                    </tr>
                    <tr className="border-t border-slate-400">
                      <td className="py-2 px-3 border-l border-slate-300 font-bold">مرتجعات المبيعات</td>
                      <td className="py-2 px-3 border-l border-slate-300 text-center tabular-nums">
                        {props.zReport.returnsCount}
                      </td>
                      <td className="py-2 px-3 text-left tabular-nums font-bold">
                        {formatNumber(props.zReport.returnsTotalIQD)} د.ع
                      </td>
                    </tr>
                  </tbody>
                </table>
                <div className="grid grid-cols-3 gap-2 pt-1 tabular-nums text-xs font-extrabold">
                  <div className="border border-slate-700 p-2.5">
                    صافي حركة اليوم: {formatNumber(props.zReport.netDailyCashIQD)} د.ع
                  </div>
                  <div className="border border-slate-700 p-2.5 bg-slate-100">
                    رصيد الصندوق التراكمي: {formatNumber(props.zReport.cumulativeCashboxIQD)} د.ع
                  </div>
                  <div className="border border-slate-700 p-2.5">
                    مجمل ربح اليوم: {formatNumber(props.zReport.grossDayProfitIQD)} د.ع
                  </div>
                </div>
              </div>
            )}
          </div>

          {[settings.businessName, settings.phone, settings.address].some(Boolean) && (
            <div className="border-t border-slate-400 pt-2.5 mt-6 text-center text-[11px] text-slate-600 tabular-nums">
              {[settings.businessName, settings.phone, settings.address]
                .filter(Boolean)
                .join(' · ')}
            </div>
          )}
        </div>
      );
    }

    /* ================= 3. A5 / THERMAL TEMPLATES ================= */
    return (
      <div
        key={`sheet-${template}`}
        dir="rtl"
        style={isForPrint ? undefined : { minHeight: `${baseSheetMinHeight}px` }}
        className={`bg-white text-slate-900 flex flex-col justify-between ${pageMinHClass} ${
          isThermal58
            ? 'p-3 space-y-2.5 text-[11px] w-full'
            : isThermal
              ? 'p-4 space-y-3 text-xs w-full'
              : 'p-6 space-y-4 text-xs w-full'
        }`}
      >
        <div className="space-y-3">
          <div
            className={
              isThermal
                ? 'text-center space-y-2 pb-3 border-b border-dashed border-slate-300'
                : 'flex items-start justify-between gap-4 pb-4 border-b border-slate-200'
            }
          >
            <div
              className={isThermal ? 'flex flex-col items-center gap-1.5' : 'flex items-center gap-3'}
            >
              <div
                className={`rounded-lg overflow-hidden bg-slate-900 shrink-0 border border-slate-200 flex items-center justify-center ${
                  isThermal ? 'w-11 h-11' : 'w-12 h-12'
                }`}
              >
                {!emblemFailed ? (
                  <img
                    key="emblem-img"
                    src={COMPANY_EMBLEM_URL}
                    alt={settings.businessName || docTitle}
                    referrerPolicy="no-referrer"
                    onError={() => setEmblemFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span
                    key="emblem-fallback"
                    className="font-display font-extrabold text-[#F5D061] text-xl"
                  >
                    {settings.businessName?.trim()?.charAt(0) || 'ش'}
                  </span>
                )}
              </div>
              <div>
                <h1
                  className={`font-extrabold text-slate-900 ${
                    isThermal58 ? 'text-sm' : isThermal ? 'text-base' : 'text-lg'
                  }`}
                >
                  {settings.businessName || docTitle}
                </h1>
                {!isThermal && settings.businessSubtitle && (
                  <p className="text-xs text-slate-600 mt-0.5">{settings.businessSubtitle}</p>
                )}
                {(settings.phone || (!isThermal && settings.address)) && (
                  <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                    {settings.phone ? `هاتف: ${settings.phone}` : ''}
                    {settings.phone && !isThermal && settings.address ? ' · ' : ''}
                    {!isThermal && settings.address ? settings.address : ''}
                  </p>
                )}
              </div>
            </div>

            <div
              className={
                isThermal
                  ? 'pt-1 border-t border-dashed border-slate-300 w-full space-y-0.5'
                  : 'text-left shrink-0 space-y-0.5'
              }
            >
              <div className="font-bold text-slate-900">{docTitle}</div>
              <div className="text-[11px] text-slate-600 tabular-nums">
                {voucherReceiptLabel
                  ? `${voucherReceiptLabel} · ${docDate}`
                  : docNumber
                    ? `الرقم: #${docNumber} · ${docDate}`
                    : `الميلادي: ${docDate}`}
              </div>
              <div className="text-[10px] text-slate-600 tabular-nums">
                {docGregorianDate} · {docHijriDate}
                {docTime ? ` · ${docTime}` : ''}
              </div>
            </div>
          </div>

          {props.mode === 'invoice' && (
            <div key="std-mode-invoice" className="space-y-3">
              <div
                className={`py-2 px-3 rounded-lg bg-slate-50 border border-slate-200 ${
                  isThermal ? 'space-y-1 text-xs' : 'grid grid-cols-2 gap-4 text-xs'
                }`}
              >
                <div>
                  <span className="text-slate-500">الطرف: </span>
                  <span className="font-bold text-slate-900">{props.invoice.partyName}</span>
                </div>
                <div className={isThermal ? '' : 'text-left tabular-nums'}>
                  <span className="text-slate-500">العملة: </span>
                  <span className="font-semibold text-slate-900">دينار عراقي (د.ع)</span>
                </div>
                {props.invoice.carrierName && (
                  <div>
                    <span className="text-slate-500">ناقل البضاعة: </span>
                    <span className="font-semibold text-slate-900">
                      {props.invoice.carrierName}
                    </span>
                  </div>
                )}
                {props.invoice.stutaNumber && (
                  <div className={isThermal ? 'tabular-nums' : 'text-left tabular-nums'}>
                    <span className="text-slate-500">رقم الستوتة: </span>
                    <span className="font-semibold text-slate-900">
                      {props.invoice.stutaNumber}
                    </span>
                  </div>
                )}
              </div>

              <table className={`w-full border-collapse ${isThermal ? 'text-[11px]' : 'text-xs'}`}>
                <thead>
                  <tr className="border-b-2 border-slate-300 text-slate-600">
                    {!isThermal && <th className="py-2 px-2 text-right font-semibold">#</th>}
                    <th className="py-2 px-1.5 text-right font-semibold">المادة</th>
                    <th className="py-2 px-1.5 text-center font-semibold">العدد</th>
                    {!isThermal58 && (
                      <th className="py-2 px-1.5 text-left font-semibold">السعر</th>
                    )}
                    <th className="py-2 px-1.5 text-left font-semibold">المجموع</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {props.invoice.items.map((line, idx) => (
                    <tr key={`${line.productId}-${idx}`}>
                      {!isThermal && (
                        <td className="py-2 px-2 text-slate-500 tabular-nums">{idx + 1}</td>
                      )}
                      <td className="py-2 px-1.5 font-medium text-slate-900">
                        {line.productName}
                      </td>
                      <td className="py-2 px-1.5 text-center font-semibold tabular-nums">
                        {formatNumber(line.quantity, 0)}
                      </td>
                      {!isThermal58 && (
                        <td className="py-2 px-1.5 text-left tabular-nums whitespace-nowrap">
                          {formatMoney(line.unitPriceIQD, currency, settings.usdToIqdRate)}
                        </td>
                      )}
                      <td className="py-2 px-1.5 text-left font-semibold tabular-nums whitespace-nowrap">
                        {formatMoney(line.totalIQD, currency, settings.usdToIqdRate)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="flex justify-end pt-3 border-t border-slate-300">
                <div className={`w-full space-y-1.5 ${isThermal ? 'text-xs' : 'max-w-xs text-xs'}`}>
                  <div className="flex justify-between font-bold text-slate-900">
                    <span>{props.invoice.type === 'quote' ? 'إجمالي عرض السعر' : 'صافي الفاتورة'}</span>
                    <span className="tabular-nums">
                      {formatMoney(props.invoice.totalIQD, currency, settings.usdToIqdRate)}
                    </span>
                  </div>
                  {props.invoice.type !== 'quote' && (
                    <>
                      <div className="flex justify-between text-emerald-700 font-medium">
                        <span>الواصل</span>
                        <span className="tabular-nums">
                          {formatMoney(props.invoice.paidIQD, currency, settings.usdToIqdRate)}
                        </span>
                      </div>
                      <div className="flex justify-between text-red-700 font-bold">
                        <span>المتبقي</span>
                        <span className="tabular-nums">
                          {formatMoney(props.invoice.remainingIQD, currency, settings.usdToIqdRate)}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {linkedInvoiceReceipts.length > 0 && (
                <div className="pt-2 border-t border-dashed border-slate-300 text-[11px] space-y-1">
                  <div className="font-bold text-emerald-800">وصولات القبض المسددة:</div>
                  <div className="flex flex-wrap gap-1.5">
                    {linkedInvoiceReceipts.map((r) => {
                      const appEntry = r.appliedInvoices?.find(
                        (a) => a.invoiceId === props.invoice.id
                      );
                      const amt = appEntry ? appEntry.amountIQD : r.amountIQD;
                      return (
                        <span
                          key={r.id}
                          className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 font-bold text-emerald-800 tabular-nums"
                        >
                          وصل {r.receiptNumber} · {formatNumber(amt)} د.ع
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {props.mode === 'return' && (
            <div className="space-y-2.5 text-xs">
              <div className="font-bold">العميل: {props.salesReturn.partyName}</div>
              <table className={`w-full border-collapse ${isThermal ? 'text-[11px]' : 'text-xs'}`}>
                <thead>
                  <tr className="border-b border-slate-300 text-slate-600">
                    <th className="py-1.5 px-1 text-right">المادة</th>
                    <th className="py-1.5 px-1 text-center">العدد</th>
                    <th className="py-1.5 px-1 text-left">المبلغ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {props.salesReturn.items.map((line, idx) => (
                    <tr key={`${line.productId}-${idx}`}>
                      <td className="py-1.5 px-1 font-medium">{line.productName}</td>
                      <td className="py-1.5 px-1 text-center tabular-nums">
                        {formatNumber(line.quantity, 0)}
                      </td>
                      <td className="py-1.5 px-1 text-left font-semibold tabular-nums">
                        {formatMoney(line.totalIQD, currency, settings.usdToIqdRate)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="font-bold pt-2 border-t border-slate-300 flex justify-between">
                <span>إجمالي المرتجع:</span>
                <span className="tabular-nums">
                  {formatMoney(props.salesReturn.totalRefundIQD, currency, settings.usdToIqdRate)}
                </span>
              </div>
            </div>
          )}

          {props.mode === 'statement' && (
            <table className={`w-full border-collapse ${isThermal ? 'text-[11px]' : 'text-xs'}`}>
              <thead>
                <tr className="border-b-2 border-slate-300 text-slate-600">
                  <th className="py-2 px-1.5 text-right">التاريخ</th>
                  <th className="py-2 px-1.5 text-right">البيان</th>
                  <th className="py-2 px-1.5 text-left">الرصيد</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {statementData.rows.map(({ tx, runningBalanceIQD }) => (
                  <tr key={tx.id}>
                    <td className="py-2 px-1.5 tabular-nums">
                      {formatBySetting(tx.date, settings.dateFormat)}
                    </td>
                    <td className="py-2 px-1.5">{tx.title}</td>
                    <td className="py-2 px-1.5 text-left font-bold tabular-nums">
                      {formatMoney(runningBalanceIQD, currency, settings.usdToIqdRate)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {props.mode === 'voucher' && voucherSummary && (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2 text-xs">
              {voucherReceiptLabel && (
                <div className="font-extrabold text-emerald-800 tabular-nums">
                  {voucherReceiptLabel}
                </div>
              )}
              <div>
                <span className="text-slate-500">الطرف: </span>
                <span className="font-bold text-slate-900">{voucherSummary.customerName}</span>
              </div>
              {props.transaction.receivedFromName &&
                props.transaction.receivedFromName.trim() !== voucherSummary.customerName && (
                  <div>
                    <span className="text-slate-500">أستلم من السيد: </span>
                    <span className="font-bold text-slate-900">
                      {props.transaction.receivedFromName}
                    </span>
                  </div>
                )}
              {showPrevBalance && typeof voucherSummary.previousIQD === 'number' && (
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-dashed border-slate-300 tabular-nums">
                  <span className="text-slate-600">الحساب السابق:</span>
                  <span className="font-bold text-slate-900">
                    {formatMoney(Math.abs(voucherSummary.previousIQD), currency, settings.usdToIqdRate)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2 font-extrabold text-sm tabular-nums">
                <span>{voucherSummary.amountLabel}:</span>
                <span>{formatMoney(props.transaction.amountIQD, currency, settings.usdToIqdRate)}</span>
              </div>
              {typeof voucherSummary.remainingIQD === 'number' &&
                (voucherSummary.isRemainingStyle || Boolean(props.party)) && (
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-300 font-extrabold text-sm text-amber-800 tabular-nums">
                    <span>{voucherSummary.remainingLabel}:</span>
                    <span>
                      {formatMoney(voucherSummary.remainingIQD, currency, settings.usdToIqdRate)}
                    </span>
                  </div>
                )}
              <div className="pt-1 border-t border-dashed border-slate-300">
                <span className="text-slate-500">البيان: </span>
                <span className="font-semibold text-slate-900">{props.transaction.title}</span>
              </div>
              {props.transaction.notes &&
                props.transaction.notes.trim() !== props.transaction.title.trim() && (
                  <div>
                    <span className="text-slate-500">الملاحظات: </span>
                    <span className="text-slate-800">{props.transaction.notes}</span>
                  </div>
                )}
              {props.transaction.appliedInvoices && props.transaction.appliedInvoices.length > 0 && (
                <div className="pt-1.5 border-t border-dashed border-slate-300 text-[11px] space-y-1">
                  <div className="font-bold text-slate-700">الفواتير المسددة:</div>
                  {props.transaction.appliedInvoices.map((app) => (
                    <div key={app.invoiceId} className="tabular-nums text-emerald-800 font-bold">
                      فاتورة #{app.invoiceNumber.replace(/^AF-/, '')} · {formatNumber(app.amountIQD)} د.ع
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {props.mode === 'pricelist' && (
            <table className={`w-full border-collapse ${isThermal ? 'text-[11px]' : 'text-xs'}`}>
              <thead>
                <tr className="border-b-2 border-slate-300 text-slate-600">
                  <th className="py-2 px-1.5 text-right">الصنف</th>
                  <th className="py-2 px-1.5 text-center">الوحدة</th>
                  <th className="py-2 px-1.5 text-left">السعر</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {props.products.map((prod) => (
                  <tr key={prod.id}>
                    <td className="py-2 px-1.5 font-semibold">{prod.name}</td>
                    <td className="py-2 px-1.5 text-center">{prod.unit}</td>
                    <td className="py-2 px-1.5 text-left font-bold tabular-nums">
                      {formatMoney(prod.sellPriceIQD, currency, settings.usdToIqdRate)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {props.mode === 'zreport' && (
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5 text-xs tabular-nums">
              <div className="flex justify-between font-bold">
                <span>المبيعات النقدية:</span>
                <span>{formatMoney(props.zReport.cashSalesIQD, currency, settings.usdToIqdRate)}</span>
              </div>
              <div className="flex justify-between font-bold">
                <span>المبيعات الآجلة:</span>
                <span>{formatMoney(props.zReport.creditSalesIQD, currency, settings.usdToIqdRate)}</span>
              </div>
              <div className="flex justify-between font-extrabold border-t border-slate-300 pt-1">
                <span>إجمالي المبيعات ({props.zReport.salesCount}):</span>
                <span>{formatMoney(props.zReport.totalSalesIQD, currency, settings.usdToIqdRate)}</span>
              </div>
              <div className="flex justify-between text-emerald-700 font-bold">
                <span>سندات القبض:</span>
                <span>+{formatMoney(props.zReport.cashReceiptsIQD, currency, settings.usdToIqdRate)}</span>
              </div>
              <div className="flex justify-between text-red-700 font-bold">
                <span>المصاريف والصرف:</span>
                <span>-{formatMoney(props.zReport.expensesIQD + props.zReport.supplierAndGeneralOutIQD, currency, settings.usdToIqdRate)}</span>
              </div>
              <div className="flex justify-between font-extrabold border-t border-slate-300 pt-1">
                <span>صافي حركة اليوم:</span>
                <span>{formatMoney(props.zReport.netDailyCashIQD, currency, settings.usdToIqdRate)}</span>
              </div>
              <div className="flex justify-between font-extrabold">
                <span>رصيد الصندوق التراكمي:</span>
                <span>{formatMoney(props.zReport.cumulativeCashboxIQD, currency, settings.usdToIqdRate)}</span>
              </div>
            </div>
          )}
        </div>

        <div className="pt-4 mt-4 border-t border-slate-200 flex items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            {showOrganizer && settings.organizerName
              ? `المنظم: ${settings.organizerName}`
              : 'توقيع الإدارة'}
          </span>
          <DocumentQrCode value={qrPayloadText} size={46} />
          <span>توقيع المستلم</span>
        </div>
      </div>
    );
  };

  const previewCardMaxWidth = isThermal58
    ? 'max-w-[230px]'
    : isThermal
      ? 'max-w-[280px]'
      : orientation === 'landscape'
        ? 'max-w-[390px]'
        : isA5
          ? 'max-w-[270px]'
          : 'max-w-[300px]';

  const fitScale = previewFrameWidth / baseSheetWidth;
  const effectivePreviewScale = fitScale * (scalePercent / 100);
  const scaledHeight = Math.max(
    Math.round(baseSheetMinHeight * fitScale),
    Math.round(measuredSheetHeight * effectivePreviewScale)
  );

  const modalContent = (
    <div
      dir="rtl"
      className="print-modal-root fixed inset-0 z-50 bg-[#F6F4FA] dark:bg-[#050408] text-slate-900 dark:text-white flex flex-col overflow-y-auto print:static print:bg-white print:p-0 print:overflow-visible"
    >
      <style>{dynamicPageCss}</style>

      {/* Top Navigation Bar: Close (Right) | Title (Center) | Share + PDF + Print (Left) */}
      <header className="no-print sticky top-0 z-30 bg-[#F6F4FA]/95 dark:bg-[#050408]/95 backdrop-blur px-3 sm:px-4 py-2.5 sm:py-3">
        <div className="max-w-lg mx-auto flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white dark:bg-[#1C1E26] border border-slate-200/80 dark:border-slate-700/60 flex items-center justify-center text-slate-800 dark:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            aria-label="إغلاق"
          >
            <X className="w-4.5 h-4.5 sm:w-5 sm:h-5" />
          </button>

          <h2 className="text-[13px] sm:text-base font-extrabold text-slate-900 dark:text-white whitespace-nowrap truncate">
            معاينة وتصدير PDF
          </h2>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center shadow-sm transition-colors cursor-pointer"
              aria-label="إرسال عبر واتساب"
              title="إرسال عبر واتساب مباشرة"
            >
              <MessageCircle className="w-4 h-4" />
            </a>

            <button
              type="button"
              onClick={handleShareOrCopy}
              disabled={exportBusy !== null}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white dark:bg-[#1C1E26] border border-slate-200/80 dark:border-slate-700/60 flex items-center justify-center text-slate-800 dark:text-[#F5D061] hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
              aria-label="مشاركة"
              title="مشاركة PDF / نسخ"
            >
              {exportBusy === 'share' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : copiedReceipt ? (
                <Check className="w-4.5 h-4.5 text-emerald-500" />
              ) : (
                <Share2 className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={exportBusy !== null}
              className="h-9 sm:h-10 px-2.5 sm:px-3.5 rounded-full bg-[#0C0A14] dark:bg-[#140E24] border border-[#D4AF37]/45 text-[#F5D061] hover:bg-[#140E24] flex items-center justify-center gap-1 text-[11px] sm:text-xs font-extrabold shadow-sm transition-colors cursor-pointer disabled:opacity-50"
              aria-label="حفظ PDF"
              title="حفظ وتنزيل كملف PDF"
            >
              {exportBusy === 'pdf' ? (
                <Loader2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 animate-spin" />
              ) : (
                <FileDown className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              )}
              <span>PDF</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] flex items-center justify-center shadow-sm transition-colors cursor-pointer"
              aria-label="طباعة"
              title={
                props.mode === 'invoice' && props.isDraftPreview
                  ? 'حفظ والطباعة'
                  : 'طباعة مباشرة'
              }
            >
              <Printer className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Options & Preview Content */}
      <main className="no-print flex-1 w-full max-w-lg mx-auto px-4 pb-8 space-y-4">
        {pdfNotice && (
          <div className="px-4 py-2.5 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] border border-[#D4AF37]/40 text-[#F5D061] text-xs font-bold text-center shadow-sm">
            {pdfNotice}
          </div>
        )}

        {props.mode === 'voucher' && props.transaction.kind === 'payment_in' && (
          <div className="rounded-2xl bg-[#0C0A14] border border-[#D4AF37]/40 p-2 grid grid-cols-3 gap-1.5">
            {(
              [
                {
                  id: 'receipt-remaining-card' as const,
                  label: 'وصل متبقي',
                  nextOrientation: 'landscape' as const,
                },
                {
                  id: 'receipt-voucher-card' as const,
                  label: 'وصل استلام',
                  nextOrientation: 'landscape' as const,
                },
                {
                  id: 'receipt-dual-card' as const,
                  label: 'الاثنان معاً',
                  nextOrientation: 'portrait' as const,
                },
              ]
            ).map((btn) => {
              const active = template === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => {
                    setTemplate(btn.id);
                    setOrientation(btn.nextOrientation);
                  }}
                  className={`py-2 px-2 rounded-xl text-xs font-extrabold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#D4AF37] text-[#050408] shadow-xs'
                      : 'text-[#F5D061] hover:bg-white/10'
                  }`}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>
        )}

        {props.mode === 'invoice' && props.isDraftPreview && props.onConfirmSaveAndPrint && (
          <button
            type="button"
            onClick={props.onConfirmSaveAndPrint}
            className="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>
              {props.invoice.type === 'quote'
                ? 'حفظ عرض السعر والطباعة'
                : props.invoice.type === 'purchase'
                  ? 'اعتماد الشراء والطباعة'
                  : 'حفظ الفاتورة والطباعة'}
            </span>
          </button>
        )}

        {/* Row 1 Card: الطابعة */}
        <button
          type="button"
          onClick={() => {
            setPrinterInput(selectedPrinter);
            setPrinterNotice(null);
            setPrinterSheetOpen(true);
          }}
          className="w-full rounded-2xl bg-white dark:bg-[#1C1C1E] border border-slate-200/70 dark:border-slate-800/80 px-4 py-3.5 flex items-center justify-between gap-3 text-right hover:bg-slate-50 dark:hover:bg-[#242426] transition-colors cursor-pointer"
        >
          <span className="text-[15px] font-bold text-slate-900 dark:text-white">الطابعة</span>
          <span className="flex items-center gap-1.5 text-sm font-medium text-slate-500 dark:text-slate-400 truncate">
            <span className="truncate">{selectedPrinter || 'لم يتم تحديد أية طابعة'}</span>
            <ChevronLeft className="w-4 h-4 shrink-0 text-slate-400" />
          </span>
        </button>

        {/* Grouped 5-Row Options Card matching IMG_5568 */}
        <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-slate-200/70 dark:border-slate-800/80 divide-y divide-slate-100 dark:divide-slate-800/80 overflow-hidden">
          {/* 1. النُسخ */}
          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <span className="text-[15px] font-bold text-slate-900 dark:text-white">النُسخ</span>
            <div className="flex items-center gap-2.5">
              <span className="min-w-[54px] py-1.5 px-3 rounded-xl bg-slate-100 dark:bg-[#2C2C2E] text-center text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                {copies}
              </span>
              <div className="inline-flex items-center rounded-xl bg-slate-100 dark:bg-[#2C2C2E] divide-x divide-x-reverse divide-slate-200 dark:divide-slate-700 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setCopies((c) => Math.max(1, c - 1))}
                  disabled={copies <= 1}
                  className="px-3 py-1.5 text-slate-700 dark:text-slate-200 disabled:opacity-35 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
                  aria-label="إنقاص النسخ"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setCopies((c) => Math.min(20, c + 1))}
                  disabled={copies >= 20}
                  className="px-3 py-1.5 text-slate-700 dark:text-slate-200 disabled:opacity-35 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
                  aria-label="زيادة النسخ"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* 2. النطاق */}
          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <span className="text-[15px] font-bold text-slate-900 dark:text-white">النطاق</span>
            <button
              type="button"
              onClick={() => setPageRangeMode((m) => (m === 'first' ? 'all' : 'first'))}
              className="text-sm font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              {pageRangeMode === 'first' || totalPages === 1
                ? 'الصفحة 1'
                : `كل الصفحات (${totalPages})`}
            </button>
          </div>

          {/* 3. حجم الورق والنموذج (and Subscription Templates picker) */}
          <button
            type="button"
            onClick={() => setPaperSheetOpen(true)}
            className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-right hover:bg-slate-50 dark:hover:bg-[#242426] transition-colors cursor-pointer"
          >
            <span className="text-[15px] font-bold text-slate-900 dark:text-white">
              القالب وحجم الورق
            </span>
            <span className="flex items-center gap-1.5 text-sm font-medium text-slate-500 dark:text-slate-400 min-w-0">
              <span className="truncate max-w-[170px]">
                {TEMPLATE_OPTIONS.find((t) => t.id === template)?.label || PAPER_SIZE_LABELS[currentPaper]}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#2C2C2E] text-[11px] font-bold shrink-0">
                {PAPER_SIZE_LABELS[currentPaper]}
              </span>
              <ChevronLeft className="w-4 h-4 text-slate-400 shrink-0" />
            </span>
          </button>

          {/* 4. الاتجاه */}
          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <span className="text-[15px] font-bold text-slate-900 dark:text-white">الاتجاه</span>
            <div className="flex items-center gap-3">
              <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
                {orientation === 'portrait' ? 'رأسي' : 'أفقي'}
              </span>
              <div className="inline-flex items-center p-1 rounded-full bg-slate-100 dark:bg-[#2C2C2E] gap-0.5">
                <button
                  type="button"
                  onClick={() => setOrientation('portrait')}
                  className={`w-10 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                    orientation === 'portrait'
                      ? 'bg-white dark:bg-[#636366] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                  aria-label="اتجاه رأسي"
                  title="رأسي"
                >
                  <span className="w-3.5 h-4.5 border-[1.5px] border-current rounded-[2px] inline-block" />
                </button>
                <button
                  type="button"
                  onClick={() => setOrientation('landscape')}
                  className={`w-10 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                    orientation === 'landscape'
                      ? 'bg-white dark:bg-[#636366] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                  aria-label="اتجاه أفقي"
                  title="أفقي"
                >
                  <span className="w-4.5 h-3.5 border-[1.5px] border-current rounded-[2px] inline-block" />
                </button>
              </div>
            </div>
          </div>

          {/* 5. التحجيم */}
          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <span className="text-[15px] font-bold text-slate-900 dark:text-white">التحجيم</span>
            <div className="flex items-center gap-2.5">
              <span className="min-w-[66px] py-1.5 px-3 rounded-xl bg-slate-100 dark:bg-[#2C2C2E] text-center text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                %{scalePercent}
              </span>
              <div className="inline-flex items-center rounded-xl bg-slate-100 dark:bg-[#2C2C2E] divide-x divide-x-reverse divide-slate-200 dark:divide-slate-700 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setScalePercent((s) => Math.max(50, s - 10))}
                  disabled={scalePercent <= 50}
                  className="px-3 py-1.5 text-slate-700 dark:text-slate-200 disabled:opacity-35 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
                  aria-label="تصغير التحجيم"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setScalePercent((s) => Math.min(150, s + 10))}
                  disabled={scalePercent >= 150}
                  className="px-3 py-1.5 text-slate-700 dark:text-slate-200 disabled:opacity-35 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
                  aria-label="تكبير التحجيم"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
          {/* 6. هوامش PDF */}
          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <span className="text-[15px] font-bold text-slate-900 dark:text-white">الهوامش</span>
            <div className="inline-flex items-center p-1 rounded-full bg-slate-100 dark:bg-[#2C2C2E] gap-0.5">
              {([
                { val: 4 as const, label: 'ضيق' },
                { val: 6 as const, label: 'قياسي' },
                { val: 10 as const, label: 'واسع' },
              ]).map((m) => (
                <button
                  key={m.val}
                  type="button"
                  onClick={() => setPdfMarginMm(m.val)}
                  className={`px-3 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                    pdfMarginMm === m.val
                      ? 'bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408] shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {/* 7. نمط الألوان (ملون / أبيض وأسود) */}
          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <span className="text-[15px] font-bold text-slate-900 dark:text-white">لون المستند</span>
            <div className="inline-flex items-center p-1 rounded-full bg-slate-100 dark:bg-[#2C2C2E] gap-0.5">
              <button
                type="button"
                onClick={() => setColorMode('color')}
                className={`px-3.5 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                  colorMode === 'color'
                    ? 'bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408] shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                ملون
              </button>
              <button
                type="button"
                onClick={() => setColorMode('bw')}
                className={`px-3.5 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                  colorMode === 'bw'
                    ? 'bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408] shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                أبيض وأسود
              </button>
            </div>
          </div>

          {/* 8. خيارات إظهار التفاصيل في PDF */}
          <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
              تفاصيل النسخة
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowPrevBalance((v) => !v)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                  showPrevBalance
                    ? 'bg-[#0C0A14] dark:bg-[#D4AF37]/20 text-[#F5D061] border-[#D4AF37]/50'
                    : 'bg-slate-50 dark:bg-[#2C2C2E] text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                }`}
              >
                {showPrevBalance ? '✓ الرصيد السابق' : 'الرصيد السابق'}
              </button>
              <button
                type="button"
                onClick={() => setShowOrganizer((v) => !v)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                  showOrganizer
                    ? 'bg-[#0C0A14] dark:bg-[#D4AF37]/20 text-[#F5D061] border-[#D4AF37]/50'
                    : 'bg-slate-50 dark:bg-[#2C2C2E] text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                }`}
              >
                {showOrganizer ? '✓ اسم المنظم' : 'اسم المنظم'}
              </button>
            </div>
          </div>
        </div>

        {/* Direct PDF, Receipt Image & Print Action Buttons */}
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={exportBusy !== null}
              className="py-3 px-4 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] disabled:opacity-50 text-[#050408] font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
            >
              {exportBusy === 'pdf' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileDown className="w-4 h-4" />
              )}
              <span>{exportBusy === 'pdf' ? 'جاري التجهيز...' : 'تنزيل PDF'}</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="py-3 px-4 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] hover:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/40 font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة مباشرة</span>
            </button>
          </div>

          {props.mode === 'voucher' && isReceiptArtworkTemplate && (
            <button
              type="button"
              onClick={handleSaveOrShareReceiptImage}
              disabled={exportBusy !== null}
              className="w-full py-2.5 px-4 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-[#D4AF37]/50 hover:bg-[#FAF6EA] dark:hover:bg-[#242426] disabled:opacity-50 text-slate-900 dark:text-[#F5D061] font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer"
            >
              {exportBusy === 'image' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ImageDown className="w-4 h-4 text-[#9A7214] dark:text-[#F5D061]" />
              )}
              <span>
                {exportBusy === 'image'
                  ? 'جاري تجهيز صورة الوصل...'
                  : 'حفظ / إرسال الوصل كصورة (PNG)'}
              </span>
            </button>
          )}
        </div>

        {/* True-Ratio Scaled Miniature Page Preview */}
        <div className="pt-1 flex flex-col items-center gap-2.5">
          <div
            ref={previewFrameRef}
            style={{ height: `${scaledHeight}px` }}
            className={`relative w-full ${previewCardMaxWidth} bg-white text-slate-900 rounded-sm shadow-xl border border-slate-200/80 dark:border-slate-700/60 overflow-hidden transition-[max-width] ${
              colorMode === 'bw' ? 'grayscale' : ''
            }`}
          >
            {/* LTR coordinate container so centered scaling never drifts in RTL */}
            <div dir="ltr" className="relative w-full h-full">
              <div
                ref={previewSheetRef}
                style={{
                  width: `${baseSheetWidth}px`,
                  position: 'absolute',
                  top: 0,
                  left: '50%',
                  transform: `translateX(-50%) scale(${effectivePreviewScale})`,
                  transformOrigin: 'top center',
                }}
              >
                {renderPrintableSheet(false)}
              </div>
            </div>
          </div>

          <span className="px-4 py-1 rounded-full bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/30 text-xs font-extrabold shadow-xs tabular-nums">
            {totalPages === 1 ? 'صفحة 1 من 1' : `عدد الصفحات التقديري: ${totalPages}`}
          </span>
        </div>
      </main>

      {/* Off-screen unscaled capture node for high-DPI multi-page PDF generation */}
      <div
        aria-hidden="true"
        className="no-print fixed -left-[99999px] top-0 pointer-events-none opacity-100"
      >
        <div
          ref={pdfCaptureRef}
          style={{ width: `${baseSheetWidth}px` }}
          className="bg-white text-slate-900"
        >
          {renderPrintableSheet(false)}
        </div>
      </div>

      {/* Actual Print Output (only visible when printing, isolated from app UI) */}
      <div
        className={`hidden print:block print-container ${colorMode === 'bw' ? 'grayscale' : ''}`}
      >
        {Array.from({ length: copies }).map((_, copyIdx) => (
          <div
            key={`print-copy-${copyIdx}`}
            className={copyIdx < copies - 1 ? 'break-after-page' : undefined}
            style={
              scalePercent === 100
                ? undefined
                : ({ zoom: scalePercent / 100 } as React.CSSProperties)
            }
          >
            {renderPrintableSheet(true)}
          </div>
        ))}
      </div>

      {/* Printer Selector Modal */}
      {printerSheetOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={() => setPrinterSheetOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#1C1C1E] rounded-t-[28px] sm:rounded-[28px] border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                تحديد الطابعة
              </h3>
              <button
                type="button"
                onClick={() => setPrinterSheetOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-xl cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setSelectedPrinter('');
                setPrinterInput('');
                setPrinterSheetOpen(false);
              }}
              className="w-full px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-700 flex items-center justify-between text-sm font-bold text-slate-800 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
            >
              <span>طابعة النظام الافتراضية / PDF</span>
              {!selectedPrinter && <Check className="w-4 h-4 text-[#D4AF37]" />}
            </button>

            <button
              type="button"
              onClick={handleBluetoothPrinterScan}
              className="w-full px-4 py-3 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] hover:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/35 text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Bluetooth className="w-4 h-4" />
              <span>البحث عن طابعة بلوتوث</span>
            </button>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={printerInput}
                onChange={(e) => setPrinterInput(e.target.value)}
                placeholder="أو اكتب اسم الطابعة (مثل: XP-80)"
                className="flex-1 px-3.5 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm outline-none focus:border-[#D4AF37]"
              />
              <button
                type="button"
                onClick={() => {
                  setSelectedPrinter(printerInput.trim());
                  setPrinterSheetOpen(false);
                }}
                className="px-4 py-2.5 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-sm font-extrabold cursor-pointer"
              >
                حفظ
              </button>
            </div>

            {printerNotice && (
              <p className="text-xs text-amber-600 dark:text-amber-400 font-medium">
                {printerNotice}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Paper Size & Template Selector Modal */}
      {paperSheetOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={() => setPaperSheetOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[85vh] overflow-y-auto bg-white dark:bg-[#1C1C1E] rounded-t-[28px] sm:rounded-[28px] border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between pb-1">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                حجم الورق ونموذج الطباعة
              </h3>
              <button
                type="button"
                onClick={() => setPaperSheetOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-xl cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!hasActiveSubscription && (
              <div className="px-3 py-2 rounded-xl bg-[#0C0A14] text-[#F5D061] border border-[#D4AF37]/40 text-[11px] font-bold flex items-center gap-2">
                <Crown className="w-4 h-4 shrink-0" />
                <span>قوالب VIP والسحابة مفعّلة بالكامل عند الاشتراك الشهري (15,000 د.ع)</span>
              </div>
            )}

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {TEMPLATE_OPTIONS.filter(
                (opt) =>
                  (!opt.voucherOnly || props.mode === 'voucher') &&
                  (!opt.invoiceOnly || props.mode === 'invoice')
              ).map((opt) => {
                  const active = template === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setTemplate(opt.id);
                        if (
                          opt.id === 'receipt-remaining-card' ||
                          opt.id === 'receipt-voucher-card'
                        ) {
                          setOrientation('landscape');
                        } else {
                          setOrientation('portrait');
                        }
                        setPaperSheetOpen(false);
                      }}
                      className="w-full py-3 px-2 flex items-center justify-between gap-3 text-right hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-xl cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                          <span>{opt.label}</span>
                          {opt.isSubscription && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#0C0A14] text-[#F5D061] border border-[#D4AF37]/40 text-[10px] font-extrabold">
                              <Crown className="w-2.5 h-2.5" />
                              <span>ضمن الاشتراك</span>
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {opt.desc}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                          {PAPER_SIZE_LABELS[opt.paper]}
                        </span>
                        {active && <Check className="w-4 h-4 text-[#D4AF37]" />}
                      </div>
                    </button>
                  );
                }
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return createPortal(modalContent, document.body);
}
