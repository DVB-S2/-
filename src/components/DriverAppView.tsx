import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  Camera,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Download,
  History,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  Package,
  Phone,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Truck,
  User,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type {
  DispatchStatus,
  DriverAccountProfile,
  PublicDriverTask,
} from '../types/ledger';
import { formatDateAr, formatNumber } from '../utils/formatters';
import {
  DriverWorkIdModal,
  compressPortraitPhoto,
  isWorkIdValidNow,
} from './DriverWorkIdModal';

export type { PublicDriverTask };

const VEHICLE_OPTIONS = ['ستوتة', 'كيا حمل', 'بيك آب', 'تريلة / شاحنة كبيرة', 'أخرى'];

const STATUS_AR: Record<DispatchStatus, string> = {
  pending_load: 'بانتظار التحميل',
  loading: 'قيد التحميل بالمخزن',
  on_the_way: 'بالطريق للتسليم',
  delivered: 'تم الوصول والتسليم',
};

async function compressImageToDataUrl(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 960;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = () => resolve(null);
      img.src = String(reader.result || '');
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

export function DriverAppView({
  initialToken,
  initialCode,
  initialShopCode,
}: {
  initialToken?: string | null;
  initialCode?: string | null;
  initialShopCode?: string | null;
}) {
  const { canNativeInstall, isInstalled, isIOS, promptInstall } = usePWAInstall();

  // Authentication & Owner-Approval Lock state
  const [authChecking, setAuthChecking] = useState(true);
  const [driver, setDriver] = useState<DriverAccountProfile | null>(null);
  const [authorized, setAuthorized] = useState(false);

  // Login / Create Account UI state
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [loginPhone, setLoginPhone] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [shopCodeInput, setShopCodeInput] = useState(initialShopCode || '');
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regVehicleType, setRegVehicleType] = useState('ستوتة');
  const [regStutaNumber, setRegStutaNumber] = useState('');
  const [regNationalId, setRegNationalId] = useState('');
  const [regAddress, setRegAddress] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // Unlocked App Navigation
  const [activeHubTab, setActiveHubTab] = useState<'tasks' | 'lookup' | 'profile'>('tasks');
  const [myTasks, setMyTasks] = useState<PublicDriverTask[]>([]);
  const [tasksLoading, setTasksLoading] = useState(false);

  // Driver Profile Edit State (used in Locked Screen & Unlocked Profile Tab)
  const [profName, setProfName] = useState('');
  const [profVehicleType, setProfVehicleType] = useState('ستوتة');
  const [profStuta, setProfStuta] = useState('');
  const [profNationalId, setProfNationalId] = useState('');
  const [profResidenceCard, setProfResidenceCard] = useState('');
  const [profLicense, setProfLicense] = useState('');
  const [profAddress, setProfAddress] = useState('');
  const [profEmergencyPhone, setProfEmergencyPhone] = useState('');
  const [profNotes, setProfNotes] = useState('');
  const [profBirthDate, setProfBirthDate] = useState('');
  const [profWorkLocation, setProfWorkLocation] = useState('');
  const [profPhotoDataUrl, setProfPhotoDataUrl] = useState('');
  const [profSaving, setProfSaving] = useState(false);
  const [showWorkIdModal, setShowWorkIdModal] = useState(false);

  // Active Task State
  const [task, setTask] = useState<PublicDriverTask | null>(null);
  const [loadingTask, setLoadingTask] = useState(false);
  const [codeInput, setCodeInput] = useState(initialCode || '');
  const [carrierName, setCarrierName] = useState('');
  const [stutaNumber, setStutaNumber] = useState('');
  const [receiverName, setReceiverName] = useState('');
  const [deliveryNote, setDeliveryNote] = useState('');
  const [proofPhoto, setProofPhoto] = useState<string | null>(null);
  const [submittingStatus, setSubmittingStatus] = useState<DispatchStatus | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [showInstallTip, setShowInstallTip] = useState(false);
  const [initialTaskConsumed, setInitialTaskConsumed] = useState(false);

  // Ensure standalone page title matches Driver App (manifest & icons are static in driver.html)
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.title = 'ناقل الفريداوي — تطبيق الناقلين المنفصل';
  }, []);

  const syncProfileForm = useCallback((profile: DriverAccountProfile | null) => {
    if (!profile) return;
    setProfName(profile.fullName || '');
    setProfVehicleType(profile.vehicleType || 'ستوتة');
    setProfStuta(profile.stutaNumber || '');
    setProfNationalId(profile.nationalId || '');
    setProfResidenceCard(profile.residenceCardNumber || '');
    setProfLicense(profile.licenseNumber || '');
    setProfAddress(profile.address || '');
    setProfEmergencyPhone(profile.emergencyPhone || '');
    setProfNotes(profile.notes || '');
    setProfBirthDate(profile.birthDate || '');
    setProfWorkLocation(profile.workLocation || '');
    setProfPhotoDataUrl(profile.photoDataUrl || '');
  }, []);

  const checkSession = useCallback(async () => {
    setAuthChecking(true);
    try {
      const res = await fetch('/api/driver/auth/me', {
        credentials: 'include',
        cache: 'no-store',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        authenticated?: boolean;
        authorized?: boolean;
        driver?: DriverAccountProfile | null;
      };
      if (data.ok && data.authenticated && data.driver) {
        setDriver(data.driver);
        setAuthorized(Boolean(data.authorized));
        syncProfileForm(data.driver);
      } else {
        setDriver(null);
        setAuthorized(false);
        setTask(null);
      }
    } catch {
      // keep existing state on transient offline
    } finally {
      setAuthChecking(false);
    }
  }, [syncProfileForm]);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  const loadMyTasks = useCallback(async () => {
    if (!authorized) return;
    setTasksLoading(true);
    try {
      const res = await fetch('/api/driver/my-tasks', {
        credentials: 'include',
        cache: 'no-store',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        code?: string;
        tasks?: PublicDriverTask[];
        driver?: DriverAccountProfile | null;
        error?: string;
      };
      if (res.status === 401 || res.status === 403) {
        if (data.driver) {
          setDriver(data.driver);
          setAuthorized(false);
        } else {
          void checkSession();
        }
        return;
      }
      if (data.ok && Array.isArray(data.tasks)) {
        setMyTasks(data.tasks);
      }
    } catch {
      // ignore offline
    } finally {
      setTasksLoading(false);
    }
  }, [authorized, checkSession]);

  useEffect(() => {
    if (authorized) {
      void loadMyTasks();
    }
  }, [authorized, loadMyTasks]);

  const hydrateTask = useCallback(
    (loaded: PublicDriverTask) => {
      setTask(loaded);
      setCarrierName(loaded.carrierName || driver?.fullName || '');
      setStutaNumber(loaded.stutaNumber || driver?.stutaNumber || '');
      setReceiverName(loaded.receiverName || '');
      setDeliveryNote(loaded.deliveryNote || '');
      setProofPhoto(loaded.driverProofPhoto || null);
    },
    [driver]
  );

  const fetchTaskByToken = useCallback(
    async (tokenValue: string) => {
      setLoadingTask(true);
      setErrorMsg(null);
      setActionFeedback(null);
      try {
        const res = await fetch(`/api/driver/task/${encodeURIComponent(tokenValue)}`, {
          credentials: 'include',
          cache: 'no-store',
        });
        const data = (await res.json()) as {
          ok?: boolean;
          task?: PublicDriverTask;
          driver?: DriverAccountProfile | null;
          error?: string;
        };
        if (res.status === 401 || res.status === 403) {
          if (data.driver) {
            setDriver(data.driver);
            setAuthorized(false);
          }
          setErrorMsg(data.error || 'غير مصرح بفتح الأمر قبل التفعيل من التاجر.');
          setTask(null);
          return;
        }
        if (!res.ok || !data.ok || !data.task) {
          setErrorMsg(data.error || 'تعذر فتح أمر التوصيل.');
          setTask(null);
          return;
        }
        hydrateTask(data.task);
      } catch {
        setErrorMsg('تعذر الاتصال بالخادم. تحقق من اتصال الإنترنت وأعد المحاولة.');
      } finally {
        setLoadingTask(false);
      }
    },
    [hydrateTask]
  );

  const fetchTaskByCode = useCallback(
    async (rawCode: string) => {
      const clean = rawCode.trim().toUpperCase();
      if (!clean) {
        setErrorMsg('أدخل كود الرحلة أولاً.');
        return;
      }
      setLoadingTask(true);
      setErrorMsg(null);
      setActionFeedback(null);
      try {
        const res = await fetch(`/api/driver/task/by-code/${encodeURIComponent(clean)}`, {
          credentials: 'include',
          cache: 'no-store',
        });
        const data = (await res.json()) as {
          ok?: boolean;
          task?: PublicDriverTask;
          driver?: DriverAccountProfile | null;
          error?: string;
        };
        if (res.status === 401 || res.status === 403) {
          if (data.driver) {
            setDriver(data.driver);
            setAuthorized(false);
          }
          setErrorMsg(data.error || 'التطبيق مقفل بانتظار التفعيل.');
          return;
        }
        if (!res.ok || !data.ok || !data.task) {
          setErrorMsg(data.error || 'لم يتم العثور على رحلة بهذا الكود.');
          return;
        }
        hydrateTask(data.task);
        if (window.history?.replaceState) {
          window.history.replaceState(
            {},
            '',
            `/driver?token=${encodeURIComponent(data.task.token)}`
          );
        }
      } catch {
        setErrorMsg('تعذر الاتصال بالخادم للبحث عن الكود.');
      } finally {
        setLoadingTask(false);
      }
    },
    [hydrateTask]
  );

  useEffect(() => {
    if (!authorized || initialTaskConsumed) return;
    if (initialToken) {
      setInitialTaskConsumed(true);
      void fetchTaskByToken(initialToken);
    } else if (initialCode) {
      setInitialTaskConsumed(true);
      void fetchTaskByCode(initialCode);
    }
  }, [authorized, initialTaskConsumed, initialToken, initialCode, fetchTaskByToken, fetchTaskByCode]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setErrorMsg(null);
    setActionFeedback(null);
    try {
      const res = await fetch('/api/driver/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          phone: loginPhone,
          password: loginPassword,
          shopCode: shopCodeInput,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        authorized?: boolean;
        driver?: DriverAccountProfile;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.driver) {
        setErrorMsg(data.error || 'تعذر تسجيل الدخول.');
        return;
      }
      setDriver(data.driver);
      setAuthorized(Boolean(data.authorized));
      syncProfileForm(data.driver);
      setLoginPassword('');
    } catch {
      setErrorMsg('تعذر الاتصال بالخادم لتسجيل الدخول.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setErrorMsg(null);
    setActionFeedback(null);
    try {
      const res = await fetch('/api/driver/auth/register', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          fullName: regName,
          phone: regPhone,
          password: regPassword,
          shopCode: shopCodeInput,
          vehicleType: regVehicleType,
          stutaNumber: regStutaNumber,
          nationalId: regNationalId,
          address: regAddress,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        authorized?: boolean;
        driver?: DriverAccountProfile;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.driver) {
        setErrorMsg(data.error || 'تعذر إنشاء الحساب.');
        return;
      }
      setDriver(data.driver);
      setAuthorized(Boolean(data.authorized));
      syncProfileForm(data.driver);
      setRegPassword('');
      setActionFeedback(
        data.authorized
          ? 'تم تفعيل حسابك وفتح تطبيق الناقل بنجاح!'
          : 'تم إنشاء الحساب وإرسال طلبك للتاجر — بانتظار إضافة معلوماتك الكاملة وتفعيل التطبيق.'
      );
    } catch {
      setErrorMsg('تعذر الاتصال بالخادم لإنشاء الحساب.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfSaving(true);
    setErrorMsg(null);
    setActionFeedback(null);
    try {
      const res = await fetch('/api/driver/profile', {
        method: 'PUT',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          fullName: profName,
          vehicleType: profVehicleType,
          stutaNumber: profStuta,
          nationalId: profNationalId,
          residenceCardNumber: profResidenceCard,
          licenseNumber: profLicense,
          address: profAddress,
          emergencyPhone: profEmergencyPhone,
          notes: profNotes,
          birthDate: profBirthDate,
          workLocation: profWorkLocation,
          photoDataUrl: profPhotoDataUrl,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        authorized?: boolean;
        driver?: DriverAccountProfile;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.driver) {
        setErrorMsg(data.error || 'تعذر حفظ معلوماتك.');
        return;
      }
      setDriver(data.driver);
      setAuthorized(Boolean(data.authorized));
      syncProfileForm(data.driver);
      setActionFeedback('تم حفظ معلوماتك وإرسالها لسجل التاجر بنجاح.');
    } catch {
      setErrorMsg('تعذر الاتصال بالخادم لحفظ المعلومات.');
    } finally {
      setProfSaving(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/driver/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      });
    } catch {
      // ignore
    }
    setDriver(null);
    setAuthorized(false);
    setTask(null);
    setMyTasks([]);
    setErrorMsg(null);
    setActionFeedback(null);
  };

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const compressed = await compressImageToDataUrl(file);
    if (compressed) {
      setProofPhoto(compressed);
    }
    e.target.value = '';
  };

  const submitStatusUpdate = async (targetStatus: 'loading' | 'on_the_way' | 'delivered') => {
    if (!task) return;
    setSubmittingStatus(targetStatus);
    setErrorMsg(null);
    setActionFeedback(null);
    try {
      const res = await fetch(`/api/driver/task/${encodeURIComponent(task.token)}/confirm`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          status: targetStatus,
          carrierName: carrierName.trim(),
          stutaNumber: stutaNumber.trim(),
          receiverName: receiverName.trim(),
          deliveryNote: deliveryNote.trim(),
          proofPhoto,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        task?: PublicDriverTask;
        driver?: DriverAccountProfile | null;
        error?: string;
      };
      if (res.status === 401 || res.status === 403) {
        if (data.driver) {
          setDriver(data.driver);
          setAuthorized(false);
        }
        setErrorMsg(data.error || 'حسابك غير مفعّل لإرسال التحديثات.');
        return;
      }
      if (!res.ok || !data.ok || !data.task) {
        setErrorMsg(data.error || 'تعذر إرسال التحديث للخادم.');
        return;
      }
      hydrateTask(data.task);
      setMyTasks((prev) => prev.map((t) => (t.token === data.task!.token ? data.task! : t)));
      setActionFeedback(
        targetStatus === 'delivered'
          ? 'تم إرسال إشعار «وصول البضاعة» إلى إدارة الفريداوي بنجاح!'
          : targetStatus === 'on_the_way'
            ? 'تم إبلاغ الإدارة أنك انطلقت بالطريق.'
            : 'تم تسجيل بدء التحميل وإبلاغ الإدارة.'
      );
    } catch {
      setErrorMsg('تعذر الاتصال بالخادم لإرسال تأكيد الوصول.');
    } finally {
      setSubmittingStatus(null);
    }
  };

  const handleInstallDriverApp = async () => {
    if (canNativeInstall) {
      const res = await promptInstall();
      if (res === 'accepted') return;
    }
    setShowInstallTip(true);
  };

  return (
    <div dir="rtl" className="min-h-screen bg-[#050408] text-[#F7F5FB] flex flex-col pb-24 lg:pb-10">
      {/* Compact Top App Bar */}
      <header className="sticky top-0 z-30 h-14 bg-[#0C0A14]/95 backdrop-blur-md border-b border-[#241B3A] px-4">
        <div className="max-w-3xl mx-auto h-full flex items-center justify-between gap-3">
          {task ? (
            <button
              type="button"
              onClick={() => {
                setTask(null);
                setErrorMsg(null);
                setActionFeedback(null);
                if (window.history?.replaceState) {
                  window.history.replaceState({}, '', '/driver');
                }
              }}
              className="min-h-[40px] px-3 rounded-xl bg-[#140E24] border border-[#2D2148] text-xs font-bold text-[#C4B5FD] hover:text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowRight className="w-4 h-4 text-[#F5D061]" />
              <span>قائمة الرحلات</span>
            </button>
          ) : (
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#140E24] border border-[#D4AF37]/50 text-[#F5D061] flex items-center justify-center shrink-0">
                <Truck className="w-4 h-4" />
              </div>
              <span className="font-extrabold text-sm text-white truncate">ناقل الفريداوي</span>
            </div>
          )}

          <div className="text-xs font-bold text-[#F5D061] truncate text-center">
            {task
              ? `أمر توصيل #${task.invoiceNumber}`
              : authorized && driver
                ? driver.fullName
                : 'تطبيق الناقل المنفصل'}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isInstalled && (
              <button
                type="button"
                onClick={() => void handleInstallDriverApp()}
                className="min-h-[40px] px-3 rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تثبيت</span>
              </button>
            )}
            {driver && (
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="min-h-[40px] px-2.5 rounded-xl bg-[#140E24] border border-[#2D2148] text-[#C4B5FD] hover:text-rose-300 inline-flex items-center justify-center cursor-pointer"
                title="تسجيل الخروج"
                aria-label="تسجيل الخروج"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 pt-5 space-y-5">
        {(authChecking || loadingTask) && (
          <div className="space-y-4">
            <div className="h-32 rounded-3xl bg-[#0C0A14] border border-[#241B3A] animate-pulse" />
            <div className="h-44 rounded-3xl bg-[#0C0A14] border border-[#241B3A] animate-pulse" />
          </div>
        )}

        {errorMsg && (
          <div className="rounded-2xl bg-rose-950/60 border border-rose-700/70 px-4 py-3.5 text-xs sm:text-sm font-bold text-rose-100">
            {errorMsg}
          </div>
        )}

        {actionFeedback && (
          <div className="rounded-2xl bg-emerald-950/65 border border-emerald-500/70 px-4 py-3.5 text-xs sm:text-sm font-extrabold text-emerald-100 flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <span>{actionFeedback}</span>
          </div>
        )}

        {/* GATE 1: Sign In / Create Account (when not authenticated) */}
        {!authChecking && !driver && (
          <div className="max-w-lg mx-auto space-y-4">
            <section className="bg-[#0C0A14] border border-[#7C3AED]/55 rounded-[26px] p-5 sm:p-6 space-y-5 shadow-2xl">
              <div className="text-center space-y-1.5">
                <div className="w-14 h-14 rounded-2xl bg-[#140E24] border border-[#D4AF37]/60 text-[#F5D061] flex items-center justify-center mx-auto">
                  <Truck className="w-7 h-7" />
                </div>
                <h1 className="text-xl font-extrabold text-white">تطبيق «ناقل الفريداوي» المنفصل</h1>
                <p className="text-xs text-[#C4B5FD] leading-relaxed">
                  سجّل دخولك أو أنشئ حسابك كسائق/ناقل. لا ينفتح التطبيق أو أوامر التحميل إلا بعد أن يضيف التاجر معلوماتك الكاملة ويفعّل حسابك.
                </p>
              </div>

              {/* Segmented Tabs: Sign In | Create Account */}
              <div className="grid grid-cols-2 gap-2 p-1.5 rounded-2xl bg-[#050408] border border-[#241B3A]">
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('login');
                    setErrorMsg(null);
                  }}
                  className={`min-h-[44px] rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    authTab === 'login'
                      ? 'bg-[#D4AF37] text-[#050408]'
                      : 'text-[#C4B5FD] hover:text-white'
                  }`}
                >
                  <LogIn className="w-4 h-4" />
                  <span>تسجيل الدخول</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('register');
                    setErrorMsg(null);
                  }}
                  className={`min-h-[44px] rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    authTab === 'register'
                      ? 'bg-[#7C3AED] text-white'
                      : 'text-[#C4B5FD] hover:text-white'
                  }`}
                >
                  <UserPlus className="w-4 h-4" />
                  <span>إنشاء حساب ناقل</span>
                </button>
              </div>

              {authTab === 'login' ? (
                <form onSubmit={(e) => void handleLoginSubmit(e)} className="space-y-3.5">
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#C4B5FD]">رقم الهاتف المسجل</span>
                    <input
                      type="tel"
                      dir="ltr"
                      required
                      value={loginPhone}
                      onChange={(e) => setLoginPhone(e.target.value)}
                      placeholder="0770 000 0000"
                      className="w-full min-h-[48px] px-4 rounded-2xl bg-[#050408] border border-[#2D2148] focus:border-[#D4AF37] text-sm font-bold text-white outline-none text-right tabular-nums"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#C4B5FD]">كلمة المرور</span>
                    <input
                      type="password"
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="أدخل كلمة المرور أو رمز الدخول"
                      className="w-full min-h-[48px] px-4 rounded-2xl bg-[#050408] border border-[#2D2148] focus:border-[#D4AF37] text-sm font-bold text-white outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#A699C2]">
                      كود التاجر (اختياري عند الدخول)
                    </span>
                    <input
                      type="text"
                      dir="ltr"
                      value={shopCodeInput}
                      onChange={(e) => setShopCodeInput(e.target.value.toUpperCase())}
                      placeholder="FD-XXXXX"
                      className="w-full min-h-[44px] px-4 rounded-xl bg-[#050408] border border-[#241B3A] focus:border-[#7C3AED] text-xs font-mono font-bold text-[#F5D061] outline-none"
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={authBusy}
                    className="w-full min-h-[50px] rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>{authBusy ? 'جارٍ التحقق...' : 'دخول إلى تطبيق الناقل'}</span>
                  </button>
                </form>
              ) : (
                <form onSubmit={(e) => void handleRegisterSubmit(e)} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-[#C4B5FD]">الاسم الكامل *</span>
                      <input
                        type="text"
                        required
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        placeholder="مثال: علي حسين كاظم"
                        className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm text-white outline-none"
                      />
                    </label>

                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-[#C4B5FD]">رقم الهاتف *</span>
                      <input
                        type="tel"
                        dir="ltr"
                        required
                        value={regPhone}
                        onChange={(e) => setRegPhone(e.target.value)}
                        placeholder="0770 000 0000"
                        className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm text-white outline-none text-right tabular-nums"
                      />
                    </label>

                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-[#C4B5FD]">كلمة المرور *</span>
                      <input
                        type="password"
                        required
                        minLength={4}
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="4 أحرف/أرقام فأكثر"
                        className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm text-white outline-none"
                      />
                    </label>

                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-[#F5D061]">
                        كود التاجر (من برنامج التاجر)
                      </span>
                      <input
                        type="text"
                        dir="ltr"
                        value={shopCodeInput}
                        onChange={(e) => setShopCodeInput(e.target.value.toUpperCase())}
                        placeholder="FD-XXXXX (أو إذا أضاف رقمك)"
                        className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#050408] border border-[#7C3AED]/60 focus:border-[#D4AF37] text-xs sm:text-sm font-mono text-[#F5D061] outline-none"
                      />
                    </label>

                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-[#C4B5FD]">نوع المركبة</span>
                      <select
                        value={regVehicleType}
                        onChange={(e) => setRegVehicleType(e.target.value)}
                        className="w-full min-h-[46px] px-3 rounded-xl bg-[#050408] border border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm text-white outline-none"
                      >
                        {VEHICLE_OPTIONS.map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-[#C4B5FD]">رقم الستوتة / اللوحة</span>
                      <input
                        type="text"
                        value={regStutaNumber}
                        onChange={(e) => setRegStutaNumber(e.target.value)}
                        placeholder="مثال: 12458 بغداد"
                        className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm text-white outline-none"
                      />
                    </label>

                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-[#C4B5FD]">رقم البطاقة الوطنية / الهوية</span>
                      <input
                        type="text"
                        dir="ltr"
                        value={regNationalId}
                        onChange={(e) => setRegNationalId(e.target.value)}
                        placeholder="رقم الهوية"
                        className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm text-white outline-none text-right tabular-nums"
                      />
                    </label>

                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-[#C4B5FD]">العنوان / المنطقة</span>
                      <input
                        type="text"
                        value={regAddress}
                        onChange={(e) => setRegAddress(e.target.value)}
                        placeholder="المحافظة / الحي"
                        className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm text-white outline-none"
                      />
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={authBusy}
                    className="w-full min-h-[50px] rounded-2xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 mt-2"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>{authBusy ? 'جارٍ إنشاء الحساب...' : 'إنشاء الحساب وطلب التفعيل'}</span>
                  </button>
                </form>
              )}
            </section>
          </div>
        )}

        {/* GATE 2: Authenticated BUT Locked Waiting for Owner to Add Complete Info & Approve */}
        {!authChecking && driver && !authorized && (
          <div className="space-y-4">
            <section className="bg-[#0C0A14] border border-[#D4AF37]/60 rounded-[26px] p-6 text-center space-y-4 shadow-2xl">
              <div className="w-16 h-16 rounded-3xl bg-[#140E24] border border-[#D4AF37]/70 text-[#F5D061] flex items-center justify-center mx-auto">
                <Lock className="w-8 h-8" />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-lg sm:text-xl font-extrabold text-white">
                  {driver.status === 'suspended'
                    ? 'تم إيقاف حسابك مؤقتاً من التاجر'
                    : 'تطبيق الناقل مقفل بانتظار التفعيل'}
                </h1>
                <p className="text-xs sm:text-sm text-[#C4B5FD] max-w-md mx-auto leading-relaxed">
                  {driver.status === 'suspended'
                    ? 'أوقف التاجر صلاحية دخول هذا الحساب مؤقتاً. يرجى التواصل مع الإدارة لإعادة الفتح.'
                    : 'تم استلام تسجيلك بنجاح. لن يفتح التطبيق أو أوامر التوصيل حتى يضيف التاجر معلوماتك الكاملة ويفعّل حسابك من برنامجه.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => void checkSession()}
                  className="min-h-[46px] px-5 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>فحص التفعيل الآن وفتح التطبيق</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="min-h-[46px] px-4 rounded-2xl bg-[#140E24] border border-[#2D2148] text-xs font-bold text-[#C4B5FD] hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>تبديل الحساب</span>
                </button>
              </div>
            </section>

            {/* Allow driver to add/complete his info while waiting for Owner verification */}
            {driver.status !== 'suspended' && (
              <section className="bg-[#0C0A14] border border-[#241B3A] rounded-[24px] p-5 space-y-4">
                <div className="space-y-1">
                  <h2 className="text-sm font-extrabold text-white">إضافة / إكمال معلوماتك الشخصية والمركبة</h2>
                  <p className="text-xs text-[#A699C2]">
                    أكمل بياناتك ليراجعها التاجر ويعتمد فتح التطبيق لك بشكل أسرع.
                  </p>
                </div>

                <form onSubmit={(e) => void handleSaveProfile(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#C4B5FD]">الاسم الكامل</span>
                    <input
                      type="text"
                      required
                      value={profName}
                      onChange={(e) => setProfName(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] text-xs sm:text-sm text-white outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#C4B5FD]">نوع المركبة</span>
                    <select
                      value={profVehicleType}
                      onChange={(e) => setProfVehicleType(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-[#050408] border border-[#2D2148] text-xs sm:text-sm text-white outline-none"
                    >
                      {VEHICLE_OPTIONS.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#C4B5FD]">رقم الستوتة / اللوحة</span>
                    <input
                      type="text"
                      value={profStuta}
                      onChange={(e) => setProfStuta(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] text-xs sm:text-sm text-white outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#C4B5FD]">رقم البطاقة الوطنية / الهوية</span>
                    <input
                      type="text"
                      dir="ltr"
                      value={profNationalId}
                      onChange={(e) => setProfNationalId(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] text-xs sm:text-sm text-white outline-none text-right tabular-nums"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#C4B5FD]">رقم بطاقة السكن</span>
                    <input
                      type="text"
                      dir="ltr"
                      value={profResidenceCard}
                      onChange={(e) => setProfResidenceCard(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] text-xs sm:text-sm text-white outline-none text-right tabular-nums"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#C4B5FD]">رقم إجازة السوق</span>
                    <input
                      type="text"
                      dir="ltr"
                      value={profLicense}
                      onChange={(e) => setProfLicense(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] text-xs sm:text-sm text-white outline-none text-right tabular-nums"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#C4B5FD]">العنوان الكامل</span>
                    <input
                      type="text"
                      value={profAddress}
                      onChange={(e) => setProfAddress(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] text-xs sm:text-sm text-white outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#C4B5FD]">هاتف الطوارئ / البديل</span>
                    <input
                      type="tel"
                      dir="ltr"
                      value={profEmergencyPhone}
                      onChange={(e) => setProfEmergencyPhone(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] text-xs sm:text-sm text-white outline-none text-right tabular-nums"
                    />
                  </label>

                  <div className="sm:col-span-2">
                    <button
                      type="submit"
                      disabled={profSaving}
                      className="w-full min-h-[46px] rounded-2xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs sm:text-sm font-extrabold cursor-pointer disabled:opacity-60"
                    >
                      {profSaving ? 'جارٍ الحفظ...' : 'حفظ وإرسال المعلومات للتاجر'}
                    </button>
                  </div>
                </form>
              </section>
            )}
          </div>
        )}

        {/* UNLOCKED MODE 1: Driver Hub (Trips, Code Lookup, Driver Profile) */}
        {!authChecking && !loadingTask && driver && authorized && !task && (
          <div className="space-y-4">
            {/* Unlocked Identity Strip */}
            <section className="bg-[#0C0A14] border border-emerald-500/45 rounded-[22px] p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-2xl border border-[#D4AF37]/60 bg-[#140E24] overflow-hidden flex items-center justify-center shrink-0">
                  {driver.photoDataUrl ? (
                    <img
                      src={driver.photoDataUrl}
                      alt={driver.fullName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <ShieldCheck className="w-5 h-5 text-emerald-400" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-white truncate">
                    أهلاً {driver.fullName}
                  </div>
                  <div className="text-xs text-[#A699C2] flex flex-wrap items-center gap-2 tabular-nums">
                    <span className="text-emerald-400 font-bold">حساب مفعّل ومعتمد</span>
                    <span>·</span>
                    <span>{driver.vehicleType}</span>
                    {driver.stutaNumber && (
                      <>
                        <span>·</span>
                        <span>لوحة {driver.stutaNumber}</span>
                      </>
                    )}
                    {driver.workIdNumber && (
                      <>
                        <span>·</span>
                        <span className="text-[#F5D061] font-bold">
                          {isWorkIdValidNow(driver) ? 'هوية عمل سارية' : 'هوية العمل منتهية'}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {driver.workIdNumber && (
                  <button
                    type="button"
                    onClick={() => setShowWorkIdModal(true)}
                    className="min-h-[40px] px-3.5 rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <CreditCard className="w-4 h-4" />
                    <span>عرض هوية العمل</span>
                  </button>
                )}

                {!isInstalled && (
                  <button
                    type="button"
                    onClick={() => void handleInstallDriverApp()}
                    className="min-h-[40px] px-3.5 rounded-xl bg-[#140E24] border border-[#7C3AED]/60 hover:border-[#D4AF37] text-xs font-extrabold text-[#F5D061] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Smartphone className="w-4 h-4" />
                    <span>تثبيت كتطبيق مستقل</span>
                  </button>
                )}
              </div>
            </section>

            {/* Driver Hub Navigation Tabs */}
            <div className="grid grid-cols-3 gap-2 p-1.5 rounded-2xl bg-[#0C0A14] border border-[#241B3A]">
              <button
                type="button"
                onClick={() => setActiveHubTab('tasks')}
                className={`min-h-[44px] rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeHubTab === 'tasks'
                    ? 'bg-[#D4AF37] text-[#050408]'
                    : 'text-[#C4B5FD] hover:text-white'
                }`}
              >
                <ClipboardList className="w-4 h-4" />
                <span>رحلاتي ({myTasks.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveHubTab('lookup')}
                className={`min-h-[44px] rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeHubTab === 'lookup'
                    ? 'bg-[#7C3AED] text-white'
                    : 'text-[#C4B5FD] hover:text-white'
                }`}
              >
                <KeyRound className="w-4 h-4" />
                <span>كود الرحلة</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveHubTab('profile')}
                className={`min-h-[44px] rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeHubTab === 'profile'
                    ? 'bg-[#140E24] border border-[#D4AF37]/70 text-[#F5D061]'
                    : 'text-[#C4B5FD] hover:text-white'
                }`}
              >
                <UserCheck className="w-4 h-4" />
                <span>معلوماتي</span>
              </button>
            </div>

            {activeHubTab === 'tasks' && (
              <section className="bg-[#0C0A14] border border-[#241B3A] rounded-[24px] p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <History className="w-4 h-4 text-[#D4AF37]" />
                    <h2 className="text-sm font-extrabold text-white">أوامر التوصيل الخاصة بك</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadMyTasks()}
                    className="min-h-[36px] px-3 rounded-xl bg-[#140E24] border border-[#2D2148] text-xs font-bold text-[#C4B5FD] hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${tasksLoading ? 'animate-spin' : ''}`} />
                    <span>تحديث</span>
                  </button>
                </div>

                {myTasks.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[#A699C2] space-y-2">
                    <div>لا توجد رحلات مرسلة لك حالياً.</div>
                    <div>عندما يرسل التاجر فاتورة تحميل باسمك أو رقمك ستظهر هنا فوراً، أو أدخل كود الرحلة يدوياً.</div>
                  </div>
                ) : (
                  <div className="divide-y divide-[#1E1733]">
                    {myTasks.map((item) => (
                      <button
                        key={item.token}
                        type="button"
                        onClick={() => void fetchTaskByToken(item.token)}
                        className="w-full min-h-[68px] py-3.5 px-2.5 flex items-center justify-between gap-3 text-right hover:bg-[#140E24]/70 rounded-xl transition-colors cursor-pointer"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="text-sm font-extrabold text-white truncate">
                            {item.partyName}
                          </div>
                          <div className="text-xs text-[#A699C2] flex flex-wrap items-center gap-2 tabular-nums">
                            <span>فاتورة #{item.invoiceNumber}</span>
                            <span>·</span>
                            <span>
                              كود <strong className="font-mono text-[#F5D061]">{item.driverCode}</strong>
                            </span>
                            {item.cityOrArea && (
                              <>
                                <span>·</span>
                                <span>{item.cityOrArea}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="text-left shrink-0 space-y-0.5">
                          <div
                            className={`text-xs font-extrabold ${
                              item.status === 'delivered' ? 'text-emerald-400' : 'text-[#F5D061]'
                            }`}
                          >
                            {STATUS_AR[item.status] || item.status}
                          </div>
                          <div className="text-[11px] text-[#7E7299] tabular-nums">
                            {formatDateAr(item.createdAt)}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}

            {activeHubTab === 'lookup' && (
              <section className="bg-[#0C0A14] border border-[#2D2148] rounded-[24px] p-5 space-y-4">
                <div className="space-y-1">
                  <div className="text-xs font-bold text-[#C4B5FD]">فتح رحلة عبر الكود</div>
                  <h2 className="text-lg font-extrabold text-white">أدخل كود رحلة التوصيل</h2>
                  <p className="text-xs text-[#A699C2] leading-relaxed">
                    اطلب كود الرحلة من التاجر أو امسح رمز QR لفتح تفاصيل الحمولة وإرسال إشعار وصول البضاعة.
                  </p>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void fetchTaskByCode(codeInput);
                  }}
                  className="space-y-3"
                >
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-[#F5D061] absolute right-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      dir="ltr"
                      value={codeInput}
                      onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                      placeholder="مثال: AB-4821"
                      className="w-full min-h-[50px] pr-10 pl-4 rounded-2xl bg-[#050408] border border-[#3B2C5E] focus:border-[#D4AF37] text-center font-mono text-base font-extrabold tracking-wider text-white outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    className="w-full min-h-[50px] rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Truck className="w-4 h-4" />
                    <span>فتح أمر التوصيل</span>
                  </button>
                </form>
              </section>
            )}

            {activeHubTab === 'profile' && (
              <section className="bg-[#0C0A14] border border-[#241B3A] rounded-[24px] p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-extrabold text-white">معلوماتي وبطاقة الناقل المعتمدة</h2>
                    <p className="text-xs text-[#A699C2] mt-0.5">
                      يمكنك إضافة أو تحديث بيانات المركبة والاتصال الخاصة بك لتظهر فوراً لدى التاجر.
                    </p>
                  </div>
                  <span className="text-xs font-mono text-[#F5D061]" dir="ltr">
                    {driver.phoneDisplay || driver.phone}
                  </span>
                </div>

                <form onSubmit={(e) => void handleSaveProfile(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#C4B5FD]">الاسم الكامل</span>
                    <input
                      type="text"
                      required
                      value={profName}
                      onChange={(e) => setProfName(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] text-xs sm:text-sm text-white outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#C4B5FD]">نوع المركبة</span>
                    <select
                      value={profVehicleType}
                      onChange={(e) => setProfVehicleType(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-[#050408] border border-[#2D2148] text-xs sm:text-sm text-white outline-none"
                    >
                      {VEHICLE_OPTIONS.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#C4B5FD]">رقم الستوتة / اللوحة</span>
                    <input
                      type="text"
                      value={profStuta}
                      onChange={(e) => setProfStuta(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] text-xs sm:text-sm text-white outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#C4B5FD]">رقم البطاقة الوطنية / الهوية</span>
                    <input
                      type="text"
                      dir="ltr"
                      value={profNationalId}
                      onChange={(e) => setProfNationalId(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] text-xs sm:text-sm text-white outline-none text-right tabular-nums"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#C4B5FD]">رقم بطاقة السكن</span>
                    <input
                      type="text"
                      dir="ltr"
                      value={profResidenceCard}
                      onChange={(e) => setProfResidenceCard(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] text-xs sm:text-sm text-white outline-none text-right tabular-nums"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#C4B5FD]">رقم إجازة السوق</span>
                    <input
                      type="text"
                      dir="ltr"
                      value={profLicense}
                      onChange={(e) => setProfLicense(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] text-xs sm:text-sm text-white outline-none text-right tabular-nums"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#C4B5FD]">العنوان / السكن</span>
                    <input
                      type="text"
                      value={profAddress}
                      onChange={(e) => setProfAddress(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] text-xs sm:text-sm text-white outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#C4B5FD]">هاتف طوارئ / بديل</span>
                    <input
                      type="tel"
                      dir="ltr"
                      value={profEmergencyPhone}
                      onChange={(e) => setProfEmergencyPhone(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] text-xs sm:text-sm text-white outline-none text-right tabular-nums"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#C4B5FD]">المواليد (لهوية العمل)</span>
                    <input
                      type="text"
                      value={profBirthDate}
                      onChange={(e) => setProfBirthDate(e.target.value)}
                      placeholder="مثال: 1994/05/12 أو 1994"
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] text-xs sm:text-sm text-white outline-none tabular-nums"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#C4B5FD]">مكان العمل</span>
                    <input
                      type="text"
                      value={profWorkLocation}
                      onChange={(e) => setProfWorkLocation(e.target.value)}
                      placeholder="شركة الفريداوي للحديد والصلب"
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] text-xs sm:text-sm text-white outline-none"
                    />
                  </label>

                  <div className="sm:col-span-2 block space-y-1">
                    <span className="text-xs font-bold text-[#C4B5FD] block">الصورة الشخصية (لهوية العمل)</span>
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-14 rounded-xl border border-[#D4AF37]/60 bg-[#050408] overflow-hidden flex items-center justify-center shrink-0">
                        {profPhotoDataUrl ? (
                          <img
                            src={profPhotoDataUrl}
                            alt={driver.fullName}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <User className="w-5 h-5 text-[#7F7399]" />
                        )}
                      </div>
                      <label className="flex-1 min-h-[44px] px-3 rounded-xl bg-[#140E24] border border-[#7C3AED]/60 hover:border-[#D4AF37] text-xs font-bold text-[#F5D061] inline-flex items-center justify-center gap-1.5 cursor-pointer">
                        <Camera className="w-4 h-4" />
                        <span>{profPhotoDataUrl ? 'تغيير الصورة الشخصية' : 'رفع صورة شخصية للهوية'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="sr-only"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (f) {
                              const compressed = await compressPortraitPhoto(f);
                              if (compressed) setProfPhotoDataUrl(compressed);
                            }
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                  </div>

                  <label className="sm:col-span-2 block space-y-1">
                    <span className="text-xs font-bold text-[#C4B5FD]">ملاحظات الناقل</span>
                    <input
                      type="text"
                      value={profNotes}
                      onChange={(e) => setProfNotes(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] text-xs sm:text-sm text-white outline-none"
                    />
                  </label>

                  <div className="sm:col-span-2 flex flex-wrap gap-2.5">
                    <button
                      type="submit"
                      disabled={profSaving}
                      className="flex-1 min-h-[48px] px-4 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs sm:text-sm font-extrabold cursor-pointer disabled:opacity-60"
                    >
                      {profSaving ? 'جارٍ حفظ التعديلات...' : 'حفظ معلوماتي وتحديث السجل'}
                    </button>

                    {driver.workIdNumber && (
                      <button
                        type="button"
                        onClick={() => setShowWorkIdModal(true)}
                        className="min-h-[48px] px-4 rounded-2xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <BadgeCheck className="w-4 h-4" />
                        <span>فتح وطباعة هوية العمل</span>
                      </button>
                    )}
                  </div>
                </form>
              </section>
            )}
          </div>
        )}

        {/* UNLOCKED MODE 2: Active Dispatch Task Screen */}
        {!authChecking && !loadingTask && driver && authorized && task && (
          <div className="space-y-4">
            {/* Destination & Customer Summary */}
            <section className="bg-[#0C0A14] border border-[#7C3AED]/45 rounded-[24px] p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="text-xs font-bold text-[#C4B5FD]">
                    {task.businessName} · كود الرحلة{' '}
                    <span className="font-mono text-[#F5D061]">{task.driverCode}</span>
                  </div>
                  <h1 className="text-xl font-extrabold text-white truncate">{task.partyName}</h1>
                  <div className="text-xs text-[#A699C2] flex flex-wrap items-center gap-2 tabular-nums">
                    {task.cityOrArea && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-[#F5D061]" />
                        <span>{task.cityOrArea}</span>
                      </span>
                    )}
                    {task.cityOrArea && <span>·</span>}
                    <span>فاتورة #{task.invoiceNumber}</span>
                    <span>·</span>
                    <span
                      className={
                        task.status === 'delivered'
                          ? 'text-emerald-400 font-extrabold'
                          : 'text-[#F5D061] font-extrabold'
                      }
                    >
                      {STATUS_AR[task.status] || task.status}
                    </span>
                  </div>
                </div>

                {task.partyPhone && (
                  <a
                    href={`tel:${task.partyPhone}`}
                    className="min-h-[44px] px-4 rounded-xl bg-[#140E24] border border-[#D4AF37]/50 text-[#F5D061] text-xs font-extrabold inline-flex items-center gap-2 hover:bg-[#1E1536] whitespace-nowrap"
                  >
                    <Phone className="w-4 h-4" />
                    <span>اتصال بالزبون</span>
                  </a>
                )}
              </div>

              {task.businessPhone && (
                <div className="pt-3 border-t border-[#1E1733] flex flex-wrap items-center justify-between gap-2 text-xs text-[#A699C2]">
                  <span>هاتف الإدارة / المخزن:</span>
                  <a
                    href={`tel:${task.businessPhone}`}
                    dir="ltr"
                    className="font-mono font-bold text-[#C4B5FD] hover:text-[#F5D061] tabular-nums"
                  >
                    {task.businessPhone}
                  </a>
                </div>
              )}
            </section>

            {/* Materials Load List (No prices shown) */}
            <section className="bg-[#0C0A14] border border-[#241B3A] rounded-[24px] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Package className="w-4 h-4 text-[#D4AF37]" />
                  <h2 className="text-sm font-extrabold text-white">قائمة المواد المطلوب توصيلها</h2>
                </div>
                <span className="text-xs font-bold text-[#A699C2] tabular-nums">
                  {formatNumber(task.itemsSummary.length)} أصناف
                </span>
              </div>

              <div className="divide-y divide-[#1E1733]">
                {task.itemsSummary.map((item, idx) => (
                  <div
                    key={`${task.token}-item-${idx}`}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-white">{item.productName}</div>
                      {(item.spec || item.note) && (
                        <div className="text-xs text-[#A699C2] mt-0.5">
                          {[item.spec, item.note].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </div>
                    <div className="text-sm font-extrabold text-[#F5D061] tabular-nums shrink-0">
                      {formatNumber(item.quantity)} قطعة
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Delivery Proof & Driver Controls */}
            {task.status === 'delivered' ? (
              <section className="bg-[#0C0A14] border border-emerald-500/60 rounded-[24px] p-6 text-center space-y-3">
                <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <h2 className="text-lg font-extrabold text-white">
                  تم تأكيد وصول البضاعة وإشعار التاجر
                </h2>
                <div className="text-xs text-[#C4B5FD] space-y-1 tabular-nums">
                  {task.deliveredAt && <div>وقت الوصول: {formatDateAr(task.deliveredAt)}</div>}
                  {task.carrierName && <div>الناقل: {task.carrierName}</div>}
                  {task.receiverName && <div>المستلم بالموقع: {task.receiverName}</div>}
                  {task.deliveryNote && <div>ملاحظة: {task.deliveryNote}</div>}
                </div>
                {task.driverProofPhoto && (
                  <div className="pt-2">
                    <img
                      src={task.driverProofPhoto}
                      alt="صورة إثبات التسليم"
                      className="max-h-56 mx-auto rounded-2xl border border-[#241B3A] object-contain"
                    />
                  </div>
                )}
              </section>
            ) : (
              <section className="bg-[#0C0A14] border border-[#241B3A] rounded-[24px] p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-[#D4AF37]" />
                  <h2 className="text-sm font-extrabold text-white">بيانات التسليم وتأكيد الوصول</h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1 block">
                    <span className="text-xs font-bold text-[#C4B5FD]">اسم السائق / الناقل</span>
                    <input
                      type="text"
                      value={carrierName}
                      onChange={(e) => setCarrierName(e.target.value)}
                      placeholder="اكتب اسمك أو اسم الناقل"
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm text-white outline-none"
                    />
                  </label>

                  <label className="space-y-1 block">
                    <span className="text-xs font-bold text-[#C4B5FD]">رقم الستوتة / الشاحنة</span>
                    <input
                      type="text"
                      value={stutaNumber}
                      onChange={(e) => setStutaNumber(e.target.value)}
                      placeholder="رقم اللوحة أو الستوتة"
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm text-white outline-none"
                    />
                  </label>

                  <label className="space-y-1 block">
                    <span className="text-xs font-bold text-[#C4B5FD]">اسم المستلم بالموقع</span>
                    <input
                      type="text"
                      value={receiverName}
                      onChange={(e) => setReceiverName(e.target.value)}
                      placeholder="من استلم البضاعة؟"
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm text-white outline-none"
                    />
                  </label>

                  <label className="space-y-1 block">
                    <span className="text-xs font-bold text-[#C4B5FD]">ملاحظة التسليم (اختياري)</span>
                    <input
                      type="text"
                      value={deliveryNote}
                      onChange={(e) => setDeliveryNote(e.target.value)}
                      placeholder="مثال: تم التفريغ أمام المشروع"
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#050408] border border-[#2D2148] focus:border-[#D4AF37] text-xs sm:text-sm text-white outline-none"
                    />
                  </label>
                </div>

                {/* Optional Camera Proof */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <label className="min-h-[44px] px-4 rounded-xl bg-[#140E24] border border-[#3B2C5E] hover:border-[#D4AF37] text-xs font-bold text-[#C4B5FD] inline-flex items-center gap-2 cursor-pointer">
                    <Camera className="w-4 h-4 text-[#F5D061]" />
                    <span>{proofPhoto ? 'تغيير صورة التسليم' : 'التقاط صورة إثبات الوصول (اختياري)'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handlePhotoSelect}
                      className="hidden"
                    />
                  </label>

                  {proofPhoto && (
                    <button
                      type="button"
                      onClick={() => setProofPhoto(null)}
                      className="min-h-[40px] px-3 rounded-xl text-xs font-bold text-rose-400 hover:bg-rose-950/50 cursor-pointer"
                    >
                      إزالة الصورة
                    </button>
                  )}
                </div>

                {proofPhoto && (
                  <img
                    src={proofPhoto}
                    alt="معاينة صورة الوصول"
                    className="max-h-44 rounded-2xl border border-[#241B3A] object-contain"
                  />
                )}

                {/* Transit Stage Shortcuts */}
                <div className="grid grid-cols-2 gap-2.5 pt-2">
                  <button
                    type="button"
                    disabled={submittingStatus !== null || task.status === 'loading'}
                    onClick={() => void submitStatusUpdate('loading')}
                    className={`min-h-[48px] px-3 rounded-2xl text-xs font-extrabold border transition-colors cursor-pointer disabled:opacity-55 ${
                      task.status === 'loading'
                        ? 'bg-[#140E24] border-[#7C3AED] text-[#C4B5FD]'
                        : 'bg-[#050408] border-[#2D2148] text-white hover:border-[#7C3AED]'
                    }`}
                  >
                    {submittingStatus === 'loading' ? 'جارٍ الإرسال...' : 'بدء التحميل بالمخزن'}
                  </button>

                  <button
                    type="button"
                    disabled={submittingStatus !== null || task.status === 'on_the_way'}
                    onClick={() => void submitStatusUpdate('on_the_way')}
                    className={`min-h-[48px] px-3 rounded-2xl text-xs font-extrabold border transition-colors cursor-pointer disabled:opacity-55 ${
                      task.status === 'on_the_way'
                        ? 'bg-[#140E24] border-[#D4AF37] text-[#F5D061]'
                        : 'bg-[#050408] border-[#2D2148] text-white hover:border-[#D4AF37]'
                    }`}
                  >
                    {submittingStatus === 'on_the_way' ? 'جارٍ الإرسال...' : 'انطلقت بالطريق الآن'}
                  </button>
                </div>

                {/* Primary Thumb-Reach Confirm Delivery CTA */}
                <button
                  type="button"
                  disabled={submittingStatus !== null}
                  onClick={() => void submitStatusUpdate('delivered')}
                  className="w-full min-h-[56px] px-5 py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-[#04120B] text-sm sm:text-base font-extrabold flex items-center justify-center gap-2.5 shadow-[0_6px_24px_rgba(16,185,129,0.28)] cursor-pointer disabled:opacity-60"
                >
                  <Send className="w-5 h-5" />
                  <span>
                    {submittingStatus === 'delivered'
                      ? 'جارٍ إرسال إشعار الوصول...'
                      : 'تأكيد: وصلت البضاعة وإشعار التاجر فوراً'}
                  </span>
                </button>
              </section>
            )}
          </div>
        )}
      </main>

      {/* Install Guide Sheet for Carrier Device */}
      {showInstallTip && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowInstallTip(false)}
        >
          <div
            className="w-full max-w-md bg-[#0C0A14] border border-[#2D2148] rounded-t-[28px] sm:rounded-[28px] p-5 space-y-4 text-right"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-extrabold text-base text-white">تثبيت تطبيق الناقل على الهاتف</h3>
              <button
                type="button"
                onClick={() => setShowInstallTip(false)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#A699C2] hover:bg-[#140E24] cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-[#C4B5FD] leading-relaxed">
              {isIOS
                ? 'في متصفح Safari على الآيفون: اضغط زر المشاركة في الأسفل ← اختر «إضافة إلى الشاشة الرئيسية» ليظهر كتطبيق مستقل خاص بالسائقين.'
                : 'في متصفح Chrome على الأندرويد: اضغط النقاط الثلاث بالأعلى ← اختر «تثبيت التطبيق» ليُحفظ على شاشتك كتطبيق «ناقل الفريداوي».'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <a
                href="/api/download/package/driver-app-setup.zip"
                download="AlFuraidawi-Driver-Setup.zip"
                className="min-h-[42px] px-3 rounded-xl bg-[#140E24] border border-[#7C3AED]/60 text-xs font-extrabold text-white flex items-center justify-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5 text-[#F5D061]" />
                <span>تنزيل البرنامج المغلف الكامل</span>
              </a>
              <a
                href="/download"
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[42px] px-3 rounded-xl bg-[#7C3AED] text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تنزيل APK / التطبيق</span>
              </a>
            </div>
            <button
              type="button"
              onClick={() => setShowInstallTip(false)}
              className="w-full min-h-[44px] rounded-xl bg-[#D4AF37] text-[#050408] text-xs font-extrabold cursor-pointer"
            >
              فهمت
            </button>
          </div>
        </div>
      )}

      {showWorkIdModal && driver && (
        <DriverWorkIdModal
          driver={driver}
          businessName={driver.workLocation || 'شركة الفريداوي للحديد والصلب'}
          canIssue={false}
          initialMode="preview"
          onClose={() => setShowWorkIdModal(false)}
        />
      )}
    </div>
  );
}
