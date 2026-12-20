import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import html2canvas from 'html2canvas-pro';
import {
  BadgeCheck,
  Briefcase,
  Calendar,
  Camera,
  CheckCircle2,
  CreditCard,
  Download,
  Printer,
  RefreshCw,
  ShieldCheck,
  Truck,
  User,
  X,
} from 'lucide-react';
import { COMPANY_EMBLEM_URL } from '../data/seedData';
import type { DriverAccountProfile } from '../types/ledger';
import { formatDateAr, formatNumber } from '../utils/formatters';
import { DocumentQrCode } from './DocumentQrCode';
import { getCloudAuthHeaders } from '../utils/workspaceIdentity';

export async function compressPortraitPhoto(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        // National ID 3:4 portrait aspect ratio (720 x 960) at 4K print clarity
        const targetW = 720;
        const targetH = 960;
        const targetRatio = targetW / targetH;
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        const imgRatio = img.width / img.height;
        let sx = 0;
        let sy = 0;
        let sw = img.width;
        let sh = img.height;
        if (imgRatio > targetRatio) {
          sw = img.height * targetRatio;
          sx = Math.max(0, (img.width - sw) / 2);
        } else {
          sh = img.width / targetRatio;
          sy = Math.max(0, (img.height - sh) / 3);
        }
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
        resolve(canvas.toDataURL('image/jpeg', 0.92));
      };
      img.onerror = () => resolve(null);
      img.src = String(reader.result || '');
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

export function isWorkIdValidNow(driver: DriverAccountProfile): boolean {
  if (!driver.workIdNumber || !driver.workIdExpiresAt) return false;
  const expMs = Date.parse(driver.workIdExpiresAt);
  return Number.isFinite(expMs) && expMs > Date.now();
}

interface DriverWorkIdModalProps {
  driver: DriverAccountProfile;
  businessName: string;
  businessPhone?: string;
  ownerKey?: string;
  canIssue?: boolean;
  initialMode?: 'issue' | 'preview';
  onClose: () => void;
  onDriverUpdated?: (updated: DriverAccountProfile) => void;
  onRecordWorkIdFee?: (amountIQD: number, driverName: string, workIdNumber: string) => void;
}

export function DriverWorkIdModal({
  driver,
  businessName,
  businessPhone,
  ownerKey,
  canIssue = false,
  initialMode = 'preview',
  onClose,
  onDriverUpdated,
  onRecordWorkIdFee,
}: DriverWorkIdModalProps) {
  const hasIssued = Boolean(driver.workIdNumber && driver.workIdIssuedAt && driver.workIdExpiresAt);
  const [mode, setMode] = useState<'issue' | 'preview'>(
    canIssue && (!hasIssued || initialMode === 'issue') ? 'issue' : 'preview'
  );

  // Issue / Edit form state
  const [birthDate, setBirthDate] = useState(driver.birthDate || '');
  const [workLocation, setWorkLocation] = useState(
    driver.workLocation || businessName || 'شركة الفريداوي للحديد والصلب'
  );
  const [photoDataUrl, setPhotoDataUrl] = useState(driver.photoDataUrl || '');
  const [companyTitle, setCompanyTitle] = useState(
    driver.workIdCompanyTitle || 'هوية عمل شركة الفريداوي'
  );
  const [feeIQD, setFeeIQD] = useState<number>(
    typeof driver.workIdFeeIQD === 'number' && driver.workIdFeeIQD > 0 ? driver.workIdFeeIQD : 15000
  );
  const [recordCashIncome, setRecordCashIncome] = useState(true);
  const [issuing, setIssuing] = useState(false);
  const [downloadingPng, setDownloadingPng] = useState(false);
  const [cardLayout, setCardLayout] = useState<'side_by_side' | 'stacked_large'>('side_by_side');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const cardPrintRef = useRef<HTMLDivElement | null>(null);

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

  const handlePhotoChange = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    const compressed = await compressPortraitPhoto(file);
    if (!compressed) {
      setErrorMsg('تعذر قراءة الصورة المختارة. يرجى اختيار صورة JPG أو PNG صالحة.');
      return;
    }
    setPhotoDataUrl(compressed);
  };

  const handleIssueSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!birthDate.trim()) {
      setErrorMsg('يرجى إدخال المواليد (تاريخ أو سنة الميلاد) للسائق.');
      return;
    }
    if (!workLocation.trim()) {
      setErrorMsg('يرجى إدخال مكان العمل الظاهر في الهوية.');
      return;
    }
    if (!photoDataUrl) {
      setErrorMsg('يرجى رفع صورة شخصية للسائق لإظهارها في هوية العمل.');
      return;
    }

    setIssuing(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/owner/drivers/${encodeURIComponent(driver.id)}/issue-work-id`, {
        method: 'POST',
        credentials: 'include',
        headers: getCloudAuthHeaders({
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({
          workspaceKey: ownerKey,
          birthDate: birthDate.trim(),
          workLocation: workLocation.trim(),
          photoDataUrl,
          workIdCompanyTitle: companyTitle.trim() || 'هوية عمل شركة الفريداوي',
          workIdFeeIQD: feeIQD > 0 ? feeIQD : 15000,
          approveDriver: true,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        driver?: DriverAccountProfile;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.driver) {
        setErrorMsg(data.error || 'تعذر إصدار هوية عمل السائق.');
        return;
      }
      if (recordCashIncome && onRecordWorkIdFee) {
        onRecordWorkIdFee(
          feeIQD > 0 ? feeIQD : 15000,
          data.driver.fullName,
          data.driver.workIdNumber || ''
        );
      }
      onDriverUpdated?.(data.driver);
      setSuccessMsg(
        `تم إصدار «${data.driver.workIdCompanyTitle || 'هوية عمل شركة الفريداوي'}» بنجاح صالحة لمدة سنة واحدة!`
      );
      setMode('preview');
    } catch {
      setErrorMsg('تعذر الاتصال بالخادم لإصدار هوية العمل.');
    } finally {
      setIssuing(false);
    }
  };

  const handlePrintCard = () => {
    document.body.classList.add('is-printing-modal');
    window.setTimeout(() => {
      window.print();
    }, 80);
  };

  const handleDownloadPng = async () => {
    if (!cardPrintRef.current) return;
    setDownloadingPng(true);
    setErrorMsg(null);
    try {
      if ('fonts' in document) {
        await document.fonts.ready.catch(() => {});
      }
      const rect = cardPrintRef.current.getBoundingClientRect();
      // Guarantee true 4K export (>= 3840px wide) regardless of layout mode
      const targetScale = Math.max(5, Math.min(12, Math.ceil(3840 / Math.max(rect.width, 300))));
      const canvas = await html2canvas(cardPrintRef.current, {
        scale: targetScale,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
      });
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `work-id-4k-${driver.workIdNumber || driver.phone}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      setErrorMsg('تعذر حفظ الهوية كصورة؛ يمكنك استخدام زر «طباعة الهوية» والحفظ كـ PDF.');
    } finally {
      setDownloadingPng(false);
    }
  };

  const activePhoto = mode === 'issue' ? photoDataUrl : driver.photoDataUrl || photoDataUrl;
  const activeBirthDate = mode === 'issue' ? birthDate : driver.birthDate || birthDate;
  const activeWorkLoc = mode === 'issue' ? workLocation : driver.workLocation || workLocation;
  const activeTitle =
    (mode === 'issue' ? companyTitle : driver.workIdCompanyTitle) || 'هوية عمل شركة الفريداوي';
  const activeFee =
    (mode === 'issue' ? feeIQD : driver.workIdFeeIQD) || 15000;
  const activeIssuedAt = driver.workIdIssuedAt || new Date().toISOString();
  const activeExpiresAt =
    driver.workIdExpiresAt ||
    (() => {
      const d = new Date();
      d.setFullYear(d.getFullYear() + 1);
      return d.toISOString();
    })();
  const isExpired = Boolean(driver.workIdExpiresAt && Date.parse(driver.workIdExpiresAt) <= Date.now());

  const qrPayload = [
    `ID:${driver.workIdNumber || 'PENDING'}`,
    `NAME:${driver.fullName}`,
    `DOB:${activeBirthDate || '-'}`,
    `WORK:${activeWorkLoc || '-'}`,
    `PHONE:${driver.phoneDisplay || driver.phone}`,
    `ISS:${activeIssuedAt.slice(0, 10)}`,
    `EXP:${activeExpiresAt.slice(0, 10)}`,
  ].join('|');

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      dir="rtl"
      className="print-modal-root fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-5 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl bg-[#0C0A14] text-[#F7F5FB] border border-[#D4AF37]/55 rounded-t-[28px] sm:rounded-[30px] p-5 sm:p-8 space-y-6 shadow-2xl max-h-[95vh] overflow-y-auto print-container"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header (Hidden on Print) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#241B3A]">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-[#140E24] border border-[#D4AF37]/60 text-[#F5D061] flex items-center justify-center shrink-0">
              <CreditCard className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <h3 className="font-extrabold text-lg sm:text-xl text-white truncate">
                هوية عمل شركة الفريداوي — {driver.fullName}
              </h3>
              <p className="text-xs sm:text-sm text-[#C4B5FD] mt-0.5">
                صلاحية لمدة سنة واحدة · رسوم إنشاء البطاقة {formatNumber(activeFee)} د.ع
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {canIssue && hasIssued && (
              <button
                type="button"
                onClick={() => setMode(mode === 'issue' ? 'preview' : 'issue')}
                className="min-h-[44px] px-4 rounded-xl bg-[#140E24] border border-[#7C3AED]/60 hover:border-[#D4AF37] text-xs sm:text-sm font-extrabold text-[#F5D061] inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{mode === 'issue' ? 'معاينة وطباعة الهوية' : 'تجديد / تعديل الهوية'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#A699C2] hover:bg-[#140E24] hover:text-white cursor-pointer"
              aria-label="إغلاق"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="no-print p-3.5 rounded-xl bg-rose-950/60 border border-rose-700/70 text-xs sm:text-sm font-bold text-rose-100">
            {errorMsg}
          </div>
        )}

        {successMsg && (
          <div className="no-print p-3.5 rounded-xl bg-emerald-950/60 border border-emerald-500/60 text-xs sm:text-sm font-extrabold text-emerald-100 flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* MODE 1: ISSUE / RENEW WORK ID FORM (OWNER) */}
        {mode === 'issue' && canIssue && (
          <form onSubmit={(e) => void handleIssueSubmit(e)} className="no-print space-y-5">
            <div className="rounded-2xl bg-[#140E24] border border-[#D4AF37]/45 p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-3 gap-4 text-center">
              <div className="rounded-xl bg-[#050408] border border-[#241B3A] p-3.5">
                <div className="text-xs text-[#A699C2]">رسوم إصدار البطاقة</div>
                <div className="text-xl font-extrabold text-[#F5D061] tabular-nums mt-1">
                  {formatNumber(feeIQD)} د.ع
                </div>
              </div>
              <div className="rounded-xl bg-[#050408] border border-[#241B3A] p-3.5">
                <div className="text-xs text-[#A699C2]">مدة الصلاحية</div>
                <div className="text-lg font-extrabold text-emerald-400 mt-1">
                  سنة واحدة (365 يوم)
                </div>
              </div>
              <div className="rounded-xl bg-[#050408] border border-[#241B3A] p-3.5">
                <div className="text-xs text-[#A699C2]">عنوان الهوية المعتمد</div>
                <div className="text-sm font-extrabold text-white mt-1.5 truncate">{companyTitle}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-start">
              {/* Photo Upload Column */}
              <div className="sm:col-span-4 flex flex-col items-center gap-3.5 bg-[#050408] border border-[#241B3A] rounded-2xl p-5">
                <div className="w-36 h-44 rounded-2xl border-2 border-[#D4AF37]/80 bg-[#140E24] overflow-hidden flex items-center justify-center shadow-lg">
                  {photoDataUrl ? (
                    <img
                      src={photoDataUrl}
                      alt={driver.fullName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <User className="w-14 h-14 text-[#7F7399]" />
                  )}
                </div>

                <label className="w-full min-h-[46px] px-4 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer">
                  <Camera className="w-4 h-4" />
                  <span>{photoDataUrl ? 'تغيير صورة الهوية' : 'رفع صورة السائق *'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => {
                      void handlePhotoChange(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              {/* Fields Column */}
              <div className="sm:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block space-y-1.5 sm:col-span-2">
                  <span className="text-xs sm:text-sm font-bold text-[#C4B5FD]">عنوان الهوية الرسمي</span>
                  <input
                    type="text"
                    required
                    value={companyTitle}
                    onChange={(e) => setCompanyTitle(e.target.value)}
                    placeholder="هوية عمل شركة الفريداوي"
                    className="w-full min-h-[48px] px-4 rounded-xl bg-[#050408] border border-[#2D2148] focus:border-[#D4AF37] text-sm font-bold text-[#F5D061] outline-none"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs sm:text-sm font-bold text-[#C4B5FD]">المواليد (تاريخ أو سنة الميلاد) *</span>
                  <input
                    type="text"
                    required
                    value={birthDate}
                    onChange={(e) => setBirthDate(e.target.value)}
                    placeholder="مثال: 1994/05/12 أو 1994"
                    className="w-full min-h-[48px] px-4 rounded-xl bg-[#050408] border border-[#2D2148] focus:border-[#D4AF37] text-sm text-white outline-none tabular-nums"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs sm:text-sm font-bold text-[#C4B5FD]">سعر إنشاء البطاقة (د.ع)</span>
                  <input
                    type="number"
                    min={0}
                    step={500}
                    value={feeIQD}
                    onChange={(e) => setFeeIQD(Number(e.target.value) || 15000)}
                    className="w-full min-h-[48px] px-4 rounded-xl bg-[#050408] border border-[#2D2148] focus:border-[#D4AF37] text-sm font-extrabold text-[#F5D061] outline-none tabular-nums"
                  />
                </label>

                <label className="block space-y-1.5 sm:col-span-2">
                  <span className="text-xs sm:text-sm font-bold text-[#C4B5FD]">مكان العمل *</span>
                  <input
                    type="text"
                    required
                    value={workLocation}
                    onChange={(e) => setWorkLocation(e.target.value)}
                    placeholder="مثال: مخازن شركة الفريداوي — بغداد"
                    className="w-full min-h-[48px] px-4 rounded-xl bg-[#050408] border border-[#2D2148] focus:border-[#D4AF37] text-sm text-white outline-none"
                  />
                </label>
              </div>
            </div>

            {onRecordWorkIdFee && (
              <label className="inline-flex items-center gap-2.5 text-xs sm:text-sm font-bold text-[#C4B5FD] cursor-pointer">
                <input
                  type="checkbox"
                  checked={recordCashIncome}
                  onChange={(e) => setRecordCashIncome(e.target.checked)}
                  className="w-4 h-4 accent-[#D4AF37]"
                />
                <span>
                  تسجيل مبلغ إنشاء البطاقة ({formatNumber(feeIQD)} د.ع) كإيراد في الصندوق وسجل السندات
                </span>
              </label>
            )}

            <button
              type="submit"
              disabled={issuing}
              className="w-full min-h-[54px] rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-sm sm:text-base font-extrabold flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60"
            >
              <BadgeCheck className="w-5 h-5" />
              <span>
                {issuing
                  ? 'جارٍ إصدار هوية العمل...'
                  : hasIssued
                    ? `تجديد هوية عمل شركة الفريداوي لمدة سنة (${formatNumber(feeIQD)} د.ع)`
                    : `إصدار هوية عمل شركة الفريداوي لمدة سنة (${formatNumber(feeIQD)} د.ع)`}
              </span>
            </button>
          </form>
        )}

        {/* MODE 2: OFFICIAL FRONT + BACK WORK ID CARD (EXACT NATIONAL ID CR80 85.6 x 53.98 mm) */}
        {mode === 'preview' && (
          <div className="space-y-4">
            <div className="no-print flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs sm:text-sm font-bold text-[#C4B5FD]">
                مقاس البطاقة الوطنية الموحدة الرسمي: <span className="text-[#F5D061] tabular-nums">85.6 × 54 ملم</span> (وجه + ظهر جاهز للطباعة والقص)
              </div>
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#140E24] border border-[#241B3A]">
                <button
                  type="button"
                  onClick={() => setCardLayout('side_by_side')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    cardLayout === 'side_by_side'
                      ? 'bg-[#D4AF37] text-[#050408]'
                      : 'text-[#C4B5FD] hover:text-white'
                  }`}
                >
                  تخطيط متجاور
                </button>
                <button
                  type="button"
                  onClick={() => setCardLayout('stacked_large')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    cardLayout === 'stacked_large'
                      ? 'bg-[#D4AF37] text-[#050408]'
                      : 'text-[#C4B5FD] hover:text-white'
                  }`}
                >
                  تحت بعض (عمودي)
                </button>
              </div>
            </div>

            {/* Clean Organized Print Sheet Header (Visible ONLY when printing) */}
            <div className="print-only w-full border-b-2 border-[#0c0a14] pb-3 mb-4 text-right">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-base font-extrabold text-[#0c0a14]">
                    {activeTitle} — استمارة طباعة بطاقة السائق
                  </div>
                  <div className="text-xs text-[#475569] mt-0.5">
                    السائق: <strong>{driver.fullName}</strong> · رقم الهوية:{' '}
                    <strong dir="ltr">{driver.workIdNumber || 'FD-ID-PENDING'}</strong> · مكان العمل:{' '}
                    <strong>{activeWorkLoc || 'شركة الفريداوي للحديد والصلب'}</strong>
                  </div>
                </div>
                <div className="text-left text-[11px] font-bold text-[#0c0a14] tabular-nums">
                  <div>المقاس القياسي: 85.60 × 53.98 ملم (CR80)</div>
                  <div className="text-[#475569]">الصلاحية: سنة واحدة حتى {formatDateAr(activeExpiresAt)}</div>
                </div>
              </div>
            </div>

            <div
              ref={cardPrintRef}
              className={`national-id-print-grid grid gap-6 bg-white p-4 sm:p-6 rounded-[24px] text-[#F7F5FB] shadow-inner justify-items-center ${
                cardLayout === 'stacked_large' ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-2'
              }`}
            >
              {/* FRONT FACE WRAPPER */}
              <div className="national-id-print-card-wrap flex flex-col items-center gap-2">
                <span className="print-only text-[11px] font-extrabold text-[#0c0a14]">
                  الوجه الأمامي — Front (85.60 × 53.98 ملم)
                </span>
                {/* FRONT FACE OF ID CARD — Exact National ID Proportions (85.60mm × 53.98mm) */}
                <div dir="ltr" className="national-id-slot w-[430px] h-[271.16px] shrink-0">
                  <div
                    dir="rtl"
                    className="national-id-card-face relative w-full h-full rounded-[16px] bg-gradient-to-br from-[#0B0814] via-[#07050C] to-[#130D24] border-[1.5px] border-[#D4AF37] overflow-hidden shadow-2xl flex flex-col justify-between select-none"
                  >
                    {/* Subtle Security Micro-Pattern Overlay */}
                    <svg
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 w-full h-full opacity-[0.07]"
                      viewBox="0 0 430 271"
                      fill="none"
                    >
                      <circle cx="65" cy="145" r="105" stroke="#D4AF37" strokeWidth="0.7" strokeDasharray="3 3" />
                      <circle cx="65" cy="145" r="78" stroke="#A78BFA" strokeWidth="0.6" />
                      <path d="M0 218 Q 140 175 280 220 T 430 198" stroke="#D4AF37" strokeWidth="0.7" />
                      <path d="M0 232 Q 160 190 300 232 T 430 212" stroke="#7C3AED" strokeWidth="0.7" />
                    </svg>

                    {/* Official Top Header Strip */}
                    <div className="relative z-10 bg-gradient-to-l from-[#1B1331] via-[#0F0B1B] to-[#1B1331] px-4 py-2 flex items-center justify-between gap-2.5 border-b border-[#D4AF37]/80">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={COMPANY_EMBLEM_URL}
                          alt="شعار شركة الفريداوي"
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded-lg border-[1.5px] border-[#F5D061] object-cover shrink-0 bg-black shadow-sm"
                        />
                        <div className="min-w-0">
                          <div className="text-[13.5px] font-extrabold text-[#F5D061] leading-tight truncate">
                            {activeTitle}
                          </div>
                          <div className="text-[9.5px] font-medium text-[#D6CCFA] truncate mt-0.5">
                            {businessName || 'شركة الفريداوي للحديد والصلب'}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {/* Metallic Gold Smart Card Chip Graphic */}
                        <svg
                          aria-hidden="true"
                          width="28"
                          height="20"
                          viewBox="0 0 28 20"
                          className="rounded-[4px] shadow-xs"
                        >
                          <defs>
                            <linearGradient id="idChipGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                              <stop offset="0%" stopColor="#FCE38A" />
                              <stop offset="50%" stopColor="#D4AF37" />
                              <stop offset="100%" stopColor="#9A7214" />
                            </linearGradient>
                          </defs>
                          <rect width="28" height="20" rx="4" fill="url(#idChipGrad)" />
                          <path
                            d="M9 0V20M19 0V20M0 7H9M0 13H9M19 7H28M19 13H28M9 10H19"
                            stroke="#2E2004"
                            strokeOpacity="0.45"
                            strokeWidth="0.9"
                            fill="none"
                          />
                        </svg>

                        <div className="text-left leading-tight">
                          <div
                            className={`text-[9.5px] font-extrabold whitespace-nowrap ${
                              isExpired ? 'text-rose-400' : 'text-emerald-400'
                            }`}
                          >
                            {isExpired ? 'منتهية الصلاحية' : 'سارية · سنة واحدة'}
                          </div>
                          <div className="text-[8.5px] text-[#A699C2] tabular-nums" dir="ltr">
                            {activeIssuedAt.slice(0, 10)}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Center Identity Section: Official 3:4 Portrait + Crisp Data Grid */}
                    <div className="relative z-10 px-4 py-2.5 flex items-center gap-4 flex-1 min-h-0">
                      {/* Framed Portrait Column */}
                      <div className="shrink-0 flex flex-col items-center gap-1">
                        <div className="w-[88px] h-[117px] rounded-[10px] border-[1.5px] border-[#D4AF37] ring-2 ring-[#F5D061]/20 bg-[#140E24] overflow-hidden flex items-center justify-center shadow-lg">
                          {activePhoto ? (
                            <img
                              src={activePhoto}
                              alt={driver.fullName}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <User className="w-10 h-10 text-[#A699C2]" />
                          )}
                        </div>
                        <span className="text-[8.5px] font-bold text-[#F5D061] tracking-wide">
                          بطاقة سائق معتمد
                        </span>
                      </div>

                      {/* Structured Identity Data Rows */}
                      <div className="min-w-0 flex-1 h-[132px] flex flex-col justify-between">
                        <div className="border-b border-[#261C40] pb-1.5">
                          <div className="text-[9px] font-semibold text-[#A699C2]">
                            الاسم الكامل / السائق
                          </div>
                          <div className="text-[14px] font-extrabold text-white leading-tight truncate mt-0.5">
                            {driver.fullName}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3 border-b border-[#261C40] pb-1.5">
                          <div className="min-w-0">
                            <div className="text-[9px] text-[#A699C2] flex items-center gap-1">
                              <Calendar className="w-2.5 h-2.5 text-[#F5D061] shrink-0" />
                              <span>المواليد</span>
                            </div>
                            <div className="text-[11.5px] font-extrabold text-white tabular-nums truncate mt-0.5">
                              {activeBirthDate || '—'}
                            </div>
                          </div>

                          <div className="min-w-0">
                            <div className="text-[9px] text-[#A699C2] flex items-center gap-1">
                              <Truck className="w-2.5 h-2.5 text-[#C4B5FD] shrink-0" />
                              <span>المركبة واللوحة</span>
                            </div>
                            <div className="text-[11.5px] font-extrabold text-white truncate mt-0.5">
                              {driver.vehicleType} {driver.stutaNumber ? `· ${driver.stutaNumber}` : ''}
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-12 gap-2 items-end">
                          <div className="col-span-7 min-w-0">
                            <div className="text-[9px] text-[#A699C2] flex items-center gap-1">
                              <Briefcase className="w-2.5 h-2.5 text-[#F5D061] shrink-0" />
                              <span>مكان العمل</span>
                            </div>
                            <div className="text-[11.5px] font-extrabold text-[#F5D061] truncate mt-0.5">
                              {activeWorkLoc || 'شركة الفريداوي للحديد والصلب'}
                            </div>
                          </div>

                          <div className="col-span-5 min-w-0 text-left">
                            <div className="text-[9px] text-[#A699C2]">رقم الهاتف</div>
                            <div dir="ltr" className="text-[11px] font-mono font-bold text-white truncate mt-0.5">
                              {driver.phoneDisplay || driver.phone}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Bottom National-ID Security Strip */}
                    <div className="relative z-10 bg-[#0A0712] border-t border-[#D4AF37]/60 px-4 py-1.5 flex items-center justify-between gap-2 text-[10px] tabular-nums">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[#A699C2]">رقم الهوية:</span>
                        <strong dir="ltr" className="font-mono text-[#F5D061] tracking-wider">
                          {driver.workIdNumber || 'FD-ID-PENDING'}
                        </strong>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[#A699C2]">تنتهي في:</span>
                        <strong className="text-white">{formatDateAr(activeExpiresAt)}</strong>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* BACK FACE WRAPPER */}
              <div className="national-id-print-card-wrap flex flex-col items-center gap-2">
                <span className="print-only text-[11px] font-extrabold text-[#0c0a14]">
                  الوجه الخلفي — Back (85.60 × 53.98 ملم)
                </span>
                {/* BACK FACE OF ID CARD — Exact National ID Proportions (85.60mm × 53.98mm) */}
                <div dir="ltr" className="national-id-slot w-[430px] h-[271.16px] shrink-0">
                  <div
                    dir="rtl"
                    className="national-id-card-face relative w-full h-full rounded-[16px] bg-gradient-to-br from-[#0E0A18] via-[#080610] to-[#150E26] border-[1.5px] border-[#7C3AED] overflow-hidden shadow-2xl flex flex-col justify-between select-none"
                  >
                    {/* Subtle Security Backdrop Pattern */}
                    <svg
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 w-full h-full opacity-[0.06]"
                      viewBox="0 0 430 271"
                      fill="none"
                    >
                      <path d="M0 55 Q 150 28 290 62 T 430 46" stroke="#C4B5FD" strokeWidth="0.7" />
                      <path d="M0 220 Q 170 248 310 215 T 430 232" stroke="#D4AF37" strokeWidth="0.7" />
                    </svg>

                    {/* Official Top Security Strip */}
                    <div className="relative z-10 bg-gradient-to-l from-[#1B1331] via-[#120C22] to-[#1B1331] border-b border-[#D4AF37]/55 px-4 py-2 flex items-center justify-between gap-2">
                      <span className="text-[12px] font-extrabold text-[#D6CCFA] flex items-center gap-1.5 truncate">
                        <ShieldCheck className="w-4 h-4 text-[#F5D061] shrink-0" />
                        <span className="truncate">{activeTitle}</span>
                      </span>
                      <span className="text-[10.5px] font-extrabold text-[#F5D061] tabular-nums shrink-0">
                        رسوم الإصدار: {formatNumber(activeFee)} د.ع
                      </span>
                    </div>

                    {/* Center Verification Table & Sharp QR Code */}
                    <div className="relative z-10 px-4 py-2.5 flex items-center justify-between gap-4 flex-1 min-h-0">
                      <div className="space-y-1.5 text-[10px] flex-1 min-w-0 tabular-nums">
                        <div className="flex items-center justify-between gap-2 border-b border-[#241B3A] pb-1">
                          <span className="text-[#A699C2]">تاريخ الإصدار</span>
                          <strong className="text-white">{formatDateAr(activeIssuedAt)}</strong>
                        </div>
                        <div className="flex items-center justify-between gap-2 border-b border-[#241B3A] pb-1">
                          <span className="text-[#A699C2]">تاريخ الانتهاء (سنة واحدة)</span>
                          <strong className="text-[#F5D061]">{formatDateAr(activeExpiresAt)}</strong>
                        </div>
                        <div className="flex items-center justify-between gap-2 border-b border-[#241B3A] pb-1">
                          <span className="text-[#A699C2]">رقم البطاقة الوطنية</span>
                          <strong dir="ltr" className="text-white">{driver.nationalId || '—'}</strong>
                        </div>
                        <div className="flex items-center justify-between gap-2 border-b border-[#241B3A] pb-1">
                          <span className="text-[#A699C2]">رقم إجازة السوق</span>
                          <strong dir="ltr" className="text-white">{driver.licenseNumber || '—'}</strong>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#A699C2]">
                            {businessPhone ? 'هاتف الإدارة' : 'العنوان'}
                          </span>
                          <strong dir={businessPhone ? 'ltr' : 'rtl'} className="font-mono text-[#D6CCFA] truncate">
                            {businessPhone || driver.address || 'بغداد · شركة الفريداوي'}
                          </strong>
                        </div>
                      </div>

                      <div className="flex flex-col items-center gap-1 shrink-0">
                        <div className="p-1.5 bg-white rounded-xl border-[1.5px] border-[#D4AF37] shadow-md">
                          <DocumentQrCode value={qrPayload} size={86} />
                        </div>
                        <span className="text-[8.5px] font-bold text-[#D6CCFA]">امسح للتحقق الرسمي</span>
                      </div>
                    </div>

                    {/* Bottom Attestation & Stamp Strip */}
                    <div className="relative z-10 bg-[#06040C] border-t border-[#7C3AED]/55 px-4 py-1.5 flex items-center justify-between gap-2 text-[9px] text-[#C4B5FD]">
                      <span className="truncate">
                        صادرة ومعتمدة من «{activeTitle}» · مقاس قياسي CR80 (85.6 × 54 ملم)
                      </span>
                      <span className="font-extrabold text-[#F5D061] shrink-0">
                        ختم وتصديق الإدارة
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Print Cutting Guide Footer (Visible ONLY when printing) */}
            <div className="print-only w-full border-t border-[#cbd5e1] pt-2.5 mt-2 text-center text-[10.5px] font-semibold text-[#475569]">
              قصّ الوجهين بمحاذاة الخط المنقّط بدقة ثم طبّقهما معاً للتغليف الحراري (Lamination) — المقاس القياسي للبطاقة الوطنية 85.60 × 53.98 ملم
            </div>

            {/* Print / Save PNG Buttons */}
            <div className="no-print grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={handlePrintCard}
                className="min-h-[50px] px-5 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>طباعة بالحجم الحقيقي (85.6 × 54 ملم)</span>
              </button>

              <button
                type="button"
                onClick={() => void handleDownloadPng()}
                disabled={downloadingPng}
                className="min-h-[50px] px-5 rounded-2xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <Download className="w-4 h-4" />
                <span>{downloadingPng ? 'جارٍ حفظ الصورة...' : 'حفظ الهوية بأعلى دقة (PNG 4K)'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
