import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createEmptyLedgerState,
  DEFAULT_SELLERS,
} from '../data/seedData';
import type {
  AccountParty,
  AccountRole,
  AppliedInvoiceAllocation,
  AuditActionKind,
  AuditLogEntry,
  BusinessSettings,
  CurrencyCode,
  InstallmentItem,
  InvoiceLine,
  InvoiceRecord,
  InvoiceType,
  LedgerEntryKind,
  LedgerState,
  LedgerTransaction,
  ProductItem,
  ReturnLine,
  SalesReturnRecord,
  SellerAccount,
  SteelUnit,
} from '../types/ledger';
import { auth, saveFirestoreCloudSummary } from '../lib/firebase';
import { addDaysIso, todayIsoDate } from '../utils/formatters';

const LEGACY_STORAGE_KEY_V1 = 'alfuraidawi_ledger_v1';
const LEGACY_STORAGE_KEY_V2 = 'alfuraidawi_ledger_v2';
const LEGACY_STORAGE_KEY_V3 = 'alfuraidawi_ledger_v3';
const GUEST_STORAGE_KEY = 'alfuraidawi_ledger_v3_guest';
const CLOUD_SESSION_TOKEN_STORAGE_KEY = 'alfuraidawi_cloud_session_token_v1';

function readPersistedCloudToken(): string | null {
  try {
    const raw = localStorage.getItem(CLOUD_SESSION_TOKEN_STORAGE_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

function writePersistedCloudToken(token: string | null) {
  try {
    if (token && token.trim()) {
      localStorage.setItem(CLOUD_SESSION_TOKEN_STORAGE_KEY, token.trim());
    } else {
      localStorage.removeItem(CLOUD_SESSION_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function accountStorageKey(accountId: string): string {
  return `alfuraidawi_ledger_v3_acc_${accountId}`;
}

function isCloudAccountSyncable(
  account: BusinessSettings['cloudAccount'] | null | undefined
): boolean {
  if (!account || !account.id) return false;
  if (account.subscriptionStatus === 'cancelled') return false;
  if (account.expiresAt && account.expiresAt < todayIsoDate()) return false;
  return true;
}

function migrateLegacyStorageOnce() {
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY_V1);
    localStorage.removeItem(LEGACY_STORAGE_KEY_V2);
    const legacy = localStorage.getItem(LEGACY_STORAGE_KEY_V3);
    if (!legacy) return;
    const parsed = JSON.parse(legacy) as LedgerState | null;
    const legacyAccId = parsed?.settings?.cloudAccount?.id;
    if (legacyAccId) {
      const targetKey = accountStorageKey(legacyAccId);
      if (!localStorage.getItem(targetKey)) {
        localStorage.setItem(targetKey, legacy);
      }
    } else if (parsed && !localStorage.getItem(GUEST_STORAGE_KEY)) {
      localStorage.setItem(GUEST_STORAGE_KEY, legacy);
    }
    localStorage.removeItem(LEGACY_STORAGE_KEY_V3);
  } catch {
    // ignore migration parse/storage errors
  }
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function sanitizeUnit(_u: string | undefined): SteelUnit {
  return 'عدد';
}

function applyPaymentToInstallments(
  installments: InstallmentItem[] | undefined,
  payAmount: number,
  txDate: string,
  targetInstallmentId?: string
): InstallmentItem[] | undefined {
  if (!installments || installments.length === 0 || payAmount <= 0) return installments;
  let remainingToAllocate = payAmount;
  const nextInstallments = installments.map((inst) => {
    if (inst.status === 'paid' || remainingToAllocate <= 0) return inst;
    if (targetInstallmentId && inst.id !== targetInstallmentId) return inst;
    const instRemaining = Math.max(0, inst.amountIQD - inst.paidIQD);
    const applied = Math.min(instRemaining, remainingToAllocate);
    remainingToAllocate -= applied;
    const newInstPaid = inst.paidIQD + applied;
    const status: InstallmentItem['status'] =
      newInstPaid >= inst.amountIQD ? 'paid' : newInstPaid > 0 ? 'partial' : 'pending';
    return {
      ...inst,
      paidIQD: newInstPaid,
      status,
      paidAt: status === 'paid' ? txDate : inst.paidAt,
    };
  });

  if (targetInstallmentId && remainingToAllocate > 0) {
    for (let i = 0; i < nextInstallments.length && remainingToAllocate > 0; i++) {
      const inst = nextInstallments[i];
      if (inst.status === 'paid') continue;
      const instRemaining = Math.max(0, inst.amountIQD - inst.paidIQD);
      const applied = Math.min(instRemaining, remainingToAllocate);
      remainingToAllocate -= applied;
      const newInstPaid = inst.paidIQD + applied;
      const status: InstallmentItem['status'] =
        newInstPaid >= inst.amountIQD ? 'paid' : newInstPaid > 0 ? 'partial' : 'pending';
      nextInstallments[i] = {
        ...inst,
        paidIQD: newInstPaid,
        status,
        paidAt: status === 'paid' ? txDate : inst.paidAt,
      };
    }
  }

  return nextInstallments;
}

function reversePaymentFromInstallments(
  installments: InstallmentItem[] | undefined,
  reverseAmount: number
): InstallmentItem[] | undefined {
  if (!installments || installments.length === 0 || reverseAmount <= 0) return installments;
  let left = reverseAmount;
  const clone = installments.map((inst) => ({ ...inst }));
  for (let i = clone.length - 1; i >= 0 && left > 0; i--) {
    const inst = clone[i];
    if (inst.paidIQD <= 0) continue;
    const take = Math.min(inst.paidIQD, left);
    inst.paidIQD = Math.max(0, inst.paidIQD - take);
    left -= take;
    inst.status =
      inst.paidIQD >= inst.amountIQD ? 'paid' : inst.paidIQD > 0 ? 'partial' : 'pending';
    if (inst.status !== 'paid') {
      inst.paidAt = undefined;
    }
  }
  return clone;
}

function normalizeLedgerState(raw: LedgerState): LedgerState {
  const parties: AccountParty[] = Array.isArray(raw.parties) ? raw.parties : [];

  const products: ProductItem[] = Array.isArray(raw.products)
    ? raw.products.map((p) => ({
        id: p.id,
        sku: p.sku,
        barcode: p.barcode,
        name: p.name,
        category: p.category || 'عام',
        origin: p.origin || '',
        spec: p.spec || '',
        unit: sanitizeUnit(p.unit as string),
        stockQty: Math.max(0, Math.round(Number(p.stockQty) || 0)),
        minStockAlert: Math.max(0, Math.round(Number(p.minStockAlert) || 0)),
        costPriceIQD: Number(p.costPriceIQD) || 0,
        sellPriceIQD: Number(p.sellPriceIQD) || 0,
        isActive: p.isActive,
      }))
    : [];

  const invoices: InvoiceRecord[] = Array.isArray(raw.invoices)
    ? raw.invoices.map((inv) => ({
        ...inv,
        items: Array.isArray(inv.items)
          ? inv.items.map((line) => ({
              ...line,
              unit: sanitizeUnit(line.unit as string),
              quantity: Math.max(1, Math.round(Number(line.quantity) || 1)),
            }))
          : [],
      }))
    : [];

  const returns: SalesReturnRecord[] = Array.isArray(raw.returns)
    ? raw.returns.map((ret) => ({
        ...ret,
        items: Array.isArray(ret.items)
          ? ret.items.map((line) => ({
              ...line,
              unit: sanitizeUnit(line.unit as string),
              quantity: Math.max(1, Math.round(Number(line.quantity) || 1)),
            }))
          : [],
      }))
    : [];

  const transactions: LedgerTransaction[] = Array.isArray(raw.transactions) ? raw.transactions : [];
  const auditLogs: AuditLogEntry[] = Array.isArray(raw.auditLogs)
    ? raw.auditLogs.slice(0, 250)
    : [];
  const maxExistingReceipt = transactions.reduce(
    (max, t) => (typeof t.receiptNumber === 'number' && t.receiptNumber > max ? t.receiptNumber : max),
    0
  );

  return {
    ...raw,
    parties,
    products,
    invoices,
    returns,
    transactions,
    auditLogs,
    settings: {
      ...raw.settings,
      organizerName: raw.settings?.organizerName ?? '',
      extraPrintInfo: raw.settings?.extraPrintInfo ?? '',
      dateFormat: raw.settings?.dateFormat ?? 'DD-MM-YYYY',
      defaultPrintTemplate: raw.settings?.defaultPrintTemplate ?? 'a4-classic',
      paperWidthMm: raw.settings?.paperWidthMm ?? 80,
      printerName: raw.settings?.printerName ?? '',
      autoCutPaper: raw.settings?.autoCutPaper ?? false,
      openCashDrawer: raw.settings?.openCashDrawer ?? false,
      cloudAccount: raw.settings?.cloudAccount ?? null,
      invoiceSaveAction: raw.settings?.invoiceSaveAction ?? 'both',
      enableGifts: raw.settings?.enableGifts ?? false,
      enableDiscount: raw.settings?.enableDiscount ?? true,
      showPreviousDebtOnPrint: raw.settings?.showPreviousDebtOnPrint ?? true,
      warnBelowCost: raw.settings?.warnBelowCost ?? true,
      warnLowStock: raw.settings?.warnLowStock ?? true,
      mergeDuplicateItems: raw.settings?.mergeDuplicateItems ?? false,
      autoFillPaidAmount: raw.settings?.autoFillPaidAmount ?? true,
      autoSaveNewProducts: raw.settings?.autoSaveNewProducts ?? true,
      openAddProductOnUnknownBarcode: raw.settings?.openAddProductOnUnknownBarcode ?? true,
      savePriceForUnpricedItems: raw.settings?.savePriceForUnpricedItems ?? true,
      showOrganizerOnPrint: raw.settings?.showOrganizerOnPrint ?? true,
      liveSyncEnabled: raw.settings?.liveSyncEnabled ?? true,
      darkMode:
        typeof window !== 'undefined' &&
        window.localStorage.getItem('alfuraidawi_user_theme_choice_v1') === '1'
          ? Boolean(raw.settings?.darkMode)
          : true,
      defaultCurrency: 'IQD',
      nextInvoiceSeq: raw.settings?.nextInvoiceSeq ?? 1001,
      nextQuoteSeq: Math.max(raw.settings?.nextQuoteSeq ?? 5001, 5001),
      nextReturnSeq: raw.settings?.nextReturnSeq ?? 2001,
      nextVoucherSeq: raw.settings?.nextVoucherSeq ?? 3001,
      nextReceiptSeq: Math.max(raw.settings?.nextReceiptSeq ?? 1, maxExistingReceipt + 1),
      activeSellerId: raw.settings?.activeSellerId ?? 'seller-admin',
      sellers:
        Array.isArray(raw.settings?.sellers) && raw.settings.sellers.length > 0
          ? raw.settings.sellers
          : DEFAULT_SELLERS,
    },
  };
}

function readGuestLedgerState(): LedgerState {
  try {
    const cached = localStorage.getItem(GUEST_STORAGE_KEY);
    if (cached) {
      const normalized = normalizeLedgerState(JSON.parse(cached) as LedgerState);
      return {
        ...normalized,
        settings: {
          ...normalized.settings,
          cloudAccount: null,
        },
      };
    }
  } catch {
    // ignore storage parse errors
  }
  return createEmptyLedgerState();
}

function readAccountLocalLedgerState(accountId: string): LedgerState | null {
  try {
    const cached = localStorage.getItem(accountStorageKey(accountId));
    if (cached) {
      return normalizeLedgerState(JSON.parse(cached) as LedgerState);
    }
  } catch {
    // ignore storage parse errors
  }
  return null;
}

export function useLedgerStore() {
  const [state, setState] = useState<LedgerState>(() => {
    migrateLegacyStorageOnce();
    return readGuestLedgerState();
  });

  const stateRef = useRef<LedgerState>(state);
  stateRef.current = state;

  const [cloudSessionToken, setCloudSessionTokenState] = useState<string | null>(() =>
    readPersistedCloudToken()
  );
  const [cloudSessionActive, setCloudSessionActiveState] = useState<boolean>(false);
  const cloudSessionTokenRef = useRef<string | null>(cloudSessionToken);
  const cloudSessionActiveRef = useRef<boolean>(false);
  const activeCloudAccountIdRef = useRef<string | null>(null);
  const lastFirestoreSummarySigRef = useRef<string>('');
  const lastFirestoreSummaryAtRef = useRef<number>(0);

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const lastSyncedAtRef = useRef<string | null>(null);
  const pendingLocalWriteRef = useRef<boolean>(false);

  const maybeSyncFirestoreSummary = useCallback((snapshotState: LedgerState, force = false) => {
    const accountId = snapshotState.settings.cloudAccount?.id;
    if (!accountId || !auth.currentUser?.emailVerified) return;
    const businessName = snapshotState.settings.businessName || 'الفريداوي للحديد والصلب';
    const partiesCount = snapshotState.parties.length;
    const invoicesCount = snapshotState.invoices.length;
    const sig = `${auth.currentUser.uid}|${accountId}|${businessName}|${partiesCount}|${invoicesCount}`;
    const now = Date.now();
    if (!force && sig === lastFirestoreSummarySigRef.current && now - lastFirestoreSummaryAtRef.current < 60_000) {
      return;
    }
    lastFirestoreSummarySigRef.current = sig;
    lastFirestoreSummaryAtRef.current = now;
    void saveFirestoreCloudSummary({
      accountId,
      businessName,
      partiesCount,
      invoicesCount,
    }).catch(() => {});
  }, []);

  const setCloudSessionToken = useCallback((token: string | null) => {
    cloudSessionTokenRef.current = token;
    setCloudSessionTokenState(token);
    writePersistedCloudToken(token);
  }, []);

  const setCloudSessionActive = useCallback((active: boolean) => {
    cloudSessionActiveRef.current = active;
    setCloudSessionActiveState(active);
    if (!active) {
      cloudSessionTokenRef.current = null;
      setCloudSessionTokenState(null);
      writePersistedCloudToken(null);
    }
  }, []);

  const buildCloudHeaders = useCallback((extra?: Record<string, string>) => {
    const headers: Record<string, string> = {
      'X-Requested-With': 'XMLHttpRequest',
      ...(extra ?? {}),
    };
    if (cloudSessionTokenRef.current) {
      headers.Authorization = `Bearer ${cloudSessionTokenRef.current}`;
    }
    return headers;
  }, []);

  const isStaffSession = Boolean(state.settings.cloudAccount?.staffContext);

  const activeSeller = useMemo<SellerAccount>(() => {
    const staffCtx = state.settings.cloudAccount?.staffContext;
    if (staffCtx) {
      const liveMatch = state.settings.sellers.find((s) => s.id === staffCtx.sellerId);
      return {
        id: staffCtx.sellerId,
        name: liveMatch?.name || staffCtx.sellerName,
        roleTitle: liveMatch?.roleTitle || staffCtx.roleTitle,
        isAdmin: false,
        permissions: liveMatch?.permissions || staffCtx.permissions,
        active: liveMatch?.active ?? true,
      };
    }
    const found = state.settings.sellers.find((s) => s.id === state.settings.activeSellerId);
    return found ?? state.settings.sellers[0] ?? DEFAULT_SELLERS[0];
  }, [state.settings.sellers, state.settings.activeSellerId, state.settings.cloudAccount?.staffContext]);

  // Sync dark mode class & browser theme-color on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (state.settings.darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', state.settings.darkMode ? '#050408' : '#F6F4FA');
    }
  }, [state.settings.darkMode]);

  // Initial load: verify authenticated cloud session first so users NEVER share a global ledger
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const sessionRes = await fetch('/api/cloud/session', {
          credentials: 'include',
          headers: buildCloudHeaders(),
        });
        if (!active) return;

        if (sessionRes.ok) {
          const sessionData = (await sessionRes.json()) as {
            ok?: boolean;
            account?: BusinessSettings['cloudAccount'];
          };
          if (sessionData.ok && sessionData.account?.id) {
            const account = sessionData.account;
            const accountId = account.id as string;
            activeCloudAccountIdRef.current = accountId;
            cloudSessionActiveRef.current = true;
            setCloudSessionActiveState(true);

            const ledgerRes = await fetch('/api/ledger', {
              credentials: 'include',
              headers: buildCloudHeaders(),
            });
            if (!active) return;

            if (ledgerRes.ok) {
              const ledgerData = (await ledgerRes.json()) as {
                initialized?: boolean;
                syncedAt?: string | null;
                staffContext?: NonNullable<BusinessSettings['cloudAccount']>['staffContext'];
                state?: LedgerState | null;
              };
              if (ledgerData.syncedAt) {
                lastSyncedAtRef.current = ledgerData.syncedAt;
                setLastSyncedAt(ledgerData.syncedAt);
              }
              if (ledgerData.initialized && ledgerData.state) {
                const resolvedAccount =
                  ledgerData.staffContext && account
                    ? { ...account, staffContext: ledgerData.staffContext }
                    : account;
                const normalized = normalizeLedgerState({
                  ...ledgerData.state,
                  settings: {
                    ...ledgerData.state.settings,
                    cloudAccount: resolvedAccount,
                  },
                });
                stateRef.current = normalized;
                setState(normalized);
                try {
                  localStorage.setItem(accountStorageKey(accountId), JSON.stringify(normalized));
                } catch {
                  // ignore quota errors
                }
                return;
              }
            }

            const localAccState = readAccountLocalLedgerState(accountId);
            const fallbackAccState: LedgerState = localAccState
              ? {
                  ...localAccState,
                  settings: { ...localAccState.settings, cloudAccount: account },
                }
              : {
                  ...createEmptyLedgerState(),
                  settings: {
                    ...createEmptyLedgerState().settings,
                    cloudAccount: account,
                  },
                };
            stateRef.current = fallbackAccState;
            setState(fallbackAccState);
            try {
              localStorage.setItem(accountStorageKey(accountId), JSON.stringify(fallbackAccState));
            } catch {
              // ignore quota errors
            }
            return;
          }
        }

        // Unauthenticated visitor: stay strictly isolated on this device's guest storage
        if (sessionRes.status === 401) {
          cloudSessionTokenRef.current = null;
          setCloudSessionTokenState(null);
          writePersistedCloudToken(null);
        }
        activeCloudAccountIdRef.current = null;
        cloudSessionActiveRef.current = false;
        setCloudSessionActiveState(false);
        const guestState = readGuestLedgerState();
        stateRef.current = guestState;
        setState(guestState);
      } catch {
        // Offline fallback: stay isolated in guest storage unless authenticated
      } finally {
        if (active) setIsLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [buildCloudHeaders]);

  // Live Multi-Device Sync Polling (every 8s when Cloud session active & liveSyncEnabled)
  useEffect(() => {
    if (!cloudSessionActive || state.settings.liveSyncEnabled === false) return;
    const intervalId = window.setInterval(async () => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden'
      ) {
        return;
      }
      if (pendingLocalWriteRef.current || !cloudSessionActiveRef.current) return;
      const accountId = activeCloudAccountIdRef.current;
      if (!accountId) return;

      try {
        const res = await fetch('/api/ledger', {
          credentials: 'include',
          headers: buildCloudHeaders(),
        });
        if (!res.ok || pendingLocalWriteRef.current) return;
        const data = (await res.json()) as {
          initialized?: boolean;
          syncedAt?: string | null;
          staffContext?: NonNullable<BusinessSettings['cloudAccount']>['staffContext'];
          state?: LedgerState | null;
        };
        if (!data.initialized || !data.state || !data.syncedAt) return;
        if (
          lastSyncedAtRef.current &&
          data.syncedAt <= lastSyncedAtRef.current
        ) {
          return;
        }
        const currentAccount = stateRef.current.settings.cloudAccount;
        const baseAccount = data.state.settings?.cloudAccount ?? currentAccount;
        const nextAccount = baseAccount
          ? {
              ...baseAccount,
              staffContext:
                data.staffContext ?? currentAccount?.staffContext ?? null,
            }
          : null;
        const normalized = normalizeLedgerState({
          ...data.state,
          settings: {
            ...data.state.settings,
            cloudAccount: nextAccount,
          },
        });
        lastSyncedAtRef.current = data.syncedAt;
        setLastSyncedAt(data.syncedAt);
        stateRef.current = normalized;
        setState(normalized);
        try {
          localStorage.setItem(accountStorageKey(accountId), JSON.stringify(normalized));
        } catch {
          // ignore
        }
      } catch {
        // silent background poll
      }
    }, 8000);

    return () => window.clearInterval(intervalId);
  }, [cloudSessionActive, state.settings.liveSyncEnabled, buildCloudHeaders]);

  const persistState = useCallback(
    (next: LedgerState) => {
      const accountId = activeCloudAccountIdRef.current;
      const isSignedIn = cloudSessionActiveRef.current && Boolean(accountId);

      try {
        if (accountId) {
          localStorage.setItem(accountStorageKey(accountId), JSON.stringify(next));
        } else {
          const guestCopy: LedgerState = {
            ...next,
            settings: { ...next.settings, cloudAccount: null },
          };
          localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(guestCopy));
        }
      } catch {
        // ignore quota errors
      }

      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
      }

      if (!isSignedIn || !accountId || !isCloudAccountSyncable(next.settings.cloudAccount)) {
        pendingLocalWriteRef.current = false;
        setIsSaving(false);
        return;
      }

      pendingLocalWriteRef.current = true;
      setIsSaving(true);
      saveTimerRef.current = window.setTimeout(async () => {
        try {
          const res = await fetch('/api/ledger', {
            method: 'PUT',
            credentials: 'include',
            headers: buildCloudHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(next),
          });
          if (res.status === 401) {
            cloudSessionTokenRef.current = null;
            setCloudSessionTokenState(null);
            writePersistedCloudToken(null);
            cloudSessionActiveRef.current = false;
            setCloudSessionActiveState(false);
            setErrorMsg('انتهت جلسة السحابة — التعديلات محفوظة محلياً على جهازك');
          } else if (res.status === 402) {
            setErrorMsg(null);
          } else if (!res.ok) {
            setErrorMsg('تعذر مزامنة الحفظ مع الخادم، تم الحفظ محلياً على جهازك');
          } else {
            const savedData = (await res.json().catch(() => ({}))) as { savedAt?: string };
            if (savedData.savedAt) {
              lastSyncedAtRef.current = savedData.savedAt;
              setLastSyncedAt(savedData.savedAt);
            }
            maybeSyncFirestoreSummary(next);
            setErrorMsg(null);
          }
        } catch {
          // Offline mode: localStorage copy stays intact
        } finally {
          pendingLocalWriteRef.current = false;
          setIsSaving(false);
        }
      }, 250);
    },
    [buildCloudHeaders, maybeSyncFirestoreSummary]
  );

  const completeCloudSignIn = useCallback(
    async (params: {
      token: string | null;
      account: NonNullable<BusinessSettings['cloudAccount']>;
      isNewAccount: boolean;
    }) => {
      const { token, account, isNewAccount } = params;
      if (!account.id) return;
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }

      cloudSessionTokenRef.current = token;
      setCloudSessionTokenState(token);
      writePersistedCloudToken(token);
      cloudSessionActiveRef.current = true;
      setCloudSessionActiveState(true);
      activeCloudAccountIdRef.current = account.id;

      const headers: Record<string, string> = {
        'X-Requested-With': 'XMLHttpRequest',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      };

      if (isNewAccount) {
        const currentGuest = stateRef.current;
        const seededForNewAccount: LedgerState = normalizeLedgerState({
          ...currentGuest,
          settings: {
            ...currentGuest.settings,
            cloudAccount: account,
          },
        });
        stateRef.current = seededForNewAccount;
        setState(seededForNewAccount);
        try {
          localStorage.setItem(accountStorageKey(account.id), JSON.stringify(seededForNewAccount));
          localStorage.removeItem(GUEST_STORAGE_KEY);
        } catch {
          // ignore quota errors
        }
        try {
          await fetch('/api/cloud/sync/push', {
            method: 'POST',
            credentials: 'include',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({ state: seededForNewAccount }),
          });
        } catch {
          // will sync on next change
        }
        maybeSyncFirestoreSummary(seededForNewAccount, true);
        return;
      }

      // Existing account login: fetch THIS account's isolated cloud ledger from server
      try {
        const ledgerRes = await fetch('/api/ledger', {
          credentials: 'include',
          headers,
        });
        if (ledgerRes.ok) {
          const ledgerData = (await ledgerRes.json()) as {
            initialized?: boolean;
            state?: LedgerState | null;
          };
          if (ledgerData.initialized && ledgerData.state) {
            const loaded = normalizeLedgerState({
              ...ledgerData.state,
              settings: {
                ...ledgerData.state.settings,
                cloudAccount: account,
              },
            });
            stateRef.current = loaded;
            setState(loaded);
            try {
              localStorage.setItem(accountStorageKey(account.id), JSON.stringify(loaded));
            } catch {
              // ignore
            }
            maybeSyncFirestoreSummary(loaded, true);
            return;
          }
        }
      } catch {
        // fallback to account-specific local storage or clean slate
      }

      const localAcc = readAccountLocalLedgerState(account.id);
      const fallbackState: LedgerState = localAcc
        ? { ...localAcc, settings: { ...localAcc.settings, cloudAccount: account } }
        : {
            ...createEmptyLedgerState(),
            settings: {
              ...createEmptyLedgerState().settings,
              cloudAccount: account,
            },
          };
      stateRef.current = fallbackState;
      setState(fallbackState);
      try {
        localStorage.setItem(accountStorageKey(account.id), JSON.stringify(fallbackState));
      } catch {
        // ignore
      }
      maybeSyncFirestoreSummary(fallbackState, true);
    },
    [maybeSyncFirestoreSummary]
  );

  const completeCloudSignOut = useCallback(
    (options?: { keepLocalGuestCopy?: boolean }) => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const prevAccountId = activeCloudAccountIdRef.current;
      cloudSessionTokenRef.current = null;
      setCloudSessionTokenState(null);
      writePersistedCloudToken(null);
      cloudSessionActiveRef.current = false;
      setCloudSessionActiveState(false);
      activeCloudAccountIdRef.current = null;
      lastFirestoreSummarySigRef.current = '';
      setIsSaving(false);
      setErrorMsg(null);

      if (options?.keepLocalGuestCopy) {
        const localCopy: LedgerState = {
          ...stateRef.current,
          settings: {
            ...stateRef.current.settings,
            cloudAccount: null,
          },
        };
        stateRef.current = localCopy;
        setState(localCopy);
        try {
          localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(localCopy));
          if (prevAccountId) {
            localStorage.removeItem(accountStorageKey(prevAccountId));
          }
        } catch {
          // ignore
        }
        return;
      }

      const guest = readGuestLedgerState();
      stateRef.current = guest;
      setState(guest);
    },
    []
  );

  const appendAuditLog = useCallback(
    (
      prev: LedgerState,
      action: AuditActionKind,
      summary: string,
      entityId?: string
    ): AuditLogEntry[] => {
      const entry: AuditLogEntry = {
        id: uid('aud'),
        action,
        summary,
        actorId: activeSeller.id,
        actorName: activeSeller.name,
        actorRole: activeSeller.roleTitle,
        timestamp: new Date().toISOString(),
        entityId,
      };
      return [entry, ...(prev.auditLogs ?? [])].slice(0, 250);
    },
    [activeSeller.id, activeSeller.name, activeSeller.roleTitle]
  );

  const updateState = useCallback(
    (updater: (prev: LedgerState) => LedgerState) => {
      const next = updater(stateRef.current);
      stateRef.current = next;
      setState(next);
      persistState(next);
    },
    [persistState]
  );

  // Party (Customer / Supplier) CRUD
  const addParty = useCallback(
    (input: {
      name: string;
      phone: string;
      cityOrArea: string;
      role: AccountRole;
      initialBalanceIQD: number;
      creditLimitIQD?: number;
      notes?: string;
      isVip?: boolean;
      photoDataUrl?: string;
    }) => {
      const id = uid(input.role === 'customer' ? 'cust' : 'supp');
      const today = todayIsoDate();
      const sellerName = activeSeller.name;
      const newParty: AccountParty = {
        id,
        name: input.name.trim(),
        phone: input.phone.trim(),
        cityOrArea: input.cityOrArea.trim() || 'غير محدد',
        role: input.role,
        balanceIQD: input.initialBalanceIQD || 0,
        creditLimitIQD: input.creditLimitIQD,
        notes: input.notes?.trim(),
        isVip: input.isVip,
        vipTier: input.isVip ? 'VIP ذهبي' : undefined,
        photoDataUrl: input.photoDataUrl,
        createdAt: today,
        lastActivityAt: today,
      };

      updateState((prev) => {
        const nextTransactions = [...prev.transactions];
        if (input.initialBalanceIQD && input.initialBalanceIQD !== 0) {
          nextTransactions.unshift({
            id: uid('tx'),
            kind: input.initialBalanceIQD > 0 ? 'debt_add' : 'credit_add',
            partyId: id,
            partyName: newParty.name,
            amountIQD: Math.abs(input.initialBalanceIQD),
            title: 'رصيد افتتاحي مسجل عند إنشاء الحساب',
            date: today,
            createdBy: sellerName,
            createdAt: new Date().toISOString(),
          });
        }
        return {
          ...prev,
          parties: [newParty, ...prev.parties],
          transactions: nextTransactions,
          auditLogs: appendAuditLog(
            prev,
            'party_update',
            `إضافة ${input.role === 'customer' ? 'زبون' : 'مورد'}: ${newParty.name}`,
            newParty.id
          ),
        };
      });

      return newParty;
    },
    [updateState, activeSeller.name, appendAuditLog]
  );

  const updateParty = useCallback(
    (id: string, patch: Partial<Omit<AccountParty, 'id' | 'createdAt'>>) => {
      updateState((prev) => {
        const target = prev.parties.find((p) => p.id === id);
        return {
          ...prev,
          parties: prev.parties.map((p) => (p.id === id ? { ...p, ...patch } : p)),
          auditLogs: target
            ? appendAuditLog(prev, 'party_update', `تحديث بيانات حساب: ${patch.name || target.name}`, id)
            : prev.auditLogs,
        };
      });
    },
    [updateState, appendAuditLog]
  );

  const deleteParty = useCallback(
    (id: string) => {
      updateState((prev) => {
        const target = prev.parties.find((p) => p.id === id);
        return {
          ...prev,
          parties: prev.parties.filter((p) => p.id !== id),
          auditLogs: target
            ? appendAuditLog(prev, 'party_update', `حذف حساب: ${target.name}`, id)
            : prev.auditLogs,
        };
      });
    },
    [updateState, appendAuditLog]
  );

  // Instant debt / receipt / payment voucher entry on a party account
  const recordPartyEntry = useCallback(
    (input: {
      partyId: string;
      kind: 'payment_in' | 'payment_out' | 'debt_add' | 'credit_add';
      amountIQD: number;
      title: string;
      notes?: string;
      date: string;
      targetInvoiceId?: string | 'auto' | 'none';
      voucherStyle?: 'standard' | 'receipt_remaining';
      receivedFromName?: string;
      remainingBalanceOverrideIQD?: number;
      syncBalanceToRemaining?: boolean;
    }): LedgerTransaction | null => {
      const isRemainingReceipt = input.voucherStyle === 'receipt_remaining';
      if (input.amountIQD < 0 || (!isRemainingReceipt && input.amountIQD <= 0)) return null;
      const snapshot = stateRef.current;
      const currentParty = snapshot.parties.find((p) => p.id === input.partyId);
      if (!currentParty) return null;

      const safeAmountIQD = Math.max(0, Math.round(input.amountIQD));
      const balanceDelta = input.kind === 'debt_add' ? safeAmountIQD : -safeAmountIQD;
      const seq = snapshot.settings.nextVoucherSeq ?? 3001;
      const rSeq = snapshot.settings.nextReceiptSeq ?? 1;
      const isVoucher = input.kind === 'payment_in' || input.kind === 'payment_out';
      const txDate = input.date || todayIsoDate();
      const nowIso = new Date().toISOString();

      // Optional allocation of payment_in to customer's open sale invoices
      const allocationByInvoice = new Map<string, number>();
      const appliedInvoices: AppliedInvoiceAllocation[] = [];

      if (input.kind === 'payment_in' && safeAmountIQD > 0 && input.targetInvoiceId !== 'none') {
        const openInvoices = snapshot.invoices
          .filter(
            (inv) =>
              inv.type === 'sale' &&
              inv.partyId === currentParty.id &&
              inv.remainingIQD > 0 &&
              (!input.targetInvoiceId ||
                input.targetInvoiceId === 'auto' ||
                inv.id === input.targetInvoiceId)
          )
          .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));

        let remainingToApply = safeAmountIQD;
        for (const inv of openInvoices) {
          if (remainingToApply <= 0) break;
          const applyAmt = Math.min(inv.remainingIQD, remainingToApply);
          if (applyAmt > 0) {
            allocationByInvoice.set(inv.id, applyAmt);
            appliedInvoices.push({
              invoiceId: inv.id,
              invoiceNumber: inv.invoiceNumber,
              amountIQD: applyAmt,
            });
            remainingToApply -= applyAmt;
          }
        }
      }

      const naturalRemainingAfter = currentParty.balanceIQD + balanceDelta;
      const computedRemainingAfter =
        input.remainingBalanceOverrideIQD !== undefined
          ? Math.max(0, Math.round(input.remainingBalanceOverrideIQD))
          : Math.max(0, naturalRemainingAfter);

      const txId = uid('tx');
      const shouldSyncBalance =
        Boolean(input.syncBalanceToRemaining) &&
        input.kind === 'payment_in' &&
        input.remainingBalanceOverrideIQD !== undefined &&
        computedRemainingAfter !== naturalRemainingAfter;

      const adjustmentDelta = shouldSyncBalance
        ? computedRemainingAfter - naturalRemainingAfter
        : 0;

      const adjustmentTx: LedgerTransaction | null =
        adjustmentDelta !== 0
          ? {
              id: uid('tx'),
              linkedVoucherTxId: txId,
              kind: adjustmentDelta > 0 ? 'debt_add' : 'credit_add',
              partyId: currentParty.id,
              partyName: currentParty.name,
              amountIQD: Math.abs(adjustmentDelta),
              title:
                adjustmentDelta > 0
                  ? `تثبيت رصيد سابق مطابق لوصل #${String(rSeq).padStart(4, '0')}`
                  : `تسوية / خصم مطابق لوصل #${String(rSeq).padStart(4, '0')}`,
              date: txDate,
              createdBy: activeSeller.name,
              createdAt: nowIso,
            }
          : null;

      const recordedPreviousBalance =
        adjustmentDelta > 0
          ? currentParty.balanceIQD + adjustmentDelta
          : currentParty.balanceIQD;

      const tx: LedgerTransaction = {
        id: txId,
        voucherNumber: isVoucher ? `V-${seq}` : undefined,
        receiptNumber: isVoucher ? rSeq : undefined,
        voucherStyle: input.voucherStyle,
        receivedFromName: input.receivedFromName?.trim() || undefined,
        previousBalanceIQD: isVoucher ? recordedPreviousBalance : undefined,
        remainingBalanceAfterIQD: isVoucher ? computedRemainingAfter : undefined,
        kind: input.kind,
        partyId: currentParty.id,
        partyName: currentParty.name,
        amountIQD: safeAmountIQD,
        title: input.title.trim(),
        notes: input.notes?.trim(),
        appliedInvoices: appliedInvoices.length > 0 ? appliedInvoices : undefined,
        date: txDate,
        createdBy: activeSeller.name,
        createdAt: nowIso,
      };

      updateState((prev) => {
        const nextInvoices =
          allocationByInvoice.size > 0
            ? prev.invoices.map((inv) => {
                const applyAmt = allocationByInvoice.get(inv.id);
                if (!applyAmt) return inv;
                const nextPaid = inv.paidIQD + applyAmt;
                const nextRemaining = Math.max(0, inv.totalIQD - nextPaid);
                return {
                  ...inv,
                  paidIQD: nextPaid,
                  remainingIQD: nextRemaining,
                  installments: applyPaymentToInstallments(inv.installments, applyAmt, txDate),
                };
              })
            : prev.invoices;

        const nextPartyBalance = currentParty.balanceIQD + balanceDelta + adjustmentDelta;

        return {
          ...prev,
          parties: prev.parties.map((p) =>
            p.id === currentParty.id
              ? {
                  ...p,
                  balanceIQD: nextPartyBalance,
                  lastActivityAt: tx.date,
                }
              : p
          ),
          invoices: nextInvoices,
          transactions: adjustmentTx
            ? [tx, adjustmentTx, ...prev.transactions]
            : [tx, ...prev.transactions],
          settings: isVoucher
            ? {
                ...prev.settings,
                nextVoucherSeq: (prev.settings.nextVoucherSeq ?? 3001) + 1,
                nextReceiptSeq: (prev.settings.nextReceiptSeq ?? 1) + 1,
              }
            : prev.settings,
          auditLogs: appendAuditLog(
            prev,
            'voucher_create',
            `${tx.title} (${currentParty.name}) بمبلغ ${tx.amountIQD.toLocaleString('en-US')} د.ع`,
            tx.id
          ),
        };
      });

      return tx;
    },
    [updateState, activeSeller.name, appendAuditLog]
  );

  // General Voucher (سند قبض عام / سند صرف عام / وصل استلام متبقي) without requiring a party
  const createGeneralVoucher = useCallback(
    (input: {
      kind: 'payment_in' | 'payment_out' | 'expense';
      partyId?: string | null;
      partyName?: string;
      amountIQD: number;
      title: string;
      notes?: string;
      date: string;
      targetInvoiceId?: string | 'auto' | 'none';
      voucherStyle?: 'standard' | 'receipt_remaining';
      receivedFromName?: string;
      remainingBalanceOverrideIQD?: number;
      syncBalanceToRemaining?: boolean;
    }): LedgerTransaction | null => {
      const isRemainingReceipt = input.voucherStyle === 'receipt_remaining';
      if (
        input.amountIQD < 0 ||
        (!isRemainingReceipt && input.amountIQD <= 0) ||
        (isRemainingReceipt &&
          input.amountIQD <= 0 &&
          (input.remainingBalanceOverrideIQD ?? 0) <= 0 &&
          !input.partyId)
      ) {
        return null;
      }
      const snapshot = stateRef.current;
      const party = input.partyId ? snapshot.parties.find((p) => p.id === input.partyId) : null;

      if (party && (input.kind === 'payment_in' || input.kind === 'payment_out')) {
        return recordPartyEntry({
          partyId: party.id,
          kind: input.kind,
          amountIQD: input.amountIQD,
          title: input.title,
          notes: input.notes,
          date: input.date,
          targetInvoiceId: input.targetInvoiceId,
          voucherStyle: input.voucherStyle,
          receivedFromName: input.receivedFromName,
          remainingBalanceOverrideIQD: input.remainingBalanceOverrideIQD,
          syncBalanceToRemaining: input.syncBalanceToRemaining,
        });
      }

      const safeAmountIQD = Math.max(0, Math.round(input.amountIQD));
      const seq = snapshot.settings.nextVoucherSeq ?? 3001;
      const rSeq = snapshot.settings.nextReceiptSeq ?? 1;
      const hasReceipt = input.kind === 'payment_in' || input.kind === 'payment_out';
      const remainingVal =
        input.remainingBalanceOverrideIQD !== undefined
          ? Math.max(0, Math.round(input.remainingBalanceOverrideIQD))
          : undefined;

      const tx: LedgerTransaction = {
        id: uid('tx'),
        voucherNumber: `V-${seq}`,
        receiptNumber: hasReceipt ? rSeq : undefined,
        voucherStyle: input.voucherStyle,
        receivedFromName: input.receivedFromName?.trim() || undefined,
        previousBalanceIQD:
          isRemainingReceipt && remainingVal !== undefined
            ? safeAmountIQD + remainingVal
            : undefined,
        remainingBalanceAfterIQD: remainingVal,
        kind: input.kind,
        partyId: null,
        partyName:
          input.partyName?.trim() ||
          (input.kind === 'payment_in'
            ? 'إيراد صندوق مباشر'
            : input.kind === 'payment_out'
              ? 'صرف نقدي عام'
              : 'مصاريف تشغيلية'),
        amountIQD: safeAmountIQD,
        title: input.title.trim(),
        notes: input.notes?.trim(),
        date: input.date || todayIsoDate(),
        createdBy: activeSeller.name,
        createdAt: new Date().toISOString(),
      };

      updateState((prev) => ({
        ...prev,
        transactions: [tx, ...prev.transactions],
        settings: {
          ...prev.settings,
          nextVoucherSeq: (prev.settings.nextVoucherSeq ?? 3001) + 1,
          nextReceiptSeq: hasReceipt
            ? (prev.settings.nextReceiptSeq ?? 1) + 1
            : prev.settings.nextReceiptSeq,
        },
        auditLogs: appendAuditLog(
          prev,
          'voucher_create',
          `${tx.title} بمبلغ ${tx.amountIQD.toLocaleString('en-US')} د.ع`,
          tx.id
        ),
      }));

      return tx;
    },
    [recordPartyEntry, updateState, activeSeller.name, appendAuditLog]
  );

  // Inventory Product CRUD
  const addProduct = useCallback(
    (product: Omit<ProductItem, 'id'>) => {
      const created: ProductItem = { ...product, id: uid('prod') };
      updateState((prev) => ({
        ...prev,
        products: [created, ...prev.products],
        auditLogs: appendAuditLog(prev, 'stock_update', `إضافة مادة: ${created.name}`, created.id),
      }));
      return created;
    },
    [updateState, appendAuditLog]
  );

  const updateProduct = useCallback(
    (id: string, patch: Partial<Omit<ProductItem, 'id'>>) => {
      updateState((prev) => {
        const target = prev.products.find((item) => item.id === id);
        return {
          ...prev,
          products: prev.products.map((item) => (item.id === id ? { ...item, ...patch } : item)),
          auditLogs: target
            ? appendAuditLog(prev, 'stock_update', `تحديث مادة بالمخزن: ${patch.name || target.name}`, id)
            : prev.auditLogs,
        };
      });
    },
    [updateState, appendAuditLog]
  );

  const deleteProduct = useCallback(
    (id: string) => {
      updateState((prev) => {
        const target = prev.products.find((item) => item.id === id);
        return {
          ...prev,
          products: prev.products.filter((item) => item.id !== id),
          auditLogs: target
            ? appendAuditLog(prev, 'stock_update', `حذف مادة: ${target.name}`, id)
            : prev.auditLogs,
        };
      });
    },
    [updateState, appendAuditLog]
  );

  // Create Sale, Purchase, or Quote Invoice
  const createInvoice = useCallback(
    (input: {
      type: InvoiceType;
      partyId: string | null;
      walkInName?: string;
      date: string;
      dueDate?: string;
      installmentCount?: number;
      installmentIntervalDays?: number;
      items: InvoiceLine[];
      discountIQD: number;
      paidIQD: number;
      currencyDisplay: CurrencyCode;
      carrierName?: string;
      stutaNumber?: string;
      notes?: string;
      updateProductPricesOnPurchase?: boolean;
      saveSpecialPrices?: boolean;
    }): InvoiceRecord => {
      const snapshot = stateRef.current;
      const isQuote = input.type === 'quote';
      const subtotalIQD = input.items.reduce((sum, item) => sum + item.totalIQD, 0);
      const totalIQD = Math.max(0, subtotalIQD - (input.discountIQD || 0));
      const paidIQD = isQuote ? 0 : Math.max(0, Math.min(totalIQD, input.paidIQD || 0));
      const remainingIQD = isQuote ? 0 : Math.max(0, totalIQD - paidIQD);

      const seq = snapshot.settings.nextInvoiceSeq;
      const qSeq = snapshot.settings.nextQuoteSeq ?? 5001;
      const vSeq = snapshot.settings.nextVoucherSeq ?? 3001;
      const rSeq = snapshot.settings.nextReceiptSeq ?? 1;
      const invoiceNumber = isQuote ? `Q-${qSeq}` : `AF-${seq}`;
      const party = input.partyId ? snapshot.parties.find((p) => p.id === input.partyId) : null;
      const partyName = party
        ? party.name
        : input.walkInName?.trim() ||
          (input.type === 'purchase' ? 'مورد نقدي مباشر' : 'زبون نقدي مباشر');

      const invoiceId = uid('inv');
      const date = input.date || todayIsoDate();
      const nowIso = new Date().toISOString();
      const sellerName = activeSeller.name;
      const normalizedItems = input.items.map((line) => ({
        ...line,
        unit: sanitizeUnit(line.unit),
        quantity: Math.max(1, Math.round(line.quantity)),
      }));

      // Build installment schedule if remaining > 0 (never for quotes)
      let installments: InstallmentItem[] | undefined;
      if (!isQuote && remainingIQD > 0) {
        const count = Math.max(1, Math.min(24, input.installmentCount || 1));
        const intervalDays = Math.max(1, input.installmentIntervalDays || 30);
        const firstDue = input.dueDate || addDaysIso(date, intervalDays);

        if (count === 1) {
          installments = [
            {
              id: uid('inst'),
              dueDate: firstDue,
              amountIQD: remainingIQD,
              paidIQD: 0,
              status: 'pending',
            },
          ];
        } else {
          const basePart = Math.floor(remainingIQD / count);
          const remainder = remainingIQD - basePart * count;
          installments = Array.from({ length: count }, (_, idx) => ({
            id: uid('inst'),
            dueDate: addDaysIso(firstDue, idx * intervalDays),
            amountIQD: idx === 0 ? basePart + remainder : basePart,
            paidIQD: 0,
            status: 'pending',
          }));
        }
      }

      const createdInvoice: InvoiceRecord = {
        id: invoiceId,
        invoiceNumber,
        type: input.type,
        partyId: party ? party.id : null,
        partyName,
        date,
        dueDate: isQuote ? undefined : input.dueDate || installments?.[0]?.dueDate,
        items: normalizedItems,
        subtotalIQD,
        discountIQD: input.discountIQD || 0,
        totalIQD,
        paidIQD,
        remainingIQD,
        previousPartyBalanceIQD: isQuote ? 0 : party ? party.balanceIQD : 0,
        installments,
        currencyDisplay: input.currencyDisplay,
        carrierName: input.carrierName?.trim() || undefined,
        stutaNumber: input.stutaNumber?.trim() || undefined,
        dispatchStatus:
          input.type === 'sale' && (input.carrierName?.trim() || input.stutaNumber?.trim())
            ? 'pending_load'
            : undefined,
        notes: input.notes?.trim(),
        createdBy: sellerName,
        createdAt: nowIso,
      };

      updateState((prev) => {
        if (isQuote) {
          return {
            ...prev,
            invoices: [createdInvoice, ...prev.invoices],
            settings: {
              ...prev.settings,
              nextQuoteSeq: (prev.settings.nextQuoteSeq ?? 5001) + 1,
            },
          };
        }

        const qtyDeltaByProduct = new Map<string, number>();
        const purchasePriceByProduct = new Map<string, number>();
        const specialPricePatch: Record<string, number> = {};

        for (const line of normalizedItems) {
          const current = qtyDeltaByProduct.get(line.productId) ?? 0;
          const delta = input.type === 'sale' ? -line.quantity : line.quantity;
          qtyDeltaByProduct.set(line.productId, current + delta);
          if (input.type === 'purchase' && input.updateProductPricesOnPurchase !== false) {
            purchasePriceByProduct.set(line.productId, line.unitPriceIQD);
          }
          if (
            input.saveSpecialPrices &&
            input.type === 'sale' &&
            party &&
            !line.productId.startsWith('adhoc-') &&
            line.unitPriceIQD > 0
          ) {
            specialPricePatch[line.productId] = line.unitPriceIQD;
          }
        }

        const nextProducts = prev.products.map((prod) => {
          const delta = qtyDeltaByProduct.get(prod.id);
          const newCost = purchasePriceByProduct.get(prod.id);
          if (delta === undefined && newCost === undefined) return prod;
          return {
            ...prod,
            stockQty:
              delta !== undefined
                ? Math.max(0, Math.round(prod.stockQty + delta))
                : prod.stockQty,
            costPriceIQD: newCost !== undefined && newCost > 0 ? newCost : prod.costPriceIQD,
          };
        });

        const hasSpecialPatch = Object.keys(specialPricePatch).length > 0;
        const nextParties = party
          ? prev.parties.map((p) =>
              p.id === party.id
                ? {
                    ...p,
                    balanceIQD: p.balanceIQD + remainingIQD,
                    lastActivityAt: date,
                    specialPricesByProduct: hasSpecialPatch
                      ? { ...(p.specialPricesByProduct ?? {}), ...specialPricePatch }
                      : p.specialPricesByProduct,
                  }
                : p
            )
          : prev.parties;

        const addedTx: LedgerTransaction[] = [
          {
            id: uid('tx'),
            kind: input.type === 'sale' ? 'sale_invoice' : 'purchase_invoice',
            partyId: party ? party.id : null,
            partyName,
            amountIQD: totalIQD,
            title:
              input.type === 'sale'
                ? `فاتورة مبيعات #${invoiceNumber}`
                : `فاتورة شراء #${invoiceNumber}`,
            notes: input.notes?.trim(),
            invoiceId,
            date,
            createdBy: sellerName,
            createdAt: nowIso,
          },
        ];

        if (paidIQD > 0) {
          addedTx.unshift({
            id: uid('tx'),
            voucherNumber: `V-${vSeq}`,
            receiptNumber: rSeq,
            previousBalanceIQD: party ? party.balanceIQD + totalIQD : totalIQD,
            remainingBalanceAfterIQD: party
              ? Math.max(0, party.balanceIQD + remainingIQD)
              : remainingIQD,
            kind: input.type === 'sale' ? 'payment_in' : 'payment_out',
            partyId: party ? party.id : null,
            partyName,
            amountIQD: paidIQD,
            title:
              input.type === 'sale'
                ? `سند قبض من فاتورة #${invoiceNumber}`
                : `سند صرف عن فاتورة #${invoiceNumber}`,
            invoiceId,
            appliedInvoices: [{ invoiceId, invoiceNumber, amountIQD: paidIQD }],
            date,
            createdBy: sellerName,
            createdAt: nowIso,
          });
        }

        return {
          ...prev,
          parties: nextParties,
          products: nextProducts,
          invoices: [createdInvoice, ...prev.invoices],
          transactions: [...addedTx, ...prev.transactions],
          settings: {
            ...prev.settings,
            nextInvoiceSeq: prev.settings.nextInvoiceSeq + 1,
            nextVoucherSeq:
              paidIQD > 0 ? (prev.settings.nextVoucherSeq ?? 3001) + 1 : prev.settings.nextVoucherSeq,
            nextReceiptSeq:
              paidIQD > 0 ? (prev.settings.nextReceiptSeq ?? 1) + 1 : prev.settings.nextReceiptSeq,
          },
          auditLogs: appendAuditLog(
            prev,
            'invoice_create',
            `إنشاء ${input.type === 'purchase' ? 'فاتورة شراء' : 'فاتورة مبيعات'} #${invoiceNumber} (${partyName}) بمبلغ ${totalIQD.toLocaleString('en-US')} د.ع`,
            invoiceId
          ),
        };
      });

      return createdInvoice;
    },
    [updateState, activeSeller.name, appendAuditLog]
  );

  // Create Full or Partial Sales Return (automatically corrects stock, customer balance, and cashbox!)
  const createSalesReturn = useCallback(
    (input: {
      originalInvoiceId: string;
      items: ReturnLine[];
      refundMethod: 'cash' | 'credit_balance';
      date: string;
      notes?: string;
    }): SalesReturnRecord | null => {
      const snapshot = stateRef.current;
      const origInvoice = snapshot.invoices.find((inv) => inv.id === input.originalInvoiceId);
      if (!origInvoice || origInvoice.type !== 'sale') return null;

      const validItems = input.items
        .map((line) => ({
          ...line,
          unit: sanitizeUnit(line.unit),
          quantity: Math.max(0, Math.round(line.quantity)),
        }))
        .filter((line) => line.quantity >= 1);
      if (validItems.length === 0) return null;

      const totalRefundIQD = validItems.reduce((sum, item) => sum + item.totalIQD, 0);
      const returnSeq = snapshot.settings.nextReturnSeq ?? 2001;
      const vSeq = snapshot.settings.nextVoucherSeq ?? 3001;
      const rSeq = snapshot.settings.nextReceiptSeq ?? 1;
      const returnNumber = `RET-${returnSeq}`;
      const returnId = uid('ret');
      const date = input.date || todayIsoDate();
      const nowIso = new Date().toISOString();
      const sellerName = activeSeller.name;

      // Credit balance only applies if invoice has a linked party; walk-ins default to cash refund
      const effectiveMethod: 'cash' | 'credit_balance' =
        origInvoice.partyId && input.refundMethod === 'credit_balance' ? 'credit_balance' : 'cash';

      const createdReturn: SalesReturnRecord = {
        id: returnId,
        returnNumber,
        originalInvoiceId: origInvoice.id,
        originalInvoiceNumber: origInvoice.invoiceNumber,
        partyId: origInvoice.partyId,
        partyName: origInvoice.partyName,
        date,
        items: validItems,
        totalRefundIQD,
        refundMethod: effectiveMethod,
        notes: input.notes?.trim(),
        createdBy: sellerName,
        createdAt: nowIso,
      };

      updateState((prev) => {
        // 1. Add returned quantities back to inventory
        const qtyToAdd = new Map<string, number>();
        for (const line of validItems) {
          qtyToAdd.set(line.productId, (qtyToAdd.get(line.productId) ?? 0) + line.quantity);
        }

        const nextProducts = prev.products.map((prod) => {
          const add = qtyToAdd.get(prod.id);
          if (!add) return prod;
          return {
            ...prod,
            stockQty: Math.max(0, Math.round(prod.stockQty + add)),
          };
        });

        // 2. If credited to customer account, reduce their debt balance and reduce invoice remaining if applicable
        const nextParties =
          origInvoice.partyId && effectiveMethod === 'credit_balance'
            ? prev.parties.map((p) =>
                p.id === origInvoice.partyId
                  ? {
                      ...p,
                      balanceIQD: p.balanceIQD - totalRefundIQD,
                      lastActivityAt: date,
                    }
                  : p
              )
            : prev.parties;

        const nextInvoices =
          effectiveMethod === 'credit_balance'
            ? prev.invoices.map((inv) => {
                if (inv.id !== origInvoice.id) return inv;
                const nextRemaining = Math.max(0, inv.remainingIQD - totalRefundIQD);
                return {
                  ...inv,
                  remainingIQD: nextRemaining,
                };
              })
            : prev.invoices;

        // 3. Record ledger & cashbox entries
        const addedTxs: LedgerTransaction[] = [
          {
            id: uid('tx'),
            kind: 'sale_return',
            partyId: origInvoice.partyId,
            partyName: origInvoice.partyName,
            amountIQD: totalRefundIQD,
            title: `إرجاع مبيعات #${returnNumber} (فاتورة #${origInvoice.invoiceNumber})`,
            notes: input.notes?.trim(),
            invoiceId: origInvoice.id,
            returnId,
            date,
            createdBy: sellerName,
            createdAt: nowIso,
          },
        ];

        // If cash refunded from cashbox, record cash outflow voucher
        if (effectiveMethod === 'cash') {
          addedTxs.unshift({
            id: uid('tx'),
            voucherNumber: `V-${vSeq}`,
            receiptNumber: rSeq,
            kind: 'payment_out',
            partyId: origInvoice.partyId,
            partyName: origInvoice.partyName,
            amountIQD: totalRefundIQD,
            title: `سند صرف رد نقدي لمرتجع #${returnNumber}`,
            notes: `عن فاتورة #${origInvoice.invoiceNumber}`,
            invoiceId: origInvoice.id,
            returnId,
            date,
            createdBy: sellerName,
            createdAt: nowIso,
          });
        }

        return {
          ...prev,
          products: nextProducts,
          parties: nextParties,
          invoices: nextInvoices,
          returns: [createdReturn, ...prev.returns],
          transactions: [...addedTxs, ...prev.transactions],
          settings: {
            ...prev.settings,
            nextReturnSeq: returnSeq + 1,
            nextVoucherSeq: effectiveMethod === 'cash' ? vSeq + 1 : prev.settings.nextVoucherSeq,
            nextReceiptSeq:
              effectiveMethod === 'cash' ? rSeq + 1 : prev.settings.nextReceiptSeq,
          },
          auditLogs: appendAuditLog(
            prev,
            'return_create',
            `مرتجع مبيعات #${returnNumber} عن فاتورة #${origInvoice.invoiceNumber} (${origInvoice.partyName})`,
            returnId
          ),
        };
      });

      return createdReturn;
    },
    [updateState, activeSeller.name, appendAuditLog]
  );

  // Pay an installment or remaining invoice balance directly
  const payInvoiceInstallment = useCallback(
    (input: {
      invoiceId: string;
      installmentId?: string;
      amountIQD: number;
      date?: string;
    }): LedgerTransaction | null => {
      if (input.amountIQD <= 0) return null;
      const snapshot = stateRef.current;
      const invoice = snapshot.invoices.find((inv) => inv.id === input.invoiceId);
      if (!invoice || invoice.remainingIQD <= 0) return null;

      const payAmount = Math.min(invoice.remainingIQD, Math.round(input.amountIQD));
      const txDate = input.date || todayIsoDate();
      const nowIso = new Date().toISOString();
      const vSeq = snapshot.settings.nextVoucherSeq ?? 3001;
      const rSeq = snapshot.settings.nextReceiptSeq ?? 1;

      const invoiceParty = invoice.partyId
        ? snapshot.parties.find((p) => p.id === invoice.partyId) ?? null
        : null;

      const tx: LedgerTransaction = {
        id: uid('tx'),
        voucherNumber: `V-${vSeq}`,
        receiptNumber: rSeq,
        previousBalanceIQD: invoiceParty ? invoiceParty.balanceIQD : invoice.remainingIQD,
        remainingBalanceAfterIQD: invoiceParty
          ? Math.max(0, invoiceParty.balanceIQD - payAmount)
          : Math.max(0, invoice.remainingIQD - payAmount),
        kind: invoice.type === 'sale' ? 'payment_in' : 'payment_out',
        partyId: invoice.partyId,
        partyName: invoice.partyName,
        amountIQD: payAmount,
        title:
          invoice.type === 'sale'
            ? `سند قبض دفعة من فاتورة #${invoice.invoiceNumber}`
            : `سند صرف لمورد عن فاتورة #${invoice.invoiceNumber}`,
        invoiceId: invoice.id,
        appliedInvoices: [
          {
            invoiceId: invoice.id,
            invoiceNumber: invoice.invoiceNumber,
            amountIQD: payAmount,
          },
        ],
        date: txDate,
        createdBy: activeSeller.name,
        createdAt: nowIso,
      };

      updateState((prev) => {
        const nextInvoices = prev.invoices.map((inv) => {
          if (inv.id !== invoice.id) return inv;
          const nextPaid = inv.paidIQD + payAmount;
          const nextRemaining = Math.max(0, inv.totalIQD - nextPaid);
          const nextInstallments = applyPaymentToInstallments(
            inv.installments,
            payAmount,
            txDate,
            input.installmentId
          );

          return {
            ...inv,
            paidIQD: nextPaid,
            remainingIQD: nextRemaining,
            installments: nextInstallments,
          };
        });

        const nextParties = invoice.partyId
          ? prev.parties.map((p) =>
              p.id === invoice.partyId
                ? {
                    ...p,
                    balanceIQD: p.balanceIQD - payAmount,
                    lastActivityAt: txDate,
                  }
                : p
            )
          : prev.parties;

        return {
          ...prev,
          parties: nextParties,
          invoices: nextInvoices,
          transactions: [tx, ...prev.transactions],
          settings: {
            ...prev.settings,
            nextVoucherSeq: (prev.settings.nextVoucherSeq ?? 3001) + 1,
            nextReceiptSeq: (prev.settings.nextReceiptSeq ?? 1) + 1,
          },
          auditLogs: appendAuditLog(
            prev,
            'voucher_create',
            `تحصيل قسط/دفعة عن فاتورة #${invoice.invoiceNumber} (${invoice.partyName}) بمبلغ ${payAmount.toLocaleString('en-US')} د.ع`,
            tx.id
          ),
        };
      });

      return tx;
    },
    [updateState, activeSeller.name, appendAuditLog]
  );

  // Update dispatch & delivery tracking status on an invoice
  const updateInvoiceDispatch = useCallback(
    (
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
    ) => {
      updateState((prev) => {
        const target = prev.invoices.find((inv) => inv.id === invoiceId);
        if (!target) return prev;
        return {
          ...prev,
          invoices: prev.invoices.map((inv) =>
            inv.id === invoiceId ? { ...inv, ...patch } : inv
          ),
          auditLogs: appendAuditLog(
            prev,
            'dispatch_update',
            `تحديث حالة التوصيل للفاتورة #${target.invoiceNumber} (${target.partyName})`,
            invoiceId
          ),
        };
      });
    },
    [updateState, appendAuditLog]
  );

  // Cancel / Delete Invoice safely (reverses stock, party balance, and linked transactions; quotes have no financial effect)
  const deleteInvoice = useCallback(
    (invoiceId: string) => {
      updateState((prev) => {
        const target = prev.invoices.find((inv) => inv.id === invoiceId);
        if (!target) return prev;

        if (target.type === 'quote') {
          return {
            ...prev,
            invoices: prev.invoices.filter((inv) => inv.id !== invoiceId),
          };
        }

        const qtyReverse = new Map<string, number>();
        for (const line of target.items) {
          const current = qtyReverse.get(line.productId) ?? 0;
          const delta = target.type === 'sale' ? line.quantity : -line.quantity;
          qtyReverse.set(line.productId, current + delta);
        }

        const nextProducts = prev.products.map((prod) => {
          const delta = qtyReverse.get(prod.id);
          if (delta === undefined) return prod;
          return {
            ...prod,
            stockQty: Math.max(0, Math.round(prod.stockQty + delta)),
          };
        });

        const nextParties = target.partyId
          ? prev.parties.map((p) =>
              p.id === target.partyId
                ? {
                    ...p,
                    balanceIQD: p.balanceIQD - target.remainingIQD,
                  }
                : p
            )
          : prev.parties;

        return {
          ...prev,
          products: nextProducts,
          parties: nextParties,
          invoices: prev.invoices.filter((inv) => inv.id !== invoiceId),
          transactions: prev.transactions.filter((tx) => tx.invoiceId !== invoiceId),
          auditLogs: appendAuditLog(
            prev,
            'invoice_delete',
            `حذف فاتورة #${target.invoiceNumber} (${target.partyName})`,
            invoiceId
          ),
        };
      });
    },
    [updateState, appendAuditLog]
  );

  // Edit existing invoice or quote
  const updateInvoice = useCallback(
    (
      invoiceId: string,
      input: {
        type: InvoiceType;
        partyId: string | null;
        walkInName?: string;
        date: string;
        dueDate?: string;
        installmentCount?: number;
        installmentIntervalDays?: number;
        items: InvoiceLine[];
        discountIQD: number;
        paidIQD: number;
        currencyDisplay: CurrencyCode;
        carrierName?: string;
        stutaNumber?: string;
        notes?: string;
        updateProductPricesOnPurchase?: boolean;
        saveSpecialPrices?: boolean;
      }
    ): InvoiceRecord | null => {
      const snapshot = stateRef.current;
      const oldInv = snapshot.invoices.find((inv) => inv.id === invoiceId);
      if (!oldInv) return null;

      const isNewQuote = input.type === 'quote';
      const wasQuote = oldInv.type === 'quote';
      const subtotalIQD = input.items.reduce((sum, item) => sum + item.totalIQD, 0);
      const totalIQD = Math.max(0, subtotalIQD - (input.discountIQD || 0));
      const paidIQD = isNewQuote ? 0 : Math.max(0, Math.min(totalIQD, input.paidIQD || 0));
      const remainingIQD = isNewQuote ? 0 : Math.max(0, totalIQD - paidIQD);

      const party = input.partyId ? snapshot.parties.find((p) => p.id === input.partyId) : null;
      const partyName = party
        ? party.name
        : input.walkInName?.trim() ||
          (input.type === 'purchase' ? 'مورد نقدي مباشر' : 'زبون نقدي مباشر');
      const date = input.date || todayIsoDate();
      const nowIso = new Date().toISOString();
      const sellerName = activeSeller.name;
      const vSeq = snapshot.settings.nextVoucherSeq ?? 3001;
      const rSeq = snapshot.settings.nextReceiptSeq ?? 1;
      const normalizedItems = input.items.map((line) => ({
        ...line,
        unit: sanitizeUnit(line.unit),
        quantity: Math.max(1, Math.round(line.quantity)),
      }));

      let installments: InstallmentItem[] | undefined;
      if (!isNewQuote && remainingIQD > 0) {
        const count = Math.max(1, Math.min(24, input.installmentCount || 1));
        const intervalDays = Math.max(1, input.installmentIntervalDays || 30);
        const firstDue = input.dueDate || addDaysIso(date, intervalDays);

        if (count === 1) {
          installments = [
            {
              id: uid('inst'),
              dueDate: firstDue,
              amountIQD: remainingIQD,
              paidIQD: 0,
              status: 'pending',
            },
          ];
        } else {
          const basePart = Math.floor(remainingIQD / count);
          const remainder = remainingIQD - basePart * count;
          installments = Array.from({ length: count }, (_, idx) => ({
            id: uid('inst'),
            dueDate: addDaysIso(firstDue, idx * intervalDays),
            amountIQD: idx === 0 ? basePart + remainder : basePart,
            paidIQD: 0,
            status: 'pending',
          }));
        }
      }

      const basePartyBalance = isNewQuote
        ? 0
        : party
          ? party.balanceIQD - (!wasQuote && oldInv.partyId === party.id ? oldInv.remainingIQD : 0)
          : 0;

      const updatedInvoice: InvoiceRecord = {
        ...oldInv,
        type: input.type,
        partyId: party ? party.id : null,
        partyName,
        date,
        dueDate: isNewQuote ? undefined : input.dueDate || installments?.[0]?.dueDate,
        items: normalizedItems,
        subtotalIQD,
        discountIQD: input.discountIQD || 0,
        totalIQD,
        paidIQD,
        remainingIQD,
        previousPartyBalanceIQD: basePartyBalance,
        installments,
        currencyDisplay: input.currencyDisplay,
        carrierName: input.carrierName?.trim() || undefined,
        stutaNumber: input.stutaNumber?.trim() || undefined,
        notes: input.notes?.trim(),
        isEdited: true,
      };

      updateState((prev) => {
        // 1. Reverse old stock (if not quote) and apply new stock (if not quote)
        const stockDelta = new Map<string, number>();
        if (!wasQuote) {
          for (const line of oldInv.items) {
            const rev = oldInv.type === 'sale' ? line.quantity : -line.quantity;
            stockDelta.set(line.productId, (stockDelta.get(line.productId) ?? 0) + rev);
          }
        }
        const purchasePriceByProduct = new Map<string, number>();
        const specialPricePatch: Record<string, number> = {};
        if (!isNewQuote) {
          for (const line of normalizedItems) {
            const delta = input.type === 'sale' ? -line.quantity : line.quantity;
            stockDelta.set(line.productId, (stockDelta.get(line.productId) ?? 0) + delta);
            if (input.type === 'purchase' && input.updateProductPricesOnPurchase !== false) {
              purchasePriceByProduct.set(line.productId, line.unitPriceIQD);
            }
            if (
              input.saveSpecialPrices &&
              input.type === 'sale' &&
              party &&
              !line.productId.startsWith('adhoc-') &&
              line.unitPriceIQD > 0
            ) {
              specialPricePatch[line.productId] = line.unitPriceIQD;
            }
          }
        }

        const nextProducts = prev.products.map((prod) => {
          const delta = stockDelta.get(prod.id);
          const newCost = purchasePriceByProduct.get(prod.id);
          if (delta === undefined && newCost === undefined) return prod;
          return {
            ...prod,
            stockQty:
              delta !== undefined
                ? Math.max(0, Math.round(prod.stockQty + delta))
                : prod.stockQty,
            costPriceIQD: newCost !== undefined && newCost > 0 ? newCost : prod.costPriceIQD,
          };
        });

        const hasSpecialPatch = Object.keys(specialPricePatch).length > 0;
        // 2. Reverse old party balance (if not quote) and apply new party balance (if not quote)
        const nextParties = prev.parties.map((p) => {
          let bal = p.balanceIQD;
          let changed = false;
          if (!wasQuote && oldInv.partyId === p.id) {
            bal -= oldInv.remainingIQD;
            changed = true;
          }
          if (!isNewQuote && party && party.id === p.id) {
            bal += remainingIQD;
            changed = true;
          }
          const applySpecial = hasSpecialPatch && party && party.id === p.id;
          return changed || applySpecial
            ? {
                ...p,
                balanceIQD: bal,
                lastActivityAt: date,
                specialPricesByProduct: applySpecial
                  ? { ...(p.specialPricesByProduct ?? {}), ...specialPricePatch }
                  : p.specialPricesByProduct,
              }
            : p;
        });

        // 3. Replace linked transactions
        const filteredTx = prev.transactions.filter((tx) => tx.invoiceId !== invoiceId);
        const addedTx: LedgerTransaction[] = [];

        if (!isNewQuote) {
          addedTx.push({
            id: uid('tx'),
            kind: input.type === 'sale' ? 'sale_invoice' : 'purchase_invoice',
            partyId: party ? party.id : null,
            partyName,
            amountIQD: totalIQD,
            title:
              input.type === 'sale'
                ? `فاتورة مبيعات #${oldInv.invoiceNumber} (معدّلة)`
                : `فاتورة شراء #${oldInv.invoiceNumber} (معدّلة)`,
            notes: input.notes?.trim(),
            invoiceId,
            date,
            createdBy: sellerName,
            createdAt: nowIso,
          });

          if (paidIQD > 0) {
            addedTx.unshift({
              id: uid('tx'),
              voucherNumber: `V-${vSeq}`,
              receiptNumber: rSeq,
              kind: input.type === 'sale' ? 'payment_in' : 'payment_out',
              partyId: party ? party.id : null,
              partyName,
              amountIQD: paidIQD,
              title:
                input.type === 'sale'
                  ? `سند قبض من فاتورة #${oldInv.invoiceNumber}`
                  : `سند صرف عن فاتورة #${oldInv.invoiceNumber}`,
              invoiceId,
              appliedInvoices: [
                {
                  invoiceId,
                  invoiceNumber: oldInv.invoiceNumber,
                  amountIQD: paidIQD,
                },
              ],
              date,
              createdBy: sellerName,
              createdAt: nowIso,
            });
          }
        }

        return {
          ...prev,
          parties: nextParties,
          products: nextProducts,
          invoices: prev.invoices.map((inv) => (inv.id === invoiceId ? updatedInvoice : inv)),
          transactions: [...addedTx, ...filteredTx],
          settings: {
            ...prev.settings,
            nextVoucherSeq:
              !isNewQuote && paidIQD > 0
                ? (prev.settings.nextVoucherSeq ?? 3001) + 1
                : prev.settings.nextVoucherSeq,
            nextReceiptSeq:
              !isNewQuote && paidIQD > 0
                ? (prev.settings.nextReceiptSeq ?? 1) + 1
                : prev.settings.nextReceiptSeq,
          },
          auditLogs: appendAuditLog(
            prev,
            'invoice_update',
            `تعديل فاتورة #${oldInv.invoiceNumber} (${partyName})`,
            invoiceId
          ),
        };
      });

      return updatedInvoice;
    },
    [updateState, activeSeller.name, appendAuditLog]
  );

  // Convert a quotation into an active sale invoice
  const convertQuoteToSale = useCallback(
    (quoteId: string, paidIQD?: number): InvoiceRecord | null => {
      const snapshot = stateRef.current;
      const quote = snapshot.invoices.find((inv) => inv.id === quoteId && inv.type === 'quote');
      if (!quote) return null;

      const notePrefix = `محوّل من عرض سعر #${quote.invoiceNumber}`;
      const createdSale = createInvoice({
        type: 'sale',
        partyId: quote.partyId,
        walkInName: quote.partyName,
        date: todayIsoDate(),
        items: quote.items,
        discountIQD: quote.discountIQD,
        paidIQD: paidIQD !== undefined ? paidIQD : quote.totalIQD,
        currencyDisplay: quote.currencyDisplay,
        carrierName: quote.carrierName,
        stutaNumber: quote.stutaNumber,
        notes: quote.notes ? `${quote.notes} (${notePrefix})` : notePrefix,
      });

      updateState((prev) => ({
        ...prev,
        invoices: prev.invoices.map((inv) =>
          inv.id === quoteId
            ? {
                ...inv,
                convertedInvoiceId: createdSale.id,
                convertedInvoiceNumber: createdSale.invoiceNumber,
              }
            : inv
        ),
      }));

      return createdSale;
    },
    [createInvoice, updateState]
  );

  // Record Operational Expense
  const addExpense = useCallback(
    (input: { title: string; amountIQD: number; date: string; notes?: string }) => {
      if (input.amountIQD <= 0) return;
      const vSeq = stateRef.current.settings.nextVoucherSeq ?? 3001;
      updateState((prev) => ({
        ...prev,
        transactions: [
          {
            id: uid('tx'),
            voucherNumber: `V-${vSeq}`,
            kind: 'expense' as LedgerEntryKind,
            partyId: null,
            partyName: 'مصاريف تشغيلية',
            amountIQD: input.amountIQD,
            title: input.title.trim(),
            notes: input.notes?.trim(),
            date: input.date || todayIsoDate(),
            createdBy: activeSeller.name,
            createdAt: new Date().toISOString(),
          },
          ...prev.transactions,
        ],
        settings: {
          ...prev.settings,
          nextVoucherSeq: (prev.settings.nextVoucherSeq ?? 3001) + 1,
        },
      }));
    },
    [updateState, activeSeller.name]
  );

  const deleteTransaction = useCallback(
    (txId: string) => {
      updateState((prev) => {
        const tx = prev.transactions.find((t) => t.id === txId);
        if (!tx) return prev;

        const linkedAdjustments = prev.transactions.filter(
          (t) => t.linkedVoucherTxId === txId
        );
        const idsToRemove = new Set<string>([txId, ...linkedAdjustments.map((t) => t.id)]);

        let nextParties = prev.parties;
        const deltaByParty = new Map<string, number>();

        if (tx.partyId && (!tx.invoiceId || tx.appliedInvoices?.length) && !tx.returnId) {
          const reverseDelta = tx.kind === 'debt_add' ? -tx.amountIQD : tx.amountIQD;
          deltaByParty.set(tx.partyId, (deltaByParty.get(tx.partyId) ?? 0) + reverseDelta);
        }
        for (const adj of linkedAdjustments) {
          if (adj.partyId) {
            const adjReverse = adj.kind === 'debt_add' ? -adj.amountIQD : adj.amountIQD;
            deltaByParty.set(adj.partyId, (deltaByParty.get(adj.partyId) ?? 0) + adjReverse);
          }
        }

        if (deltaByParty.size > 0) {
          nextParties = prev.parties.map((p) => {
            const d = deltaByParty.get(p.id);
            return d ? { ...p, balanceIQD: p.balanceIQD + d } : p;
          });
        }

        let nextInvoices = prev.invoices;
        if (tx.appliedInvoices && tx.appliedInvoices.length > 0 && !tx.returnId) {
          const reversalByInvoice = new Map<string, number>();
          for (const app of tx.appliedInvoices) {
            reversalByInvoice.set(
              app.invoiceId,
              (reversalByInvoice.get(app.invoiceId) ?? 0) + app.amountIQD
            );
          }

          nextInvoices = prev.invoices.map((inv) => {
            const revAmt = reversalByInvoice.get(inv.id);
            if (!revAmt) return inv;
            const nextPaid = Math.max(0, inv.paidIQD - revAmt);
            const nextRemaining = Math.min(inv.totalIQD, inv.remainingIQD + revAmt);
            return {
              ...inv,
              paidIQD: nextPaid,
              remainingIQD: nextRemaining,
              installments: reversePaymentFromInstallments(inv.installments, revAmt),
            };
          });
        }

        return {
          ...prev,
          parties: nextParties,
          invoices: nextInvoices,
          transactions: prev.transactions.filter((t) => !idsToRemove.has(t.id)),
        };
      });
    },
    [updateState]
  );

  // Settings & Sellers management
  const updateSettings = useCallback(
    (patch: Partial<BusinessSettings>) => {
      if (patch.darkMode !== undefined) {
        try {
          window.localStorage.setItem('alfuraidawi_user_theme_choice_v1', '1');
        } catch {
          // ignore
        }
      }
      updateState((prev) => ({
        ...prev,
        settings: { ...prev.settings, ...patch },
      }));
    },
    [updateState]
  );

  const addSeller = useCallback(
    (seller: Omit<SellerAccount, 'id'>) => {
      const created: SellerAccount = { ...seller, id: uid('seller') };
      updateState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          sellers: [...prev.settings.sellers, created],
        },
        auditLogs: appendAuditLog(
          prev,
          'staff_update',
          `إضافة حساب بائع/موظف: ${created.name} (${created.roleTitle})`,
          created.id
        ),
      }));
      return created;
    },
    [updateState, appendAuditLog]
  );

  const updateSeller = useCallback(
    (id: string, patch: Partial<Omit<SellerAccount, 'id'>>) => {
      updateState((prev) => {
        const target = prev.settings.sellers.find((s) => s.id === id);
        return {
          ...prev,
          settings: {
            ...prev.settings,
            sellers: prev.settings.sellers.map((s) => (s.id === id ? { ...s, ...patch } : s)),
          },
          auditLogs: target
            ? appendAuditLog(
                prev,
                'staff_update',
                `تعديل صلاحيات/حالة الموظف: ${target.name}`,
                id
              )
            : prev.auditLogs,
        };
      });
    },
    [updateState, appendAuditLog]
  );

  const importState = useCallback(
    (imported: LedgerState) => {
      updateState(() => normalizeLedgerState(imported));
    },
    [updateState]
  );

  const resetToEmpty = useCallback(() => {
    updateState(() => createEmptyLedgerState());
  }, [updateState]);

  // Derived Business KPIs (net of sales returns!)
  const metrics = useMemo(() => {
    const customers = state.parties.filter((p) => p.role === 'customer');
    const suppliers = state.parties.filter((p) => p.role === 'supplier');

    const totalReceivablesIQD = customers.reduce(
      (sum, c) => sum + (c.balanceIQD > 0 ? c.balanceIQD : 0),
      0
    );
    const totalPayablesIQD = suppliers.reduce(
      (sum, s) => sum + (s.balanceIQD > 0 ? s.balanceIQD : 0),
      0
    );

    const salesInvoices = state.invoices.filter((inv) => inv.type === 'sale');
    const purchaseInvoices = state.invoices.filter((inv) => inv.type === 'purchase');

    const grossSalesIQD = salesInvoices.reduce((sum, inv) => sum + inv.totalIQD, 0);
    const totalReturnsIQD = state.returns.reduce((sum, ret) => sum + ret.totalRefundIQD, 0);
    const totalSalesIQD = Math.max(0, grossSalesIQD - totalReturnsIQD);
    const totalPurchasesIQD = purchaseInvoices.reduce((sum, inv) => sum + inv.totalIQD, 0);

    const grossProfitFromInvoicesIQD = salesInvoices.reduce((sum, inv) => {
      const itemsProfit = inv.items.reduce(
        (acc, line) => acc + (line.unitPriceIQD - line.costPriceIQD) * line.quantity,
        0
      );
      return sum + itemsProfit - inv.discountIQD;
    }, 0);

    const returnedProfitIQD = state.returns.reduce((sum, ret) => {
      return (
        sum +
        ret.items.reduce(
          (acc, line) => acc + (line.unitPriceIQD - line.costPriceIQD) * line.quantity,
          0
        )
      );
    }, 0);

    const totalCashInIQD = state.transactions
      .filter((t) => t.kind === 'payment_in')
      .reduce((sum, t) => sum + t.amountIQD, 0);

    const totalCashOutIQD = state.transactions
      .filter((t) => t.kind === 'payment_out')
      .reduce((sum, t) => sum + t.amountIQD, 0);

    const totalExpensesIQD = state.transactions
      .filter((t) => t.kind === 'expense')
      .reduce((sum, t) => sum + t.amountIQD, 0);

    const cashboxBalanceIQD = totalCashInIQD - totalCashOutIQD - totalExpensesIQD;
    const netProfitIQD = grossProfitFromInvoicesIQD - returnedProfitIQD - totalExpensesIQD;

    const lowStockProducts = state.products.filter(
      (p) => p.isActive !== false && p.stockQty <= p.minStockAlert
    );
    const inventoryValueCostIQD = state.products.reduce(
      (sum, p) => sum + p.stockQty * p.costPriceIQD,
      0
    );

    const today = todayIsoDate();
    const soonThreshold = addDaysIso(today, 3);
    const todaySalesIQD =
      salesInvoices.filter((i) => i.date === today).reduce((s, i) => s + i.totalIQD, 0) -
      state.returns.filter((r) => r.date === today).reduce((s, r) => s + r.totalRefundIQD, 0);

    const overdueInstallmentsCount = state.invoices.reduce((count, inv) => {
      if (!inv.installments || inv.remainingIQD <= 0) return count;
      return (
        count +
        inv.installments.filter((inst) => inst.status !== 'paid' && inst.dueDate <= today).length
      );
    }, 0);

    const upcomingInstallmentsCount = state.invoices.reduce((count, inv) => {
      if (!inv.installments || inv.remainingIQD <= 0) return count;
      return (
        count +
        inv.installments.filter((inst) => inst.status !== 'paid' && inst.dueDate <= soonThreshold).length
      );
    }, 0);

    const creditLimitAlertsCount = customers.filter(
      (c) => (c.creditLimitIQD ?? 0) > 0 && c.balanceIQD >= (c.creditLimitIQD ?? 0) * 0.85
    ).length;

    const activeDispatchCount = salesInvoices.filter((inv) => {
      const hasInfo = Boolean(inv.dispatchStatus || inv.carrierName || inv.stutaNumber);
      return hasInfo && inv.dispatchStatus !== 'delivered';
    }).length;

    const totalAlertsCount =
      upcomingInstallmentsCount + creditLimitAlertsCount + lowStockProducts.length;

    return {
      totalReceivablesIQD,
      totalPayablesIQD,
      totalSalesIQD,
      totalReturnsIQD,
      todaySalesIQD,
      totalPurchasesIQD,
      grossProfitFromInvoicesIQD: grossProfitFromInvoicesIQD - returnedProfitIQD,
      netProfitIQD,
      totalCashInIQD,
      totalCashOutIQD,
      totalExpensesIQD,
      cashboxBalanceIQD,
      lowStockCount: lowStockProducts.length,
      overdueInstallmentsCount,
      upcomingInstallmentsCount,
      creditLimitAlertsCount,
      activeDispatchCount,
      totalAlertsCount,
      inventoryValueCostIQD,
      customersCount: customers.length,
      suppliersCount: suppliers.length,
      indebtedCustomersCount: customers.filter((c) => c.balanceIQD > 0).length,
    };
  }, [state]);

  return {
    state,
    activeSeller,
    isStaffSession,
    lastSyncedAt,
    metrics,
    isLoading,
    isSaving,
    errorMsg,
    addParty,
    updateParty,
    deleteParty,
    recordPartyEntry,
    createGeneralVoucher,
    addProduct,
    updateProduct,
    deleteProduct,
    createInvoice,
    convertQuoteToSale,
    createSalesReturn,
    payInvoiceInstallment,
    updateInvoice,
    updateInvoiceDispatch,
    deleteInvoice,
    addExpense,
    deleteTransaction,
    updateSettings,
    addSeller,
    updateSeller,
    importState,
    resetToEmpty,
    cloudSessionToken,
    cloudSessionActive,
    setCloudSessionToken,
    setCloudSessionActive,
    completeCloudSignIn,
    completeCloudSignOut,
  };
}
