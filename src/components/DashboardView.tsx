import {
  Archive,
  BellRing,
  ChevronLeft,
  CloudCheck,
  FileInput,
  FilePlus2,
  ReceiptText,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import type { LedgerState } from '../types/ledger';
import { PWAInstallButton } from './PWAInstallButton';

export type HomeShortcutTarget =
  | 'create_invoice'
  | 'invoices_list'
  | 'customers'
  | 'inventory'
  | 'vouchers'
  | 'returns'
  | 'dispatch'
  | 'alerts';

interface DashboardViewProps {
  state: LedgerState;
  isSaving?: boolean;
  offlineFallback?: boolean;
  overdueInstallmentsCount?: number;
  totalAlertsCount?: number;
  activeDispatchCount?: number;
  isStaffSession?: boolean;
  activeSellerName?: string;
  onOpenInstallmentAlerts?: () => void;
  onShortcut: (target: HomeShortcutTarget) => void;
}

export function DashboardView({
  state,
  isSaving = false,
  offlineFallback = false,
  overdueInstallmentsCount = 0,
  totalAlertsCount = 0,
  activeDispatchCount = 0,
  isStaffSession = false,
  activeSellerName,
  onOpenInstallmentAlerts,
  onShortcut,
}: DashboardViewProps) {
  const effectiveAlertsCount = Math.max(totalAlertsCount, overdueInstallmentsCount);

  const actionTiles: {
    id: HomeShortcutTarget;
    title: string;
    subtitle: string;
    icon: typeof FilePlus2;
    badgeCount?: number;
  }[] = [
    {
      id: 'create_invoice',
      title: 'إنشاء فاتورة',
      subtitle: 'إصدار الفواتير والطباعة',
      icon: FilePlus2,
    },
    {
      id: 'invoices_list',
      title: 'قائمة الفواتير',
      subtitle: 'سجل الفواتير المباعة',
      icon: ReceiptText,
    },
    {
      id: 'customers',
      title: 'العملاء',
      subtitle: 'إدارة العملاء والديون',
      icon: Users,
    },
    {
      id: 'inventory',
      title: 'المخزن',
      subtitle: 'إدارة المشتريات والمخزون',
      icon: Archive,
    },
    {
      id: 'vouchers',
      title: 'السندات',
      subtitle: 'سندات قبض وصرف',
      icon: Wallet,
    },
    {
      id: 'returns',
      title: 'إرجاع بيع',
      subtitle: 'قائمة المرتجعات',
      icon: FileInput,
    },
    {
      id: 'dispatch',
      title: 'أوامر التحميل',
      subtitle: 'الستوتة وتتبع التوصيل',
      icon: Truck,
      badgeCount: activeDispatchCount,
    },
    {
      id: 'alerts',
      title: 'مركز التنبيهات',
      subtitle: 'الأقساط ونواقص المخزن',
      icon: BellRing,
      badgeCount: effectiveAlertsCount,
    },
  ];

  return (
    <div className="max-w-lg mx-auto pt-1 pb-6 space-y-5">
      {/* 4K Royal Black, Royal Purple & Gold Sync Banner */}
      <div className="bg-[#0B0912] dark:bg-[#0B0912] rounded-2xl px-4 py-3.5 text-center border border-[#7C3AED]/45 shadow-[0_6px_28px_rgba(91,33,182,0.18)]">
        <div className="flex items-center justify-center gap-2 text-sm sm:text-[15px] font-bold text-[#F7F5FB]">
          <span>{isSaving ? 'جارٍ الحفظ...' : 'المزامنة محدّثة'}</span>
          <CloudCheck className="w-5 h-5 text-[#F5D061] shrink-0" />
        </div>
        <div className="text-xs text-[#C4B5FD] mt-0.5">
          {offlineFallback ? 'محفوظ محلياً بدون إنترنت' : 'محفوظ ومحدّث تلقائياً'}
          {isStaffSession && activeSellerName ? ` · موظف: ${activeSellerName}` : ''}
        </div>
      </div>

      {/* Smart Alerts Banner */}
      {effectiveAlertsCount > 0 && onOpenInstallmentAlerts && (
        <button
          type="button"
          onClick={onOpenInstallmentAlerts}
          className="w-full bg-rose-50 dark:bg-[#140B1A] border border-rose-300 dark:border-[#7C3AED]/60 hover:border-[#D4AF37] rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-right transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#6D28D9] to-[#4C1D95] border border-[#D4AF37]/40 text-[#F5D061] flex items-center justify-center shrink-0">
              <BellRing className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-extrabold text-rose-900 dark:text-[#F5D061]">
                يوجد {effectiveAlertsCount} {effectiveAlertsCount === 1 ? 'تنبيه يتطلب المتابعة' : 'تنبيهات تتطلب المتابعة'}
              </div>
              <div className="text-[11px] font-semibold text-rose-700 dark:text-[#C4B5FD] mt-0.5">
                أقساط مستحقة، تجاوز سقف دين، أو نواقص مخزون جاهزة للإجراء
              </div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-extrabold text-[#6D28D9] dark:text-[#F5D061] shrink-0">
            <span>فتح المركز</span>
            <ChevronLeft className="w-4 h-4" />
          </span>
        </button>
      )}

      {/* Direct App Install / Download Card */}
      <PWAInstallButton variant="card" />

      {/* 2-Column Grid with 4K Royal Black, Royal Purple & Gold Icon Badges */}
      <div className="grid grid-cols-2 gap-3.5 sm:gap-4">
        {actionTiles.map((tile) => {
          const Icon = tile.icon;
          return (
            <button
              key={tile.id}
              type="button"
              onClick={() => onShortcut(tile.id)}
              className="relative group bg-white dark:bg-[#0C0A14] border border-[#DDD6EB] dark:border-[#241B3A] hover:border-[#D4AF37] dark:hover:border-[#D4AF37]/80 rounded-[22px] px-3 py-6 sm:py-7 text-center flex flex-col items-center justify-center gap-3 shadow-[0_4px_20px_rgba(5,4,8,0.06)] dark:shadow-[0_6px_26px_rgba(0,0,0,0.55)] hover:shadow-[0_8px_28px_rgba(124,58,237,0.16)] transition-all cursor-pointer"
            >
              {typeof tile.badgeCount === 'number' && tile.badgeCount > 0 && (
                <span className="absolute top-3 left-3 px-2 py-0.5 rounded-full bg-[#D4AF37] text-[#050408] text-[11px] font-extrabold tabular-nums">
                  {tile.badgeCount}
                </span>
              )}
              <div className="w-14 h-14 rounded-2xl bg-[#0C0A14] dark:bg-[#140E24] text-[#F5D061] border border-[#7C3AED]/50 flex items-center justify-center group-hover:bg-[#D4AF37] group-hover:text-[#050408] group-hover:border-[#D4AF37] transition-colors shadow-[inset_0_1px_0_rgba(196,181,253,0.12)]">
                <Icon className="w-6 h-6" strokeWidth={2.1} />
              </div>
              <div className="space-y-1">
                <div className="font-extrabold text-[16px] sm:text-[17px] text-[#0C0A14] dark:text-[#F7F5FB] leading-tight">
                  {tile.title}
                </div>
                <div className="text-xs text-[#594F73] dark:text-[#A699C2] leading-snug">
                  {tile.subtitle}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Subtle Royal Footer Note */}
      <div className="pt-2 text-center text-xs text-[#594F73] dark:text-[#8F81AD]">
        {(state.settings.businessName || 'إدارة المبيعات والمخزون')} · يعمل بدون إنترنت بالكامل
      </div>
    </div>
  );
}
