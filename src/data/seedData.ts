import type { LedgerState, SellerAccount } from '../types/ledger';
import companyEmblemImg from '../assets/images/alfuraidawi_emblem_1796586149710.jpg';

export const COMPANY_EMBLEM_URL = companyEmblemImg;

export const DEFAULT_SELLERS: SellerAccount[] = [
  {
    id: 'seller-admin',
    name: 'الإدارة (المدير)',
    roleTitle: 'مدير عام',
    isAdmin: true,
    active: true,
    permissions: {
      canCreateInvoice: true,
      canApplyDiscount: true,
      canProcessReturn: true,
      canManageInventory: true,
      canViewReports: true,
      canManageSettings: true,
    },
  },
];

export function createEmptyLedgerState(): LedgerState {
  return {
    settings: {
      businessName: '',
      businessSubtitle: '',
      organizerName: '',
      extraPrintInfo: '',
      dateFormat: 'DD-MM-YYYY',
      defaultPrintTemplate: 'a4-classic',
      paperWidthMm: 80,
      printerName: '',
      autoCutPaper: false,
      openCashDrawer: false,
      invoiceSaveAction: 'both',
      enableGifts: false,
      enableDiscount: true,
      showPreviousDebtOnPrint: true,
      warnBelowCost: true,
      warnLowStock: true,
      mergeDuplicateItems: false,
      autoFillPaidAmount: true,
      autoSaveNewProducts: true,
      openAddProductOnUnknownBarcode: true,
      savePriceForUnpricedItems: true,
      showOrganizerOnPrint: true,
      liveSyncEnabled: true,
      phone: '',
      address: '',
      defaultCurrency: 'IQD',
      usdToIqdRate: 1500,
      nextInvoiceSeq: 1001,
      nextQuoteSeq: 5001,
      nextReturnSeq: 2001,
      nextVoucherSeq: 3001,
      nextReceiptSeq: 1,
      darkMode: true,
      activeSellerId: 'seller-admin',
      sellers: DEFAULT_SELLERS,
    },
    parties: [],
    products: [],
    invoices: [],
    returns: [],
    transactions: [],
    auditLogs: [],
  };
}
