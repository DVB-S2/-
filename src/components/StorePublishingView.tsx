import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  Globe,
  HardDriveDownload,
  Laptop,
  Package,
  RefreshCw,
  Rocket,
  Save,
  ShieldCheck,
  Smartphone,
  Trash2,
  Truck,
  Upload,
} from 'lucide-react';
import { DIRECT_INSTALL_URL, PWAInstallButton } from './PWAInstallButton';
import { getCloudAuthHeaders } from '../utils/workspaceIdentity';

interface PublishingConfig {
  packageId: string;
  publisherName: string;
  supportEmail: string;
  supportPhone: string;
  windowsPublisherId: string;
  customPublicUrl?: string;
  salesApkUrl?: string;
  driverApkUrl?: string;
  appVersion: string;
  sha256Fingerprints: string[];
  updatedAt?: string;
}

interface ApkStatusEntry {
  ready: boolean;
  source: 'server_file' | 'external_url' | 'none';
  uploaded: boolean;
  fileSizeBytes: number;
  updatedAt: string | null;
  externalUrl: string;
  directDownloadPath: string;
  directDownloadUrl: string;
}

interface ReadinessItem {
  id: string;
  label: string;
  detail: string;
  ok: boolean;
}

interface StorePublishingViewProps {
  businessName: string;
  businessPhone?: string;
  onOpenPrivacy: () => void;
}

export function StorePublishingView({
  businessName,
  businessPhone,
  onOpenPrivacy,
}: StorePublishingViewProps) {
  const [config, setConfig] = useState<PublishingConfig>({
    packageId: 'iq.alfuraidawi.steel.ledger',
    publisherName: businessName || 'مؤسسة الفريداوي للحديد والصلب',
    supportEmail: 'hu20222008@gmail.com',
    supportPhone: businessPhone || '',
    windowsPublisherId: '',
    customPublicUrl: '',
    salesApkUrl: '',
    driverApkUrl: '',
    appVersion: '1.2.0',
    sha256Fingerprints: [],
  });
  const [fingerprintInput, setFingerprintInput] = useState('');
  const [publicOrigin, setPublicOrigin] = useState(DIRECT_INSTALL_URL);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [apks, setApks] = useState<{ sales: ApkStatusEntry; driver: ApkStatusEntry } | null>(null);
  const [uploadingApk, setUploadingApk] = useState<'sales' | 'driver' | null>(null);
  const [apkMessage, setApkMessage] = useState<string | null>(null);
  const [apkError, setApkError] = useState<string | null>(null);

  const [checking, setChecking] = useState(true);
  const [readinessItems, setReadinessItems] = useState<ReadinessItem[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const detectedOrigin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : publicOrigin;
  const origin = config.customPublicUrl?.trim() || detectedOrigin;
  const isPreviewCookieWallHost = /ais-(pre|dev)-.*\.run\.app/i.test(origin);

  const runReadinessChecks = useCallback(async () => {
    setChecking(true);
    const items: ReadinessItem[] = [];

    // 1. HTTPS / Secure Context
    const isSecure =
      typeof window !== 'undefined'
        ? window.isSecureContext || window.location.protocol === 'https:'
        : true;
    items.push({
      id: 'https',
      label: 'اتصال مشفر آمن (HTTPS)',
      detail: isSecure ? 'الرابط يعمل ببروتوكول آمن معتمد للمتاجر' : 'يتطلب المتجر نشر الرابط عبر HTTPS',
      ok: isSecure,
    });

    // 2. Service Worker
    const hasSw = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
    let swActive = false;
    if (hasSw) {
      try {
        const regs = await navigator.serviceWorker.getRegistrations();
        swActive = regs.length > 0;
      } catch {
        swActive = false;
      }
    }
    items.push({
      id: 'sw',
      label: 'عامل الخدمة للتشغيل دون إنترنت',
      detail: swActive
        ? 'العمل دون إنترنت مفعّل ونشط'
        : hasSw
          ? 'مدعوم من المتصفح (يتفعل عند التشغيل المباشر)'
          : 'غير متاح في هذا المتصفح',
      ok: swActive || hasSw,
    });

    // 3. Manifest check
    let manifestOk = false;
    let iconsOk = false;
    let screenshotsOk = false;
    try {
      const mRes = await fetch('/manifest.webmanifest', { cache: 'no-store' });
      if (mRes.ok) {
        const manifest = (await mRes.json()) as {
          name?: string;
          short_name?: string;
          icons?: { sizes?: string; purpose?: string }[];
          screenshots?: { src?: string; form_factor?: string }[];
        };
        manifestOk = Boolean(manifest.name && manifest.short_name);
        const sizes = (manifest.icons || []).map((i) => i.sizes || '');
        const hasMaskable = (manifest.icons || []).some((i) =>
          (i.purpose || '').includes('maskable')
        );
        iconsOk = sizes.includes('192x192') && sizes.includes('512x512') && hasMaskable;
        screenshotsOk = (manifest.screenshots || []).length >= 2;
      }
    } catch {
      manifestOk = false;
    }

    items.push({
      id: 'manifest',
      label: 'بيان التطبيق الرسمي (Web Manifest)',
      detail: manifestOk ? 'اسم التطبيق واختصاراته وإعدادات العرض مكتملة' : 'تعذر قراءة ملف البيان',
      ok: manifestOk,
    });
    items.push({
      id: 'icons',
      label: 'أيقونات المتاجر القياسية (192 / 512 / Maskable)',
      detail: iconsOk ? 'جميع المقاسات وأيقونة الأندرويد القابلة للقناع متوفرة' : 'تحقق من الأيقونات',
      ok: iconsOk,
    });
    items.push({
      id: 'screenshots',
      label: 'لقطات الشاشة لمتجر ويندوز والأندرويد',
      detail: screenshotsOk ? 'تم إرفاق لقطة الحاسوب العريضة ولقطة الهاتف' : 'يرجى فحص لقطات المتجر',
      ok: screenshotsOk,
    });

    // 4. Privacy Policy public endpoint
    let privacyOk = false;
    try {
      const pRes = await fetch('/privacy', { cache: 'no-store' });
      privacyOk = pRes.ok;
    } catch {
      privacyOk = false;
    }
    items.push({
      id: 'privacy',
      label: 'صفحة سياسة الخصوصية العامة (/privacy)',
      detail: privacyOk
        ? 'متاحة مباشرة للمتاجر بدون تسجيل دخول'
        : 'تعذر الوصول لرابط الخصوصية العام',
      ok: privacyOk,
    });

    // 5. Android AssetLinks
    let assetLinksOk = false;
    try {
      const aRes = await fetch('/.well-known/assetlinks.json', { cache: 'no-store' });
      if (aRes.ok) {
        const list = (await aRes.json()) as unknown[];
        assetLinksOk = Array.isArray(list);
      }
    } catch {
      assetLinksOk = false;
    }
    items.push({
      id: 'assetlinks',
      label: 'نقطة التحقق الرقمي للأندرويد (Asset Links)',
      detail: assetLinksOk
        ? 'المسار جاهز — أضف بصمة SHA-256 عند استخراج APK'
        : 'تعذر فحص ملف التحقق',
      ok: assetLinksOk,
    });

    setReadinessItems(items);
    setChecking(false);
  }, []);

  const loadApksStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/publishing/apks/status', { cache: 'no-store' });
      const data = (await res.json()) as {
        ok?: boolean;
        apks?: { sales: ApkStatusEntry; driver: ApkStatusEntry };
      };
      if (data.ok && data.apks) {
        setApks(data.apks);
      }
    } catch {
      // ignore offline
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/publishing/config')
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            ok?: boolean;
            config?: PublishingConfig;
            urls?: { origin?: string };
          } | null
        ) => {
          if (!active || !data?.ok || !data.config) return;
          setConfig(data.config);
          setFingerprintInput((data.config.sha256Fingerprints || []).join('\n'));
          if (data.urls?.origin) setPublicOrigin(data.urls.origin);
        }
      )
      .catch(() => {});

    void loadApksStatus();
    void runReadinessChecks();
    return () => {
      active = false;
    };
  }, [runReadinessChecks, loadApksStatus]);

  const handleUploadApk = async (appKind: 'sales' | 'driver', file: File) => {
    setUploadingApk(appKind);
    setApkError(null);
    setApkMessage(null);
    try {
      const buf = await file.arrayBuffer();
      const res = await fetch(`/api/publishing/apk/${appKind}`, {
        method: 'POST',
        credentials: 'include',
        headers: getCloudAuthHeaders({
          'Content-Type': 'application/vnd.android.package-archive',
        }),
        body: buf,
      });
      const data = (await res.json()) as {
        ok?: boolean;
        apks?: { sales: ApkStatusEntry; driver: ApkStatusEntry };
        error?: string;
      };
      if (!res.ok || !data.ok || !data.apks) {
        setApkError(data.error || 'تعذر رفع ملف APK.');
        return;
      }
      setApks(data.apks);
      setApkMessage(
        appKind === 'driver'
          ? 'تم رفع ملف APK لتطبيق «ناقل الفريداوي» وهو جاهز للتنزيل المباشر على الهواتف الآن!'
          : 'تم رفع ملف APK لتطبيق «الفريداوي للحديد والصلب» وهو جاهز للتنزيل المباشر على الهواتف الآن!'
      );
    } catch {
      setApkError('حدث خطأ أثناء رفع ملف APK إلى الخادم.');
    } finally {
      setUploadingApk(null);
    }
  };

  const handleRemoveApk = async (appKind: 'sales' | 'driver') => {
    setUploadingApk(appKind);
    setApkError(null);
    setApkMessage(null);
    try {
      const res = await fetch(`/api/publishing/apk/${appKind}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: getCloudAuthHeaders(),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        apks?: { sales: ApkStatusEntry; driver: ApkStatusEntry };
      };
      if (data.ok && data.apks) {
        setApks(data.apks);
        setConfig((c) => ({
          ...c,
          ...(appKind === 'sales' ? { salesApkUrl: '' } : { driverApkUrl: '' }),
        }));
      }
    } catch {
      setApkError('تعذر إزالة الملف.');
    } finally {
      setUploadingApk(null);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveError(null);
    setSaveMessage(null);
    try {
      const fingerprints = fingerprintInput
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await fetch('/api/publishing/config', {
        method: 'PUT',
        credentials: 'include',
        headers: getCloudAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          ...config,
          sha256Fingerprints: fingerprints,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        config?: PublishingConfig;
      };
      if (!res.ok || !data.ok) {
        setSaveError(data.error || 'تعذر حفظ الإعدادات.');
      } else {
        if (data.config) {
          setConfig(data.config);
          setFingerprintInput((data.config.sha256Fingerprints || []).join('\n'));
        }
        setSaveMessage('تم حفظ إعدادات المتاجر وتحديث ملف التحقق الرقمي للأندرويد بنجاح.');
        void runReadinessChecks();
      }
    } catch {
      setSaveError('حدث خطأ أثناء الاتصال بالخادم.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 2200);
    } catch {
      setCopiedId(null);
    }
  };

  const downloadJsonFile = (filename: string, data: unknown) => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownloadCapacitor = () => {
    const cleanCustomUrl = config.customPublicUrl?.trim();
    downloadJsonFile('capacitor.config.json', {
      appId: config.packageId,
      appName: 'الفريداوي للحديد والصلب',
      webDir: 'dist',
      bundledWebRuntime: false,
      ...(cleanCustomUrl
        ? {
            server: {
              url: cleanCustomUrl,
              cleartext: false,
              androidScheme: 'https',
            },
          }
        : {}),
      android: {
        allowMixedContent: false,
        captureInput: true,
        backgroundColor: '#050408',
      },
    });
  };

  const handleDownloadTwa = () => {
    let host = 'ais-pre-pkf36adhtj3oknn4szfskk-605358050444.europe-west2.run.app';
    try {
      host = new URL(origin).host;
    } catch {
      // keep default
    }
    downloadJsonFile('twa-manifest.json', {
      packageId: config.packageId,
      host,
      name: 'الفريداوي للحديد والصلب',
      launcherName: 'الفريداوي',
      display: 'standalone',
      themeColor: '#050408',
      backgroundColor: '#050408',
      startUrl: '/',
      iconUrl: `${origin}/pwa-512x512.png`,
      maskableIconUrl: `${origin}/pwa-maskable-512x512.png`,
      webManifestUrl: `${origin}/manifest.webmanifest`,
      appVersionName: config.appVersion,
      signingKey: {
        alias: 'alfuraidawi',
        sha256Fingerprints: config.sha256Fingerprints,
      },
    });
  };

  const readyCount = readinessItems.filter((i) => i.ok).length;
  const totalCount = readinessItems.length || 7;
  const pwabuilderLink = `https://www.pwabuilder.com/reportcard?site=${encodeURIComponent(origin)}`;

  return (
    <div className="space-y-5">
      {/* Top Banner + QR Share Entry */}
      <div className="bg-[#0C0A14] text-[#F7F5FB] rounded-[24px] border border-[#D4AF37]/45 p-5 sm:p-6 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-[#140E24] border border-[#D4AF37]/45 text-[#F5D061] flex items-center justify-center shrink-0">
              <Package className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-extrabold text-white">
                مركز النشر المجاني وتجهيز المتاجر
              </h2>
              <p className="text-xs text-[#C4B5FD] mt-0.5">
                التثبيت المباشر على الآيفون والأندرويد + متجر ويندوز وحزمة APK
              </p>
            </div>
          </div>

          <div className="px-3.5 py-2 rounded-xl bg-[#140E24] border border-[#D4AF37]/35 text-xs font-extrabold text-[#F5D061] tabular-nums whitespace-nowrap">
            الجاهزية: {readyCount} / {totalCount}
          </div>
        </div>

        <PWAInstallButton variant="card" businessName={businessName} />

        {/* Dual-App Direct Download Center & Real APK Hosting */}
        <div className="rounded-2xl bg-[#140E24] border border-[#7C3AED]/55 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#050408] border border-[#D4AF37]/50 text-[#F5D061] flex items-center justify-center shrink-0">
                <HardDriveDownload className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-white">
                  التنزيل المباشر على الأجهزة بدون رابط أو اختصار (للتطبيقين)
                </div>
                <div className="text-[11px] text-[#C4B5FD]">
                  نزّل حزم الحاسوب مباشرة أو ارفع ملفات <span dir="ltr" className="font-mono">.apk</span> للأندرويد ليحملها أي شخص مباشرة من صفحة <span dir="ltr" className="font-mono text-[#F5D061]">/download</span>
                </div>
              </div>
            </div>

            <a
              href="/download"
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[42px] px-4 rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <ExternalLink className="w-4 h-4" />
              <span>فتح صفحة التنزيل المباشر (/download)</span>
            </a>
          </div>

          {apkError && (
            <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-700/70 text-xs font-bold text-rose-100">
              {apkError}
            </div>
          )}
          {apkMessage && (
            <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-500/60 text-xs font-extrabold text-emerald-100">
              {apkMessage}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {/* Sales App Direct Download & APK Uploader */}
            <div className="rounded-2xl bg-[#050408] border border-[#D4AF37]/40 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-extrabold text-[#F5D061]">
                  <Smartphone className="w-4 h-4" />
                  <span>1) تطبيق إدارة المبيعات (الفريداوي)</span>
                </div>
                {apks?.sales.ready ? (
                  <span className="text-[11px] font-extrabold text-emerald-400">APK جاهز</span>
                ) : (
                  <span className="text-[11px] font-bold text-[#A699C2]">بانتظار رفع APK</span>
                )}
              </div>

              <div className="space-y-2">
                <a
                  href="/api/download/package/sales-app-setup.zip"
                  download="AlFuraidawi-Sales-Setup.zip"
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[#140E24] border border-[#D4AF37]/45 hover:border-[#D4AF37] text-xs font-extrabold text-white inline-flex items-center justify-center gap-2"
                >
                  <Laptop className="w-4 h-4 text-[#F5D061]" />
                  <span>تنزيل البرنامج المغلف الكامل للكمبيوتر (بدون روابط)</span>
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingApk === 'sales' ? 'جارٍ الرفع...' : 'رفع ملف المبيعات (.apk)'}</span>
                  <input
                    type="file"
                    accept=".apk,application/vnd.android.package-archive"
                    className="sr-only"
                    disabled={uploadingApk !== null}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadApk('sales', f);
                      e.target.value = '';
                    }}
                  />
                </label>

                {apks?.sales.ready && (
                  <>
                    <a
                      href={apks.sales.directDownloadPath}
                      download="alfuraidawi-sales.apk"
                      className="min-h-[40px] px-3 rounded-xl bg-emerald-600 text-white text-xs font-extrabold inline-flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>تنزيل APK</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleRemoveApk('sales')}
                      className="min-h-[40px] px-2.5 rounded-xl bg-rose-500/15 text-rose-300 cursor-pointer"
                      aria-label="حذف ملف APK المبيعات"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Driver App Direct Download & APK Uploader */}
            <div className="rounded-2xl bg-[#050408] border border-[#7C3AED]/55 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-extrabold text-[#C4B5FD]">
                  <Truck className="w-4 h-4" />
                  <span>2) تطبيق الناقل المنفصل (ناقل الفريداوي)</span>
                </div>
                {apks?.driver.ready ? (
                  <span className="text-[11px] font-extrabold text-emerald-400">APK جاهز</span>
                ) : (
                  <span className="text-[11px] font-bold text-[#A699C2]">بانتظار رفع APK</span>
                )}
              </div>

              <div className="space-y-2">
                <a
                  href="/api/download/package/driver-app-setup.zip"
                  download="AlFuraidawi-Driver-Setup.zip"
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[#140E24] border border-[#7C3AED]/55 hover:border-[#D4AF37] text-xs font-extrabold text-white inline-flex items-center justify-center gap-2"
                >
                  <Laptop className="w-4 h-4 text-[#C4B5FD]" />
                  <span>تنزيل برنامج الناقل المغلف الكامل للكمبيوتر (بدون روابط)</span>
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingApk === 'driver' ? 'جارٍ الرفع...' : 'رفع ملف الناقل (.apk)'}</span>
                  <input
                    type="file"
                    accept=".apk,application/vnd.android.package-archive"
                    className="sr-only"
                    disabled={uploadingApk !== null}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadApk('driver', f);
                      e.target.value = '';
                    }}
                  />
                </label>

                {apks?.driver.ready && (
                  <>
                    <a
                      href={apks.driver.directDownloadPath}
                      download="alfuraidawi-driver.apk"
                      className="min-h-[40px] px-3 rounded-xl bg-emerald-600 text-white text-xs font-extrabold inline-flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>تنزيل APK</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleRemoveApk('driver')}
                      className="min-h-[40px] px-2.5 rounded-xl bg-rose-500/15 text-rose-300 cursor-pointer"
                      aria-label="حذف ملف APK الناقل"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {isPreviewCookieWallHost && (
        <div className="bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-700/70 rounded-[22px] p-4 sm:p-5 space-y-2 text-xs text-amber-950 dark:text-amber-100">
          <div className="font-extrabold text-sm flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>لماذا يظهر الآن كـ «اختصار» أو يُرفض في apks.dev و PWABuilder؟</span>
          </div>
          <p className="leading-relaxed">
            أنت الآن داخل رابط المعاينة المؤقت (<span className="font-mono" dir="ltr">ais-pre-...</span>) الذي يفرض بوابة دخول/كوكيز، لذلك ترفض مواقع تحويل الروابط مثل <span className="font-mono" dir="ltr">apks.dev</span> أو <span className="font-mono" dir="ltr">PWABuilder</span> قراءته، وبعض المتصفحات تثبّته كاختصار مؤقت بدلاً من حزمة أندرويد كاملة.
          </p>
          <p className="leading-relaxed">
            <strong>لتحويله إلى تطبيق مستقل حقيقي أو ملف APK فعلي:</strong> اضغط زر النشر (<strong>Deploy</strong>) في أعلى المنصة للحصول على رابط عام نظيف ثم ضعه في حقل «رابط النشر العام النظيف» أدناه، أو استخدم مسار <strong>بناء APK الأوفلاين التلقائي</strong> أسفل الصفحة.
          </p>
        </div>
      )}

      {/* Main 2-Column Responsive Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* Column 1: Live Readiness Checklist */}
        <div className="bg-white dark:bg-[#0C0A14] rounded-[22px] border border-[#DDD6EB] dark:border-[#241B3A] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-[#0C0A14] dark:text-[#F7F5FB]">
                فحص جاهزية المتاجر التلقائي
              </h3>
              <p className="text-[11px] text-[#6B7280] dark:text-[#A699C2]">
                يتحقق من جميع الشروط الفنية لمتجر ويندوز وتغليف الأندرويد
              </p>
            </div>
            <button
              type="button"
              onClick={() => void runReadinessChecks()}
              disabled={checking}
              className="min-h-[44px] min-w-[44px] px-3 py-2 rounded-xl bg-[#F6F4FA] dark:bg-[#140E24] text-xs font-bold text-[#0C0A14] dark:text-[#F7F5FB] flex items-center gap-1.5 cursor-pointer hover:border-[#D4AF37] border border-transparent whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
              <span>إعادة الفحص</span>
            </button>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {readinessItems.map((item) => (
              <div key={item.id} className="px-4 sm:px-5 py-3.5 flex items-start gap-3">
                <div className="mt-0.5 shrink-0">
                  {item.ok ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <AlertTriangle className="w-5 h-5 text-amber-500" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs sm:text-[13px] font-extrabold text-[#0C0A14] dark:text-[#F7F5FB]">
                    {item.label}
                  </div>
                  <div className="text-[11px] text-[#6B7280] dark:text-[#A699C2] mt-0.5">
                    {item.detail}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="p-4 bg-[#F3EFFA] dark:bg-[#141022] border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={onOpenPrivacy}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] text-xs font-extrabold text-[#0C0A14] dark:text-[#F5D061] flex items-center gap-1.5 cursor-pointer hover:border-[#D4AF37] whitespace-nowrap"
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>مراجعة سياسة الخصوصية والدعم</span>
            </button>
            <a
              href="/manifest.webmanifest"
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold text-[#6B7280] dark:text-[#A699C2] hover:text-[#0C0A14] dark:hover:text-white flex items-center gap-1 whitespace-nowrap"
            >
              <FileCode2 className="w-4 h-4 shrink-0" />
              <span>معاينة ملف البيان</span>
            </a>
          </div>
        </div>

        {/* Column 2: Packaging Identity & AssetLinks Form */}
        <form
          onSubmit={handleSaveConfig}
          className="bg-white dark:bg-[#0C0A14] rounded-[22px] border border-[#DDD6EB] dark:border-[#241B3A] p-4 sm:p-5 space-y-4"
        >
          <div>
            <h3 className="text-sm font-extrabold text-[#0C0A14] dark:text-[#F7F5FB]">
              بيانات الهوية والتوقيع للمتاجر
            </h3>
            <p className="text-[11px] text-[#6B7280] dark:text-[#A699C2] mt-0.5">
              تُحدّث تلقائياً صفحة الخصوصية وملف التحقق الرقمي للأندرويد وحزمة التغليف
            </p>
          </div>

          {saveError && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-bold text-red-700 dark:text-red-300">
              {saveError}
            </div>
          )}
          {saveMessage && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-700 dark:text-emerald-300">
              {saveMessage}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="text-xs font-bold text-[#374151] dark:text-[#C4B5FD]">
                اسم الناشر الرسمي
              </span>
              <input
                type="text"
                value={config.publisherName}
                onChange={(e) => setConfig((c) => ({ ...c, publisherName: e.target.value }))}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#F3EFFA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#241B3A] text-xs font-semibold text-[#0C0A14] dark:text-white focus:outline-none focus:border-[#D4AF37]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-xs font-bold text-[#374151] dark:text-[#C4B5FD]">
                معرّف الحزمة (Package ID)
              </span>
              <input
                type="text"
                dir="ltr"
                value={config.packageId}
                onChange={(e) => setConfig((c) => ({ ...c, packageId: e.target.value }))}
                placeholder="iq.alfuraidawi.steel.ledger"
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#F3EFFA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#241B3A] text-xs font-mono text-[#0C0A14] dark:text-white focus:outline-none focus:border-[#D4AF37]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-xs font-bold text-[#374151] dark:text-[#C4B5FD]">
                بريد الدعم الفني في المتاجر
              </span>
              <input
                type="email"
                dir="ltr"
                value={config.supportEmail}
                onChange={(e) => setConfig((c) => ({ ...c, supportEmail: e.target.value }))}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#F3EFFA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#241B3A] text-xs font-mono text-[#0C0A14] dark:text-white focus:outline-none focus:border-[#D4AF37]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-xs font-bold text-[#374151] dark:text-[#C4B5FD]">
                رقم هاتف الدعم (اختياري)
              </span>
              <input
                type="text"
                dir="ltr"
                value={config.supportPhone}
                onChange={(e) => setConfig((c) => ({ ...c, supportPhone: e.target.value }))}
                placeholder="07XXXXXXXXX"
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#F3EFFA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#241B3A] text-xs font-mono text-[#0C0A14] dark:text-white focus:outline-none focus:border-[#D4AF37]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-xs font-bold text-[#374151] dark:text-[#C4B5FD]">
                إصدار الحزمة
              </span>
              <input
                type="text"
                dir="ltr"
                value={config.appVersion}
                onChange={(e) => setConfig((c) => ({ ...c, appVersion: e.target.value }))}
                placeholder="1.2.0"
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#F3EFFA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#241B3A] text-xs font-mono text-[#0C0A14] dark:text-white focus:outline-none focus:border-[#D4AF37]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-xs font-bold text-[#374151] dark:text-[#C4B5FD]">
                معرّف ناشر ويندوز (اختياري)
              </span>
              <input
                type="text"
                dir="ltr"
                value={config.windowsPublisherId}
                onChange={(e) => setConfig((c) => ({ ...c, windowsPublisherId: e.target.value }))}
                placeholder="CN=XXXXXXXX-XXXX..."
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#F3EFFA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#241B3A] text-xs font-mono text-[#0C0A14] dark:text-white focus:outline-none focus:border-[#D4AF37]"
              />
            </label>
          </div>

          <label className="space-y-1 block">
            <span className="text-xs font-bold text-[#374151] dark:text-[#C4B5FD]">
              رابط النشر العام النظيف (مثل رابط Cloud Run بعد النشر — اختياري لتغليف APK بدون حظر)
            </span>
            <input
              type="url"
              dir="ltr"
              value={config.customPublicUrl || ''}
              onChange={(e) => setConfig((c) => ({ ...c, customPublicUrl: e.target.value }))}
              placeholder="https://your-app-service.run.app"
              className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#F3EFFA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#241B3A] text-xs font-mono text-[#0C0A14] dark:text-white focus:outline-none focus:border-[#D4AF37]"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="text-xs font-bold text-[#374151] dark:text-[#C4B5FD]">
                رابط ملف APK المباشر للمبيعات (GitHub Release — اختياري)
              </span>
              <input
                type="url"
                dir="ltr"
                value={config.salesApkUrl || ''}
                onChange={(e) => setConfig((c) => ({ ...c, salesApkUrl: e.target.value }))}
                placeholder="https://github.com/.../alfuraidawi-sales.apk"
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#F3EFFA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#241B3A] text-xs font-mono text-[#0C0A14] dark:text-white focus:outline-none focus:border-[#D4AF37]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-xs font-bold text-[#374151] dark:text-[#C4B5FD]">
                رابط ملف APK المباشر للناقل (GitHub Release — اختياري)
              </span>
              <input
                type="url"
                dir="ltr"
                value={config.driverApkUrl || ''}
                onChange={(e) => setConfig((c) => ({ ...c, driverApkUrl: e.target.value }))}
                placeholder="https://github.com/.../alfuraidawi-driver.apk"
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#F3EFFA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#241B3A] text-xs font-mono text-[#0C0A14] dark:text-white focus:outline-none focus:border-[#D4AF37]"
              />
            </label>
          </div>

          <label className="space-y-1 block">
            <span className="text-xs font-bold text-[#374151] dark:text-[#C4B5FD]">
              بصمة شهادة توقيع الأندرويد SHA-256 (لتفعيل Asset Links بدون شريط متصفح)
            </span>
            <textarea
              rows={2}
              dir="ltr"
              value={fingerprintInput}
              onChange={(e) => setFingerprintInput(e.target.value)}
              placeholder="AA:BB:CC:..."
              className="w-full px-3 py-2 rounded-xl bg-[#F3EFFA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#241B3A] text-[11px] font-mono text-[#0C0A14] dark:text-white focus:outline-none focus:border-[#D4AF37]"
            />
          </label>

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[48px] py-2.5 px-4 rounded-2xl bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408] text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer hover:opacity-90 disabled:opacity-60 whitespace-nowrap"
          >
            <Save className="w-4 h-4 shrink-0" />
            <span>{saving ? 'جارٍ الحفظ...' : 'حفظ بيانات النشر وتحديث Asset Links'}</span>
          </button>
        </form>
      </div>

      {/* Free Store Packaging & Export Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Card A: Windows Store Free via PWABuilder */}
        <div className="bg-white dark:bg-[#0C0A14] rounded-[22px] border border-[#DDD6EB] dark:border-[#241B3A] p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#0C0A14] text-[#F5D061] flex items-center justify-center shrink-0">
              <Laptop className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-[#0C0A14] dark:text-[#F7F5FB]">
                التغليف والنشر المجاني على متجر ويندوز (Microsoft Store)
              </h3>
              <p className="text-[11px] text-[#6B7280] dark:text-[#A699C2] mt-0.5">
                متاح مجاناً للمطورين الأفراد — حوّل التطبيق إلى حزمة MSIX جاهزة عبر أداة PWABuilder الرسمية
              </p>
            </div>
          </div>

          <ol className="list-decimal pr-5 space-y-1.5 text-xs text-[#374151] dark:text-[#C4B5FD]">
            <li>افتح أداة PWABuilder المجانية عبر الزر أدناه (يتم تعبئة رابط تطبيقك تلقائياً).</li>
            <li>اختر <strong>Package for stores ← Windows</strong> واضغط توليد حزمة MSIX مجاناً.</li>
            <li>في نموذج متجر ويندوز ضع رابط الخصوصية العام من هنا واختر النشر المجاني.</li>
          </ol>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <a
              href={pwabuilderLink}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <ExternalLink className="w-4 h-4 shrink-0" />
              <span>فتح التطبيق في PWABuilder</span>
            </a>

            <a
              href="/api/publishing/bundle.json"
              download="alfuraidawi-store-pack.json"
              className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#F6F4FA] dark:bg-[#140E24] border border-[#DDD6EB] dark:border-[#241B3A] text-xs font-extrabold text-[#0C0A14] dark:text-[#F7F5FB] flex items-center justify-center gap-1.5 hover:border-[#D4AF37] whitespace-nowrap"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>تنزيل حزمة إعدادات المتاجر</span>
            </a>
          </div>
        </div>

        {/* Card B: Android APK & Free Android Stores */}
        <div className="bg-white dark:bg-[#0C0A14] rounded-[22px] border border-[#DDD6EB] dark:border-[#241B3A] p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#0C0A14] text-[#F5D061] flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-[#0C0A14] dark:text-[#F7F5FB]">
                ملفات التغليف إلى ملف APK ومتاجر الأندرويد المجانية
              </h3>
              <p className="text-[11px] text-[#6B7280] dark:text-[#A699C2] mt-0.5">
                متوافق مع التوزيع المباشر APK، ومتجر سامسونج Galaxy Store، وأمازون Appstore مجاناً
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-[#F3EFFA] dark:bg-[#141022] border border-[#E5E7EB] dark:border-[#241B3A] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-bold text-[#374151] dark:text-[#C4B5FD]">
                مسار التحقق الرقمي للأندرويد:
              </span>
              <button
                type="button"
                onClick={() => void handleCopy(`${origin}/.well-known/assetlinks.json`, 'asset')}
                className="inline-flex items-center gap-1 font-extrabold text-[#9A721E] dark:text-[#F5D061] cursor-pointer"
              >
                {copiedId === 'asset' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>تم النسخ</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>نسخ المسار</span>
                  </>
                )}
              </button>
            </div>
            <div className="text-[11px] font-mono break-all text-[#4B5563] dark:text-[#A699C2]" dir="ltr">
              {origin}/.well-known/assetlinks.json
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleDownloadTwa}
              className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#D4AF37]/40 text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer hover:opacity-90 whitespace-nowrap"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>ملف تغليف APK (TWA)</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadCapacitor}
              className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#F6F4FA] dark:bg-[#140E24] border border-[#DDD6EB] dark:border-[#241B3A] text-xs font-extrabold text-[#0C0A14] dark:text-[#F7F5FB] flex items-center justify-center gap-1.5 cursor-pointer hover:border-[#D4AF37] whitespace-nowrap"
            >
              <Globe className="w-4 h-4 shrink-0" />
              <span>ملف Capacitor (أوفلاين)</span>
            </button>
          </div>
        </div>
      </div>

      {/* Standalone Offline APK Builder (GitHub Actions - No Android Studio Needed) */}
      <div className="bg-[#0C0A14] text-[#F7F5FB] rounded-[24px] border border-[#7C3AED]/55 p-5 sm:p-6 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#140E24] border border-[#D4AF37]/45 text-[#F5D061] flex items-center justify-center shrink-0">
              <Rocket className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-extrabold text-white">
                توليد ملف APK حقيقي مستقل (أوفلاين 100% — بدون Android Studio)
              </h3>
              <p className="text-[11px] sm:text-xs text-[#C4B5FD] mt-0.5 leading-relaxed">
                لأن البيئة السحابية هنا لا تحتوي على أدوات مترجم أندرويد (<span className="font-mono" dir="ltr">Android SDK</span>)، جهّزنا لك ملف بناء تلقائي سحابي مجاني لـ GitHub Actions يُدمج فيه التطبيق بالكامل داخل ملف <span className="font-mono" dir="ltr">.apk</span> حقيقي بدون شريط متصفح أو رابط خارجي.
              </p>
            </div>
          </div>
        </div>

        <ol className="list-decimal pr-5 space-y-1.5 text-xs text-[#DDD6EB] leading-relaxed">
          <li>ارفع المشروع إلى مستودع في <strong>GitHub</strong> — ملف البناء المزدوج <span className="font-mono text-[#F5D061]" dir="ltr">.github/workflows/build-both-apks.yml</span> مرفق تلقائياً داخل المشروع ليبني التطبيقين معاً (<span className="font-mono text-[#F5D061]" dir="ltr">alfuraidawi-sales.apk</span> و <span className="font-mono text-[#F5D061]" dir="ltr">alfuraidawi-driver.apk</span>).</li>
          <li>أو نزّل ملف بناء كل تطبيق بشكل منفرد بالأسفل وضعه في <span className="font-mono text-[#F5D061]" dir="ltr">.github/workflows/</span>.</li>
          <li>ادخل تبويب <strong>Actions</strong> في GitHub واضغط تشغيل؛ ثم ارفع ملفات <span className="font-mono text-[#F5D061]" dir="ltr">.apk</span> الناتجة في الأعلى لتنزيلها مباشرة على الهواتف بدون أي رابط أو متصفح.</li>
        </ol>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <a
            href="/api/publishing/build-apk.yml"
            download="build-apk.yml"
            className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>ملف بناء APK المبيعات</span>
          </a>

          <a
            href="/api/publishing/build-driver-apk.yml"
            download="build-driver-apk.yml"
            className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>ملف بناء APK الناقل</span>
          </a>

          <button
            type="button"
            onClick={handleDownloadCapacitor}
            className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#140E24] border border-[#7C3AED]/55 hover:border-[#D4AF37] text-[#F7F5FB] text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <FileCode2 className="w-4 h-4 shrink-0 text-[#C4B5FD]" />
            <span>تنزيل capacitor.config.json</span>
          </button>
        </div>
      </div>
    </div>
  );
}
