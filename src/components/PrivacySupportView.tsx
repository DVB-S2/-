import { useEffect, useState } from 'react';
import {
  Camera,
  Check,
  Cloud,
  Copy,
  Database,
  ExternalLink,
  Mail,
  MessageCircle,
  Phone,
  Printer,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { DIRECT_INSTALL_URL } from './PWAInstallButton';

interface PrivacySupportViewProps {
  businessName: string;
  businessPhone?: string;
}

export function PrivacySupportView({
  businessName,
  businessPhone,
}: PrivacySupportViewProps) {
  const [supportEmail, setSupportEmail] = useState('hu20222008@gmail.com');
  const [supportPhone, setSupportPhone] = useState(businessPhone || '');
  const [appVersion, setAppVersion] = useState('1.2.0');
  const [privacyUrl, setPrivacyUrl] = useState(`${DIRECT_INSTALL_URL}/privacy`);
  const [supportUrl, setSupportUrl] = useState(`${DIRECT_INSTALL_URL}/support`);
  const [copiedKey, setCopiedKey] = useState<'privacy' | 'support' | null>(null);

  useEffect(() => {
    let active = true;
    const origin =
      typeof window !== 'undefined' && window.location.origin
        ? window.location.origin
        : DIRECT_INSTALL_URL;
    setPrivacyUrl(`${origin}/privacy`);
    setSupportUrl(`${origin}/support`);

    fetch('/api/publishing/config')
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            ok?: boolean;
            config?: { supportEmail?: string; supportPhone?: string; appVersion?: string };
            urls?: { privacyUrl?: string; supportUrl?: string };
          } | null
        ) => {
          if (!active || !data?.ok) return;
          if (data.config?.supportEmail) setSupportEmail(data.config.supportEmail);
          if (data.config?.supportPhone) setSupportPhone(data.config.supportPhone);
          if (data.config?.appVersion) setAppVersion(data.config.appVersion);
          if (data.urls?.privacyUrl) setPrivacyUrl(data.urls.privacyUrl);
          if (data.urls?.supportUrl) setSupportUrl(data.urls.supportUrl);
        }
      )
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  const copyLink = async (value: string, key: 'privacy' | 'support') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2200);
    } catch {
      setCopiedKey(null);
    }
  };

  const clauses = [
    {
      icon: Database,
      title: 'التخزين المحلي وأمان السجلات',
      body: 'تُحفظ الفواتير والمبيعات والمشتريات وأرصدة المخزون وحسابات العملاء وسندات القبض والصرف محلياً على جهازك وخادم المؤسسة لضمان العمل السريع وحتى عند انقطاع الإنترنت.',
    },
    {
      icon: Cloud,
      title: 'المزامنة السحابية الاختيارية',
      body: 'عند اختيار تفعيل النسخ السحابي، يتم حفظ نسخة بياناتك في حسابك الخاص المحمي بكلمة مرور أو رمز تحقق بريدي، ولا يمكن لأي طرف خارجي أو إعلاني الوصول إليها.',
    },
    {
      icon: Camera,
      title: 'صلاحية الكاميرا (للباركود فقط)',
      body: 'تُطلب الكاميرا حصراً عند ضغطك على زر قراءة الباركود لإدخال المواد أو البحث السريع، ولا يتم تصوير أو حفظ أو رفع أي لقطات أو فيديوهات.',
    },
    {
      icon: Printer,
      title: 'صلاحية البلوتوث والطابعات',
      body: 'تُستخدم فقط عند رغبتك في الربط مع طابعة الإيصالات الحرارية (80mm / 58mm) لطباعة الفواتير والسندات.',
    },
    {
      icon: Trash2,
      title: 'حقك الكامل في التصدير والحذف',
      body: 'يمكنك تصدير جميع بياناتك في ملف نسخة احتياطية كاملة (JSON) أو مسح البيانات وإغلاق الحساب السحابي نهائياً في أي وقت من قائمة الإعدادات.',
    },
  ];

  return (
    <div className="space-y-5">
      {/* Header Hero Card */}
      <div className="bg-[#0C0A14] text-[#F7F5FB] rounded-[24px] border border-[#D4AF37]/40 p-5 sm:p-6 space-y-3 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[#140E24] border border-[#D4AF37]/45 text-[#F5D061] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-white">
                سياسة الخصوصية والدعم الفني
              </h2>
              <p className="text-xs text-[#C4B5FD] mt-0.5">
                {businessName || 'الفريداوي للحديد والصلب'} · الإصدار{' '}
                <span className="font-mono-num">{appVersion}</span>
              </p>
            </div>
          </div>
        </div>
        <p className="text-xs sm:text-sm text-[#D1D5DB] leading-relaxed">
          وثيقة معتمدة للنشر على متجر ويندوز ومتاجر الأندرويد. لا يجمع التطبيق أي بيانات تتبع إعلانية ولا يبيع معلوماتك التجارية أو معلومات عملائك لأي جهة.
        </p>
      </div>

      {/* Store-Ready Public URLs Card */}
      <div className="bg-white dark:bg-[#0C0A14] rounded-[22px] border border-[#DDD6EB] dark:border-[#241B3A] p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-[#0C0A14] dark:text-[#F7F5FB]">
            الروابط العامة لمتاجر التطبيقات
          </h3>
          <span className="text-[11px] text-[#6B7280] dark:text-[#A699C2]">
            متاحة للفحص الآلي بدون تسجيل دخول
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="rounded-2xl bg-[#F3EFFA] dark:bg-[#141022] border border-[#E5E7EB] dark:border-[#241B3A] p-3.5 space-y-2.5">
            <div className="text-xs font-extrabold text-[#0C0A14] dark:text-[#F7F5FB]">
              رابط سياسة الخصوصية العام
            </div>
            <div
              className="text-[11px] font-mono break-all bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-xl px-3 py-2 text-[#374151] dark:text-[#C4B5FD]"
              dir="ltr"
            >
              {privacyUrl}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => copyLink(privacyUrl, 'privacy')}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] text-xs font-extrabold text-[#0C0A14] dark:text-[#F7F5FB] flex items-center justify-center gap-1.5 cursor-pointer hover:border-[#D4AF37] whitespace-nowrap"
              >
                {copiedKey === 'privacy' ? (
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
              <a
                href={privacyUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-3 py-2 rounded-xl bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408] text-xs font-extrabold flex items-center justify-center gap-1.5 hover:opacity-90 whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                <span>فتح الصفحة</span>
              </a>
            </div>
          </div>

          <div className="rounded-2xl bg-[#F3EFFA] dark:bg-[#141022] border border-[#E5E7EB] dark:border-[#241B3A] p-3.5 space-y-2.5">
            <div className="text-xs font-extrabold text-[#0C0A14] dark:text-[#F7F5FB]">
              رابط الدعم الفني العام
            </div>
            <div
              className="text-[11px] font-mono break-all bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-xl px-3 py-2 text-[#374151] dark:text-[#C4B5FD]"
              dir="ltr"
            >
              {supportUrl}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => copyLink(supportUrl, 'support')}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] text-xs font-extrabold text-[#0C0A14] dark:text-[#F7F5FB] flex items-center justify-center gap-1.5 cursor-pointer hover:border-[#D4AF37] whitespace-nowrap"
              >
                {copiedKey === 'support' ? (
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
              <a
                href={supportUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-3 py-2 rounded-xl bg-[#0C0A14] dark:bg-[#D4AF37] text-[#F5D061] dark:text-[#050408] text-xs font-extrabold flex items-center justify-center gap-1.5 hover:opacity-90 whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                <span>فتح الصفحة</span>
              </a>
            </div>
          </div>
        </div>
      </div>

      {/* Privacy Policy Clauses */}
      <div className="bg-white dark:bg-[#0C0A14] rounded-[22px] border border-[#DDD6EB] dark:border-[#241B3A] divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
        {clauses.map((clause) => {
          const Icon = clause.icon;
          return (
            <div key={clause.title} className="p-4 sm:p-5 flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-[#F6F4FA] dark:bg-[#140E24] text-[#0C0A14] dark:text-[#F5D061] flex items-center justify-center shrink-0 mt-0.5">
                <Icon className="w-5 h-5" />
              </div>
              <div className="space-y-1 min-w-0">
                <h4 className="text-sm font-extrabold text-[#0C0A14] dark:text-[#F7F5FB]">
                  {clause.title}
                </h4>
                <p className="text-xs text-[#4B5563] dark:text-[#A699C2] leading-relaxed">
                  {clause.body}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Technical Support Contact Channels */}
      <div className="bg-white dark:bg-[#0C0A14] rounded-[22px] border border-[#DDD6EB] dark:border-[#241B3A] p-4 sm:p-5 space-y-3">
        <h3 className="text-sm font-extrabold text-[#0C0A14] dark:text-[#F7F5FB]">
          قنوات الدعم الفني والتواصل المباشر
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <a
            href={`mailto:${supportEmail}?subject=${encodeURIComponent(
              `دعم فني - ${businessName || 'الفريداوي للحديد والصلب'}`
            )}`}
            className="min-h-[54px] rounded-2xl bg-[#F3EFFA] dark:bg-[#141022] border border-[#E5E7EB] dark:border-[#241B3A] hover:border-[#D4AF37] px-4 py-3 flex items-center gap-3 transition-colors"
          >
            <div className="w-10 h-10 rounded-xl bg-[#0C0A14] text-[#F5D061] flex items-center justify-center shrink-0">
              <Mail className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] text-[#6B7280] dark:text-[#A699C2]">
                البريد الإلكتروني الرسمي
              </div>
              <div className="text-xs font-mono font-bold text-[#0C0A14] dark:text-white truncate" dir="ltr">
                {supportEmail}
              </div>
            </div>
          </a>

          {supportPhone ? (
            <a
              href={`https://wa.me/${supportPhone.replace(/[^\d]/g, '')}`}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[54px] rounded-2xl bg-[#F3EFFA] dark:bg-[#141022] border border-[#E5E7EB] dark:border-[#241B3A] hover:border-[#D4AF37] px-4 py-3 flex items-center gap-3 transition-colors"
            >
              <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <Phone className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] text-[#6B7280] dark:text-[#A699C2]">
                  هاتف وواتساب الدعم
                </div>
                <div className="text-xs font-mono font-bold text-[#0C0A14] dark:text-white truncate" dir="ltr">
                  {supportPhone}
                </div>
              </div>
            </a>
          ) : (
            <a
              href={`https://wa.me/?text=${encodeURIComponent(
                `استفسار دعم فني - ${businessName || 'الفريداوي للحديد والصلب'}`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[54px] rounded-2xl bg-[#F3EFFA] dark:bg-[#141022] border border-[#E5E7EB] dark:border-[#241B3A] hover:border-[#D4AF37] px-4 py-3 flex items-center gap-3 transition-colors"
            >
              <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <MessageCircle className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] text-[#6B7280] dark:text-[#A699C2]">
                  مراسلة سريعة
                </div>
                <div className="text-xs font-extrabold text-[#0C0A14] dark:text-white truncate">
                  فتح رسالة دعم عبر واتساب
                </div>
              </div>
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
