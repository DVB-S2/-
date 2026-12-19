import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface DocumentQrCodeProps {
  value: string;
  size?: number;
  className?: string;
  caption?: string;
}

export function DocumentQrCode({
  value,
  size = 56,
  className = '',
  caption,
}: DocumentQrCodeProps) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    if (!value) {
      setDataUrl('');
      return;
    }
    QRCode.toDataURL(value, {
      width: Math.max(512, size * 6),
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#050408',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) return null;

  return (
    <div className={`inline-flex flex-col items-center gap-0.5 shrink-0 ${className}`}>
      <div className="p-1 bg-white border border-[#D1D5DB] rounded-md leading-none">
        <img
          src={dataUrl}
          alt="رمز التحقق QR"
          width={size}
          height={size}
          style={{ width: size, height: size }}
          className="block"
        />
      </div>
      {caption && (
        <span className="text-[8px] font-bold text-[#6B7280] leading-none whitespace-nowrap">
          {caption}
        </span>
      )}
    </div>
  );
}
