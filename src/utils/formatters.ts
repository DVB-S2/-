import type { AccountParty, BusinessSettings, CurrencyCode } from '../types/ledger';

export function formatNumber(value: number, maxDecimals = 0): string {
  const safe = Number.isFinite(value) ? value : 0;
  const safeMax = Math.min(20, Math.max(0, Math.floor(Number.isFinite(maxDecimals) ? maxDecimals : 0)));
  const safeMin = safeMax > 0 && safe % 1 !== 0 ? Math.min(2, safeMax) : 0;
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: safeMax,
    minimumFractionDigits: safeMin,
  }).format(safe);
}

export function formatMoney(
  amountIQD: number,
  currency: CurrencyCode,
  usdToIqdRate: number,
  options?: { showPlus?: boolean }
): string {
  const safeRate = usdToIqdRate > 0 ? usdToIqdRate : 1500;
  const sign = amountIQD < 0 ? '-' : options?.showPlus && amountIQD > 0 ? '+' : '';
  const absIQD = Math.abs(amountIQD);

  if (currency === 'USD') {
    const usd = absIQD / safeRate;
    return `${sign}$${formatNumber(usd, 2)}`;
  }

  return `${sign}${formatNumber(Math.round(absIQD), 0)} د.ع`;
}

export function formatDualMoney(amountIQD: number, usdToIqdRate: number): string {
  const iqd = formatMoney(amountIQD, 'IQD', usdToIqdRate);
  const usd = formatMoney(amountIQD, 'USD', usdToIqdRate);
  return `${iqd} (${usd})`;
}

function parseSafeDate(isoDate: string): Date | null {
  if (!isoDate) return null;
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(isoDate.trim())
    ? `${isoDate.trim()}T12:00:00`
    : isoDate;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDateAr(isoDate: string): string {
  if (!isoDate) return '—';
  const d = parseSafeDate(isoDate);
  if (!d) return isoDate;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}/${month}/${day}`;
}

export function formatGregorianDateAr(isoDate: string, includeWeekday = false): string {
  if (!isoDate) return '—';
  const d = parseSafeDate(isoDate);
  if (!d) return isoDate;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const formatted = `${year}/${month}/${day}`;
  if (!includeWeekday) return formatted;
  try {
    const weekday = new Intl.DateTimeFormat('ar-IQ', { weekday: 'long' }).format(d);
    return `${weekday} ${formatted}`;
  } catch {
    return formatted;
  }
}

export function formatHijriDateAr(isoDate: string): string {
  if (!isoDate) return '—';
  const d = parseSafeDate(isoDate);
  if (!d) return '—';
  const locales = ['ar-IQ-u-ca-islamic-umalqura-nu-latn', 'ar-SA-u-ca-islamic-umalqura-nu-latn', 'ar-u-ca-islamic-nu-latn'];
  for (const loc of locales) {
    try {
      return new Intl.DateTimeFormat(loc, {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(d);
    } catch {
      // try next locale
    }
  }
  return formatGregorianDateAr(isoDate);
}

export function formatTimeAr(isoTimestamp?: string, includeSeconds = false): string {
  if (!isoTimestamp) return '';
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return '';
  let hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const seconds = String(d.getSeconds()).padStart(2, '0');
  const period = hours >= 12 ? 'م' : 'ص';
  hours = hours % 12 || 12;
  const hh = String(hours).padStart(2, '0');
  return includeSeconds ? `${hh}:${minutes}:${seconds} ${period}` : `${hh}:${minutes} ${period}`;
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildWhatsAppReminderUrl(
  party: AccountParty,
  settings: BusinessSettings,
  currency: CurrencyCode
): string {
  const cleanedPhone = party.phone.replace(/[^\d]/g, '');
  const formattedPhone = cleanedPhone.startsWith('07')
    ? `964${cleanedPhone.slice(1)}`
    : cleanedPhone.startsWith('964')
      ? cleanedPhone
      : cleanedPhone;

  const amountStr = formatMoney(Math.abs(party.balanceIQD), currency, settings.usdToIqdRate);
  const directionText =
    party.role === 'customer'
      ? party.balanceIQD > 0
        ? `الرصيد المستحق بذمتكم لصالح ${settings.businessName} هو: ${amountStr}`
        : `رصيدكم الدائن لدينا هو: ${amountStr}`
      : party.balanceIQD > 0
        ? `الرصيد المستحق لكم بذمتنا هو: ${amountStr}`
        : `الرصيد المودع لدينا لدى حضرتكم هو: ${amountStr}`;

  const text = `تحية طيبة أستاذ ${party.name}،\nنود إعلامكم بكشف حسابكم لدى *${settings.businessName}*:\n${directionText}\nتاريخ الإشعار: ${formatDateAr(new Date().toISOString())}\nشكراً لتعاملكم الدائم معنا.`;
  const encoded = encodeURIComponent(text);
  return formattedPhone
    ? `https://wa.me/${formattedPhone}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

export function addDaysIso(baseIsoDate: string, days: number): string {
  const base = baseIsoDate ? new Date(`${baseIsoDate}T00:00:00`) : new Date();
  if (Number.isNaN(base.getTime())) return todayIsoDate();
  base.setDate(base.getDate() + days);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildAccountStatementText(
  party: AccountParty,
  settings: BusinessSettings,
  currency: CurrencyCode,
  recentCount = 5,
  recentTxs: { date: string; title: string; amountIQD: number; kind: string }[] = []
): string {
  const amountStr = formatMoney(Math.abs(party.balanceIQD), currency, settings.usdToIqdRate);
  const statusLabel =
    party.balanceIQD === 0
      ? 'الحساب خالص (0)'
      : party.role === 'customer'
        ? party.balanceIQD > 0
          ? `المبلغ المستحق بذمتكم: ${amountStr}`
          : `رصيدكم المقدم لدينا: ${amountStr}`
        : party.balanceIQD > 0
          ? `المبلغ المستحق لكم بذمتنا: ${amountStr}`
          : `الرصيد المودع لدينا عندكم: ${amountStr}`;

  const lines = [
    `*${settings.businessName}*`,
    `كشف حساب: ${party.name}`,
    `التاريخ: ${formatDateAr(new Date().toISOString())}`,
    statusLabel,
  ];

  if (recentTxs.length > 0) {
    lines.push('', `آخر ${Math.min(recentCount, recentTxs.length)} حركات:`);
    recentTxs.slice(0, recentCount).forEach((tx) => {
      lines.push(
        `• ${formatDateAr(tx.date)} | ${tx.title}: ${formatMoney(tx.amountIQD, currency, settings.usdToIqdRate)}`
      );
    });
  }

  lines.push('', `هاتف الشركة: ${settings.phone}`);
  return lines.join('\n');
}

export function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escapeCell = (cell: string | number) => {
    const str = String(cell ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvBody = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csvBody], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function normalizeIraqPhoneForWhatsApp(phone?: string): string {
  if (!phone) return '';
  const digits = phone.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00964')) return digits.slice(2);
  if (digits.startsWith('964')) return digits;
  if (digits.startsWith('07')) return `964${digits.slice(1)}`;
  if (digits.startsWith('7') && digits.length === 10) return `964${digits}`;
  return digits;
}

export function buildWhatsAppTextUrl(phone: string | undefined, text: string): string {
  const formatted = normalizeIraqPhoneForWhatsApp(phone);
  const encoded = encodeURIComponent(text);
  return formatted ? `https://wa.me/${formatted}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function buildInvoiceWhatsAppText(params: {
  businessName: string;
  businessPhone?: string;
  invoiceNumber: string;
  type: 'sale' | 'purchase' | 'quote';
  partyName: string;
  date: string;
  totalIQD: number;
  paidIQD: number;
  remainingIQD: number;
  itemsCount: number;
  currency: CurrencyCode;
  usdToIqdRate: number;
  itemsSummary?: string[];
}): string {
  const label =
    params.type === 'quote'
      ? 'عرض سعر'
      : params.type === 'purchase'
        ? 'فاتورة مشتريات'
        : 'فاتورة مبيعات';
  const lines = [
    `*${params.businessName || 'الشركة'}*`,
    `${label} رقم: *#${params.invoiceNumber}*`,
    `الطرف: ${params.partyName}`,
    `التاريخ: ${formatDateAr(params.date)}`,
    `عدد المواد: ${params.itemsCount}`,
  ];
  if (params.itemsSummary && params.itemsSummary.length > 0) {
    lines.push('', 'التفاصيل:', ...params.itemsSummary.slice(0, 8));
    if (params.itemsSummary.length > 8) {
      lines.push(`... و${params.itemsSummary.length - 8} مواد أخرى`);
    }
  }
  lines.push(
    '',
    `الصافي: *${formatMoney(params.totalIQD, params.currency, params.usdToIqdRate)}*`
  );
  if (params.type !== 'quote') {
    lines.push(
      `الواصل: ${formatMoney(params.paidIQD, params.currency, params.usdToIqdRate)}`,
      `المتبقي: ${formatMoney(params.remainingIQD, params.currency, params.usdToIqdRate)}`
    );
  } else {
    lines.push('ملاحظة: عرض سعر استرشادي لا يترتب عليه قيد مالي إلا بعد الاعتماد.');
  }
  if (params.businessPhone) {
    lines.push('', `للتواصل: ${params.businessPhone}`);
  }
  return lines.join('\n');
}

export function buildVoucherWhatsAppText(params: {
  businessName: string;
  businessPhone?: string;
  voucherNumber: string;
  receiptNumber?: number;
  kindLabel: string;
  partyName: string;
  receivedFromName?: string;
  date: string;
  amountIQD: number;
  amountLabel?: string;
  previousBalanceIQD?: number;
  remainingAfterIQD?: number;
  title?: string;
  notes?: string;
  currency: CurrencyCode;
  usdToIqdRate: number;
}): string {
  const cleanNumber = params.voucherNumber.replace(/^#+/, '');
  const lines = [
    `*${params.businessName || 'الشركة'}*`,
    `${params.kindLabel} رقم: *#${cleanNumber}*`,
    typeof params.receiptNumber === 'number'
      ? `رقم الوصل: ${String(params.receiptNumber).padStart(4, '0')}`
      : '',
    `الاسم: ${params.partyName}`,
    params.receivedFromName && params.receivedFromName !== params.partyName
      ? `أستلم من السيد: ${params.receivedFromName}`
      : '',
    `التاريخ: ${formatDateAr(params.date)}`,
    typeof params.previousBalanceIQD === 'number'
      ? `الحساب السابق: ${formatMoney(params.previousBalanceIQD, params.currency, params.usdToIqdRate)}`
      : '',
    `${params.amountLabel || 'المبلغ المستلم'}: *${formatMoney(params.amountIQD, params.currency, params.usdToIqdRate)}*`,
  ].filter(Boolean);

  if (params.remainingAfterIQD !== undefined) {
    lines.push(
      `مبلغ المتبقي: *${formatMoney(params.remainingAfterIQD, params.currency, params.usdToIqdRate)}*`
    );
  }
  if (params.title) {
    lines.push(`البيان: ${params.title}`);
  }
  if (params.notes && params.notes !== params.title) {
    lines.push(`الملاحظات: ${params.notes}`);
  }
  if (params.businessPhone) {
    lines.push('', `للتواصل: ${params.businessPhone}`);
  }
  return lines.join('\n');
}

export function buildInstallmentAlertWhatsAppText(params: {
  businessName: string;
  businessPhone?: string;
  partyName: string;
  invoiceNumber: string;
  dueDate: string;
  amountRemainingIQD: number;
  currency: CurrencyCode;
  usdToIqdRate: number;
  isOverdue: boolean;
}): string {
  const lines = [
    `تحية طيبة أستاذ ${params.partyName}،`,
    `تذكير من *${params.businessName || 'الشركة'}* بخصوص ${
      params.isOverdue ? 'قسط مستحق متأخر' : 'قسط قريب الاستحقاق'
    }:`,
    `رقم الفاتورة: #${params.invoiceNumber}`,
    `تاريخ الاستحقاق: ${formatDateAr(params.dueDate)}`,
    `المبلغ المستحق: *${formatMoney(params.amountRemainingIQD, params.currency, params.usdToIqdRate)}*`,
    'نرجو التكرم بالتسديد أو التواصل معنا لتأكيد الموعد. شكراً لتعاونكم.',
  ];
  if (params.businessPhone) {
    lines.push(`للتواصل: ${params.businessPhone}`);
  }
  return lines.join('\n');
}
