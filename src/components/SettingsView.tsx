import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Ban,
  Banknote,
  Bluetooth,
  BookOpen,
  BookmarkPlus,
  Building2,
  Calculator,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Cloud,
  CloudUpload,
  Copy,
  CreditCard,
  Crown,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Gift,
  History,
  ImagePlus,
  Info,
  KeyRound,
  Laptop,
  LayoutList,
  Lock,
  LogIn,
  LogOut,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquareWarning,
  MonitorSmartphone,
  Moon,
  Package,
  Phone,
  Plus,
  Printer,
  QrCode,
  Receipt,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Ruler,
  Save,
  Scissors,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Tag,
  Trash2,
  Upload,
  User,
  Users,
  Wallet,
  Wand2,
  Wrench,
  X,
} from 'lucide-react';
import type {
  AccountParty,
  AccountRole,
  AuditActionKind,
  BusinessSettings,
  InvoiceSaveAction,
  InvoiceTemplateOption,
  LedgerState,
  SellerAccount,
  SellerPermissions,
  VipNotebookRecord,
} from '../types/ledger';
import { formatDateAr, formatMoney, todayIsoDate } from '../utils/formatters';
import { resizeImageFileToDataUrl } from '../utils/imageResize';
import { PWAInstallButton } from './PWAInstallButton';
import { GmailPanel } from './GmailPanel';
import { PrivacySupportView } from './PrivacySupportView';
import { StorePublishingView } from './StorePublishingView';
import { VipNotebookModal } from './VipNotebookModal';
import {
  consumeGoogleRedirectResult,
  googleLogout,
  googleSignIn,
  isRunningInIframe,
} from '../lib/firebaseGoogleAuth';
import {
  auth,
  deleteFirestoreCloudSummary,
  getFirestoreCloudSummary,
  saveFirestoreCloudSummary,
  type FirestoreCloudSummary,
} from '../lib/firebase';

const PENDING_GOOGLE_CLOUD_MODE_KEY = 'alfuraidawi_pending_google_cloud_mode';

export type SettingsSection =
  | 'menu'
  | 'cloud'
  | 'gmail'
  | 'backup'
  | 'print_currency'
  | 'invoice'
  | 'about'
  | 'publishing'
  | 'privacy_support'
  | 'report';

type CloudSubView =
  | 'main'
  | 'sellers'
  | 'audit'
  | 'devices'
  | 'link_pc'
  | 'templates'
  | 'vip_clients'
  | 'vip_notebook';

type EmailProvider = 'smtp' | 'resend' | 'sendgrid' | 'gateway' | 'none';

const EMAIL_PROVIDER_LABELS: Record<EmailProvider, string> = {
  smtp: 'خادم البريد SMTP',
  resend: 'Resend Email API',
  sendgrid: 'SendGrid Email API',
  gateway: 'بوابة البريد الخاصة',
  none: 'غير مربوط',
};

const SAVED_LOGIN_IDENTIFIER_KEY = 'alfuraidawi_saved_cloud_identifier_v1';
const REMEMBER_LOGIN_PREF_KEY = 'alfuraidawi_remember_cloud_login_v1';

interface SettingsViewProps {
  state: LedgerState;
  activeSeller: SellerAccount;
  initialSection?: SettingsSection;
  cloudSessionToken?: string | null;
  cloudSessionActive?: boolean;
  onCloudSessionTokenChange?: (token: string | null) => void;
  onCloudSessionActiveChange?: (active: boolean) => void;
  onCloudAuthComplete?: (params: {
    token: string | null;
    account: NonNullable<BusinessSettings['cloudAccount']>;
    isNewAccount: boolean;
  }) => Promise<void> | void;
  onCloudSignOutComplete?: (options?: { keepLocalGuestCopy?: boolean }) => void;
  onBackToHome: () => void;
  onUpdateSettings: (patch: Partial<BusinessSettings>) => void;
  onAddParty?: (input: {
    name: string;
    phone: string;
    cityOrArea: string;
    role: AccountRole;
    initialBalanceIQD: number;
    isVip?: boolean;
    photoDataUrl?: string;
  }) => AccountParty;
  onUpdateParty?: (
    id: string,
    patch: Partial<Omit<AccountParty, 'id' | 'createdAt'>>
  ) => void;
  onAddSeller: (seller: Omit<SellerAccount, 'id'>) => SellerAccount;
  onUpdateSeller: (id: string, patch: Partial<Omit<SellerAccount, 'id'>>) => void;
  onImportState: (imported: LedgerState) => void;
  onResetEmpty: () => void;
  onRecordSubscriptionExpense?: (amountIQD: number, title: string) => void;
  onRecordSubscriptionRefund?: (amountIQD: number, title: string) => void;
}

const SECTION_TITLES: Record<SettingsSection, string> = {
  menu: 'الإعدادات',
  cloud: 'السحابة',
  gmail: 'البريد الإلكتروني (Gmail)',
  backup: 'النسخ الاحتياطي',
  print_currency: 'إعدادات الطباعة والعملة',
  invoice: 'إعدادات الفاتورة',
  about: 'حول التطبيق',
  publishing: 'النشر وتجهيز المتاجر',
  privacy_support: 'سياسة الخصوصية والدعم الفني',
  report: 'إبلاغ عن مشكلة',
};

const CLOUD_SUB_TITLES: Record<CloudSubView, string> = {
  main: 'السحابة',
  sellers: 'إدارة البائعين',
  audit: 'سجل العمليات',
  devices: 'إدارة الأجهزة',
  link_pc: 'ربط الكمبيوتر',
  templates: 'قوالب الاشتراك الحصرية',
  vip_clients: 'عملاء VIP ضمن الاشتراك',
  vip_notebook: 'دفتر VIP الكامل (60 ورقة)',
};

const DATE_FORMAT_OPTIONS: {
  id: NonNullable<BusinessSettings['dateFormat']>;
  label: string;
  preview: string;
}[] = [
  { id: 'DD-MM-YYYY', label: 'يوم-شهر-سنة (06-12-2026)', preview: '06-12-2026' },
  { id: 'YYYY-MM-DD', label: 'سنة-شهر-يوم (2026-12-06)', preview: '2026-12-06' },
  { id: 'DD/MM/YYYY', label: 'يوم/شهر/سنة (06/12/2026)', preview: '06/12/2026' },
];

const INVOICE_TEMPLATES: {
  id: InvoiceTemplateOption;
  title: string;
  description: string;
  icon: typeof Receipt;
  isSubscription?: boolean;
}[] = [
  {
    id: 'a4-simple',
    title: 'النموذج البسيط - أسود وأبيض',
    description: 'تصميم واضح بإطار كامل، اقتصادي الأفضل للطباعة اليومية',
    icon: Receipt,
  },
  {
    id: 'a4-classic',
    title: 'النموذج الكلاسيكي - أسود وأبيض',
    description: 'أسود وأبيض احترافي مع تدرج رمادي، تصميم مميز',
    icon: Printer,
  },
  {
    id: 'a4-modern',
    title: 'نموذج احترافي ملون مع اضافة شعار',
    description: 'احترافي ملون قابل للتخصيص الالوان والنصوص مع لوكو',
    icon: ImagePlus,
  },
  {
    id: 'vip-gold',
    title: 'قالب VIP الذهبي الملكي (ضمن الاشتراك)',
    description: 'تصميم فاخر بالأسود الفحمي والذهب خاص بالمشتركين وعملاء VIP',
    icon: Crown,
    isSubscription: true,
  },
  {
    id: 'vip-silver',
    title: 'قالب VIP الفضي المصقول (ضمن الاشتراك)',
    description: 'قالب فضي وأسود فحمي مخصص للعقود وكشوف الحساب الاحترافية',
    icon: Sparkles,
    isSubscription: true,
  },
  {
    id: 'cloud-executive',
    title: 'قالب السحابة التنفيذي الموثق (ضمن الاشتراك)',
    description: 'قالب معتمد بختم الاشتراك السحابي وتوقيع الإدارة',
    icon: Cloud,
    isSubscription: true,
  },
  {
    id: 'a5-compact',
    title: 'نموذج مميز ملون',
    description: 'تصميم مميز ملون قابل للتخصيص الالوان والنصوص',
    icon: FileText,
  },
  {
    id: 'thermal-80',
    title: 'إيصال كاشير - طابعة 80mm / 58mm',
    description: 'مناسب لطابعات الإيصالات الحرارية Bluetooth / USB',
    icon: ReceiptText,
  },
];

export function SettingsView({
  state,
  activeSeller,
  initialSection = 'menu',
  cloudSessionToken: externalSessionToken,
  cloudSessionActive: externalSessionActive,
  onCloudSessionTokenChange,
  onCloudSessionActiveChange,
  onCloudAuthComplete,
  onCloudSignOutComplete,
  onBackToHome,
  onUpdateSettings,
  onAddParty,
  onUpdateParty,
  onAddSeller,
  onUpdateSeller,
  onImportState,
  onResetEmpty,
  onRecordSubscriptionExpense,
  onRecordSubscriptionRefund,
}: SettingsViewProps) {
  const [section, setSection] = useState<SettingsSection>(initialSection);
  const [cloudSubView, setCloudSubView] = useState<CloudSubView>('main');

  // Cloud Auth state (Login + Register + Email OTP + Staff Code + Saved Identifier)
  const [cloudAuthTab, setCloudAuthTab] = useState<'login' | 'register'>('login');
  const [loginMethod, setLoginMethod] = useState<'password' | 'email_otp' | 'staff_code'>('password');
  const [staffJoinCode, setStaffJoinCode] = useState('');
  const [rememberLogin, setRememberLogin] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(REMEMBER_LOGIN_PREF_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const [loginIdentifier, setLoginIdentifier] = useState<string>(() => {
    try {
      if (window.localStorage.getItem(REMEMBER_LOGIN_PREF_KEY) === 'false') return '';
      return window.localStorage.getItem(SAVED_LOGIN_IDENTIFIER_KEY) || '';
    } catch {
      return '';
    }
  });
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginOtpEmail, setLoginOtpEmail] = useState<string>(() => {
    try {
      if (window.localStorage.getItem(REMEMBER_LOGIN_PREF_KEY) === 'false') return '';
      const saved = window.localStorage.getItem(SAVED_LOGIN_IDENTIFIER_KEY) || '';
      return saved.includes('@') ? saved : '';
    } catch {
      return '';
    }
  });
  const [loginOtpCode, setLoginOtpCode] = useState('');
  const [loginOtpSent, setLoginOtpSent] = useState(false);
  const [loginVerificationToken, setLoginVerificationToken] = useState<string | null>(null);

  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regAuthMode, setRegAuthMode] = useState<'password' | 'code_only'>('password');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [regOtpCode, setRegOtpCode] = useState('');
  const [regOtpSent, setRegOtpSent] = useState(false);
  const [regVerificationToken, setRegVerificationToken] = useState<string | null>(null);

  const [otpCooldown, setOtpCooldown] = useState(0);
  const [otpExpirySec, setOtpExpirySec] = useState(0);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [cloudAuthError, setCloudAuthError] = useState<string | null>(null);
  const [cloudAuthNotice, setCloudAuthNotice] = useState<string | null>(null);
  const [emailConfigured, setEmailConfigured] = useState<boolean | null>(null);
  const [emailProvider, setEmailProvider] = useState<EmailProvider | null>(null);
  const [emailFromAddress, setEmailFromAddress] = useState<string | null>(null);
  const [googleConfigured, setGoogleConfigured] = useState<boolean | null>(null);
  const [googleInvalidFormat, setGoogleInvalidFormat] = useState(false);
  const [googlePopupBlocked, setGooglePopupBlocked] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const isEmbeddedIframe = isRunningInIframe();
  const [localSessionToken, setLocalSessionToken] = useState<string | null>(null);
  const [localSessionActive, setLocalSessionActive] = useState<boolean>(false);
  const [hasCloudSnapshot, setHasCloudSnapshot] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [firestoreSummary, setFirestoreSummary] = useState<FirestoreCloudSummary | null>(null);

  const cloudSessionToken =
    externalSessionToken !== undefined ? externalSessionToken : localSessionToken;
  const hasActiveCloudSession = Boolean(
    cloudSessionToken ||
      (externalSessionActive !== undefined ? externalSessionActive : localSessionActive)
  );
  const setCloudSessionToken = (token: string | null) => {
    if (onCloudSessionTokenChange) {
      onCloudSessionTokenChange(token);
    } else {
      setLocalSessionToken(token);
    }
    if (onCloudSessionActiveChange) {
      onCloudSessionActiveChange(Boolean(token));
    } else {
      setLocalSessionActive(Boolean(token));
    }
  };
  const markCloudSessionActive = (active: boolean) => {
    if (onCloudSessionActiveChange) {
      onCloudSessionActiveChange(active);
    } else {
      setLocalSessionActive(active);
    }
    if (!active) {
      if (onCloudSessionTokenChange) {
        onCloudSessionTokenChange(null);
      } else {
        setLocalSessionToken(null);
      }
    }
  };

  // Verify email inside signed-in profile
  const [verifyEmailCode, setVerifyEmailCode] = useState('');
  const [verifyEmailSent, setVerifyEmailSent] = useState(false);
  const [verifyEmailToken, setVerifyEmailToken] = useState<string | null>(null);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);

  // Cloud 1-month subscription (15,000 IQD), Cash Code / MasterKey verification & Cancellation Refund state
  const [regPaymentMethod, setRegPaymentMethod] = useState<'cash' | 'masterkey'>('cash');
  const [renewPaymentMethod, setRenewPaymentMethod] = useState<'cash' | 'masterkey'>('cash');
  const [cashCodeConfigured, setCashCodeConfigured] = useState<boolean | null>(null);
  const [cashCodeSource, setCashCodeSource] = useState<'env' | 'claimed' | 'none' | null>(null);
  const [setupCashCode, setSetupCashCode] = useState('');
  const [setupCashCodeBusy, setSetupCashCodeBusy] = useState(false);
  const [regCashCode, setRegCashCode] = useState('');
  const [regCashVerificationToken, setRegCashVerificationToken] = useState<string | null>(null);
  const [regCashVerifyBusy, setRegCashVerifyBusy] = useState(false);
  const [renewCashCode, setRenewCashCode] = useState('');
  const [renewCashVerificationToken, setRenewCashVerificationToken] = useState<string | null>(null);
  const [renewCashVerifyBusy, setRenewCashVerifyBusy] = useState(false);

  const [regRecordExpense, setRegRecordExpense] = useState(false);
  const [regHolderName, setRegHolderName] = useState('');
  const [regMasterKeyCard, setRegMasterKeyCard] = useState('');
  const [regCardExpiry, setRegCardExpiry] = useState('');
  const [regCardCvv, setRegCardCvv] = useState('');
  const [regCardVerificationToken, setRegCardVerificationToken] = useState<string | null>(null);
  const [regVerifiedMaskedCard, setRegVerifiedMaskedCard] = useState<string | null>(null);
  const [regVerifiedCardBrand, setRegVerifiedCardBrand] = useState<string | null>(null);
  const [regCardVerifyBusy, setRegCardVerifyBusy] = useState(false);

  const [renewBusy, setRenewBusy] = useState(false);
  const [renewConfirmOpen, setRenewConfirmOpen] = useState(false);
  const [renewRecordExpense, setRenewRecordExpense] = useState(true);
  const [renewHolderName, setRenewHolderName] = useState('');
  const [renewMasterKeyCard, setRenewMasterKeyCard] = useState('');
  const [renewCardExpiry, setRenewCardExpiry] = useState('');
  const [renewCardCvv, setRenewCardCvv] = useState('');
  const [renewCardVerificationToken, setRenewCardVerificationToken] = useState<string | null>(null);
  const [renewVerifiedMaskedCard, setRenewVerifiedMaskedCard] = useState<string | null>(null);
  const [renewVerifiedCardBrand, setRenewVerifiedCardBrand] = useState<string | null>(null);
  const [renewCardVerifyBusy, setRenewCardVerifyBusy] = useState(false);

  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelRecordRefundVoucher, setCancelRecordRefundVoucher] = useState(true);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [showSubHistory, setShowSubHistory] = useState(false);

  // VIP Maintenance inside VIP Section ("أعلاه صيانة داخل حقل VIP")
  const [vipMaintenancePanelOpen, setVipMaintenancePanelOpen] = useState(false);
  const [vipMaintenanceDraftMsg, setVipMaintenanceDraftMsg] = useState(
    () =>
      state.settings.vipMaintenanceMessage ||
      'يجري حالياً صيانة وتحديث مزايا ودفاتر VIP لتحسين الأداء.'
  );
  const [vipRepairSummary, setVipRepairSummary] = useState<string | null>(null);

  // VIP Customers & 60-page VIP Notebook state (Subscription Features)
  const [vipNewName, setVipNewName] = useState('');
  const [vipNewPhone, setVipNewPhone] = useState('');
  const [vipNewArea, setVipNewArea] = useState('');
  const [vipNewPhoto, setVipNewPhoto] = useState<string | undefined>(undefined);
  const [notebookTitle, setNotebookTitle] = useState('دفتر مبيعات وحسابات VIP الكامل (60 ورقة)');
  const [notebookPartyId, setNotebookPartyId] = useState('');
  const [notebookTemplateId, setNotebookTemplateId] =
    useState<VipNotebookRecord['templateId']>('vip-gold');
  const [activeVipNotebook, setActiveVipNotebook] = useState<VipNotebookRecord | null>(null);

  // Device management inside Cloud
  const [newDeviceName, setNewDeviceName] = useState('');

  // Sheets & Modals
  const [themeSheetOpen, setThemeSheetOpen] = useState(false);
  const [dateFormatSheetOpen, setDateFormatSheetOpen] = useState(false);
  const [paperWidthSheetOpen, setPaperWidthSheetOpen] = useState(false);
  const [printerModalOpen, setPrinterModalOpen] = useState(false);

  // Company & Invoice settings state
  const [businessName, setBusinessName] = useState(state.settings.businessName);
  const [businessSubtitle, setBusinessSubtitle] = useState(state.settings.businessSubtitle);
  const [phone, setPhone] = useState(state.settings.phone);
  const [address, setAddress] = useState(state.settings.address);

  // Print & Currency Settings (IQD only)
  const [organizerName, setOrganizerName] = useState(state.settings.organizerName ?? '');
  const [dateFormat, setDateFormat] = useState<NonNullable<BusinessSettings['dateFormat']>>(
    state.settings.dateFormat ?? 'DD-MM-YYYY'
  );
  const [extraPrintInfo, setExtraPrintInfo] = useState(state.settings.extraPrintInfo ?? '');
  const [paperWidthMm, setPaperWidthMm] = useState<80 | 58>(state.settings.paperWidthMm ?? 80);
  const [printerName, setPrinterName] = useState(state.settings.printerName ?? '');
  const [printerManualInput, setPrinterManualInput] = useState(state.settings.printerName ?? '');
  const [autoCutPaper, setAutoCutPaper] = useState(state.settings.autoCutPaper ?? false);
  const [openCashDrawer, setOpenCashDrawer] = useState(state.settings.openCashDrawer ?? false);
  const [defaultPrintTemplate, setDefaultPrintTemplate] = useState<InvoiceTemplateOption>(
    state.settings.defaultPrintTemplate ?? 'a4-classic'
  );

  useEffect(() => {
    setBusinessName(state.settings.businessName ?? '');
    setBusinessSubtitle(state.settings.businessSubtitle ?? '');
    setPhone(state.settings.phone ?? '');
    setAddress(state.settings.address ?? '');
    setOrganizerName(state.settings.organizerName ?? '');
    setDateFormat(state.settings.dateFormat ?? 'DD-MM-YYYY');
    setExtraPrintInfo(state.settings.extraPrintInfo ?? '');
    setPaperWidthMm(state.settings.paperWidthMm ?? 80);
    setPrinterName(state.settings.printerName ?? '');
    setPrinterManualInput(state.settings.printerName ?? '');
    setAutoCutPaper(state.settings.autoCutPaper ?? false);
    setOpenCashDrawer(state.settings.openCashDrawer ?? false);
    setDefaultPrintTemplate(state.settings.defaultPrintTemplate ?? 'a4-classic');
  }, [
    state.settings.businessName,
    state.settings.businessSubtitle,
    state.settings.phone,
    state.settings.address,
    state.settings.organizerName,
    state.settings.dateFormat,
    state.settings.extraPrintInfo,
    state.settings.paperWidthMm,
    state.settings.printerName,
    state.settings.autoCutPaper,
    state.settings.openCashDrawer,
    state.settings.defaultPrintTemplate,
  ]);

  // Feedback & reset confirmation
  const [feedback, setFeedback] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [lastBackupInfo, setLastBackupInfo] = useState<string | null>(null);
  const [confirmResetEmpty, setConfirmResetEmpty] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Issue report form
  const [issueText, setIssueText] = useState('');

  // Add seller form
  const [newSellerName, setNewSellerName] = useState('');
  const [newSellerRole, setNewSellerRole] = useState('بائع / كاشير');
  const [newPerms, setNewPerms] = useState<SellerPermissions>({
    canCreateInvoice: true,
    canApplyDiscount: true,
    canProcessReturn: false,
    canManageInventory: true,
    canViewReports: false,
    canManageSettings: false,
  });

  // Multi-device staff invites & audit logs filter
  const [staffInvites, setStaffInvites] = useState<
    Array<{
      code: string;
      sellerId: string;
      sellerName: string;
      roleTitle: string;
      createdAt: string;
    }>
  >([]);
  const [staffInviteBusyId, setStaffInviteBusyId] = useState<string | null>(null);
  const [copiedStaffCode, setCopiedStaffCode] = useState<string | null>(null);
  const [auditFilter, setAuditFilter] = useState<'all' | 'staff' | 'sales' | 'inventory'>('all');

  useEffect(() => {
    if (section !== 'cloud') return;
    let active = true;
    fetch('/api/cloud/email-status', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            configured?: boolean;
            provider?: EmailProvider;
            fromAddress?: string | null;
          } | null
        ) => {
          if (active && data && typeof data.configured === 'boolean') {
            setEmailConfigured(data.configured);
            setEmailProvider(data.provider ?? (data.configured ? 'smtp' : 'none'));
            setEmailFromAddress(data.fromAddress ?? null);
          }
        }
      )
      .catch(() => {
        if (active) {
          setEmailConfigured(false);
          setEmailProvider('none');
          setEmailFromAddress(null);
        }
      });

    fetch('/api/cloud/cash-code/status', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            configured?: boolean;
            source?: 'env' | 'claimed' | 'none';
          } | null
        ) => {
          if (active && data && typeof data.configured === 'boolean') {
            setCashCodeConfigured(data.configured);
            setCashCodeSource(data.source ?? (data.configured ? 'claimed' : 'none'));
          }
        }
      )
      .catch(() => {
        if (active) {
          setCashCodeConfigured(false);
          setCashCodeSource('none');
        }
      });

    fetch('/api/cloud/google/config', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            configured?: boolean;
            invalidFormat?: boolean;
          } | null
        ) => {
          if (active && data && typeof data.configured === 'boolean') {
            setGoogleConfigured(data.configured);
            setGoogleInvalidFormat(Boolean(data.invalidFormat));
          }
        }
      )
      .catch(() => {
        if (active) {
          setGoogleConfigured(false);
          setGoogleInvalidFormat(false);
        }
      });

    if (state.settings.cloudAccount) {
      const headers: Record<string, string> = {};
      if (cloudSessionToken) headers.Authorization = `Bearer ${cloudSessionToken}`;
      fetch('/api/cloud/session', {
        credentials: 'include',
        headers,
      })
        .then((res) => (res.ok ? res.json() : res.status === 401 ? { expired: true } : null))
        .then(
          (
            data: {
              ok?: boolean;
              expired?: boolean;
              account?: LedgerState['settings']['cloudAccount'];
              hasCloudSnapshot?: boolean;
              lastSyncedAt?: string | null;
            } | null
          ) => {
            if (!active || !data) return;
            if (data.expired) {
              markCloudSessionActive(false);
              return;
            }
            if (data.ok) {
              markCloudSessionActive(true);
              setHasCloudSnapshot(Boolean(data.hasCloudSnapshot));
              setLastSyncedAt(data.lastSyncedAt ?? null);
              if (data.account) {
                onUpdateSettings({ cloudAccount: data.account });
              }
            }
          }
        )
        .catch(() => {});

      void auth
        .authStateReady()
        .then(() => {
          if (!active) return null;
          if (!auth.currentUser?.emailVerified) {
            setFirestoreSummary(null);
            return null;
          }
          return getFirestoreCloudSummary();
        })
        .then((summary) => {
          if (active && summary) {
            setFirestoreSummary(summary);
          }
        })
        .catch(() => {});
    }

    try {
      const pendingMode = window.sessionStorage.getItem(PENDING_GOOGLE_CLOUD_MODE_KEY);
      if (pendingMode === 'login_or_register' || pendingMode === 'link') {
        void consumeGoogleRedirectResult().then((redirectResult) => {
          if (!active || !redirectResult) return;
          window.sessionStorage.removeItem(PENDING_GOOGLE_CLOUD_MODE_KEY);
          void submitGoogleTokenToServer({
            accessToken: redirectResult.accessToken,
            idToken: redirectResult.idToken,
            firebaseIdToken: redirectResult.firebaseIdToken,
            mode: pendingMode,
          });
        });
      }
    } catch {
      // Ignore sessionStorage access restrictions
    }

    return () => {
      active = false;
    };
  }, [section, state.settings.cloudAccount?.id, cloudSessionToken]);

  useEffect(() => {
    if (
      section !== 'cloud' ||
      cloudSubView !== 'sellers' ||
      !state.settings.cloudAccount ||
      state.settings.cloudAccount.staffContext
    ) {
      return;
    }
    let active = true;
    const headers: Record<string, string> = {};
    if (cloudSessionToken) headers.Authorization = `Bearer ${cloudSessionToken}`;
    fetch('/api/cloud/staff/invites', {
      credentials: 'include',
      headers,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            ok?: boolean;
            invites?: Array<{
              code: string;
              sellerId: string;
              sellerName: string;
              roleTitle: string;
              createdAt: string;
            }>;
          } | null
        ) => {
          if (active && data?.ok && Array.isArray(data.invites)) {
            setStaffInvites(data.invites);
          }
        }
      )
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [section, cloudSubView, state.settings.cloudAccount?.id, state.settings.cloudAccount?.staffContext, cloudSessionToken]);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = window.setTimeout(() => setOtpCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [otpCooldown]);

  useEffect(() => {
    if (otpExpirySec <= 0) return;
    const timer = window.setTimeout(() => setOtpExpirySec((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [otpExpirySec]);

  const showToast = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 3200);
  };

  const cloudRequestHeaders = (extra?: Record<string, string>): Record<string, string> => ({
    'X-Requested-With': 'XMLHttpRequest',
    ...(cloudSessionToken ? { Authorization: `Bearer ${cloudSessionToken}` } : {}),
    ...(extra ?? {}),
  });

  const handleHeaderBack = () => {
    if (section === 'cloud' && cloudSubView !== 'main') {
      setCloudSubView('main');
      return;
    }
    if (section !== 'menu') {
      setSection('menu');
      setCloudSubView('main');
    } else {
      onBackToHome();
    }
  };

  const formatCountdown = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleSendEmailOtp = async (
    targetEmail: string,
    purpose: 'register' | 'login' | 'verify'
  ) => {
    setCloudAuthError(null);
    setCloudAuthNotice(null);
    const cleanEmail = targetEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setCloudAuthError('يرجى إدخال عنوان بريد إلكتروني صحيح أولاً.');
      return;
    }

    setCloudBusy(true);
    try {
      const res = await fetch('/api/cloud/email-otp/send', {
        method: 'POST',
        credentials: 'include',
        headers: cloudRequestHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ email: cleanEmail, purpose }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        maskedEmail?: string;
        provider?: EmailProvider;
        expiresInSec?: number;
        error?: string;
        code?: string;
      };
      if (!res.ok || !data.ok) {
        if (data.code === 'EMAIL_NOT_CONFIGURED') {
          setEmailConfigured(false);
          setEmailProvider('none');
        }
        setCloudAuthError(data.error || 'تعذر إرسال رمز التحقق عبر البريد الإلكتروني.');
        return;
      }

      setEmailConfigured(true);
      if (data.provider) setEmailProvider(data.provider);
      setOtpCooldown(45);
      setOtpExpirySec(data.expiresInSec || 300);
      if (purpose === 'login') {
        setLoginOtpSent(true);
        setLoginVerificationToken(null);
      } else if (purpose === 'register') {
        setRegOtpSent(true);
        setRegVerificationToken(null);
      } else {
        setVerifyEmailSent(true);
        setVerifyEmailToken(null);
      }
      setCloudAuthNotice(
        `تم إرسال رمز التحقق المكون من 6 أرقام إلى بريدك الإلكتروني (${data.maskedEmail || cleanEmail}).`
      );
    } catch {
      setCloudAuthError('تعذر الاتصال بالخادم لإرسال رمز التحقق.');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleVerifyEmailOtpWithServer = async (
    targetEmail: string,
    code: string,
    target: 'login' | 'register' | 'verify'
  ) => {
    setCloudAuthError(null);
    setCloudAuthNotice(null);
    const cleanEmail = targetEmail.trim().toLowerCase();
    const cleanCode = code.trim();
    if (!cleanEmail || cleanCode.length !== 6) {
      setCloudAuthError('يرجى إدخال رمز التحقق المكون من 6 أرقام كاملاً.');
      return;
    }

    setVerifyBusy(true);
    try {
      const res = await fetch('/api/cloud/email-otp/verify', {
        method: 'POST',
        credentials: 'include',
        headers: cloudRequestHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ email: cleanEmail, otpCode: cleanCode }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        verificationToken?: string;
        maskedEmail?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.verificationToken) {
        setCloudAuthError(data.error || 'رمز التحقق غير صحيح أو منتهي الصلاحية.');
        return;
      }

      if (target === 'login') {
        setLoginVerificationToken(data.verificationToken);
      } else if (target === 'register') {
        setRegVerificationToken(data.verificationToken);
      } else {
        setVerifyEmailToken(data.verificationToken);
      }
      setOtpExpirySec(0);
      setCloudAuthNotice(
        `تم التحقق من البريد الإلكتروني (${data.maskedEmail || cleanEmail}) بنجاح.`
      );
    } catch {
      setCloudAuthError('تعذر الاتصال بخادم التحقق حالياً.');
    } finally {
      setVerifyBusy(false);
    }
  };

  const normalizeDigitsInput = (raw: string) =>
    raw
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

  const formatMasterKeyInput = (raw: string) =>
    normalizeDigitsInput(raw)
      .replace(/\D/g, '')
      .slice(0, 19)
      .replace(/(.{4})/g, '$1 ')
      .trim();

  const formatCardExpiryInput = (raw: string) => {
    const digits = normalizeDigitsInput(raw).replace(/\D/g, '').slice(0, 4);
    if (digits.length <= 2) return digits;
    return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  };

  const detectCardBrandLabel = (rawCard: string): string => {
    const d = normalizeDigitsInput(rawCard).replace(/\D/g, '');
    if (!d) return 'الماستر كي';
    if (/^(5[1-5]|2[2-7])/.test(d)) return 'MasterKey Mastercard';
    if (/^4/.test(d)) return 'Qi KeyCard Visa';
    if (/^(62|63|60|65)/.test(d)) return 'Qi MasterKey';
    return 'بطاقة الماستر كي';
  };

  const saveLoginIdentifierIfAllowed = (identifier: string) => {
    const clean = identifier.trim();
    if (!clean) return;
    try {
      window.localStorage.setItem(REMEMBER_LOGIN_PREF_KEY, rememberLogin ? 'true' : 'false');
      if (rememberLogin) {
        window.localStorage.setItem(SAVED_LOGIN_IDENTIFIER_KEY, clean);
      } else {
        window.localStorage.removeItem(SAVED_LOGIN_IDENTIFIER_KEY);
      }
    } catch {
      // Ignore storage failures
    }
  };

  const handleVerifyMasterKeyCard = async (target: 'register' | 'renewal') => {
    setCloudAuthError(null);
    setCloudAuthNotice(null);

    const holderName = (target === 'register' ? regHolderName : renewHolderName).trim();
    const cardDigits = normalizeDigitsInput(
      target === 'register' ? regMasterKeyCard : renewMasterKeyCard
    ).replace(/\D/g, '');
    const expiryRaw = normalizeDigitsInput(
      target === 'register' ? regCardExpiry : renewCardExpiry
    ).trim();
    const cvvDigits = normalizeDigitsInput(
      target === 'register' ? regCardCvv : renewCardCvv
    ).replace(/\D/g, '');

    if (holderName.length < 2) {
      setCloudAuthError('يرجى إدخال اسم حامل بطاقة الماستر كي كما هو مدوّن على البطاقة.');
      return;
    }
    if (cardDigits.length < 13 || cardDigits.length > 19) {
      setCloudAuthError('يرجى إدخال رقم بطاقة الماستر كي كاملاً (من 13 إلى 19 رقم).');
      return;
    }
    const [expMonth = '', expYear = ''] = expiryRaw.split('/');
    if (!expMonth || expYear.length < 2) {
      setCloudAuthError('يرجى إدخال تاريخ انتهاء البطاقة بصيغة شهر/سنة (مثال: 08/28).');
      return;
    }
    if (cvvDigits.length < 3 || cvvDigits.length > 4) {
      setCloudAuthError('يرجى إدخال رمز الأمان CVV المكون من 3 أو 4 أرقام خلف البطاقة.');
      return;
    }

    if (target === 'register') setRegCardVerifyBusy(true);
    else setRenewCardVerifyBusy(true);

    try {
      const res = await fetch('/api/cloud/masterkey/verify', {
        method: 'POST',
        credentials: 'include',
        headers: cloudRequestHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          holderName,
          cardNumber: cardDigits,
          expiryMonth: expMonth,
          expiryYear: expYear,
          cvv: cvvDigits,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        cardVerificationToken?: string;
        maskedCard?: string;
        cardBrand?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.cardVerificationToken) {
        setCloudAuthError(data.error || 'تعذر التحقق من بطاقة الماستر كي.');
        return;
      }

      if (target === 'register') {
        setRegCardVerificationToken(data.cardVerificationToken);
        setRegVerifiedMaskedCard(data.maskedCard || `•••• ${cardDigits.slice(-4)}`);
        setRegVerifiedCardBrand(data.cardBrand || detectCardBrandLabel(cardDigits));
      } else {
        setRenewCardVerificationToken(data.cardVerificationToken);
        setRenewVerifiedMaskedCard(data.maskedCard || `•••• ${cardDigits.slice(-4)}`);
        setRenewVerifiedCardBrand(data.cardBrand || detectCardBrandLabel(cardDigits));
      }
      setCloudAuthNotice(
        `تم التحقق من بطاقة ${data.cardBrand || 'الماستر كي'} (${data.maskedCard || `•••• ${cardDigits.slice(-4)}`}) بنجاح.`
      );
    } catch {
      setCloudAuthError('تعذر الاتصال بخادم التحقق من البطاقة حالياً.');
    } finally {
      if (target === 'register') setRegCardVerifyBusy(false);
      else setRenewCardVerifyBusy(false);
    }
  };

  const handleSetupCashCode = async (target: 'register' | 'renewal') => {
    setCloudAuthError(null);
    setCloudAuthNotice(null);
    const code = normalizeDigitsInput(setupCashCode).trim();
    if (code.length < 4 || code.length > 24) {
      setCloudAuthError('يرجى إدخال رمز دفع نقدي يتكون من 4 إلى 24 حرفاً أو رقماً.');
      return;
    }

    setSetupCashCodeBusy(true);
    try {
      const res = await fetch('/api/cloud/cash-code/setup', {
        method: 'POST',
        credentials: 'include',
        headers: cloudRequestHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ cashCode: code }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        configured?: boolean;
        source?: 'env' | 'claimed' | 'none';
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setCloudAuthError(data.error || 'تعذر اعتماد رمز الدفع النقدي.');
        return;
      }

      setCashCodeConfigured(true);
      setCashCodeSource(data.source ?? 'claimed');
      if (target === 'register') {
        setRegCashCode(code);
      } else {
        setRenewCashCode(code);
      }
      setSetupCashCode('');
      setCloudAuthNotice('تم اعتماد رمز الدفع النقدي وحفظه بأمان. يمكنك التحقق منه الآن لإتمام الدفع.');
    } catch {
      setCloudAuthError('تعذر الاتصال بالخادم لاعتماد رمز الدفع النقدي.');
    } finally {
      setSetupCashCodeBusy(false);
    }
  };

  const handleVerifyCashCode = async (target: 'register' | 'renewal') => {
    setCloudAuthError(null);
    setCloudAuthNotice(null);
    const code = normalizeDigitsInput(target === 'register' ? regCashCode : renewCashCode).trim();
    if (code.length < 4) {
      setCloudAuthError('يرجى إدخال رمز التحقق للدفع النقدي أولاً.');
      return;
    }

    if (target === 'register') setRegCashVerifyBusy(true);
    else setRenewCashVerifyBusy(true);

    try {
      const res = await fetch('/api/cloud/cash/verify', {
        method: 'POST',
        credentials: 'include',
        headers: cloudRequestHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ cashCode: code }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        cashVerificationToken?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.cashVerificationToken) {
        setCloudAuthError(data.error || 'رمز الدفع النقدي غير صحيح.');
        return;
      }

      if (target === 'register') {
        setRegCashVerificationToken(data.cashVerificationToken);
      } else {
        setRenewCashVerificationToken(data.cashVerificationToken);
      }
      setCloudAuthNotice('تم التحقق من رمز الدفع النقدي بنجاح (15,000 د.ع).');
    } catch {
      setCloudAuthError('تعذر الاتصال بخادم التحقق من الدفع النقدي.');
    } finally {
      if (target === 'register') setRegCashVerifyBusy(false);
      else setRenewCashVerifyBusy(false);
    }
  };

  const handleCreateCloudAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setCloudAuthError(null);
    setCloudAuthNotice(null);

    const cleanName = regName.trim();
    const cleanPhone = normalizeDigitsInput(regPhone).trim();
    const cleanEmail = regEmail.trim().toLowerCase();

    if (cleanName.length < 2) {
      setCloudAuthError('يرجى إدخال الاسم الكامل (حرفين على الأقل).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setCloudAuthError('يرجى إدخال عنوان بريد إلكتروني صحيح.');
      return;
    }
    if (cleanPhone && cleanPhone.replace(/\D/g, '').length < 9) {
      setCloudAuthError('رقم الهاتف الاختياري غير صحيح (مثال: 0770xxxxxxx).');
      return;
    }
    if (regAuthMode === 'password') {
      if (regPassword.length < 12) {
        setCloudAuthError('لحماية الحساب، يجب أن تتكون كلمة المرور من 12 حرفاً على الأقل.');
        return;
      }
      if (regPassword !== regConfirmPassword) {
        setCloudAuthError('كلمتا المرور غير متطابقتين، يرجى التأكد قبل المتابعة.');
        return;
      }
    } else if (!regVerificationToken && (!regOtpSent || regOtpCode.trim().length !== 6)) {
      setCloudAuthError('عند اختيار التحقق عبر رمز فقط، يرجى إرسال وتأكيد رمز البريد الإلكتروني أولاً.');
      return;
    }

    if (regPaymentMethod === 'cash') {
      if (!regCashVerificationToken) {
        setCloudAuthError('يرجى التحقق من رمز الدفع النقدي أولاً قبل إنشاء الحساب وتفعيل الاشتراك.');
        return;
      }
    } else if (!regCardVerificationToken) {
      setCloudAuthError('يرجى التحقق من بطاقة الماستر كي أولاً قبل إنشاء الحساب وتفعيل الاشتراك.');
      return;
    }

    setCloudBusy(true);
    try {
      const res = await fetch('/api/cloud/register', {
        method: 'POST',
        credentials: 'include',
        headers: cloudRequestHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          fullName: cleanName,
          phone: cleanPhone,
          email: cleanEmail,
          authMode: regAuthMode,
          password: regAuthMode === 'password' ? regPassword : '',
          verificationToken: regVerificationToken || undefined,
          otpCode: !regVerificationToken && regOtpSent ? regOtpCode.trim() : undefined,
          recordAsExpense: regRecordExpense,
          paymentMethod: regPaymentMethod,
          cashVerificationToken: regPaymentMethod === 'cash' ? regCashVerificationToken : undefined,
          cardVerificationToken:
            regPaymentMethod === 'masterkey' ? regCardVerificationToken : undefined,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        token?: string;
        account?: LedgerState['settings']['cloudAccount'];
        error?: string;
      };
      if (!res.ok || !data.ok || !data.account) {
        setCloudAuthError(data.error || 'تعذر إنشاء الحساب السحابي.');
        return;
      }

      if (regRecordExpense) {
        onRecordSubscriptionExpense?.(
          15000,
          regPaymentMethod === 'cash'
            ? 'اشتراك السحابة الشهري (دفع نقدي)'
            : 'اشتراك السحابة الشهري (ماستر كي)'
        );
      }
      saveLoginIdentifierIfAllowed(cleanEmail);
      if (onCloudAuthComplete) {
        await onCloudAuthComplete({
          token: data.token ?? null,
          account: data.account,
          isNewAccount: true,
        });
      } else {
        setCloudSessionToken(data.token ?? null);
        markCloudSessionActive(true);
        onUpdateSettings({ cloudAccount: data.account });
      }
      setLoginIdentifier(cleanEmail);
      setLoginOtpEmail(cleanEmail);
      setRegName('');
      setRegPhone('');
      setRegEmail('');
      setRegAuthMode('password');
      setRegPassword('');
      setRegConfirmPassword('');
      setRegOtpCode('');
      setRegOtpSent(false);
      setRegVerificationToken(null);
      setRegRecordExpense(false);
      setRegCashCode('');
      setRegCashVerificationToken(null);
      setRegHolderName('');
      setRegMasterKeyCard('');
      setRegCardExpiry('');
      setRegCardCvv('');
      setRegCardVerificationToken(null);
      setRegVerifiedMaskedCard(null);
      setRegVerifiedCardBrand(null);
      setOtpExpirySec(0);
      setCloudSubView('main');
      showToast(
        regPaymentMethod === 'cash'
          ? 'تم التحقق من رمز الدفع النقدي وحفظ الحساب وتفعيل الاشتراك (15,000 د.ع) بنجاح.'
          : 'تم التحقق من بطاقة الماستر كي وحفظ الحساب وتفعيل الاشتراك (15,000 د.ع) بنجاح.'
      );
    } catch {
      setCloudAuthError('تعذر الاتصال بالخادم، يرجى المحاولة مرة أخرى.');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleLoginCloudAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setCloudAuthError(null);
    setCloudAuthNotice(null);

    if (loginMethod === 'staff_code') {
      const cleanCode = normalizeDigitsInput(staffJoinCode).trim().toUpperCase();
      if (cleanCode.length < 6) {
        setCloudAuthError('يرجى إدخال رمز ربط الموظف الصادر من مدير المحل.');
        return;
      }
      setCloudBusy(true);
      try {
        const res = await fetch('/api/cloud/staff/join', {
          method: 'POST',
          credentials: 'include',
          headers: cloudRequestHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ code: cleanCode }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          token?: string;
          account?: LedgerState['settings']['cloudAccount'];
          staffContext?: NonNullable<LedgerState['settings']['cloudAccount']>['staffContext'];
          error?: string;
        };
        if (!res.ok || !data.ok || !data.account) {
          setCloudAuthError(data.error || 'تعذر ربط جهاز الموظف بالكود المدخل.');
          return;
        }
        if (onCloudAuthComplete) {
          await onCloudAuthComplete({
            token: data.token ?? null,
            account: data.account,
            isNewAccount: false,
          });
        } else {
          setCloudSessionToken(data.token ?? null);
          markCloudSessionActive(true);
          onUpdateSettings({ cloudAccount: data.account });
        }
        setStaffJoinCode('');
        setCloudSubView('main');
        showToast(
          `تم الدخول كموظف (${data.staffContext?.sellerName || 'بائع'}) مع تفعيل المزامنة اللحظية.`
        );
      } catch {
        setCloudAuthError('تعذر الاتصال بالخادم للتحقق من رمز الموظف.');
      } finally {
        setCloudBusy(false);
      }
      return;
    }

    const cleanIdentifier = normalizeDigitsInput(loginIdentifier).trim();
    const cleanOtpEmail = loginOtpEmail.trim().toLowerCase();

    if (loginMethod === 'password') {
      if (!cleanIdentifier || !loginPassword) {
        setCloudAuthError('يرجى إدخال البريد الإلكتروني أو رقم الهاتف وكلمة المرور.');
        return;
      }
    } else {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanOtpEmail) || (!loginVerificationToken && !loginOtpCode.trim())) {
        setCloudAuthError('يرجى إدخال البريد الإلكتروني ورمز التحقق المرسل إليه.');
        return;
      }
    }

    setCloudBusy(true);
    try {
      const payload =
        loginMethod === 'email_otp'
          ? {
              mode: 'email_otp',
              email: cleanOtpEmail,
              verificationToken: loginVerificationToken || undefined,
              otpCode: loginVerificationToken ? undefined : loginOtpCode.trim(),
            }
          : {
              mode: 'password',
              identifier: cleanIdentifier,
              password: loginPassword,
            };

      const res = await fetch('/api/cloud/login', {
        method: 'POST',
        credentials: 'include',
        headers: cloudRequestHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        token?: string;
        account?: LedgerState['settings']['cloudAccount'];
        error?: string;
      };
      if (!res.ok || !data.ok || !data.account) {
        setCloudAuthError(data.error || 'تعذر تسجيل الدخول.');
        return;
      }

      saveLoginIdentifierIfAllowed(
        loginMethod === 'email_otp'
          ? cleanOtpEmail
          : data.account.email || cleanIdentifier
      );
      if (onCloudAuthComplete) {
        await onCloudAuthComplete({
          token: data.token ?? null,
          account: data.account,
          isNewAccount: false,
        });
      } else {
        setCloudSessionToken(data.token ?? null);
        markCloudSessionActive(true);
        onUpdateSettings({ cloudAccount: data.account });
      }
      if (!rememberLogin) {
        setLoginIdentifier('');
        setLoginOtpEmail('');
      } else {
        const storedId = data.account.email || cleanIdentifier;
        setLoginIdentifier(storedId);
        setLoginOtpEmail(storedId);
      }
      setLoginPassword('');
      setLoginOtpCode('');
      setLoginOtpSent(false);
      setLoginVerificationToken(null);
      setOtpExpirySec(0);
      setCloudSubView('main');
      showToast(`أهلاً بعودتك، ${data.account.fullName}. تم تسجيل الدخول عبر البريد بنجاح.`);
    } catch {
      setCloudAuthError('تعذر الاتصال بالخادم، يرجى المحاولة مرة أخرى.');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleVerifyLoggedAccountEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!state.settings.cloudAccount?.email) return;
    if (!verifyEmailToken && !verifyEmailCode.trim()) return;
    setCloudAuthError(null);
    setCloudBusy(true);
    try {
      const res = await fetch('/api/cloud/verify-email', {
        method: 'POST',
        credentials: 'include',
        headers: cloudRequestHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          email: state.settings.cloudAccount.email,
          verificationToken: verifyEmailToken || undefined,
          otpCode: verifyEmailToken ? undefined : verifyEmailCode.trim(),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        account?: LedgerState['settings']['cloudAccount'];
        error?: string;
      };
      if (!res.ok || !data.ok || !data.account) {
        setCloudAuthError(data.error || 'رمز التحقق غير صحيح.');
        return;
      }
      onUpdateSettings({ cloudAccount: data.account });
      setVerifyEmailCode('');
      setVerifyEmailSent(false);
      setVerifyEmailToken(null);
      setOtpExpirySec(0);
      showToast('تم توثيق البريد الإلكتروني بنجاح.');
    } catch {
      setCloudAuthError('تعذر توثيق البريد الإلكتروني حالياً.');
    } finally {
      setCloudBusy(false);
    }
  };

  const submitGoogleTokenToServer = async (params: {
    accessToken?: string;
    idToken?: string;
    firebaseIdToken?: string;
    mode: 'login_or_register' | 'link';
  }) => {
    setGoogleBusy(true);
    setCloudAuthError(null);
    setCloudAuthNotice(null);
    try {
      const res = await fetch('/api/cloud/google/auth', {
        method: 'POST',
        credentials: 'include',
        headers: cloudRequestHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          accessToken: params.accessToken,
          idToken: params.idToken,
          firebaseIdToken: params.firebaseIdToken,
          mode: params.mode,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        token?: string;
        isNewAccount?: boolean;
        hasCloudSnapshot?: boolean;
        account?: LedgerState['settings']['cloudAccount'];
        error?: string;
      };
      if (!res.ok || !data.ok || !data.account) {
        setCloudAuthError(data.error || 'تعذر ربط حساب Google بالنظام السحابي.');
        return;
      }

      if (params.mode === 'link') {
        onUpdateSettings({ cloudAccount: data.account });
        setCloudAuthNotice(
          `تمت موافقة Google وربط البريد (${data.account.googleEmail || data.account.email}) بسحابتك بنجاح.`
        );
        showToast('تم ربط حساب Google بالسحابة بنجاح.');
      } else {
        if (data.account.email) saveLoginIdentifierIfAllowed(data.account.email);
        if (onCloudAuthComplete) {
          await onCloudAuthComplete({
            token: data.token ?? null,
            account: data.account,
            isNewAccount: Boolean(data.isNewAccount),
          });
        } else {
          setCloudSessionToken(data.token ?? null);
          markCloudSessionActive(true);
          onUpdateSettings({ cloudAccount: data.account });
        }
        setHasCloudSnapshot(Boolean(data.hasCloudSnapshot));
        setCloudSubView('main');
        showToast(
          data.isNewAccount
            ? `تم إنشاء سحابتك المستقلة وربطها بحساب Google (${data.account.email}) بنجاح.`
            : `أهلاً بك ${data.account.fullName} — تم فتح سحابتك الخاصة عبر Google.`
        );
      }

      if (auth.currentUser?.emailVerified && data.account.id) {
        void saveFirestoreCloudSummary({
          accountId: data.account.id,
          businessName: state.settings.businessName || data.account.fullName || 'الفريداوي للحديد والصلب',
          partiesCount: state.parties.length,
          invoicesCount: state.invoices.length,
        })
          .then((saved) => (saved ? getFirestoreCloudSummary() : null))
          .then((summary) => {
            if (summary) setFirestoreSummary(summary);
          })
          .catch(() => {});
      }
    } catch {
      setCloudAuthError('تعذر الاتصال بالخادم لإتمام ربط حساب Google.');
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleGoogleCloudConsent = async (mode: 'login_or_register' | 'link') => {
    setCloudAuthError(null);
    setCloudAuthNotice(null);
    setGooglePopupBlocked(false);

    if (mode === 'link' && !hasActiveCloudSession) {
      setCloudAuthError('يرجى تسجيل الدخول للسحابة أولاً ثم ربط حساب Google.');
      return;
    }

    setGoogleBusy(true);
    try {
      try {
        window.sessionStorage.setItem(PENDING_GOOGLE_CLOUD_MODE_KEY, mode);
      } catch {
        // Ignore sessionStorage restrictions
      }
      const result = await googleSignIn('consent select_account', {
        includeGmailScopes: false,
      });
      if (!result) {
        // Full-page redirect started on top-level browser
        return;
      }
      try {
        window.sessionStorage.removeItem(PENDING_GOOGLE_CLOUD_MODE_KEY);
      } catch {
        // Ignore sessionStorage restrictions
      }
      await submitGoogleTokenToServer({
        accessToken: result.accessToken,
        idToken: result.idToken,
        firebaseIdToken: result.firebaseIdToken,
        mode,
      });
    } catch (err: unknown) {
      try {
        window.sessionStorage.removeItem(PENDING_GOOGLE_CLOUD_MODE_KEY);
      } catch {
        // Ignore sessionStorage restrictions
      }
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'POPUP_BLOCKED_IN_IFRAME') {
        setGooglePopupBlocked(true);
      }
      setCloudAuthError(
        err instanceof Error ? err.message : 'تعذر إتمام موافقة حساب Google.'
      );
      setGoogleBusy(false);
    }
  };

  const handleUnlinkGoogleAccount = async () => {
    setCloudAuthError(null);
    setCloudAuthNotice(null);
    setGoogleBusy(true);
    try {
      await googleLogout().catch(() => {});
      const res = await fetch('/api/cloud/google/unlink', {
        method: 'POST',
        credentials: 'include',
        headers: cloudRequestHeaders(),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        account?: LedgerState['settings']['cloudAccount'];
        error?: string;
      };
      if (!res.ok || !data.ok || !data.account) {
        setCloudAuthError(data.error || 'تعذر فك ارتباط حساب Google.');
        return;
      }
      onUpdateSettings({ cloudAccount: data.account });
      showToast('تم فك ارتباط حساب Google مع بقاء سحابتك محمية.');
    } catch {
      setCloudAuthError('تعذر الاتصال بالخادم.');
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleCloudSyncPush = async () => {
    if (!hasActiveCloudSession) {
      setCloudAuthError('انتهت جلسة السحابة المؤقتة، يرجى إعادة تسجيل الدخول لتفعيل المزامنة.');
      return;
    }
    setCloudAuthError(null);
    setSyncBusy(true);
    try {
      const res = await fetch('/api/cloud/sync/push', {
        method: 'POST',
        credentials: 'include',
        headers: cloudRequestHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ state }),
      });
      const data = (await res.json()) as { ok?: boolean; syncedAt?: string; error?: string };
      if (!res.ok || !data.ok) {
        if (res.status === 401) markCloudSessionActive(false);
        setCloudAuthError(data.error || 'تعذر رفع النسخة إلى السحابة.');
        return;
      }
      setHasCloudSnapshot(true);
      setLastSyncedAt(data.syncedAt ?? new Date().toISOString());
      if (state.settings.cloudAccount?.id && auth.currentUser?.emailVerified) {
        void saveFirestoreCloudSummary({
          accountId: state.settings.cloudAccount.id,
          businessName: state.settings.businessName || state.settings.cloudAccount.fullName || 'الفريداوي للحديد والصلب',
          partiesCount: state.parties.length,
          invoicesCount: state.invoices.length,
        })
          .then((saved) => (saved ? getFirestoreCloudSummary() : null))
          .then((summary) => {
            if (summary) setFirestoreSummary(summary);
          })
          .catch(() => {});
      }
      showToast('تم رفع ومزامنة بيانات السجل إلى السحابة بنجاح.');
    } catch {
      setCloudAuthError('تعذر الاتصال بخادم المزامنة.');
    } finally {
      setSyncBusy(false);
    }
  };

  const handleCloudSyncPull = async () => {
    if (!hasActiveCloudSession) {
      setCloudAuthError('انتهت جلسة السحابة المؤقتة، يرجى إعادة تسجيل الدخول للاستعادة.');
      return;
    }
    setCloudAuthError(null);
    setSyncBusy(true);
    try {
      const res = await fetch('/api/cloud/sync/pull', {
        credentials: 'include',
        headers: cloudRequestHeaders(),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        syncedAt?: string;
        state?: LedgerState;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.state) {
        if (res.status === 401) markCloudSessionActive(false);
        setCloudAuthError(data.error || 'تعذر استعادة البيانات من السحابة.');
        return;
      }
      onImportState(data.state);
      setHasCloudSnapshot(true);
      if (data.syncedAt) setLastSyncedAt(data.syncedAt);
      if (auth.currentUser?.emailVerified) {
        void getFirestoreCloudSummary()
          .then((summary) => {
            if (summary) setFirestoreSummary(summary);
          })
          .catch(() => {});
      }
      showToast('تمت استعادة البيانات من السحابة بنجاح.');
    } catch {
      setCloudAuthError('تعذر الاتصال بخادم السحابة.');
    } finally {
      setSyncBusy(false);
    }
  };

  const handleRenewCloudSubscription = async () => {
    if (!cloudAccount) return;
    if (!hasActiveCloudSession) {
      setCloudAuthError('يرجى تسجيل الدخول للسحابة لتفعيل وتجديد الاشتراك الشهري.');
      return;
    }
    if (renewPaymentMethod === 'cash') {
      if (!renewCashVerificationToken) {
        setCloudAuthError('يرجى التحقق من رمز الدفع النقدي أولاً لإتمام تجديد الاشتراك.');
        return;
      }
    } else if (!renewCardVerificationToken) {
      setCloudAuthError('يرجى التحقق من بطاقة الماستر كي أولاً لإتمام تجديد الاشتراك.');
      return;
    }

    setCloudAuthError(null);
    setRenewBusy(true);
    try {
      const res = await fetch('/api/cloud/subscription/renew', {
        method: 'POST',
        credentials: 'include',
        headers: cloudRequestHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          recordAsExpense: renewRecordExpense,
          paymentMethod: renewPaymentMethod,
          cashVerificationToken:
            renewPaymentMethod === 'cash' ? renewCashVerificationToken : undefined,
          cardVerificationToken:
            renewPaymentMethod === 'masterkey' ? renewCardVerificationToken : undefined,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        account?: LedgerState['settings']['cloudAccount'];
        error?: string;
      };
      if (!res.ok || !data.ok || !data.account) {
        if (res.status === 401) markCloudSessionActive(false);
        setCloudAuthError(data.error || 'تعذر تجديد اشتراك السحابة.');
        return;
      }

      if (renewRecordExpense) {
        onRecordSubscriptionExpense?.(
          15000,
          renewPaymentMethod === 'cash'
            ? 'تجديد اشتراك السحابة الشهري (دفع نقدي)'
            : 'تجديد اشتراك السحابة الشهري (ماستر كي)'
        );
      }
      onUpdateSettings({ cloudAccount: data.account });
      setRenewCashCode('');
      setRenewCashVerificationToken(null);
      setRenewHolderName('');
      setRenewMasterKeyCard('');
      setRenewCardExpiry('');
      setRenewCardCvv('');
      setRenewCardVerificationToken(null);
      setRenewVerifiedMaskedCard(null);
      setRenewVerifiedCardBrand(null);
      setRenewConfirmOpen(false);
      setCancelConfirmOpen(false);
      showToast(
        renewPaymentMethod === 'cash'
          ? 'تم التحقق من رمز الدفع النقدي وتجديد الاشتراك لمدة شهر واحد (15,000 د.ع) بنجاح.'
          : 'تم التحقق من بطاقة الماستر كي وتجديد الاشتراك لمدة شهر واحد (15,000 د.ع) بنجاح.'
      );
    } catch {
      setCloudAuthError('تعذر الاتصال بالخادم لتجديد الاشتراك.');
    } finally {
      setRenewBusy(false);
    }
  };

  const handleCancelAndRefundSubscription = async () => {
    if (!cloudAccount) return;
    if (!hasActiveCloudSession) {
      setCloudAuthError('انتهت جلسة الدخول، يرجى إعادة تسجيل الدخول لإلغاء الاشتراك واسترداد المبلغ.');
      return;
    }

    setCloudAuthError(null);
    setCancelBusy(true);
    try {
      const res = await fetch('/api/cloud/subscription/cancel', {
        method: 'POST',
        credentials: 'include',
        headers: cloudRequestHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ reason: cancelReason.trim() }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        account?: LedgerState['settings']['cloudAccount'];
        refund?: { refundAmountIQD?: number; refundRef?: string; refundMethod?: 'cash' | 'masterkey' };
        error?: string;
      };
      if (!res.ok || !data.ok || !data.account) {
        if (res.status === 401) markCloudSessionActive(false);
        setCloudAuthError(data.error || 'تعذر إلغاء الاشتراك واسترداد المبلغ.');
        return;
      }

      const refundedIQD = data.refund?.refundAmountIQD ?? data.account.lastRefundAmountIQD ?? 15000;
      const isCashRefund =
        data.refund?.refundMethod === 'cash' || data.account.lastRefundMethod === 'cash';
      if (cancelRecordRefundVoucher && refundedIQD > 0) {
        onRecordSubscriptionRefund?.(
          refundedIQD,
          isCashRefund
            ? `استرداد نقدي لإلغاء اشتراك السحابة (${data.refund?.refundRef || data.account.lastRefundRef || 'نقداً'})`
            : `استرداد مبلغ إلغاء اشتراك السحابة (${data.refund?.refundRef || data.account.lastRefundRef || 'ماستر كي'})`
        );
      }

      onUpdateSettings({ cloudAccount: data.account });
      setCancelReason('');
      setCancelConfirmOpen(false);
      setShowSubHistory(true);
      showToast(
        isCashRefund
          ? `تم إلغاء الاشتراك واسترداد ${formatMoney(refundedIQD, 'IQD', state.settings.usdToIqdRate)} نقداً إلى الصندوق بنجاح.`
          : `تم إلغاء الاشتراك واسترداد ${formatMoney(refundedIQD, 'IQD', state.settings.usdToIqdRate)} إلى بطاقة الماستر كي بنجاح.`
      );
    } catch {
      setCloudAuthError('تعذر الاتصال بالخادم لإلغاء الاشتراك واسترداد المبلغ.');
    } finally {
      setCancelBusy(false);
    }
  };

  const handleRunVipMaintenance = () => {
    const vipParties = state.parties.filter((p) => p.isVip);
    if (onUpdateParty) {
      vipParties.forEach((p, index) => {
        if (!p.vipTier || !p.vipNotebookNumber) {
          onUpdateParty(p.id, {
            vipTier: p.vipTier || 'VIP ذهبي',
            vipNotebookNumber: p.vipNotebookNumber || `VIP-${String(index + 1).padStart(3, '0')}`,
          });
        }
      });
    }
    const notebooks = state.settings.vipNotebooks ?? [];
    const normalizedNotebooks = notebooks.map((nb, idx) => ({
      ...nb,
      totalPages: nb.totalPages || 60,
      notebookNumber: nb.notebookNumber || `VIP-${String(idx + 1).padStart(3, '0')}`,
    }));
    onUpdateSettings({
      vipNotebooks: normalizedNotebooks,
      vipMaintenanceMessage: vipMaintenanceDraftMsg.trim(),
    });
    const summaryText = `اكتملت صيانة حقل VIP: ${vipParties.length} عميل VIP · ${normalizedNotebooks.length} دفتر (60 ورقة) بحالة سليمة.`;
    setVipRepairSummary(summaryText);
    showToast(summaryText);
  };

  const handleSignOutCloud = async () => {
    googleLogout().catch(() => {});
    fetch('/api/cloud/logout', {
      method: 'POST',
      credentials: 'include',
      headers: cloudRequestHeaders(),
    }).catch(() => {});
    if (onCloudSignOutComplete) {
      onCloudSignOutComplete({ keepLocalGuestCopy: false });
    } else {
      setCloudSessionToken(null);
      markCloudSessionActive(false);
      onUpdateSettings({ cloudAccount: null });
    }
    setHasCloudSnapshot(false);
    setLastSyncedAt(null);
    setCloudSubView('main');
    setConfirmDeleteAccount(false);
    setCloudAuthTab('login');
    setCloudAuthError(null);
    setCloudAuthNotice(null);
    showToast('تم تسجيل الخروج من سحابتك الخاصة بنجاح.');
  };

  const handleDeleteCloudAccount = async () => {
    await deleteFirestoreCloudSummary().catch(() => {});
    setFirestoreSummary(null);
    googleLogout().catch(() => {});
    await fetch('/api/cloud/account', {
      method: 'DELETE',
      credentials: 'include',
      headers: cloudRequestHeaders(),
    }).catch(() => {});
    if (onCloudSignOutComplete) {
      onCloudSignOutComplete({ keepLocalGuestCopy: true });
    } else {
      setCloudSessionToken(null);
      markCloudSessionActive(false);
      onUpdateSettings({ cloudAccount: null });
    }
    setHasCloudSnapshot(false);
    setLastSyncedAt(null);
    setCloudSubView('main');
    setConfirmDeleteAccount(false);
    showToast('تم حذف حساب السحابة مع بقاء بيانات الفواتير والمخزن محفوظة محلياً.');
  };

  const handleAddDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!state.settings.cloudAccount || !newDeviceName.trim()) return;
    if (state.settings.cloudAccount.devices.length >= 3) {
      showToast('تم بلوغ الحد الأقصى للأجهزة (3 أجهزة).');
      return;
    }
    try {
      const res = await fetch('/api/cloud/devices', {
        method: 'POST',
        credentials: 'include',
        headers: cloudRequestHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          name: newDeviceName.trim(),
          platform: 'جهاز مرتبط',
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        account?: LedgerState['settings']['cloudAccount'];
        error?: string;
      };
      if (!res.ok || !data.ok || !data.account) {
        if (res.status === 401) markCloudSessionActive(false);
        showToast(data.error || 'تعذر إضافة الجهاز إلى السحابة.');
        return;
      }
      onUpdateSettings({ cloudAccount: data.account });
      setNewDeviceName('');
      showToast('تمت إضافة الجهاز وحفظه في السحابة بنجاح.');
    } catch {
      showToast('تعذر الاتصال بالخادم لإضافة الجهاز.');
    }
  };

  const handleRemoveDevice = async (deviceId: string) => {
    if (!state.settings.cloudAccount) return;
    try {
      const res = await fetch(`/api/cloud/devices/${encodeURIComponent(deviceId)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: cloudRequestHeaders(),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        account?: LedgerState['settings']['cloudAccount'];
        error?: string;
      };
      if (!res.ok || !data.ok || !data.account) {
        if (res.status === 401) markCloudSessionActive(false);
        showToast(data.error || 'تعذر حذف الجهاز من السحابة.');
        return;
      }
      onUpdateSettings({ cloudAccount: data.account });
      showToast('تم حذف الجهاز من السحابة.');
    } catch {
      showToast('تعذر الاتصال بالخادم لحذف الجهاز.');
    }
  };

  const handleSaveAllPrintAndCurrency = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateSettings({
      organizerName: organizerName.trim(),
      defaultCurrency: 'IQD',
      dateFormat,
      businessName: businessName.trim(),
      businessSubtitle: businessSubtitle.trim(),
      extraPrintInfo: extraPrintInfo.trim(),
      paperWidthMm,
      printerName: printerName.trim(),
      autoCutPaper,
      openCashDrawer,
      defaultPrintTemplate:
        defaultPrintTemplate === 'thermal-80' && paperWidthMm === 58
          ? 'thermal-58'
          : defaultPrintTemplate,
    });
    showToast('تم حفظ جميع إعدادات الطباعة والعملة بنجاح.');
  };

  const handleClearPrintSettings = () => {
    setOrganizerName('');
    setBusinessName('');
    setBusinessSubtitle('');
    setExtraPrintInfo('');
    setPhone('');
    setAddress('');
    setPrinterName('');
    setPrinterManualInput('');
    setAutoCutPaper(false);
    setOpenCashDrawer(false);
    onUpdateSettings({
      organizerName: '',
      businessName: '',
      businessSubtitle: '',
      extraPrintInfo: '',
      phone: '',
      address: '',
      printerName: '',
      autoCutPaper: false,
      openCashDrawer: false,
    });
    showToast('تم مسح محتويات إعدادات الطباعة بنجاح.');
  };

  const handleSaveInvoiceSettings = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateSettings({
      businessName: businessName.trim(),
      businessSubtitle: businessSubtitle.trim(),
      phone: phone.trim(),
      address: address.trim(),
    });
    showToast('تم حفظ بيانات الفاتورة والشركة بنجاح.');
  };

  const handleBluetoothScan = async () => {
    const navWithBt = navigator as Navigator & {
      bluetooth?: {
        requestDevice: (opts: { acceptAllDevices: boolean }) => Promise<{ name?: string }>;
      };
    };
    if (navWithBt.bluetooth?.requestDevice) {
      try {
        const device = await navWithBt.bluetooth.requestDevice({ acceptAllDevices: true });
        const pickedName = device.name || 'طابعة Bluetooth حرارية';
        setPrinterName(pickedName);
        setPrinterManualInput(pickedName);
        setPrinterModalOpen(false);
        showToast(`تم اختيار الطابعة: ${pickedName}`);
      } catch {
        // User canceled Bluetooth prompt or unavailable
      }
    }
  };

  const handleExportJson = () => {
    setBackupError(null);
    const payload = {
      app: 'alfuraidawi-ledger',
      version: 1,
      exportedAt: new Date().toISOString(),
      businessName: state.settings.businessName || 'إدارة المبيعات والمخزون',
      summary: {
        parties: state.parties.length,
        products: state.products.length,
        invoices: state.invoices.length,
        returns: state.returns.length,
        transactions: state.transactions.length,
      },
      state,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `نسخة-احتياطية-${todayIsoDate()}.json`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    const summaryText = `تم تصدير نسخة احتياطية JSON (${state.parties.length} حساب، ${state.products.length} مادة، ${state.invoices.length} فاتورة، ${state.transactions.length} سند/حركة).`;
    setLastBackupInfo(summaryText);
    showToast('تم تحميل ملف النسخة الاحتياطية (JSON) بنجاح.');
  };

  const handleShareBackupViaEmail = () => {
    const appLabel = state.settings.businessName || 'إدارة المبيعات والمخزون';
    const summary = `نسخة ملخص بيانات ${appLabel}\nالتاريخ: ${todayIsoDate()}\nعدد العملاء والموردين: ${state.parties.length}\nعدد المواد: ${state.products.length}\nعدد الفواتير: ${state.invoices.length}`;
    window.location.href = `mailto:?subject=${encodeURIComponent(`نسخة احتياطية - ${appLabel}`)}&body=${encodeURIComponent(summary)}`;
  };

  const backupWhatsAppHref = `https://wa.me/?text=${encodeURIComponent(
    `*${state.settings.businessName || 'إدارة المبيعات والمخزون'}* - ملخص النسخة الاحتياطية (${todayIsoDate()})\n• الحسابات المسجلة: ${state.parties.length}\n• المواد بالمخزن: ${state.products.length}\n• الفواتير: ${state.invoices.length}\n• المرتجعات: ${state.returns.length}`
  )}`;

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupError(null);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const raw = JSON.parse(String(reader.result)) as
          | LedgerState
          | { app?: string; version?: number; state?: LedgerState };
        const candidate =
          raw && typeof raw === 'object' && 'state' in raw && raw.state
            ? raw.state
            : (raw as LedgerState);

        if (
          candidate &&
          typeof candidate === 'object' &&
          Array.isArray(candidate.parties) &&
          Array.isArray(candidate.products) &&
          Array.isArray(candidate.invoices) &&
          Array.isArray(candidate.transactions) &&
          candidate.settings &&
          typeof candidate.settings === 'object'
        ) {
          const safeState: LedgerState = {
            parties: candidate.parties,
            products: candidate.products,
            invoices: candidate.invoices,
            returns: Array.isArray(candidate.returns) ? candidate.returns : [],
            transactions: candidate.transactions,
            settings: candidate.settings,
          };
          onImportState(safeState);
          const restoredMsg = `تمت استعادة البيانات بنجاح: ${safeState.parties.length} حساب، ${safeState.products.length} مادة، ${safeState.invoices.length} فاتورة، ${safeState.transactions.length} حركة.`;
          setLastBackupInfo(restoredMsg);
          showToast('تم استعادة النسخة الاحتياطية بنجاح.');
        } else {
          setBackupError('ملف النسخة الاحتياطية غير صالح أو ينقصه بيانات أساسية مطلوبة.');
          showToast('ملف النسخة الاحتياطية غير صالح.');
        }
      } catch {
        setBackupError('تعذر قراءة ملف JSON. تأكد من اختيار ملف نسخة احتياطية صحيح.');
        showToast('تعذر قراءة ملف النسخة الاحتياطية.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleCreateSeller = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSellerName.trim()) return;
    onAddSeller({
      name: newSellerName.trim(),
      roleTitle: newSellerRole.trim() || 'بائع',
      isAdmin: false,
      active: true,
      permissions: newPerms,
    });
    setNewSellerName('');
    showToast('تمت إضافة حساب البائع الجديد وصلاحياته.');
  };

  const handleCreateStaffInvite = async (seller: SellerAccount) => {
    setStaffInviteBusyId(seller.id);
    try {
      const res = await fetch('/api/cloud/staff/invite', {
        method: 'POST',
        credentials: 'include',
        headers: cloudRequestHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          sellerId: seller.id,
          sellerName: seller.name,
          roleTitle: seller.roleTitle,
          permissions: seller.permissions,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        invite?: {
          code: string;
          sellerId: string;
          sellerName: string;
          roleTitle: string;
          createdAt: string;
        };
        error?: string;
      };
      if (!res.ok || !data.ok || !data.invite) {
        showToast(data.error || 'تعذر توليد كود ربط الموظف.');
        return;
      }
      setStaffInvites((prev) => [data.invite!, ...prev]);
      try {
        await navigator.clipboard.writeText(data.invite.code);
        setCopiedStaffCode(data.invite.code);
        window.setTimeout(() => setCopiedStaffCode(null), 2500);
        showToast(`تم إنشاء ونسخ كود الموظف: ${data.invite.code}`);
      } catch {
        showToast(`تم إنشاء كود الموظف: ${data.invite.code}`);
      }
    } catch {
      showToast('تعذر الاتصال بالخادم لتوليد كود الموظف.');
    } finally {
      setStaffInviteBusyId(null);
    }
  };

  const handleRevokeStaffInvite = async (code: string) => {
    try {
      const res = await fetch('/api/cloud/staff/revoke', {
        method: 'POST',
        credentials: 'include',
        headers: cloudRequestHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ code }),
      });
      if (!res.ok) {
        showToast('تعذر إيقاف الكود.');
        return;
      }
      setStaffInvites((prev) => prev.filter((item) => item.code !== code));
      showToast('تم إيقاف كود الدخول ولن يعمل على أي جهاز جديد.');
    } catch {
      showToast('تعذر الاتصال بالخادم لإيقاف الكود.');
    }
  };

  const handleCopyStaffCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedStaffCode(code);
      window.setTimeout(() => setCopiedStaffCode(null), 2200);
      showToast(`تم نسخ الكود: ${code}`);
    } catch {
      showToast(`الكود: ${code}`);
    }
  };

  const handleShareApp = async () => {
    const shareData = {
      title: state.settings.businessName,
      text: `${state.settings.businessName} - نظام إدارة المبيعات والمخزون والحسابات`,
      url: window.location.href,
    };
    if (navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch {
        // fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(window.location.href);
      showToast('تم نسخ رابط التطبيق للمشاركة.');
    } catch {
      showToast('يمكنك مشاركة رابط الصفحة من المتصفح مباشرة.');
    }
  };

  const currentDatePreview =
    DATE_FORMAT_OPTIONS.find((f) => f.id === dateFormat)?.preview ?? '06-12-2026';

  const headerTitle =
    section === 'cloud' && state.settings.cloudAccount
      ? CLOUD_SUB_TITLES[cloudSubView]
      : section === 'cloud'
        ? cloudAuthTab === 'login'
          ? 'تسجيل الدخول للسحابة'
          : 'إنشاء حساب السحابة'
        : SECTION_TITLES[section];

  const cloudAccount = state.settings.cloudAccount;
  const isSubscriptionCancelled = cloudAccount?.subscriptionStatus === 'cancelled';
  const daysRemaining = cloudAccount
    ? isSubscriptionCancelled
      ? 0
      : Math.max(
          0,
          Math.ceil(
            (new Date(cloudAccount.expiresAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
          )
        )
    : 0;
  const isSubscriptionActive = Boolean(
    cloudAccount && !isSubscriptionCancelled && daysRemaining > 0
  );

  const isWideSection = section === 'publishing' || section === 'privacy_support';

  return (
    <div className="min-h-screen bg-[#F6F4FA] dark:bg-slate-950">
      {/* Clean Top Bar */}
      <header className="sticky top-0 z-30 h-16 bg-[#F6F4FA]/95 dark:bg-slate-950/95 backdrop-blur px-4 sm:px-6">
        <div
          className={`${
            isWideSection ? 'max-w-4xl' : 'max-w-lg'
          } mx-auto h-full relative flex items-center justify-center`}
        >
          <button
            type="button"
            onClick={handleHeaderBack}
            className="absolute right-0 p-2 -mr-2 text-slate-900 dark:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
            aria-label="رجوع"
          >
            <ChevronRight className="w-6 h-6" />
          </button>

          <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
            {headerTitle}
          </h1>
        </div>
      </header>

      <div
        className={`${isWideSection ? 'max-w-4xl' : 'max-w-lg'} mx-auto px-4 pt-2 ${
          section === 'print_currency' ? 'pb-28' : 'pb-10'
        } space-y-5`}
      >
        {feedback && (
          <div className="p-3 text-xs font-semibold text-center bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 rounded-2xl">
            {feedback}
          </div>
        )}

        {/* Main Settings Grouped List (IMG_5539 Layout) */}
        {section === 'menu' && (
          <div key="sec-menu" className="space-y-5">
            {/* Group 1: البيانات */}
            <div>
              <h2 className="text-[13px] font-medium text-slate-500 dark:text-slate-400 px-2 mb-2">
                البيانات
              </h2>
              <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setSection('cloud');
                    setCloudSubView('main');
                  }}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3.5">
                    <span className="w-11 h-11 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                      <Cloud className="w-5 h-5" />
                    </span>
                    <span className="text-[15px] sm:text-base font-bold text-slate-900 dark:text-white">
                      السحابة
                    </span>
                  </span>
                  <span className="flex items-center gap-2 text-xs text-slate-400">
                    {cloudAccount && (
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                        {cloudAccount.fullName}
                      </span>
                    )}
                    <ChevronLeft className="w-4 h-4 text-slate-400" />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setSection('gmail')}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3.5">
                    <span className="w-11 h-11 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                      <Mail className="w-5 h-5" />
                    </span>
                    <span className="text-[15px] sm:text-base font-bold text-slate-900 dark:text-white">
                      البريد الإلكتروني المباشر (Gmail)
                    </span>
                  </span>
                  <ChevronLeft className="w-4 h-4 text-slate-400" />
                </button>

                <button
                  type="button"
                  onClick={() => setSection('backup')}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3.5">
                    <span className="w-11 h-11 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                      <CloudUpload className="w-5 h-5" />
                    </span>
                    <span className="text-[15px] sm:text-base font-bold text-slate-900 dark:text-white">
                      النسخ الاحتياطي
                    </span>
                  </span>
                  <ChevronLeft className="w-4 h-4 text-slate-400" />
                </button>
              </div>
            </div>

            {/* Group 2: الفاتورة والطباعة */}
            <div>
              <h2 className="text-[13px] font-medium text-slate-500 dark:text-slate-400 px-2 mb-2">
                الفاتورة والطباعة
              </h2>
              <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                <button
                  type="button"
                  onClick={() => setSection('print_currency')}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3.5">
                    <span className="w-11 h-11 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                      <Printer className="w-5 h-5" />
                    </span>
                    <span className="text-[15px] sm:text-base font-bold text-slate-900 dark:text-white">
                      إعدادات الطباعة والعملة
                    </span>
                  </span>
                  <ChevronLeft className="w-4 h-4 text-slate-400" />
                </button>

                <button
                  type="button"
                  onClick={() => setSection('invoice')}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3.5">
                    <span className="w-11 h-11 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                      <ReceiptText className="w-5 h-5" />
                    </span>
                    <span className="text-[15px] sm:text-base font-bold text-slate-900 dark:text-white">
                      إعدادات الفاتورة
                    </span>
                  </span>
                  <ChevronLeft className="w-4 h-4 text-slate-400" />
                </button>
              </div>
            </div>

            {/* Group 3: المظهر */}
            <div>
              <h2 className="text-[13px] font-medium text-slate-500 dark:text-slate-400 px-2 mb-2">
                المظهر
              </h2>
              <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setThemeSheetOpen(true)}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3.5">
                    <span className="w-11 h-11 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                      {state.settings.darkMode ? (
                        <Sun className="w-5 h-5" />
                      ) : (
                        <Moon className="w-5 h-5" />
                      )}
                    </span>
                    <span className="text-[15px] sm:text-base font-bold text-slate-900 dark:text-white">
                      الوضع
                    </span>
                  </span>
                  <span className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                    <span>{state.settings.darkMode ? 'داكن' : 'فاتح'}</span>
                    <ChevronLeft className="w-4 h-4 text-slate-400" />
                  </span>
                </button>
              </div>
            </div>

            {/* Group 4: عن التطبيق */}
            <div>
              <h2 className="text-[13px] font-medium text-slate-500 dark:text-slate-400 px-2 mb-2">
                عن التطبيق
              </h2>
              <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                <button
                  type="button"
                  onClick={() => setSection('about')}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3.5">
                    <span className="w-11 h-11 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                      <Info className="w-5 h-5" />
                    </span>
                    <span className="text-[15px] sm:text-base font-bold text-slate-900 dark:text-white">
                      حول التطبيق
                    </span>
                  </span>
                  <ChevronLeft className="w-4 h-4 text-slate-400" />
                </button>

                <button
                  type="button"
                  onClick={() => setSection('report')}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3.5">
                    <span className="w-11 h-11 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                      <MessageSquareWarning className="w-5 h-5" />
                    </span>
                    <span className="text-[15px] sm:text-base font-bold text-slate-900 dark:text-white">
                      إبلاغ عن مشكلة
                    </span>
                  </span>
                  <ChevronLeft className="w-4 h-4 text-slate-400" />
                </button>

                <button
                  type="button"
                  onClick={() => setSection('publishing')}
                  className="w-full min-h-[60px] flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors text-right cursor-pointer"
                >
                  <span className="flex items-center gap-3.5 min-w-0">
                    <span className="w-11 h-11 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                      <Package className="w-5 h-5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[15px] sm:text-base font-bold text-slate-900 dark:text-white truncate">
                        النشر وتجهيز المتاجر
                      </span>
                      <span className="block text-[11px] text-[#6B7280] dark:text-[#A699C2] truncate">
                        متجر ويندوز، ملفات تغليف APK، وفحص الجاهزية
                      </span>
                    </span>
                  </span>
                  <ChevronLeft className="w-4 h-4 text-slate-400 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => setSection('privacy_support')}
                  className="w-full min-h-[60px] flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors text-right cursor-pointer"
                >
                  <span className="flex items-center gap-3.5 min-w-0">
                    <span className="w-11 h-11 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-5 h-5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[15px] sm:text-base font-bold text-slate-900 dark:text-white truncate">
                        سياسة الخصوصية والدعم الفني
                      </span>
                      <span className="block text-[11px] text-[#6B7280] dark:text-[#A699C2] truncate">
                        الروابط الرسمية المعتمدة للمتاجر وقنوات التواصل
                      </span>
                    </span>
                  </span>
                  <ChevronLeft className="w-4 h-4 text-slate-400 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={handleShareApp}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3.5">
                    <span className="w-11 h-11 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                      <Share2 className="w-5 h-5" />
                    </span>
                    <span className="text-[15px] sm:text-base font-bold text-slate-900 dark:text-white">
                      مشاركة التطبيق
                    </span>
                  </span>
                  <ChevronLeft className="w-4 h-4 text-slate-400" />
                </button>

                <PWAInstallButton variant="row" businessName={state.settings.businessName} />
              </div>
            </div>
          </div>
        )}

        {/* Sub-view: السحابة — Login + Register + Email OTP */}
        {section === 'cloud' && !cloudAccount && (
          <div
            key="sec-cloud-auth"
            className="bg-white dark:bg-slate-900 rounded-[24px] border border-slate-200/75 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] p-5 sm:p-6 space-y-5"
          >
            <div className="text-center space-y-2">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/40 flex items-center justify-center">
                <Cloud className="w-7 h-7" />
              </div>
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                {cloudAuthTab === 'login' ? 'تسجيل الدخول إلى السحابة' : 'إنشاء حساب سحابة جديد'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {cloudAuthTab === 'login'
                  ? 'كل شخص يمتلك سحابة مستقلة خاصة بحسابه — سجّل الدخول للوصول إلى سحابتك فقط'
                  : 'أنشئ سحابتك الخاصة والمفصولة تماماً عن بقية المستخدمين عبر Google أو البريد الإلكتروني'}
              </p>

              {/* Per-Person Cloud Isolation Pill + Google Direct Consent Box */}
              <div className="pt-1 flex flex-wrap items-center justify-center gap-1.5">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0C0A14] text-[#F5D061] border border-[#D4AF37]/40 text-[11px] font-bold">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>سحابة خاصة ومستقلة لكل مستخدم</span>
                </span>
                {emailConfigured === true ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    <span>
                      خادم التحقق متصل ({emailProvider ? EMAIL_PROVIDER_LABELS[emailProvider] : 'جاهز'})
                    </span>
                  </span>
                ) : null}
              </div>
            </div>

            {/* Direct Google Account Consent & Cloud Linking Box */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-2.5 text-center">
              <div className="text-xs font-extrabold text-slate-800 dark:text-white">
                ربط الدخول المباشر بحساب Google (موافقة Google على البريد)
              </div>
              <button
                type="button"
                disabled={googleBusy}
                onClick={() => handleGoogleCloudConsent('login_or_register')}
                className="w-full py-2.5 px-4 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2.5 shadow-sm disabled:opacity-50 transition-colors cursor-pointer"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
                <span>
                  {googleBusy
                    ? 'جاري طلب موافقة Google...'
                    : 'Sign in with Google — المتابعة بحساب Google'}
                </span>
              </button>
              {(googlePopupBlocked || isEmbeddedIframe) && (
                <a
                  href={typeof window !== 'undefined' ? window.location.href : '/'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-2 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-800 dark:text-amber-300 text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span>فتح التطبيق في متصفح مباشر (لتجنب حظر النوافذ المنبثقة)</span>
                </a>
              )}
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {googleInvalidFormat
                  ? 'القيمة المكتوبة في Secret value باسم GOOGLE_CLIENT_ID غير صالحة؛ يُستخدم الآن إعداد المشروع الرسمي المربوط تلقائياً.'
                  : googleConfigured === false
                    ? 'تفتح نافذة موافقة Google لاختيار بريدك الإلكتروني وتأكيده وإنشاء/فتح سحابتك المستقلة.'
                    : 'تفتح نافذة موافقة Google لاختيار بريدك الإلكتروني وتفعيله مع السحابة وخدمة Gmail.'}
              </p>
            </div>

            {/* Mode Switch: تسجيل الدخول | إنشاء حساب */}
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl">
              <button
                type="button"
                onClick={() => {
                  setCloudAuthTab('login');
                  setCloudAuthError(null);
                  setCloudAuthNotice(null);
                }}
                className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  cloudAuthTab === 'login'
                    ? 'bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408] shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <LogIn className="w-4 h-4" />
                <span>تسجيل الدخول</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCloudAuthTab('register');
                  setCloudAuthError(null);
                  setCloudAuthNotice(null);
                }}
                className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  cloudAuthTab === 'register'
                    ? 'bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408] shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Plus className="w-4 h-4" />
                <span>إنشاء حساب</span>
              </button>
            </div>

            {cloudAuthError && (
              <div className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-bold text-red-700 dark:text-red-300 leading-relaxed">
                {cloudAuthError}
              </div>
            )}

            {cloudAuthNotice && (
              <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-700 dark:text-emerald-300 leading-relaxed">
                {cloudAuthNotice}
              </div>
            )}

            {cloudAuthTab === 'login' ? (
              <form onSubmit={handleLoginCloudAccount} className="space-y-4">
                {/* Login Method Toggle */}
                <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMethod('password');
                      setCloudAuthError(null);
                    }}
                    className={`py-2.5 px-2 rounded-2xl border text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                      loginMethod === 'password'
                        ? 'border-[#D4AF37] bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408]'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>كلمة المرور</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMethod('email_otp');
                      setCloudAuthError(null);
                    }}
                    className={`py-2.5 px-2 rounded-2xl border text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                      loginMethod === 'email_otp'
                        ? 'border-emerald-500 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Mail className="w-3.5 h-3.5 shrink-0" />
                    <span>رمز بريد OTP</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMethod('staff_code');
                      setCloudAuthError(null);
                    }}
                    className={`py-2.5 px-2 rounded-2xl border text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                      loginMethod === 'staff_code'
                        ? 'border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <KeyRound className="w-3.5 h-3.5 shrink-0" />
                    <span>كود موظف</span>
                  </button>
                </div>

                {loginMethod === 'password' ? (
                  <div className="space-y-4">
                    <div className="relative">
                      <label className="absolute -top-2.5 right-3.5 bg-white dark:bg-slate-900 px-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                        البريد الإلكتروني أو رقم الهاتف *
                      </label>
                      <div className="flex items-center gap-3 px-3.5 py-3 rounded-2xl border border-slate-300 dark:border-slate-700 focus-within:border-[#D4AF37]">
                        <Mail className="w-5 h-5 text-slate-500 shrink-0" />
                        <input
                          type="text"
                          required
                          dir="ltr"
                          value={loginIdentifier}
                          onChange={(e) => setLoginIdentifier(e.target.value)}
                          placeholder="example@email.com أو 0770xxxxxxx"
                          className="w-full bg-transparent text-sm font-semibold text-right text-slate-900 dark:text-white outline-none"
                        />
                      </div>
                    </div>

                    <div className="relative">
                      <label className="absolute -top-2.5 right-3.5 bg-white dark:bg-slate-900 px-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                        كلمة المرور *
                      </label>
                      <div className="flex items-center gap-3 px-3.5 py-3 rounded-2xl border border-slate-300 dark:border-slate-700 focus-within:border-[#D4AF37]">
                        <Lock className="w-5 h-5 text-slate-500 shrink-0" />
                        <input
                          type={showLoginPassword ? 'text' : 'password'}
                          required
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          placeholder="••••••"
                          className="w-full bg-transparent text-sm font-semibold text-slate-900 dark:text-white outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowLoginPassword((v) => !v)}
                          className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer shrink-0"
                          aria-label={showLoginPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                        >
                          {showLoginPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : loginMethod === 'staff_code' ? (
                  <div className="space-y-3">
                    <div className="relative">
                      <label className="absolute -top-2.5 right-3.5 bg-white dark:bg-slate-900 px-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                        كود ربط الموظف (من مدير المحل) *
                      </label>
                      <div className="flex items-center gap-3 px-3.5 py-3 rounded-2xl border border-amber-400/70 dark:border-amber-700 focus-within:border-[#D4AF37]">
                        <KeyRound className="w-5 h-5 text-[#9A7214] dark:text-[#F5D061] shrink-0" />
                        <input
                          type="text"
                          required
                          dir="ltr"
                          value={staffJoinCode}
                          onChange={(e) => setStaffJoinCode(e.target.value.toUpperCase())}
                          placeholder="STF-XXXX-XXXX"
                          className="w-full bg-transparent text-sm font-extrabold tracking-widest text-center text-slate-900 dark:text-white outline-none tabular-nums"
                        />
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed px-1">
                      يفتح هذا الرمز سحابة المحل على جهاز الموظف فوراً بصلاحياته المحددة ومع تفعيل المزامنة اللحظية وتسجيل العمليات باسمه.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="relative">
                      <label className="absolute -top-2.5 right-3.5 bg-white dark:bg-slate-900 px-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                        البريد الإلكتروني للحساب *
                      </label>
                      <div className="flex items-center gap-3 px-3.5 py-3 rounded-2xl border border-slate-300 dark:border-slate-700 focus-within:border-emerald-500">
                        <Mail className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <input
                          type="email"
                          required
                          dir="ltr"
                          value={loginOtpEmail}
                          onChange={(e) => {
                            setLoginOtpEmail(e.target.value);
                            setLoginVerificationToken(null);
                          }}
                          placeholder="name@example.com"
                          className="w-full bg-transparent text-sm font-semibold text-right text-slate-900 dark:text-white outline-none"
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={cloudBusy || otpCooldown > 0}
                      onClick={() => handleSendEmailOtp(loginOtpEmail, 'login')}
                      className="w-full py-2.5 px-4 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold text-xs inline-flex items-center justify-center gap-2 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      <Mail className="w-4 h-4" />
                      <span>
                        {otpCooldown > 0
                          ? `إعادة الإرسال بعد ${otpCooldown} ثانية`
                          : loginOtpSent
                            ? 'إعادة إرسال رمز التحقق إلى البريد'
                            : 'إرسال رمز التحقق إلى البريد الإلكتروني'}
                      </span>
                    </button>

                    {loginOtpSent && (
                      <div className="space-y-2">
                        {loginVerificationToken ? (
                          <div className="flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
                            <span className="inline-flex items-center gap-1.5">
                              <CheckCircle2 className="w-4 h-4" />
                              <span>تم التحقق من الرمز عبر الخادم</span>
                            </span>
                            <span className="text-[11px]">جاهز للدخول</span>
                          </div>
                        ) : (
                          <div className="relative">
                            <label className="absolute -top-2.5 right-3.5 bg-white dark:bg-slate-900 px-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                              رمز التحقق المرسل للبريد (6 أرقام) *
                            </label>
                            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl border border-emerald-400 dark:border-emerald-700 focus-within:border-emerald-500">
                              <KeyRound className="w-5 h-5 text-emerald-600 shrink-0" />
                              <input
                                type="text"
                                inputMode="numeric"
                                maxLength={6}
                                required
                                value={loginOtpCode}
                                onChange={(e) => {
                                  setLoginOtpCode(normalizeDigitsInput(e.target.value).replace(/\D/g, ''));
                                  setLoginVerificationToken(null);
                                }}
                                placeholder="123456"
                                className="w-full bg-transparent text-base font-extrabold tracking-[0.3em] text-center text-slate-900 dark:text-white outline-none tabular-nums"
                              />
                              <button
                                type="button"
                                disabled={verifyBusy || loginOtpCode.length !== 6}
                                onClick={() =>
                                  handleVerifyEmailOtpWithServer(loginOtpEmail, loginOtpCode, 'login')
                                }
                                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                {verifyBusy ? '...' : 'تأكيد الرمز'}
                              </button>
                            </div>
                          </div>
                        )}
                        {otpExpirySec > 0 && !loginVerificationToken && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 px-1 tabular-nums">
                            صلاحية الرمز: {formatCountdown(otpExpirySec)}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {loginMethod !== 'staff_code' && (
                  <label className="flex items-center gap-2 px-1 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rememberLogin}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setRememberLogin(next);
                        try {
                          window.localStorage.setItem(
                            REMEMBER_LOGIN_PREF_KEY,
                            next ? 'true' : 'false'
                          );
                          if (!next) {
                            window.localStorage.removeItem(SAVED_LOGIN_IDENTIFIER_KEY);
                          }
                        } catch {
                          // ignore
                        }
                      }}
                      className="rounded border-slate-400 text-[#D4AF37]"
                    />
                    <span>حفظ بريد تسجيل الدخول على هذا الجهاز تلقائياً</span>
                  </label>
                )}

                <button
                  type="submit"
                  disabled={cloudBusy || (loginMethod === 'email_otp' && !loginOtpSent)}
                  className="w-full py-3.5 px-5 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] disabled:opacity-50 text-[#050408] font-extrabold text-sm shadow-sm transition-colors cursor-pointer"
                >
                  {cloudBusy
                    ? 'جاري التحقق والدخول...'
                    : loginMethod === 'staff_code'
                      ? 'الدخول كموظف إلى السحابة'
                      : 'تسجيل الدخول الآمن للسحابة'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleCreateCloudAccount} className="space-y-4">
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-[#0C0A14] text-[#F5D061] text-xs font-extrabold">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4" />
                    <span>الخطوة 1: بيانات إنشاء الحساب بالبريد</span>
                  </span>
                  <span className="text-[11px] text-slate-300">حفظ مشفّر وآمن</span>
                </div>

                <div className="relative">
                  <label className="absolute -top-2.5 right-3.5 bg-white dark:bg-slate-900 px-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                    الاسم الكامل *
                  </label>
                  <div className="flex items-center gap-3 px-3.5 py-3 rounded-2xl border border-slate-300 dark:border-slate-700 focus-within:border-[#D4AF37]">
                    <User className="w-5 h-5 text-slate-500 shrink-0" />
                    <input
                      type="text"
                      required
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="أدخل اسمك الكامل أو اسم المكتب"
                      className="w-full bg-transparent text-sm font-semibold text-slate-900 dark:text-white outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="relative">
                    <label className="absolute -top-2.5 right-3.5 bg-white dark:bg-slate-900 px-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                      البريد الإلكتروني *
                    </label>
                    <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl border border-slate-300 dark:border-slate-700 focus-within:border-[#D4AF37]">
                      <Mail className="w-5 h-5 text-slate-500 shrink-0" />
                      <input
                        type="email"
                        required
                        dir="ltr"
                        value={regEmail}
                        onChange={(e) => {
                          setRegEmail(e.target.value);
                          setRegVerificationToken(null);
                        }}
                        placeholder="example@email.com"
                        className="w-full bg-transparent text-sm font-semibold text-right text-slate-900 dark:text-white outline-none"
                      />
                      <button
                        type="button"
                        disabled={cloudBusy || otpCooldown > 0 || !regEmail.trim()}
                        onClick={() => handleSendEmailOtp(regEmail, 'register')}
                        className="px-2.5 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                      >
                        {otpCooldown > 0 ? `${otpCooldown}ث` : 'إرسال رمز البريد'}
                      </button>
                    </div>
                  </div>

                  {regOtpSent && (
                    <div className="space-y-1.5">
                      {regVerificationToken ? (
                        <div className="flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
                          <span className="inline-flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4" />
                            <span>تم التحقق من البريد الإلكتروني بنجاح</span>
                          </span>
                          <span className="text-[11px]">موثق</span>
                        </div>
                      ) : (
                        <div className="relative">
                          <label className="absolute -top-2.5 right-3.5 bg-white dark:bg-slate-900 px-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                            رمز التحقق من البريد *
                          </label>
                          <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl border border-emerald-400 dark:border-emerald-700 focus-within:border-emerald-500">
                            <KeyRound className="w-5 h-5 text-emerald-600 shrink-0" />
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              required
                              value={regOtpCode}
                              onChange={(e) => {
                                setRegOtpCode(normalizeDigitsInput(e.target.value).replace(/\D/g, ''));
                                setRegVerificationToken(null);
                              }}
                              placeholder="6 أرقام"
                              className="w-full bg-transparent text-sm font-extrabold tracking-[0.25em] text-center text-slate-900 dark:text-white outline-none tabular-nums"
                            />
                            <button
                              type="button"
                              disabled={verifyBusy || regOtpCode.length !== 6}
                              onClick={() =>
                                handleVerifyEmailOtpWithServer(regEmail, regOtpCode, 'register')
                              }
                              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              {verifyBusy ? '...' : 'تحقق'}
                            </button>
                          </div>
                        </div>
                      )}
                      {otpExpirySec > 0 && !regVerificationToken && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 px-1 tabular-nums">
                          ينتهي الرمز خلال: {formatCountdown(otpExpirySec)}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="relative">
                  <label className="absolute -top-2.5 right-3.5 bg-white dark:bg-slate-900 px-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                    رقم الهاتف (اختياري)
                  </label>
                  <div className="flex items-center gap-3 px-3.5 py-3 rounded-2xl border border-slate-300 dark:border-slate-700 focus-within:border-[#D4AF37]">
                    <Phone className="w-5 h-5 text-slate-500 shrink-0" />
                    <input
                      type="tel"
                      dir="ltr"
                      value={regPhone}
                      onChange={(e) => setRegPhone(normalizeDigitsInput(e.target.value))}
                      placeholder="07701234567"
                      className="w-full bg-transparent text-sm font-semibold text-right text-slate-900 dark:text-white outline-none tabular-nums"
                    />
                  </div>
                </div>

                {/* Registration Auth Mode Switch: بكلمة مرور | تحقق عبر رمز فقط */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRegAuthMode('password');
                      setCloudAuthError(null);
                    }}
                    className={`py-2 px-3 rounded-2xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      regAuthMode === 'password'
                        ? 'border-[#D4AF37] bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408]'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>بكلمة مرور</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRegAuthMode('code_only');
                      setCloudAuthError(null);
                    }}
                    className={`py-2 px-3 rounded-2xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      regAuthMode === 'code_only'
                        ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>تحقق عبر رمز فقط</span>
                  </button>
                </div>

                {regAuthMode === 'password' ? (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="relative">
                        <label className="absolute -top-2.5 right-3.5 bg-white dark:bg-slate-900 px-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                          كلمة المرور (12 حرفاً+) *
                        </label>
                        <div className="flex items-center gap-2 px-3.5 py-3 rounded-2xl border border-slate-300 dark:border-slate-700 focus-within:border-[#D4AF37]">
                          <Lock className="w-4 h-4 text-slate-500 shrink-0" />
                          <input
                            type={showRegPassword ? 'text' : 'password'}
                            required
                            minLength={12}
                            value={regPassword}
                            onChange={(e) => setRegPassword(e.target.value)}
                            placeholder="••••••"
                            className="w-full bg-transparent text-sm font-semibold text-slate-900 dark:text-white outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowRegPassword((v) => !v)}
                            className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                            aria-label={showRegPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                          >
                            {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      <div className="relative">
                        <label className="absolute -top-2.5 right-3.5 bg-white dark:bg-slate-900 px-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                          تأكيد كلمة المرور *
                        </label>
                        <div
                          className={`flex items-center gap-2 px-3.5 py-3 rounded-2xl border ${
                            regConfirmPassword.length > 0 && regPassword !== regConfirmPassword
                              ? 'border-red-500'
                              : regConfirmPassword.length >= 6 && regPassword === regConfirmPassword
                                ? 'border-emerald-500'
                                : 'border-slate-300 dark:border-slate-700 focus-within:border-[#D4AF37]'
                          }`}
                        >
                          <ShieldCheck className="w-4 h-4 text-slate-500 shrink-0" />
                          <input
                            type={showRegPassword ? 'text' : 'password'}
                            required
                            minLength={12}
                            value={regConfirmPassword}
                            onChange={(e) => setRegConfirmPassword(e.target.value)}
                            placeholder="أعد كتابة كلمة المرور"
                            className="w-full bg-transparent text-sm font-semibold text-slate-900 dark:text-white outline-none"
                          />
                        </div>
                      </div>
                    </div>

                    {regConfirmPassword.length > 0 && (
                      <div
                        className={`text-[11px] font-bold px-1 ${
                          regPassword === regConfirmPassword
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-500'
                        }`}
                      >
                        {regPassword === regConfirmPassword
                          ? '✓ كلمتا المرور متطابقتان وجاهزتان للحفظ'
                          : '✗ كلمتا المرور غير متطابقتين'}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-xs font-semibold text-emerald-700 dark:text-emerald-300 leading-relaxed flex items-start gap-2">
                    <KeyRound className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      وضع التحقق عبر رمز فقط: لا حاجة لتعيين كلمة مرور؛ يتم التحقق من حسابك وتسجيل الدخول بالرمز المرسل إلى بريدك الإلكتروني.
                    </span>
                  </div>
                )}

                {/* Monthly Cloud Subscription Card (1 Month / 15,000 IQD) — Cash (Code Verification) OR MasterKey */}
                <div className="rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] border border-[#D4AF37]/50 p-4 space-y-3 text-right">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-8 h-8 rounded-xl bg-[#D4AF37]/15 text-[#F5D061] flex items-center justify-center shrink-0">
                        {regPaymentMethod === 'cash' ? (
                          <Banknote className="w-4 h-4" />
                        ) : (
                          <CreditCard className="w-4 h-4" />
                        )}
                      </span>
                      <div>
                        <div className="text-xs font-extrabold text-white">
                          الخطوة 2: دفع وتفعيل الاشتراك (15,000 د.ع)
                        </div>
                        <div className="text-[11px] text-slate-300">
                          اشتراك شهر واحد (30 يوم) · دفع نقدي بالرمز أو بطاقة الماستر كي
                        </div>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-[#D4AF37] text-[#050408] text-[10px] font-extrabold shrink-0">
                      {regPaymentMethod === 'cash' ? 'نقدي بالرمز' : 'ماستر كي'}
                    </span>
                  </div>

                  {/* Payment Method Toggle */}
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setRegPaymentMethod('cash');
                        setCloudAuthError(null);
                      }}
                      className={`py-2 px-3 rounded-xl border text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        regPaymentMethod === 'cash'
                          ? 'border-[#F5D061] bg-[#D4AF37] text-[#050408]'
                          : 'border-white/15 bg-black/25 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <Banknote className="w-3.5 h-3.5" />
                      <span>الدفع النقدي (كاش)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRegPaymentMethod('masterkey');
                        setCloudAuthError(null);
                      }}
                      className={`py-2 px-3 rounded-xl border text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        regPaymentMethod === 'masterkey'
                          ? 'border-[#F5D061] bg-[#D4AF37] text-[#050408]'
                          : 'border-white/15 bg-black/25 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>بطاقة الماستر كي</span>
                    </button>
                  </div>

                  {regPaymentMethod === 'cash' ? (
                    regCashVerificationToken ? (
                      <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-300">
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                            <span>تم التحقق من رمز الدفع النقدي بنجاح</span>
                          </div>
                          <div className="text-[11px] text-slate-200 mt-0.5 tabular-nums">
                            دفع نقدي (كاش) · جاهز لتفعيل 15,000 د.ع
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setRegCashVerificationToken(null)}
                          className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold text-slate-200 shrink-0 cursor-pointer"
                        >
                          تغيير الرمز
                        </button>
                      </div>
                    ) : cashCodeConfigured === false ? (
                      <div className="space-y-2.5 pt-2 border-t border-white/10">
                        <div className="text-[11px] font-bold text-[#F5D061]">
                          إعداد رمز الدفع النقدي لأول مرة (من 4 إلى 24 حرفاً أو رقماً)
                        </div>
                        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-black/35 border border-[#D4AF37]/45 focus-within:border-[#F5D061]">
                          <KeyRound className="w-4 h-4 text-[#F5D061] shrink-0" />
                          <input
                            type="password"
                            value={setupCashCode}
                            onChange={(e) => setSetupCashCode(e.target.value)}
                            placeholder="أدخل رمز اعتماد الدفع النقدي"
                            className="w-full bg-transparent text-xs font-bold text-white placeholder:text-slate-500 outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={setupCashCodeBusy}
                          onClick={() => handleSetupCashCode('register')}
                          className="w-full py-2.5 px-3 rounded-xl bg-[#F5D061]/15 hover:bg-[#F5D061]/25 border border-[#F5D061]/60 text-[#F2C96B] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors cursor-pointer"
                        >
                          <ShieldCheck className="w-4 h-4" />
                          <span>
                            {setupCashCodeBusy
                              ? 'جاري حفظ الرمز...'
                              : 'اعتماد وحفظ رمز الدفع النقدي'}
                          </span>
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2.5 pt-2 border-t border-white/10">
                        <div className="flex items-center justify-between text-[11px] font-bold text-[#F5D061]">
                          <span>التحقق عبر رمز الدفع النقدي فقط</span>
                          <span className="text-slate-400 font-normal">
                            {cashCodeSource === 'env' ? 'رمز الخادم' : 'رمز الإدارة'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-black/35 border border-[#D4AF37]/45 focus-within:border-[#F5D061]">
                          <KeyRound className="w-4 h-4 text-[#F5D061] shrink-0" />
                          <input
                            type="password"
                            value={regCashCode}
                            onChange={(e) => {
                              setRegCashCode(e.target.value);
                              setRegCashVerificationToken(null);
                            }}
                            placeholder="أدخل رمز الدفع النقدي للتحقق"
                            className="w-full bg-transparent text-xs font-bold text-white placeholder:text-slate-500 outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={regCashVerifyBusy}
                          onClick={() => handleVerifyCashCode('register')}
                          className="w-full py-2.5 px-3 rounded-xl bg-[#F5D061]/15 hover:bg-[#F5D061]/25 border border-[#F5D061]/60 text-[#F2C96B] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors cursor-pointer"
                        >
                          <ShieldCheck className="w-4 h-4" />
                          <span>
                            {regCashVerifyBusy
                              ? 'جاري التحقق من الرمز...'
                              : 'التحقق من رمز الدفع النقدي الآن'}
                          </span>
                        </button>
                        <div className="text-[10px] text-slate-400">
                          يتم اعتماد الدفع النقدي بقيمة 15,000 د.ع بعد التحقق من الرمز فقط دون الحاجة لبطاقة.
                        </div>
                      </div>
                    )
                  ) : regCardVerificationToken && regVerifiedMaskedCard ? (
                    <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-300">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>تم التحقق من بطاقة الماستر كي بنجاح</span>
                        </div>
                        <div className="text-[11px] text-slate-200 mt-0.5 tabular-nums">
                          {regVerifiedCardBrand || 'بطاقة الماستر كي'} · {regVerifiedMaskedCard}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setRegCardVerificationToken(null);
                          setRegVerifiedMaskedCard(null);
                          setRegVerifiedCardBrand(null);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold text-slate-200 shrink-0 cursor-pointer"
                      >
                        تغيير البطاقة
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5 pt-2 border-t border-white/10">
                      <div className="flex items-center justify-between text-[11px] font-bold text-[#F5D061]">
                        <span>بيانات بطاقة الماستر كي للتحقق</span>
                        <span className="text-slate-400 font-normal">
                          {detectCardBrandLabel(regMasterKeyCard)}
                        </span>
                      </div>

                      <input
                        type="text"
                        value={regHolderName}
                        onChange={(e) => {
                          setRegHolderName(e.target.value);
                          setRegCardVerificationToken(null);
                        }}
                        placeholder="اسم حامل البطاقة الكامل"
                        className="w-full px-3 py-2 rounded-xl bg-black/35 border border-[#D4AF37]/45 text-xs font-bold text-white placeholder:text-slate-500 outline-none focus:border-[#F5D061]"
                      />

                      <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-black/35 border border-[#D4AF37]/45 focus-within:border-[#F5D061]">
                        <CreditCard className="w-4 h-4 text-[#F5D061] shrink-0" />
                        <input
                          type="text"
                          inputMode="numeric"
                          dir="ltr"
                          value={regMasterKeyCard}
                          onChange={(e) => {
                            setRegMasterKeyCard(formatMasterKeyInput(e.target.value));
                            setRegCardVerificationToken(null);
                          }}
                          placeholder="XXXX XXXX XXXX XXXX"
                          className="w-full bg-transparent text-xs font-extrabold tracking-wider text-white placeholder:text-slate-500 outline-none tabular-nums"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          dir="ltr"
                          maxLength={5}
                          value={regCardExpiry}
                          onChange={(e) => {
                            setRegCardExpiry(formatCardExpiryInput(e.target.value));
                            setRegCardVerificationToken(null);
                          }}
                          placeholder="الانتهاء MM/YY"
                          className="w-full px-3 py-2 rounded-xl bg-black/35 border border-[#D4AF37]/45 text-xs font-bold text-center text-white placeholder:text-slate-500 outline-none tabular-nums focus:border-[#F5D061]"
                        />
                        <input
                          type="password"
                          inputMode="numeric"
                          dir="ltr"
                          maxLength={4}
                          value={regCardCvv}
                          onChange={(e) => {
                            setRegCardCvv(normalizeDigitsInput(e.target.value).replace(/\D/g, ''));
                            setRegCardVerificationToken(null);
                          }}
                          placeholder="رمز الأمان CVV"
                          className="w-full px-3 py-2 rounded-xl bg-black/35 border border-[#D4AF37]/45 text-xs font-bold text-center text-white placeholder:text-slate-500 outline-none tabular-nums focus:border-[#F5D061]"
                        />
                      </div>

                      <button
                        type="button"
                        disabled={regCardVerifyBusy}
                        onClick={() => handleVerifyMasterKeyCard('register')}
                        className="w-full py-2.5 px-3 rounded-xl bg-[#F5D061]/15 hover:bg-[#F5D061]/25 border border-[#F5D061]/60 text-[#F2C96B] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        <span>
                          {regCardVerifyBusy
                            ? 'جاري فحص وتوثيق البطاقة...'
                            : 'التحقق من بطاقة الماستر كي الآن'}
                        </span>
                      </button>

                      <div className="text-[10px] text-slate-400">
                        يتم التحقق الأمني من رقم البطاقة وتاريخ الصلاحية ولا يتم حفظ الرقم الكامل أو رمز CVV إطلاقاً.
                      </div>
                    </div>
                  )}

                  <label className="flex items-center gap-2 pt-2 border-t border-white/10 text-[11px] font-medium text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={regRecordExpense}
                      onChange={(e) => setRegRecordExpense(e.target.checked)}
                      className="rounded border-slate-500 text-[#D4AF37]"
                    />
                    <span>تسجيل مبلغ الاشتراك (15,000 د.ع) كمصروف في السندات</span>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={
                    cloudBusy ||
                    (regPaymentMethod === 'cash'
                      ? !regCashVerificationToken
                      : !regCardVerificationToken) ||
                    (regAuthMode === 'code_only' &&
                      !regVerificationToken &&
                      regOtpCode.trim().length !== 6)
                  }
                  className="w-full py-3.5 px-5 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] disabled:opacity-45 text-[#050408] font-extrabold text-sm shadow-sm transition-colors cursor-pointer"
                >
                  {cloudBusy
                    ? 'جاري حفظ الحساب وتفعيل الاشتراك...'
                    : regPaymentMethod === 'cash'
                      ? regCashVerificationToken
                        ? 'إنشاء وحفظ الحساب وتفعيل الاشتراك نقداً (15,000 د.ع)'
                        : 'تحقق من رمز الدفع النقدي أعلاه لإكمال التسجيل'
                      : regCardVerificationToken
                        ? 'إنشاء وحفظ الحساب وتفعيل الاشتراك بالماستر كي (15,000 د.ع)'
                        : 'تحقق من بطاقة الماستر كي أعلاه لإكمال التسجيل'}
                </button>
              </form>
            )}

            {emailConfigured === false && (
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed space-y-1.5">
                <div className="font-bold text-slate-800 dark:text-slate-200">
                  ملاحظة إرسال رموز التحقق البريدية (OTP):
                </div>
                <div>
                  لتفعيل الإرسال التلقائي لرموز البريد أضف في الأسرار (Secrets) أحد الخيارين:
                </div>
                <div>
                  1) مفتاح{' '}
                  <code className="font-mono text-slate-800 dark:text-slate-200">
                    RESEND_API_KEY
                  </code>{' '}
                  فقط (الأسهل والأسرع).
                </div>
                <div>
                  2) أو بريد Gmail وكلمة مرور التطبيقات في{' '}
                  <code className="font-mono text-slate-800 dark:text-slate-200">SMTP_USER</code>{' '}
                  و{' '}
                  <code className="font-mono text-slate-800 dark:text-slate-200">SMTP_PASS</code>{' '}
                  (يُضبط خادم Gmail تلقائياً).
                </div>
                <div className="text-slate-500">
                  * تسجيل الدخول بكلمة المرور أو حساب Google أو كود الموظف تعمل مباشرة بدون الحاجة لإعداد رموز OTP.
                </div>
              </div>
            )}
          </div>
        )}

        {/* Signed-in Cloud Screen */}
        {section === 'cloud' && cloudAccount && cloudSubView === 'main' && (
          <div key="sec-cloud-main" className="space-y-5">
            {/* Top Profile Card */}
            <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-12 h-12 rounded-full bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border-2 border-[#D4AF37]/60 font-extrabold text-xl flex items-center justify-center shrink-0">
                    {cloudAccount.fullName.trim().charAt(0) || 'ح'}
                  </div>
                  <div className="min-w-0 text-right">
                    <div className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                      {cloudAccount.fullName}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5 tabular-nums" dir="ltr">
                      {cloudAccount.email || cloudAccount.phone}
                    </div>
                  </div>
                </div>

                {cloudAccount.emailVerified ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold shrink-0">
                    <Mail className="w-3.5 h-3.5" />
                    <span>موثق بالبريد</span>
                  </span>
                ) : (
                  cloudAccount.email && (
                    <button
                      type="button"
                      disabled={cloudBusy || otpCooldown > 0}
                      onClick={() => handleSendEmailOtp(cloudAccount.email || '', 'verify')}
                      className="px-2.5 py-1 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold shrink-0 cursor-pointer"
                    >
                      {otpCooldown > 0 ? `انتظر ${otpCooldown}ث` : 'توثيق البريد'}
                    </button>
                  )
                )}
              </div>

              {cloudAccount.staffContext && (
                <div className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-amber-800 dark:text-amber-300">
                    وضع الموظف: {cloudAccount.staffContext.sellerName} ({cloudAccount.staffContext.roleTitle})
                  </span>
                  <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    مزامنة لحظية نشطة
                  </span>
                </div>
              )}

              {cloudAuthError && (
                <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-xs font-bold text-red-600 dark:text-red-300">
                  {cloudAuthError}
                </div>
              )}

              {cloudAuthNotice && (
                <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                  {cloudAuthNotice}
                </div>
              )}

              {verifyEmailSent && !cloudAccount.emailVerified && (
                <form
                  onSubmit={handleVerifyLoggedAccountEmail}
                  className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required={!verifyEmailToken}
                      value={verifyEmailCode}
                      onChange={(e) => {
                        setVerifyEmailCode(normalizeDigitsInput(e.target.value).replace(/\D/g, ''));
                        setVerifyEmailToken(null);
                      }}
                      placeholder="أدخل رمز البريد (6 أرقام)"
                      className="flex-1 px-3 py-2 text-xs font-bold bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl tabular-nums"
                    />
                    <button
                      type="submit"
                      disabled={cloudBusy}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                    >
                      تأكيد
                    </button>
                  </div>
                  {otpExpirySec > 0 && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      صلاحية رمز التحقق: {formatCountdown(otpExpirySec)}
                    </div>
                  )}
                </form>
              )}
            </div>

            {/* Direct Google Account Linking Card inside Signed-In Cloud */}
            <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                    <svg className="w-4 h-4" viewBox="0 0 48 48" aria-hidden="true">
                      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                    </svg>
                  </div>
                  <div className="min-w-0 text-right">
                    <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                      ربط حساب Google بالسحابة
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate" dir="ltr">
                      {cloudAccount.googleLinked
                        ? cloudAccount.googleEmail || cloudAccount.email
                        : 'اطلب موافقة Google لاعتماد البريد الإلكتروني وربطه بحسابك'}
                    </div>
                  </div>
                </div>
                {cloudAccount.googleLinked ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold shrink-0">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>مرتبط</span>
                  </span>
                ) : null}
              </div>

              {cloudAccount.googleLinked ? (
                <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-emerald-700 dark:text-emerald-300 font-bold">
                      تمت موافقة Google وتأكيد البريد الإلكتروني لهذه السحابة المستقلة.
                    </span>
                    <button
                      type="button"
                      disabled={googleBusy}
                      onClick={handleUnlinkGoogleAccount}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-red-50 dark:hover:bg-red-950/40 text-slate-600 hover:text-red-600 font-bold shrink-0 cursor-pointer"
                    >
                      فك الربط
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('gmail')}
                    className="w-full py-2 px-3 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-700 dark:text-red-300 font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Mail className="w-4 h-4" />
                    <span>فتح صندوق وإرسال بريد Gmail المباشر</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={googleBusy || !hasActiveCloudSession}
                    onClick={() => handleGoogleCloudConsent('link')}
                    className="w-full py-2.5 px-3 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-800 dark:text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <span>
                      {googleBusy
                        ? 'جاري طلب موافقة Google...'
                        : 'Sign in with Google — ربط وطلب موافقة Google على البريد'}
                    </span>
                  </button>
                  {(googlePopupBlocked || isEmbeddedIframe) && (
                    <a
                      href={typeof window !== 'undefined' ? window.location.href : '/'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full py-2 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-800 dark:text-amber-300 text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      <span>فتح التطبيق في متصفح مباشر لتجنب حظر النوافذ المنبثقة</span>
                    </a>
                  )}
                </div>
              )}
            </div>

            {/* Section: خادم التحقق والمزامنة السحابية */}
            <div className="space-y-2.5">
              <h2 className="text-[13px] font-medium text-slate-500 dark:text-slate-400 px-2">
                خادم التحقق والمزامنة السحابية
              </h2>
              <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-2">
                    <Mail className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>خادم تحقق البريد الإلكتروني</span>
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      emailConfigured
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {emailConfigured
                      ? `متصل (${emailProvider ? EMAIL_PROVIDER_LABELS[emailProvider] : 'جاهز'})`
                      : 'غير مربوط'}
                  </span>
                </div>
                {emailConfigured && emailFromAddress && (
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>عنوان الإرسال</span>
                    <span className="font-mono text-emerald-600 dark:text-emerald-400" dir="ltr">
                      {emailFromAddress}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span className="font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-2">
                    <CloudUpload className="w-4 h-4 text-[#9A7214] dark:text-[#F5D061]" />
                    <span>آخر نسخة سحابية</span>
                  </span>
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                    {lastSyncedAt
                      ? formatDateAr(lastSyncedAt.slice(0, 10))
                      : hasCloudSnapshot
                        ? 'متوفرة على الخادم'
                        : 'لم تُرفع نسخة بعد'}
                  </span>
                </div>

                {(firestoreSummary || auth.currentUser?.emailVerified) && (
                  <div className="flex items-center justify-between gap-2 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span className="font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span>سجل Google Cloud</span>
                    </span>
                    <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300 tabular-nums">
                      {firestoreSummary
                        ? `متزامن (${firestoreSummary.invoicesCount} فاتورة · ${firestoreSummary.partiesCount} حساب)`
                        : 'متصل وجاهز للمزامنة'}
                    </span>
                  </div>
                )}

                {hasActiveCloudSession ? (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      disabled={syncBusy}
                      onClick={handleCloudSyncPush}
                      className="py-2.5 px-3 rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] disabled:opacity-50 text-[#050408] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${syncBusy ? 'animate-spin' : ''}`} />
                      <span>مزامنة للسحابة</span>
                    </button>
                    <button
                      type="button"
                      disabled={syncBusy || !hasCloudSnapshot}
                      onClick={handleCloudSyncPull}
                      className="py-2.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>استعادة السحابة</span>
                    </button>
                  </div>
                ) : (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px] text-amber-700 dark:text-amber-300">
                    <span>يرجى إعادة تسجيل الدخول لتنشيط جلسة المزامنة الآمنة.</span>
                    <button
                      type="button"
                      onClick={handleSignOutCloud}
                      className="px-2.5 py-1 rounded-lg bg-amber-500/15 font-bold whitespace-nowrap cursor-pointer"
                    >
                      تسجيل الدخول
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Section: الاشتراك */}
            <div className="space-y-2.5">
              <h2 className="text-[13px] font-medium text-slate-500 dark:text-slate-400 px-2">
                الاشتراك الشهري في السحابة
              </h2>

              <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                      isSubscriptionCancelled
                        ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300'
                        : isSubscriptionActive
                          ? 'bg-[#E8F7ED] dark:bg-emerald-950/50 text-[#15803D] dark:text-emerald-300'
                          : 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300'
                    }`}
                  >
                    {isSubscriptionCancelled ? (
                      <RotateCcw className="w-3.5 h-3.5" />
                    ) : isSubscriptionActive ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isSubscriptionCancelled
                        ? 'ملغي · تم الاسترداد'
                        : isSubscriptionActive
                          ? 'نشط'
                          : 'منتهي الصلاحية'}
                    </span>
                  </span>

                  <span className="px-3 py-1 rounded-full bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/40 text-xs font-extrabold tabular-nums">
                    15,000 د.ع / شهر واحد
                  </span>
                </div>

                <div className="space-y-1">
                  <div className="text-xs font-bold text-slate-800 dark:text-white">
                    {cloudAccount.subscriptionPlanName || 'اشتراك السحابة الشهري (شهر واحد)'}
                  </div>
                  <p
                    className={`text-xs sm:text-sm font-medium leading-relaxed ${
                      isSubscriptionCancelled
                        ? 'text-amber-700 dark:text-amber-400'
                        : isSubscriptionActive
                          ? 'text-[#15803D] dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {isSubscriptionCancelled
                      ? cloudAccount.lastRefundMethod === 'cash'
                        ? 'تم إلغاء الاشتراك واسترداد مبلغه نقداً. يمكنك إعادة التفعيل في أي وقت.'
                        : 'تم إلغاء الاشتراك واسترداد مبلغه إلى بطاقة الماستر كي. يمكنك إعادة التفعيل في أي وقت.'
                      : isSubscriptionActive
                        ? 'اشتراكك الشهري مفعّل ويعمل بشكل كامل. كل ميزات السحابة وVIP متاحة.'
                        : 'انتهت مدة الاشتراك الشهري. يرجى التجديد لمدة شهر واحد (15,000 د.ع) لاستمرار المزامنة.'}
                  </p>
                </div>

                {isSubscriptionCancelled && cloudAccount.lastRefundRef && (
                  <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800/60 space-y-1 text-xs">
                    <div className="flex items-center justify-between font-extrabold text-emerald-700 dark:text-emerald-300">
                      <span className="inline-flex items-center gap-1.5">
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>إيصال استرداد المبلغ</span>
                      </span>
                      <span className="tabular-nums">
                        {formatMoney(
                          cloudAccount.lastRefundAmountIQD ?? 15000,
                          'IQD',
                          state.settings.usdToIqdRate
                        )}
                      </span>
                    </div>
                    <div className="text-[11px] text-emerald-700/85 dark:text-emerald-300/85 tabular-nums">
                      المرجع: {cloudAccount.lastRefundRef} ·{' '}
                      {cloudAccount.lastRefundMethod === 'cash'
                        ? 'استرداد نقدي (كاش)'
                        : `بطاقة الماستر كي${
                            cloudAccount.lastRefundCardLast4
                              ? ` •••• ${cloudAccount.lastRefundCardLast4}`
                              : ''
                          }`}
                      {cloudAccount.cancelledAt ? ` · ${formatDateAr(cloudAccount.cancelledAt)}` : ''}
                    </div>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                    <Calendar className="w-4 h-4 text-slate-400" />
                    <span>
                      {isSubscriptionCancelled && cloudAccount.cancelledAt
                        ? `تاريخ الإلغاء: ${cloudAccount.cancelledAt.replace(/-/g, '/')}`
                        : `ينتهي في ${cloudAccount.expiresAt.replace(/-/g, '/')}`}
                    </span>
                  </span>
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-bold tabular-nums ${
                      isSubscriptionCancelled
                        ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300'
                        : isSubscriptionActive
                          ? 'bg-[#E8F7ED] dark:bg-emerald-950/50 text-[#15803D] dark:text-emerald-300'
                          : 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300'
                    }`}
                  >
                    {isSubscriptionCancelled
                      ? 'مسترد'
                      : isSubscriptionActive
                        ? `${daysRemaining} يوم متبقي`
                        : 'منتهي'}
                  </span>
                </div>

                {/* Action Buttons: Renew + Cancel & Refund + History */}
                {!renewConfirmOpen && !cancelConfirmOpen ? (
                  <div className="pt-2 space-y-2">
                    <div className="flex flex-col sm:flex-row gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCancelConfirmOpen(false);
                          setRenewConfirmOpen(true);
                        }}
                        className="flex-1 py-2.5 px-4 rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold inline-flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
                      >
                        <Banknote className="w-4 h-4" />
                        <span>
                          {isSubscriptionCancelled
                            ? 'إعادة تفعيل الاشتراك (15,000 د.ع)'
                            : 'تجديد الاشتراك — شهر واحد (15,000 د.ع)'}
                        </span>
                      </button>

                      {Array.isArray(cloudAccount.subscriptionHistory) &&
                        cloudAccount.subscriptionHistory.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setShowSubHistory((v) => !v)}
                            className="py-2.5 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <History className="w-3.5 h-3.5" />
                            <span>السجل ({cloudAccount.subscriptionHistory.length})</span>
                          </button>
                        )}
                    </div>

                    {isSubscriptionActive && (
                      <button
                        type="button"
                        onClick={() => {
                          setRenewConfirmOpen(false);
                          setCancelConfirmOpen(true);
                        }}
                        className="w-full py-2.5 px-4 rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50/70 hover:bg-red-100/80 dark:bg-red-950/30 dark:hover:bg-red-950/50 text-red-700 dark:text-red-300 text-xs font-extrabold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-4 h-4" />
                        <span>إلغاء الاشتراك واسترداد المبلغ (15,000 د.ع)</span>
                      </button>
                    )}
                  </div>
                ) : null}

                {/* Cancel & Refund Confirmation Panel */}
                {cancelConfirmOpen && isSubscriptionActive && (
                  <div className="p-3.5 rounded-2xl bg-red-50/90 dark:bg-red-950/40 border border-red-200 dark:border-red-900/70 space-y-3 text-right">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-extrabold text-red-700 dark:text-red-300 inline-flex items-center gap-1.5">
                        <RotateCcw className="w-4 h-4" />
                        <span>إلغاء الاشتراك واسترداد المبلغ</span>
                      </span>
                      <span className="font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                        استرداد {formatMoney(cloudAccount.subscriptionPriceIQD ?? 15000, 'IQD', state.settings.usdToIqdRate)}
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                      سيتم إيقاف الاشتراك الحالي فوراً وإرجاع مبلغ{' '}
                      <strong className="text-slate-900 dark:text-white">15,000 د.ع</strong>{' '}
                      {cloudAccount.subscriptionHistory?.[0]?.paymentMethod === 'cash'
                        ? 'نقداً إلى الصندوق'
                        : 'إلى بطاقة الماستر كي المسجلة'}{' '}
                      مع بقاء فواتيرك ومخزونك محفوظة محلياً.
                    </p>

                    <input
                      type="text"
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      placeholder="سبب الإلغاء (اختياري)"
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/60 text-xs font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 outline-none focus:border-red-400"
                    />

                    <label className="flex items-center gap-2 text-[11px] font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cancelRecordRefundVoucher}
                        onChange={(e) => setCancelRecordRefundVoucher(e.target.checked)}
                        className="rounded border-red-300 text-red-600"
                      />
                      <span>تسجيل 15,000 د.ع كمبلغ مسترد في السندات</span>
                    </label>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={cancelBusy}
                        onClick={handleCancelAndRefundSubscription}
                        className="flex-1 py-2.5 px-3 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>
                          {cancelBusy ? 'جاري الإلغاء والاسترداد...' : 'تأكيد الإلغاء واسترداد 15,000 د.ع'}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={cancelBusy}
                        onClick={() => setCancelConfirmOpen(false)}
                        className="py-2.5 px-3 rounded-xl bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer"
                      >
                        تراجع
                      </button>
                    </div>
                  </div>
                )}

                {/* Renew / Activate 1-Month Subscription (Cash Code OR MasterKey) */}
                {renewConfirmOpen && (
                  <div className="p-3.5 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] border border-[#D4AF37]/45 space-y-3 text-right">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-extrabold text-white">
                        تجديد اشتراك شهر واحد (نقدي / ماستر كي)
                      </span>
                      <span className="font-extrabold text-[#F5D061] tabular-nums">
                        15,000 د.ع
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      اختر الدفع النقدي بالتحقق عبر الرمز فقط أو بطاقة الماستر كي لتمديد الاشتراك 30 يوماً.
                    </p>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setRenewPaymentMethod('cash');
                          setCloudAuthError(null);
                        }}
                        className={`py-2 px-3 rounded-xl border text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                          renewPaymentMethod === 'cash'
                            ? 'border-[#F5D061] bg-[#D4AF37] text-[#050408]'
                            : 'border-white/15 bg-black/25 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        <Banknote className="w-3.5 h-3.5" />
                        <span>الدفع النقدي (كاش)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenewPaymentMethod('masterkey');
                          setCloudAuthError(null);
                        }}
                        className={`py-2 px-3 rounded-xl border text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                          renewPaymentMethod === 'masterkey'
                            ? 'border-[#F5D061] bg-[#D4AF37] text-[#050408]'
                            : 'border-white/15 bg-black/25 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        <span>بطاقة الماستر كي</span>
                      </button>
                    </div>

                    {renewPaymentMethod === 'cash' ? (
                      renewCashVerificationToken ? (
                        <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-300">
                              <CheckCircle2 className="w-4 h-4 shrink-0" />
                              <span>تم التحقق من رمز الدفع النقدي</span>
                            </div>
                            <div className="text-[11px] text-slate-200 mt-0.5 tabular-nums">
                              دفع نقدي (كاش) · جاهز لتجديد 15,000 د.ع
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setRenewCashVerificationToken(null)}
                            className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold text-slate-200 shrink-0 cursor-pointer"
                          >
                            تغيير
                          </button>
                        </div>
                      ) : cashCodeConfigured === false ? (
                        <div className="space-y-2 pt-1">
                          <div className="text-[11px] font-bold text-[#F5D061]">
                            إعداد رمز الدفع النقدي لأول مرة (4-24 حرفاً أو رقماً)
                          </div>
                          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-black/35 border border-[#D4AF37]/50">
                            <KeyRound className="w-4 h-4 text-[#F5D061] shrink-0" />
                            <input
                              type="password"
                              value={setupCashCode}
                              onChange={(e) => setSetupCashCode(e.target.value)}
                              placeholder="أدخل رمز اعتماد الدفع النقدي"
                              className="w-full bg-transparent text-xs font-bold text-white placeholder:text-slate-500 outline-none"
                            />
                          </div>
                          <button
                            type="button"
                            disabled={setupCashCodeBusy}
                            onClick={() => handleSetupCashCode('renewal')}
                            className="w-full py-2 px-3 rounded-xl bg-[#F5D061]/15 hover:bg-[#F5D061]/25 border border-[#F5D061]/60 text-[#F2C96B] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                          >
                            <ShieldCheck className="w-4 h-4" />
                            <span>
                              {setupCashCodeBusy
                                ? 'جاري حفظ الرمز...'
                                : 'اعتماد وحفظ رمز الدفع النقدي'}
                            </span>
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2 pt-1">
                          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-black/35 border border-[#D4AF37]/50">
                            <KeyRound className="w-4 h-4 text-[#F5D061] shrink-0" />
                            <input
                              type="password"
                              value={renewCashCode}
                              onChange={(e) => {
                                setRenewCashCode(e.target.value);
                                setRenewCashVerificationToken(null);
                              }}
                              placeholder="أدخل رمز الدفع النقدي للتحقق"
                              className="w-full bg-transparent text-xs font-bold text-white placeholder:text-slate-500 outline-none"
                            />
                          </div>
                          <button
                            type="button"
                            disabled={renewCashVerifyBusy}
                            onClick={() => handleVerifyCashCode('renewal')}
                            className="w-full py-2 px-3 rounded-xl bg-[#F5D061]/15 hover:bg-[#F5D061]/25 border border-[#F5D061]/60 text-[#F2C96B] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                          >
                            <ShieldCheck className="w-4 h-4" />
                            <span>
                              {renewCashVerifyBusy
                                ? 'جاري التحقق من الرمز...'
                                : 'التحقق من رمز الدفع النقدي الآن'}
                            </span>
                          </button>
                        </div>
                      )
                    ) : renewCardVerificationToken && renewVerifiedMaskedCard ? (
                      <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-300">
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                            <span>تم التحقق من بطاقة الماستر كي</span>
                          </div>
                          <div className="text-[11px] text-slate-200 mt-0.5 tabular-nums">
                            {renewVerifiedCardBrand || 'الماستر كي'} · {renewVerifiedMaskedCard}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setRenewCardVerificationToken(null);
                            setRenewVerifiedMaskedCard(null);
                            setRenewVerifiedCardBrand(null);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold text-slate-200 shrink-0 cursor-pointer"
                        >
                          تغيير
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2 pt-1">
                        <input
                          type="text"
                          value={renewHolderName}
                          onChange={(e) => {
                            setRenewHolderName(e.target.value);
                            setRenewCardVerificationToken(null);
                          }}
                          placeholder="اسم حامل بطاقة الماستر كي"
                          className="w-full px-3 py-2 rounded-xl bg-black/35 border border-[#D4AF37]/45 text-xs font-bold text-white placeholder:text-slate-500 outline-none focus:border-[#F5D061]"
                        />

                        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-black/35 border border-[#D4AF37]/50">
                          <CreditCard className="w-4 h-4 text-[#F5D061] shrink-0" />
                          <input
                            type="text"
                            inputMode="numeric"
                            dir="ltr"
                            value={renewMasterKeyCard}
                            onChange={(e) => {
                              setRenewMasterKeyCard(formatMasterKeyInput(e.target.value));
                              setRenewCardVerificationToken(null);
                            }}
                            placeholder="XXXX XXXX XXXX XXXX"
                            className="w-full bg-transparent text-xs font-extrabold tracking-wider text-white placeholder:text-slate-500 outline-none tabular-nums"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            inputMode="numeric"
                            dir="ltr"
                            maxLength={5}
                            value={renewCardExpiry}
                            onChange={(e) => {
                              setRenewCardExpiry(formatCardExpiryInput(e.target.value));
                              setRenewCardVerificationToken(null);
                            }}
                            placeholder="الانتهاء MM/YY"
                            className="w-full px-3 py-2 rounded-xl bg-black/35 border border-[#D4AF37]/45 text-xs font-bold text-center text-white placeholder:text-slate-500 outline-none tabular-nums focus:border-[#F5D061]"
                          />
                          <input
                            type="password"
                            inputMode="numeric"
                            dir="ltr"
                            maxLength={4}
                            value={renewCardCvv}
                            onChange={(e) => {
                              setRenewCardCvv(
                                normalizeDigitsInput(e.target.value).replace(/\D/g, '')
                              );
                              setRenewCardVerificationToken(null);
                            }}
                            placeholder="CVV"
                            className="w-full px-3 py-2 rounded-xl bg-black/35 border border-[#D4AF37]/45 text-xs font-bold text-center text-white placeholder:text-slate-500 outline-none tabular-nums focus:border-[#F5D061]"
                          />
                        </div>

                        <button
                          type="button"
                          disabled={renewCardVerifyBusy}
                          onClick={() => handleVerifyMasterKeyCard('renewal')}
                          className="w-full py-2 px-3 rounded-xl bg-[#F5D061]/15 hover:bg-[#F5D061]/25 border border-[#F5D061]/60 text-[#F2C96B] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                        >
                          <ShieldCheck className="w-4 h-4" />
                          <span>
                            {renewCardVerifyBusy
                              ? 'جاري التحقق من البطاقة...'
                              : 'التحقق من بطاقة الماستر كي الآن'}
                          </span>
                        </button>
                      </div>
                    )}

                    <label className="flex items-center gap-2 text-[11px] text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={renewRecordExpense}
                        onChange={(e) => setRenewRecordExpense(e.target.checked)}
                        className="rounded border-slate-500 text-[#D4AF37]"
                      />
                      <span>تسجيل 15,000 د.ع كمصروف تشغيلي في السندات</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={
                          renewBusy ||
                          (renewPaymentMethod === 'cash'
                            ? !renewCashVerificationToken
                            : !renewCardVerificationToken)
                        }
                        onClick={handleRenewCloudSubscription}
                        className="flex-1 py-2.5 px-3 rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] disabled:opacity-45 text-[#050408] text-xs font-extrabold cursor-pointer"
                      >
                        {renewBusy
                          ? 'جاري الدفع والتجديد...'
                          : renewPaymentMethod === 'cash'
                            ? renewCashVerificationToken
                              ? 'دفع نقدي وتجديد (15,000 د.ع)'
                              : 'تحقق من رمز الدفع أولاً'
                            : renewCardVerificationToken
                              ? 'دفع بالماستر كي وتجديد (15,000 د.ع)'
                              : 'تحقق من البطاقة أولاً'}
                      </button>
                      <button
                        type="button"
                        disabled={renewBusy}
                        onClick={() => setRenewConfirmOpen(false)}
                        className="py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 text-xs font-bold cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  </div>
                )}

                {showSubHistory &&
                  Array.isArray(cloudAccount.subscriptionHistory) &&
                  cloudAccount.subscriptionHistory.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                      <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        سجل الاشتراكات والتجديد والاسترداد
                      </div>
                      <div className="space-y-1.5">
                        {cloudAccount.subscriptionHistory.map((item) => {
                          const isRefund = item.type === 'cancellation_refund';
                          return (
                            <div
                              key={item.id}
                              className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                                isRefund
                                  ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60'
                                  : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200/70 dark:border-slate-800'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="font-bold text-slate-800 dark:text-white truncate">
                                  {item.planName}
                                </div>
                                <div className="text-[11px] text-slate-500 tabular-nums">
                                  {isRefund
                                    ? `أُلغي في ${formatDateAr(item.cancelledAt || item.activatedAt)}${
                                        item.cancelReason ? ` · ${item.cancelReason}` : ''
                                      }`
                                    : `من ${formatDateAr(item.activatedAt)} إلى ${formatDateAr(item.expiresAt)}`}
                                </div>
                                {(item.paymentMethod || item.refundMethod || item.paymentRef || item.refundRef) && (
                                  <div
                                    className={`text-[10px] font-semibold mt-0.5 tabular-nums ${
                                      isRefund
                                        ? 'text-emerald-700 dark:text-emerald-300'
                                        : 'text-[#9A7214] dark:text-[#F5D061]'
                                    }`}
                                  >
                                    {item.cardBrand ||
                                      (item.paymentMethod === 'cash' || item.refundMethod === 'cash'
                                        ? 'دفع نقدي (كاش)'
                                        : 'ماستر كي')}
                                    {item.cardLast4 ? ` •••• ${item.cardLast4}` : ''}
                                    {item.refundRef || item.paymentRef
                                      ? ` · ${item.refundRef || item.paymentRef}`
                                      : ''}
                                  </div>
                                )}
                              </div>
                              <span
                                className={`font-extrabold tabular-nums shrink-0 ${
                                  isRefund
                                    ? 'text-emerald-700 dark:text-emerald-300'
                                    : 'text-[#9A7214] dark:text-[#F5D061]'
                                }`}
                              >
                                {isRefund ? '+' : ''}
                                {formatMoney(item.refundAmountIQD ?? item.amountIQD, 'IQD', 1500)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
              </div>

              {/* Devices & Sellers Counts Card */}
              <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                <div className="flex items-center justify-between px-4 py-3.5">
                  <span className="flex items-center gap-3.5">
                    <span className="w-10 h-10 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                      <Smartphone className="w-5 h-5" />
                    </span>
                    <span className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                      الأجهزة
                    </span>
                  </span>
                  <span className="text-sm font-medium text-slate-500 dark:text-slate-400 tabular-nums" dir="ltr">
                    {cloudAccount.devices.length} / 3
                  </span>
                </div>

                <div className="flex items-center justify-between px-4 py-3.5">
                  <span className="flex items-center gap-3.5">
                    <span className="w-10 h-10 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                      <Users className="w-5 h-5" />
                    </span>
                    <span className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                      البائعون
                    </span>
                  </span>
                  <span className="text-sm font-medium text-slate-500 dark:text-slate-400 tabular-nums" dir="ltr">
                    {state.settings.sellers.filter((s) => !s.isAdmin && s.active).length} / 2
                  </span>
                </div>
              </div>
            </div>

            {/* Section: مزايا الاشتراك (صيانة في الأعلى داخل حقل VIP + القوالب + عملاء VIP + دفتر 60 ورقة) */}
            <div className="space-y-2.5">
              <h2 className="text-[13px] font-medium text-slate-500 dark:text-slate-400 px-2">
                مزايا الاشتراك (VIP والقوالب والدفاتر)
              </h2>

              <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-[#D4AF37]/35 shadow-[0_2px_10px_rgba(15,23,42,0.03)] overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                {/* Top VIP Maintenance Panel inside VIP Section ("أعلاه صيانة داخل حقل VIP") */}
                <div className="bg-amber-50/70 dark:bg-amber-950/25 px-4 py-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-10 h-10 rounded-2xl bg-[#0C0A14] text-[#F5D061] border border-[#D4AF37]/50 flex items-center justify-center shrink-0">
                        <Wrench className="w-5 h-5" />
                      </span>
                      <div className="min-w-0 text-right">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                            صيانة حقل VIP
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                              state.settings.vipMaintenanceMode
                                ? 'bg-amber-500 text-[#050408]'
                                : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            }`}
                          >
                            {state.settings.vipMaintenanceMode ? 'قيد الصيانة' : 'يعمل بكفاءة'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                          {state.settings.vipMaintenanceMode
                            ? state.settings.vipMaintenanceMessage ||
                              'يجري حالياً صيانة وتحديث خدمات حقل VIP.'
                            : 'تفعيل تنبيه الصيانة وفحص وصيانة عملاء ودفاتر VIP'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setVipMaintenancePanelOpen((v) => !v)}
                      className="px-3 py-1.5 rounded-xl bg-[#0C0A14] text-[#F5D061] border border-[#D4AF37]/45 text-[11px] font-extrabold shrink-0 cursor-pointer"
                    >
                      {vipMaintenancePanelOpen ? 'إغلاق' : 'إدارة الصيانة'}
                    </button>
                  </div>

                  {vipMaintenancePanelOpen && (
                    <div className="pt-2.5 border-t border-amber-200/80 dark:border-amber-800/40 space-y-2.5">
                      <label className="flex items-center justify-between gap-2 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                        <span>تفعيل وضع الصيانة في حقل VIP</span>
                        <input
                          type="checkbox"
                          checked={Boolean(state.settings.vipMaintenanceMode)}
                          onChange={(e) => {
                            const next = e.target.checked;
                            onUpdateSettings({
                              vipMaintenanceMode: next,
                              vipMaintenanceMessage: vipMaintenanceDraftMsg.trim(),
                            });
                            showToast(
                              next
                                ? 'تم تفعيل تنبيه الصيانة أعلى حقل VIP.'
                                : 'تم إيقاف وضع الصيانة وعاد حقل VIP للعمل الطبيعي.'
                            );
                          }}
                          className="rounded border-amber-400 text-[#D4AF37]"
                        />
                      </label>

                      <input
                        type="text"
                        value={vipMaintenanceDraftMsg}
                        onChange={(e) => setVipMaintenanceDraftMsg(e.target.value)}
                        placeholder="رسالة الصيانة الظاهرة داخل حقل VIP..."
                        className="w-full px-3 py-2 text-xs font-semibold bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/60 rounded-xl outline-none focus:border-[#D4AF37]"
                      />

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleRunVipMaintenance}
                          className="flex-1 py-2 px-3 rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Wrench className="w-3.5 h-3.5" />
                          <span>فحص وصيانة قسم VIP وحفظ الرسالة</span>
                        </button>
                      </div>

                      {vipRepairSummary && (
                        <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                          ✓ {vipRepairSummary}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setCloudSubView('templates')}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3.5 min-w-0">
                    <span className="w-10 h-10 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/45 flex items-center justify-center shrink-0">
                      <Sparkles className="w-5 h-5" />
                    </span>
                    <span className="text-right min-w-0">
                      <span className="block text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                        قوالب الاشتراك الحصرية
                      </span>
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                        3 قوالب ملكية وفضية وتنفيذية للطباعة وPDF
                      </span>
                    </span>
                  </span>
                  <ChevronLeft className="w-4 h-4 text-slate-400 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => setCloudSubView('vip_clients')}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3.5 min-w-0">
                    <span className="w-10 h-10 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/45 flex items-center justify-center shrink-0">
                      <Crown className="w-5 h-5" />
                    </span>
                    <span className="text-right min-w-0">
                      <span className="block text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                        عملاء VIP ضمن الاشتراك
                      </span>
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                        إضافة وترقية عملاء VIP وعرض كشوفاتهم المميزة
                      </span>
                    </span>
                  </span>
                  <span className="flex items-center gap-2 shrink-0">
                    <span className="px-2 py-0.5 rounded-full bg-[#0C0A14] text-[#F5D061] border border-[#D4AF37]/40 text-xs font-extrabold tabular-nums">
                      {state.parties.filter((p) => p.isVip).length}
                    </span>
                    <ChevronLeft className="w-4 h-4 text-slate-400" />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setCloudSubView('vip_notebook')}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3.5 min-w-0">
                    <span className="w-10 h-10 rounded-2xl bg-[#D4AF37] text-[#050408] flex items-center justify-center shrink-0">
                      <BookOpen className="w-5 h-5" />
                    </span>
                    <span className="text-right min-w-0">
                      <span className="block text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                        إنشاء دفتر كامل (60 ورقة) لعملاء VIP
                      </span>
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                        دفتر مرقّم 60 صفحة قابل للطباعة والتصدير PDF
                      </span>
                    </span>
                  </span>
                  <span className="flex items-center gap-2 shrink-0">
                    <span className="px-2 py-0.5 rounded-full bg-[#D4AF37]/20 text-[#9A7214] dark:text-[#F5D061] text-xs font-extrabold tabular-nums">
                      {(state.settings.vipNotebooks ?? []).length}
                    </span>
                    <ChevronLeft className="w-4 h-4 text-slate-400" />
                  </span>
                </button>
              </div>
            </div>

            {/* Section: إدارة الحساب */}
            <div className="space-y-2.5">
              <h2 className="text-[13px] font-medium text-slate-500 dark:text-slate-400 px-2">
                إدارة الحساب
              </h2>

              <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                <button
                  type="button"
                  onClick={() => setCloudSubView('sellers')}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3.5">
                    <span className="w-10 h-10 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                      <Users className="w-5 h-5" />
                    </span>
                    <span className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                      إدارة البائعين
                    </span>
                  </span>
                  <ChevronLeft className="w-4 h-4 text-slate-400" />
                </button>

                <button
                  type="button"
                  onClick={() => setCloudSubView('audit')}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3.5">
                    <span className="w-10 h-10 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                      <History className="w-5 h-5" />
                    </span>
                    <span className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                      سجل العمليات
                    </span>
                  </span>
                  <ChevronLeft className="w-4 h-4 text-slate-400" />
                </button>

                <button
                  type="button"
                  onClick={() => setCloudSubView('devices')}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3.5">
                    <span className="w-10 h-10 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                      <MonitorSmartphone className="w-5 h-5" />
                    </span>
                    <span className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                      إدارة الأجهزة
                    </span>
                  </span>
                  <ChevronLeft className="w-4 h-4 text-slate-400" />
                </button>

                <button
                  type="button"
                  onClick={() => setCloudSubView('link_pc')}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3.5">
                    <span className="w-10 h-10 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                      <Laptop className="w-5 h-5" />
                    </span>
                    <span className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                      ربط الكمبيوتر
                    </span>
                  </span>
                  <ChevronLeft className="w-4 h-4 text-slate-400" />
                </button>
              </div>
            </div>

            {/* Sign Out Card */}
            <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] overflow-hidden">
              <button
                type="button"
                onClick={handleSignOutCloud}
                className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-3.5">
                  <span className="w-10 h-10 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                    <LogOut className="w-5 h-5" />
                  </span>
                  <span className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                    تسجيل الخروج
                  </span>
                </span>
                <ChevronLeft className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            {/* Delete Account Footer Action (Owner Only) */}
            {!cloudAccount.staffContext && (
              <div className="pt-2 text-center">
                {confirmDeleteAccount ? (
                  <div className="p-4 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-2xl space-y-2.5 text-xs">
                    <p className="font-bold text-red-700 dark:text-red-300">
                      هل أنت متأكد من حذف حساب السحابة؟ (ستبقى فواتيرك ومخزونك محفوظة على الجهاز)
                    </p>
                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={handleDeleteCloudAccount}
                        className="px-4 py-1.5 bg-red-600 text-white font-bold rounded-xl cursor-pointer"
                      >
                        تأكيد الحذف
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteAccount(false)}
                        className="px-4 py-1.5 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-xl cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteAccount(true)}
                    className="text-sm font-medium text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 transition-colors cursor-pointer"
                  >
                    حذف الحساب
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Cloud Sub-view: إدارة البائعين */}
        {section === 'cloud' && cloudAccount && cloudSubView === 'sellers' && (
          <div key="sec-cloud-sellers" className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#9A7214] dark:text-[#F5D061]" />
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                  البائعون والصلاحيات والمزامنة اللحظية
                </h3>
              </div>
              <span className="text-xs text-[#9A7214] dark:text-[#F5D061] font-semibold">
                النشط: {activeSeller.name}
              </span>
            </div>

            {/* Live Cloud Sync Toggle */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <RefreshCw className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>المزامنة اللحظية بين أجهزة الموظفين</span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  مزامنة الفواتير والمخزون والتوصيل تلقائياً كل 8 ثوانٍ بين جميع الأجهزة المرتبطة
                </div>
              </div>
              <button
                type="button"
                disabled={Boolean(cloudAccount.staffContext && !activeSeller.permissions.canManageSettings)}
                onClick={() =>
                  onUpdateSettings({
                    liveSyncEnabled: state.settings.liveSyncEnabled === false,
                  })
                }
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition-colors shrink-0 cursor-pointer disabled:opacity-50 ${
                  state.settings.liveSyncEnabled !== false
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {state.settings.liveSyncEnabled !== false ? 'مفعلة' : 'متوقفة'}
              </button>
            </div>

            <div className="space-y-2.5">
              {state.settings.sellers.map((seller) => {
                const isCurrent = seller.id === state.settings.activeSellerId;
                const canAdminManage =
                  !cloudAccount.staffContext || activeSeller.permissions.canManageSettings;
                const sellerInvites = staffInvites.filter((inv) => inv.sellerId === seller.id);
                return (
                  <div
                    key={seller.id}
                    className={`p-3.5 border rounded-2xl space-y-2.5 ${
                      isCurrent
                        ? 'border-[#D4AF37] bg-[#D4AF37]/10 dark:bg-[#D4AF37]/12'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-sm text-slate-900 dark:text-white">
                          {seller.name}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">{seller.roleTitle}</div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isCurrent ? (
                          <span className="text-xs font-bold text-[#9A7214] dark:text-[#F5D061]">
                            ✓ نشط
                          </span>
                        ) : (
                          !cloudAccount.staffContext && (
                            <button
                              type="button"
                              onClick={() => onUpdateSettings({ activeSellerId: seller.id })}
                              className="px-3 py-1.5 text-xs font-extrabold text-[#050408] bg-[#D4AF37] hover:bg-[#E6C453] rounded-xl cursor-pointer"
                            >
                              تفعيل
                            </button>
                          )
                        )}
                        {canAdminManage && !seller.isAdmin && (
                          <button
                            type="button"
                            onClick={() => onUpdateSeller(seller.id, { active: !seller.active })}
                            className="px-2.5 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl cursor-pointer"
                          >
                            {seller.active ? 'تعطيل' : 'تشغيل'}
                          </button>
                        )}
                        {canAdminManage && !cloudAccount.staffContext && seller.active && (
                          <button
                            type="button"
                            disabled={staffInviteBusyId === seller.id}
                            onClick={() => handleCreateStaffInvite(seller)}
                            className="px-2.5 py-1.5 text-xs font-bold bg-[#0C0A14] dark:bg-slate-800 text-[#F5D061] border border-[#D4AF37]/40 rounded-xl inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>
                              {staffInviteBusyId === seller.id ? 'جاري...' : 'كود دخول لجهاز'}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>

                    {canAdminManage && !cloudAccount.staffContext && sellerInvites.length > 0 && (
                      <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 space-y-1.5">
                        {sellerInvites.map((inv) => (
                          <div
                            key={inv.code}
                            className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800 text-xs"
                          >
                            <span
                              dir="ltr"
                              className="font-mono font-extrabold text-slate-900 dark:text-white tracking-wider"
                            >
                              {inv.code}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleCopyStaffCode(inv.code)}
                                className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                {copiedStaffCode === inv.code ? (
                                  <Check className="w-3 h-3 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                <span>{copiedStaffCode === inv.code ? 'نُسخ' : 'نسخ'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRevokeStaffInvite(inv.code)}
                                className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg cursor-pointer"
                                title="إيقاف الكود"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {cloudAccount.staffContext && !activeSeller.permissions.canManageSettings ? (
              <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs font-bold text-amber-800 dark:text-amber-300 text-center">
                إضافة البائعين وإنشاء أكواد الدخول متاحة لحساب المدير فقط.
              </div>
            ) : (
              <form
                onSubmit={handleCreateSeller}
                className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3 text-xs"
              >
                <div className="font-bold text-slate-900 dark:text-white">إضافة بائع جديد</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    required
                    value={newSellerName}
                    onChange={(e) => setNewSellerName(e.target.value)}
                    placeholder="اسم البائع *"
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:border-[#D4AF37]"
                  />
                  <input
                    type="text"
                    value={newSellerRole}
                    onChange={(e) => setNewSellerRole(e.target.value)}
                    placeholder="المسمى الوظيفي"
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { key: 'canCreateInvoice', label: 'إصدار الفواتير' },
                      { key: 'canApplyDiscount', label: 'منح خصومات' },
                      { key: 'canProcessReturn', label: 'إرجاع المبيعات' },
                      { key: 'canManageInventory', label: 'تعديل المخزن' },
                      { key: 'canViewReports', label: 'عرض التقارير' },
                      { key: 'canManageSettings', label: 'الإعدادات' },
                    ] as const
                  ).map((perm) => (
                    <label key={perm.key} className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newPerms[perm.key]}
                        onChange={(e) =>
                          setNewPerms((prev) => ({ ...prev, [perm.key]: e.target.checked }))
                        }
                        className="rounded border-slate-300 text-[#D4AF37]"
                      />
                      <span>{perm.label}</span>
                    </label>
                  ))}
                </div>
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-3 font-extrabold text-[#050408] bg-[#D4AF37] hover:bg-[#E6C453] rounded-xl cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>إضافة البائع</span>
                </button>
              </form>
            )}
          </div>
        )}

        {/* Cloud Sub-view: سجل العمليات والتدقيق */}
        {section === 'cloud' && cloudAccount && cloudSubView === 'audit' && (() => {
          const auditEntries = (state.auditLogs ?? []).filter((entry) => {
            if (auditFilter === 'all') return true;
            if (auditFilter === 'staff') {
              return entry.action === 'staff_update';
            }
            if (auditFilter === 'sales') {
              return (
                entry.action === 'invoice_create' ||
                entry.action === 'invoice_update' ||
                entry.action === 'invoice_delete' ||
                entry.action === 'return_create' ||
                entry.action === 'dispatch_update' ||
                entry.action === 'voucher_create'
              );
            }
            return (
              entry.action === 'stock_update' ||
              entry.action === 'party_update'
            );
          });

          const ACTION_LABELS: Record<AuditActionKind, string> = {
            invoice_create: 'فاتورة جديدة',
            invoice_update: 'تعديل فاتورة',
            invoice_delete: 'حذف فاتورة',
            voucher_create: 'سند / قسط',
            return_create: 'مرتجع',
            dispatch_update: 'توصيل وستوتة',
            stock_update: 'تعديل مخزن',
            party_update: 'حساب زبون/مورد',
            staff_update: 'موظف / إعدادات',
          };

          return (
            <div key="sec-cloud-audit" className="space-y-3">
              <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 p-3 flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: 'كل التدقيق' },
                    { id: 'sales', label: 'الفواتير والتوصيل' },
                    { id: 'inventory', label: 'المخزون والحسابات' },
                    { id: 'staff', label: 'الموظفين والإعدادات' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setAuditFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                      auditFilter === tab.id
                        ? 'bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408]'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                <div className="px-4 py-3 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-between text-xs font-extrabold text-slate-700 dark:text-slate-200">
                  <span>سجل التدقيق التفصيلي (حسب الموظف والوقت)</span>
                  <span className="tabular-nums text-[#9A7214] dark:text-[#F5D061]">
                    {auditEntries.length}
                  </span>
                </div>
                {auditEntries.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    لا توجد حركات تدقيق مطابقة لهذا الفلتر بعد. سيتم تسجيل أي عملية جديدة تلقائياً باسم الموظف.
                  </div>
                ) : (
                  auditEntries.slice(0, 60).map((entry) => {
                    const timePart = entry.timestamp.includes('T')
                      ? entry.timestamp.slice(11, 16)
                      : '';
                    return (
                      <div key={entry.id} className="px-4 py-3 space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {entry.summary}
                          </span>
                          <span className="text-[11px] font-bold text-[#9A7214] dark:text-[#F5D061] shrink-0">
                            {ACTION_LABELS[entry.action] || entry.action}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2 tabular-nums">
                          <span>
                            بواسطة: {entry.actorName} ({entry.actorRole})
                          </span>
                          <span dir="ltr">
                            {formatDateAr(entry.timestamp.slice(0, 10))}
                            {timePart ? ` · ${timePart}` : ''}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {state.transactions.length > 0 && (
                <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                  <div className="px-4 py-3 bg-slate-50 dark:bg-slate-950/60 text-xs font-extrabold text-slate-700 dark:text-slate-200">
                    آخر القيود المالية
                  </div>
                  {state.transactions.slice(0, 20).map((tx) => (
                    <div key={tx.id} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-white truncate">
                          {tx.title}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                          {formatDateAr(tx.date)} · بواسطة: {tx.createdBy || 'النظام'}
                        </div>
                      </div>
                      <div className="font-extrabold text-slate-900 dark:text-white tabular-nums shrink-0">
                        {formatMoney(tx.amountIQD, 'IQD', 1500)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })()}

        {/* Cloud Sub-view: إدارة الأجهزة */}
        {section === 'cloud' && cloudAccount && cloudSubView === 'devices' && (
          <div key="sec-cloud-devices" className="space-y-4">
            <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
              {cloudAccount.devices.map((dev) => (
                <div key={dev.id} className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center">
                      <Smartphone className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="font-bold text-sm text-slate-900 dark:text-white">
                        {dev.name}
                      </div>
                      <div className="text-xs text-slate-500">
                        {dev.platform} · {formatDateAr(dev.addedAt)}
                      </div>
                    </div>
                  </div>
                  {cloudAccount.devices.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveDevice(dev.id)}
                      className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-xl cursor-pointer"
                      aria-label="حذف الجهاز"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {cloudAccount.devices.length < 3 && (
              <form
                onSubmit={handleAddDevice}
                className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 p-4 flex items-center gap-2"
              >
                <input
                  type="text"
                  required
                  value={newDeviceName}
                  onChange={(e) => setNewDeviceName(e.target.value)}
                  placeholder="اسم الجهاز الجديد (مثال: موبايل المخزن)"
                  className="flex-1 px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:border-[#D4AF37]"
                />
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-extrabold text-[#050408] bg-[#D4AF37] hover:bg-[#E6C453] rounded-xl cursor-pointer whitespace-nowrap"
                >
                  إضافة جهاز
                </button>
              </form>
            )}
          </div>
        )}

        {/* Cloud Sub-view: ربط الكمبيوتر */}
        {section === 'cloud' && cloudAccount && cloudSubView === 'link_pc' && (
          <div key="sec-cloud-link" className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 p-5 space-y-4 text-center">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/40 flex items-center justify-center">
              <Laptop className="w-7 h-7" />
            </div>
            <div>
              <h3 className="font-extrabold text-base text-slate-900 dark:text-white">
                ربط متصفح الكمبيوتر
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                افتح الرابط التالي من الكمبيوتر ثم سجّل الدخول بنفس حسابك (أو بحساب Google المرتبط) للوصول إلى سحابتك الخاصة فقط دون تداخل مع أي مستخدم آخر:
              </p>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-mono text-slate-700 dark:text-slate-300 break-all" dir="ltr">
              {window.location.origin}
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(window.location.origin);
                  showToast('تم نسخ رابط الربط للكمبيوتر.');
                } catch {
                  showToast('انسخ الرابط أعلاه لفتحه على الكمبيوتر.');
                }
              }}
              className="w-full py-3 px-4 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] font-extrabold text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Copy className="w-4 h-4" />
              <span>نسخ رابط الكمبيوتر</span>
            </button>
          </div>
        )}

        {/* Cloud Sub-view: قوالب الاشتراك الحصرية */}
        {section === 'cloud' && cloudAccount && cloudSubView === 'templates' && (
          <div key="sec-cloud-templates" className="space-y-4">
            <div className="p-4 rounded-[22px] bg-[#0C0A14] border border-[#D4AF37]/50 text-white space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-sm font-extrabold text-[#F5D061]">
                  <Crown className="w-4 h-4" />
                  <span>قوالب الاشتراك السحابي الحصرية</span>
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-[#D4AF37]/20 text-[#F2C96B] text-[11px] font-bold">
                  {isSubscriptionActive ? 'مفعّلة بالاشتراك' : 'تحتاج تجديد الاشتراك'}
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                اختر القالب الافتراضي الذي يظهر مباشرة عند طباعة الفواتير وكشوف الحساب أو تصدير PDF.
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
              {INVOICE_TEMPLATES.filter((t) => t.isSubscription).map((tpl) => {
                const Icon = tpl.icon;
                const active = (state.settings.defaultPrintTemplate ?? 'a4-classic') === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      onUpdateSettings({ defaultPrintTemplate: tpl.id });
                      showToast(`تم اعتماد "${tpl.title}" كقالب افتراضي.`);
                    }}
                    className="w-full flex items-center justify-between gap-3 px-4 py-4 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 text-right transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-3.5 min-w-0">
                      <span className="w-11 h-11 rounded-2xl bg-[#0C0A14] text-[#F5D061] border border-[#D4AF37]/50 flex items-center justify-center shrink-0">
                        <Icon className="w-5 h-5" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-extrabold text-slate-900 dark:text-white">
                          {tpl.title}
                        </span>
                        <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {tpl.description}
                        </span>
                      </span>
                    </span>
                    <span
                      className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 ${
                        active
                          ? 'border-[#D4AF37] bg-[#D4AF37] text-[#050408]'
                          : 'border-slate-300 dark:border-slate-600'
                      }`}
                    >
                      {active && <Check className="w-3.5 h-3.5" />}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setCloudSubView('vip_notebook')}
              className="w-full py-3 px-4 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] font-extrabold text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <BookOpen className="w-4 h-4" />
              <span>إنشاء دفتر VIP (60 ورقة) بهذه القوالب</span>
            </button>
          </div>
        )}

        {/* Cloud Sub-view: عملاء VIP ضمن الاشتراك */}
        {section === 'cloud' && cloudAccount && cloudSubView === 'vip_clients' && (
          <div key="sec-cloud-vip-clients" className="space-y-4">
            {/* Top Maintenance Box inside VIP Field ("أعلاه صيانة داخل حقل VIP") */}
            <div className="rounded-[22px] bg-amber-50/85 dark:bg-amber-950/35 border border-amber-300/70 dark:border-amber-800/60 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-xl bg-[#0C0A14] text-[#F5D061] border border-[#D4AF37]/50 flex items-center justify-center shrink-0">
                    <Wrench className="w-4 h-4" />
                  </span>
                  <div>
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                      <span>صيانة حقل VIP</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                          state.settings.vipMaintenanceMode
                            ? 'bg-amber-500 text-[#050408]'
                            : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        {state.settings.vipMaintenanceMode ? 'وضع الصيانة مفعّل' : 'نشط'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                      {state.settings.vipMaintenanceMode
                        ? state.settings.vipMaintenanceMessage ||
                          'يجري حالياً صيانة وتحديث مزايا حقل VIP.'
                        : 'فحص وصيانة حسابات VIP وتنبيهات الصيانة السريعة'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleRunVipMaintenance}
                  className="px-3 py-1.5 rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  <span>فحص وصيانة</span>
                </button>
              </div>

              <label className="flex items-center justify-between gap-2 pt-2 border-t border-amber-200/70 dark:border-amber-800/50 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                <span>إظهار شريط الصيانة أعلى قسم عملاء VIP</span>
                <input
                  type="checkbox"
                  checked={Boolean(state.settings.vipMaintenanceMode)}
                  onChange={(e) =>
                    onUpdateSettings({
                      vipMaintenanceMode: e.target.checked,
                      vipMaintenanceMessage: vipMaintenanceDraftMsg.trim(),
                    })
                  }
                  className="rounded border-amber-400 text-[#D4AF37]"
                />
              </label>
            </div>

            {/* Add New VIP Customer Card */}
            {onAddParty && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!vipNewName.trim()) return;
                  onAddParty({
                    name: vipNewName.trim(),
                    phone: vipNewPhone.trim(),
                    cityOrArea: vipNewArea.trim(),
                    role: 'customer',
                    initialBalanceIQD: 0,
                    isVip: true,
                    photoDataUrl: vipNewPhoto,
                  });
                  setVipNewName('');
                  setVipNewPhone('');
                  setVipNewArea('');
                  setVipNewPhoto(undefined);
                  showToast('تمت إضافة عميل VIP جديد ضمن الاشتراك.');
                }}
                className="bg-white dark:bg-slate-900 rounded-[22px] border border-[#D4AF37]/40 p-4 space-y-3"
              >
                <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
                  <Crown className="w-4 h-4 text-[#D4AF37]" />
                  <span>إضافة عميل VIP جديد</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    required
                    value={vipNewName}
                    onChange={(e) => setVipNewName(e.target.value)}
                    placeholder="اسم عميل VIP *"
                    className="w-full px-3 py-2.5 text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:border-[#D4AF37]"
                  />
                  <input
                    type="tel"
                    value={vipNewPhone}
                    onChange={(e) => setVipNewPhone(e.target.value)}
                    placeholder="رقم الهاتف"
                    className="w-full px-3 py-2.5 text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:border-[#D4AF37] tabular-nums"
                  />
                </div>
                <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  {vipNewPhoto ? (
                    <img
                      src={vipNewPhoto}
                      alt="صورة العميل"
                      className="w-10 h-10 rounded-lg object-cover border border-[#D4AF37] shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-lg bg-slate-200/80 dark:bg-slate-800 text-slate-500 flex items-center justify-center shrink-0">
                      <ImagePlus className="w-4 h-4" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 truncate">
                      صورة عميل VIP (اختياري)
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <label className="px-2.5 py-1 rounded-lg bg-[#0C0A14] text-[#F5D061] text-[11px] font-bold cursor-pointer">
                        <span>{vipNewPhoto ? 'تغيير' : 'اختر صورة'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            try {
                              const dataUrl = await resizeImageFileToDataUrl(file);
                              setVipNewPhoto(dataUrl);
                            } catch {
                              // ignore resize error
                            }
                            e.target.value = '';
                          }}
                        />
                      </label>
                      {vipNewPhoto && (
                        <button
                          type="button"
                          onClick={() => setVipNewPhoto(undefined)}
                          className="px-2 py-1 rounded-lg bg-red-50 dark:bg-red-950/40 text-red-600 text-[11px] font-bold cursor-pointer"
                        >
                          حذف
                        </button>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex-1 flex items-center gap-2 px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <input
                      type="text"
                      value={vipNewArea}
                      onChange={(e) => setVipNewArea(e.target.value)}
                      placeholder="المنطقة / العنوان (اختياري)"
                      className="w-full bg-transparent text-xs font-semibold outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    <span>إضافة VIP</span>
                  </button>
                </div>
              </form>
            )}

            {/* Current VIP Customers */}
            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-500 dark:text-slate-400 px-1">
                قائمة عملاء VIP المعتمدين ({state.parties.filter((p) => p.isVip).length})
              </div>
              <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                {state.parties.filter((p) => p.isVip).length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    لا يوجد عملاء VIP بعد — أضف عميلاً أعلاه أو رقّي أحد العملاء أدناه.
                  </div>
                ) : (
                  state.parties
                    .filter((p) => p.isVip)
                    .map((vip) => (
                      <div
                        key={vip.id}
                        className="px-4 py-3.5 flex items-center justify-between gap-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {vip.photoDataUrl && (
                            <img
                              src={vip.photoDataUrl}
                              alt={vip.name}
                              className="w-9 h-9 rounded-xl object-cover border border-[#D4AF37]/60 shrink-0"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <Crown className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                              <span className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                                {vip.name}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                              {vip.phone || 'بدون هاتف'} · الرصيد:{' '}
                              {formatMoney(Math.abs(vip.balanceIQD), 'IQD', state.settings.usdToIqdRate)}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setNotebookPartyId(vip.id);
                              setNotebookTitle(`دفتر VIP — ${vip.name} (60 ورقة)`);
                              setCloudSubView('vip_notebook');
                            }}
                            className="px-2.5 py-1.5 rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <BookOpen className="w-3.5 h-3.5" />
                            <span>دفتر 60 ورقة</span>
                          </button>
                          {onUpdateParty && (
                            <button
                              type="button"
                              onClick={() => onUpdateParty(vip.id, { isVip: false, vipTier: undefined })}
                              className="px-2 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-bold cursor-pointer"
                            >
                              إزالة VIP
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                )}
              </div>
            </div>

            {/* Promote Regular Customers to VIP */}
            {onUpdateParty &&
              state.parties.some((p) => p.role === 'customer' && !p.isVip) && (
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-500 dark:text-slate-400 px-1">
                    ترقية عملاء حاليين إلى VIP
                  </div>
                  <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                    {state.parties
                      .filter((p) => p.role === 'customer' && !p.isVip)
                      .slice(0, 12)
                      .map((cust) => (
                        <div
                          key={cust.id}
                          className="px-4 py-3 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              {cust.name}
                            </div>
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              {cust.phone || cust.cityOrArea || 'عميل'}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateParty(cust.id, { isVip: true, vipTier: 'VIP ذهبي' });
                              showToast(`تمت ترقية "${cust.name}" إلى عميل VIP.`);
                            }}
                            className="px-3 py-1.5 rounded-xl bg-[#0C0A14] text-[#F5D061] border border-[#D4AF37]/40 text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer shrink-0"
                          >
                            <Crown className="w-3 h-3" />
                            <span>ترقية VIP</span>
                          </button>
                        </div>
                      ))}
                  </div>
                </div>
              )}
          </div>
        )}

        {/* Cloud Sub-view: إنشاء دفتر كامل يتضمن 60 ورقة لعملاء VIP */}
        {section === 'cloud' && cloudAccount && cloudSubView === 'vip_notebook' && (
          <div key="sec-cloud-vip-notebook" className="space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const targetParty = state.parties.find((p) => p.id === notebookPartyId);
                const existingCount = (state.settings.vipNotebooks ?? []).length + 1;
                const newRecord: VipNotebookRecord = {
                  id: `vipnb-${Date.now()}`,
                  title:
                    notebookTitle.trim() ||
                    (targetParty
                      ? `دفتر VIP — ${targetParty.name}`
                      : 'دفتر عملاء VIP الكامل (60 ورقة)'),
                  partyId: targetParty?.id ?? null,
                  partyName: targetParty?.name || 'جميع عملاء VIP',
                  totalPages: 60,
                  templateId: notebookTemplateId,
                  notebookNumber: `VIP-${String(existingCount).padStart(3, '0')}`,
                  createdAt: new Date().toISOString(),
                };
                const existing = state.settings.vipNotebooks ?? [];
                onUpdateSettings({ vipNotebooks: [newRecord, ...existing] });
                setActiveVipNotebook(newRecord);
                showToast('تم إنشاء دفتر VIP الكامل (60 ورقة مرقمة) بنجاح.');
              }}
              className="bg-white dark:bg-slate-900 rounded-[22px] border border-[#D4AF37]/45 p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="w-10 h-10 rounded-2xl bg-[#0C0A14] text-[#F5D061] border border-[#D4AF37]/50 flex items-center justify-center shrink-0">
                    <BookOpen className="w-5 h-5" />
                  </span>
                  <div>
                    <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                      إنشاء دفتر حسابات كامل (60 ورقة)
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      مخصص لعملاء VIP ضمن الاشتراك — غلاف + 60 صفحة مسطّرة ومرقمة
                    </div>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-[#D4AF37]/20 text-[#9A7214] dark:text-[#F5D061] text-[11px] font-extrabold shrink-0">
                  60 ورقة
                </span>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    عنوان الدفتر *
                  </label>
                  <input
                    type="text"
                    required
                    value={notebookTitle}
                    onChange={(e) => setNotebookTitle(e.target.value)}
                    placeholder="مثال: دفتر تعاملات عملاء VIP — 2026"
                    className="w-full px-3.5 py-2.5 text-xs font-bold bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    تخصيص الدفتر لعميل VIP
                  </label>
                  <select
                    value={notebookPartyId}
                    onChange={(e) => setNotebookPartyId(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-xs font-bold bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:border-[#D4AF37]"
                  >
                    <option value="">دفتر مجمع لجميع عملاء VIP</option>
                    {state.parties
                      .filter((p) => p.role === 'customer')
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.isVip ? '👑 VIP — ' : ''}
                          {p.name}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                    تصميم الدفتر (من قوالب الاشتراك)
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'vip-gold', label: 'VIP الذهبي' },
                        { id: 'vip-silver', label: 'VIP الفضي' },
                        { id: 'cloud-executive', label: 'التنفيذي' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setNotebookTemplateId(opt.id)}
                        className={`py-2 px-2 rounded-xl border text-[11px] font-extrabold cursor-pointer transition-colors ${
                          notebookTemplateId === opt.id
                            ? 'bg-[#0C0A14] border-[#D4AF37] text-[#F5D061]'
                            : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-3 px-4 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer"
              >
                <BookOpen className="w-4 h-4" />
                <span>إنشاء وفتح الدفتر الكامل (60 ورقة)</span>
              </button>
            </form>

            {/* Saved 60-Page Notebooks */}
            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-500 dark:text-slate-400 px-1">
                الدفاتر المحفوظة ({(state.settings.vipNotebooks ?? []).length})
              </div>
              <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                {(state.settings.vipNotebooks ?? []).length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    لم يتم إنشاء أي دفتر 60 ورقة بعد — اضغط الزر أعلاه للإنشاء والطباعة أو التصدير PDF.
                  </div>
                ) : (
                  (state.settings.vipNotebooks ?? []).map((nb) => (
                    <div
                      key={nb.id}
                      className="px-4 py-3.5 flex items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                          {nb.title}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                          {nb.partyName || 'جميع عملاء VIP'} · {nb.totalPages} ورقة ·{' '}
                          {formatDateAr(nb.createdAt)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setActiveVipNotebook(nb)}
                          className="px-3 py-1.5 rounded-xl bg-[#0C0A14] text-[#F5D061] border border-[#D4AF37]/40 text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>فتح / PDF</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const updated = (state.settings.vipNotebooks ?? []).filter(
                              (item) => item.id !== nb.id
                            );
                            onUpdateSettings({ vipNotebooks: updated });
                          }}
                          className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-xl cursor-pointer"
                          aria-label="حذف الدفتر"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* Sub-view: إعدادات الطباعة والعملة */}
        {section === 'print_currency' && (
          <form key="sec-print-currency" onSubmit={handleSaveAllPrintAndCurrency} className="space-y-6">
            {/* Card 1: Organizer, Default Currency (IQD), Date Format */}
            <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] p-4 space-y-4">
              {/* Floating Label: اسم المنظم */}
              <div className="relative">
                <label className="absolute -top-2.5 right-3.5 bg-white dark:bg-slate-900 px-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                  اسم المنظم
                </label>
                <div className="flex items-center gap-3 px-3.5 py-3 rounded-2xl border border-slate-300 dark:border-slate-700 focus-within:border-[#D4AF37]">
                  <User className="w-5 h-5 text-slate-500 shrink-0" />
                  <input
                    type="text"
                    value={organizerName}
                    onChange={(e) => setOrganizerName(e.target.value)}
                    placeholder="أدخل اسم المنظم"
                    className="w-full bg-transparent text-sm font-semibold text-slate-900 dark:text-white outline-none"
                  />
                </div>
              </div>

              {/* Floating Label: العملة الافتراضية (IQD Only) */}
              <div className="relative">
                <label className="absolute -top-2.5 right-3.5 bg-white dark:bg-slate-900 px-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                  العملة المعتمدة
                </label>
                <div className="flex items-center gap-3 px-3.5 py-3 rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950/30">
                  <RefreshCw className="w-5 h-5 text-slate-500 shrink-0" />
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    د.ع — الدينار العراقي
                  </span>
                </div>
              </div>

              {/* Date Format Row */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setDateFormatSheetOpen(true)}
                  className="w-full flex items-center justify-between gap-3 py-1.5 cursor-pointer"
                >
                  <span className="flex items-center gap-3">
                    <span className="w-10 h-10 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                      <Calendar className="w-5 h-5" />
                    </span>
                    <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                      تنسيق التاريخ
                    </span>
                  </span>
                  <span className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                    <span dir="ltr">{currentDatePreview}</span>
                    <ChevronLeft className="w-4 h-4 text-slate-400" />
                  </span>
                </button>
              </div>
            </div>

            {/* Section 2 Header: إعدادات الطباعة الأساسية */}
            <div className="space-y-2">
              <div className="px-2">
                <h2 className="text-sm font-bold text-slate-600 dark:text-slate-300">
                  إعدادات الطباعة الأساسية
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  تُستخدم في جميع النماذج
                </p>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] p-4 space-y-4">
                <div className="relative">
                  <label className="absolute -top-2.5 right-3.5 bg-white dark:bg-slate-900 px-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                    اسم الشركة
                  </label>
                  <div className="flex items-center gap-3 px-3.5 py-3 rounded-2xl border border-slate-300 dark:border-slate-700 focus-within:border-[#D4AF37]">
                    <Building2 className="w-5 h-5 text-slate-500 shrink-0" />
                    <input
                      type="text"
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      placeholder="أدخل اسم الشركة أو المتجر"
                      className="w-full bg-transparent text-sm font-semibold text-slate-900 dark:text-white outline-none"
                    />
                  </div>
                </div>

                <div className="relative">
                  <label className="absolute -top-2.5 right-3.5 bg-white dark:bg-slate-900 px-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                    الوصف
                  </label>
                  <div className="flex items-center gap-3 px-3.5 py-3 rounded-2xl border border-slate-300 dark:border-slate-700 focus-within:border-[#D4AF37]">
                    <FileText className="w-5 h-5 text-slate-500 shrink-0" />
                    <input
                      type="text"
                      value={businessSubtitle}
                      onChange={(e) => setBusinessSubtitle(e.target.value)}
                      placeholder="أدخل وصف النشاط التجاري"
                      className="w-full bg-transparent text-sm font-semibold text-slate-900 dark:text-white outline-none"
                    />
                  </div>
                </div>

                <div className="relative">
                  <label className="absolute -top-2.5 right-3.5 bg-white dark:bg-slate-900 px-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                    معلومات إضافية
                  </label>
                  <div className="flex items-start gap-3 px-3.5 py-3 rounded-2xl border border-slate-300 dark:border-slate-700 focus-within:border-[#D4AF37]">
                    <Info className="w-5 h-5 text-slate-500 shrink-0 mt-0.5" />
                    <textarea
                      rows={2}
                      value={extraPrintInfo}
                      onChange={(e) => setExtraPrintInfo(e.target.value)}
                      placeholder="رقم الهاتف، العنوان، أو عبارة تظهر أسفل الفاتورة..."
                      className="w-full bg-transparent text-sm text-slate-900 dark:text-white outline-none resize-none"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Section 3 Header: طابعة الإيصالات (Bluetooth) */}
            <div className="space-y-2">
              <div className="px-2">
                <h2 className="text-sm font-bold text-slate-600 dark:text-slate-300">
                  طابعة الإيصالات (Bluetooth)
                </h2>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                <div className="flex items-start gap-3 px-4 py-3.5">
                  <Info className="w-5 h-5 text-[#9A7214] dark:text-[#F5D061] shrink-0 mt-0.5" />
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    تُطبع فواتير البيع على هذه الطابعة مباشرة حين يكون النموذج «إيصال كاشير»، وباقي المستندات بنافذة الطباعة.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setPaperWidthSheetOpen(true)}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3.5">
                    <span className="w-10 h-10 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                      <Ruler className="w-5 h-5" />
                    </span>
                    <span className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                      عرض الورق
                    </span>
                  </span>
                  <span className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>{paperWidthMm} مم</span>
                    <ChevronLeft className="w-4 h-4 text-slate-400" />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPrinterManualInput(printerName);
                    setPrinterModalOpen(true);
                  }}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3.5">
                    <span className="w-10 h-10 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                      <Bluetooth className="w-5 h-5" />
                    </span>
                    <span className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                      اختيار الطابعة
                    </span>
                  </span>
                  <span className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <span>{printerName || 'غير محددة'}</span>
                    <ChevronLeft className="w-4 h-4 text-slate-400" />
                  </span>
                </button>

                <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 text-center">
                  على iPhone تعمل الطابعات التي تدعم Bluetooth منخفض الطاقة (BLE) وحدها.
                </div>

                <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                  <span className="flex items-center gap-3.5">
                    <span className="w-10 h-10 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                      <Scissors className="w-5 h-5" />
                    </span>
                    <span className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                      قصّ الورق بعد الطباعة
                    </span>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoCutPaper}
                    onClick={() => setAutoCutPaper((v) => !v)}
                    className={`relative w-12 h-7 rounded-full border-2 transition-colors cursor-pointer shrink-0 ${
                      autoCutPaper
                        ? 'bg-[#D4AF37] border-[#D4AF37]'
                        : 'bg-slate-200 dark:bg-slate-700 border-slate-400/50 dark:border-slate-600'
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                        autoCutPaper ? '-translate-x-5' : '-translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                  <span className="flex items-center gap-3.5">
                    <span className="w-10 h-10 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                      <Calculator className="w-5 h-5" />
                    </span>
                    <span className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                      فتح درج النقود بعد الطباعة
                    </span>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={openCashDrawer}
                    onClick={() => setOpenCashDrawer((v) => !v)}
                    className={`relative w-12 h-7 rounded-full border-2 transition-colors cursor-pointer shrink-0 ${
                      openCashDrawer
                        ? 'bg-[#D4AF37] border-[#D4AF37]'
                        : 'bg-slate-200 dark:bg-slate-700 border-slate-400/50 dark:border-slate-600'
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                        openCashDrawer ? '-translate-x-5' : '-translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>
              </div>
            </div>

            {/* Section 4 Header: اختر نموذج الفاتورة */}
            <div className="space-y-2">
              <div className="px-2">
                <h2 className="text-sm font-bold text-slate-600 dark:text-slate-300">
                  اختر نموذج الفاتورة
                </h2>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                {INVOICE_TEMPLATES.map((tpl) => {
                  const Icon = tpl.icon;
                  const isSelected =
                    defaultPrintTemplate === tpl.id ||
                    (tpl.id === 'thermal-80' && defaultPrintTemplate === 'thermal-58');
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setDefaultPrintTemplate(tpl.id)}
                      className="w-full flex items-center justify-between gap-3 px-4 py-4 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors text-right cursor-pointer"
                    >
                      <span className="flex items-center gap-3.5 min-w-0">
                        <span className="w-11 h-11 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                          <Icon className="w-5 h-5" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[15px] font-extrabold text-slate-900 dark:text-white leading-snug">
                            {tpl.title}
                          </span>
                          <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                            {tpl.description}
                          </span>
                        </span>
                      </span>

                      <span
                        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'border-[#D4AF37]'
                            : 'border-slate-400 dark:border-slate-600'
                        }`}
                      >
                        {isSelected && <span className="w-2.5 h-2.5 rounded-full bg-[#D4AF37]" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Clear Print Settings Button */}
            <div className="pb-20">
              <button
                type="button"
                onClick={handleClearPrintSettings}
                className="w-full py-3.5 px-5 rounded-2xl bg-red-50 hover:bg-red-100 dark:bg-red-950/30 dark:hover:bg-red-950/50 border border-red-200 dark:border-red-900/70 text-red-600 dark:text-red-400 font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>مسح محتويات إعدادات الطباعة</span>
              </button>
            </div>

            {/* Sticky Bottom Save Button */}
            <div className="fixed bottom-0 inset-x-0 z-30 p-4 bg-gradient-to-t from-[#F6F4FA] via-[#F6F4FA]/95 to-transparent dark:from-slate-950 dark:via-slate-950/95">
              <div className="max-w-lg mx-auto">
                <button
                  type="submit"
                  className="w-full py-3.5 px-5 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] font-extrabold text-sm sm:text-base shadow-lg flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Save className="w-5 h-5" />
                  <span>حفظ جميع الإعدادات</span>
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Sub-view: البريد الإلكتروني المباشر (Gmail) */}
        {section === 'gmail' && (
          <div key="sec-gmail">
            <GmailPanel onShowToast={showToast} />
          </div>
        )}

        {/* Sub-view: النسخ الاحتياطي */}
        {section === 'backup' && (
          <div key="sec-backup" className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 p-5 space-y-4 text-sm">
            <div className="space-y-1">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                النسخ الاحتياطي اليدوي (JSON)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                قم بتصدير نسخة احتياطية كاملة لجميع بيانات التطبيق بصيغة JSON لحفظها على جهازك، أو استيراد ملف نسخة احتياطية لاسترجاع جميع السجلات بأمان.
              </p>
            </div>

            {/* Live Record Counts Summary */}
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 text-center">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 p-2.5">
                <div className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {state.parties.length}
                </div>
                <div className="text-[11px] text-slate-500">الحسابات</div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 p-2.5">
                <div className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {state.products.length}
                </div>
                <div className="text-[11px] text-slate-500">المواد</div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 p-2.5">
                <div className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {state.invoices.length}
                </div>
                <div className="text-[11px] text-slate-500">الفواتير</div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 p-2.5">
                <div className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {state.transactions.length}
                </div>
                <div className="text-[11px] text-slate-500">الحركات</div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 p-2.5 col-span-2 sm:col-span-1">
                <div className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {state.returns.length}
                </div>
                <div className="text-[11px] text-slate-500">المرتجعات</div>
              </div>
            </div>

            {backupError && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-bold text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
                <span>{backupError}</span>
                <button
                  type="button"
                  onClick={() => setBackupError(null)}
                  className="p-1 cursor-pointer"
                  aria-label="إغلاق"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {lastBackupInfo && !backupError && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-900 text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{lastBackupInfo}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={handleExportJson}
                className="inline-flex items-center justify-center gap-2 py-3 px-4 text-xs font-extrabold text-[#050408] bg-[#D4AF37] hover:bg-[#E6C453] rounded-xl cursor-pointer shadow-xs"
              >
                <Download className="w-4 h-4" />
                <span>تصدير نسخة احتياطية (JSON)</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 py-3 px-4 text-xs font-extrabold text-slate-800 dark:text-white bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>استيراد نسخة احتياطية (JSON)</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportJson}
                className="hidden"
              />

              <a
                href={backupWhatsAppHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 rounded-xl"
              >
                <MessageCircle className="w-4 h-4" />
                <span>ملخص عبر واتساب</span>
              </a>

              <button
                type="button"
                onClick={handleShareBackupViaEmail}
                className="inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-xl cursor-pointer"
              >
                <Mail className="w-4 h-4" />
                <span>ملخص عبر البريد</span>
              </button>
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
              {confirmResetEmpty ? (
                <div className="p-3.5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl space-y-2.5 text-xs">
                  <p className="font-semibold text-red-700 dark:text-red-300">
                    هل أنت متأكد من مسح كافة البيانات والبدء بسجل فارغ؟
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onResetEmpty();
                        setConfirmResetEmpty(false);
                        showToast('تم تصفير بيانات التطبيق.');
                      }}
                      className="px-3 py-1.5 bg-red-600 text-white font-semibold rounded-lg cursor-pointer"
                    >
                      نعم، نفذ الآن
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmResetEmpty(false)}
                      className="px-3 py-1.5 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-lg cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setConfirmResetEmpty(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 hover:bg-red-100 rounded-xl cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>تصفير وبدء سجل فارغ</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Sub-view: إعدادات الفاتورة (Matches IMG_5545, IMG_5546, IMG_5547) */}
        {section === 'invoice' && (
          <div key="sec-invoice" className="space-y-6">
            {/* Section 1: أزرار الحفظ والطباعة */}
            <div className="space-y-2">
              <h2 className="text-[13px] font-medium text-slate-500 dark:text-slate-400 px-2">
                أزرار الحفظ والطباعة
              </h2>
              <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                {(
                  [
                    {
                      id: 'sell_and_print' as InvoiceSaveAction,
                      title: 'بيع وطباعة فقط',
                      desc: 'زر واحد للبيع مع طباعة الفاتورة',
                      icon: Printer,
                    },
                    {
                      id: 'save_only' as InvoiceSaveAction,
                      title: 'حفظ بدون طباعة فقط',
                      desc: 'زر واحد لحفظ الفاتورة دون طباعة',
                      icon: Save,
                    },
                    {
                      id: 'both' as InvoiceSaveAction,
                      title: 'الاثنان معاً',
                      desc: 'زر طباعة وزر حفظ بدون طباعة',
                      icon: LayoutList,
                    },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = (state.settings.invoiceSaveAction ?? 'both') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateSettings({ invoiceSaveAction: opt.id })}
                      className="w-full flex items-center justify-between gap-3 px-4 py-4 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors text-right cursor-pointer"
                    >
                      <span className="flex items-center gap-3.5 min-w-0">
                        <span className="w-11 h-11 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                          <Icon className="w-5 h-5" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[15px] font-extrabold text-slate-900 dark:text-white">
                            {opt.title}
                          </span>
                          <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {opt.desc}
                          </span>
                        </span>
                      </span>

                      <span
                        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                          active ? 'border-[#D4AF37]' : 'border-slate-400 dark:border-slate-600'
                        }`}
                      >
                        {active && <span className="w-2.5 h-2.5 rounded-full bg-[#D4AF37]" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Section 2: ميزات الفاتورة */}
            <div className="space-y-2">
              <h2 className="text-[13px] font-medium text-slate-500 dark:text-slate-400 px-2">
                ميزات الفاتورة
              </h2>
              <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                {(
                  [
                    {
                      key: 'enableGifts',
                      title: 'تفعيل الهدايا',
                      desc: 'السماح بإضافة مواد بسعر 0 وتُسجّل كهدية',
                      icon: Gift,
                      value: Boolean(state.settings.enableGifts),
                    },
                    {
                      key: 'enableDiscount',
                      title: 'تفعيل الخصم',
                      desc: 'إظهار حقل خصم ثابت من إجمالي الفاتورة',
                      icon: Tag,
                      value: state.settings.enableDiscount !== false,
                    },
                    {
                      key: 'showPreviousDebtOnPrint',
                      title: 'إظهار الديون السابقة',
                      desc: 'عرض ديون العميل السابقة في الفاتورة المطبوعة',
                      icon: Wallet,
                      value: state.settings.showPreviousDebtOnPrint !== false,
                    },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.key}
                      className="flex items-center justify-between gap-3 px-4 py-4"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <span className="w-11 h-11 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                          <Icon className="w-5 h-5" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-[15px] font-extrabold text-slate-900 dark:text-white">
                            {item.title}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                            {item.desc}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={item.value}
                        onClick={() => onUpdateSettings({ [item.key]: !item.value })}
                        className={`relative w-12 h-7 rounded-full border-2 transition-colors cursor-pointer shrink-0 ${
                          item.value
                            ? 'bg-[#D4AF37] border-[#D4AF37]'
                            : 'bg-slate-200 dark:bg-slate-700 border-slate-400/50 dark:border-slate-600'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                            item.value ? '-translate-x-5' : '-translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Section 3: سلوك الفاتورة */}
            <div className="space-y-2">
              <h2 className="text-[13px] font-medium text-slate-500 dark:text-slate-400 px-2">
                سلوك الفاتورة
              </h2>
              <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                {(
                  [
                    {
                      key: 'warnBelowCost',
                      title: 'تنبيه أقل من تكلفة الشراء',
                      desc: 'تنبيه عند بيع مادة بسعر أقل من سعر شرائها',
                      icon: AlertTriangle,
                      value: state.settings.warnBelowCost !== false,
                    },
                    {
                      key: 'warnLowStock',
                      title: 'تنبيه نقص المخزون',
                      desc: 'تنبيه عند بيع مادة بكمية أكبر من رصيدها الحالي',
                      icon: Archive,
                      value: state.settings.warnLowStock !== false,
                    },
                    {
                      key: 'mergeDuplicateItems',
                      title: 'منع تكرار المواد في الفاتورة',
                      desc: 'إضافة مادة موجودة تزيد كميتها بدل سطر جديد',
                      icon: Ban,
                      value: Boolean(state.settings.mergeDuplicateItems),
                    },
                    {
                      key: 'autoFillPaidAmount',
                      title: 'تعبئة الواصل تلقائياً',
                      desc: 'ملء مبلغ الواصل بقيمة المجموع تلقائياً عند إضافة المواد',
                      icon: Wand2,
                      value: state.settings.autoFillPaidAmount !== false,
                    },
                    {
                      key: 'autoSaveNewProducts',
                      title: 'حفظ المواد الجديدة تلقائياً',
                      desc: 'حفظ أي مادة جديدة في المخزن تلقائياً عند إضافتها للفاتورة',
                      icon: ClipboardCheck,
                      value: state.settings.autoSaveNewProducts !== false,
                    },
                    {
                      key: 'openAddProductOnUnknownBarcode',
                      title: 'فتح «إضافة مادة» عند مسح باركود غير مسجّل',
                      desc: '',
                      icon: QrCode,
                      value: state.settings.openAddProductOnUnknownBarcode !== false,
                    },
                    {
                      key: 'savePriceForUnpricedItems',
                      title: 'حفظ سعر البيع للمواد غير المسعّرة',
                      desc: 'عند بيع مادة بلا سعر، يُعرض خيار لحفظ سعرها',
                      icon: BookmarkPlus,
                      value: state.settings.savePriceForUnpricedItems !== false,
                    },
                    {
                      key: 'showOrganizerOnPrint',
                      title: 'إظهار اسم المنظم في الفاتورة',
                      desc: 'عرض اسم المنظم في أسفل الفاتورة المطبوعة',
                      icon: User,
                      value: state.settings.showOrganizerOnPrint !== false,
                    },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.key}
                      className="flex items-center justify-between gap-3 px-4 py-4"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <span className="w-11 h-11 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center shrink-0">
                          <Icon className="w-5 h-5" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-[15px] font-extrabold text-slate-900 dark:text-white leading-snug">
                            {item.title}
                          </div>
                          {item.desc && (
                            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                              {item.desc}
                            </div>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={item.value}
                        onClick={() => onUpdateSettings({ [item.key]: !item.value })}
                        className={`relative w-12 h-7 rounded-full border-2 transition-colors cursor-pointer shrink-0 ${
                          item.value
                            ? 'bg-[#D4AF37] border-[#D4AF37]'
                            : 'bg-slate-200 dark:bg-slate-700 border-slate-400/50 dark:border-slate-600'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                            item.value ? '-translate-x-5' : '-translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Sub-view: حول التطبيق */}
        {section === 'about' && (
          <div key="sec-about" className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 p-6 space-y-4 text-center">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/40 flex items-center justify-center font-extrabold text-2xl">
              ف
            </div>
            <div>
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                {state.settings.businessName}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {state.settings.businessSubtitle}
              </p>
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-4 space-y-1.5 text-right">
              <div>• يعمل دون إنترنت مع حفظ البيانات على جهازك بالدينار العراقي (د.ع).</div>
              <div>• فواتير بيع وشراء مرتبطة تلقائياً بالمخزون والصندوق والعملاء.</div>
              <div>• طباعة PDF وإيصالات حرارية بـ 5 قوالب وقراءة الباركود.</div>
              <div>• إدارة السندات والمرتجعات والتقارير والأرباح.</div>
            </div>
            <PWAInstallButton variant="button" businessName={state.settings.businessName} />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setSection('publishing')}
                className="min-h-[44px] px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer hover:border-[#D4AF37] border border-transparent"
              >
                <Package className="w-4 h-4 text-[#D4AF37]" />
                <span>تجهيز المتاجر و APK</span>
              </button>
              <button
                type="button"
                onClick={() => setSection('privacy_support')}
                className="min-h-[44px] px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer hover:border-[#D4AF37] border border-transparent"
              >
                <ShieldCheck className="w-4 h-4 text-[#D4AF37]" />
                <span>سياسة الخصوصية والدعم</span>
              </button>
            </div>
          </div>
        )}

        {/* Sub-view: النشر وتجهيز المتاجر */}
        {section === 'publishing' && (
          <div key="sec-publishing">
            <StorePublishingView
              businessName={state.settings.businessName}
              businessPhone={state.settings.phone}
              onOpenPrivacy={() => setSection('privacy_support')}
            />
          </div>
        )}

        {/* Sub-view: سياسة الخصوصية والدعم الفني */}
        {section === 'privacy_support' && (
          <div key="sec-privacy-support">
            <PrivacySupportView
              businessName={state.settings.businessName}
              businessPhone={state.settings.phone}
            />
          </div>
        )}

        {/* Sub-view: إبلاغ عن مشكلة */}
        {section === 'report' && (
          <div key="sec-report" className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 p-5 space-y-4 text-sm">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              اكتب وصف المشكلة أو الملاحظة لإرسالها عبر البريد الإلكتروني أو واتساب.
            </p>
            <textarea
              rows={4}
              value={issueText}
              onChange={(e) => setIssueText(e.target.value)}
              placeholder="اكتب تفاصيل المشكلة هنا..."
              className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs focus:outline-none focus:border-[#D4AF37]"
            />
            <div className="grid grid-cols-2 gap-3">
              <a
                href={`https://wa.me/?text=${encodeURIComponent(
                  `بلاغ من ${state.settings.businessName}: ${issueText.trim() || 'ملاحظة بخصوص التطبيق'}`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl"
              >
                <MessageCircle className="w-4 h-4" />
                <span>إرسال واتساب</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  const text = issueText.trim() || 'ملاحظة بخصوص التطبيق';
                  window.location.href = `mailto:?subject=${encodeURIComponent(`إبلاغ عن مشكلة - ${state.settings.businessName}`)}&body=${encodeURIComponent(text)}`;
                }}
                className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 text-xs font-extrabold text-[#050408] bg-[#D4AF37] hover:bg-[#E6C453] rounded-xl cursor-pointer"
              >
                <Mail className="w-4 h-4" />
                <span>إرسال بالبريد</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Theme Mode Picker Modal Sheet */}
      {themeSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 p-4"
          onClick={() => setThemeSheetOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200 dark:border-slate-800 p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-1">
              <h3 className="font-bold text-base text-slate-900 dark:text-white">اختر الوضع</h3>
              <button
                type="button"
                onClick={() => setThemeSheetOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                onUpdateSettings({ darkMode: false });
                setThemeSheetOpen(false);
              }}
              className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl border transition-colors cursor-pointer ${
                !state.settings.darkMode
                  ? 'border-[#D4AF37] bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408] font-bold'
                  : 'border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Sun className="w-4 h-4 text-[#F5D061]" />
                <span>فاتح</span>
              </span>
              {!state.settings.darkMode && <Check className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => {
                onUpdateSettings({ darkMode: true });
                setThemeSheetOpen(false);
              }}
              className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl border transition-colors cursor-pointer ${
                state.settings.darkMode
                  ? 'border-[#D4AF37] bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408] font-bold'
                  : 'border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Moon className="w-4 h-4 text-[#D4AF37]" />
                <span>داكن</span>
              </span>
              {state.settings.darkMode && <Check className="w-4 h-4" />}
            </button>
          </div>
        </div>
      )}

      {/* Date Format Picker Sheet */}
      {dateFormatSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 p-4"
          onClick={() => setDateFormatSheetOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200 dark:border-slate-800 p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-1">
              <h3 className="font-bold text-base text-slate-900 dark:text-white">تنسيق التاريخ</h3>
              <button
                type="button"
                onClick={() => setDateFormatSheetOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {DATE_FORMAT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setDateFormat(opt.id);
                  setDateFormatSheetOpen(false);
                }}
                className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl border text-xs sm:text-sm transition-colors cursor-pointer ${
                  dateFormat === opt.id
                    ? 'border-[#D4AF37] bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408] font-bold'
                    : 'border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                }`}
              >
                <span>{opt.label}</span>
                {dateFormat === opt.id && <Check className="w-4 h-4" />}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Paper Width Picker Sheet */}
      {paperWidthSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 p-4"
          onClick={() => setPaperWidthSheetOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200 dark:border-slate-800 p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-1">
              <h3 className="font-bold text-base text-slate-900 dark:text-white">عرض الورق</h3>
              <button
                type="button"
                onClick={() => setPaperWidthSheetOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {([80, 58] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => {
                  setPaperWidthMm(w);
                  setPaperWidthSheetOpen(false);
                }}
                className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl border text-sm transition-colors cursor-pointer ${
                  paperWidthMm === w
                    ? 'border-[#D4AF37] bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408] font-bold'
                    : 'border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                }`}
              >
                <span>{w} مم</span>
                {paperWidthMm === w && <Check className="w-4 h-4" />}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Bluetooth Printer Modal */}
      {printerModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 p-4"
          onClick={() => setPrinterModalOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200 dark:border-slate-800 p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-slate-900 dark:text-white">اختيار الطابعة</h3>
              <button
                type="button"
                onClick={() => setPrinterModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <button
              type="button"
              onClick={handleBluetoothScan}
              className="w-full py-2.5 px-4 text-xs font-bold text-[#F5D061] bg-[#0C0A14] hover:bg-[#140E24] border border-[#D4AF37]/35 rounded-xl flex items-center justify-center gap-2 cursor-pointer"
            >
              <Bluetooth className="w-4 h-4" />
              <span>البحث عن طابعة Bluetooth قريبة</span>
            </button>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
                أو اكتب اسم الطابعة يدوياً
              </label>
              <input
                type="text"
                value={printerManualInput}
                onChange={(e) => setPrinterManualInput(e.target.value)}
                placeholder="مثال: Xprinter XP-80T"
                className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-sm focus:outline-none focus:border-[#D4AF37]"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setPrinterName(printerManualInput.trim());
                  setPrinterModalOpen(false);
                }}
                className="flex-1 py-2.5 text-xs font-extrabold text-[#050408] bg-[#D4AF37] hover:bg-[#E6C453] rounded-xl cursor-pointer"
              >
                تأكيد الطابعة
              </button>
              <button
                type="button"
                onClick={() => {
                  setPrinterName('');
                  setPrinterManualInput('');
                  setPrinterModalOpen(false);
                }}
                className="px-3.5 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-xl cursor-pointer"
              >
                مسح
              </button>
            </div>
          </div>
        </div>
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
    </div>
  );
}
