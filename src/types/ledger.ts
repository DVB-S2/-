export type CurrencyCode = 'IQD' | 'USD';

export type AccountRole = 'customer' | 'supplier';

export type PaymentMethod = 'cash' | 'transfer' | 'credit';

export type SteelUnit = 'عدد';

export interface SellerPermissions {
  canCreateInvoice: boolean;
  canApplyDiscount: boolean;
  canProcessReturn: boolean;
  canManageInventory: boolean;
  canViewReports: boolean;
  canManageSettings: boolean;
}

export interface SellerAccount {
  id: string;
  name: string;
  roleTitle: string;
  isAdmin: boolean;
  permissions: SellerPermissions;
  active: boolean;
}

export interface AccountParty {
  id: string;
  name: string;
  phone: string;
  cityOrArea: string;
  role: AccountRole;
  /**
   * Positive balance for customer = customer owes us (لنا بذمتهم)
   * Negative balance for customer = customer has advance credit (لهم عندنا)
   * Positive balance for supplier = we owe supplier (لهم بذمتنا)
   * Negative balance for supplier = supplier owes us / advance paid (لنا عندهم)
   */
  balanceIQD: number;
  creditLimitIQD?: number;
  notes?: string;
  isVip?: boolean;
  vipTier?: string;
  vipNotebookNumber?: string;
  photoDataUrl?: string;
  specialPricesByProduct?: Record<string, number>;
  createdAt: string;
  lastActivityAt: string;
}

export interface ProductItem {
  id: string;
  sku: string;
  barcode?: string;
  name: string;
  category: string;
  origin: string;
  spec: string;
  unit: SteelUnit;
  stockQty: number;
  minStockAlert: number;
  costPriceIQD: number;
  sellPriceIQD: number;
  isActive?: boolean;
}

export interface InvoiceLine {
  productId: string;
  productName: string;
  unit: SteelUnit;
  spec?: string;
  note?: string;
  quantity: number;
  unitPriceIQD: number;
  costPriceIQD: number;
  totalIQD: number;
}

export type InvoiceType = 'sale' | 'purchase' | 'quote';

export type DispatchStatus = 'pending_load' | 'loading' | 'on_the_way' | 'delivered';

export interface InstallmentItem {
  id: string;
  dueDate: string;
  amountIQD: number;
  paidIQD: number;
  status: 'pending' | 'partial' | 'paid';
  paidAt?: string;
}

export interface InvoiceRecord {
  id: string;
  invoiceNumber: string;
  type: InvoiceType;
  partyId: string | null;
  partyName: string;
  date: string;
  dueDate?: string;
  items: InvoiceLine[];
  subtotalIQD: number;
  discountIQD: number;
  totalIQD: number;
  paidIQD: number;
  remainingIQD: number;
  previousPartyBalanceIQD?: number;
  installments?: InstallmentItem[];
  currencyDisplay: CurrencyCode;
  carrierName?: string;
  stutaNumber?: string;
  driverPhone?: string;
  dispatchStatus?: DispatchStatus;
  dispatchedAt?: string;
  deliveredAt?: string;
  receiverName?: string;
  deliveryNote?: string;
  notes?: string;
  isEdited?: boolean;
  convertedInvoiceId?: string;
  convertedInvoiceNumber?: string;
  createdBy?: string;
  createdAt: string;
}

export interface DeliveryNotificationItem {
  id: string;
  ownerKey: string;
  taskToken: string;
  invoiceId: string;
  invoiceNumber: string;
  partyName: string;
  carrierName: string;
  stutaNumber: string;
  receiverName: string;
  deliveryNote: string;
  proofPhoto: string | null;
  eventType: 'loading' | 'on_the_way' | 'delivered' | string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export type DriverAccountStatus = 'pending_approval' | 'active' | 'suspended';

export interface DriverAccountProfile {
  id: string;
  ownerKey: string;
  fullName: string;
  phone: string;
  phoneDisplay: string;
  hasPassword: boolean;
  vehicleType: string;
  stutaNumber: string;
  nationalId: string;
  residenceCardNumber: string;
  licenseNumber: string;
  address: string;
  emergencyPhone: string;
  notes: string;
  birthDate?: string;
  workLocation?: string;
  photoDataUrl?: string;
  workIdNumber?: string;
  workIdIssuedAt?: string | null;
  workIdExpiresAt?: string | null;
  workIdFeeIQD?: number;
  workIdCompanyTitle?: string;
  ownerVerifiedInfo: boolean;
  isApprovedByOwner: boolean;
  status: DriverAccountStatus;
  registeredBy: 'owner' | 'driver';
  approvedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface DriverTaskItem {
  productName: string;
  quantity: number;
  spec?: string;
  note?: string;
}

export interface PublicDriverTask {
  token: string;
  driverCode: string;
  invoiceId: string;
  invoiceNumber: string;
  partyName: string;
  partyPhone: string;
  cityOrArea: string;
  businessName: string;
  businessPhone: string;
  carrierName: string;
  stutaNumber: string;
  driverPhone: string;
  assignedDriverId?: string | null;
  itemsSummary: DriverTaskItem[];
  status: DispatchStatus;
  receiverName: string;
  deliveryNote: string;
  driverProofPhoto: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
}

export interface ReturnLine {
  productId: string;
  productName: string;
  unit: SteelUnit;
  quantity: number;
  unitPriceIQD: number;
  costPriceIQD: number;
  totalIQD: number;
}

export interface SalesReturnRecord {
  id: string;
  returnNumber: string;
  originalInvoiceId: string;
  originalInvoiceNumber: string;
  partyId: string | null;
  partyName: string;
  date: string;
  items: ReturnLine[];
  totalRefundIQD: number;
  refundMethod: 'cash' | 'credit_balance';
  notes?: string;
  createdBy?: string;
  createdAt: string;
}

export type LedgerEntryKind =
  | 'sale_invoice'
  | 'purchase_invoice'
  | 'sale_return'    // إرجاع مبيعات
  | 'payment_in'     // سند قبض من زبون أو إيراد
  | 'payment_out'    // سند صرف / تسديد لمورد
  | 'debt_add'       // إضافة دين يدوي (عليه)
  | 'credit_add'     // خصم / تنزيل مبلغ (له)
  | 'expense';       // سند صرف مصروف تشغيلي

export interface AppliedInvoiceAllocation {
  invoiceId: string;
  invoiceNumber: string;
  amountIQD: number;
}

export interface LedgerTransaction {
  id: string;
  voucherNumber?: string;
  receiptNumber?: number;
  voucherStyle?: 'standard' | 'receipt_remaining';
  receivedFromName?: string;
  previousBalanceIQD?: number;
  remainingBalanceAfterIQD?: number;
  linkedVoucherTxId?: string;
  kind: LedgerEntryKind;
  partyId: string | null;
  partyName: string;
  amountIQD: number;
  title: string;
  notes?: string;
  invoiceId?: string;
  appliedInvoices?: AppliedInvoiceAllocation[];
  returnId?: string;
  date: string;
  createdBy?: string;
  createdAt: string;
}

export type InvoiceTemplateOption =
  | 'a4-simple'
  | 'a4-classic'
  | 'a4-modern'
  | 'a5-compact'
  | 'thermal-80'
  | 'thermal-58'
  | 'vip-gold'
  | 'vip-silver'
  | 'cloud-executive'
  | 'receipt-remaining-card'
  | 'receipt-voucher-card'
  | 'receipt-dual-card'
  | 'picking-slip';

export interface LinkedDevice {
  id: string;
  name: string;
  platform: string;
  addedAt: string;
}

export interface CloudSubscriptionRecord {
  id: string;
  planName: string;
  amountIQD: number;
  durationDays: number;
  activatedAt: string;
  expiresAt: string;
  type?: 'activation' | 'renewal' | 'cancellation_refund';
  paymentMethod?: 'masterkey' | 'cash';
  paymentRef?: string;
  cardLast4?: string;
  cardBrand?: string;
  cardVerified?: boolean;
  recordedAsExpense?: boolean;
  refundAmountIQD?: number;
  refundStatus?: 'refunded' | 'pending_manual' | 'none';
  refundRef?: string;
  refundMethod?: 'masterkey' | 'cash';
  cancelledAt?: string;
  cancelReason?: string;
}

export interface VipNotebookRecord {
  id: string;
  title: string;
  partyId: string | null;
  partyName: string;
  totalPages: number;
  templateId: 'vip-gold' | 'vip-silver' | 'cloud-executive';
  notebookNumber: string;
  createdAt: string;
}

export interface CloudAccount {
  id?: string;
  fullName: string;
  phone?: string;
  email: string;
  phoneVerified?: boolean;
  emailVerified?: boolean;
  googleLinked?: boolean;
  googleEmail?: string;
  googlePicture?: string;
  googleLinkedAt?: string;
  createdAt: string;
  expiresAt: string;
  subscriptionStatus?: 'active' | 'cancelled' | 'expired';
  cancelledAt?: string;
  lastRefundAmountIQD?: number;
  lastRefundRef?: string;
  lastRefundMethod?: 'masterkey' | 'cash';
  lastRefundCardLast4?: string;
  subscriptionPlanName?: string;
  subscriptionPriceIQD?: number;
  subscriptionDurationDays?: number;
  subscriptionLastRenewedAt?: string;
  subscriptionHistory?: CloudSubscriptionRecord[];
  devices: LinkedDevice[];
  staffContext?: {
    sellerId: string;
    sellerName: string;
    roleTitle: string;
    permissions: SellerPermissions;
  } | null;
}

export type AuditActionKind =
  | 'invoice_create'
  | 'invoice_update'
  | 'invoice_delete'
  | 'voucher_create'
  | 'return_create'
  | 'dispatch_update'
  | 'stock_update'
  | 'party_update'
  | 'staff_update';

export interface AuditLogEntry {
  id: string;
  action: AuditActionKind;
  summary: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  timestamp: string;
  entityId?: string;
}

export type InvoiceSaveAction = 'sell_and_print' | 'save_only' | 'both';

export interface BusinessSettings {
  businessName: string;
  businessSubtitle: string;
  organizerName?: string;
  extraPrintInfo?: string;
  dateFormat?: 'DD-MM-YYYY' | 'YYYY-MM-DD' | 'DD/MM/YYYY';
  defaultPrintTemplate?: InvoiceTemplateOption;
  paperWidthMm?: 80 | 58;
  printerName?: string;
  autoCutPaper?: boolean;
  openCashDrawer?: boolean;
  cloudAccount?: CloudAccount | null;
  vipNotebooks?: VipNotebookRecord[];
  vipMaintenanceMode?: boolean;
  vipMaintenanceMessage?: string;
  invoiceSaveAction?: InvoiceSaveAction;
  enableGifts?: boolean;
  enableDiscount?: boolean;
  showPreviousDebtOnPrint?: boolean;
  warnBelowCost?: boolean;
  warnLowStock?: boolean;
  mergeDuplicateItems?: boolean;
  autoFillPaidAmount?: boolean;
  autoSaveNewProducts?: boolean;
  openAddProductOnUnknownBarcode?: boolean;
  savePriceForUnpricedItems?: boolean;
  showOrganizerOnPrint?: boolean;
  liveSyncEnabled?: boolean;
  phone: string;
  address: string;
  defaultCurrency: CurrencyCode;
  usdToIqdRate: number;
  nextInvoiceSeq: number;
  nextQuoteSeq?: number;
  nextReturnSeq: number;
  nextVoucherSeq: number;
  nextReceiptSeq?: number;
  darkMode: boolean;
  activeSellerId: string;
  sellers: SellerAccount[];
}

export interface ZReportSummaryData {
  date: string;
  salesCount: number;
  cashSalesIQD: number;
  creditSalesIQD: number;
  totalSalesIQD: number;
  purchasesCount: number;
  totalPurchasesIQD: number;
  cashReceiptsIQD: number;
  cashReceiptsCount: number;
  supplierAndGeneralOutIQD: number;
  expensesIQD: number;
  expensesCount: number;
  returnsTotalIQD: number;
  returnsCashIQD: number;
  returnsCount: number;
  netDailyCashIQD: number;
  cumulativeCashboxIQD: number;
  grossDayProfitIQD: number;
}

export interface LedgerState {
  parties: AccountParty[];
  products: ProductItem[];
  invoices: InvoiceRecord[];
  returns: SalesReturnRecord[];
  transactions: LedgerTransaction[];
  auditLogs?: AuditLogEntry[];
  settings: BusinessSettings;
}
