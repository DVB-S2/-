import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  Bell,
  BellRing,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  CreditCard,
  Download,
  Edit3,
  ExternalLink,
  Lock,
  MessageCircle,
  PackageCheck,
  Printer,
  QrCode,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  Trash2,
  Truck,
  Unlock,
  User,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  CurrencyCode,
  DeliveryNotificationItem,
  DispatchStatus,
  DriverAccountProfile,
  InvoiceRecord,
  LedgerState,
  PublicDriverTask,
} from '../types/ledger';
import {
  buildWhatsAppTextUrl,
  formatDateAr,
  formatMoney,
  formatNumber,
} from '../utils/formatters';
import { DocumentQrCode } from './DocumentQrCode';
import {
  DriverWorkIdModal,
  compressPortraitPhoto,
  isWorkIdValidNow,
} from './DriverWorkIdModal';
import { PrintDocumentModal } from './PrintDocumentModal';

interface DispatchOrdersViewProps {
  state: LedgerState;
  currency: CurrencyCode;
  ownerKey: string;
  deliveryNotifications: DeliveryNotificationItem[];
  onMarkNotificationsRead: (notificationId?: string) => void;
  onBackToHome: () => void;
  onUpdateDispatch: (
    invoiceId: string,
    patch: Partial<
      Pick<
        InvoiceRecord,
        | 'carrierName'
        | 'stutaNumber'
        | 'driverPhone'
        | 'dispatchStatus'
        | 'dispatchedAt'
        | 'deliveredAt'
        | 'receiverName'
        | 'deliveryNote'
      >
    >
  ) => void;
  onRecordDriverIdFee?: (amountIQD: number, driverName: string, workIdNumber: string) => void;
}

const VEHICLE_OPTIONS = ['ستوتة', 'كيا حمل', 'بيك آب', 'تريلة / شاحنة كبيرة', 'أخرى'];

const STAGE_LABEL: Record<DispatchStatus, string> = {
  pending_load: 'بانتظار التحميل',
  loading: 'قيد التحميل',
  on_the_way: 'بالطريق (ستوتة/شاحنة)',
  delivered: 'تم التسليم',
};

const NEXT_STAGE: Record<DispatchStatus, DispatchStatus | null> = {
  pending_load: 'loading',
  loading: 'on_the_way',
  on_the_way: 'delivered',
  delivered: null,
};

const NEXT_STAGE_CTA: Record<DispatchStatus, string> = {
  pending_load: 'بدء التحميل',
  loading: 'انطلاق السائق بالطريق',
  on_the_way: 'تأكيد الاستلام',
  delivered: 'مكتمل',
};

export function DispatchOrdersView({
  state,
  currency,
  ownerKey,
  deliveryNotifications,
  onMarkNotificationsRead,
  onBackToHome,
  onUpdateDispatch,
  onRecordDriverIdFee,
}: DispatchOrdersViewProps) {
  const [activeSection, setActiveSection] = useState<'orders' | 'carriers'>('orders');
  const [filterStage, setFilterStage] = useState<'all' | DispatchStatus>('all');
  const [includeAllSales, setIncludeAllSales] = useState(false);
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [carrierInput, setCarrierInput] = useState('');
  const [stutaInput, setStutaInput] = useState('');
  const [driverPhoneInput, setDriverPhoneInput] = useState('');
  const [receiverInput, setReceiverInput] = useState('');
  const [deliveryNoteInput, setDeliveryNoteInput] = useState('');
  const [printInvoice, setPrintInvoice] = useState<InvoiceRecord | null>(null);

  // Registered Carriers Registry state
  const [drivers, setDrivers] = useState<DriverAccountProfile[]>([]);
  const [shopCode, setShopCode] = useState('');
  const [driversLoading, setDriversLoading] = useState(true);
  const [carrierNotice, setCarrierNotice] = useState<string | null>(null);
  const [carrierError, setCarrierError] = useState<string | null>(null);
  const [editingDriverId, setEditingDriverId] = useState<string | null>(null);
  const [confirmDeleteDriverId, setConfirmDeleteDriverId] = useState<string | null>(null);
  const [savingDriver, setSavingDriver] = useState(false);

  // Owner Carrier Form Fields
  const [drvFullName, setDrvFullName] = useState('');
  const [drvPhone, setDrvPhone] = useState('');
  const [drvPassword, setDrvPassword] = useState('');
  const [drvVehicleType, setDrvVehicleType] = useState('ستوتة');
  const [drvStutaNumber, setDrvStutaNumber] = useState('');
  const [drvNationalId, setDrvNationalId] = useState('');
  const [drvResidenceCard, setDrvResidenceCard] = useState('');
  const [drvLicenseNumber, setDrvLicenseNumber] = useState('');
  const [drvAddress, setDrvAddress] = useState('');
  const [drvEmergencyPhone, setDrvEmergencyPhone] = useState('');
  const [drvNotes, setDrvNotes] = useState('');
  const [drvBirthDate, setDrvBirthDate] = useState('');
  const [drvWorkLocation, setDrvWorkLocation] = useState(
    () => state.settings.businessName || 'شركة الفريداوي للحديد والصلب'
  );
  const [drvPhotoDataUrl, setDrvPhotoDataUrl] = useState('');
  const [drvApproved, setDrvApproved] = useState(true);

  const [workIdModalState, setWorkIdModalState] = useState<{
    driver: DriverAccountProfile;
    initialMode: 'issue' | 'preview';
  } | null>(null);

  const [generatingTaskId, setGeneratingTaskId] = useState<string | null>(null);
  const [activeDriverModal, setActiveDriverModal] = useState<{
    task: PublicDriverTask;
    driverUrl: string;
    driverHubUrl: string;
    invoice: InvoiceRecord;
  } | null>(null);
  const [showDriverAppInstaller, setShowDriverAppInstaller] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [driverTaskError, setDriverTaskError] = useState<string | null>(null);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });

  const rate = state.settings.usdToIqdRate || 1500;
  const unreadNotifications = useMemo(
    () => deliveryNotifications.filter((n) => !n.isRead),
    [deliveryNotifications]
  );

  const pendingDriversCount = useMemo(
    () => drivers.filter((d) => !d.isApprovedByOwner || d.status === 'pending_approval').length,
    [drivers]
  );

  const driverHubUrl = useMemo(() => {
    const querySuffix = shopCode ? `?shop=${encodeURIComponent(shopCode)}` : '';
    return typeof window !== 'undefined' && window.location.origin
      ? `${window.location.origin}/driver${querySuffix}`
      : `/driver${querySuffix}`;
  }, [shopCode]);

  const loadDrivers = useCallback(async () => {
    setDriversLoading(true);
    try {
      const res = await fetch(
        `/api/owner/drivers?workspaceKey=${encodeURIComponent(ownerKey)}`,
        { credentials: 'include', cache: 'no-store' }
      );
      const data = (await res.json()) as {
        ok?: boolean;
        shopCode?: string;
        drivers?: DriverAccountProfile[];
      };
      if (data.ok) {
        if (data.shopCode) setShopCode(data.shopCode);
        if (Array.isArray(data.drivers)) setDrivers(data.drivers);
      }
    } catch {
      // ignore offline
    } finally {
      setDriversLoading(false);
    }
  }, [ownerKey]);

  useEffect(() => {
    void loadDrivers();
  }, [loadDrivers]);

  const resetCarrierForm = () => {
    setEditingDriverId(null);
    setDrvFullName('');
    setDrvPhone('');
    setDrvPassword('');
    setDrvVehicleType('ستوتة');
    setDrvStutaNumber('');
    setDrvNationalId('');
    setDrvResidenceCard('');
    setDrvLicenseNumber('');
    setDrvAddress('');
    setDrvEmergencyPhone('');
    setDrvNotes('');
    setDrvBirthDate('');
    setDrvWorkLocation(state.settings.businessName || 'شركة الفريداوي للحديد والصلب');
    setDrvPhotoDataUrl('');
    setDrvApproved(true);
  };

  const startEditDriver = (drv: DriverAccountProfile) => {
    setEditingDriverId(drv.id);
    setDrvFullName(drv.fullName);
    setDrvPhone(drv.phoneDisplay || drv.phone);
    setDrvPassword('');
    setDrvVehicleType(drv.vehicleType || 'ستوتة');
    setDrvStutaNumber(drv.stutaNumber || '');
    setDrvNationalId(drv.nationalId || '');
    setDrvResidenceCard(drv.residenceCardNumber || '');
    setDrvLicenseNumber(drv.licenseNumber || '');
    setDrvAddress(drv.address || '');
    setDrvEmergencyPhone(drv.emergencyPhone || '');
    setDrvNotes(drv.notes || '');
    setDrvBirthDate(drv.birthDate || '');
    setDrvWorkLocation(
      drv.workLocation || state.settings.businessName || 'شركة الفريداوي للحديد والصلب'
    );
    setDrvPhotoDataUrl(drv.photoDataUrl || '');
    setDrvApproved(true);
    setActiveSection('carriers');
    setCarrierNotice(null);
    setCarrierError(null);
  };

  const handleSaveDriverAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDriver(true);
    setCarrierError(null);
    setCarrierNotice(null);
    try {
      const endpoint = editingDriverId
        ? `/api/owner/drivers/${encodeURIComponent(editingDriverId)}`
        : '/api/owner/drivers';
      const method = editingDriverId ? 'PUT' : 'POST';
      const res = await fetch(endpoint, {
        method,
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          workspaceKey: ownerKey,
          fullName: drvFullName,
          phone: drvPhone,
          ...(drvPassword.trim() ? { password: drvPassword.trim() } : {}),
          vehicleType: drvVehicleType,
          stutaNumber: drvStutaNumber,
          nationalId: drvNationalId,
          residenceCardNumber: drvResidenceCard,
          licenseNumber: drvLicenseNumber,
          address: drvAddress,
          emergencyPhone: drvEmergencyPhone,
          notes: drvNotes,
          birthDate: drvBirthDate,
          workLocation: drvWorkLocation,
          photoDataUrl: drvPhotoDataUrl,
          isApprovedByOwner: drvApproved,
          status: drvApproved ? 'active' : 'pending_approval',
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        shopCode?: string;
        driver?: DriverAccountProfile;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.driver) {
        setCarrierError(data.error || 'تعذر حفظ بيانات الناقل.');
        return;
      }
      if (data.shopCode) setShopCode(data.shopCode);
      setDrivers((prev) => {
        const exists = prev.some((d) => d.id === data.driver!.id);
        return exists
          ? prev.map((d) => (d.id === data.driver!.id ? data.driver! : d))
          : [data.driver!, ...prev];
      });
      setCarrierNotice(
        data.driver.isApprovedByOwner
          ? `تم حفظ معلومات الناقل «${data.driver.fullName}» وتفعيل فتح التطبيق له بنجاح!`
          : `تم حفظ معلومات الناقل «${data.driver.fullName}» (التطبيق ما زال مقفلاً حتى يتم تفعيله).`
      );
      resetCarrierForm();
    } catch {
      setCarrierError('تعذر الاتصال بالخادم لحفظ بيانات الناقل.');
    } finally {
      setSavingDriver(false);
    }
  };

  const handleToggleDriverApproval = async (drv: DriverAccountProfile, approve: boolean) => {
    setCarrierError(null);
    setCarrierNotice(null);
    try {
      const res = await fetch(`/api/owner/drivers/${encodeURIComponent(drv.id)}`, {
        method: 'PUT',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          workspaceKey: ownerKey,
          isApprovedByOwner: approve,
          status: approve ? 'active' : 'suspended',
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        driver?: DriverAccountProfile;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.driver) {
        setCarrierError(data.error || 'تعذر تغيير حالة الناقل.');
        return;
      }
      setDrivers((prev) => prev.map((d) => (d.id === data.driver!.id ? data.driver! : d)));
      setCarrierNotice(
        approve
          ? `تم تفعيل وفتح تطبيق الناقل لـ «${data.driver.fullName}».`
          : `تم قفل وإيقاف دخول «${data.driver.fullName}» مؤقتاً.`
      );
    } catch {
      setCarrierError('تعذر الاتصال بالخادم.');
    }
  };

  const handleDeleteDriver = async (driverId: string) => {
    setCarrierError(null);
    try {
      const res = await fetch(
        `/api/owner/drivers/${encodeURIComponent(driverId)}?workspaceKey=${encodeURIComponent(ownerKey)}`,
        {
          method: 'DELETE',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({ workspaceKey: ownerKey }),
        }
      );
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setCarrierError(data.error || 'تعذر حذف الناقل.');
        return;
      }
      setDrivers((prev) => prev.filter((d) => d.id !== driverId));
      setConfirmDeleteDriverId(null);
      if (editingDriverId === driverId) resetCarrierForm();
    } catch {
      setCarrierError('تعذر الاتصال بالخادم لحذف الناقل.');
    }
  };

  const dispatchInvoices = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.invoices
      .filter((inv) => {
        if (inv.type !== 'sale') return false;
        const hasDispatchInfo = Boolean(
          inv.dispatchStatus || inv.carrierName || inv.stutaNumber || inv.driverPhone
        );
        if (!includeAllSales && !hasDispatchInfo) return false;
        const status: DispatchStatus = inv.dispatchStatus || 'pending_load';
        if (filterStage !== 'all' && status !== filterStage) return false;
        if (!q) return true;
        return (
          inv.invoiceNumber.toLowerCase().includes(q) ||
          inv.partyName.toLowerCase().includes(q) ||
          (inv.carrierName?.toLowerCase().includes(q) ?? false) ||
          (inv.stutaNumber?.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [state.invoices, includeAllSales, filterStage, query]);

  const counts = useMemo(() => {
    const map: Record<DispatchStatus, number> = {
      pending_load: 0,
      loading: 0,
      on_the_way: 0,
      delivered: 0,
    };
    for (const inv of state.invoices) {
      if (inv.type !== 'sale') continue;
      if (!includeAllSales && !inv.dispatchStatus && !inv.carrierName && !inv.stutaNumber) continue;
      const st = inv.dispatchStatus || 'pending_load';
      map[st] += 1;
    }
    return map;
  }, [state.invoices, includeAllSales]);

  const startEditing = (inv: InvoiceRecord) => {
    setEditingId(inv.id);
    setCarrierInput(inv.carrierName || '');
    setStutaInput(inv.stutaNumber || '');
    setDriverPhoneInput(inv.driverPhone || '');
    setReceiverInput(inv.receiverName || '');
    setDeliveryNoteInput(inv.deliveryNote || '');
  };

  const saveEditing = (inv: InvoiceRecord) => {
    onUpdateDispatch(inv.id, {
      carrierName: carrierInput.trim() || undefined,
      stutaNumber: stutaInput.trim() || undefined,
      driverPhone: driverPhoneInput.trim() || undefined,
      receiverName: receiverInput.trim() || undefined,
      deliveryNote: deliveryNoteInput.trim() || undefined,
      dispatchStatus: inv.dispatchStatus || 'pending_load',
    });
    setEditingId(null);
  };

  const advanceStage = (inv: InvoiceRecord) => {
    const current: DispatchStatus = inv.dispatchStatus || 'pending_load';
    const next = NEXT_STAGE[current];
    if (!next) return;
    const nowIso = new Date().toISOString();
    onUpdateDispatch(inv.id, {
      dispatchStatus: next,
      dispatchedAt: next === 'on_the_way' ? inv.dispatchedAt || nowIso : inv.dispatchedAt,
      deliveredAt: next === 'delivered' ? nowIso : inv.deliveredAt,
    });
  };

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setCopiedId(null);
    }
  };

  const handleRequestBrowserNotifs = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const perm = await Notification.requestPermission();
      setNotifPermission(perm);
    } catch {
      // ignore
    }
  };

  const handleCreateDriverTask = async (inv: InvoiceRecord) => {
    setGeneratingTaskId(inv.id);
    setDriverTaskError(null);
    try {
      const party = inv.partyId
        ? state.parties.find((p) => p.id === inv.partyId) ?? null
        : null;
      const matchedDriver =
        drivers.find(
          (d) =>
            (inv.driverPhone && d.phoneDisplay === inv.driverPhone) ||
            (inv.carrierName && d.fullName.trim() === inv.carrierName.trim())
        ) ?? null;

      const res = await fetch('/api/driver/tasks', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          workspaceKey: ownerKey,
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          partyName: inv.partyName,
          partyPhone: party?.phone || '',
          cityOrArea: party?.cityOrArea || '',
          businessName: state.settings.businessName,
          businessPhone: state.settings.phone || '',
          carrierName: inv.carrierName || matchedDriver?.fullName || '',
          stutaNumber: inv.stutaNumber || matchedDriver?.stutaNumber || '',
          driverPhone: inv.driverPhone || matchedDriver?.phoneDisplay || '',
          assignedDriverId: matchedDriver?.id || null,
          status: inv.dispatchStatus || 'pending_load',
          receiverName: inv.receiverName || '',
          deliveryNote: inv.deliveryNote || '',
          dispatchedAt: inv.dispatchedAt || null,
          deliveredAt: inv.deliveredAt || null,
          items: inv.items.map((it) => ({
            productName: it.productName,
            quantity: it.quantity,
            spec: it.spec,
            note: it.note,
          })),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        shopCode?: string;
        task?: PublicDriverTask;
        driverUrl?: string;
        driverHubUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.task || !data.driverUrl) {
        setDriverTaskError(data.error || 'تعذر تجهيز رابط تطبيق الناقل لهذه الفاتورة.');
        return;
      }
      if (data.shopCode) setShopCode(data.shopCode);
      setActiveDriverModal({
        task: data.task,
        driverUrl: data.driverUrl,
        driverHubUrl: data.driverHubUrl || driverHubUrl,
        invoice: inv,
      });
    } catch {
      setDriverTaskError('تعذر الاتصال بالخادم لإرسال الطلب لتطبيق الناقل.');
    } finally {
      setGeneratingTaskId(null);
    }
  };

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-[#F6F4FA] dark:bg-[#050408] text-[#0C0A14] dark:text-[#F7F5FB] flex flex-col"
    >
      <header className="sticky top-0 z-30 h-16 bg-white/95 dark:bg-[#0C0A14]/95 backdrop-blur border-b border-[#DDD6EB]/80 dark:border-[#241B3A] px-4">
        <div className="max-w-4xl mx-auto h-full flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBackToHome}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0C0A14] dark:text-[#E5E7EB] bg-[#EEEAF6] dark:bg-[#141022] hover:bg-[#DDD6EB] dark:hover:bg-[#211936] rounded-xl cursor-pointer shrink-0"
            >
              <ArrowRight className="w-4 h-4 text-[#9A7214] dark:text-[#F5D061]" />
              <span>الرئيسية</span>
            </button>
            <h1 className="font-extrabold text-sm sm:text-base flex items-center gap-2 truncate">
              <Truck className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span className="truncate">أوامر التحميل وسجل الناقلين</span>
            </h1>
          </div>

          {activeSection === 'orders' && (
            <label className="inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={includeAllSales}
                onChange={(e) => setIncludeAllSales(e.target.checked)}
                className="rounded border-slate-400 text-[#D4AF37]"
              />
              <span>إظهار كل المبيعات</span>
            </label>
          )}
        </div>
      </header>

      <main className="flex-1 w-full max-w-4xl mx-auto px-4 py-5 space-y-5">
        {/* Separate Carrier App Hub Card */}
        <section className="bg-[#0C0A14] text-[#F7F5FB] border border-[#7C3AED]/50 rounded-[24px] p-4 sm:p-5 space-y-3 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-[#140E24] border border-[#D4AF37]/45 text-[#F5D061] flex items-center justify-center shrink-0">
                <Smartphone className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-extrabold text-white">
                  تطبيق الناقل المنفصل وإدارة حسابات السائقين
                </h2>
                <p className="text-[11px] sm:text-xs text-[#C4B5FD] mt-0.5">
                  لا ينفتح تطبيق الناقل إلا بعد أن تضيف معلومات الناقل الكاملة وتفعّل حسابه من تبويب «سجل وحسابات الناقلين».
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {shopCode && (
                <button
                  type="button"
                  onClick={() => void handleCopy(shopCode, 'shopcode')}
                  className="min-h-[42px] px-3.5 rounded-xl bg-[#140E24] border border-[#D4AF37]/50 text-xs font-extrabold text-[#F5D061] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {copiedId === 'shopcode' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span>تم النسخ: {shopCode}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span dir="ltr">كود التاجر: {shopCode}</span>
                    </>
                  )}
                </button>
              )}

              {notifPermission === 'default' && (
                <button
                  type="button"
                  onClick={() => void handleRequestBrowserNotifs()}
                  className="min-h-[42px] px-3.5 rounded-xl bg-[#140E24] border border-[#7C3AED]/60 hover:border-[#D4AF37] text-xs font-extrabold text-[#C4B5FD] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <BellRing className="w-4 h-4 text-[#F5D061]" />
                  <span>تنبيهات الهاتف</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowDriverAppInstaller(true)}
                className="min-h-[42px] px-4 rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <QrCode className="w-4 h-4" />
                <span>تثبيت التطبيق / APK</span>
              </button>
            </div>
          </div>
        </section>

        {/* Top Segmented Section Switch: Dispatch Orders vs Carrier Registry */}
        <div className="grid grid-cols-2 gap-2.5 p-1.5 rounded-2xl bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A]">
          <button
            type="button"
            onClick={() => setActiveSection('orders')}
            className={`min-h-[46px] px-4 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
              activeSection === 'orders'
                ? 'bg-[#D4AF37] text-[#050408]'
                : 'text-[#4B5563] dark:text-[#C4B5FD] hover:text-black dark:hover:text-white'
            }`}
          >
            <Truck className="w-4 h-4" />
            <span>أوامر التحميل والتوصيل ({dispatchInvoices.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSection('carriers')}
            className={`min-h-[46px] px-4 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
              activeSection === 'carriers'
                ? 'bg-[#7C3AED] text-white'
                : 'text-[#4B5563] dark:text-[#C4B5FD] hover:text-black dark:hover:text-white'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>سجل وحسابات الناقلين ({drivers.length})</span>
            {pendingDriversCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-amber-400 text-[#050408] text-[11px] font-extrabold tabular-nums">
                {pendingDriversCount} بانتظار التفعيل
              </span>
            )}
          </button>
        </div>

        {/* SECTION A: CARRIER REGISTRY & APPROVAL MANAGER */}
        {activeSection === 'carriers' && (
          <div className="space-y-5">
            {carrierError && (
              <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 px-4 py-3 text-xs font-bold text-rose-800 dark:text-rose-200">
                {carrierError}
              </div>
            )}
            {carrierNotice && (
              <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-400 dark:border-emerald-700 px-4 py-3 text-xs font-extrabold text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>{carrierNotice}</span>
              </div>
            )}

            {/* Add / Edit Complete Carrier Info Form */}
            <section className="bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#7C3AED]/50 rounded-[24px] p-5 space-y-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <UserPlus className="w-5 h-5 text-[#D4AF37]" />
                  <div>
                    <h2 className="text-sm sm:text-base font-extrabold">
                      {editingDriverId
                        ? 'تعديل وإكمال معلومات الناقل وتفعيله'
                        : 'إضافة معلومات ناقل جديد وفتح التطبيق له'}
                    </h2>
                    <p className="text-xs text-[#6B7280] dark:text-[#A699C2]">
                      أدخل المعلومات الكاملة للناقل؛ وعند تفعيله يستطيع الناقل تسجيل الدخول وفتح تطبيقه فوراً.
                    </p>
                  </div>
                </div>
                {editingDriverId && (
                  <button
                    type="button"
                    onClick={resetCarrierForm}
                    className="min-h-[38px] px-3 rounded-xl bg-[#EEEAF6] dark:bg-[#141022] text-xs font-bold cursor-pointer"
                  >
                    إضافة ناقل جديد بدل التعديل
                  </button>
                )}
              </div>

              <form onSubmit={(e) => void handleSaveDriverAccount(e)} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-bold">الاسم الكامل للناقل *</span>
                  <input
                    type="text"
                    required
                    value={drvFullName}
                    onChange={(e) => setDrvFullName(e.target.value)}
                    placeholder="الاسم الثلاثي للناقل"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F6F4FA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold">رقم الهاتف (للدخول) *</span>
                  <input
                    type="tel"
                    dir="ltr"
                    required
                    value={drvPhone}
                    onChange={(e) => setDrvPhone(e.target.value)}
                    placeholder="0770 000 0000"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F6F4FA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm outline-none text-right tabular-nums"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold">
                    {editingDriverId ? 'كلمة مرور جديدة (اتركها فارغة للإبقاء)' : 'كلمة مرور / رمز الدخول (اختياري)'}
                  </span>
                  <input
                    type="text"
                    value={drvPassword}
                    onChange={(e) => setDrvPassword(e.target.value)}
                    placeholder="4 أحرف/أرقام أو فارغ ليختارها الناقل"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F6F4FA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold">نوع المركبة</span>
                  <select
                    value={drvVehicleType}
                    onChange={(e) => setDrvVehicleType(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#F6F4FA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm outline-none"
                  >
                    {VEHICLE_OPTIONS.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold">رقم الستوتة / اللوحة</span>
                  <input
                    type="text"
                    value={drvStutaNumber}
                    onChange={(e) => setDrvStutaNumber(e.target.value)}
                    placeholder="مثال: 12458 بغداد"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F6F4FA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold">رقم البطاقة الوطنية / الهوية</span>
                  <input
                    type="text"
                    dir="ltr"
                    value={drvNationalId}
                    onChange={(e) => setDrvNationalId(e.target.value)}
                    placeholder="رقم البطاقة الوطنية"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F6F4FA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm outline-none text-right tabular-nums"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold">رقم بطاقة السكن</span>
                  <input
                    type="text"
                    dir="ltr"
                    value={drvResidenceCard}
                    onChange={(e) => setDrvResidenceCard(e.target.value)}
                    placeholder="رقم بطاقة السكن"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F6F4FA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm outline-none text-right tabular-nums"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold">رقم إجازة السوق</span>
                  <input
                    type="text"
                    dir="ltr"
                    value={drvLicenseNumber}
                    onChange={(e) => setDrvLicenseNumber(e.target.value)}
                    placeholder="رقم الإجازة"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F6F4FA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm outline-none text-right tabular-nums"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold">هاتف الطوارئ / البديل</span>
                  <input
                    type="tel"
                    dir="ltr"
                    value={drvEmergencyPhone}
                    onChange={(e) => setDrvEmergencyPhone(e.target.value)}
                    placeholder="رقم قريب أو بديل"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F6F4FA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm outline-none text-right tabular-nums"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold">المواليد (لهوية العمل)</span>
                  <input
                    type="text"
                    value={drvBirthDate}
                    onChange={(e) => setDrvBirthDate(e.target.value)}
                    placeholder="مثال: 1994/05/12 أو 1994"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F6F4FA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm outline-none tabular-nums"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold">مكان العمل (لهوية العمل)</span>
                  <input
                    type="text"
                    value={drvWorkLocation}
                    onChange={(e) => setDrvWorkLocation(e.target.value)}
                    placeholder="شركة الفريداوي للحديد والصلب"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F6F4FA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm outline-none"
                  />
                </label>

                <div className="block space-y-1">
                  <span className="text-xs font-bold block">صورة السائق (للهوية)</span>
                  <div className="flex items-center gap-2.5">
                    <div className="w-11 h-11 rounded-xl border border-[#D4AF37]/50 bg-[#EEEAF6] dark:bg-[#050408] overflow-hidden flex items-center justify-center shrink-0">
                      {drvPhotoDataUrl ? (
                        <img
                          src={drvPhotoDataUrl}
                          alt="صورة السائق"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <User className="w-5 h-5 text-[#7F7399]" />
                      )}
                    </div>
                    <label className="flex-1 min-h-[44px] px-3 rounded-xl bg-[#140E24] border border-[#7C3AED]/60 hover:border-[#D4AF37] text-xs font-bold text-[#F5D061] inline-flex items-center justify-center gap-1.5 cursor-pointer">
                      <Camera className="w-4 h-4" />
                      <span>{drvPhotoDataUrl ? 'تغيير الصورة' : 'رفع صورة السائق'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (f) {
                            const compressed = await compressPortraitPhoto(f);
                            if (compressed) setDrvPhotoDataUrl(compressed);
                          }
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>

                <label className="sm:col-span-2 block space-y-1">
                  <span className="text-xs font-bold">العنوان / السكن الكامل</span>
                  <input
                    type="text"
                    value={drvAddress}
                    onChange={(e) => setDrvAddress(e.target.value)}
                    placeholder="المحافظة — المنطقة — أقرب نقطة دالة"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F6F4FA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold">ملاحظات خاصة بالناقل</span>
                  <input
                    type="text"
                    value={drvNotes}
                    onChange={(e) => setDrvNotes(e.target.value)}
                    placeholder="أي ملاحظات إدارية"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F6F4FA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm outline-none"
                  />
                </label>

                <div className="sm:col-span-2 lg:col-span-3 pt-1 flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E7EB] dark:border-[#241B3A]">
                  <label className="inline-flex items-center gap-2.5 cursor-pointer py-2">
                    <input
                      type="checkbox"
                      checked={drvApproved}
                      onChange={(e) => setDrvApproved(e.target.checked)}
                      className="w-4 h-4 rounded accent-[#D4AF37]"
                    />
                    <span className="text-xs sm:text-sm font-extrabold">
                      تفعيل وفتح تطبيق الناقل لهذا السائق فور الحفظ
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={savingDriver}
                    className="min-h-[46px] px-6 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs sm:text-sm font-extrabold cursor-pointer disabled:opacity-60"
                  >
                    {savingDriver
                      ? 'جارٍ الحفظ...'
                      : editingDriverId
                        ? 'حفظ المعلومات واعتماد فتح التطبيق'
                        : 'إضافة الناقل وحفظ معلوماته'}
                  </button>
                </div>
              </form>
            </section>

            {/* Carriers Directory List */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold">الناقلون المسجلون وطلبات التفعيل</h3>
                <span className="text-xs text-[#6B7280] dark:text-[#A699C2] tabular-nums">
                  الإجمالي: {drivers.length}
                </span>
              </div>

              {driversLoading ? (
                <div className="h-32 rounded-3xl bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] animate-pulse" />
              ) : drivers.length === 0 ? (
                <div className="bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-3xl p-8 text-center text-xs sm:text-sm text-[#6B7280] dark:text-[#A699C2]">
                  لا يوجد ناقلون مسجلون بعد. أضف معلومات أول ناقل في النموذج أعلاه ليتمكن من فتح تطبيقه.
                </div>
              ) : (
                <div className="space-y-3">
                  {drivers.map((drv) => {
                    const isOpen = drv.isApprovedByOwner && drv.status === 'active';
                    const hasWorkId = Boolean(drv.workIdNumber && drv.workIdExpiresAt);
                    const workIdValid = isWorkIdValidNow(drv);
                    return (
                      <div
                        key={drv.id}
                        className={`bg-white dark:bg-[#0C0A14] border rounded-3xl p-4 space-y-3 shadow-sm ${
                          !isOpen
                            ? 'border-amber-400/70 dark:border-[#D4AF37]/60'
                            : 'border-[#DDD6EB] dark:border-[#241B3A]'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="flex items-start gap-3">
                            <div className="w-12 h-14 rounded-2xl border border-[#D4AF37]/50 bg-[#EEEAF6] dark:bg-[#140E24] overflow-hidden flex items-center justify-center shrink-0">
                              {drv.photoDataUrl ? (
                                <img
                                  src={drv.photoDataUrl}
                                  alt={drv.fullName}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <User className="w-6 h-6 text-[#7F7399]" />
                              )}
                            </div>

                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-extrabold text-sm sm:text-base">{drv.fullName}</span>
                                {isOpen ? (
                                  <span className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-600 dark:text-emerald-400">
                                    <ShieldCheck className="w-4 h-4" />
                                    <span>التطبيق مفتوح ومفعّل</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-xs font-extrabold text-amber-600 dark:text-[#F5D061]">
                                    <Lock className="w-3.5 h-3.5" />
                                    <span>
                                      {drv.status === 'suspended'
                                        ? 'مقفل (موقوف من الإدارة)'
                                        : 'مقفل — بانتظار إكمال المعلومات والتفعيل'}
                                    </span>
                                  </span>
                                )}

                                {hasWorkId && (
                                  <span
                                    className={`inline-flex items-center gap-1 text-[11px] font-extrabold ${
                                      workIdValid
                                        ? 'text-[#9A7214] dark:text-[#F5D061]'
                                        : 'text-rose-500'
                                    }`}
                                  >
                                    <BadgeCheck className="w-3.5 h-3.5" />
                                    <span>
                                      {workIdValid
                                        ? `هوية عمل سارية حتى ${formatDateAr(drv.workIdExpiresAt!)}`
                                        : 'هوية العمل منتهية الصلاحية'}
                                    </span>
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-[#6B7280] dark:text-[#A699C2] flex flex-wrap items-center gap-2 tabular-nums">
                                <span dir="ltr" className="font-mono font-bold text-[#0C0A14] dark:text-[#F5D061]">
                                  {drv.phoneDisplay || drv.phone}
                                </span>
                                <span>·</span>
                                <span>{drv.vehicleType}</span>
                                {drv.stutaNumber && (
                                  <>
                                    <span>·</span>
                                    <span>لوحة/ستوتة: {drv.stutaNumber}</span>
                                  </>
                                )}
                                {drv.workIdNumber && (
                                  <>
                                    <span>·</span>
                                    <span dir="ltr" className="font-mono text-[#7C3AED] dark:text-[#C4B5FD]">
                                      {drv.workIdNumber}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setWorkIdModalState({
                                  driver: drv,
                                  initialMode: hasWorkId ? 'preview' : 'issue',
                                })
                              }
                              className="min-h-[38px] px-3.5 rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              <span>
                                {hasWorkId ? 'عرض / طباعة هوية العمل' : 'إصدار هوية عمل (15,000 د.ع)'}
                              </span>
                            </button>

                            {isOpen ? (
                              <button
                                type="button"
                                onClick={() => void handleToggleDriverApproval(drv, false)}
                                className="min-h-[38px] px-3 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Lock className="w-3.5 h-3.5" />
                                <span>قفل التطبيق</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void handleToggleDriverApproval(drv, true)}
                                className="min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Unlock className="w-3.5 h-3.5" />
                                <span>تفعيل وفتح التطبيق</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => startEditDriver(drv)}
                              className="min-h-[38px] px-3 rounded-xl bg-[#EEEAF6] dark:bg-[#141022] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5 text-[#D4AF37]" />
                              <span>إكمال / تعديل</span>
                            </button>

                            {confirmDeleteDriverId === drv.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteDriver(drv.id)}
                                  className="min-h-[38px] px-3 rounded-xl bg-rose-600 text-white text-xs font-extrabold cursor-pointer"
                                >
                                  تأكيد الحذف
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteDriverId(null)}
                                  className="min-h-[38px] px-2.5 rounded-xl bg-[#EEEAF6] dark:bg-[#141022] text-xs font-bold cursor-pointer"
                                >
                                  إلغاء
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteDriverId(drv.id)}
                                className="min-h-[38px] px-2.5 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs font-bold inline-flex items-center justify-center cursor-pointer"
                                aria-label="حذف الناقل"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Complete Identity Info Grid */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] bg-[#F3EFFA] dark:bg-[#09070F] border border-[#E5E7EB] dark:border-[#241B3A] rounded-2xl p-3 tabular-nums">
                          <div>
                            <span className="text-[#6B7280] dark:text-[#A699C2]">المواليد: </span>
                            <strong>{drv.birthDate || '—'}</strong>
                          </div>
                          <div>
                            <span className="text-[#6B7280] dark:text-[#A699C2]">مكان العمل: </span>
                            <strong>{drv.workLocation || '—'}</strong>
                          </div>
                          <div>
                            <span className="text-[#6B7280] dark:text-[#A699C2]">الوطنية: </span>
                            <strong>{drv.nationalId || '—'}</strong>
                          </div>
                          <div>
                            <span className="text-[#6B7280] dark:text-[#A699C2]">الإجازة: </span>
                            <strong>{drv.licenseNumber || '—'}</strong>
                          </div>
                          <div>
                            <span className="text-[#6B7280] dark:text-[#A699C2]">السكن: </span>
                            <strong>{drv.residenceCardNumber || '—'}</strong>
                          </div>
                          <div>
                            <span className="text-[#6B7280] dark:text-[#A699C2]">الطوارئ: </span>
                            <strong dir="ltr">{drv.emergencyPhone || '—'}</strong>
                          </div>
                          {drv.address && (
                            <div className="col-span-2 sm:col-span-2">
                              <span className="text-[#6B7280] dark:text-[#A699C2]">العنوان: </span>
                              <strong>{drv.address}</strong>
                            </div>
                          )}
                          {drv.notes && (
                            <div className="col-span-2 sm:col-span-4">
                              <span className="text-[#6B7280] dark:text-[#A699C2]">ملاحظة: </span>
                              <strong>{drv.notes}</strong>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* SECTION B: DISPATCH ORDERS & LIVE ALERTS */}
        {activeSection === 'orders' && (
          <>
            {driverTaskError && (
              <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 px-4 py-3 text-xs font-bold text-rose-800 dark:text-rose-200">
                {driverTaskError}
              </div>
            )}

            {/* Live Delivery Notifications Feed */}
            {deliveryNotifications.length > 0 && (
              <section className="bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-[24px] overflow-hidden shadow-sm">
                <div className="px-4 sm:px-5 py-3.5 border-b border-[#E5E7EB] dark:border-[#241B3A] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Bell className="w-4 h-4 text-[#D4AF37]" />
                    <h2 className="text-sm font-extrabold">
                      إشعارات الوصول الواردة من الناقلين
                    </h2>
                    {unreadNotifications.length > 0 && (
                      <span className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        · {unreadNotifications.length} جديد
                      </span>
                    )}
                  </div>

                  {unreadNotifications.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onMarkNotificationsRead()}
                      className="min-h-[36px] px-3 rounded-xl bg-[#EEEAF6] dark:bg-[#141022] text-xs font-bold text-[#0C0A14] dark:text-[#F5D061] hover:opacity-90 cursor-pointer"
                    >
                      تحديد الكل كمقروء
                    </button>
                  )}
                </div>

                <div className="divide-y divide-[#E5E7EB] dark:divide-[#1E1733] max-h-80 overflow-y-auto">
                  {deliveryNotifications.slice(0, 15).map((ntf) => (
                    <div
                      key={ntf.id}
                      className={`px-4 sm:px-5 py-3.5 flex flex-wrap items-start justify-between gap-3 ${
                        !ntf.isRead ? 'bg-emerald-500/5 dark:bg-emerald-500/10' : ''
                      }`}
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <CheckCircle2
                            className={`w-4 h-4 shrink-0 ${
                              ntf.eventType === 'delivered' ? 'text-emerald-500' : 'text-[#D4AF37]'
                            }`}
                          />
                          <span className="text-xs sm:text-sm font-extrabold">{ntf.message}</span>
                        </div>
                        <div className="text-[11px] text-[#6B7280] dark:text-[#A699C2] flex flex-wrap items-center gap-2 tabular-nums">
                          <span>{formatDateAr(ntf.createdAt)}</span>
                          {ntf.stutaNumber && <span>· ستوتة {ntf.stutaNumber}</span>}
                          {ntf.deliveryNote && <span>· ملاحظة: {ntf.deliveryNote}</span>}
                        </div>
                        {ntf.proofPhoto && (
                          <div className="pt-1.5">
                            <img
                              src={ntf.proofPhoto}
                              alt="صورة إثبات التسليم"
                              className="h-24 rounded-xl border border-[#DDD6EB] dark:border-[#241B3A] object-cover"
                            />
                          </div>
                        )}
                      </div>

                      {!ntf.isRead && (
                        <button
                          type="button"
                          onClick={() => onMarkNotificationsRead(ntf.id)}
                          className="min-h-[36px] px-3 rounded-xl bg-emerald-600 text-white text-[11px] font-extrabold shrink-0 cursor-pointer"
                        >
                          تمت المراجعة
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Stage Filter Strip */}
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'all', label: 'الكل' },
                  { id: 'pending_load', label: `بانتظار التحميل (${counts.pending_load})` },
                  { id: 'loading', label: `قيد التحميل (${counts.loading})` },
                  { id: 'on_the_way', label: `بالطريق (${counts.on_the_way})` },
                  { id: 'delivered', label: `تم التسليم (${counts.delivered})` },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setFilterStage(chip.id)}
                  className={`px-3.5 py-2 rounded-2xl text-xs font-extrabold transition-colors cursor-pointer ${
                    filterStage === chip.id
                      ? 'bg-[#140E24] text-[#F5D061] border border-[#7C3AED] shadow-[0_3px_12px_rgba(124,58,237,0.2)]'
                      : 'bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] text-[#4B5563] dark:text-[#C4B5FD]'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {/* Search */}
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A]">
              <Search className="w-4 h-4 text-[#6B7280] shrink-0" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="بحث برقم الفاتورة، اسم الزبون، السائق، أو رقم الستوتة..."
                className="w-full bg-transparent text-xs sm:text-sm outline-none"
              />
            </div>

            {/* Dispatch Cards */}
            {dispatchInvoices.length === 0 ? (
              <div className="bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-3xl p-8 text-center text-sm text-[#6B7280] dark:text-[#A699C2] space-y-2">
                <div>لا توجد أوامر تحميل ضمن هذا الفلتر حالياً.</div>
                {!includeAllSales && (
                  <button
                    type="button"
                    onClick={() => setIncludeAllSales(true)}
                    className="text-xs font-extrabold text-[#9A7214] dark:text-[#F5D061] underline cursor-pointer"
                  >
                    عرض جميع فواتير المبيعات لتعيين سائق أو إرسالها لتطبيق الناقل
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {dispatchInvoices.map((inv) => {
                  const stage: DispatchStatus = inv.dispatchStatus || 'pending_load';
                  const party = inv.partyId
                    ? state.parties.find((p) => p.id === inv.partyId) ?? null
                    : null;
                  const isEditing = editingId === inv.id;
                  const totalUnits = inv.items.reduce((sum, item) => sum + item.quantity, 0);

                  const whatsappDispatchMsg = `تحية طيبة أستاذ ${inv.partyName}،\nنود إبلاغكم بأن طلبكم (فاتورة #${inv.invoiceNumber}) بحالة: *${STAGE_LABEL[stage]}*${
                    inv.carrierName ? `\nالناقل/السائق: ${inv.carrierName}` : ''
                  }${inv.stutaNumber ? `\nرقم الستوتة/الشاحنة: ${inv.stutaNumber}` : ''}${
                    inv.driverPhone ? `\nهاتف السائق: ${inv.driverPhone}` : ''
                  }\nشكراً لتعاملكم مع ${state.settings.businessName}.`;

                  return (
                    <div
                      key={inv.id}
                      className="bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-3xl p-4 space-y-3 shadow-sm"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-extrabold text-sm">
                              فاتورة #{inv.invoiceNumber}
                            </span>
                            <span
                              className={`text-xs font-bold ${
                                stage === 'delivered'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-[#9A7214] dark:text-[#F5D061]'
                              }`}
                            >
                              · {STAGE_LABEL[stage]}
                            </span>
                          </div>
                          <div className="text-xs text-[#6B7280] dark:text-[#A699C2] tabular-nums">
                            الزبون: <strong className="text-[#0C0A14] dark:text-white">{inv.partyName}</strong> ·{' '}
                            {formatDateAr(inv.date)} · {formatNumber(totalUnits)} قطعة
                          </div>
                        </div>

                        <div className="text-left tabular-nums">
                          <div className="text-sm font-extrabold">
                            {formatMoney(inv.totalIQD, currency, rate)}
                          </div>
                          {inv.deliveredAt && (
                            <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold">
                              سُلّمت {formatDateAr(inv.deliveredAt)}
                            </div>
                          )}
                        </div>
                      </div>

                      {!isEditing ? (
                        <div className="flex flex-wrap items-center gap-3 text-xs bg-[#F3EFFA] dark:bg-[#09070F] rounded-2xl px-3.5 py-2.5 border border-[#E5E7EB] dark:border-[#241B3A]">
                          <span>
                            السائق/الناقل:{' '}
                            <strong>{inv.carrierName || 'غير محدد'}</strong>
                          </span>
                          <span>·</span>
                          <span>
                            رقم الستوتة:{' '}
                            <strong className="tabular-nums">{inv.stutaNumber || '—'}</strong>
                          </span>
                          {inv.driverPhone && (
                            <>
                              <span>·</span>
                              <span dir="ltr" className="tabular-nums">
                                {inv.driverPhone}
                              </span>
                            </>
                          )}
                          {inv.receiverName && (
                            <>
                              <span>·</span>
                              <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                                المستلم: {inv.receiverName}
                              </span>
                            </>
                          )}
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-[#F3EFFA] dark:bg-[#09070F] p-3.5 rounded-2xl border border-[#D4AF37]/50">
                          {drivers.length > 0 && (
                            <select
                              value=""
                              onChange={(e) => {
                                const selected = drivers.find((d) => d.id === e.target.value);
                                if (selected) {
                                  setCarrierInput(selected.fullName);
                                  setStutaInput(selected.stutaNumber || '');
                                  setDriverPhoneInput(selected.phoneDisplay || selected.phone);
                                }
                              }}
                              className="sm:col-span-2 px-3 py-2 rounded-xl bg-white dark:bg-[#0C0A14] border border-[#7C3AED]/50 text-xs font-bold outline-none"
                            >
                              <option value="">-- اختيار ناقل مسجل لتعبئة بياناته تلقائياً --</option>
                              {drivers.map((d) => (
                                <option key={d.id} value={d.id}>
                                  {d.fullName} ({d.vehicleType} {d.stutaNumber ? `· ${d.stutaNumber}` : ''}) —{' '}
                                  {d.isApprovedByOwner ? 'مفعّل' : 'مقفل'}
                                </option>
                              ))}
                            </select>
                          )}

                          <input
                            type="text"
                            value={carrierInput}
                            onChange={(e) => setCarrierInput(e.target.value)}
                            placeholder="اسم السائق أو الناقل"
                            className="px-3 py-2 rounded-xl bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] text-xs outline-none"
                          />
                          <input
                            type="text"
                            value={stutaInput}
                            onChange={(e) => setStutaInput(e.target.value)}
                            placeholder="رقم الستوتة / الشاحنة"
                            className="px-3 py-2 rounded-xl bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] text-xs outline-none"
                          />
                          <input
                            type="text"
                            dir="ltr"
                            value={driverPhoneInput}
                            onChange={(e) => setDriverPhoneInput(e.target.value)}
                            placeholder="هاتف السائق"
                            className="px-3 py-2 rounded-xl bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] text-xs outline-none"
                          />
                          <input
                            type="text"
                            value={receiverInput}
                            onChange={(e) => setReceiverInput(e.target.value)}
                            placeholder="اسم المستلم عند الوصول"
                            className="px-3 py-2 rounded-xl bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] text-xs outline-none"
                          />
                          <input
                            type="text"
                            value={deliveryNoteInput}
                            onChange={(e) => setDeliveryNoteInput(e.target.value)}
                            placeholder="ملاحظة موقع التسليم أو التحميل"
                            className="sm:col-span-2 px-3 py-2 rounded-xl bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] text-xs outline-none"
                          />
                          <div className="sm:col-span-2 flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => saveEditing(inv)}
                              className="px-4 py-2 rounded-xl bg-[#D4AF37] text-[#050408] text-xs font-extrabold cursor-pointer"
                            >
                              حفظ بيانات التوصيل
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="px-3 py-2 rounded-xl bg-[#EEEAF6] dark:bg-[#141022] text-xs font-bold cursor-pointer"
                            >
                              إلغاء
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={generatingTaskId === inv.id}
                          onClick={() => void handleCreateDriverTask(inv)}
                          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>
                            {generatingTaskId === inv.id ? 'جارٍ التجهيز...' : 'إرسال لتطبيق الناقل'}
                          </span>
                        </button>

                        {NEXT_STAGE[stage] ? (
                          <button
                            type="button"
                            onClick={() => advanceStage(inv)}
                            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <PackageCheck className="w-4 h-4" />
                            <span>{NEXT_STAGE_CTA[stage]}</span>
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold">
                            <CheckCircle2 className="w-4 h-4" />
                            <span>تم التسليم بنجاح</span>
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => startEditing(inv)}
                          className="min-h-[40px] px-3 py-2 rounded-xl bg-[#EEEAF6] dark:bg-[#141022] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <ClipboardCheck className="w-3.5 h-3.5 text-[#D4AF37]" />
                          <span>تعديل السائق</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setPrintInvoice(inv)}
                          className="min-h-[40px] px-3 py-2 rounded-xl bg-[#0C0A14] text-[#F5D061] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>سند تحميل</span>
                        </button>

                        <a
                          href={buildWhatsAppTextUrl(party?.phone, whatsappDispatchMsg)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[40px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>إشعار الزبون</span>
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>

      {/* Driver Task Share & QR Modal */}
      {activeDriverModal && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActiveDriverModal(null)}
        >
          <div
            className="w-full max-w-md bg-[#0C0A14] text-[#F7F5FB] border border-[#7C3AED]/60 rounded-t-[28px] sm:rounded-[28px] p-5 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-white">
                  أمر توصيل لتطبيق الناقل (#{activeDriverModal.invoice.invoiceNumber})
                </h3>
                <p className="text-xs text-[#C4B5FD]">
                  الزبون: {activeDriverModal.invoice.partyName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveDriverModal(null)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#A699C2] hover:bg-[#140E24] cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Trip Code Box */}
            <div className="rounded-2xl bg-[#050408] border border-[#D4AF37]/50 p-4 flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] text-[#C4B5FD]">كود الرحلة المختصر للسائق</div>
                <div className="text-2xl font-mono font-extrabold text-[#F5D061] tracking-wider mt-0.5" dir="ltr">
                  {activeDriverModal.task.driverCode}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleCopy(activeDriverModal.task.driverCode, 'code')}
                className="min-h-[42px] px-3.5 rounded-xl bg-[#140E24] border border-[#2D2148] text-xs font-extrabold text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedId === 'code' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>تم النسخ</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[#F5D061]" />
                    <span>نسخ الكود</span>
                  </>
                )}
              </button>
            </div>

            {/* QR Code */}
            <div className="flex flex-col items-center gap-2 bg-[#140E24] border border-[#241B3A] rounded-2xl p-4">
              <div className="p-2 bg-white rounded-xl">
                <DocumentQrCode value={activeDriverModal.driverUrl} size={156} />
              </div>
              <div className="text-[11px] text-[#C4B5FD] text-center">
                يفتح السائق الرابط بعد تسجيل الدخول لحسابه المفعّل من قبلك ليؤكد الوصول
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <a
                href={buildWhatsAppTextUrl(
                  activeDriverModal.invoice.driverPhone,
                  `أمر توصيل بضاعة — ${state.settings.businessName}\nفاتورة #${activeDriverModal.invoice.invoiceNumber}\nالزبون: ${activeDriverModal.invoice.partyName}\nكود الرحلة: ${activeDriverModal.task.driverCode}\n${shopCode ? `كود التاجر للدخول: ${shopCode}\n` : ''}رابط التوصيل المباشر:\n${activeDriverModal.driverUrl}`
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[46px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
              >
                <MessageCircle className="w-4 h-4" />
                <span>إرسال للناقل واتساب</span>
              </a>

              <a
                href={activeDriverModal.driverUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[46px] px-3 rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="w-4 h-4" />
                <span>فتح شاشة الناقل</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Install Separate Driver App & Standalone APK Modal */}
      {showDriverAppInstaller && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowDriverAppInstaller(false)}
        >
          <div
            className="w-full max-w-md bg-[#0C0A14] text-[#F7F5FB] border border-[#D4AF37]/50 rounded-t-[28px] sm:rounded-[28px] p-5 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-extrabold text-white">
                تطبيق «ناقل الفريداوي» المنفصل (QR و APK)
              </h3>
              <button
                type="button"
                onClick={() => setShowDriverAppInstaller(false)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#A699C2] hover:bg-[#140E24] cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-col items-center gap-3 bg-[#140E24] border border-[#241B3A] rounded-2xl p-4 text-center">
              <div className="p-2 bg-white rounded-xl">
                <DocumentQrCode value={driverHubUrl} size={156} />
              </div>
              <p className="text-xs text-[#C4B5FD] leading-relaxed">
                يمسح السائق هذا الرمز بهاتفه ويضغط «تثبيت» ليصبح لديه تطبيق منفصل خاص بالسائقين ومربوط بكود منشأتك تلقائياً.
              </p>
              {shopCode && (
                <div className="text-xs font-extrabold text-[#F5D061]" dir="ltr">
                  كود التاجر لإنشاء حساب الناقل: {shopCode}
                </div>
              )}
              <div
                className="w-full text-[11px] font-mono break-all bg-[#050408] border border-[#241B3A] rounded-xl px-3 py-2 text-[#F5D061]"
                dir="ltr"
              >
                {driverHubUrl}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => void handleCopy(driverHubUrl, 'hub')}
                className="min-h-[44px] px-3 rounded-xl bg-[#140E24] border border-[#2D2148] text-xs font-extrabold text-white flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copiedId === 'hub' ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-400" />
                    <span>تم النسخ</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-[#F5D061]" />
                    <span>نسخ رابط الناقل</span>
                  </>
                )}
              </button>

              <a
                href={driverHubUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-3 rounded-xl bg-[#D4AF37] text-[#050408] text-xs font-extrabold flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="w-4 h-4" />
                <span>فتح تطبيق الناقل</span>
              </a>
            </div>

            <div className="pt-2 border-t border-[#241B3A] space-y-2.5">
              <div className="text-xs font-bold text-[#C4B5FD]">
                تنزيل مباشر على الجهاز (حزمة الحاسوب و Android APK)
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <a
                  href="/api/download/package/driver-app-setup.zip"
                  download="AlFuraidawi-Driver-Setup.zip"
                  className="min-h-[42px] px-3 rounded-xl bg-[#140E24] border border-[#7C3AED]/60 hover:border-[#D4AF37] text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
                >
                  <Download className="w-4 h-4 text-[#F5D061]" />
                  <span>تنزيل برنامج الناقل المغلف الكامل</span>
                </a>

                <a
                  href="/download"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[42px] px-3 rounded-xl bg-[#140E24] border border-[#D4AF37]/50 text-[#F5D061] text-xs font-extrabold flex items-center justify-center gap-1.5"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>مركز تنزيل التطبيقين</span>
                </a>
              </div>

              <a
                href="/api/publishing/build-driver-apk.yml"
                download="build-driver-apk.yml"
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-extrabold flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>تنزيل ملف بناء APK المستقل للناقلين</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {printInvoice && (
        <PrintDocumentModal
          mode="invoice"
          invoice={printInvoice}
          party={
            printInvoice.partyId
              ? state.parties.find((p) => p.id === printInvoice.partyId) ?? null
              : null
          }
          products={state.products}
          transactions={state.transactions}
          settings={state.settings}
          currency={currency}
          initialTemplate="picking-slip"
          onClose={() => setPrintInvoice(null)}
        />
      )}

      {workIdModalState && (
        <DriverWorkIdModal
          driver={workIdModalState.driver}
          businessName={state.settings.businessName}
          businessPhone={state.settings.phone}
          ownerKey={ownerKey}
          canIssue={true}
          initialMode={workIdModalState.initialMode}
          onClose={() => setWorkIdModalState(null)}
          onDriverUpdated={(updated) => {
            setDrivers((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
            setWorkIdModalState((cur) => (cur ? { ...cur, driver: updated, initialMode: 'preview' } : null));
            setCarrierNotice(
              `تم إصدار «${updated.workIdCompanyTitle || 'هوية عمل شركة الفريداوي'}» للسائق ${updated.fullName} (صالحة لمدة سنة واحدة).`
            );
          }}
          onRecordWorkIdFee={onRecordDriverIdFee}
        />
      )}
    </div>
  );
}
