import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      dir="rtl"
      className="no-print sticky top-0 z-50 w-full bg-[#0C0A14] text-[#F5D061] border-b border-[#7C3AED]/55 px-4 py-2 text-xs font-bold flex items-center justify-center gap-2 shadow-sm"
    >
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>وضع عدم الاتصال نشط — جميع الفواتير والحسابات محفوظة على جهازك</span>
    </div>
  );
}
