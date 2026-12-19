import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Download,
  ExternalLink,
  HardDriveDownload,
  Laptop,
  RefreshCw,
  Settings,
  ShieldCheck,
  Smartphone,
  Truck,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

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

interface ApksStatusResponse {
  ok?: boolean;
  apks?: {
    sales: ApkStatusEntry;
    driver: ApkStatusEntry;
  };
}

function formatBytesMb(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export function DownloadCenterView({ onBackToSales }: { onBackToSales?: () => void }) {
  const { canNativeInstall, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [apks, setApks] = useState<{ sales: ApkStatusEntry; driver: ApkStatusEntry } | null>(null);
  const [loading, setLoading] = useState(true);
  const [installTip, setInstallTip] = useState<'sales' | 'driver' | null>(null);

  const apkPending = useMemo(() => {
    if (typeof window === 'undefined') return null;
    const param = new URLSearchParams(window.location.search).get('apk_pending');
    return param === 'sales' || param === 'driver' ? param : null;
  }, []);

  const isPreviewHost = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return /ais-(pre|dev)-.*\.run\.app/i.test(window.location.hostname);
  }, []);

  const loadStatus = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/publishing/apks/status', { cache: 'no-store' });
      const data = (await res.json()) as ApksStatusResponse;
      if (data.ok && data.apks) {
        setApks(data.apks);
      }
    } catch {
      // ignore offline
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  const handleNativeSalesInstall = async () => {
    if (canNativeInstall) {
      const outcome = await promptInstall();
      if (outcome === 'accepted') return;
    }
    setInstallTip('sales');
  };

  return (
    <div dir="rtl" className="min-h-screen bg-[#050408] text-[#F7F5FB] flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 h-16 bg-[#0C0A14]/95 backdrop-blur-md border-b border-[#241B3A] px-4 sm:px-6">
        <div className="max-w-5xl mx-auto h-full flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#140E24] border border-[#D4AF37]/55 text-[#F5D061] flex items-center justify-center shrink-0">
              <HardDriveDownload className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="font-extrabold text-sm sm:text-base text-white truncate">
                مركز التنزيل والتثبيت المباشر (حزم مغلفة كاملة)
              </h1>
              <p className="text-[11px] text-[#C4B5FD] truncate">
                تنزيل حزم البرامج الكاملة المستقلة بدون روابط متصفح وبدون اختصارات
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadStatus()}
              disabled={loading}
              className="min-h-[40px] px-3 rounded-xl bg-[#140E24] border border-[#2D2148] hover:border-[#D4AF37] text-xs font-bold text-[#C4B5FD] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">تحديث</span>
            </button>

            {onBackToSales ? (
              <button
                type="button"
                onClick={onBackToSales}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowRight className="w-4 h-4" />
                <span>العودة للمبيعات</span>
              </button>
            ) : (
              <a
                href="/"
                className="min-h-[40px] px-3.5 rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold inline-flex items-center gap-1.5"
              >
                <ArrowRight className="w-4 h-4" />
                <span>فتح نظام المبيعات</span>
              </a>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {apkPending && (
          <div className="rounded-[22px] bg-[#140E24] border border-[#D4AF37]/60 p-4 sm:p-5 flex items-start gap-3 text-xs text-[#F7F5FB]">
            <AlertCircle className="w-5 h-5 text-[#F5D061] shrink-0 mt-0.5" />
            <div className="space-y-1.5 leading-relaxed">
              <div className="font-extrabold text-sm text-[#F5D061]">
                حزمة APK للأندرويد ({apkPending === 'driver' ? 'ناقل الفريداوي' : 'إدارة المبيعات'}) لم تُرفع بعد على الخادم
              </div>
              <p className="text-[#C4B5FD]">
                للكمبيوتر (ويندوز / ماك / لينكس): يمكنك تنزيل <strong>البرنامج المغلف الكامل</strong> مباشرة من البطاقة أدناه وتثبيته فوراً بدون أي روابط أو اختصارات. أما لتثبيت ملف <span dir="ltr" className="font-mono text-[#F5D061]">.apk</span> مباشر على هواتف أندرويد، قم ببناء الحزمة من ملف <span dir="ltr" className="font-mono text-[#F5D061]">build-both-apks.yml</span> ثم ارفعها من «الإعدادات ← النشر وتجهيز المتاجر».
              </p>
            </div>
          </div>
        )}

        {/* Dual Separated Apps Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
          {/* CARD 1: SALES MANAGEMENT APP */}
          <section className="bg-[#0C0A14] border border-[#D4AF37]/50 rounded-[28px] p-5 sm:p-6 flex flex-col justify-between gap-5 shadow-[0_12px_40px_rgba(212,175,55,0.08)]">
            <div className="space-y-4">
              <div className="flex items-start gap-4">
                <img
                  src="/pwa-192x192.png"
                  alt="أيقونة تطبيق الفريداوي للحديد والصلب"
                  className="w-16 h-16 rounded-2xl border border-[#D4AF37]/60 object-cover shrink-0 bg-[#140E24]"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="text-[11px] font-extrabold text-[#F5D061]">
                    التطبيق الأول — خاص بالإدارة والتاجر
                  </div>
                  <h2 className="text-lg sm:text-xl font-extrabold text-white">
                    الفريداوي للحديد والصلب
                  </h2>
                  <p className="text-xs text-[#A699C2] leading-relaxed">
                    إدارة الفواتير والطباعة الحرارية، المخزون والمشتريات، العملاء والديون، السندات، والمراقبة الفورية للناقلين.
                  </p>
                </div>
              </div>

              {/* Offline Complete Self-Contained Desktop Installer */}
              <div className="rounded-2xl bg-[#140E24] border border-[#D4AF37]/45 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-white">
                    <Laptop className="w-4 h-4 text-[#F5D061]" />
                    <span>تثبيت كامل للحاسوب (بدون روابط وبدون اختصار)</span>
                  </div>
                  <span className="text-[11px] font-extrabold text-emerald-400">
                    أوفلاين 100%
                  </span>
                </div>

                <a
                  href="/api/download/package/sales-app-setup.zip"
                  download="AlFuraidawi-Sales-Setup.zip"
                  className="w-full min-h-[52px] px-4 py-3 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-[0_6px_20px_rgba(212,175,55,0.28)]"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>تنزيل البرنامج المغلف الكامل للكمبيوتر</span>
                </a>

                <p className="text-[11px] text-[#C4B5FD] leading-relaxed">
                  يحتوي على كافة ملفات البرنامج مدمجة ومضغوطة بأيقونة البرنامج الأصلية؛ فك الضغط وشغّل <span className="font-mono text-[#F5D061]">تثبيت-البرنامج-على-الجهاز.bat</span> فيثبت في قائمة ابدأ وسطح المكتب بدون أي متطلبات أو إنترنت.
                </p>
              </div>

              {/* Android APK Direct Status */}
              <div className="rounded-2xl bg-[#050408] border border-[#241B3A] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-white">
                    <Smartphone className="w-4 h-4 text-[#F5D061]" />
                    <span>تطبيق الأندرويد المباشر (.APK)</span>
                  </div>
                  {apks?.sales.ready ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>
                        جاهز للتنزيل
                        {apks.sales.fileSizeBytes ? ` (${formatBytesMb(apks.sales.fileSizeBytes)})` : ''}
                      </span>
                    </span>
                  ) : (
                    <span className="text-[11px] font-bold text-[#A699C2]">بانتظار رفع ملف APK</span>
                  )}
                </div>

                {apks?.sales.ready ? (
                  <a
                    href={apks.sales.directDownloadPath}
                    download="alfuraidawi-sales.apk"
                    className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span>تنزيل ملف الأندرويد مباشرة (.APK)</span>
                  </a>
                ) : (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => void handleNativeSalesInstall()}
                      className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#140E24] border border-[#7C3AED]/60 hover:border-[#D4AF37] text-white text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Smartphone className="w-4 h-4 text-[#F5D061] shrink-0" />
                      <span>
                        {isInstalled
                          ? 'تطبيق المبيعات مثبّت بالفعل على جهازك'
                          : 'تثبيت على الهاتف من المتصفح'}
                      </span>
                    </button>
                    <p className="text-[11px] text-[#A699C2] leading-relaxed">
                      {isPreviewHost
                        ? 'ملاحظة: التثبيت من رابط المعاينة المؤقت ينشئ اختصاراً. للحصول على حزمة تثبيت APK كاملة بدون اختصار، حمّل ملف البناء build-apk.yml وارفع الناتج في إعدادات النشر.'
                        : 'للحصول على ملف تثبيت .apk مباشر يرسل للعملاء والهواتف، ارفع ملف APK من قسم «الإعدادات ← النشر وتجهيز المتاجر».'}
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-[#241B3A] flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <a
                  href="/api/publishing/build-apk.yml"
                  download="build-apk.yml"
                  className="text-[11px] font-bold text-[#A699C2] hover:text-[#F5D061] inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>ملف بناء APK (GitHub Actions)</span>
                </a>
                <a
                  href="/?section=publishing"
                  className="text-[11px] font-bold text-[#C4B5FD] hover:text-white inline-flex items-center gap-1"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>رفع APK</span>
                </a>
              </div>

              <a
                href="/"
                className="text-xs font-extrabold text-[#F5D061] inline-flex items-center gap-1 hover:underline"
              >
                <span>فتح برنامج المبيعات</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </section>

          {/* CARD 2: SEPARATE DRIVER APP */}
          <section className="bg-[#0C0A14] border border-[#7C3AED]/65 rounded-[28px] p-5 sm:p-6 flex flex-col justify-between gap-5 shadow-[0_12px_40px_rgba(124,58,237,0.14)]">
            <div className="space-y-4">
              <div className="flex items-start gap-4">
                <img
                  src="/driver-192x192.png"
                  alt="أيقونة تطبيق ناقل الفريداوي المنفصل"
                  className="w-16 h-16 rounded-2xl border border-[#7C3AED]/70 object-cover shrink-0 bg-[#140E24]"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="text-[11px] font-extrabold text-[#C4B5FD]">
                    التطبيق الثاني — منفصل 100% للناقلين والسائقين
                  </div>
                  <h2 className="text-lg sm:text-xl font-extrabold text-white">
                    ناقل الفريداوي
                  </h2>
                  <p className="text-xs text-[#A699C2] leading-relaxed">
                    تطبيق مستقل بأيقونة وبيان وذاكرة منفصلة تماماً: تسجيل دخول، حسابات مقفلة حتى اعتماد التاجر، وإشعار «وصلت البضاعة».
                  </p>
                </div>
              </div>

              {/* Offline Complete Self-Contained Driver Installer */}
              <div className="rounded-2xl bg-[#140E24] border border-[#7C3AED]/60 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-white">
                    <Laptop className="w-4 h-4 text-[#C4B5FD]" />
                    <span>تثبيت كامل للحاسوب (بدون روابط وبدون اختصار)</span>
                  </div>
                  <span className="text-[11px] font-extrabold text-emerald-400">
                    منفصل 100%
                  </span>
                </div>

                <a
                  href="/api/download/package/driver-app-setup.zip"
                  download="AlFuraidawi-Driver-Setup.zip"
                  className="w-full min-h-[52px] px-4 py-3 rounded-2xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-[0_6px_20px_rgba(124,58,237,0.3)]"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>تنزيل برنامج الناقل المغلف الكامل</span>
                </a>

                <p className="text-[11px] text-[#C4B5FD] leading-relaxed">
                  حزمة مغلفة مستقلة تماماً عن برنامج المبيعات بأيقونة الشاحنة؛ فك الضغط وشغّل <span className="font-mono text-[#F5D061]">تثبيت-البرنامج-على-الجهاز.bat</span> للعمل كبرنامج حاسوب مستقل فوراً.
                </p>
              </div>

              {/* Driver APK Direct Status */}
              <div className="rounded-2xl bg-[#050408] border border-[#241B3A] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-white">
                    <Truck className="w-4 h-4 text-[#C4B5FD]" />
                    <span>تطبيق الناقل للأندرويد (.APK)</span>
                  </div>
                  {apks?.driver.ready ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>
                        جاهز للتنزيل
                        {apks.driver.fileSizeBytes ? ` (${formatBytesMb(apks.driver.fileSizeBytes)})` : ''}
                      </span>
                    </span>
                  ) : (
                    <span className="text-[11px] font-bold text-[#A699C2]">بانتظار رفع ملف APK</span>
                  )}
                </div>

                {apks?.driver.ready ? (
                  <a
                    href={apks.driver.directDownloadPath}
                    download="alfuraidawi-driver.apk"
                    className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span>تنزيل تطبيق الناقل للأندرويد (.APK)</span>
                  </a>
                ) : (
                  <div className="space-y-2">
                    <a
                      href="/driver"
                      className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#140E24] border border-[#7C3AED]/60 hover:border-[#D4AF37] text-white text-xs font-extrabold flex items-center justify-center gap-2"
                    >
                      <Truck className="w-4 h-4 text-[#C4B5FD] shrink-0" />
                      <span>فتح شاشة تطبيق الناقل وتثبيته على الهاتف</span>
                    </a>
                    <p className="text-[11px] text-[#A699C2] leading-relaxed">
                      لتحويل تطبيق الناقل إلى ملف <span className="font-mono text-[#C4B5FD]" dir="ltr">.apk</span> يُثبت مباشرة على هاتف أي سائق بدون متصفح أو رابط، حمّل ملف <span className="font-mono text-[#C4B5FD]" dir="ltr">build-driver-apk.yml</span> أو ارفعه من إعدادات النشر.
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-[#241B3A] flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <a
                  href="/api/publishing/build-driver-apk.yml"
                  download="build-driver-apk.yml"
                  className="text-[11px] font-bold text-[#A699C2] hover:text-[#F5D061] inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>ملف بناء APK الناقل (GitHub Actions)</span>
                </a>
                <a
                  href="/?section=publishing"
                  className="text-[11px] font-bold text-[#C4B5FD] hover:text-white inline-flex items-center gap-1"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>رفع APK</span>
                </a>
              </div>

              <a
                href="/driver"
                className="text-xs font-extrabold text-[#C4B5FD] hover:text-white inline-flex items-center gap-1 hover:underline"
              >
                <span>فتح تطبيق الناقل</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </section>
        </div>

        {/* Security & Offline Independence Guarantee */}
        <section className="rounded-[24px] bg-[#0C0A14] border border-[#241B3A] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="space-y-0.5 text-xs">
              <div className="font-extrabold text-white">
                تطبيقان مغلفان ومستقلان كلياً — لا روابط ولا اختصارات متصفح
              </div>
              <p className="text-[#A699C2] leading-relaxed">
                كل حزمة تحتوي على ملفات البرنامج المترجمة بالكامل وأيقونته الأصلية ومشغّل محلي مدمج داخل ويندوز وماك ولينكس بدون الحاجة إلى Node.js أو إنترنت. وتطبيق الناقل يظل مقفلاً تماماً لكل سائق حتى تضيف معلوماته وتفعّله من لوحة التاجر.
              </p>
            </div>
          </div>
        </section>

        {installTip && (
          <div className="rounded-2xl bg-[#140E24] border border-[#D4AF37]/60 p-4 text-xs text-[#F7F5FB] space-y-2">
            <div className="font-extrabold text-[#F5D061]">
              خطوة التثبيت على هاتفك ({isIOS ? 'آيفون Safari' : 'أندرويد Chrome'}):
            </div>
            <p className="leading-relaxed text-[#C4B5FD]">
              {isIOS
                ? 'اضغط زر المشاركة أسفل متصفح Safari ← اختر «إضافة إلى الشاشة الرئيسية» ليصبح برنامجاً مستقلاً على جهازك.'
                : 'اضغط النقاط الثلاث أعلى متصفح Chrome ← اختر «تثبيت التطبيق / Install App» وسيثبّت كبرنامج مستقل دون شريط متصفح.'}
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
