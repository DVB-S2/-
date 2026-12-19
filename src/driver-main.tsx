import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { DriverAppView } from './components/DriverAppView';
import './index.css';

class DriverErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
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
        <div dir="rtl" className="min-h-screen flex items-center justify-center bg-[#050408] p-6">
          <div className="max-w-sm w-full bg-[#0C0A14] border border-[#29213D] rounded-[24px] p-6 text-center space-y-4">
            <h2 className="text-lg font-extrabold text-[#F7F5FB]">حدث خطأ غير متوقع في تطبيق الناقل</h2>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full py-3 rounded-2xl bg-[#D4AF37] text-[#050408] font-extrabold text-sm cursor-pointer"
            >
              إعادة تشغيل التطبيق
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/driver-sw.js', { scope: '/driver' })
      .catch(() => {
        // ignore SW registration failure in unsupported environments
      });
  });
}

const params =
  typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const rawDriver = params.get('driver')?.trim() || '';
const driverToken =
  params.get('token')?.trim() ||
  (rawDriver && rawDriver !== '1' && rawDriver !== 'hub' ? rawDriver : null);
const driverCode = params.get('code')?.trim() || null;
const driverShopCode = params.get('shop')?.trim() || null;

createRoot(document.getElementById('driver-root')!).render(
  <DriverErrorBoundary>
    <DriverAppView
      initialToken={driverToken}
      initialCode={driverCode}
      initialShopCode={driverShopCode}
    />
  </DriverErrorBoundary>
);
