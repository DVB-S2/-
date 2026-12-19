import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Mail,
  MessageCircle,
  QrCode,
  RefreshCw,
  ShieldOff,
  X,
} from 'lucide-react';
import { getCachedAccessToken } from '../lib/firebaseGoogleAuth';
import { sendGmailMessage } from '../lib/gmailService';
import type { AccountParty, CurrencyCode, LedgerState } from '../types/ledger';
import { buildWhatsAppTextUrl, formatMoney } from '../utils/formatters';
import { DocumentQrCode } from './DocumentQrCode';

interface CustomerPortalModalProps {
  party: AccountParty;
  state: LedgerState;
  currency: CurrencyCode;
  cloudSessionToken: string | null;
  onClose: () => void;
}

export function CustomerPortalModal({
  party,
  state,
  currency,
  cloudSessionToken,
  onClose,
}: CustomerPortalModalProps) {
  const [portalUrl, setPortalUrl] = useState<string>('');
  const [isLiveCloud, setIsLiveCloud] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revoked, setRevoked] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [emailTo, setEmailTo] = useState('');
  const [emailSending, setEmailSending] = useState(false);
  const [emailStatus, setEmailStatus] = useState<string | null>(null);

  const buildHeaders = (): Record<string, string> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    };
    if (cloudSessionToken) {
      headers.Authorization = `Bearer ${cloudSessionToken}`;
    }
    return headers;
  };

  const generateLink = async (regenerate = false) => {
    setLoading(true);
    setErrorMsg(null);
    setRevoked(false);
    try {
      const partyInvoices = state.invoices.filter(
        (inv) => inv.partyId === party.id && inv.type !== 'quote'
      );
      const partyTransactions = state.transactions.filter((tx) => tx.partyId === party.id);
      const partyReturns = state.returns.filter((ret) => ret.partyId === party.id);

      const res = await fetch('/api/portal/create', {
        method: 'POST',
        credentials: 'include',
        headers: buildHeaders(),
        body: JSON.stringify({
          partyId: party.id,
          partyName: party.name,
          regenerate,
          fallbackSnapshot: {
            parties: [party],
            invoices: partyInvoices,
            transactions: partyTransactions,
            returns: partyReturns,
            settings: state.settings,
          },
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        portalUrl?: string;
        isLiveCloud?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.portalUrl) {
        setErrorMsg(json.error || 'تعذر إنشاء رابط البوابة.');
        return;
      }
      setPortalUrl(json.portalUrl);
      setIsLiveCloud(Boolean(json.isLiveCloud));
    } catch {
      setErrorMsg('تعذر الاتصال بالخادم لتوليد الرابط.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void generateLink(false);
  }, [party.id]);

  const handleCopy = async () => {
    if (!portalUrl) return;
    try {
      await navigator.clipboard.writeText(portalUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleRevoke = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/portal/revoke', {
        method: 'POST',
        credentials: 'include',
        headers: buildHeaders(),
        body: JSON.stringify({ partyId: party.id }),
      });
      if (!res.ok) {
        setErrorMsg('تعذر إيقاف الرابط حالياً.');
        return;
      }
      setPortalUrl('');
      setRevoked(true);
    } catch {
      setErrorMsg('تعذر الاتصال بالخادم لإيقاف الرابط.');
    } finally {
      setLoading(false);
    }
  };

  const shareText = `تحية طيبة أستاذ ${party.name}،\nيمكنكم متابعة كشف حسابكم وفواتيركم مباشرة عبر الرابط الآمن التالي من ${state.settings.businessName}:\n${portalUrl}\n\nالرصيد الحالي: ${formatMoney(Math.abs(party.balanceIQD), currency, state.settings.usdToIqdRate)}`;

  const handleSendEmail = async () => {
    if (!portalUrl || !emailTo.trim()) return;
    const token = getCachedAccessToken();
    const subject = `كشف حسابكم المباشر — ${state.settings.businessName}`;
    if (!token) {
      window.location.href = `mailto:${encodeURIComponent(emailTo.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(shareText)}`;
      return;
    }
    setEmailSending(true);
    setEmailStatus(null);
    try {
      await sendGmailMessage(token, {
        to: emailTo.trim(),
        subject,
        body: shareText,
      });
      setEmailStatus('تم إرسال رابط الكشف عبر Gmail بنجاح.');
    } catch {
      setEmailStatus('تعذر الإرسال عبر Gmail، تأكد من ربط حساب Gmail من الإعدادات.');
    } finally {
      setEmailSending(false);
    }
  };

  return createPortal(
    <div
      dir="rtl"
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-3xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[#0C0A14] text-white px-5 py-4 flex items-center justify-between border-b border-[#D4AF37]/40">
          <div className="flex items-center gap-2.5">
            <QrCode className="w-5 h-5 text-[#F5D061]" />
            <div>
              <h3 className="font-extrabold text-sm">بوابة كشف الحساب المباشر (QR)</h3>
              <p className="text-[11px] text-[#C4B5FD]">{party.name}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-white/10 text-[#C4B5FD] hover:text-white cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-xs font-bold text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          {loading ? (
            <div className="py-10 flex flex-col items-center justify-center gap-2 text-xs text-[#6B7280]">
              <Loader2 className="w-6 h-6 animate-spin text-[#D4AF37]" />
              <span>جاري تجهيز رابط البوابة السري...</span>
            </div>
          ) : revoked ? (
            <div className="py-6 text-center space-y-3">
              <div className="text-sm font-extrabold text-[#0C0A14] dark:text-white">
                تم إيقاف رابط البوابة السابق بنجاح
              </div>
              <p className="text-xs text-[#6B7280] dark:text-[#A699C2]">
                لا يمكن لأي شخص استخدام الرابط القديم بعد الآن.
              </p>
              <button
                type="button"
                onClick={() => void generateLink(true)}
                className="px-4 py-2.5 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold cursor-pointer"
              >
                توليد رابط جديد للزبون
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-col items-center gap-2 py-2">
                <DocumentQrCode value={portalUrl} size={160} caption="امسح الرمز لفتح كشف الحساب" />
                <div className="text-[11px] font-semibold text-[#6B7280] dark:text-[#A699C2] text-center">
                  {isLiveCloud
                    ? 'رابط سحابي حي: يتحدث رصيد الزبون وفواتيره تلقائياً عند كل عملية'
                    : 'رابط نسخة معتمدة: شارك الرابط وسيتم تحديثه عند إعادة فتح البوابة'}
                </div>
              </div>

              <div className="flex items-center gap-2 p-2 rounded-2xl bg-[#F6F4FA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#241B3A]">
                <input
                  type="text"
                  readOnly
                  dir="ltr"
                  value={portalUrl}
                  className="flex-1 bg-transparent text-xs font-mono text-[#0C0A14] dark:text-white outline-none px-1"
                />
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="px-3 py-1.5 rounded-xl bg-[#0C0A14] text-[#F5D061] text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'تم النسخ' : 'نسخ'}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <a
                  href={buildWhatsAppTextUrl(party.phone, shareText)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-2.5 px-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>إرسال عبر واتساب</span>
                </a>
                <a
                  href={portalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-2.5 px-3 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>معاينة البوابة</span>
                </a>
              </div>

              {/* Email Quick Send */}
              <div className="pt-2 border-t border-[#E5E7EB] dark:border-[#241B3A] space-y-2">
                <div className="text-[11px] font-bold text-[#6B7280] dark:text-[#A699C2]">
                  إرسال الرابط بالبريد الإلكتروني (Gmail)
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="email"
                    dir="ltr"
                    value={emailTo}
                    onChange={(e) => setEmailTo(e.target.value)}
                    placeholder="customer@email.com"
                    className="flex-1 px-3 py-2 rounded-xl bg-[#F6F4FA] dark:bg-[#050408] border border-[#DDD6EB] dark:border-[#241B3A] text-xs outline-none"
                  />
                  <button
                    type="button"
                    disabled={emailSending || !emailTo.trim()}
                    onClick={() => void handleSendEmail()}
                    className="px-3 py-2 rounded-xl bg-[#0C0A14] dark:bg-[#141022] text-[#F5D061] text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>{emailSending ? '...' : 'إرسال'}</span>
                  </button>
                </div>
                {emailStatus && (
                  <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                    {emailStatus}
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-[#E5E7EB] dark:border-[#241B3A] flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void generateLink(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#6B7280] hover:text-[#0C0A14] dark:text-[#A699C2] dark:hover:text-white cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>تجديد الرابط</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleRevoke()}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-600 hover:text-rose-700 dark:text-rose-400 cursor-pointer"
                >
                  <ShieldOff className="w-3.5 h-3.5" />
                  <span>إيقاف الرابط نهائياً</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
