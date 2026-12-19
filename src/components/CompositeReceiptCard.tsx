import { useEffect, useState } from 'react';

export const RECEIPT_VOUCHER_BG_URL =
  '/assets/aistudio/A1A54A4C-D625-4CC5-B478-6481E8388C8E_bccf1587.png';
export const RECEIPT_REMAINING_BG_URL =
  '/assets/aistudio/C2A3A51D-ABFB-4AC1-B932-DA073C7CCD9C_ad577f13.png';

export interface OfficialReceiptRenderData {
  variant: 'receipt' | 'remaining';
  paddedReceiptNo: string;
  slashDate: string;
  customerName: string;
  receivedFrom: string;
  paidAmountText: string;
  remainingAmountText: string;
  grayscale?: boolean;
}

const CARD_WIDTH = 1536;
const CARD_HEIGHT = 1024;

const imageCache = new Map<string, Promise<HTMLImageElement>>();

function loadTemplateImage(src: string): Promise<HTMLImageElement> {
  const existing = imageCache.get(src);
  if (existing) return existing;
  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => {
      imageCache.delete(src);
      reject(err);
    };
    img.src = src;
  });
  imageCache.set(src, promise);
  return promise;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  baseSize: number,
  minSize: number,
  weight: string,
  family: string
): string {
  let size = baseSize;
  while (size > minSize) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) {
      return `${weight} ${size}px ${family}`;
    }
    size -= 1;
  }
  return `${weight} ${minSize}px ${family}`;
}

function applyGrayscaleToCanvas(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  for (let i = 0; i < data.length; i += 4) {
    const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    data[i] = lum;
    data[i + 1] = lum;
    data[i + 2] = lum;
  }
  ctx.putImageData(imageData, 0, 0);
}

export async function renderOfficialReceiptCanvas(
  data: OfficialReceiptRenderData
): Promise<HTMLCanvasElement> {
  if ('fonts' in document) {
    await document.fonts.ready.catch(() => {});
  }

  const bgUrl =
    data.variant === 'remaining' ? RECEIPT_REMAINING_BG_URL : RECEIPT_VOUCHER_BG_URL;
  const img = await loadTemplateImage(bgUrl);

  const canvas = document.createElement('canvas');
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.drawImage(img, 0, 0, CARD_WIDTH, CARD_HEIGHT);

  const arabicFont = '"Cairo", "IBM Plex Sans Arabic", sans-serif';

  if (data.variant === 'remaining') {
    // Erase dotted lines from the Remaining Receipt (السند المتبقي) by sampling clean adjacent pixels
    // A. Dotted line opposite اسم الزبون (dots at x=123..1281, y=463..465)
    ctx.drawImage(img, 116, 456, 1178, 4, 116, 461, 1178, 4);
    ctx.drawImage(img, 116, 468, 1178, 4, 116, 464, 1178, 4);

    // B. Dotted line opposite أستلم من السيد (dots at x=133..1202, y=524..526)
    ctx.drawImage(img, 124, 517, 1088, 4, 124, 522, 1088, 4);
    ctx.drawImage(img, 124, 529, 1088, 4, 124, 525, 1088, 4);

    // C. Dotted line inside the gold مبلغ المتبقي pill (dots at x=483..915, y=619..621)
    ctx.drawImage(img, 478, 613, 442, 4, 478, 617, 442, 4);
    ctx.drawImage(img, 478, 623, 442, 4, 478, 620, 442, 4);

    // 1. Cover baked 0001 inside top-right gold pill (x=1124..1314, y=255..300)
    const pillGrad = ctx.createLinearGradient(0, 255, 0, 300);
    pillGrad.addColorStop(0, '#FCD96E');
    pillGrad.addColorStop(0.5, '#FDD466');
    pillGrad.addColorStop(1, '#FDCA57');
    ctx.fillStyle = pillGrad;
    drawRoundedRect(ctx, 1124, 255, 190, 45, 9);
    ctx.fill();

    // Draw Receipt Number centered in gold pill
    ctx.save();
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#111216';
    ctx.font = fitFontSize(ctx, data.paddedReceiptNo, 174, 33, 20, '800', arabicFont);
    ctx.fillText(data.paddedReceiptNo, 1219, 278.5);
    ctx.restore();

    // 2. Cover baked 20 / / Z inside dark date box (x=1112..1324, y=310..344)
    ctx.fillStyle = '#070B0C';
    drawRoundedRect(ctx, 1112, 310, 212, 34, 6);
    ctx.fill();

    // Draw Date inside dark box
    ctx.save();
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#F3D37A';
    ctx.font = fitFontSize(ctx, data.slashDate, 196, 22, 15, '700', arabicFont);
    ctx.fillText(data.slashDate, 1218, 327.5);
    ctx.restore();

    // 3. اسم الزبون aligned cleanly with label baseline (y=455)
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#111827';
    ctx.font = fitFontSize(ctx, data.customerName, 1120, 34, 21, '800', arabicFont);
    ctx.fillText(data.customerName, 1295, 455);
    ctx.restore();

    // 4. أستلم من السيد aligned cleanly with label baseline (y=516)
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#111827';
    ctx.font = fitFontSize(ctx, data.receivedFrom, 1020, 32, 20, '700', arabicFont);
    ctx.fillText(data.receivedFrom, 1198, 516);
    ctx.restore();

    // 5. مبلغ المتبقي inside gold pill (inner x=488..915, y=570..642)
    ctx.save();
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#111216';
    ctx.font = fitFontSize(ctx, data.remainingAmountText, 395, 42, 24, '800', arabicFont);
    ctx.fillText(data.remainingAmountText, 701.5, 606);
    ctx.restore();
  } else {
    // Variant: 'receipt' (وصل استلام)
    // 1. Cover baked / / 20 without touching "التاريخ :" colon (x=122..378, y=376..420)
    ctx.fillStyle = '#EFEEEC';
    drawRoundedRect(ctx, 122, 376, 256, 44, 6);
    ctx.fill();

    // Draw Date centered in cleared box
    ctx.save();
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#111827';
    ctx.font = fitFontSize(ctx, data.slashDate, 240, 26, 17, '700', arabicFont);
    ctx.fillText(data.slashDate, 250, 399);
    ctx.restore();

    // 2. رقم الوصل (dots at x=1020..1270, y=395) -> baseline y=384 cleanly above dots
    ctx.save();
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#111827';
    ctx.font = fitFontSize(ctx, data.paddedReceiptNo, 230, 34, 22, '800', arabicFont);
    ctx.fillText(data.paddedReceiptNo, 1145, 384);
    ctx.restore();

    // 3. أستلمت من السيد / (dots at x=140..1110, y=476) -> baseline y=460 cleanly above dots
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#111827';
    ctx.font = fitFontSize(ctx, data.receivedFrom, 945, 34, 21, '800', arabicFont);
    ctx.fillText(data.receivedFrom, 1112, 460);
    ctx.restore();

    // 4. مبلغ وقدره inside gold pill (inner x=492..996, y=545..629, dots at y=601)
    ctx.save();
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#111216';
    ctx.font = fitFontSize(ctx, data.paidAmountText, 465, 44, 26, '800', arabicFont);
    ctx.fillText(data.paidAmountText, 744, 582);
    ctx.restore();
  }

  if (data.grayscale) {
    applyGrayscaleToCanvas(ctx, CARD_WIDTH, CARD_HEIGHT);
  }

  return canvas;
}

export async function renderOfficialReceiptBlob(
  cards: OfficialReceiptRenderData[],
  businessName?: string
): Promise<Blob> {
  if (cards.length === 1) {
    const canvas = await renderOfficialReceiptCanvas(cards[0]);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('CANVAS_BLOB_FAILED'))),
        'image/png'
      );
    });
  }

  // Dual card combined image on crisp white sheet
  const padding = 36;
  const dividerH = 64;
  const totalW = CARD_WIDTH + padding * 2;
  const totalH = CARD_HEIGHT * 2 + padding * 2 + dividerH;

  const sheet = document.createElement('canvas');
  sheet.width = totalW;
  sheet.height = totalH;
  const ctx = sheet.getContext('2d');
  if (!ctx) throw new Error('CANVAS_CTX_MISSING');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, totalW, totalH);

  const first = await renderOfficialReceiptCanvas(cards[0]);
  const second = await renderOfficialReceiptCanvas(cards[1]);

  ctx.drawImage(first, padding, padding);

  // Dashed divider line + label
  const divY = padding + CARD_HEIGHT + dividerH / 2;
  ctx.save();
  ctx.strokeStyle = cards[0].grayscale ? '#94a3b8' : '#C89B3C';
  ctx.lineWidth = 3;
  ctx.setLineDash([14, 10]);
  ctx.beginPath();
  ctx.moveTo(padding + 24, divY);
  ctx.lineTo(totalW - padding - 24, divY);
  ctx.stroke();
  ctx.setLineDash([]);

  const label = `وصل الاستلام ووصل المتبقي · ${businessName || 'شركة الفريداوي'}`;
  ctx.font = '800 22px "Cairo", "IBM Plex Sans Arabic", sans-serif';
  const tw = ctx.measureText(label).width;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(totalW / 2 - tw / 2 - 20, divY - 18, tw + 40, 36);
  ctx.fillStyle = cards[0].grayscale ? '#475569' : '#8B6210';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = 'rtl';
  ctx.fillText(label, totalW / 2, divY);
  ctx.restore();

  ctx.drawImage(second, padding, padding + CARD_HEIGHT + dividerH);

  return await new Promise<Blob>((resolve, reject) => {
    sheet.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('CANVAS_BLOB_FAILED'))),
      'image/png'
    );
  });
}

export function CompositeReceiptCard(props: OfficialReceiptRenderData) {
  const {
    variant,
    paddedReceiptNo,
    slashDate,
    customerName,
    receivedFrom,
    paidAmountText,
    remainingAmountText,
    grayscale,
  } = props;

  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    renderOfficialReceiptCanvas({
      variant,
      paddedReceiptNo,
      slashDate,
      customerName,
      receivedFrom,
      paidAmountText,
      remainingAmountText,
      grayscale,
    })
      .then((canvas) => {
        if (!active) return;
        setDataUrl(canvas.toDataURL('image/png'));
      })
      .catch(() => {
        // Fallback handled below if needed
      });

    return () => {
      active = false;
    };
  }, [
    variant,
    paddedReceiptNo,
    slashDate,
    customerName,
    receivedFrom,
    paidAmountText,
    remainingAmountText,
    grayscale,
  ]);

  const fallbackBg =
    variant === 'remaining' ? RECEIPT_REMAINING_BG_URL : RECEIPT_VOUCHER_BG_URL;

  return (
    <div
      dir="ltr"
      className="relative w-full overflow-hidden rounded-lg bg-slate-100"
      style={{ aspectRatio: '1536 / 1024' }}
    >
      <img
        src={dataUrl || fallbackBg}
        data-composite-ready={dataUrl ? '1' : '0'}
        alt={
          variant === 'remaining'
            ? `وصل متبقي ${paddedReceiptNo} - ${customerName}`
            : `وصل استلام ${paddedReceiptNo} - ${receivedFrom}`
        }
        className={`w-full h-full object-cover block ${
          !dataUrl && grayscale ? 'grayscale' : ''
        }`}
      />
    </div>
  );
}
