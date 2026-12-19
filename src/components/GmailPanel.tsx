import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Inbox,
  LogOut,
  Mail,
  MailCheck,
  MailOpen,
  RefreshCw,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  getCachedAccessToken,
  getCachedGoogleUser,
  googleLogout,
  googleSignIn,
  initAuth,
  isRunningInIframe,
} from '../lib/firebaseGoogleAuth';
import {
  fetchGmailProfile,
  getGmailMessageDetail,
  listGmailMessages,
  markGmailReadState,
  sendGmailMessage,
  trashGmailMessage,
  type GmailMessageDetail,
  type GmailMessageSummary,
  type GmailProfile,
} from '../lib/gmailService';

interface GmailPanelProps {
  defaultRecipient?: string;
  onShowToast?: (message: string) => void;
}

type PendingGmailMutation =
  | {
      type: 'send';
      to: string;
      subject: string;
      body: string;
    }
  | {
      type: 'trash';
      message: GmailMessageSummary;
    }
  | {
      type: 'toggle_read';
      message: GmailMessageSummary;
      markAsRead: boolean;
    };

export function GmailPanel({ defaultRecipient = '', onShowToast }: GmailPanelProps) {
  const [needsAuth, setNeedsAuth] = useState<boolean>(() => !getCachedAccessToken());
  const [accessToken, setAccessToken] = useState<string | null>(() => getCachedAccessToken());
  const [authEmail, setAuthEmail] = useState<string | null>(
    () => getCachedGoogleUser()?.email || null
  );
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [popupBlockedIframe, setPopupBlockedIframe] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [profile, setProfile] = useState<GmailProfile | null>(null);
  const [messages, setMessages] = useState<GmailMessageSummary[]>([]);
  const [selectedMessage, setSelectedMessage] = useState<GmailMessageDetail | null>(null);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [tab, setTab] = useState<'inbox' | 'compose'>('inbox');
  const [composeTo, setComposeTo] = useState(defaultRecipient);
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [mutatingBusy, setMutatingBusy] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingGmailMutation | null>(null);

  const inIframe = isRunningInIframe();

  const loadInbox = async (token: string, queryText: string = searchQuery) => {
    setLoadingMessages(true);
    setErrorMsg(null);
    try {
      const [prof, msgs] = await Promise.all([
        fetchGmailProfile(token),
        listGmailMessages(token, queryText, 12),
      ]);
      setProfile(prof);
      setAuthEmail(prof.emailAddress);
      setMessages(msgs);
    } catch (err: unknown) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: unknown }).status)
          : 0;
      if (status === 401 || status === 403) {
        setNeedsAuth(true);
        setAccessToken(null);
        setErrorMsg('يرجى إعادة ربط حساب Google ومنح صلاحيات Gmail المطلوبة.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'تعذر تحميل رسائل Gmail.');
      }
    } finally {
      setLoadingMessages(false);
    }
  };

  useEffect(() => {
    const unsubscribe = initAuth(
      (user, token) => {
        setAccessToken(token);
        setAuthEmail(user.email || null);
        setNeedsAuth(false);
        void loadInbox(token, '');
      },
      () => {
        setAccessToken(null);
        setProfile(null);
        setMessages([]);
        setSelectedMessage(null);
        setNeedsAuth(true);
      }
    );
    return () => unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleConnectGmail = async () => {
    setErrorMsg(null);
    setPopupBlockedIframe(false);
    setIsLoggingIn(true);
    try {
      const result = await googleSignIn('consent select_account');
      if (result) {
        setAccessToken(result.accessToken);
        setAuthEmail(result.user.email || null);
        setNeedsAuth(false);
        onShowToast?.('تم ربط بريد Gmail بنجاح.');
        await loadInbox(result.accessToken, '');
      }
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'POPUP_BLOCKED_IN_IFRAME') {
        setPopupBlockedIframe(true);
      }
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تسجيل الدخول عبر Google.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleDisconnectGmail = async () => {
    await googleLogout();
    setAccessToken(null);
    setAuthEmail(null);
    setProfile(null);
    setMessages([]);
    setSelectedMessage(null);
    setNeedsAuth(true);
    onShowToast?.('تم قطع اتصال Gmail بأمان.');
  };

  const handleOpenMessage = async (msg: GmailMessageSummary) => {
    if (!accessToken) return;
    setLoadingDetail(true);
    setErrorMsg(null);
    try {
      const detail = await getGmailMessageDetail(accessToken, msg.id);
      setSelectedMessage(detail);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر فتح تفاصيل الرسالة.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleRequestSend = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const to = composeTo.trim();
    const subject = composeSubject.trim();
    const body = composeBody.trim();
    if (!to || !to.includes('@')) {
      setErrorMsg('يرجى إدخال بريد إلكتروني صحيح للمستلم.');
      return;
    }
    if (!subject) {
      setErrorMsg('يرجى كتابة موضوع الرسالة.');
      return;
    }
    if (!body) {
      setErrorMsg('يرجى كتابة نص الرسالة.');
      return;
    }
    setPendingAction({ type: 'send', to, subject, body });
  };

  const handleConfirmMutation = async () => {
    if (!pendingAction || !accessToken) return;
    setMutatingBusy(true);
    setErrorMsg(null);
    try {
      if (pendingAction.type === 'send') {
        await sendGmailMessage(accessToken, {
          to: pendingAction.to,
          subject: pendingAction.subject,
          body: pendingAction.body,
        });
        setComposeTo(defaultRecipient);
        setComposeSubject('');
        setComposeBody('');
        setTab('inbox');
        onShowToast?.(`تم إرسال الرسالة عبر Gmail إلى ${pendingAction.to}.`);
        await loadInbox(accessToken);
      } else if (pendingAction.type === 'trash') {
        await trashGmailMessage(accessToken, pendingAction.message.id);
        if (selectedMessage?.id === pendingAction.message.id) {
          setSelectedMessage(null);
        }
        setMessages((prev) => prev.filter((m) => m.id !== pendingAction.message.id));
        onShowToast?.('تم نقل الرسالة إلى سلة المهملات في Gmail.');
      } else if (pendingAction.type === 'toggle_read') {
        await markGmailReadState(
          accessToken,
          pendingAction.message.id,
          pendingAction.markAsRead
        );
        setMessages((prev) =>
          prev.map((m) =>
            m.id === pendingAction.message.id ? { ...m, isUnread: !pendingAction.markAsRead } : m
          )
        );
        if (selectedMessage?.id === pendingAction.message.id) {
          setSelectedMessage((prev) =>
            prev ? { ...prev, isUnread: !pendingAction.markAsRead } : null
          );
        }
        onShowToast?.(
          pendingAction.markAsRead ? 'تم تعليم الرسالة كمقروءة.' : 'تم تعليم الرسالة كغير مقروءة.'
        );
      }
      setPendingAction(null);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تنفيذ العملية عبر Gmail.');
      setPendingAction(null);
    } finally {
      setMutatingBusy(false);
    }
  };

  if (needsAuth || !accessToken) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
            <Mail className="w-5 h-5" />
          </div>
          <div className="min-w-0 text-right">
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              البريد الإلكتروني المباشر (Gmail)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              قراءة الرسائل الواردة وإرسال رسائل الحسابات والمستندات مباشرة من بريدك عبر Google
            </p>
          </div>
        </div>

        {errorMsg ? (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-bold text-red-700 dark:text-red-300">
            {errorMsg}
          </div>
        ) : null}

        <div className="flex flex-col items-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={isLoggingIn}
            onClick={handleConnectGmail}
            className="w-full max-w-sm h-11 px-4 rounded-xl bg-white hover:bg-slate-50 border border-[#747775] text-[#1F1F1F] text-sm font-semibold inline-flex items-center justify-center gap-3 shadow-sm disabled:opacity-50 transition-colors cursor-pointer"
          >
            <svg
              version="1.1"
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 48 48"
              className="w-5 h-5 shrink-0"
              aria-hidden="true"
            >
              <path
                fill="#EA4335"
                d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
              />
              <path
                fill="#4285F4"
                d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
              />
              <path
                fill="#FBBC05"
                d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
              />
              <path
                fill="#34A853"
                d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
              />
            </svg>
            <span>{isLoggingIn ? 'جاري فتح موافقة Google...' : 'Sign in with Google'}</span>
          </button>

          {(popupBlockedIframe || inIframe) && (
            <a
              href={typeof window !== 'undefined' ? window.location.href : '/'}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full max-w-sm py-2 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-800 dark:text-amber-300 text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              <span>فتح التطبيق في متصفح مباشر إذا حظر إطار المعاينة النافذة المنبثقة</span>
            </a>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Connected Gmail Header */}
      <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.03)] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <MailCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0 text-right">
            <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
              حساب Gmail متصل
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate" dir="ltr">
              {profile?.emailAddress || authEmail || 'Gmail'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={loadingMessages}
            onClick={() => void loadInbox(accessToken)}
            className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingMessages ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
          <button
            type="button"
            onClick={handleDisconnectGmail}
            className="px-3 py-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-xs font-bold text-red-600 dark:text-red-400 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>فصل</span>
          </button>
        </div>
      </div>

      {errorMsg ? (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-bold text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      ) : null}

      {/* Tabs */}
      <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl">
        <button
          type="button"
          onClick={() => setTab('inbox')}
          className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-all cursor-pointer ${
            tab === 'inbox'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <Inbox className="w-4 h-4" />
          <span>الرسائل الواردة</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('compose')}
          className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-all cursor-pointer ${
            tab === 'compose'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <Send className="w-4 h-4" />
          <span>إرسال بريد جديد</span>
        </button>
      </div>

      {tab === 'inbox' ? (
        <div className="space-y-3">
          {/* Search bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loadInbox(accessToken, searchQuery);
            }}
            className="flex gap-2"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث في رسائل Gmail (الاسم، البريد، الموضوع)..."
                className="w-full pr-9 pl-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white outline-none focus:border-[#D4AF37]"
              />
            </div>
            <button
              type="submit"
              disabled={loadingMessages}
              className="px-4 py-2.5 rounded-xl bg-[#0C0A14] dark:bg-[#F5D061] text-[#F5D061] dark:text-[#0C0A14] text-xs font-extrabold cursor-pointer"
            >
              بحث
            </button>
          </form>

          {/* Selected Message Detail */}
          {selectedMessage ? (
            <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-[#D4AF37]/40 shadow-sm p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <div className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                    {selectedMessage.subject}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 break-all" dir="ltr">
                    {selectedMessage.from}
                  </div>
                  {selectedMessage.date ? (
                    <div className="text-[11px] text-slate-400" dir="ltr">
                      {selectedMessage.date}
                    </div>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedMessage(null)}
                  className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                  aria-label="إغلاق الرسالة"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 text-xs sm:text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto">
                {selectedMessage.bodyText || 'لا يوجد نص للعرض.'}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    setPendingAction({
                      type: 'toggle_read',
                      message: selectedMessage,
                      markAsRead: selectedMessage.isUnread,
                    })
                  }
                  className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <MailOpen className="w-3.5 h-3.5" />
                  <span>
                    {selectedMessage.isUnread ? 'تعليم كمقروءة' : 'تعليم كغير مقروءة'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPendingAction({
                      type: 'trash',
                      message: selectedMessage,
                    })
                  }
                  className="px-3 py-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-xs font-bold text-red-600 dark:text-red-400 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>نقل للمهملات</span>
                </button>
              </div>
            </div>
          ) : null}

          {/* Messages List */}
          <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            {loadingMessages && messages.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">جاري جلب رسائل Gmail...</div>
            ) : messages.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                لا توجد رسائل مطابقة في صندوق الوارد.
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`p-3.5 flex items-start justify-between gap-2 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors ${
                    msg.isUnread ? 'bg-amber-500/5' : ''
                  }`}
                >
                  <button
                    type="button"
                    disabled={loadingDetail}
                    onClick={() => void handleOpenMessage(msg)}
                    className="flex-1 min-w-0 text-right space-y-1 cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      {msg.isUnread ? (
                        <span className="w-2 h-2 rounded-full bg-[#D4AF37] shrink-0" />
                      ) : null}
                      <span
                        className={`text-xs sm:text-sm truncate ${
                          msg.isUnread
                            ? 'font-extrabold text-slate-900 dark:text-white'
                            : 'font-semibold text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {msg.subject}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate" dir="ltr">
                      {msg.from}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                      {msg.snippet}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingAction({ type: 'trash', message: msg })}
                    className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 shrink-0 cursor-pointer"
                    title="نقل إلى المهملات"
                    aria-label="نقل إلى المهملات"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleRequestSend}
          className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/75 dark:border-slate-800 p-4 space-y-3"
        >
          <div className="space-y-1">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              إلى (البريد الإلكتروني)
            </label>
            <input
              type="email"
              dir="ltr"
              value={composeTo}
              onChange={(e) => setComposeTo(e.target.value)}
              placeholder="customer@example.com"
              className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white outline-none focus:border-[#D4AF37]"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">الموضوع</label>
            <input
              type="text"
              value={composeSubject}
              onChange={(e) => setComposeSubject(e.target.value)}
              placeholder="كشف حساب / وصل استلام - شركة الفريداوي للحديد والصلب"
              className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white outline-none focus:border-[#D4AF37]"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              نص الرسالة
            </label>
            <textarea
              rows={5}
              value={composeBody}
              onChange={(e) => setComposeBody(e.target.value)}
              placeholder="اكتب نص الرسالة هنا..."
              className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white outline-none focus:border-[#D4AF37]"
            />
          </div>
          <button
            type="submit"
            disabled={mutatingBusy}
            className="w-full py-2.5 px-4 rounded-xl bg-[#0C0A14] dark:bg-[#F5D061] text-[#F5D061] dark:text-[#0C0A14] text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span>مراجعة وتأكيد الإرسال عبر Gmail</span>
          </button>
        </form>
      )}

      {/* Explicit Confirmation Modal before ANY Gmail mutation */}
      {pendingAction ? (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="text-right">
                <h4 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  {pendingAction.type === 'send'
                    ? 'تأكيد إرسال البريد الإلكتروني'
                    : pendingAction.type === 'trash'
                      ? 'تأكيد نقل الرسالة إلى المهملات'
                      : 'تأكيد تعديل حالة الرسالة'}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  لن يتم تنفيذ أي تعديل على حساب Gmail الخاص بك إلا بعد موافقتك.
                </p>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 text-xs space-y-1.5 text-slate-700 dark:text-slate-200">
              {pendingAction.type === 'send' ? (
                <>
                  <div>
                    <span className="font-bold">إلى: </span>
                    <span dir="ltr">{pendingAction.to}</span>
                  </div>
                  <div>
                    <span className="font-bold">الموضوع: </span>
                    <span>{pendingAction.subject}</span>
                  </div>
                  <div className="text-slate-500 dark:text-slate-400 line-clamp-3">
                    {pendingAction.body}
                  </div>
                </>
              ) : pendingAction.type === 'trash' ? (
                <>
                  <div>
                    سيتم نقل الرسالة التالية إلى سلة المهملات في Gmail:
                  </div>
                  <div className="font-extrabold">{pendingAction.message.subject}</div>
                  <div className="text-slate-500 dark:text-slate-400" dir="ltr">
                    {pendingAction.message.from}
                  </div>
                </>
              ) : (
                <>
                  <div>
                    {pendingAction.markAsRead
                      ? 'سيتم تعليم الرسالة التالية كمقروءة:'
                      : 'سيتم تعليم الرسالة التالية كغير مقروءة:'}
                  </div>
                  <div className="font-extrabold">{pendingAction.message.subject}</div>
                </>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={mutatingBusy}
                onClick={() => setPendingAction(null)}
                className="py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-extrabold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={mutatingBusy}
                onClick={() => void handleConfirmMutation()}
                className={`py-2.5 px-3 rounded-xl text-xs font-extrabold text-white cursor-pointer disabled:opacity-50 ${
                  pendingAction.type === 'trash'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-[#0C0A14] dark:bg-[#D4AF37] hover:opacity-95'
                }`}
              >
                {mutatingBusy
                  ? 'جاري التنفيذ...'
                  : pendingAction.type === 'send'
                    ? 'تأكيد الإرسال'
                    : pendingAction.type === 'trash'
                      ? 'نقل للمهملات'
                      : 'تأكيد التعديل'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
