import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import {
  Check,
  ChevronLeft,
  Copy,
  Download,
  ExternalLink,
  Laptop,
  Printer,
  QrCode,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { DocumentQrCode } from './DocumentQrCode';

export const DIRECT_INSTALL_URL =
  'https://ais-pre-pkf36adhtj3oknn4szfskk-605358050444.europe-west2.run.app';

type DevicePlatform = 'ios' | 'android' | 'windows';

interface PWAInstallButtonProps {
  variant?: 'card' | 'row' | 'button';
  businessName?: string;
}

export function PWAInstallButton({
  variant = 'card',
  businessName = 'الفريداوي للحديد والصلب',
}: PWAInstallButtonProps) {
  const { canNativeInstall, isInstalled, isInIframe, isIOS, promptInstall } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);
  const [downloadingPoster, setDownloadingPoster] = useState(false);
  const [platformTab, setPlatformTab] = useState<DevicePlatform>(() => {
    if (typeof navigator !== 'undefined') {
      const ua = navigator.userAgent.toLowerCase();
      if (/iphone|ipad|ipod/.test(ua)) return 'ios';
      if (/android/.test(ua)) return 'android';
    }
    return isIOS ? 'ios' : 'windows';
  });

  useEffect(() => {
    const handleAfterPrint = () => {
      document.body.classList.remove('is-printing-modal');
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      window.removeEventListener('afterprint', handleAfterPrint);
      document.body.classList.remove('is-printing-modal');
    };
  }, []);

  const installHref =
    typeof window !== 'undefined' && !isInIframe ? window.location.origin : DIRECT_INSTALL_URL;

  const handleAction = async () => {
    if (canNativeInstall && variant === 'button') {
      const outcome = await promptInstall();
      if (outcome === 'accepted') return;
    }
    setShowGuide(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(installHref);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: businessName,
          text: `تثبيت تطبيق ${businessName} مباشرة على الهاتف أو الحاسوب`,
          url: installHref,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    await handleCopyUrl();
  };

  const handlePrintPoster = () => {
    document.body.classList.add('is-printing-modal');
    window.setTimeout(() => {
      window.print();
    }, 60);
  };

  const handleDownloadPosterPng = async () => {
    setDownloadingPoster(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 900;
      canvas.height = 1180;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // 4K Royal Black canvas background
      ctx.fillStyle = '#050408';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Royal Purple inner border + Gold accent outer border
      ctx.strokeStyle = '#7C3AED';
      ctx.lineWidth = 3;
      ctx.strokeRect(36, 36, canvas.width - 72, canvas.height - 72);

      ctx.strokeStyle = '#D4AF37';
      ctx.lineWidth = 6;
      ctx.strokeRect(24, 24, canvas.width - 48, canvas.height - 48);

      // Title
      ctx.fillStyle = '#F5D061';
      ctx.font = 'bold 46px Cairo, Tahoma, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(businessName, canvas.width / 2, 130);

      ctx.fillStyle = '#C4B5FD';
      ctx.font = '600 26px Cairo, Tahoma, Arial, sans-serif';
      ctx.fillText('امسح الرمز بكاميرا الهاتف لتثبيت التطبيق مجاناً', canvas.width / 2, 185);

      // White card behind QR
      const cardW = 540;
      const cardH = 540;
      const cardX = (canvas.width - cardW) / 2;
      const cardY = 250;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.roundRect(cardX, cardY, cardW, cardH, 32);
      ctx.fill();

      const qrDataUrl = await QRCode.toDataURL(installHref, {
        width: 460,
        margin: 1,
        errorCorrectionLevel: 'M',
        color: { dark: '#050408', light: '#FFFFFF' },
      });

      await new Promise<void>((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, cardX + 40, cardY + 40, 460, 460);
          resolve();
        };
        img.onerror = () => reject(new Error('QR load failed'));
        img.src = qrDataUrl;
      });

      // Platform instructions
      ctx.fillStyle = '#F7F5FB';
      ctx.font = 'bold 28px Cairo, Tahoma, Arial, sans-serif';
      ctx.fillText('آيفون (Safari): مشاركة ← إضافة إلى الشاشة الرئيسية', canvas.width / 2, 875);
      ctx.fillText('أندرويد وويندوز (Chrome / Edge): تثبيت التطبيق', canvas.width / 2, 930);

      ctx.fillStyle = '#9AA0AD';
      ctx.font = '500 20px monospace';
      ctx.fillText(installHref.replace(/^https?:\/\//, ''), canvas.width / 2, 1020);

      ctx.fillStyle = '#D4AF37';
      ctx.font = 'bold 22px Cairo, Tahoma, Arial, sans-serif';
      ctx.fillText('يعمل بدون إنترنت • فواتير • مخزون • حسابات العملاء', canvas.width / 2, 1095);

      const pngUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = pngUrl;
      link.setAttribute('download', 'alfuraidawi-qr-install-poster.png');
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } finally {
      setDownloadingPoster(false);
    }
  };

  return (
    <>
      {variant === 'card' && (
        <button
          type="button"
          onClick={handleAction}
          className="w-full min-h-[60px] bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#7C3AED]/45 hover:border-[#D4AF37] rounded-[20px] px-4 py-3.5 flex items-center justify-between gap-3 text-right shadow-sm transition-all cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/55 flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="font-extrabold text-sm text-[#0C0A14] dark:text-[#F7F5FB] truncate">
                {isInstalled
                  ? 'مركز المشاركة والتثبيت برمز QR'
                  : 'تثبيت ومشاركة التطبيق برمز QR'}
              </div>
              <div className="text-[11px] text-[#594F73] dark:text-[#C4B5FD] truncate">
                مسح سريع للآيفون والأندرويد والويندوز مع بطاقة طباعة
              </div>
            </div>
          </div>
          <span className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold whitespace-nowrap">
            <QrCode className="w-3.5 h-3.5" />
            <span>{isInstalled ? 'رمز QR' : 'تثبيت'}</span>
          </span>
        </button>
      )}

      {variant === 'row' && (
        <button
          type="button"
          onClick={handleAction}
          className="w-full min-h-[60px] px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors text-right cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/55 flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-[15px] sm:text-base text-slate-900 dark:text-white truncate">
                مركز التثبيت والمشاركة (QR)
              </div>
              <div className="text-[11px] text-[#6B7280] dark:text-[#A699C2] truncate">
                تثبيت مجاني على آيفون وأندرويد وويندوز برمز QR
              </div>
            </div>
          </div>
          <ChevronLeft className="w-4 h-4 text-slate-400 shrink-0" />
        </button>
      )}

      {variant === 'button' && (
        <button
          type="button"
          onClick={handleAction}
          className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 py-3 px-4 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] font-extrabold text-sm cursor-pointer transition-colors shadow-sm whitespace-nowrap"
        >
          <QrCode className="w-4 h-4 shrink-0" />
          <span>
            {isInstalled ? 'عرض رمز QR ورابط التثبيت' : 'تثبيت ومشاركة التطبيق (QR)'}
          </span>
        </button>
      )}

      {showGuide &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            dir="rtl"
            className="print-modal-root fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
            onClick={() => setShowGuide(false)}
          >
            <div
              className="w-full max-w-lg bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-t-[28px] sm:rounded-[28px] p-5 sm:p-6 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="no-print flex items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-[#0C0A14] text-[#F5D061] border border-[#D4AF37]/40 flex items-center justify-center shrink-0">
                    <QrCode className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-extrabold text-base text-[#0C0A14] dark:text-[#F7F5FB] truncate">
                      مركز مشاركة وتثبيت التطبيق
                    </h3>
                    <p className="text-[11px] text-[#6B7280] dark:text-[#A699C2]">
                      تثبيت مجاني فوري لجميع الأجهزة بدون متجر مدفوع
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#6B7280] hover:bg-[#F6F4FA] dark:hover:bg-[#141022] cursor-pointer shrink-0"
                  aria-label="إغلاق"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {canNativeInstall && (
                <button
                  type="button"
                  onClick={async () => {
                    const res = await promptInstall();
                    if (res === 'accepted') setShowGuide(false);
                  }}
                  className="no-print w-full min-h-[48px] py-3 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>تثبيت فوري على هذا الجهاز الآن</span>
                </button>
              )}

              {/* Printable QR Counter Card */}
              <div className="rounded-[24px] bg-[#0C0A14] text-[#F7F5FB] border border-[#D4AF37]/45 p-5 flex flex-col items-center text-center gap-3">
                <div className="space-y-0.5">
                  <div className="font-display font-extrabold text-base text-[#F5D061]">
                    {businessName}
                  </div>
                  <div className="text-xs text-[#C4B5FD]">
                    امسح الرمز بكاميرا الهاتف لفتح التطبيق وتثبيته مباشرة
                  </div>
                </div>

                <div className="p-2.5 bg-white rounded-2xl border-2 border-[#D4AF37]/60 shadow-md">
                  <DocumentQrCode value={installHref} size={160} />
                </div>

                <div className="w-full text-[11px] font-mono break-all bg-[#050408] border border-[#241B3A] rounded-xl px-3 py-2 text-[#C4B5FD] select-all" dir="ltr">
                  {installHref}
                </div>
              </div>

              {/* Action Buttons Row */}
              <div className="no-print grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="min-h-[44px] py-2.5 px-3 rounded-xl bg-[#F6F4FA] dark:bg-[#140E24] text-[#0C0A14] dark:text-[#F7F5FB] border border-[#DDD6EB] dark:border-[#241B3A] text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer hover:border-[#D4AF37] whitespace-nowrap"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>تم النسخ</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 shrink-0" />
                      <span>نسخ الرابط</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleNativeShare}
                  className="min-h-[44px] py-2.5 px-3 rounded-xl bg-[#F6F4FA] dark:bg-[#140E24] text-[#0C0A14] dark:text-[#F7F5FB] border border-[#DDD6EB] dark:border-[#241B3A] text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer hover:border-[#D4AF37] whitespace-nowrap"
                >
                  <Share2 className="w-3.5 h-3.5 shrink-0" />
                  <span>مشاركة</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadPosterPng}
                  disabled={downloadingPoster}
                  className="min-h-[44px] py-2.5 px-3 rounded-xl bg-[#F6F4FA] dark:bg-[#140E24] text-[#0C0A14] dark:text-[#F7F5FB] border border-[#DDD6EB] dark:border-[#241B3A] text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer hover:border-[#D4AF37] whitespace-nowrap disabled:opacity-60"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>{downloadingPoster ? 'جارٍ الحفظ...' : 'حفظ الملصق'}</span>
                </button>

                <button
                  type="button"
                  onClick={handlePrintPoster}
                  className="min-h-[44px] py-2.5 px-3 rounded-xl bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408] text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer hover:opacity-90 whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5 shrink-0" />
                  <span>طباعة QR</span>
                </button>
              </div>

              {/* Platform Switcher */}
              <div className="no-print space-y-2.5">
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#F6F4FA] dark:bg-[#050408] rounded-2xl border border-[#E5E7EB] dark:border-[#241B3A]">
                  {(
                    [
                      { id: 'ios', label: 'آيفون (Safari)', icon: Smartphone },
                      { id: 'android', label: 'أندرويد', icon: Smartphone },
                      { id: 'windows', label: 'ويندوز / PC', icon: Laptop },
                    ] as const
                  ).map((tab) => {
                    const Icon = tab.icon;
                    const active = platformTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setPlatformTab(tab.id)}
                        className={`min-h-[42px] px-2 py-2 rounded-xl text-[11px] sm:text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408] shadow-xs'
                            : 'text-[#6B7280] dark:text-[#A699C2]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="rounded-2xl bg-[#F3EFFA] dark:bg-[#141022] border border-[#E5E7EB] dark:border-[#241B3A] p-4 space-y-2 text-xs text-[#374151] dark:text-[#C4B5FD]">
                  {platformTab === 'ios' && (
                    <>
                      <div className="font-extrabold text-[#0C0A14] dark:text-[#F7F5FB]">
                        التثبيت المجاني على آيفون وآيباد (بدون آبل ستور):
                      </div>
                      <ol className="list-decimal pr-4 space-y-1">
                        <li>امسح رمز QR بكاميرا الآيفون أو افتح الرابط في متصفح Safari.</li>
                        <li>اضغط على زر المشاركة أسفل الشاشة (المربع الذي يخرج منه سهم).</li>
                        <li>اختر «إضافة إلى الشاشة الرئيسية» ثم اضغط «إضافة».</li>
                      </ol>
                    </>
                  )}
                  {platformTab === 'android' && (
                    <>
                      <div className="font-extrabold text-[#0C0A14] dark:text-[#F7F5FB]">
                        التثبيت المجاني على أجهزة أندرويد:
                      </div>
                      <ol className="list-decimal pr-4 space-y-1">
                        <li>امسح الرمز أو افتح الرابط عبر متصفح Google Chrome.</li>
                        <li>اضغط قائمة النقاط الثلاث أعلى المتصفح واختر «تثبيت التطبيق».</li>
                        <li>سيظهر التطبيق بأيقونته المستقلة ويعمل بكامل الميزات ودون إنترنت.</li>
                      </ol>
                    </>
                  )}
                  {platformTab === 'windows' && (
                    <>
                      <div className="font-extrabold text-[#0C0A14] dark:text-[#F7F5FB]">
                        التثبيت على ويندوز والحاسوب (Chrome / Edge):
                      </div>
                      <ol className="list-decimal pr-4 space-y-1">
                        <li>افتح رابط التطبيق في متصفح Microsoft Edge أو Google Chrome.</li>
                        <li>اضغط على أيقونة التثبيت (+) داخل شريط العنوان في الأعلى.</li>
                        <li>يعمل كبرنامج سطح مكتب مستقل مع اختصارات للفواتير والعملاء والمخزن.</li>
                      </ol>
                    </>
                  )}

                  {(isInIframe || /ais-(pre|dev)-/i.test(installHref)) && (
                    <div className="rounded-xl bg-amber-500/10 border border-amber-400/40 p-2.5 text-[11px] text-amber-800 dark:text-amber-200 leading-relaxed">
                      لتثبيت البرنامج كملف مغلف كامل بدون اختصارات رابط، نزّل حزمة التثبيت المباشرة للكمبيوتر أو افتح مركز التنزيل أدناه.
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
                    <a
                      href="/api/download/package/sales-app-setup.zip"
                      download="AlFuraidawi-Sales-Setup.zip"
                      className="min-h-[42px] py-2 px-3 rounded-xl bg-[#0C0A14] border border-[#D4AF37]/50 text-[#F5D061] text-xs font-extrabold flex items-center justify-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>تنزيل البرنامج المغلف الكامل (بدون رابط)</span>
                    </a>

                    <a
                      href="/download"
                      className="min-h-[42px] py-2 px-3 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>مركز تنزيل التطبيقين</span>
                    </a>
                  </div>

                  <a
                    href={installHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 min-h-[42px] w-full py-2 px-3 rounded-xl bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] text-[#0C0A14] dark:text-[#F5D061] text-xs font-extrabold flex items-center justify-center gap-1.5 hover:border-[#D4AF37]"
                  >
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    <span>فتح في نافذة جديدة</span>
                  </a>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
