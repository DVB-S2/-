import { useEffect, useRef, useState } from 'react';
import { Camera, QrCode, X } from 'lucide-react';
import type { ProductItem } from '../types/ledger';

interface BarcodeScannerModalProps {
  products: ProductItem[];
  onDetected: (code: string) => void;
  onClose: () => void;
}

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
}

export function BarcodeScannerModal({
  products,
  onDetected,
  onClose,
}: BarcodeScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [cameraStatus, setCameraStatus] = useState<'starting' | 'active' | 'unsupported'>(
    'starting'
  );
  const [statusMessage, setStatusMessage] = useState('جاري تهيئة الكاميرا لقراءة الباركود...');

  useEffect(() => {
    let cancelled = false;
    let frameId = 0;

    async function startCamera() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraStatus('unsupported');
        setStatusMessage('المتصفح لا يدعم تشغيل الكاميرا هنا. يمكنك استخدام قارئ الباركود الخارجي أو الإدخال اليدوي.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraStatus('active');

        const DetectorCtor = (
          window as unknown as {
            BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
          }
        ).BarcodeDetector;

        if (!DetectorCtor) {
          setStatusMessage(
            'الكاميرا مفتوحة. إذا لم يدعم متصفحك الفحص التلقائي، مرّر قارئ الباركود الخارجي أو اكتب الكود أدناه.'
          );
          return;
        }

        setStatusMessage('وجّه الكاميرا نحو ملصق الباركود على المادة...');
        const detector = new DetectorCtor({
          formats: ['ean_13', 'ean_8', 'code_128', 'code_39', 'qr_code', 'upc_a'],
        });

        const scanLoop = async () => {
          if (cancelled || !videoRef.current) return;
          try {
            const barcodes = await detector.detect(videoRef.current);
            const code = barcodes.find((b) => b.rawValue)?.rawValue;
            if (code) {
              onDetected(code.trim());
              return;
            }
          } catch {
            // ignore transient frame read errors
          }
          frameId = window.requestAnimationFrame(scanLoop);
        };

        frameId = window.requestAnimationFrame(scanLoop);
      } catch {
        if (!cancelled) {
          setCameraStatus('unsupported');
          setStatusMessage(
            'تعذر الوصول إلى الكاميرا (أو تم رفض الإذن). يمكنك استخدام قارئ USB الخارجي أو كتابة الكود.'
          );
        }
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      if (frameId) window.cancelAnimationFrame(frameId);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [onDetected]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    onDetected(manualCode.trim());
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-[#9A7214] dark:text-[#F5D061]" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              قراءة الباركود بالكاميرا أو القارئ
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-white rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="relative rounded-xl overflow-hidden bg-slate-950 border border-slate-800 aspect-video flex items-center justify-center">
            <video
              ref={videoRef}
              muted
              playsInline
              className={`w-full h-full object-cover ${
                cameraStatus === 'active' ? 'block' : 'hidden'
              }`}
            />
            {cameraStatus !== 'active' && (
              <div className="p-4 text-center space-y-2">
                <QrCode className="w-10 h-10 text-[#F5D061] mx-auto" />
                <p className="text-xs text-slate-300 leading-relaxed">{statusMessage}</p>
              </div>
            )}
            {cameraStatus === 'active' && (
              <div className="absolute inset-4 border-2 border-[#F5D061]/80 rounded-lg pointer-events-none" />
            )}
          </div>

          {cameraStatus === 'active' && (
            <p className="text-xs text-slate-500 dark:text-slate-400 text-center">
              {statusMessage}
            </p>
          )}

          <form onSubmit={handleManualSubmit} className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              مسح بقارئ USB أو إدخال رقم الباركود / الكود يدوياً
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="مثال: 628100001201 أو ST-RB-12"
                className="flex-1 px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg tabular-nums focus:outline-none focus:border-[#D4AF37]"
                autoFocus
              />
              <button
                type="submit"
                className="px-4 py-2 text-xs font-extrabold text-[#050408] bg-[#D4AF37] hover:bg-[#E6C453] rounded-lg cursor-pointer transition-colors"
              >
                تطبيق
              </button>
            </div>
          </form>

          {products.length > 0 && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-2">
                اختيار سريع من باركود المواد المسجلة:
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                {products.slice(0, 6).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onDetected(p.barcode || p.sku)}
                    className="px-2.5 py-1 text-[11px] font-medium bg-slate-100 dark:bg-slate-800 hover:bg-[#D4AF37]/15 text-slate-700 dark:text-slate-200 rounded-md cursor-pointer tabular-nums"
                  >
                    {p.barcode || p.sku} · {p.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
