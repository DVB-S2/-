import { Component, type ReactNode, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart2,
  CheckCircle2,
  Moon,
  Plus,
  Settings,
  Sun,
  Truck,
  X,
} from 'lucide-react';
import { AlertsCenterView } from './components/AlertsCenterView';
import { CustomerPortalView } from './components/CustomerPortalView';
import { DashboardView, type HomeShortcutTarget } from './components/DashboardView';
import { DebtsLedgerView } from './components/DebtsLedgerView';
import { DispatchOrdersView } from './components/DispatchOrdersView';
import { DownloadCenterView } from './components/DownloadCenterView';
import { InventoryView } from './components/InventoryView';
import { InvoicesPosView } from './components/InvoicesPosView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ReportsView } from './components/ReportsView';
import { SalesReturnsView } from './components/SalesReturnsView';
import { SettingsView, type SettingsSection } from './components/SettingsView';
import { VouchersView } from './components/VouchersView';
import { useLedgerStore } from './hooks/useLedgerStore';
import type {
  CurrencyCode,
  DeliveryNotificationItem,
  InvoiceType,
  PublicDriverTask,
} from './types/ledger';
import { todayIsoDate } from './utils/formatters';
import {
  getCloudAuthHeaders,
  getOrCreateOwnerWorkspaceKey,
  playDeliveryAlertTone,
} from './utils/workspaceIdentity';

type ActiveTab =
  | 'home'
  | 'invoices'
  | 'customers'
  | 'inventory'
  | 'vouchers'
  | 'returns'
  | 'dispatch'
  | 'alerts'
  | 'reports'
  | 'settings';

const TAB_TITLES: Record<ActiveTab, string> = {
  home: 'الرئيسية',
  invoices: 'الفواتير',
  customers: 'العملاء والديون',
  inventory: 'المخزن',
  vouchers: 'السندات',
  returns: 'إرجاع بيع',
  dispatch: 'أوامر التحميل والستوتة',
  alerts: 'مركز التنبيهات والمتابعة',
  reports: 'التقارير والأرباح',
  settings: 'الإعدادات',
};

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen flex items-center justify-center bg-[#F6F4FA] dark:bg-[#050408] p-6"
        >
          <div className="max-w-sm w-full bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#29213D] rounded-[24px] p-6 text-center space-y-4 shadow-[0_12px_40px_rgba(5,4,8,0.45)]">
            <h2 className="text-lg font-extrabold text-[#0C0A14] dark:text-[#F7F5FB]">
              حدث خطأ غير متوقع في العرض
            </h2>
            <p className="text-xs text-[#594F73] dark:text-[#A699C2]">
              بياناتك محفوظة بأمان. اضغط أدناه لإعادة تنشيط الشاشة.
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false });
                window.location.reload();
              }}
              className="w-full py-3 rounded-2xl bg-[#D4AF37] hover:bg-[#E6C453] text-[#050408] font-extrabold text-sm cursor-pointer transition-colors"
            >
              إعادة تحميل التطبيق
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  if (typeof window !== 'undefined') {
    const pathname = window.location.pathname;
    const params = new URLSearchParams(window.location.search);
    const portalToken = params.get('portal')?.trim() || null;

    if (portalToken) {
      return (
        <AppErrorBoundary>
          <CustomerPortalView token={portalToken} />
        </AppErrorBoundary>
      );
    }

    if (pathname === '/download' || pathname === '/download/') {
      return (
        <AppErrorBoundary>
          <DownloadCenterView
            onBackToSales={() => {
              window.location.assign('/');
            }}
          />
        </AppErrorBoundary>
      );
    }
  }

  return (
    <AppErrorBoundary>
      <AppContent />
    </AppErrorBoundary>
  );
}

function AppContent() {
  const {
    state,
    activeSeller,
    isStaffSession,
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
  } = useLedgerStore();

  const [activeTab, setActiveTab] = useState<ActiveTab>('home');
  const [settingsInitialSection, setSettingsInitialSection] = useState<SettingsSection>('menu');
  const currency: CurrencyCode = 'IQD';

  const workspaceKey = useMemo(() => getOrCreateOwnerWorkspaceKey(), []);
  const effectiveOwnerKey =
    cloudSessionActive && state.settings.cloudAccount?.id
      ? state.settings.cloudAccount.id
      : workspaceKey;
  const [deliveryNotifications, setDeliveryNotifications] = useState<DeliveryNotificationItem[]>([]);
  const [liveArrivalBanner, setLiveArrivalBanner] = useState<DeliveryNotificationItem | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!cloudSessionActive || !state.settings.cloudAccount?.id) {
      setDeliveryNotifications([]);
      return;
    }
    let active = true;

    const loadInitialNotifications = async () => {
      try {
        const res = await fetch(
          `/api/driver/notifications?workspaceKey=${encodeURIComponent(effectiveOwnerKey)}`,
          {
            credentials: 'include',
            headers: getCloudAuthHeaders(),
            cache: 'no-store',
          }
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          ok?: boolean;
          notifications?: DeliveryNotificationItem[];
        };
        if (active && data.ok && Array.isArray(data.notifications)) {
          setDeliveryNotifications(data.notifications);
        }
      } catch {
        // ignore offline errors
      }
    };

    void loadInitialNotifications();

    const sse = new EventSource(
      `/api/driver/stream?workspaceKey=${encodeURIComponent(effectiveOwnerKey)}`,
      { withCredentials: true }
    );

    const handleDeliveryUpdate = (evt: MessageEvent) => {
      try {
        const payload = JSON.parse(String(evt.data || '{}')) as {
          notification?: DeliveryNotificationItem;
          task?: PublicDriverTask;
        };
        if (payload.task?.invoiceId) {
          updateInvoiceDispatch(payload.task.invoiceId, {
            dispatchStatus: payload.task.status,
            carrierName: payload.task.carrierName || undefined,
            stutaNumber: payload.task.stutaNumber || undefined,
            receiverName: payload.task.receiverName || undefined,
            deliveryNote: payload.task.deliveryNote || undefined,
            dispatchedAt: payload.task.dispatchedAt || undefined,
            deliveredAt: payload.task.deliveredAt || undefined,
          });
        }
        if (payload.notification) {
          const incoming = payload.notification;
          setDeliveryNotifications((prev) =>
            prev.some((n) => n.id === incoming.id) ? prev : [incoming, ...prev]
          );
          setLiveArrivalBanner(incoming);
          playDeliveryAlertTone();

          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            try {
              new Notification('إشعار من تطبيق الناقل — الفريداوي', {
                body: incoming.message,
                icon: '/pwa-192x192.png',
              });
            } catch {
              // ignore browser restriction
            }
          }
        }
      } catch {
        // ignore malformed payload
      }
    };

    sse.addEventListener('delivery_update', handleDeliveryUpdate);

    return () => {
      active = false;
      sse.removeEventListener('delivery_update', handleDeliveryUpdate);
      sse.close();
    };
  }, [cloudSessionActive, state.settings.cloudAccount?.id, effectiveOwnerKey, updateInvoiceDispatch]);

  const handleMarkNotificationsRead = async (notificationId?: string) => {
    setDeliveryNotifications((prev) =>
      prev.map((n) =>
        !notificationId || n.id === notificationId ? { ...n, isRead: true } : n
      )
    );
    if (liveArrivalBanner && (!notificationId || liveArrivalBanner.id === notificationId)) {
      setLiveArrivalBanner(null);
    }
    if (!cloudSessionActive || !state.settings.cloudAccount?.id) return;
    try {
      await fetch('/api/driver/notifications/read', {
        method: 'POST',
        credentials: 'include',
        headers: getCloudAuthHeaders({
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({
          workspaceKey: effectiveOwnerKey,
          ...(notificationId ? { notificationId } : {}),
        }),
      });
    } catch {
      // ignore offline
    }
  };

  const unreadDeliveryCount = useMemo(
    () => deliveryNotifications.filter((n) => !n.isRead).length,
    [deliveryNotifications]
  );

  const handleCloudSessionTokenChange = (token: string | null) => {
    setCloudSessionToken(token);
    setCloudSessionActive(Boolean(token));
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const action = params.get('action');
    const sec = params.get('section');
    const protocolParam = params.get('protocol');
    let handled = false;
    if (action === 'new-invoice' || action === 'share-target') {
      setInvoicesInitialMode('create');
      setInvoicesInitialType('sale');
      setActiveTab('invoices');
      handled = true;
    } else if (action === 'import-backup') {
      setSettingsInitialSection('backup');
      setActiveTab('settings');
      handled = true;
    } else if (action === 'customers') {
      setActiveTab('customers');
      handled = true;
    } else if (action === 'inventory') {
      setActiveTab('inventory');
      handled = true;
    } else if (sec === 'publishing') {
      setSettingsInitialSection('publishing');
      setActiveTab('settings');
      handled = true;
    } else if (sec === 'privacy' || sec === 'privacy_support') {
      setSettingsInitialSection('privacy_support');
      setActiveTab('settings');
      handled = true;
    } else if (protocolParam) {
      if (protocolParam.includes('invoice')) {
        setInvoicesInitialMode('create');
        setInvoicesInitialType('sale');
        setActiveTab('invoices');
      } else {
        setActiveTab('home');
      }
      handled = true;
    }
    if (handled && window.history?.replaceState) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  // Cross-tab navigation triggers
  const [invoicesInitialMode, setInvoicesInitialMode] = useState<'create' | 'archive'>('create');
  const [invoicesInitialType, setInvoicesInitialType] = useState<InvoiceType>('sale');
  const [invoicesViewKey, setInvoicesViewKey] = useState(0);
  const [preselectedPartyId, setPreselectedPartyId] = useState<string | null>(null);
  const [preselectedReturnInvoiceId, setPreselectedReturnInvoiceId] = useState<string | null>(null);
  const [preselectedStatementPartyId, setPreselectedStatementPartyId] = useState<string | null>(null);
  const [preselectedCustomersFilter, setPreselectedCustomersFilter] = useState<'all' | 'alerts'>('all');

  const openInvoices = (
    mode: 'create' | 'archive',
    type: InvoiceType = 'sale',
    partyId: string | null = null
  ) => {
    setInvoicesInitialMode(mode);
    setInvoicesInitialType(type);
    setPreselectedPartyId(partyId);
    setInvoicesViewKey((k) => k + 1);
    setActiveTab('invoices');
  };

  const handleHomeShortcut = (target: HomeShortcutTarget) => {
    switch (target) {
      case 'create_invoice':
        if (!activeSeller.permissions.canCreateInvoice) return;
        openInvoices('create', 'sale', null);
        break;
      case 'invoices_list':
        openInvoices('archive', 'sale', null);
        break;
      case 'customers':
        setActiveTab('customers');
        break;
      case 'inventory':
        setActiveTab('inventory');
        break;
      case 'vouchers':
        setActiveTab('vouchers');
        break;
      case 'returns':
        if (!activeSeller.permissions.canProcessReturn) return;
        setActiveTab('returns');
        break;
      case 'dispatch':
        setActiveTab('dispatch');
        break;
      case 'alerts':
        setActiveTab('alerts');
        break;
    }
  };

  const isHome = activeTab === 'home';
  const isSettings = activeTab === 'settings';
  const isCustomers = activeTab === 'customers';
  const isInvoices = activeTab === 'invoices';
  const isInventory = activeTab === 'inventory';
  const isVouchers = activeTab === 'vouchers';
  const isReturns = activeTab === 'returns';
  const isDispatch = activeTab === 'dispatch';
  const isAlerts = activeTab === 'alerts';

  const renderScreen = () => {
    if (isSettings) {
      return (
        <SettingsView
          key="view-settings"
          state={state}
          activeSeller={activeSeller}
          initialSection={settingsInitialSection}
          cloudSessionToken={cloudSessionToken}
          cloudSessionActive={cloudSessionActive}
          onCloudSessionTokenChange={handleCloudSessionTokenChange}
          onCloudSessionActiveChange={setCloudSessionActive}
          onCloudAuthComplete={completeCloudSignIn}
          onCloudSignOutComplete={completeCloudSignOut}
          onBackToHome={() => {
            setSettingsInitialSection('menu');
            setActiveTab('home');
          }}
          onUpdateSettings={updateSettings}
          onAddParty={addParty}
          onUpdateParty={updateParty}
          onAddSeller={addSeller}
          onUpdateSeller={updateSeller}
          onImportState={importState}
          onResetEmpty={resetToEmpty}
          onRecordSubscriptionExpense={(amountIQD, title) => {
            createGeneralVoucher({
              kind: 'expense',
              partyId: null,
              partyName: 'اشتراك السحابة',
              amountIQD,
              title,
              date: todayIsoDate(),
            });
          }}
          onRecordSubscriptionRefund={(amountIQD, title) => {
            createGeneralVoucher({
              kind: 'payment_in',
              partyId: null,
              partyName: 'استرداد اشتراك السحابة',
              amountIQD,
              title,
              date: todayIsoDate(),
            });
          }}
        />
      );
    }

    if (isInventory) {
      return (
        <InventoryView
          key="view-inventory"
          state={state}
          currency={currency}
          inventoryValueCostIQD={metrics.inventoryValueCostIQD}
          onBackToHome={() => setActiveTab('home')}
          onOpenSettings={() => {
            setSettingsInitialSection('menu');
            setActiveTab('settings');
          }}
          onAddProduct={addProduct}
          onUpdateProduct={updateProduct}
          onDeleteProduct={deleteProduct}
          onCreatePurchaseInvoice={() => openInvoices('create', 'purchase', null)}
        />
      );
    }

    if (isInvoices) {
      return (
        <InvoicesPosView
          key={`view-invoices-${invoicesViewKey}`}
          state={state}
          currency={currency}
          initialMode={invoicesInitialMode}
          initialInvoiceType={invoicesInitialType}
          preselectedPartyId={preselectedPartyId}
          onClearPreselectedParty={() => setPreselectedPartyId(null)}
          onBackToHome={() => setActiveTab('home')}
          onOpenInvoiceSettings={() => {
            setSettingsInitialSection('invoice');
            setActiveTab('settings');
          }}
          onAddParty={addParty}
          onAddProduct={addProduct}
          onUpdateProduct={updateProduct}
          onCreateInvoice={createInvoice}
          onConvertQuoteToSale={convertQuoteToSale}
          onUpdateInvoice={updateInvoice}
          onPayInvoiceRemaining={payInvoiceInstallment}
          onDeleteInvoice={deleteInvoice}
          onOpenReturnForInvoice={(invoiceId) => {
            setPreselectedReturnInvoiceId(invoiceId);
            setActiveTab('returns');
          }}
          onOpenPartyStatement={(partyId) => {
            setPreselectedStatementPartyId(partyId);
            setActiveTab('customers');
          }}
        />
      );
    }

    if (isVouchers) {
      return (
        <VouchersView
          key="view-vouchers"
          state={state}
          currency={currency}
          metrics={metrics}
          onBackToHome={() => setActiveTab('home')}
          onOpenPartyStatement={(partyId) => {
            setPreselectedStatementPartyId(partyId);
            setActiveTab('customers');
          }}
          onCreateVoucher={createGeneralVoucher}
          onDeleteTransaction={deleteTransaction}
        />
      );
    }

    if (isReturns) {
      return (
        <SalesReturnsView
          key="view-returns"
          state={state}
          currency={currency}
          preselectedInvoiceId={preselectedReturnInvoiceId}
          onClearPreselectedInvoice={() => setPreselectedReturnInvoiceId(null)}
          onBackToHome={() => setActiveTab('home')}
          onCreateSalesReturn={createSalesReturn}
        />
      );
    }

    if (isDispatch) {
      return (
        <DispatchOrdersView
          key="view-dispatch"
          state={state}
          currency={currency}
          ownerKey={effectiveOwnerKey}
          deliveryNotifications={deliveryNotifications}
          onMarkNotificationsRead={(id) => void handleMarkNotificationsRead(id)}
          onBackToHome={() => setActiveTab('home')}
          onUpdateDispatch={updateInvoiceDispatch}
          onRecordDriverIdFee={(amountIQD, driverName, workIdNumber) => {
            createGeneralVoucher({
              kind: 'payment_in',
              partyId: null,
              partyName: `السائق: ${driverName}`,
              amountIQD,
              title: `رسوم إصدار هوية عمل شركة الفريداوي${workIdNumber ? ` (${workIdNumber})` : ''}`,
              date: todayIsoDate(),
            });
          }}
        />
      );
    }

    if (isAlerts) {
      return (
        <AlertsCenterView
          key="view-alerts"
          state={state}
          currency={currency}
          onBackToHome={() => setActiveTab('home')}
          onPayInstallment={payInvoiceInstallment}
          onOpenPartyStatement={(partyId) => {
            setPreselectedStatementPartyId(partyId);
            setActiveTab('customers');
          }}
          onCreatePurchaseInvoice={() => openInvoices('create', 'purchase', null)}
        />
      );
    }

    if (isCustomers) {
      return (
        <DebtsLedgerView
          key="view-customers"
          state={state}
          currency={currency}
          cloudSessionToken={cloudSessionToken}
          preselectedStatementPartyId={preselectedStatementPartyId}
          onClearPreselectedStatementParty={() => setPreselectedStatementPartyId(null)}
          initialFilterMode={preselectedCustomersFilter}
          onClearInitialFilterMode={() => setPreselectedCustomersFilter('all')}
          onBackToHome={() => setActiveTab('home')}
          onAddParty={addParty}
          onUpdateParty={updateParty}
          onDeleteParty={deleteParty}
          onRecordEntry={recordPartyEntry}
          onPayInstallment={payInvoiceInstallment}
          onCreateInvoiceForParty={(partyId) => {
            const party = state.parties.find((p) => p.id === partyId);
            openInvoices(
              'create',
              party?.role === 'supplier' ? 'purchase' : 'sale',
              partyId
            );
          }}
        />
      );
    }

    return (
      <div
        key="view-main"
        className="min-h-screen flex flex-col bg-[#F6F4FA] dark:bg-[#050408] text-[#0C0A14] dark:text-[#F7F5FB]"
      >
        <OfflineIndicator />
        {/* 4K Royal Black, Royal Purple & Gold Header */}
        <header className="no-print sticky top-0 z-30 h-16 bg-white/95 dark:bg-[#09070F]/95 backdrop-blur-md border-b border-[#DDD6EB] dark:border-[#2A1F42] shadow-[0_1px_0_rgba(124,58,237,0.12)] px-4 sm:px-6">
          {isHome ? (
            <div key="header-home" className="max-w-lg mx-auto h-full flex items-center justify-between gap-2">
              {/* Right: Settings Icon */}
              <button
                type="button"
                onClick={() => {
                  setSettingsInitialSection('menu');
                  setActiveTab('settings');
                }}
                className="p-2 -mr-2 text-[#5B21B6] dark:text-[#F5D061] hover:bg-[#EEEAF6] dark:hover:bg-[#19132B] rounded-xl transition-colors cursor-pointer"
                aria-label="الإعدادات"
                title="الإعدادات"
              >
                <Settings className="w-5 h-5" />
              </button>

              {/* Center: Brand Title */}
              <h1 className="font-extrabold text-base sm:text-lg text-[#0C0A14] dark:text-[#F7F5FB] tracking-tight truncate text-center">
                {state.settings.businessName || 'إدارة المبيعات والمخزون'}
              </h1>

              {/* Left: Dark Mode + Reports Icons */}
              <div className="flex items-center gap-1 -ml-2">
                <button
                  type="button"
                  onClick={() => updateSettings({ darkMode: !state.settings.darkMode })}
                  className="p-2 text-[#5B21B6] dark:text-[#F5D061] hover:bg-[#EEEAF6] dark:hover:bg-[#19132B] rounded-xl transition-colors cursor-pointer"
                  aria-label={state.settings.darkMode ? 'الوضع النهاري' : 'الوضع الليلي'}
                  title={state.settings.darkMode ? 'الوضع النهاري' : 'الوضع الليلي'}
                >
                  {state.settings.darkMode ? (
                    <Sun className="w-5 h-5 text-[#F5D061]" />
                  ) : (
                    <Moon className="w-5 h-5 text-[#5B21B6]" />
                  )}
                </button>

                {activeSeller.permissions.canViewReports && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('reports')}
                    className="p-2 text-[#5B21B6] dark:text-[#C4B5FD] hover:bg-[#EEEAF6] dark:hover:bg-[#19132B] hover:text-[#9A7214] dark:hover:text-[#F5D061] rounded-xl transition-colors cursor-pointer"
                    aria-label="التقارير"
                    title="التقارير"
                  >
                    <BarChart2 className="w-5 h-5" />
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div key="header-sub" className="max-w-[1320px] mx-auto h-full flex items-center justify-between gap-3">
              {/* Right: Back to Home + Page Title */}
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveTab('home')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0C0A14] dark:text-[#F7F5FB] bg-[#EEEAF6] dark:bg-[#141022] border border-transparent dark:border-[#2E224A] hover:bg-[#DDD6EB] dark:hover:bg-[#1E1733] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowRight className="w-4 h-4 text-[#6D28D9] dark:text-[#F5D061]" />
                  <span>الرئيسية</span>
                </button>
                <h1 className="font-extrabold text-sm sm:text-base text-[#0C0A14] dark:text-[#F7F5FB] truncate">
                  {TAB_TITLES[activeTab]}
                </h1>
              </div>

              {/* Left: Quick Icons + New Invoice */}
              <div className="flex items-center gap-2 shrink-0">
                <span className="px-2.5 py-1 text-xs font-bold text-[#5B21B6] dark:text-[#C4B5FD] bg-[#EEEAF6] dark:bg-[#141022] border border-transparent dark:border-[#29213D] rounded-xl whitespace-nowrap">
                  د.ع
                </span>

                <button
                  type="button"
                  onClick={() => updateSettings({ darkMode: !state.settings.darkMode })}
                  className="hidden sm:inline-flex p-2 text-[#5B21B6] dark:text-[#F5D061] hover:bg-[#EEEAF6] dark:hover:bg-[#19132B] rounded-xl transition-colors cursor-pointer"
                  aria-label="تبديل المظهر"
                >
                  {state.settings.darkMode ? (
                    <Sun className="w-4 h-4 text-[#F5D061]" />
                  ) : (
                    <Moon className="w-4 h-4 text-[#5B21B6]" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => openInvoices('create', 'sale', null)}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold text-[#050408] bg-[#D4AF37] hover:bg-[#E6C453] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-[0_2px_12px_rgba(212,175,55,0.28)]"
                >
                  <Plus className="w-4 h-4" />
                  <span>إنشاء فاتورة</span>
                </button>
              </div>
            </div>
          )}
        </header>

        {/* Main Content */}
        <main
          className={`flex-1 w-full mx-auto p-4 sm:p-6 ${
            isHome ? 'max-w-2xl' : 'max-w-[1320px]'
          }`}
        >
          {isLoading ? (
            <div key="loading-skeleton" className="max-w-lg mx-auto space-y-4 pt-2">
              <div className="h-16 bg-[#141022]/30 dark:bg-[#141022] border border-transparent dark:border-[#241B3A] rounded-2xl animate-pulse" />
              <div className="grid grid-cols-2 gap-4">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div
                    key={i}
                    className="h-40 bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] rounded-[22px] animate-pulse"
                  />
                ))}
              </div>
            </div>
          ) : (
            <div key={`tab-${activeTab}`}>
              {activeTab === 'home' && (
                <DashboardView
                  state={state}
                  isSaving={isSaving}
                  offlineFallback={Boolean(errorMsg)}
                  overdueInstallmentsCount={metrics.overdueInstallmentsCount}
                  totalAlertsCount={metrics.totalAlertsCount}
                  activeDispatchCount={metrics.activeDispatchCount + unreadDeliveryCount}
                  isStaffSession={isStaffSession}
                  activeSellerName={activeSeller.name}
                  onOpenInstallmentAlerts={() => setActiveTab('alerts')}
                  onShortcut={handleHomeShortcut}
                />
              )}

              {activeTab === 'reports' && (
                <ReportsView state={state} currency={currency} metrics={metrics} />
              )}
            </div>
          )}
        </main>
      </div>
    );
  };

  return (
    <>
      {renderScreen()}
      {liveArrivalBanner && (
        <div
          dir="rtl"
          className="no-print fixed bottom-4 left-4 right-4 sm:left-auto sm:right-6 sm:max-w-md z-50 bg-[#0C0A14] text-[#F7F5FB] border-2 border-emerald-500 rounded-2xl p-4 shadow-2xl space-y-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                {liveArrivalBanner.eventType === 'delivered' ? (
                  <CheckCircle2 className="w-5 h-5" />
                ) : (
                  <Truck className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-emerald-400">
                  {liveArrivalBanner.eventType === 'delivered'
                    ? 'إشعار وصول بضاعة من الناقل'
                    : 'تحديث رحلة من الناقل'}
                </div>
                <div className="text-xs font-bold text-white leading-relaxed mt-0.5">
                  {liveArrivalBanner.message}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleMarkNotificationsRead(liveArrivalBanner.id)}
              className="p-1.5 text-[#A699C2] hover:text-white rounded-lg cursor-pointer shrink-0"
              aria-label="إغلاق التنبيه"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void handleMarkNotificationsRead(liveArrivalBanner.id);
                setActiveTab('dispatch');
              }}
              className="flex-1 min-h-[38px] px-3 rounded-xl bg-[#D4AF37] text-[#050408] text-xs font-extrabold cursor-pointer"
            >
              فتح أوامر التوصيل
            </button>
            <button
              type="button"
              onClick={() => void handleMarkNotificationsRead(liveArrivalBanner.id)}
              className="min-h-[38px] px-3 rounded-xl bg-[#140E24] text-[#C4B5FD] text-xs font-bold cursor-pointer"
            >
              تم الاستلام
            </button>
          </div>
        </div>
      )}
    </>
  );
}
