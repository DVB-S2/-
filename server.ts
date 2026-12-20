import 'dotenv/config';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import firebaseConfig from './firebase-applet-config.json';
import {
  getEmailServiceStatus,
  detectEmailProvider,
  sendVerificationEmail,
  type EmailProvider,
} from './emailService.ts';
import {
  getWhatsAppConfig,
  processWhatsAppWebhookPayload,
  verifyWebhookSignature,
} from './whatsappService.ts';
import { type AuthRequest, requireAuth, verifyFirebaseIdToken } from './src/middleware/auth.ts';
import { getOrCreateUser } from './src/db/users.ts';
import {
  type CloudSubscriptionRecord,
  type DriverTaskItemJson,
  type LinkedDeviceRecord,
  type StaffPermissionsJson,
  type StaffSessionMeta,
} from './src/db/schema.ts';
import {
  consumeAuthTokenRecord,
  createAuthTokenRecord,
  createDeliveryNotificationRecord,
  createDriverSessionRecord,
  createSessionRecord,
  createStaffInviteRecord,
  deleteCloudAccountById,
  deleteDriverAccountByOwner,
  deleteDriverSessionRecord,
  deleteOtpByEmail,
  deleteSessionRecord,
  extendDriverSessionRecord,
  extendSessionRecord,
  findActivePortalLinkByParty,
  findCloudAccountByEmail,
  findCloudAccountByGoogle,
  findCloudAccountByIdentifier,
  findCloudAccountByPhone,
  findConflictingGoogleAccount,
  findDriverAccountByOwnerAndPhone,
  findDriverAccountsByPhone,
  findDriverTaskByOwnerAndInvoice,
  getAccountLedgerSnapshot,
  getActiveStaffInviteByCode,
  getCloudAccountById,
  getDriverAccountById,
  getDriverTaskByCode,
  getDriverTaskByToken,
  getPortalLinkByToken,
  getValidDriverSessionRecord,
  getValidOtpByEmail,
  getValidSessionRecord,
  listDeliveryNotificationsForOwner,
  listDriverAccountsForOwner,
  listDriverTasksForOwner,
  listStaffInvitesForAccount,
  markDeliveryNotificationsRead,
  peekAuthTokenRecord,
  readAppConfigValue,
  revokePortalLinksForParty,
  revokeStaffInviteByCode,
  saveAccountLedgerSnapshot,
  type PendingOtpRecord,
  type StoredCloudAccount,
  type StoredDriverAccount,
  updateDriverTaskDeliveryStatus,
  upsertCloudAccount,
  upsertDriverAccountRecord,
  upsertDriverTaskRecord,
  upsertOtpRecord,
  upsertPortalLinkRecord,
  writeAppConfigValue,
} from './src/db/store.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

interface CashCodeConfigRecord {
  codeHash: string;
  salt: string;
  claimedAt: string;
}

const execFileAsync = promisify(execFile);
const APK_STORAGE_DIR = path.resolve(__dirname, '.apk-releases');

function getApkFilePath(appKind: 'sales' | 'driver'): string {
  return path.join(APK_STORAGE_DIR, appKind === 'driver' ? 'alfuraidawi-driver.apk' : 'alfuraidawi-sales.apk');
}

function sanitizeExternalHttpUrl(raw: unknown): string | null {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);
  return {
    dosTime: (hours << 11) | (minutes << 5) | seconds,
    dosDate: ((year - 1980) << 9) | (month << 5) | day,
  };
}

function buildZipBuffer(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const now = toDosTimeDate(new Date());
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const safeName = entry.name.replace(/^\/+/, '');
    const nameBuf = Buffer.from(safeName, 'utf8');
    const dataBuf = entry.data;
    const crc = zlib.crc32(dataBuf) >>> 0;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt16LE(now.dosTime, 10);
    localHeader.writeUInt16LE(now.dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(now.dosTime, 12);
    centralHeader.writeUInt16LE(now.dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    localParts.push(localHeader, nameBuf, dataBuf);
    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const centralSize = centralParts.reduce((acc, b) => acc + b.length, 0);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(entries.length, 8);
  endRecord.writeUInt16LE(entries.length, 10);
  endRecord.writeUInt32LE(centralSize, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, endRecord]);
}

interface PublishingConfigRecord {
  packageId: string;
  publisherName: string;
  supportEmail: string;
  supportPhone: string;
  windowsPublisherId: string;
  customPublicUrl: string;
  salesApkUrl: string;
  driverApkUrl: string;
  appVersion: string;
  sha256Fingerprints: string[];
  updatedAt: string;
}

const DEFAULT_PUBLISHING_CONFIG: PublishingConfigRecord = {
  packageId: process.env.ANDROID_PACKAGE_ID?.trim() || 'iq.alfuraidawi.steel.ledger',
  publisherName: 'مؤسسة الفريداوي للحديد والصلب',
  supportEmail: 'hu20222008@gmail.com',
  supportPhone: '',
  windowsPublisherId: '',
  customPublicUrl: '',
  salesApkUrl: process.env.SALES_APK_URL?.trim() || '',
  driverApkUrl: process.env.DRIVER_APK_URL?.trim() || '',
  appVersion: '1.2.0',
  sha256Fingerprints: (process.env.ANDROID_SHA256_FINGERPRINTS || '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean),
  updatedAt: new Date().toISOString(),
};

const SESSION_COOKIE_NAME = 'alfuraidawi_cloud_session';
const DRIVER_SESSION_COOKIE_NAME = 'alfuraidawi_driver_session';

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 45 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const VERIFICATION_PROOF_TTL_MS = 10 * 60 * 1000;
const CARD_VERIFICATION_TTL_MS = 15 * 60 * 1000;
const CASH_VERIFICATION_TTL_MS = 15 * 60 * 1000;
const CASH_VERIFY_MAX_FAILURES = 5;
const CASH_VERIFY_LOCKOUT_MS = 60 * 1000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const CLOUD_SUBSCRIPTION_PLAN_NAME = 'اشتراك السحابة الشهري (شهر واحد)';
const CLOUD_SUBSCRIPTION_PRICE_IQD = 15000;
const CLOUD_SUBSCRIPTION_DURATION_DAYS = 30;



function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeSha256Fingerprint(input: string): string | null {
  const cleaned = String(input || '')
    .trim()
    .toUpperCase()
    .replace(/[^0-9A-F]/g, '');
  if (cleaned.length !== 64) return null;
  return cleaned.match(/.{2}/g)?.join(':') || null;
}

async function readPublishingConfig(): Promise<PublishingConfigRecord> {
  const stored = await readAppConfigValue<Partial<PublishingConfigRecord>>('publishing_config');
  const envFingerprints = (process.env.ANDROID_SHA256_FINGERPRINTS || '')
    .split(',')
    .map((f) => normalizeSha256Fingerprint(f))
    .filter((f): f is string => Boolean(f));

  const storedFingerprints = Array.isArray(stored?.sha256Fingerprints)
    ? stored.sha256Fingerprints
        .map((f) => normalizeSha256Fingerprint(String(f)))
        .filter((f): f is string => Boolean(f))
    : [];

  const mergedFingerprints = Array.from(new Set([...storedFingerprints, ...envFingerprints]));

  return {
    packageId:
      typeof stored?.packageId === 'string' && stored.packageId.trim()
        ? stored.packageId.trim()
        : DEFAULT_PUBLISHING_CONFIG.packageId,
    publisherName:
      typeof stored?.publisherName === 'string' && stored.publisherName.trim()
        ? stored.publisherName.trim()
        : DEFAULT_PUBLISHING_CONFIG.publisherName,
    supportEmail:
      typeof stored?.supportEmail === 'string' && stored.supportEmail.trim()
        ? stored.supportEmail.trim()
        : DEFAULT_PUBLISHING_CONFIG.supportEmail,
    supportPhone:
      typeof stored?.supportPhone === 'string' ? stored.supportPhone.trim() : '',
    windowsPublisherId:
      typeof stored?.windowsPublisherId === 'string' ? stored.windowsPublisherId.trim() : '',
    customPublicUrl:
      typeof stored?.customPublicUrl === 'string' ? stored.customPublicUrl.trim() : '',
    salesApkUrl:
      typeof stored?.salesApkUrl === 'string'
        ? stored.salesApkUrl.trim()
        : DEFAULT_PUBLISHING_CONFIG.salesApkUrl,
    driverApkUrl:
      typeof stored?.driverApkUrl === 'string'
        ? stored.driverApkUrl.trim()
        : DEFAULT_PUBLISHING_CONFIG.driverApkUrl,
    appVersion:
      typeof stored?.appVersion === 'string' && stored.appVersion.trim()
        ? stored.appVersion.trim()
        : DEFAULT_PUBLISHING_CONFIG.appVersion,
    sha256Fingerprints: mergedFingerprints,
    updatedAt:
      typeof stored?.updatedAt === 'string' && stored.updatedAt
        ? stored.updatedAt
        : DEFAULT_PUBLISHING_CONFIG.updatedAt,
  };
}

async function writePublishingConfig(config: PublishingConfigRecord) {
  await writeAppConfigValue('publishing_config', config as unknown as Record<string, unknown>);
}

function getRequestPublicOrigin(req: express.Request): string {
  const envOrigin = process.env.APP_URL?.trim();
  if (envOrigin) {
    return envOrigin.replace(/\/+$/, '');
  }
  const forwardedProto = req.headers['x-forwarded-proto'];
  const proto = String(
    (Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto) || req.protocol || 'https'
  )
    .split(',')[0]
    .trim();
  const forwardedHost = req.headers['x-forwarded-host'];
  const host = String(
    (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) || req.headers.host || ''
  )
    .split(',')[0]
    .trim();
  if (!host) {
    return 'https://ais-pre-pkf36adhtj3oknn4szfskk-605358050444.europe-west2.run.app';
  }
  return `${proto}://${host}`;
}

function renderPrivacyAndSupportHtml(
  cfg: PublishingConfigRecord,
  origin: string,
  focusSection: 'privacy' | 'support'
): string {
  const safePublisher = escapeHtml(cfg.publisherName);
  const safeEmail = escapeHtml(cfg.supportEmail || 'hu20222008@gmail.com');
  const safePhone = escapeHtml(cfg.supportPhone);
  const safeVersion = escapeHtml(cfg.appVersion);
  const safeOrigin = escapeHtml(origin);
  const lastUpdated = escapeHtml(cfg.updatedAt.slice(0, 10));

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>سياسة الخصوصية والدعم الفني | ${safePublisher}</title>
  <meta name="description" content="سياسة الخصوصية الرسمية وقنوات الدعم الفني لتطبيق ${safePublisher} لإدارة مبيعات الحديد والصلب والمخزون." />
  <link rel="icon" type="image/svg+xml" href="/icon.svg" />
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: system-ui, -apple-system, "Segoe UI", Tahoma, Arial, sans-serif;
      background: #F2F3F5;
      color: #18191F;
      line-height: 1.75;
    }
    .topbar {
      background: #18191F;
      color: #F3F4F6;
      border-bottom: 2px solid #C89B3C;
      padding: 16px 20px;
    }
    .topbar-inner {
      max-width: 820px;
      margin: 0 auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .badge {
      width: 40px;
      height: 40px;
      border-radius: 12px;
      background: #22242C;
      border: 1px solid rgba(200, 155, 60, 0.5);
      color: #E5B94C;
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 800;
      font-size: 18px;
    }
    .btn-gold {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 10px 18px;
      border-radius: 12px;
      background: #C89B3C;
      color: #141519;
      font-weight: 700;
      text-decoration: none;
      font-size: 14px;
    }
    main {
      max-width: 820px;
      margin: 24px auto 48px;
      padding: 0 16px;
      display: grid;
      gap: 18px;
    }
    .card {
      background: #FFFFFF;
      border: 1px solid #D6D9E0;
      border-radius: 20px;
      padding: 22px;
      box-shadow: 0 2px 10px rgba(15, 23, 42, 0.03);
    }
    .card.highlight {
      border-color: #C89B3C;
    }
    h1 { margin: 0 0 6px; font-size: 20px; color: #18191F; }
    h2 { margin: 0 0 10px; font-size: 17px; color: #18191F; }
    p, li { font-size: 14px; color: #374151; margin: 6px 0; }
    ul { padding-right: 20px; margin: 8px 0 0; }
    .meta { font-size: 12px; color: #6B7280; }
    .support-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 12px;
      margin-top: 12px;
    }
    .support-item {
      background: #F8F9FB;
      border: 1px solid #E5E7EB;
      border-radius: 14px;
      padding: 14px;
    }
    .mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 13px;
      direction: ltr;
      display: inline-block;
      word-break: break-all;
    }
    footer {
      text-align: center;
      font-size: 12px;
      color: #6B7280;
      padding-bottom: 24px;
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <div class="brand">
        <div class="badge">ف</div>
        <div>
          <div style="font-weight:800;font-size:16px;">${safePublisher}</div>
          <div style="font-size:12px;color:#C0C5CE;">سياسة الخصوصية والدعم الفني</div>
        </div>
      </div>
      <a class="btn-gold" href="${safeOrigin}/">العودة إلى التطبيق</a>
    </div>
  </header>
  <main>
    <section class="card ${focusSection === 'privacy' ? 'highlight' : ''}">
      <h1>سياسة الخصوصية وحماية البيانات</h1>
      <div class="meta">آخر تحديث: ${lastUpdated} · الإصدار ${safeVersion}</div>
      <p>
        يلتزم تطبيق <strong>${safePublisher}</strong> بحماية خصوصية بيانات المستخدمين والتجار، وعدم جمع أو بيع أو مشاركة أي بيانات محاسبية أو شخصية مع جهات إعلانية أو أطراف ثالثة.
      </p>
      <ul>
        <li><strong>التخزين المحلي أولاً:</strong> يتم حفظ الفواتير وأرصدة المخزون وحسابات العملاء وسندات القبض والصرف محلياً على جهاز المستخدم وخادم المؤسسة المخصص لضمان العمل المستمر حتى عند انقطاع الإنترنت.</li>
        <li><strong>المزامنة السحابية الاختيارية:</strong> عند تفعيل النسخ الاحتياطي السحابي اختيارياً من قِبل المستخدم، تُحفظ البيانات ضمن حساب محمي بكلمة مرور أو رمز تحقق بريدي ولا يتم تصفحها من أطراف خارجية.</li>
        <li><strong>صلاحية الكاميرا:</strong> تُستخدم فقط عند رغبة المستخدم في مسح الباركود لإدخال المواد أو البحث السريع، ولا يتم التقاط أو رفع أي صور أو مقاطع فيديو.</li>
        <li><strong>صلاحية البلوتوث والطابعات:</strong> تُستخدم حصرياً للربط مع طابعات الإيصالات الحرارية (80mm / 58mm) لطباعة الفواتير.</li>
        <li><strong>حذف البيانات:</strong> يملك صاحب الحساب الحق الكامل في تصدير نسخة احتياطية كاملة (JSON) أو مسح البيانات وإغلاق الحساب السحابي نهائياً في أي وقت من داخل الإعدادات.</li>
      </ul>
    </section>

    <section class="card ${focusSection === 'support' ? 'highlight' : ''}">
      <h2>الدعم الفني والتواصل الرسمي</h2>
      <p>
        للاستفسارات التقنية، المساعدة في تثبيت التطبيق على الأجهزة، طلبات حذف البيانات، أو متابعة مراجعة المتاجر:
      </p>
      <div class="support-grid">
        <div class="support-item">
          <div class="meta">البريد الإلكتروني للدعم</div>
          <div style="margin-top:4px;">
            <a href="mailto:${safeEmail}" class="mono" style="color:#18191F;font-weight:700;text-decoration:none;">${safeEmail}</a>
          </div>
        </div>
        ${
          safePhone
            ? `<div class="support-item">
          <div class="meta">هاتف الدعم والمؤسسة</div>
          <div style="margin-top:4px;">
            <span class="mono" style="font-weight:700;">${safePhone}</span>
          </div>
        </div>`
            : ''
        }
        <div class="support-item">
          <div class="meta">الرابط المباشر للتطبيق</div>
          <div style="margin-top:4px;">
            <a href="${safeOrigin}/" class="mono" style="color:#9A721E;font-weight:700;text-decoration:none;">${safeOrigin}</a>
          </div>
        </div>
      </div>
    </section>
  </main>
  <footer>
    © ${new Date().getFullYear()} ${safePublisher} — جميع الحقوق محفوظة
  </footer>
</body>
</html>`;
}

async function readCashCodeConfig(): Promise<CashCodeConfigRecord | null> {
  const cfg = await readAppConfigValue<Partial<CashCodeConfigRecord>>('cash_code_config');
  if (!cfg || typeof cfg.codeHash !== 'string' || typeof cfg.salt !== 'string') return null;
  return {
    codeHash: cfg.codeHash,
    salt: cfg.salt,
    claimedAt: typeof cfg.claimedAt === 'string' ? cfg.claimedAt : new Date().toISOString(),
  };
}

async function writeCashCodeConfig(cfg: CashCodeConfigRecord) {
  await writeAppConfigValue('cash_code_config', cfg as unknown as Record<string, unknown>);
}

async function getCashCodeStatus(): Promise<{
  configured: boolean;
  source: 'env' | 'claimed' | 'none';
}> {
  if (process.env.CASH_PAYMENT_CODE?.trim()) {
    return { configured: true, source: 'env' };
  }
  const claimed = await readCashCodeConfig();
  if (claimed) {
    return { configured: true, source: 'claimed' };
  }
  return { configured: false, source: 'none' };
}

function normalizeAsciiDigits(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function isValidEmailFormat(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function normalizeEmail(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  if (!domain) return email;
  const maskedLocal =
    local.length <= 2 ? `${local[0] || ''}***` : `${local.slice(0, 2)}***${local.slice(-1)}`;
  return `${maskedLocal}@${domain}`;
}

function isValidCardLuhn(digits: string): boolean {
  if (!/^\d{13,19}$/.test(digits)) return false;
  if (/^(\d)\1+$/.test(digits)) return false;
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

function detectMasterKeyBrand(digits: string): string {
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'MasterKey Mastercard';
  if (/^4/.test(digits)) return 'Qi KeyCard Visa';
  if (/^(62|63|60|65)/.test(digits)) return 'Qi MasterKey';
  return 'بطاقة الماستر كي';
}

function validateCardExpiry(monthRaw: unknown, yearRaw: unknown): { ok: boolean; error?: string } {
  const month = Number(normalizeAsciiDigits(monthRaw).replace(/\D/g, ''));
  const yearDigits = normalizeAsciiDigits(yearRaw).replace(/\D/g, '');
  if (!Number.isInteger(month) || month < 1 || month > 12 || yearDigits.length < 2) {
    return { ok: false, error: 'يرجى إدخال تاريخ انتهاء صالح للبطاقة (الشهر/السنة).' };
  }
  const fullYear = yearDigits.length === 2 ? 2000 + Number(yearDigits) : Number(yearDigits);
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  if (fullYear < currentYear || (fullYear === currentYear && month < currentMonth)) {
    return { ok: false, error: 'بطاقة الماستر كي منتهية الصلاحية.' };
  }
  if (fullYear > currentYear + 15) {
    return { ok: false, error: 'سنة انتهاء البطاقة غير منطقية.' };
  }
  return { ok: true };
}

async function createCardVerificationToken(
  cardLast4: string,
  cardBrand: string
): Promise<{ token: string; verifiedAt: string }> {
  const token = `mkchk-${crypto.randomBytes(24).toString('hex')}`;
  const verifiedAt = new Date().toISOString();
  await createAuthTokenRecord({
    tokenHash: sha256Hex(token),
    tokenType: 'card_verify',
    cardLast4,
    cardBrand,
    verifiedAt,
    expiresAt: Date.now() + CARD_VERIFICATION_TTL_MS,
  });
  return { token, verifiedAt };
}

async function peekCardVerificationToken(
  rawToken: string
): Promise<{ cardLast4: string; cardBrand: string; verifiedAt: string } | null> {
  const clean = String(rawToken || '').trim();
  if (!clean) return null;
  const matched = await peekAuthTokenRecord(sha256Hex(clean), 'card_verify');
  if (!matched || !matched.cardLast4 || !matched.cardBrand || !matched.verifiedAt) return null;
  return {
    cardLast4: matched.cardLast4,
    cardBrand: matched.cardBrand,
    verifiedAt: matched.verifiedAt,
  };
}

const cashVerifyFailures = new Map<string, { count: number; lockedUntil: number }>();

async function verifyCashCodeSecret(rawCode: string): Promise<boolean> {
  const clean = normalizeAsciiDigits(rawCode).trim();
  if (clean.length < 4) return false;
  const envCode = process.env.CASH_PAYMENT_CODE?.trim();
  if (envCode) {
    const cleanEnv = normalizeAsciiDigits(envCode).trim();
    return crypto.timingSafeEqual(
      Buffer.from(sha256Hex(clean), 'hex'),
      Buffer.from(sha256Hex(cleanEnv), 'hex')
    );
  }
  const claimed = await readCashCodeConfig();
  if (!claimed) return false;
  return verifyHash(clean, claimed.salt, claimed.codeHash);
}

async function createCashVerificationToken(): Promise<{ token: string; verifiedAt: string }> {
  const token = `cashchk-${crypto.randomBytes(24).toString('hex')}`;
  const verifiedAt = new Date().toISOString();
  await createAuthTokenRecord({
    tokenHash: sha256Hex(token),
    tokenType: 'cash_verify',
    verifiedAt,
    expiresAt: Date.now() + CASH_VERIFICATION_TTL_MS,
  });
  return { token, verifiedAt };
}

async function peekCashVerificationToken(rawToken: string): Promise<{ verifiedAt: string } | null> {
  const clean = String(rawToken || '').trim();
  if (!clean) return null;
  const matched = await peekAuthTokenRecord(sha256Hex(clean), 'cash_verify');
  return matched?.verifiedAt ? { verifiedAt: matched.verifiedAt } : null;
}

async function consumeCashVerificationToken(rawToken: string): Promise<{ verifiedAt: string } | null> {
  const clean = String(rawToken || '').trim();
  if (!clean) return null;
  const matched = await consumeAuthTokenRecord(sha256Hex(clean), 'cash_verify');
  return matched?.verifiedAt ? { verifiedAt: matched.verifiedAt } : null;
}

async function consumeCardVerificationToken(
  rawToken: string
): Promise<{ cardLast4: string; cardBrand: string; verifiedAt: string } | null> {
  const clean = String(rawToken || '').trim();
  if (!clean) return null;
  const matched = await consumeAuthTokenRecord(sha256Hex(clean), 'card_verify');
  if (!matched || !matched.cardLast4 || !matched.cardBrand || !matched.verifiedAt) return null;
  return {
    cardLast4: matched.cardLast4,
    cardBrand: matched.cardBrand,
    verifiedAt: matched.verifiedAt,
  };
}

function isValidAccountId(accountId: string): boolean {
  return /^acc-[a-f0-9-]+$/i.test(accountId);
}

function normalizePhone(raw: string): string {
  let digits = normalizeAsciiDigits(raw).replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('9640') && digits.length >= 13) {
    digits = `964${digits.slice(4)}`;
  } else if (digits.startsWith('07') && digits.length === 11) {
    digits = `964${digits.slice(1)}`;
  } else if (digits.startsWith('7') && digits.length === 10) {
    digits = `964${digits}`;
  }
  return digits;
}

function isValidPhone(normalized: string): boolean {
  return /^\d{9,15}$/.test(normalized);
}

function maskPhone(normalized: string): string {
  if (normalized.length <= 5) return normalized;
  return `${normalized.slice(0, 4)}***${normalized.slice(-3)}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function hashSecret(value: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(value, salt, 64).toString('hex');
  return { hash: derived, salt };
}

function verifyHash(value: string, salt: string, expectedHex: string): boolean {
  const derived = crypto.scryptSync(value, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function hashPassword(password: string): string {
  const { hash, salt } = hashSecret(password);
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash) return false;
  const [salt, hex] = storedHash.split(':');
  if (!salt || !hex) return false;
  return verifyHash(password, salt, hex);
}

function sanitizeAccount(acc: StoredCloudAccount) {
  const isCancelled = acc.subscriptionStatus === 'cancelled';
  const effectiveStatus: 'active' | 'cancelled' | 'expired' = isCancelled
    ? 'cancelled'
    : acc.expiresAt && acc.expiresAt < todayIso()
      ? 'expired'
      : 'active';

  return {
    id: acc.id,
    fullName: acc.fullName,
    phone: acc.phoneDisplay || acc.phone,
    email: acc.email,
    phoneVerified: Boolean(acc.phoneVerified),
    emailVerified: Boolean(acc.emailVerified),
    googleLinked: Boolean(acc.googleSub),
    googleEmail: acc.googleEmail,
    googlePicture: acc.googlePicture,
    googleLinkedAt: acc.googleLinkedAt,
    createdAt: acc.createdAt,
    expiresAt: acc.expiresAt,
    subscriptionStatus: effectiveStatus,
    cancelledAt: acc.cancelledAt,
    lastRefundAmountIQD: acc.lastRefundAmountIQD,
    lastRefundRef: acc.lastRefundRef,
    lastRefundMethod: acc.lastRefundMethod,
    lastRefundCardLast4: acc.lastRefundCardLast4,
    subscriptionPlanName: acc.subscriptionPlanName || CLOUD_SUBSCRIPTION_PLAN_NAME,
    subscriptionPriceIQD: acc.subscriptionPriceIQD ?? CLOUD_SUBSCRIPTION_PRICE_IQD,
    subscriptionDurationDays: acc.subscriptionDurationDays ?? CLOUD_SUBSCRIPTION_DURATION_DAYS,
    subscriptionLastRenewedAt: acc.subscriptionLastRenewedAt || acc.createdAt,
    subscriptionHistory: Array.isArray(acc.subscriptionHistory) ? acc.subscriptionHistory : [],
    devices: acc.devices,
  };
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(isoDate: string, days: number): string {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

async function verifyOtpForEmail(
  normalizedEmail: string,
  otpCode: string
): Promise<{ ok: boolean; error?: string }> {
  const record = await getValidOtpByEmail(normalizedEmail);
  if (!record) {
    return { ok: false, error: 'لم يتم طلب رمز تحقق لهذا البريد الإلكتروني أو انتهت صلاحيته.' };
  }

  if (Date.now() > record.expiresAt) {
    await deleteOtpByEmail(normalizedEmail);
    return { ok: false, error: 'انتهت صلاحية رمز التحقق، يرجى طلب رمز جديد.' };
  }
  if (record.attempts >= OTP_MAX_ATTEMPTS) {
    await deleteOtpByEmail(normalizedEmail);
    return { ok: false, error: 'تم تجاوز عدد المحاولات المسموح بها، يرجى طلب رمز جديد.' };
  }

  const nextAttempts = record.attempts + 1;
  const cleanCode = normalizeAsciiDigits(otpCode).trim();
  if (!/^\d{6}$/.test(cleanCode) || !verifyHash(cleanCode, record.salt, record.codeHash)) {
    await upsertOtpRecord({ ...record, attempts: nextAttempts });
    return { ok: false, error: 'رمز التحقق غير صحيح.' };
  }

  await deleteOtpByEmail(normalizedEmail);
  return { ok: true };
}

async function createEmailVerificationProof(normalizedEmail: string): Promise<string> {
  const token = crypto.randomBytes(24).toString('hex');
  await createAuthTokenRecord({
    tokenHash: sha256Hex(token),
    tokenType: 'email_proof',
    email: normalizedEmail,
    expiresAt: Date.now() + VERIFICATION_PROOF_TTL_MS,
  });
  return token;
}

async function consumeEmailVerificationProof(
  normalizedEmail: string,
  rawToken: string
): Promise<boolean> {
  const clean = String(rawToken || '').trim();
  if (!clean) return false;
  const matched = await consumeAuthTokenRecord(sha256Hex(clean), 'email_proof', normalizedEmail);
  return Boolean(matched);
}

async function createSession(
  accountId: string,
  staffMeta: StaffSessionMeta | null = null
): Promise<string> {
  const token = crypto.randomBytes(32).toString('hex');
  await createSessionRecord(sha256Hex(token), accountId, Date.now() + SESSION_TTL_MS, staffMeta);
  return token;
}

function parseCookies(headerValue: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!headerValue) return result;
  for (const part of headerValue.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function isHttpsRequest(req: express.Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  const protoStr = Array.isArray(proto) ? proto[0] : proto || '';
  return req.secure || protoStr.toLowerCase().includes('https');
}

function setSessionCookie(req: express.Request, res: express.Response, token: string) {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const attrs = isHttpsRequest(req)
    ? `Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=None; Partitioned`
    : `Path=/; Max-Age=${maxAgeSec}; HttpOnly; SameSite=Lax`;
  res.setHeader('Set-Cookie', `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; ${attrs}`);
}

function clearSessionCookie(req: express.Request, res: express.Response) {
  const attrs = isHttpsRequest(req)
    ? 'Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned'
    : 'Path=/; Max-Age=0; HttpOnly; SameSite=Lax';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE_NAME}=; ${attrs}`);
}

function extractSessionToken(req: express.Request): string | null {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const bearer = header.slice('Bearer '.length).trim();
    if (bearer) return bearer;
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  return cookieToken && cookieToken.trim() ? cookieToken.trim() : null;
}

function verifyCloudCsrfOrigin(req: express.Request, res: express.Response, next: express.NextFunction) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return next();
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return next();
  }
  const xRequestedWith = req.headers['x-requested-with'];
  if (xRequestedWith !== 'XMLHttpRequest') {
    return res.status(403).json({ ok: false, error: 'طلب غير مصرح به.' });
  }
  const rawOrigin = req.headers.origin || req.headers.referer;
  if (rawOrigin) {
    try {
      const originHost = new URL(String(rawOrigin)).host.toLowerCase().replace(/:(80|443)$/, '');
      const forwardedHost = req.headers['x-forwarded-host'];
      const rawTarget = String(
        (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) || req.headers.host || ''
      );
      const targetHost = rawTarget
        .split(',')[0]
        .trim()
        .toLowerCase()
        .replace(/:(80|443)$/, '');
      if (targetHost && originHost !== targetHost) {
        return res.status(403).json({ ok: false, error: 'مصدر الطلب غير مطابق.' });
      }
    } catch {
      return res.status(403).json({ ok: false, error: 'مصدر الطلب غير صالح.' });
    }
  }
  return next();
}

async function getAuthenticatedSession(
  req: express.Request
): Promise<{ accountId: string; staffMeta: StaffSessionMeta | null } | null> {
  const token = extractSessionToken(req);
  if (!token) return null;
  const tokenHash = sha256Hex(token);
  const match = await getValidSessionRecord(tokenHash);
  if (!match) return null;
  if (match.expiresAt - Date.now() < SESSION_TTL_MS / 2) {
    await extendSessionRecord(tokenHash, Date.now() + SESSION_TTL_MS).catch(() => {});
  }
  return {
    accountId: match.accountId,
    staffMeta: match.staffMeta ?? null,
  };
}

async function getAuthenticatedAccountId(req: express.Request): Promise<string | null> {
  const session = await getAuthenticatedSession(req);
  return session ? session.accountId : null;
}

async function revokeSession(req: express.Request) {
  const token = extractSessionToken(req);
  if (!token) return;
  await deleteSessionRecord(sha256Hex(token));
}

function generateStaffJoinCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const pick = (len: number) => {
    let out = '';
    for (let i = 0; i < len; i++) {
      out += alphabet[crypto.randomInt(0, alphabet.length)];
    }
    return out;
  };
  return `STF-${pick(4)}-${pick(4)}`;
}

function buildSanitizedPortalPayload(params: {
  partyId: string;
  state: Record<string, unknown>;
  syncedAt: string | null;
  isLiveCloud: boolean;
}) {
  const rawParties = Array.isArray(params.state.parties) ? params.state.parties : [];
  const party = rawParties.find(
    (p): p is Record<string, unknown> => Boolean(p && typeof p === 'object' && p.id === params.partyId)
  );
  if (!party) return null;

  const rawSettings =
    params.state.settings && typeof params.state.settings === 'object'
      ? (params.state.settings as Record<string, unknown>)
      : {};
  const rawInvoices = Array.isArray(params.state.invoices) ? params.state.invoices : [];
  const rawTransactions = Array.isArray(params.state.transactions) ? params.state.transactions : [];
  const rawReturns = Array.isArray(params.state.returns) ? params.state.returns : [];

  const invoices = rawInvoices
    .filter(
      (inv): inv is Record<string, unknown> =>
        Boolean(inv && typeof inv === 'object' && inv.partyId === params.partyId && inv.type !== 'quote')
    )
    .map((inv) => ({
      id: String(inv.id || ''),
      invoiceNumber: String(inv.invoiceNumber || ''),
      type: inv.type === 'purchase' ? 'purchase' : 'sale',
      date: String(inv.date || ''),
      dueDate: typeof inv.dueDate === 'string' ? inv.dueDate : undefined,
      items: Array.isArray(inv.items)
        ? inv.items.map((item: Record<string, unknown>) => ({
            productName: String(item.productName || ''),
            unit: String(item.unit || 'عدد'),
            spec: typeof item.spec === 'string' ? item.spec : undefined,
            note: typeof item.note === 'string' ? item.note : undefined,
            quantity: Number(item.quantity || 0),
            unitPriceIQD: Number(item.unitPriceIQD || 0),
            totalIQD: Number(item.totalIQD || 0),
          }))
        : [],
      subtotalIQD: Number(inv.subtotalIQD || 0),
      discountIQD: Number(inv.discountIQD || 0),
      totalIQD: Number(inv.totalIQD || 0),
      paidIQD: Number(inv.paidIQD || 0),
      remainingIQD: Number(inv.remainingIQD || 0),
      installments: Array.isArray(inv.installments) ? inv.installments : undefined,
      carrierName: typeof inv.carrierName === 'string' ? inv.carrierName : undefined,
      stutaNumber: typeof inv.stutaNumber === 'string' ? inv.stutaNumber : undefined,
      driverPhone: typeof inv.driverPhone === 'string' ? inv.driverPhone : undefined,
      dispatchStatus: typeof inv.dispatchStatus === 'string' ? inv.dispatchStatus : undefined,
      dispatchedAt: typeof inv.dispatchedAt === 'string' ? inv.dispatchedAt : undefined,
      deliveredAt: typeof inv.deliveredAt === 'string' ? inv.deliveredAt : undefined,
      receiverName: typeof inv.receiverName === 'string' ? inv.receiverName : undefined,
      deliveryNote: typeof inv.deliveryNote === 'string' ? inv.deliveryNote : undefined,
      notes: typeof inv.notes === 'string' ? inv.notes : undefined,
      createdAt: String(inv.createdAt || ''),
    }));

  const transactions = rawTransactions
    .filter(
      (tx): tx is Record<string, unknown> =>
        Boolean(tx && typeof tx === 'object' && tx.partyId === params.partyId)
    )
    .map((tx) => ({
      id: String(tx.id || ''),
      voucherNumber: typeof tx.voucherNumber === 'string' ? tx.voucherNumber : undefined,
      receiptNumber: typeof tx.receiptNumber === 'number' ? tx.receiptNumber : undefined,
      kind: String(tx.kind || ''),
      amountIQD: Number(tx.amountIQD || 0),
      title: String(tx.title || ''),
      notes: typeof tx.notes === 'string' ? tx.notes : undefined,
      date: String(tx.date || ''),
      createdAt: String(tx.createdAt || ''),
      previousBalanceIQD:
        typeof tx.previousBalanceIQD === 'number' ? tx.previousBalanceIQD : undefined,
      remainingBalanceAfterIQD:
        typeof tx.remainingBalanceAfterIQD === 'number' ? tx.remainingBalanceAfterIQD : undefined,
    }));

  const returnsList = rawReturns
    .filter(
      (ret): ret is Record<string, unknown> =>
        Boolean(ret && typeof ret === 'object' && ret.partyId === params.partyId)
    )
    .map((ret) => ({
      id: String(ret.id || ''),
      returnNumber: String(ret.returnNumber || ''),
      originalInvoiceNumber: String(ret.originalInvoiceNumber || ''),
      date: String(ret.date || ''),
      totalRefundIQD: Number(ret.totalRefundIQD || 0),
      refundMethod: ret.refundMethod === 'cash' ? 'cash' : 'credit_balance',
      items: Array.isArray(ret.items)
        ? ret.items.map((item: Record<string, unknown>) => ({
            productName: String(item.productName || ''),
            unit: String(item.unit || 'عدد'),
            quantity: Number(item.quantity || 0),
            unitPriceIQD: Number(item.unitPriceIQD || 0),
            totalIQD: Number(item.totalIQD || 0),
          }))
        : [],
    }));

  return {
    isLiveCloud: params.isLiveCloud,
    syncedAt: params.syncedAt,
    business: {
      businessName: String(rawSettings.businessName || 'الفريداوي للحديد والصلب'),
      businessSubtitle: String(rawSettings.businessSubtitle || ''),
      phone: String(rawSettings.phone || ''),
      address: String(rawSettings.address || ''),
      defaultCurrency: rawSettings.defaultCurrency === 'USD' ? 'USD' : 'IQD',
      usdToIqdRate: Number(rawSettings.usdToIqdRate || 1500),
    },
    party: {
      id: String(party.id || ''),
      name: String(party.name || ''),
      phone: String(party.phone || ''),
      cityOrArea: String(party.cityOrArea || ''),
      role: party.role === 'supplier' ? 'supplier' : 'customer',
      balanceIQD: Number(party.balanceIQD || 0),
      creditLimitIQD: typeof party.creditLimitIQD === 'number' ? party.creditLimitIQD : undefined,
      isVip: Boolean(party.isVip),
      vipTier: typeof party.vipTier === 'string' ? party.vipTier : undefined,
      lastActivityAt: String(party.lastActivityAt || ''),
    },
    invoices,
    transactions,
    returns: returnsList,
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  const httpServer = http.createServer(app);

  // Safe security event logger (never logs passwords, tokens, card digits, or full identifiers)
  const logSecurityEvent = (event: string, meta: Record<string, string | number | boolean>) => {
    console.warn(
      JSON.stringify({
        type: 'security_event',
        event,
        at: new Date().toISOString(),
        ...meta,
      })
    );
  };

  // Enforce security headers & HSTS; redirect HTTP -> HTTPS in production behind proxy
  app.use((req, res, next) => {
    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
    const isLoopbackHost =
      rawHost.startsWith('localhost') ||
      rawHost.startsWith('127.0.0.1') ||
      rawHost.startsWith('[::1]');
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    const isHttps = req.secure || forwardedProto === 'https';

    if (process.env.NODE_ENV === 'production' && forwardedProto === 'http' && rawHost && !isLoopbackHost) {
      return res.redirect(301, `https://${rawHost}${req.originalUrl}`);
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://accounts.google.com https://www.gstatic.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src 'self' data: blob: https:",
        "connect-src 'self' https: wss:",
        "frame-src 'self' https://accounts.google.com https://*.firebaseapp.com",
        "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com",
        "object-src 'none'",
        "base-uri 'self'",
      ].join('; ')
    );
    if (isHttps || process.env.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    return next();
  });

  // In-memory sliding-window rate limiter with periodic cleanup
  type RateBucket = { count: number; resetAt: number };
  const rateBuckets = new Map<string, RateBucket>();
  const authFailureBuckets = new Map<string, { count: number; lockedUntil: number; lastFailureAt: number }>();

  const AUTH_LOCKOUT_MAX_FAILURES = 5;
  const AUTH_LOCKOUT_MS = 60_000;

  const maskIdentifier = (raw: string): string => {
    const clean = raw.trim();
    if (!clean) return 'unknown';
    if (clean.includes('@')) return maskEmail(clean);
    if (clean.length <= 4) return '***';
    return `${clean.slice(0, 2)}***${clean.slice(-2)}`;
  };

  const cleanupBuckets = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of rateBuckets) {
      if (v.resetAt <= now) rateBuckets.delete(k);
    }
    for (const [k, v] of authFailureBuckets) {
      if (v.lockedUntil <= now && now - v.lastFailureAt > 15 * 60_000) authFailureBuckets.delete(k);
    }
  }, 5 * 60_000);
  cleanupBuckets.unref?.();

  const createRateLimiter = (opts: {
    windowMs: number;
    max: number;
    keyPrefix: string;
    message?: string;
    methods?: string[];
  }) => {
    const allowedMethods = opts.methods ? new Set(opts.methods.map((m) => m.toUpperCase())) : null;
    return (req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (allowedMethods && !allowedMethods.has(req.method.toUpperCase())) {
        return next();
      }
      const ip = req.ip || req.socket.remoteAddress || 'unknown';
      const key = `${opts.keyPrefix}:${ip}`;
      const now = Date.now();
      let bucket = rateBuckets.get(key);
      if (!bucket || bucket.resetAt <= now) {
        bucket = { count: 0, resetAt: now + opts.windowMs };
        rateBuckets.set(key, bucket);
      }
      bucket.count += 1;
      if (bucket.count > opts.max) {
        const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        logSecurityEvent('rate_limit_exceeded', {
          scope: opts.keyPrefix,
          ip,
          path: req.path,
          method: req.method,
        });
        return res.status(429).json({
          ok: false,
          error: opts.message || `تم تجاوز الحد المسموح للطلبات مؤقتاً. يرجى الانتظار ${retryAfterSec} ثانية.`,
        });
      }
      return next();
    };
  };

  const getAuthLockWaitSec = (lockKey: string): number => {
    const rec = authFailureBuckets.get(lockKey);
    if (!rec || rec.lockedUntil <= Date.now()) return 0;
    return Math.max(1, Math.ceil((rec.lockedUntil - Date.now()) / 1000));
  };

  const recordAuthFailure = (lockKey: string, event: string, ip: string, idPreview: string) => {
    const now = Date.now();
    const prev = authFailureBuckets.get(lockKey);
    const withinWindow = prev && now - prev.lastFailureAt < 10 * 60_000;
    const baseCount = withinWindow ? prev.count : 0;
    const nextCount = baseCount + 1;
    const lockedUntil = nextCount >= AUTH_LOCKOUT_MAX_FAILURES ? now + AUTH_LOCKOUT_MS : 0;
    authFailureBuckets.set(lockKey, {
      count: lockedUntil ? 0 : nextCount,
      lockedUntil,
      lastFailureAt: now,
    });
    logSecurityEvent(event, { ip, accountHint: idPreview, attempts: nextCount, locked: Boolean(lockedUntil) });
  };

  const clearAuthFailures = (lockKey: string) => {
    authFailureBuckets.delete(lockKey);
  };

  const requireAuthenticatedOwner = async (
    req: express.Request,
    res: express.Response,
    requireSettingsPerm = false
  ): Promise<{ ownerKey: string; accountId: string; staffMeta: StaffSessionMeta | null } | null> => {
    const session = await getAuthenticatedSession(req);
    if (!session?.accountId) {
      res.status(401).json({
        ok: false,
        error: 'يرجى تسجيل الدخول إلى الحساب السحابي أولاً لتنفيذ هذا الإجراء.',
      });
      return null;
    }
    if (requireSettingsPerm && session.staffMeta && !session.staffMeta.permissions.canManageSettings) {
      res.status(403).json({
        ok: false,
        error: 'لا تملك صلاحية إدارة هذا القسم. هذه العملية مخصصة للمدير أو صاحب الصلاحية.',
      });
      return null;
    }
    return {
      ownerKey: session.accountId,
      accountId: session.accountId,
      staffMeta: session.staffMeta,
    };
  };

  const apiGlobalLimiter = createRateLimiter({ windowMs: 60_000, max: 180, keyPrefix: 'api_global' });
  const authStrictLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 10,
    keyPrefix: 'auth_strict',
    message: 'تم تجاوز عدد محاولات الدخول المسموح بها. يرجى الانتظار دقيقة واحدة والمحاولة مجدداً.',
  });
  const otpLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 6,
    keyPrefix: 'otp',
    message: 'تم تجاوز حد طلبات رمز التحقق. يرجى الانتظار دقيقة واحدة.',
  });
  const paymentLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 8,
    keyPrefix: 'payment',
    message: 'تم تجاوز محاولات التحقق من الدفع. يرجى الانتظار دقيقة واحدة.',
  });
  const lookupLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 20,
    keyPrefix: 'lookup',
  });
  const apkUploadLimiter = createRateLimiter({
    windowMs: 5 * 60_000,
    max: 5,
    keyPrefix: 'apk_upload',
    methods: ['POST', 'DELETE'],
  });

  app.use('/api', apiGlobalLimiter);
  app.use(
    [
      '/api/cloud/login',
      '/api/cloud/register',
      '/api/cloud/staff/join',
      '/api/driver/auth/login',
      '/api/driver/auth/register',
    ],
    authStrictLimiter
  );
  app.use(['/api/cloud/email-otp/send', '/api/cloud/email-otp/verify'], otpLimiter);
  app.use(
    ['/api/cloud/masterkey/verify', '/api/cloud/cash/verify', '/api/cloud/cash-code/setup'],
    paymentLimiter
  );
  app.use('/api/publishing/apk', apkUploadLimiter);
  app.use('/api/driver/task/by-code', lookupLimiter);

  app.use(
    express.json({
      limit: '10mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );
  app.use('/api/cloud', verifyCloudCsrfOrigin);
  app.use('/api/ledger', verifyCloudCsrfOrigin);
  app.use('/api/portal', verifyCloudCsrfOrigin);
  app.use('/api/owner', verifyCloudCsrfOrigin);
  app.use('/api/driver', verifyCloudCsrfOrigin);
  app.use('/api/publishing', verifyCloudCsrfOrigin);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'alfuraidawi-steel-ledger' });
  });

  app.get('/api/firebase/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const user = await getOrCreateUser(uid, email);
      return res.json({ ok: true, user });
    } catch (error) {
      console.error('Failed to sync Firebase user:', error);
      return res.status(500).json({ ok: false, error: 'تعذر مزامنة بيانات المستخدم.' });
    }
  });

  // ================= PUBLIC STORE PRIVACY, SUPPORT & ANDROID ASSETLINKS =================

  app.get(['/privacy', '/privacy-policy'], async (req, res) => {
    try {
      const cfg = await readPublishingConfig();
      const origin = getRequestPublicOrigin(req);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.status(200).send(renderPrivacyAndSupportHtml(cfg, origin, 'privacy'));
    } catch (error) {
      console.error('Privacy page error:', error);
      return res.status(500).send('تعذر عرض صفحة سياسة الخصوصية.');
    }
  });

  app.get('/support', async (req, res) => {
    try {
      const cfg = await readPublishingConfig();
      const origin = getRequestPublicOrigin(req);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.status(200).send(renderPrivacyAndSupportHtml(cfg, origin, 'support'));
    } catch (error) {
      console.error('Support page error:', error);
      return res.status(500).send('تعذر عرض صفحة الدعم الفني.');
    }
  });

  app.get('/.well-known/assetlinks.json', async (_req, res) => {
    try {
      const cfg = await readPublishingConfig();
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      if (!cfg.sha256Fingerprints.length) {
        return res.status(200).json([]);
      }
      return res.status(200).json([
        {
          relation: ['delegate_permission/common.handle_all_urls'],
          target: {
            namespace: 'android_app',
            package_name: cfg.packageId,
            sha256_cert_fingerprints: cfg.sha256Fingerprints,
          },
        },
      ]);
    } catch (error) {
      console.error('AssetLinks error:', error);
      return res.status(500).json([]);
    }
  });

  app.get('/api/publishing/config', async (req, res) => {
    try {
      const cfg = await readPublishingConfig();
      const origin = getRequestPublicOrigin(req);
      return res.json({
        ok: true,
        config: cfg,
        urls: {
          origin,
          manifestUrl: `${origin}/manifest.webmanifest`,
          privacyUrl: `${origin}/privacy`,
          supportUrl: `${origin}/support`,
          assetLinksUrl: `${origin}/.well-known/assetlinks.json`,
        },
      });
    } catch (error) {
      console.error('Read publishing config error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر قراءة إعدادات النشر.' });
    }
  });

  app.put('/api/publishing/config', async (req, res) => {
    try {
      const ownerAuth = await requireAuthenticatedOwner(req, res, true);
      if (!ownerAuth) return;
      const current = await readPublishingConfig();
      const body = req.body || {};

      const packageId =
        typeof body.packageId === 'string' && body.packageId.trim()
          ? body.packageId.trim()
          : current.packageId;
      if (!/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(packageId)) {
        return res.status(400).json({
          ok: false,
          error: 'معرّف الحزمة غير صالح (مثال: iq.alfuraidawi.steel.ledger).',
        });
      }

      const publisherName =
        typeof body.publisherName === 'string' && body.publisherName.trim()
          ? body.publisherName.trim().slice(0, 120)
          : current.publisherName;

      const supportEmail =
        typeof body.supportEmail === 'string' && body.supportEmail.trim()
          ? body.supportEmail.trim().slice(0, 160)
          : current.supportEmail;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail)) {
        return res.status(400).json({
          ok: false,
          error: 'يرجى إدخال بريد إلكتروني صحيح للدعم الفني.',
        });
      }

      const supportPhone =
        typeof body.supportPhone === 'string'
          ? body.supportPhone.trim().slice(0, 40)
          : current.supportPhone;

      const windowsPublisherId =
        typeof body.windowsPublisherId === 'string'
          ? body.windowsPublisherId.trim().slice(0, 160)
          : current.windowsPublisherId;

      let customPublicUrl = current.customPublicUrl;
      if (typeof body.customPublicUrl === 'string') {
        const rawUrl = body.customPublicUrl.trim().replace(/\/+$/, '');
        if (!rawUrl) {
          customPublicUrl = '';
        } else {
          try {
            const parsed = new URL(rawUrl);
            if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
              return res.status(400).json({ ok: false, error: 'رابط النشر العام يجب أن يبدأ بـ https://' });
            }
            customPublicUrl = parsed.origin;
          } catch {
            return res.status(400).json({ ok: false, error: 'رابط النشر العام غير صالح.' });
          }
        }
      }

      let salesApkUrl = current.salesApkUrl;
      if (typeof body.salesApkUrl === 'string') {
        const normalized = sanitizeExternalHttpUrl(body.salesApkUrl);
        if (normalized === null) {
          return res.status(400).json({ ok: false, error: 'رابط ملف APK لتطبيق المبيعات غير صالح.' });
        }
        salesApkUrl = normalized;
      }

      let driverApkUrl = current.driverApkUrl;
      if (typeof body.driverApkUrl === 'string') {
        const normalized = sanitizeExternalHttpUrl(body.driverApkUrl);
        if (normalized === null) {
          return res.status(400).json({ ok: false, error: 'رابط ملف APK لتطبيق الناقل غير صالح.' });
        }
        driverApkUrl = normalized;
      }

      const appVersion =
        typeof body.appVersion === 'string' && body.appVersion.trim()
          ? body.appVersion.trim().slice(0, 24)
          : current.appVersion;

      let fingerprints = current.sha256Fingerprints;
      if (Array.isArray(body.sha256Fingerprints)) {
        const normalizedList: string[] = [];
        for (const item of body.sha256Fingerprints) {
          const rawStr = String(item || '').trim();
          if (!rawStr) continue;
          const norm = normalizeSha256Fingerprint(rawStr);
          if (!norm) {
            return res.status(400).json({
              ok: false,
              error: 'بصمة SHA-256 غير صالحة (يجب أن تتكون من 64 خانة ست عشرية).',
            });
          }
          if (!normalizedList.includes(norm)) {
            normalizedList.push(norm);
          }
        }
        fingerprints = normalizedList;
      }

      const updated: PublishingConfigRecord = {
        packageId,
        publisherName,
        supportEmail,
        supportPhone,
        windowsPublisherId,
        customPublicUrl,
        salesApkUrl,
        driverApkUrl,
        appVersion,
        sha256Fingerprints: fingerprints,
        updatedAt: new Date().toISOString(),
      };

      await writePublishingConfig(updated);
      const origin = updated.customPublicUrl || getRequestPublicOrigin(req);
      return res.json({
        ok: true,
        config: updated,
        urls: {
          origin,
          manifestUrl: `${origin}/manifest.webmanifest`,
          privacyUrl: `${origin}/privacy`,
          supportUrl: `${origin}/support`,
          assetLinksUrl: `${origin}/.well-known/assetlinks.json`,
        },
      });
    } catch (error) {
      console.error('Update publishing config error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر حفظ إعدادات النشر.' });
    }
  });

  app.get('/api/publishing/bundle.json', async (req, res) => {
    try {
      const cfg = await readPublishingConfig();
      const origin = cfg.customPublicUrl || getRequestPublicOrigin(req);
      const bundle = {
        generatedAt: new Date().toISOString(),
        appName: 'الفريداوي للحديد والصلب',
        shortName: 'الفريداوي',
        appUrl: origin,
        manifestUrl: `${origin}/manifest.webmanifest`,
        privacyPolicyUrl: `${origin}/privacy`,
        supportUrl: `${origin}/support`,
        assetLinksUrl: `${origin}/.well-known/assetlinks.json`,
        microsoftStore_pwabuilder: {
          packageId: cfg.packageId,
          publisherDisplayName: cfg.publisherName,
          publisherId: cfg.windowsPublisherId || 'CN=XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX',
          appVersion: `${cfg.appVersion.split('.').slice(0, 3).join('.')}.0`,
          manifestUrl: `${origin}/manifest.webmanifest`,
          privacyUrl: `${origin}/privacy`,
          supportUrl: `${origin}/support`,
          pwabuilderUrl: `https://www.pwabuilder.com/reportcard?site=${encodeURIComponent(origin)}`,
        },
        android_twa: {
          packageId: cfg.packageId,
          host: new URL(origin).host,
          name: 'الفريداوي للحديد والصلب',
          launcherName: 'الفريداوي',
          display: 'standalone',
          themeColor: '#050408',
          backgroundColor: '#050408',
          startUrl: '/',
          iconUrl: `${origin}/pwa-512x512.png`,
          maskableIconUrl: `${origin}/pwa-maskable-512x512.png`,
          webManifestUrl: `${origin}/manifest.webmanifest`,
          signingKey: {
            sha256Fingerprints: cfg.sha256Fingerprints,
          },
          assetLinks: cfg.sha256Fingerprints.length
            ? [
                {
                  relation: ['delegate_permission/common.handle_all_urls'],
                  target: {
                    namespace: 'android_app',
                    package_name: cfg.packageId,
                    sha256_cert_fingerprints: cfg.sha256Fingerprints,
                  },
                },
              ]
            : [],
        },
        capacitor_config: {
          appId: cfg.packageId,
          appName: 'الفريداوي للحديد والصلب',
          webDir: 'dist',
          bundledWebRuntime: false,
          ...(cfg.customPublicUrl
            ? {
                server: {
                  url: cfg.customPublicUrl,
                  cleartext: false,
                  androidScheme: 'https',
                },
              }
            : {}),
          android: {
            allowMixedContent: false,
            captureInput: true,
            backgroundColor: '#050408',
          },
        },
      };

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="alfuraidawi-store-pack.json"');
      return res.status(200).send(JSON.stringify(bundle, null, 2));
    } catch (error) {
      console.error('Publishing bundle error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر توليد حزمة إعدادات النشر.' });
    }
  });

  app.get('/api/publishing/build-apk.yml', async (_req, res) => {
    try {
      const cfg = await readPublishingConfig();
      const safePackageId = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(cfg.packageId)
        ? cfg.packageId
        : 'iq.alfuraidawi.steel.ledger';

      const capacitorJson = JSON.stringify(
        {
          appId: safePackageId,
          appName: 'الفريداوي للحديد والصلب',
          webDir: 'dist',
          bundledWebRuntime: false,
          android: {
            allowMixedContent: false,
            captureInput: true,
            backgroundColor: '#050408',
          },
        },
        null,
        2
      );

      const yaml = `name: Build Offline Android APK (${safePackageId})

on:
  workflow_dispatch:
  push:
    branches: [ main, master ]

jobs:
  build-android-apk:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up Node.js 22
        uses: actions/setup-node@v4
        with:
          node-version: '22'
          cache: 'npm'

      - name: Set up Java 21
        uses: actions/setup-java@v4
        with:
          distribution: 'temurin'
          java-version: '21'

      - name: Install dependencies and build Sales App ONLY bundle
        run: |
          npm ci --legacy-peer-deps || npm install --legacy-peer-deps
          npm run build
          rm -f dist/driver.html dist/driver-sw.js dist/driver-icon.svg dist/driver-*.png dist/*.ico

      - name: Initialize Capacitor Offline Android Shell
        run: |
          npm install --no-save @capacitor/core @capacitor/cli @capacitor/android
          cat <<'EOF' > capacitor.config.json
${capacitorJson.split('\n').map((l) => `          ${l}`).join('\n')}
          EOF
          rm -rf android
          npx cap add android
          for d in android/app/src/main/res/mipmap-*; do
            cp public/pwa-512x512.png "$d/ic_launcher.png" || true
            cp public/pwa-512x512.png "$d/ic_launcher_round.png" || true
            cp public/pwa-maskable-512x512.png "$d/ic_launcher_foreground.png" || true
          done
          npx cap sync android

      - name: Compile Android APK (Debug)
        working-directory: android
        run: |
          chmod +x gradlew
          ./gradlew assembleDebug

      - name: Upload Ready APK Artifact
        uses: actions/upload-artifact@v4
        with:
          name: alfuraidawi-sales-apk
          path: android/app/build/outputs/apk/debug/app-debug.apk
          retention-days: 30
`;

      res.setHeader('Content-Type', 'application/x-yaml; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="build-apk.yml"');
      return res.status(200).send(yaml);
    } catch (error) {
      console.error('Build APK YAML error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر توليد ملف البناء التلقائي للأندرويد.' });
    }
  });

  app.get('/api/publishing/build-driver-apk.yml', async (_req, res) => {
    try {
      const cfg = await readPublishingConfig();
      const basePkg = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(cfg.packageId)
        ? cfg.packageId
        : 'iq.alfuraidawi.steel.ledger';
      const driverPackageId = `${basePkg.split('.').slice(0, 2).join('.')}.driver`;

      const capacitorJson = JSON.stringify(
        {
          appId: driverPackageId,
          appName: 'ناقل الفريداوي',
          webDir: 'dist',
          bundledWebRuntime: false,
          android: {
            allowMixedContent: false,
            captureInput: true,
            backgroundColor: '#050408',
          },
        },
        null,
        2
      );

      const yaml = `name: Build Separate Driver APK (${driverPackageId})

on:
  workflow_dispatch:
  push:
    branches: [ main, master ]

jobs:
  build-driver-android-apk:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up Node.js 22
        uses: actions/setup-node@v4
        with:
          node-version: '22'
          cache: 'npm'

      - name: Set up Java 21
        uses: actions/setup-java@v4
        with:
          distribution: 'temurin'
          java-version: '21'

      - name: Install dependencies and isolate Driver App ONLY bundle
        run: |
          npm ci --legacy-peer-deps || npm install --legacy-peer-deps
          npm run build
          mv dist/driver.html dist/index.html
          rm -f dist/sw.js dist/manifest.webmanifest dist/pwa-*.png dist/apple-touch-icon.png dist/icon.svg dist/*.ico
          rm -rf dist/screenshots dist/widgets

      - name: Initialize Separate Capacitor Driver Android Shell
        run: |
          npm install --no-save @capacitor/core @capacitor/cli @capacitor/android
          cat <<'EOF' > capacitor.config.json
${capacitorJson.split('\n').map((l) => `          ${l}`).join('\n')}
          EOF
          rm -rf android
          npx cap add android
          for d in android/app/src/main/res/mipmap-*; do
            cp public/driver-512x512.png "$d/ic_launcher.png" || true
            cp public/driver-512x512.png "$d/ic_launcher_round.png" || true
            cp public/driver-maskable-512x512.png "$d/ic_launcher_foreground.png" || true
          done
          npx cap sync android

      - name: Compile Separate Driver APK (Debug)
        working-directory: android
        run: |
          chmod +x gradlew
          ./gradlew assembleDebug

      - name: Upload Separate Driver APK Artifact
        uses: actions/upload-artifact@v4
        with:
          name: alfuraidawi-driver-apk
          path: android/app/build/outputs/apk/debug/app-debug.apk
          retention-days: 30
`;

      res.setHeader('Content-Type', 'application/x-yaml; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="build-driver-apk.yml"');
      return res.status(200).send(yaml);
    } catch (error) {
      console.error('Build Driver APK YAML error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر توليد ملف بناء تطبيق الناقل المنفصل.' });
    }
  });

  // ================= DIRECT APK HOSTING & SELF-CONTAINED PACKAGED INSTALLERS =================

  async function buildApkStatusSummary(origin: string) {
    const cfg = await readPublishingConfig();
    const inspectApp = (appKind: 'sales' | 'driver', externalUrl: string) => {
      const filePath = getApkFilePath(appKind);
      let uploaded = false;
      let fileSizeBytes = 0;
      let updatedAt: string | null = null;
      try {
        if (fs.existsSync(filePath)) {
          const stat = fs.statSync(filePath);
          if (stat.isFile() && stat.size > 1024) {
            uploaded = true;
            fileSizeBytes = stat.size;
            updatedAt = stat.mtime.toISOString();
          }
        }
      } catch {
        uploaded = false;
      }
      const routePath =
        appKind === 'driver' ? '/download/alfuraidawi-driver.apk' : '/download/alfuraidawi-sales.apk';
      return {
        ready: uploaded || Boolean(externalUrl),
        source: uploaded ? ('server_file' as const) : externalUrl ? ('external_url' as const) : ('none' as const),
        uploaded,
        fileSizeBytes,
        updatedAt,
        externalUrl,
        directDownloadPath: routePath,
        directDownloadUrl: `${origin}${routePath}`,
      };
    };

    return {
      sales: inspectApp('sales', cfg.salesApkUrl),
      driver: inspectApp('driver', cfg.driverApkUrl),
    };
  }

  app.get('/api/publishing/apks/status', async (req, res) => {
    try {
      const origin = getRequestPublicOrigin(req);
      const status = await buildApkStatusSummary(origin);
      return res.json({ ok: true, apks: status });
    } catch (error) {
      console.error('APK status error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر قراءة حالة ملفات APK.' });
    }
  });

  app.post(
    '/api/publishing/apk/:app',
    express.raw({ type: '*/*', limit: '65mb' }),
    async (req, res) => {
      try {
        const ownerAuth = await requireAuthenticatedOwner(req, res, true);
        if (!ownerAuth) return;
        const appParam = req.params.app;
        if (appParam !== 'sales' && appParam !== 'driver') {
          return res.status(400).json({ ok: false, error: 'نوع التطبيق غير معروف.' });
        }
        const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        if (buf.length < 1024) {
          return res.status(400).json({ ok: false, error: 'حجم الملف صغير جداً ولا يمثل حزمة APK صالحة.' });
        }
        // Standard Android APK is a ZIP archive starting with PK\x03\x04
        if (!(buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04)) {
          return res.status(400).json({
            ok: false,
            error: 'الملف المرفوع ليس ملف APK صالحاً (يجب أن يبدأ بتوقيع حزمة APK/ZIP حقيقية).',
          });
        }
        fs.mkdirSync(APK_STORAGE_DIR, { recursive: true });
        const targetPath = getApkFilePath(appParam);
        fs.writeFileSync(targetPath, buf);
        const origin = getRequestPublicOrigin(req);
        const apks = await buildApkStatusSummary(origin);
        return res.json({ ok: true, apks });
      } catch (error) {
        console.error('APK upload error:', error);
        return res.status(500).json({ ok: false, error: 'تعذر حفظ ملف APK على الخادم.' });
      }
    }
  );

  app.delete('/api/publishing/apk/:app', async (req, res) => {
    try {
      const ownerAuth = await requireAuthenticatedOwner(req, res, true);
      if (!ownerAuth) return;
      const appParam = req.params.app;
      if (appParam !== 'sales' && appParam !== 'driver') {
        return res.status(400).json({ ok: false, error: 'نوع التطبيق غير معروف.' });
      }
      const targetPath = getApkFilePath(appParam);
      if (fs.existsSync(targetPath)) {
        fs.unlinkSync(targetPath);
      }
      const cfg = await readPublishingConfig();
      if (appParam === 'sales' && cfg.salesApkUrl) {
        await writePublishingConfig({ ...cfg, salesApkUrl: '', updatedAt: new Date().toISOString() });
      } else if (appParam === 'driver' && cfg.driverApkUrl) {
        await writePublishingConfig({ ...cfg, driverApkUrl: '', updatedAt: new Date().toISOString() });
      }
      const origin = getRequestPublicOrigin(req);
      const apks = await buildApkStatusSummary(origin);
      return res.json({ ok: true, apks });
    } catch (error) {
      console.error('APK delete error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر إزالة ملف APK.' });
    }
  });

  app.get('/download/alfuraidawi-sales.apk', async (_req, res) => {
    try {
      const localPath = getApkFilePath('sales');
      if (fs.existsSync(localPath) && fs.statSync(localPath).size > 1024) {
        res.setHeader('Content-Type', 'application/vnd.android.package-archive');
        res.setHeader('Content-Disposition', 'attachment; filename="alfuraidawi-sales.apk"');
        return res.sendFile(localPath);
      }
      const cfg = await readPublishingConfig();
      if (cfg.salesApkUrl) {
        return res.redirect(302, cfg.salesApkUrl);
      }
      return res.redirect(302, '/download?apk_pending=sales');
    } catch (error) {
      console.error('Download sales APK error:', error);
      return res.redirect(302, '/download?apk_pending=sales');
    }
  });

  app.get('/download/alfuraidawi-driver.apk', async (_req, res) => {
    try {
      const localPath = getApkFilePath('driver');
      if (fs.existsSync(localPath) && fs.statSync(localPath).size > 1024) {
        res.setHeader('Content-Type', 'application/vnd.android.package-archive');
        res.setHeader('Content-Disposition', 'attachment; filename="alfuraidawi-driver.apk"');
        return res.sendFile(localPath);
      }
      const cfg = await readPublishingConfig();
      if (cfg.driverApkUrl) {
        return res.redirect(302, cfg.driverApkUrl);
      }
      return res.redirect(302, '/download?apk_pending=driver');
    } catch (error) {
      console.error('Download driver APK error:', error);
      return res.redirect(302, '/download?apk_pending=driver');
    }
  });

  function collectBundledAssetsRecursively(distDir: string, entryHtml: string): string[] {
    const visited = new Set<string>();
    const queue: string[] = [];

    const extractAssetRefs = (text: string) => {
      for (const m of text.matchAll(/(?:^|["'`(\s=])(\/?assets\/[A-Za-z0-9_.\-/]+\.(?:js|css|woff2|woff|ttf|png|svg|jpg|webp))/g)) {
        if (m[1]) {
          const rel = m[1].replace(/^\/+/, '');
          if (!visited.has(rel)) {
            visited.add(rel);
            queue.push(rel);
          }
        }
      }
    };

    extractAssetRefs(entryHtml);
    while (queue.length > 0) {
      const rel = queue.shift()!;
      const fullPath = path.resolve(distDir, rel);
      if (
        fullPath.startsWith(distDir) &&
        fs.existsSync(fullPath) &&
        fs.statSync(fullPath).isFile() &&
        (rel.endsWith('.js') || rel.endsWith('.css'))
      ) {
        extractAssetRefs(fs.readFileSync(fullPath, 'utf8'));
      }
    }

    return Array.from(visited);
  }

  let pendingBuildPromise: Promise<void> | null = null;
  async function ensureBuiltDistForDownload(): Promise<string> {
    const distDir = path.resolve(__dirname, 'dist');
    const distDriverHtml = path.join(distDir, 'driver.html');
    const distIndexHtml = path.join(distDir, 'index.html');
    if (fs.existsSync(distIndexHtml) && fs.existsSync(distDriverHtml)) {
      return distDir;
    }
    if (!pendingBuildPromise) {
      pendingBuildPromise = execFileAsync('npm', ['run', 'build'], {
        cwd: __dirname,
        maxBuffer: 10 * 1024 * 1024,
      })
        .then(() => undefined)
        .finally(() => {
          pendingBuildPromise = null;
        });
    }
    await pendingBuildPromise;
    return distDir;
  }

  const DESKTOP_PACKAGE_TARGETS = new Set([
    'sales-app-setup.zip',
    'driver-app-setup.zip',
    'sales-pc.zip',
    'driver-pc.zip',
    'sales-portable.zip',
    'driver-portable.zip',
  ]);

  app.get('/api/download/package/:target', async (req, res) => {
    try {
      const target = req.params.target;
      if (!DESKTOP_PACKAGE_TARGETS.has(target)) {
        return res.status(404).json({ ok: false, error: 'الحزمة المطلوبة غير متوفرة.' });
      }

      const isDriver = target.startsWith('driver-');
      const distDir = await ensureBuiltDistForDownload();
      const htmlFile = isDriver ? path.join(distDir, 'driver.html') : path.join(distDir, 'index.html');
      if (!fs.existsSync(htmlFile)) {
        return res.status(404).json({ ok: false, error: 'تعذر تجهيز ملفات الحزمة المغلفة.' });
      }

      const appFolderName = isDriver ? 'AlFuraidawi-Driver-App' : 'AlFuraidawi-Sales-App';
      const installSubDir = isDriver ? 'DriverApp' : 'SalesApp';
      const appTitle = isDriver ? 'ناقل الفريداوي' : 'الفريداوي للحديد والصلب';
      const preferredPort = isDriver ? 47822 : 47821;
      const htmlContent = fs.readFileSync(htmlFile, 'utf8');
      const assetRels = collectBundledAssetsRecursively(distDir, htmlContent);

      const entries: Array<{ name: string; data: Buffer }> = [
        {
          name: `${appFolderName}/app/index.html`,
          data: Buffer.from(htmlContent, 'utf8'),
        },
      ];

      for (const rel of assetRels) {
        const fullAsset = path.resolve(distDir, rel);
        if (fullAsset.startsWith(distDir) && fs.existsSync(fullAsset) && fs.statSync(fullAsset).isFile()) {
          entries.push({
            name: `${appFolderName}/app/${rel}`,
            data: fs.readFileSync(fullAsset),
          });
        }
      }

      const staticNames = isDriver
        ? [
            'driver-icon.svg',
            'driver-192x192.png',
            'driver-512x512.png',
            'driver-maskable-512x512.png',
            'driver-apple-touch-icon.png',
            'driver-sw.js',
          ]
        : [
            'icon.svg',
            'favicon.ico',
            'apple-touch-icon.png',
            'pwa-192x192.png',
            'pwa-512x512.png',
            'pwa-maskable-512x512.png',
            'sw.js',
            'manifest.webmanifest',
          ];

      for (const sName of staticNames) {
        const fullStatic = path.resolve(distDir, sName);
        if (fullStatic.startsWith(distDir) && fs.existsSync(fullStatic) && fs.statSync(fullStatic).isFile()) {
          entries.push({
            name: `${appFolderName}/app/${sName}`,
            data: fs.readFileSync(fullStatic),
          });
        }
      }

      if (isDriver) {
        const offlineDriverManifest = {
          id: '/',
          name: 'ناقل الفريداوي — تطبيق الناقلين المنفصل',
          short_name: 'ناقل الفريداوي',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          dir: 'rtl',
          lang: 'ar',
          theme_color: '#050408',
          background_color: '#050408',
          icons: [
            { src: '/driver-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/driver-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          ],
        };
        entries.push({
          name: `${appFolderName}/app/driver-manifest.webmanifest`,
          data: Buffer.from(JSON.stringify(offlineDriverManifest, null, 2), 'utf8'),
        });
      }

      const icoPath = path.resolve(__dirname, 'public', isDriver ? 'driver-app.ico' : 'sales-app.ico');
      if (fs.existsSync(icoPath)) {
        entries.push({
          name: `${appFolderName}/app/app.ico`,
          data: fs.readFileSync(icoPath),
        });
      }

      // Zero-dependency Windows PowerShell .NET TcpListener offline app engine (UTF-8 BOM)
      const psHostScript = `\uFEFFparam([switch]$SkipLaunch)
$ErrorActionPreference = 'Stop'
$baseDir = Split-Path -Parent $PSScriptRoot
$appDir = Join-Path $baseDir 'app'
$port = ${preferredPort}
$profileDir = Join-Path $env:LOCALAPPDATA 'AlFuraidawi\\${installSubDir}\\Profile'
New-Item -ItemType Directory -Force -Path $profileDir | Out-Null

function Get-MimeType([string]$ext) {
  switch ($ext.ToLowerInvariant()) {
    '.html' { return 'text/html; charset=utf-8' }
    '.js' { return 'application/javascript; charset=utf-8' }
    '.mjs' { return 'application/javascript; charset=utf-8' }
    '.css' { return 'text/css; charset=utf-8' }
    '.json' { return 'application/json; charset=utf-8' }
    '.webmanifest' { return 'application/manifest+json; charset=utf-8' }
    '.png' { return 'image/png' }
    '.svg' { return 'image/svg+xml' }
    '.ico' { return 'image/x-icon' }
    '.jpg' { return 'image/jpeg' }
    '.woff2' { return 'font/woff2' }
    default { return 'application/octet-stream' }
  }
}

function Find-BrowserExe {
  $candidates = @(
    "$env:ProgramFiles\\Microsoft\\Edge\\Application\\msedge.exe",
    "\${env:ProgramFiles(x86)}\\Microsoft\\Edge\\Application\\msedge.exe",
    "$env:ProgramFiles\\Google\\Chrome\\Application\\chrome.exe",
    "\${env:ProgramFiles(x86)}\\Google\\Chrome\\Application\\chrome.exe"
  )
  foreach ($c in $candidates) {
    if ($c -and (Test-Path $c)) { return $c }
  }
  return $null
}

$listener = $null
try {
  $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $port)
  $listener.Start()
} catch {
  # If another instance of this app is already serving on the same fixed port, bring up window cleanly
  $browser = Find-BrowserExe
  $appUrl = "http://127.0.0.1:$port/"
  if ($browser) {
    Start-Process -FilePath $browser -ArgumentList @("--app=$appUrl", "--user-data-dir=\`"$profileDir\`"", "--new-window")
  } else {
    Start-Process $appUrl
  }
  exit 0
}

$browser = Find-BrowserExe
$appUrl = "http://127.0.0.1:$port/"
$browserProc = $null
if (-not $SkipLaunch) {
  if ($browser) {
    $browserProc = Start-Process -FilePath $browser -ArgumentList @("--app=$appUrl", "--user-data-dir=\`"$profileDir\`"", "--new-window", "--no-first-run") -PassThru
  } else {
    Start-Process $appUrl
  }
}

$idleSince = [DateTime]::UtcNow
try {
  while ($true) {
    if ($browserProc -and $browserProc.HasExited) {
      # Keep alive briefly in case Edge merged into an existing GPU process, otherwise exit
      if (([DateTime]::UtcNow - $idleSince).TotalSeconds -gt 20) { break }
    }
    if (-not $listener.Pending()) {
      Start-Sleep -Milliseconds 35
      continue
    }
    $idleSince = [DateTime]::UtcNow
    $client = $listener.AcceptTcpClient()
    try {
      $stream = $client.GetStream()
      $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::ASCII, $false, 1024, $true)
      $requestLine = $reader.ReadLine()
      if ([string]::IsNullOrWhiteSpace($requestLine)) { $client.Close(); continue }
      while ($true) {
        $line = $reader.ReadLine()
        if ([string]::IsNullOrEmpty($line)) { break }
      }
      $parts = $requestLine.Split(' ')
      $rawPath = if ($parts.Length -ge 2) { $parts[1] } else { '/' }
      $cleanPath = ($rawPath -split '\\?')[0]
      if ($cleanPath.StartsWith('/api/') -or $cleanPath.StartsWith('/download/')) {
        $offlineBody = [System.Text.Encoding]::UTF8.GetBytes('{"ok":false,"offline":true}')
        $offlineHdr = "HTTP/1.1 404 Not Found\`r\`nContent-Type: application/json; charset=utf-8\`r\`nContent-Length: $($offlineBody.Length)\`r\`nCache-Control: no-store\`r\`nConnection: close\`r\`n\`r\`n"
        $offlineHdrBytes = [System.Text.Encoding]::ASCII.GetBytes($offlineHdr)
        $stream.Write($offlineHdrBytes, 0, $offlineHdrBytes.Length)
        $stream.Write($offlineBody, 0, $offlineBody.Length)
        $stream.Flush()
        continue
      }
      $relPath = if ($cleanPath -eq '/' -or [string]::IsNullOrWhiteSpace($cleanPath)) { 'index.html' } else { $cleanPath.TrimStart('/') -replace '/', '\\' }
      $targetFile = [System.IO.Path]::GetFullPath((Join-Path $appDir $relPath))
      $rootFull = [System.IO.Path]::GetFullPath($appDir)
      if (-not $targetFile.StartsWith($rootFull) -or -not (Test-Path $targetFile -PathType Leaf)) {
        $targetFile = Join-Path $rootFull 'index.html'
      }
      $bytes = [System.IO.File]::ReadAllBytes($targetFile)
      $mime = Get-MimeType ([System.IO.Path]::GetExtension($targetFile))
      $header = "HTTP/1.1 200 OK\`r\`nContent-Type: $mime\`r\`nContent-Length: $($bytes.Length)\`r\`nCache-Control: no-store\`r\`nConnection: close\`r\`n\`r\`n"
      $headerBytes = [System.Text.Encoding]::ASCII.GetBytes($header)
      $stream.Write($headerBytes, 0, $headerBytes.Length)
      $stream.Write($bytes, 0, $bytes.Length)
      $stream.Flush()
    } catch {
      # Ignore transient socket close
    } finally {
      $client.Close()
    }
  }
} finally {
  if ($listener) { $listener.Stop() }
}
`;

      const psInstallScript = `\uFEFF$ErrorActionPreference = 'Stop'
$srcRoot = Split-Path -Parent $PSScriptRoot
$destRoot = Join-Path $env:LOCALAPPDATA 'AlFuraidawi\\${installSubDir}'
New-Item -ItemType Directory -Force -Path $destRoot | Out-Null
$destApp = Join-Path $destRoot 'app'
$destHost = Join-Path $destRoot 'host'
if (Test-Path $destApp) { Remove-Item $destApp -Recurse -Force }
if (Test-Path $destHost) { Remove-Item $destHost -Recurse -Force }
Copy-Item -Path (Join-Path $srcRoot 'app') -Destination $destApp -Recurse -Force
Copy-Item -Path (Join-Path $srcRoot 'host') -Destination $destHost -Recurse -Force

$silentVbs = Join-Path $destRoot 'host\\silent-launch.vbs'
$icoFile = Join-Path $destRoot 'app\\app.ico'
$wsh = New-Object -ComObject WScript.Shell

$deskDir = [Environment]::GetFolderPath('Desktop')
$startMenuDir = Join-Path ([Environment]::GetFolderPath('Programs')) 'AlFuraidawi'
New-Item -ItemType Directory -Force -Path $startMenuDir | Out-Null

foreach ($dir in @($deskDir, $startMenuDir)) {
  $lnkPath = Join-Path $dir '${appTitle}.lnk'
  $lnk = $wsh.CreateShortcut($lnkPath)
  $lnk.TargetPath = 'wscript.exe'
  $lnk.Arguments = '"' + $silentVbs + '"'
  $lnk.WorkingDirectory = $destRoot
  if (Test-Path $icoFile) { $lnk.IconLocation = $icoFile + ',0' }
  $lnk.Description = '${appTitle}'
  $lnk.Save()
}

Start-Process 'wscript.exe' -ArgumentList @('"' + $silentVbs + '"')
`;

      const silentVbs = `Set shell = CreateObject("WScript.Shell")\r\nSet fso = CreateObject("Scripting.FileSystemObject")\r\nhostDir = fso.GetParentFolderName(WScript.ScriptFullName)\r\npsPath = fso.BuildPath(hostDir, "app-host.ps1")\r\nshell.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & psPath & """", 0, False\r\n`;

      const runDirectBat = `@echo off\r\nwscript.exe "%~dp0host\\silent-launch.vbs"\r\n`;
      const installWinBat = `@echo off\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0host\\install.ps1"\r\n`;

      const macCommand = `#!/bin/bash
cd "$(dirname "$0")/app" || exit 1
PORT=${preferredPort}
python3 -m http.server "$PORT" --bind 127.0.0.1 >/dev/null 2>&1 &
PID=$!
sleep 0.4
if [ -d "/Applications/Microsoft Edge.app" ]; then
  open -na "Microsoft Edge" --args --app="http://127.0.0.1:$PORT/" --new-window
elif [ -d "/Applications/Google Chrome.app" ]; then
  open -na "Google Chrome" --args --app="http://127.0.0.1:$PORT/" --new-window
else
  open "http://127.0.0.1:$PORT/"
fi
wait $PID
`;

      const linuxShell = `#!/bin/bash
cd "$(dirname "$0")/app" || exit 1
PORT=${preferredPort}
python3 -m http.server "$PORT" --bind 127.0.0.1 >/dev/null 2>&1 &
PID=$!
sleep 0.4
if command -v google-chrome >/dev/null 2>&1; then
  google-chrome --app="http://127.0.0.1:$PORT/" --new-window
elif command -v chromium >/dev/null 2>&1; then
  chromium --app="http://127.0.0.1:$PORT/" --new-window
else
  xdg-open "http://127.0.0.1:$PORT/"
fi
wait $PID
`;

      const readmeTxt = `\uFEFFبرنامج ${appTitle} — الحزمة المغلفة الكاملة (بدون إنترنت وبدون روابط)
==================================================================

هذه الحزمة تحتوي على جميع ملفات البرنامج المجمّعة مسبقاً داخل مجلد (app) وتعمل محلياً بشكل مستقل تماماً:

1) فك ضغط الملف بالكامل في أي مكان على جهازك.
2) لتثبيت البرنامج نهائياً بأيقونته الخاصة في قائمة ابدأ وسطح المكتب:
   - شغّل الملف: تثبيت-البرنامج-على-الجهاز.bat
3) للتشغيل الفوري بدون تثبيت:
   - شغّل الملف: تشغيل-البرنامج-مباشرة.bat
4) لأجهزة ماك (macOS):
   - شغّل الملف: Run-MacOS.command
5) لأجهزة لينكس (Linux):
   - شغّل الملف: run-linux.sh
`;

      entries.push(
        { name: `${appFolderName}/host/app-host.ps1`, data: Buffer.from(psHostScript, 'utf8') },
        { name: `${appFolderName}/host/install.ps1`, data: Buffer.from(psInstallScript, 'utf8') },
        { name: `${appFolderName}/host/silent-launch.vbs`, data: Buffer.from(silentVbs, 'utf8') },
        { name: `${appFolderName}/تثبيت-البرنامج-على-الجهاز.bat`, data: Buffer.from(installWinBat, 'utf8') },
        { name: `${appFolderName}/تشغيل-البرنامج-مباشرة.bat`, data: Buffer.from(runDirectBat, 'utf8') },
        { name: `${appFolderName}/Run-MacOS.command`, data: Buffer.from(macCommand, 'utf8') },
        { name: `${appFolderName}/run-linux.sh`, data: Buffer.from(linuxShell, 'utf8') },
        { name: `${appFolderName}/README.txt`, data: Buffer.from(readmeTxt, 'utf8') }
      );

      const zipBuf = buildZipBuffer(entries);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${target}"`);
      return res.status(200).send(zipBuf);
    } catch (error) {
      console.error('Download package error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر تجهيز الحزمة المغلفة للتنزيل.' });
    }
  });

  // ================= PUBLIC CUSTOMER STATEMENT PORTAL (QR / SECRET LINK) =================

  app.post('/api/portal/create', async (req, res) => {
    try {
      const session = await getAuthenticatedSession(req);
      if (!session?.accountId) {
        return res.status(401).json({
          ok: false,
          error: 'يرجى تسجيل الدخول إلى الحساب السحابي أولاً لإنشاء رابط بوابة الزبون.',
        });
      }
      const accountId = session.accountId;
      const partyId = typeof req.body?.partyId === 'string' ? req.body.partyId.trim() : '';
      const partyName = typeof req.body?.partyName === 'string' ? req.body.partyName.trim().slice(0, 160) : '';
      const regenerate = Boolean(req.body?.regenerate);

      if (!partyId) {
        return res.status(400).json({ ok: false, error: 'معرّف الزبون مطلوب لإنشاء رابط البوابة.' });
      }

      if (regenerate) {
        await revokePortalLinksForParty({ accountId, partyId });
      }

      const existing = regenerate
        ? null
        : await findActivePortalLinkByParty({ accountId, partyId });

      const token = existing?.token || `ptl-${crypto.randomBytes(12).toString('hex')}`;
      const rawSnapshot =
        req.body?.fallbackSnapshot && typeof req.body.fallbackSnapshot === 'object'
          ? (req.body.fallbackSnapshot as Record<string, unknown>)
          : null;

      const sanitizedFallback = rawSnapshot
        ? buildSanitizedPortalPayload({
            partyId,
            state: rawSnapshot,
            syncedAt: new Date().toISOString(),
            isLiveCloud: Boolean(accountId),
          })
        : null;

      await upsertPortalLinkRecord({
        token,
        accountId,
        partyId,
        partyName: partyName || (sanitizedFallback?.party?.name ?? 'زبون'),
        fallbackSnapshot: sanitizedFallback as unknown as Record<string, unknown> | null,
        createdAt: existing?.createdAt || new Date().toISOString(),
      });

      const origin = getRequestPublicOrigin(req);
      return res.json({
        ok: true,
        token,
        portalUrl: `${origin}/?portal=${encodeURIComponent(token)}`,
        isLiveCloud: Boolean(accountId),
      });
    } catch (error) {
      console.error('Create portal link error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر إنشاء رابط بوابة الزبون حالياً.' });
    }
  });

  app.post('/api/portal/revoke', async (req, res) => {
    try {
      const session = await getAuthenticatedSession(req);
      if (!session?.accountId) {
        return res.status(401).json({
          ok: false,
          error: 'يرجى تسجيل الدخول إلى الحساب السحابي أولاً لإيقاف رابط البوابة.',
        });
      }
      const accountId = session.accountId;
      const partyId = typeof req.body?.partyId === 'string' ? req.body.partyId.trim() : '';
      if (!partyId) {
        return res.status(400).json({ ok: false, error: 'معرّف الزبون مطلوب لإيقاف الرابط.' });
      }
      await revokePortalLinksForParty({ accountId, partyId });
      return res.json({ ok: true });
    } catch (error) {
      console.error('Revoke portal link error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر إيقاف رابط البوابة حالياً.' });
    }
  });

  app.get('/api/portal/:token', lookupLimiter, async (req, res) => {
    try {
      const token = typeof req.params.token === 'string' ? req.params.token.trim() : '';
      if (!token) {
        return res.status(404).json({ ok: false, error: 'الرابط غير صالح.' });
      }
      const link = await getPortalLinkByToken(token);
      if (!link) {
        return res.status(404).json({
          ok: false,
          error: 'هذا الرابط غير صالح أو تم إيقافه من قِبل الإدارة.',
        });
      }

      if (link.accountId && isValidAccountId(link.accountId)) {
        const snapshot = await getAccountLedgerSnapshot(link.accountId);
        if (snapshot?.state) {
          const livePayload = buildSanitizedPortalPayload({
            partyId: link.partyId,
            state: snapshot.state,
            syncedAt: snapshot.syncedAt,
            isLiveCloud: true,
          });
          if (livePayload) {
            return res.json({ ok: true, data: livePayload });
          }
        }
      }

      if (link.fallbackSnapshot) {
        return res.json({ ok: true, data: link.fallbackSnapshot });
      }

      return res.status(404).json({
        ok: false,
        error: 'لا تتوفر بيانات كشف حساب لهذا الرابط حالياً.',
      });
    } catch (error) {
      console.error('Read portal data error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر تحميل كشف الحساب حالياً.' });
    }
  });

  // ================= SEPARATE DRIVER / CARRIER DELIVERY APP & LIVE NOTIFICATIONS =================

  const driverSseSubscribers = new Map<string, Set<express.Response>>();

  function broadcastDeliveryNotification(ownerKey: string, payload: Record<string, unknown>) {
    const clients = driverSseSubscribers.get(ownerKey);
    if (!clients || clients.size === 0) return;
    const dataStr = `event: delivery_update\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const clientRes of clients) {
      try {
        clientRes.write(dataStr);
      } catch {
        clients.delete(clientRes);
      }
    }
  }

  function generateDriverTripCode(): string {
    const num = crypto.randomInt(1000, 9999);
    const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const c1 = letters[crypto.randomInt(0, letters.length)];
    const c2 = letters[crypto.randomInt(0, letters.length)];
    return `${c1}${c2}-${num}`;
  }

  async function resolveDriverOwnerKey(req: express.Request): Promise<{
    ownerKey: string;
    accountId: string;
    staffMeta: StaffSessionMeta | null;
  } | null> {
    const session = await getAuthenticatedSession(req);
    if (!session?.accountId) return null;
    return {
      ownerKey: session.accountId,
      accountId: session.accountId,
      staffMeta: session.staffMeta ?? null,
    };
  }

  function sanitizeDriverTaskPublic(task: NonNullable<Awaited<ReturnType<typeof getDriverTaskByToken>>>) {
    return {
      token: task.token,
      driverCode: task.driverCode,
      invoiceId: task.invoiceId,
      invoiceNumber: task.invoiceNumber,
      partyName: task.partyName,
      partyPhone: task.partyPhone,
      cityOrArea: task.cityOrArea,
      businessName: task.businessName,
      businessPhone: task.businessPhone,
      carrierName: task.carrierName,
      stutaNumber: task.stutaNumber,
      driverPhone: task.driverPhone,
      assignedDriverId: task.assignedDriverId ?? null,
      itemsSummary: task.itemsSummary || [],
      status: task.status,
      receiverName: task.receiverName,
      deliveryNote: task.deliveryNote,
      driverProofPhoto: task.driverProofPhoto || null,
      dispatchedAt: task.dispatchedAt,
      deliveredAt: task.deliveredAt,
      createdAt: task.createdAt,
    };
  }

  function sanitizeDriverPhotoDataUrl(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (!/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) return '';
    if (trimmed.length > 500_000) return '';
    return trimmed;
  }

  function generateDriverWorkIdNumber(): string {
    const year = new Date().getFullYear();
    const num = String(crypto.randomInt(1000, 9999));
    return `FD-ID-${year}-${num}`;
  }

  function addOneYearIso(baseDate: Date): string {
    const exp = new Date(baseDate.getTime());
    exp.setFullYear(exp.getFullYear() + 1);
    return exp.toISOString();
  }

  function sanitizeDriverAccountPublic(row: StoredDriverAccount) {
    const status =
      row.status === 'active' || row.status === 'suspended' ? row.status : 'pending_approval';
    return {
      id: row.id,
      ownerKey: row.ownerKey,
      fullName: row.fullName,
      phone: row.phone,
      phoneDisplay: row.phoneDisplay || row.phone,
      hasPassword: Boolean(row.passwordHash),
      vehicleType: row.vehicleType,
      stutaNumber: row.stutaNumber,
      nationalId: row.nationalId,
      residenceCardNumber: row.residenceCardNumber,
      licenseNumber: row.licenseNumber,
      address: row.address,
      emergencyPhone: row.emergencyPhone,
      notes: row.notes,
      birthDate: row.birthDate || '',
      workLocation: row.workLocation || '',
      photoDataUrl: row.photoDataUrl || '',
      workIdNumber: row.workIdNumber || '',
      workIdIssuedAt: row.workIdIssuedAt ?? null,
      workIdExpiresAt: row.workIdExpiresAt ?? null,
      workIdFeeIQD: typeof row.workIdFeeIQD === 'number' ? row.workIdFeeIQD : 15000,
      workIdCompanyTitle: row.workIdCompanyTitle || 'هوية عمل شركة الفريداوي',
      ownerVerifiedInfo: Boolean(row.ownerVerifiedInfo),
      isApprovedByOwner: Boolean(row.isApprovedByOwner),
      status,
      registeredBy: row.registeredBy === 'driver' ? 'driver' : 'owner',
      approvedAt: row.approvedAt ?? null,
      lastLoginAt: row.lastLoginAt ?? null,
      createdAt: row.createdAt,
    };
  }

  function setDriverSessionCookie(req: express.Request, res: express.Response, token: string) {
    const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
    const attrs = isHttpsRequest(req)
      ? `Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=None; Partitioned`
      : `Path=/; Max-Age=${maxAgeSec}; HttpOnly; SameSite=Lax`;
    res.setHeader(
      'Set-Cookie',
      `${DRIVER_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; ${attrs}`
    );
  }

  function clearDriverSessionCookie(req: express.Request, res: express.Response) {
    const attrs = isHttpsRequest(req)
      ? 'Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned'
      : 'Path=/; Max-Age=0; HttpOnly; SameSite=Lax';
    res.setHeader('Set-Cookie', `${DRIVER_SESSION_COOKIE_NAME}=; ${attrs}`);
  }

  function extractDriverSessionToken(req: express.Request): string | null {
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[DRIVER_SESSION_COOKIE_NAME];
    if (cookieToken && cookieToken.trim()) return cookieToken.trim();
    const header = req.headers.authorization;
    if (header && header.startsWith('Bearer ')) {
      const bearer = header.slice('Bearer '.length).trim();
      if (bearer) return bearer;
    }
    return null;
  }

  async function createDriverSession(driverId: string): Promise<string> {
    const token = `drvses-${crypto.randomBytes(32).toString('hex')}`;
    await createDriverSessionRecord(sha256Hex(token), driverId, Date.now() + SESSION_TTL_MS);
    return token;
  }

  async function getAuthenticatedDriver(req: express.Request): Promise<StoredDriverAccount | null> {
    const token = extractDriverSessionToken(req);
    if (!token) return null;
    const tokenHash = sha256Hex(token);
    const session = await getValidDriverSessionRecord(tokenHash);
    if (!session) return null;
    if (session.expiresAt - Date.now() < SESSION_TTL_MS / 2) {
      await extendDriverSessionRecord(tokenHash, Date.now() + SESSION_TTL_MS).catch(() => {});
    }
    return getDriverAccountById(session.driverId);
  }

  async function requireAuthorizedDriver(
    req: express.Request
  ): Promise<
    | { ok: true; driver: StoredDriverAccount }
    | {
        ok: false;
        status: 401 | 403;
        code: 'DRIVER_AUTH_REQUIRED' | 'DRIVER_NOT_APPROVED' | 'DRIVER_SUSPENDED';
        error: string;
        driver?: StoredDriverAccount;
      }
  > {
    const driver = await getAuthenticatedDriver(req);
    if (!driver) {
      return {
        ok: false,
        status: 401,
        code: 'DRIVER_AUTH_REQUIRED',
        error: 'يرجى تسجيل الدخول أو إنشاء حساب ناقل أولاً.',
      };
    }
    if (driver.status === 'suspended') {
      return {
        ok: false,
        status: 403,
        code: 'DRIVER_SUSPENDED',
        error: 'تم إيقاف هذا الحساب مؤقتاً من قِبل التاجر.',
        driver,
      };
    }
    if (!driver.isApprovedByOwner || driver.status !== 'active') {
      return {
        ok: false,
        status: 403,
        code: 'DRIVER_NOT_APPROVED',
        error:
          'تطبيق الناقل مقفل حالياً — لن ينفتح حتى يضيف التاجر معلوماتك الكاملة ويفعّل حسابك من برنامجه.',
        driver,
      };
    }
    return { ok: true, driver };
  }

  async function ensureOwnerDriverShopCode(ownerKey: string): Promise<string> {
    const ownerCfgKey = `driver_shop_code_owner:${ownerKey}`;
    const existing = await readAppConfigValue<{ shopCode?: string }>(ownerCfgKey);
    if (existing?.shopCode && /^FD-[A-Z0-9]{4,8}$/.test(existing.shopCode)) {
      const reverseKey = `driver_owner_by_shop_code:${existing.shopCode}`;
      const reverse = await readAppConfigValue<{ ownerKey?: string }>(reverseKey);
      if (reverse?.ownerKey === ownerKey) {
        return existing.shopCode;
      }
    }

    const baseHash = sha256Hex(ownerKey).slice(0, 5).toUpperCase();
    let candidate = `FD-${baseHash}`;
    const collision = await readAppConfigValue<{ ownerKey?: string }>(
      `driver_owner_by_shop_code:${candidate}`
    );
    if (collision?.ownerKey && collision.ownerKey !== ownerKey) {
      candidate = `FD-${crypto.randomBytes(3).toString('hex').slice(0, 5).toUpperCase()}`;
    }

    await writeAppConfigValue(ownerCfgKey, { shopCode: candidate, ownerKey });
    await writeAppConfigValue(`driver_owner_by_shop_code:${candidate}`, {
      shopCode: candidate,
      ownerKey,
    });
    return candidate;
  }

  async function resolveOwnerKeyByShopCode(rawCode: string): Promise<string | null> {
    const normalized = String(rawCode || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, '');
    if (!normalized) return null;
    const mapped = await readAppConfigValue<{ ownerKey?: string }>(
      `driver_owner_by_shop_code:${normalized}`
    );
    return mapped?.ownerKey || null;
  }

  app.get('/driver-manifest.webmanifest', (_req, res) => {
    const driverManifest = {
      id: '/driver',
      name: 'ناقل الفريداوي — تطبيق الناقلين المنفصل',
      short_name: 'ناقل الفريداوي',
      description: 'تطبيق منفصل ومستقل بالكامل للسائقين والناقلين لتأكيد توصيل البضاعة وإشعار التاجر فوراً.',
      start_url: '/driver',
      scope: '/driver',
      display: 'standalone',
      display_override: ['standalone', 'minimal-ui'],
      orientation: 'portrait',
      dir: 'rtl',
      lang: 'ar',
      theme_color: '#050408',
      background_color: '#050408',
      categories: ['business', 'logistics', 'utilities'],
      prefer_related_applications: false,
      icons: [
        { src: '/driver-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/driver-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/driver-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    };
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    return res.status(200).send(JSON.stringify(driverManifest, null, 2));
  });

  // --- Owner Carrier Registry Endpoints ---

  app.get('/api/owner/drivers', async (req, res) => {
    try {
      const ownerAuth = await resolveDriverOwnerKey(req);
      if (!ownerAuth) {
        return res.status(401).json({ ok: false, error: 'يرجى تسجيل الدخول للسحابة لعرض سجل الناقلين.' });
      }
      const { ownerKey } = ownerAuth;
      const shopCode = await ensureOwnerDriverShopCode(ownerKey);
      const drivers = await listDriverAccountsForOwner(ownerKey);
      return res.json({
        ok: true,
        shopCode,
        drivers: drivers.map(sanitizeDriverAccountPublic),
      });
    } catch (error) {
      console.error('List owner drivers error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر جلب سجل الناقلين.' });
    }
  });

  app.post('/api/owner/drivers', async (req, res) => {
    try {
      const ownerAuth = await requireAuthenticatedOwner(req, res, true);
      if (!ownerAuth) return;
      const { ownerKey, accountId } = ownerAuth;
      const body = req.body || {};
      const fullName = typeof body.fullName === 'string' ? body.fullName.trim().slice(0, 120) : '';
      const rawPhone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 40) : '';
      const normalizedPhone = normalizePhone(rawPhone);
      if (fullName.length < 2) {
        return res.status(400).json({ ok: false, error: 'يرجى كتابة الاسم الكامل للناقل.' });
      }
      if (!isValidPhone(normalizedPhone)) {
        return res.status(400).json({ ok: false, error: 'يرجى إدخال رقم هاتف صحيح للناقل.' });
      }

      const existing = await findDriverAccountByOwnerAndPhone(ownerKey, normalizedPhone);
      if (existing) {
        return res.status(409).json({
          ok: false,
          error: 'رقم الهاتف هذا مسجل مسبقاً في قائمة الناقلين الخاصة بك. يمكنك تعديله من القائمة.',
        });
      }

      const rawPassword = typeof body.password === 'string' ? body.password.trim() : '';
      if (rawPassword && rawPassword.length < 4) {
        return res.status(400).json({
          ok: false,
          error: 'كلمة مرور الناقل يجب أن تتكون من 4 أحرف/أرقام على الأقل (أو اتركها فارغة ليحددها الناقل).',
        });
      }

      const approveNow = body.isApprovedByOwner !== false;
      const nowIso = new Date().toISOString();
      const saved = await upsertDriverAccountRecord({
        id: `drvacc-${crypto.randomUUID()}`,
        ownerKey,
        accountId,
        fullName,
        phone: normalizedPhone,
        phoneDisplay: rawPhone || normalizedPhone,
        passwordHash: rawPassword ? hashPassword(rawPassword) : '',
        vehicleType:
          typeof body.vehicleType === 'string' && body.vehicleType.trim()
            ? body.vehicleType.trim().slice(0, 60)
            : 'ستوتة',
        stutaNumber: typeof body.stutaNumber === 'string' ? body.stutaNumber.trim().slice(0, 60) : '',
        nationalId: typeof body.nationalId === 'string' ? body.nationalId.trim().slice(0, 60) : '',
        residenceCardNumber:
          typeof body.residenceCardNumber === 'string' ? body.residenceCardNumber.trim().slice(0, 60) : '',
        licenseNumber:
          typeof body.licenseNumber === 'string' ? body.licenseNumber.trim().slice(0, 60) : '',
        address: typeof body.address === 'string' ? body.address.trim().slice(0, 180) : '',
        emergencyPhone:
          typeof body.emergencyPhone === 'string' ? body.emergencyPhone.trim().slice(0, 40) : '',
        notes: typeof body.notes === 'string' ? body.notes.trim().slice(0, 300) : '',
        birthDate: typeof body.birthDate === 'string' ? body.birthDate.trim().slice(0, 40) : '',
        workLocation:
          typeof body.workLocation === 'string' ? body.workLocation.trim().slice(0, 140) : '',
        photoDataUrl: sanitizeDriverPhotoDataUrl(body.photoDataUrl),
        workIdNumber: '',
        workIdIssuedAt: null,
        workIdExpiresAt: null,
        workIdFeeIQD: 15000,
        workIdCompanyTitle: 'هوية عمل شركة الفريداوي',
        ownerVerifiedInfo: true,
        isApprovedByOwner: approveNow,
        status: approveNow ? 'active' : 'pending_approval',
        registeredBy: 'owner',
        approvedAt: approveNow ? nowIso : null,
        lastLoginAt: null,
        createdAt: nowIso,
      });

      const shopCode = await ensureOwnerDriverShopCode(ownerKey);
      return res.json({
        ok: true,
        shopCode,
        driver: sanitizeDriverAccountPublic(saved),
      });
    } catch (error) {
      console.error('Create owner driver error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر حفظ بيانات الناقل.' });
    }
  });

  app.put('/api/owner/drivers/:id', async (req, res) => {
    try {
      const ownerAuth = await requireAuthenticatedOwner(req, res, true);
      if (!ownerAuth) return;
      const { ownerKey, accountId } = ownerAuth;
      const driverId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      const existing = driverId ? await getDriverAccountById(driverId) : null;
      if (!existing || existing.ownerKey !== ownerKey) {
        return res.status(404).json({ ok: false, error: 'سجل الناقل غير موجود.' });
      }

      const body = req.body || {};
      const fullName =
        typeof body.fullName === 'string' && body.fullName.trim()
          ? body.fullName.trim().slice(0, 120)
          : existing.fullName;
      const rawPhone =
        typeof body.phone === 'string' && body.phone.trim()
          ? body.phone.trim().slice(0, 40)
          : existing.phoneDisplay || existing.phone;
      const normalizedPhone = normalizePhone(rawPhone);
      if (!isValidPhone(normalizedPhone)) {
        return res.status(400).json({ ok: false, error: 'رقم الهاتف غير صالح.' });
      }
      if (normalizedPhone !== existing.phone) {
        const conflict = await findDriverAccountByOwnerAndPhone(ownerKey, normalizedPhone);
        if (conflict && conflict.id !== existing.id) {
          return res.status(409).json({ ok: false, error: 'يوجد ناقل آخر مسجل بهذا الرقم.' });
        }
      }

      let passwordHash = existing.passwordHash;
      if (typeof body.password === 'string' && body.password.trim()) {
        const cleanPass = body.password.trim();
        if (cleanPass.length < 4) {
          return res.status(400).json({
            ok: false,
            error: 'كلمة المرور يجب أن تكون 4 أحرف أو أرقام على الأقل.',
          });
        }
        passwordHash = hashPassword(cleanPass);
      }

      const nextApproved =
        typeof body.isApprovedByOwner === 'boolean'
          ? body.isApprovedByOwner
          : existing.isApprovedByOwner;
      let nextStatus = existing.status;
      if (body.status === 'suspended') {
        nextStatus = 'suspended';
      } else if (nextApproved) {
        nextStatus = 'active';
      } else {
        nextStatus = 'pending_approval';
      }
      const nowIso = new Date().toISOString();

      const saved = await upsertDriverAccountRecord({
        id: existing.id,
        ownerKey,
        accountId: accountId ?? existing.accountId,
        fullName,
        phone: normalizedPhone,
        phoneDisplay: rawPhone,
        passwordHash,
        vehicleType:
          typeof body.vehicleType === 'string' ? body.vehicleType.trim().slice(0, 60) : existing.vehicleType,
        stutaNumber:
          typeof body.stutaNumber === 'string' ? body.stutaNumber.trim().slice(0, 60) : existing.stutaNumber,
        nationalId:
          typeof body.nationalId === 'string' ? body.nationalId.trim().slice(0, 60) : existing.nationalId,
        residenceCardNumber:
          typeof body.residenceCardNumber === 'string'
            ? body.residenceCardNumber.trim().slice(0, 60)
            : existing.residenceCardNumber,
        licenseNumber:
          typeof body.licenseNumber === 'string'
            ? body.licenseNumber.trim().slice(0, 60)
            : existing.licenseNumber,
        address: typeof body.address === 'string' ? body.address.trim().slice(0, 180) : existing.address,
        emergencyPhone:
          typeof body.emergencyPhone === 'string'
            ? body.emergencyPhone.trim().slice(0, 40)
            : existing.emergencyPhone,
        notes: typeof body.notes === 'string' ? body.notes.trim().slice(0, 300) : existing.notes,
        birthDate:
          typeof body.birthDate === 'string' ? body.birthDate.trim().slice(0, 40) : existing.birthDate,
        workLocation:
          typeof body.workLocation === 'string'
            ? body.workLocation.trim().slice(0, 140)
            : existing.workLocation,
        photoDataUrl:
          typeof body.photoDataUrl === 'string'
            ? sanitizeDriverPhotoDataUrl(body.photoDataUrl)
            : existing.photoDataUrl,
        workIdNumber: existing.workIdNumber,
        workIdIssuedAt: existing.workIdIssuedAt,
        workIdExpiresAt: existing.workIdExpiresAt,
        workIdFeeIQD: existing.workIdFeeIQD,
        workIdCompanyTitle: existing.workIdCompanyTitle,
        ownerVerifiedInfo: true,
        isApprovedByOwner: nextApproved && nextStatus === 'active',
        status: nextStatus,
        registeredBy: existing.registeredBy,
        approvedAt: nextApproved && nextStatus === 'active' ? existing.approvedAt || nowIso : null,
        lastLoginAt: existing.lastLoginAt,
        createdAt: existing.createdAt,
      });

      return res.json({ ok: true, driver: sanitizeDriverAccountPublic(saved) });
    } catch (error) {
      console.error('Update owner driver error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر تحديث بيانات الناقل.' });
    }
  });

  app.post('/api/owner/drivers/:id/issue-work-id', async (req, res) => {
    try {
      const ownerAuth = await requireAuthenticatedOwner(req, res, true);
      if (!ownerAuth) return;
      const { ownerKey, accountId } = ownerAuth;
      const driverId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      const existing = driverId ? await getDriverAccountById(driverId) : null;
      if (!existing || existing.ownerKey !== ownerKey) {
        return res.status(404).json({ ok: false, error: 'سجل الناقل غير موجود.' });
      }

      const body = req.body || {};
      const birthDate =
        typeof body.birthDate === 'string' ? body.birthDate.trim().slice(0, 40) : existing.birthDate;
      const workLocation =
        typeof body.workLocation === 'string' && body.workLocation.trim()
          ? body.workLocation.trim().slice(0, 140)
          : existing.workLocation || 'شركة الفريداوي للحديد والصلب';
      const photoDataUrl =
        typeof body.photoDataUrl === 'string' && body.photoDataUrl.trim()
          ? sanitizeDriverPhotoDataUrl(body.photoDataUrl)
          : existing.photoDataUrl;
      const fullName =
        typeof body.fullName === 'string' && body.fullName.trim().length >= 2
          ? body.fullName.trim().slice(0, 120)
          : existing.fullName;
      const nationalId =
        typeof body.nationalId === 'string' ? body.nationalId.trim().slice(0, 60) : existing.nationalId;
      const licenseNumber =
        typeof body.licenseNumber === 'string'
          ? body.licenseNumber.trim().slice(0, 60)
          : existing.licenseNumber;
      const vehicleType =
        typeof body.vehicleType === 'string' && body.vehicleType.trim()
          ? body.vehicleType.trim().slice(0, 60)
          : existing.vehicleType;
      const stutaNumber =
        typeof body.stutaNumber === 'string' ? body.stutaNumber.trim().slice(0, 60) : existing.stutaNumber;
      const address =
        typeof body.address === 'string' ? body.address.trim().slice(0, 180) : existing.address;

      if (!birthDate) {
        return res.status(400).json({ ok: false, error: 'يرجى إدخال المواليد (تاريخ الميلاد) للهوية.' });
      }
      if (!photoDataUrl) {
        return res.status(400).json({ ok: false, error: 'يرجى رفع صورة شخصية للسائق لإصدار الهوية.' });
      }

      const now = new Date();
      const issuedAtIso = now.toISOString();
      const expiresAtIso = addOneYearIso(now);
      const feeIQD = 15000;
      const companyTitle =
        typeof body.workIdCompanyTitle === 'string' && body.workIdCompanyTitle.trim()
          ? body.workIdCompanyTitle.trim().slice(0, 120)
          : 'هوية عمل شركة الفريداوي';
      const workIdNumber = existing.workIdNumber || generateDriverWorkIdNumber();

      const approveNow = body.approveDriver !== false;
      const saved = await upsertDriverAccountRecord({
        id: existing.id,
        ownerKey,
        accountId: accountId ?? existing.accountId,
        fullName,
        phone: existing.phone,
        phoneDisplay: existing.phoneDisplay,
        passwordHash: existing.passwordHash,
        vehicleType,
        stutaNumber,
        nationalId,
        residenceCardNumber: existing.residenceCardNumber,
        licenseNumber,
        address,
        emergencyPhone: existing.emergencyPhone,
        notes: existing.notes,
        birthDate,
        workLocation,
        photoDataUrl,
        workIdNumber,
        workIdIssuedAt: issuedAtIso,
        workIdExpiresAt: expiresAtIso,
        workIdFeeIQD: feeIQD,
        workIdCompanyTitle: companyTitle,
        ownerVerifiedInfo: true,
        isApprovedByOwner: approveNow ? true : existing.isApprovedByOwner,
        status: approveNow ? 'active' : existing.status,
        registeredBy: existing.registeredBy,
        approvedAt: approveNow ? existing.approvedAt || issuedAtIso : existing.approvedAt,
        lastLoginAt: existing.lastLoginAt,
        createdAt: existing.createdAt,
      });

      return res.json({ ok: true, driver: sanitizeDriverAccountPublic(saved) });
    } catch (error) {
      console.error('Issue driver work ID error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر إصدار هوية عمل السائق.' });
    }
  });

  app.delete('/api/owner/drivers/:id', async (req, res) => {
    try {
      const ownerAuth = await requireAuthenticatedOwner(req, res, true);
      if (!ownerAuth) return;
      const { ownerKey } = ownerAuth;
      const driverId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      if (!driverId) {
        return res.status(400).json({ ok: false, error: 'معرّف الناقل غير صالح.' });
      }
      const deleted = await deleteDriverAccountByOwner(ownerKey, driverId);
      if (!deleted) {
        return res.status(404).json({ ok: false, error: 'سجل الناقل غير موجود.' });
      }
      return res.json({ ok: true });
    } catch (error) {
      console.error('Delete owner driver error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر حذف الناقل.' });
    }
  });

  // --- Separate Driver App Authentication & Profile Endpoints ---

  app.get('/api/driver/auth/me', async (req, res) => {
    try {
      const driver = await getAuthenticatedDriver(req);
      if (!driver) {
        return res.json({
          ok: true,
          authenticated: false,
          authorized: false,
          driver: null,
        });
      }
      const authorized = Boolean(driver.isApprovedByOwner && driver.status === 'active');
      return res.json({
        ok: true,
        authenticated: true,
        authorized,
        driver: sanitizeDriverAccountPublic(driver),
      });
    } catch (error) {
      console.error('Driver auth me error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر التحقق من جلسة الناقل.' });
    }
  });

  app.post('/api/driver/auth/register', async (req, res) => {
    try {
      const body = req.body || {};
      const fullName = typeof body.fullName === 'string' ? body.fullName.trim().slice(0, 120) : '';
      const rawPhone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 40) : '';
      const normalizedPhone = normalizePhone(rawPhone);
      const password = typeof body.password === 'string' ? body.password.trim() : '';
      const rawShopCode = typeof body.shopCode === 'string' ? body.shopCode.trim() : '';

      if (fullName.length < 2) {
        return res.status(400).json({ ok: false, error: 'يرجى إدخال اسمك الكامل.' });
      }
      if (!isValidPhone(normalizedPhone)) {
        return res.status(400).json({ ok: false, error: 'يرجى إدخال رقم هاتف عراقي/صحيح.' });
      }
      if (password.length < 4) {
        return res.status(400).json({
          ok: false,
          error: 'كلمة المرور يجب أن تتكون من 4 أحرف أو أرقام على الأقل.',
        });
      }

      let resolvedOwnerKey: string | null = null;
      if (rawShopCode) {
        resolvedOwnerKey = await resolveOwnerKeyByShopCode(rawShopCode);
        if (!resolvedOwnerKey) {
          return res.status(404).json({
            ok: false,
            error: 'كود التاجر / المنشأة غير صحيح. تأكد من الكود الظاهر في برنامج التاجر.',
          });
        }
      }

      const matchesByPhone = resolvedOwnerKey
        ? (await findDriverAccountByOwnerAndPhone(resolvedOwnerKey, normalizedPhone))
          ? [(await findDriverAccountByOwnerAndPhone(resolvedOwnerKey, normalizedPhone))!]
          : []
        : await findDriverAccountsByPhone(normalizedPhone);

      if (matchesByPhone.length > 1 && !resolvedOwnerKey) {
        return res.status(400).json({
          ok: false,
          error: 'يوجد أكثر من متجر مسجل لهذا الرقم، يرجى إدخال كود التاجر للمتابعة.',
        });
      }

      const existing = matchesByPhone[0] ?? null;
      const nowIso = new Date().toISOString();

      if (existing) {
        if (existing.passwordHash) {
          return res.status(409).json({
            ok: false,
            error: 'هذا الحساب مفعّل بكلمة مرور بالفعل. انتقل إلى «تسجيل الدخول» أو تواصل مع التاجر.',
          });
        }

        // Owner pre-registered this carrier without a password: let driver claim/set password and merge info
        const updated = await upsertDriverAccountRecord({
          id: existing.id,
          ownerKey: existing.ownerKey,
          accountId: existing.accountId,
          fullName: existing.fullName || fullName,
          phone: existing.phone,
          phoneDisplay: existing.phoneDisplay || rawPhone || normalizedPhone,
          passwordHash: hashPassword(password),
          vehicleType:
            existing.vehicleType ||
            (typeof body.vehicleType === 'string' && body.vehicleType.trim()
              ? body.vehicleType.trim().slice(0, 60)
              : 'ستوتة'),
          stutaNumber:
            existing.stutaNumber ||
            (typeof body.stutaNumber === 'string' ? body.stutaNumber.trim().slice(0, 60) : ''),
          nationalId:
            existing.nationalId ||
            (typeof body.nationalId === 'string' ? body.nationalId.trim().slice(0, 60) : ''),
          residenceCardNumber:
            existing.residenceCardNumber ||
            (typeof body.residenceCardNumber === 'string'
              ? body.residenceCardNumber.trim().slice(0, 60)
              : ''),
          licenseNumber:
            existing.licenseNumber ||
            (typeof body.licenseNumber === 'string' ? body.licenseNumber.trim().slice(0, 60) : ''),
          address:
            existing.address ||
            (typeof body.address === 'string' ? body.address.trim().slice(0, 180) : ''),
          emergencyPhone:
            existing.emergencyPhone ||
            (typeof body.emergencyPhone === 'string' ? body.emergencyPhone.trim().slice(0, 40) : ''),
          notes:
            existing.notes ||
            (typeof body.notes === 'string' ? body.notes.trim().slice(0, 300) : ''),
          birthDate:
            existing.birthDate ||
            (typeof body.birthDate === 'string' ? body.birthDate.trim().slice(0, 40) : ''),
          workLocation:
            existing.workLocation ||
            (typeof body.workLocation === 'string' ? body.workLocation.trim().slice(0, 140) : ''),
          photoDataUrl:
            existing.photoDataUrl || sanitizeDriverPhotoDataUrl(body.photoDataUrl),
          workIdNumber: existing.workIdNumber,
          workIdIssuedAt: existing.workIdIssuedAt,
          workIdExpiresAt: existing.workIdExpiresAt,
          workIdFeeIQD: existing.workIdFeeIQD,
          workIdCompanyTitle: existing.workIdCompanyTitle,
          ownerVerifiedInfo: existing.ownerVerifiedInfo,
          // Reset approval when claiming a passwordless account so the owner confirms the new claimant
          isApprovedByOwner: false,
          status: 'pending_approval',
          registeredBy: existing.registeredBy,
          approvedAt: null,
          lastLoginAt: nowIso,
          createdAt: existing.createdAt,
        });

        const sessionToken = await createDriverSession(updated.id);
        setDriverSessionCookie(req, res, sessionToken);
        const authorized = Boolean(updated.isApprovedByOwner && updated.status === 'active');
        return res.json({
          ok: true,
          authenticated: true,
          authorized,
          driver: sanitizeDriverAccountPublic(updated),
        });
      }

      if (!resolvedOwnerKey) {
        return res.status(400).json({
          ok: false,
          error:
            'لإنشاء حساب جديد أدخل «كود التاجر»، أو اطلب من التاجر إضافة رقم هاتفك ومعلوماتك في برنامجه أولاً.',
        });
      }

      // Brand-new self-registration: LOCKED (isApprovedByOwner: false) until owner adds/verifies info and enables
      const created = await upsertDriverAccountRecord({
        id: `drvacc-${crypto.randomUUID()}`,
        ownerKey: resolvedOwnerKey,
        accountId: resolvedOwnerKey.startsWith('acc-') ? resolvedOwnerKey : null,
        fullName,
        phone: normalizedPhone,
        phoneDisplay: rawPhone || normalizedPhone,
        passwordHash: hashPassword(password),
        vehicleType:
          typeof body.vehicleType === 'string' && body.vehicleType.trim()
            ? body.vehicleType.trim().slice(0, 60)
            : 'ستوتة',
        stutaNumber: typeof body.stutaNumber === 'string' ? body.stutaNumber.trim().slice(0, 60) : '',
        nationalId: typeof body.nationalId === 'string' ? body.nationalId.trim().slice(0, 60) : '',
        residenceCardNumber:
          typeof body.residenceCardNumber === 'string' ? body.residenceCardNumber.trim().slice(0, 60) : '',
        licenseNumber:
          typeof body.licenseNumber === 'string' ? body.licenseNumber.trim().slice(0, 60) : '',
        address: typeof body.address === 'string' ? body.address.trim().slice(0, 180) : '',
        emergencyPhone:
          typeof body.emergencyPhone === 'string' ? body.emergencyPhone.trim().slice(0, 40) : '',
        notes: typeof body.notes === 'string' ? body.notes.trim().slice(0, 300) : '',
        birthDate: typeof body.birthDate === 'string' ? body.birthDate.trim().slice(0, 40) : '',
        workLocation:
          typeof body.workLocation === 'string' ? body.workLocation.trim().slice(0, 140) : '',
        photoDataUrl: sanitizeDriverPhotoDataUrl(body.photoDataUrl),
        workIdNumber: '',
        workIdIssuedAt: null,
        workIdExpiresAt: null,
        workIdFeeIQD: 15000,
        workIdCompanyTitle: 'هوية عمل شركة الفريداوي',
        ownerVerifiedInfo: false,
        isApprovedByOwner: false,
        status: 'pending_approval',
        registeredBy: 'driver',
        approvedAt: null,
        lastLoginAt: nowIso,
        createdAt: nowIso,
      });

      const sessionToken = await createDriverSession(created.id);
      setDriverSessionCookie(req, res, sessionToken);
      return res.json({
        ok: true,
        authenticated: true,
        authorized: false,
        driver: sanitizeDriverAccountPublic(created),
      });
    } catch (error) {
      console.error('Driver register error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر إنشاء حساب الناقل حالياً.' });
    }
  });

  app.post('/api/driver/auth/login', async (req, res) => {
    try {
      const body = req.body || {};
      const rawPhone = typeof body.phone === 'string' ? body.phone.trim() : '';
      const normalizedPhone = normalizePhone(rawPhone);
      const password = typeof body.password === 'string' ? body.password.trim() : '';
      const rawShopCode = typeof body.shopCode === 'string' ? body.shopCode.trim() : '';

      if (!isValidPhone(normalizedPhone) || !password) {
        return res.status(400).json({ ok: false, error: 'يرجى إدخال رقم الهاتف وكلمة المرور.' });
      }

      let candidates: StoredDriverAccount[];
      if (rawShopCode) {
        const resolvedOwner = await resolveOwnerKeyByShopCode(rawShopCode);
        if (!resolvedOwner) {
          return res.status(404).json({ ok: false, error: 'كود التاجر غير صحيح.' });
        }
        const one = await findDriverAccountByOwnerAndPhone(resolvedOwner, normalizedPhone);
        candidates = one ? [one] : [];
      } else {
        candidates = await findDriverAccountsByPhone(normalizedPhone);
      }

      const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
      const lockKey = `driver_login:${clientIp}:${normalizedPhone}`;
      const waitSec = getAuthLockWaitSec(lockKey);
      if (waitSec > 0) {
        return res.status(429).json({
          ok: false,
          error: `تم إيقاف محاولات الدخول مؤقتاً بسبب تكرار الخطأ. يرجى الانتظار ${waitSec} ثانية.`,
        });
      }

      if (candidates.length === 0) {
        recordAuthFailure(lockKey, 'driver_login_failed', clientIp, maskIdentifier(normalizedPhone));
        return res.status(401).json({
          ok: false,
          error: 'رقم الهاتف أو كلمة المرور غير صحيحة.',
        });
      }

      const matched = candidates.find((c) => c.passwordHash && verifyPassword(password, c.passwordHash));
      if (!matched) {
        recordAuthFailure(lockKey, 'driver_login_failed', clientIp, maskIdentifier(normalizedPhone));
        return res.status(401).json({
          ok: false,
          error: 'رقم الهاتف أو كلمة المرور غير صحيحة.',
        });
      }

      clearAuthFailures(lockKey);

      const nowIso = new Date().toISOString();
      const updated = await upsertDriverAccountRecord({
        ...matched,
        accountId: matched.accountId ?? null,
        approvedAt: matched.approvedAt ?? null,
        lastLoginAt: nowIso,
      });

      const sessionToken = await createDriverSession(updated.id);
      setDriverSessionCookie(req, res, sessionToken);
      const authorized = Boolean(updated.isApprovedByOwner && updated.status === 'active');

      return res.json({
        ok: true,
        authenticated: true,
        authorized,
        driver: sanitizeDriverAccountPublic(updated),
      });
    } catch (error) {
      console.error('Driver login error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر تسجيل الدخول حالياً.' });
    }
  });

  app.post('/api/driver/auth/logout', async (req, res) => {
    try {
      const token = extractDriverSessionToken(req);
      if (token) {
        await deleteDriverSessionRecord(sha256Hex(token));
      }
      clearDriverSessionCookie(req, res);
      return res.json({ ok: true });
    } catch (error) {
      console.error('Driver logout error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر تسجيل الخروج.' });
    }
  });

  app.put('/api/driver/profile', async (req, res) => {
    try {
      const existing = await getAuthenticatedDriver(req);
      if (!existing) {
        return res.status(401).json({ ok: false, error: 'يرجى تسجيل الدخول أولاً.' });
      }
      if (existing.status === 'suspended') {
        return res.status(403).json({ ok: false, error: 'تم إيقاف الحساب من الإدارة.' });
      }

      const body = req.body || {};
      const fullName =
        typeof body.fullName === 'string' && body.fullName.trim().length >= 2
          ? body.fullName.trim().slice(0, 120)
          : existing.fullName;

      // Driver can add/update his personal & vehicle details, NEVER self-approve
      const saved = await upsertDriverAccountRecord({
        id: existing.id,
        ownerKey: existing.ownerKey,
        accountId: existing.accountId ?? null,
        fullName,
        phone: existing.phone,
        phoneDisplay: existing.phoneDisplay,
        passwordHash: existing.passwordHash,
        vehicleType:
          typeof body.vehicleType === 'string' && body.vehicleType.trim()
            ? body.vehicleType.trim().slice(0, 60)
            : existing.vehicleType,
        stutaNumber:
          typeof body.stutaNumber === 'string'
            ? body.stutaNumber.trim().slice(0, 60)
            : existing.stutaNumber,
        nationalId:
          typeof body.nationalId === 'string'
            ? body.nationalId.trim().slice(0, 60)
            : existing.nationalId,
        residenceCardNumber:
          typeof body.residenceCardNumber === 'string'
            ? body.residenceCardNumber.trim().slice(0, 60)
            : existing.residenceCardNumber,
        licenseNumber:
          typeof body.licenseNumber === 'string'
            ? body.licenseNumber.trim().slice(0, 60)
            : existing.licenseNumber,
        address:
          typeof body.address === 'string' ? body.address.trim().slice(0, 180) : existing.address,
        emergencyPhone:
          typeof body.emergencyPhone === 'string'
            ? body.emergencyPhone.trim().slice(0, 40)
            : existing.emergencyPhone,
        notes: typeof body.notes === 'string' ? body.notes.trim().slice(0, 300) : existing.notes,
        birthDate:
          typeof body.birthDate === 'string' ? body.birthDate.trim().slice(0, 40) : existing.birthDate,
        workLocation:
          typeof body.workLocation === 'string'
            ? body.workLocation.trim().slice(0, 140)
            : existing.workLocation,
        photoDataUrl:
          typeof body.photoDataUrl === 'string'
            ? sanitizeDriverPhotoDataUrl(body.photoDataUrl) || existing.photoDataUrl
            : existing.photoDataUrl,
        workIdNumber: existing.workIdNumber,
        workIdIssuedAt: existing.workIdIssuedAt,
        workIdExpiresAt: existing.workIdExpiresAt,
        workIdFeeIQD: existing.workIdFeeIQD,
        workIdCompanyTitle: existing.workIdCompanyTitle,
        ownerVerifiedInfo: existing.ownerVerifiedInfo,
        isApprovedByOwner: existing.isApprovedByOwner,
        status: existing.status,
        registeredBy: existing.registeredBy,
        approvedAt: existing.approvedAt ?? null,
        lastLoginAt: existing.lastLoginAt ?? null,
        createdAt: existing.createdAt,
      });

      const authorized = Boolean(saved.isApprovedByOwner && saved.status === 'active');
      return res.json({
        ok: true,
        authorized,
        driver: sanitizeDriverAccountPublic(saved),
      });
    } catch (error) {
      console.error('Update driver profile error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر تحديث معلوماتك.' });
    }
  });

  app.get('/api/driver/my-tasks', async (req, res) => {
    try {
      const auth = await requireAuthorizedDriver(req);
      if (!auth.ok) {
        return res.status(auth.status).json({
          ok: false,
          code: auth.code,
          error: auth.error,
          driver: auth.driver ? sanitizeDriverAccountPublic(auth.driver) : null,
        });
      }

      const driver = auth.driver;
      const allOwnerTasks = await listDriverTasksForOwner(driver.ownerKey, 80);
      const mine = allOwnerTasks.filter((t) => {
        if (t.assignedDriverId) return t.assignedDriverId === driver.id;
        if (t.driverPhone) return normalizePhone(t.driverPhone) === driver.phone;
        if (t.carrierName) return t.carrierName.trim() === driver.fullName.trim();
        return false;
      });

      return res.json({
        ok: true,
        tasks: mine.map(sanitizeDriverTaskPublic),
      });
    } catch (error) {
      console.error('Driver my-tasks error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر جلب مهام التوصيل الخاصة بك.' });
    }
  });

  app.post('/api/driver/tasks', async (req, res) => {
    try {
      const ownerAuth = await requireAuthenticatedOwner(req, res, false);
      if (!ownerAuth) return;
      const { ownerKey, accountId } = ownerAuth;
      const body = req.body || {};
      const invoiceId = typeof body.invoiceId === 'string' ? body.invoiceId.trim() : '';
      const invoiceNumber = typeof body.invoiceNumber === 'string' ? body.invoiceNumber.trim() : '';
      const partyName = typeof body.partyName === 'string' ? body.partyName.trim().slice(0, 160) : '';
      if (!invoiceId || !invoiceNumber || !partyName) {
        return res.status(400).json({ ok: false, error: 'بيانات الفاتورة والزبون مطلوبة لإنشاء أمر الناقل.' });
      }

      const rawItems = Array.isArray(body.items) ? body.items : [];
      const itemsSummary: DriverTaskItemJson[] = rawItems.slice(0, 60).map((it: Record<string, unknown>) => ({
        productName: String(it?.productName || '').slice(0, 140),
        quantity: Number(it?.quantity || 0),
        ...(typeof it?.spec === 'string' && it.spec.trim() ? { spec: it.spec.trim().slice(0, 100) } : {}),
        ...(typeof it?.note === 'string' && it.note.trim() ? { note: it.note.trim().slice(0, 120) } : {}),
      }));

      const driverPhone =
        typeof body.driverPhone === 'string' ? body.driverPhone.trim().slice(0, 40) : '';
      let assignedDriverId: string | null =
        typeof body.assignedDriverId === 'string' && body.assignedDriverId.trim()
          ? body.assignedDriverId.trim()
          : null;
      if (assignedDriverId) {
        const drv = await getDriverAccountById(assignedDriverId);
        if (!drv || drv.ownerKey !== ownerKey) {
          assignedDriverId = null;
        }
      } else if (driverPhone) {
        const matched = await findDriverAccountByOwnerAndPhone(ownerKey, normalizePhone(driverPhone));
        if (matched) assignedDriverId = matched.id;
      }

      const existing = await findDriverTaskByOwnerAndInvoice(ownerKey, invoiceId);
      const token = existing?.token || `drv-${crypto.randomBytes(12).toString('hex')}`;
      const driverCode = existing?.driverCode || generateDriverTripCode();
      const allowedStatuses = new Set(['pending_load', 'loading', 'on_the_way', 'delivered']);
      const incomingStatus = typeof body.status === 'string' && allowedStatuses.has(body.status) ? body.status : null;
      const effectiveStatus = existing?.status === 'delivered' ? 'delivered' : incomingStatus || existing?.status || 'pending_load';

      const task = await upsertDriverTaskRecord({
        token,
        driverCode,
        ownerKey,
        accountId,
        invoiceId,
        invoiceNumber,
        partyName,
        partyPhone: typeof body.partyPhone === 'string' ? body.partyPhone.trim().slice(0, 40) : '',
        cityOrArea: typeof body.cityOrArea === 'string' ? body.cityOrArea.trim().slice(0, 120) : '',
        businessName:
          typeof body.businessName === 'string' && body.businessName.trim()
            ? body.businessName.trim().slice(0, 140)
            : 'الفريداوي للحديد والصلب',
        businessPhone: typeof body.businessPhone === 'string' ? body.businessPhone.trim().slice(0, 40) : '',
        carrierName:
          typeof body.carrierName === 'string' ? body.carrierName.trim().slice(0, 120) : existing?.carrierName || '',
        stutaNumber:
          typeof body.stutaNumber === 'string' ? body.stutaNumber.trim().slice(0, 60) : existing?.stutaNumber || '',
        driverPhone: driverPhone || existing?.driverPhone || '',
        assignedDriverId: assignedDriverId ?? existing?.assignedDriverId ?? null,
        itemsSummary,
        status: effectiveStatus,
        receiverName: existing?.receiverName || (typeof body.receiverName === 'string' ? body.receiverName.trim() : ''),
        deliveryNote: existing?.deliveryNote || (typeof body.deliveryNote === 'string' ? body.deliveryNote.trim() : ''),
        dispatchedAt: existing?.dispatchedAt || (typeof body.dispatchedAt === 'string' ? body.dispatchedAt : null),
        deliveredAt: existing?.deliveredAt || (typeof body.deliveredAt === 'string' ? body.deliveredAt : null),
        createdAt: existing?.createdAt || new Date().toISOString(),
      });

      const shopCode = await ensureOwnerDriverShopCode(ownerKey);
      const origin = getRequestPublicOrigin(req);
      return res.json({
        ok: true,
        shopCode,
        task: sanitizeDriverTaskPublic(task),
        driverUrl: `${origin}/driver?token=${encodeURIComponent(task.token)}&shop=${encodeURIComponent(shopCode)}`,
        driverHubUrl: `${origin}/driver?shop=${encodeURIComponent(shopCode)}`,
      });
    } catch (error) {
      console.error('Create driver task error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر إنشاء رابط تطبيق الناقل حالياً.' });
    }
  });

  app.get('/api/driver/task/by-code/:code', async (req, res) => {
    try {
      const auth = await requireAuthorizedDriver(req);
      if (!auth.ok) {
        return res.status(auth.status).json({
          ok: false,
          code: auth.code,
          error: auth.error,
          driver: auth.driver ? sanitizeDriverAccountPublic(auth.driver) : null,
        });
      }

      const code = typeof req.params.code === 'string' ? req.params.code.trim().toUpperCase() : '';
      if (!code || code.length < 4) {
        return res.status(400).json({ ok: false, error: 'يرجى إدخال كود الرحلة الصحيح (مثال: AB-1234).' });
      }
      const task = await getDriverTaskByCode(code);
      if (!task) {
        return res.status(404).json({ ok: false, error: 'لم يتم العثور على أمر توصيل بهذا الكود.' });
      }
      if (task.ownerKey !== auth.driver.ownerKey) {
        return res.status(403).json({
          ok: false,
          error: 'أمر التوصيل هذا لا يتبع للمتجر الذي فعّل حسابك.',
        });
      }
      if (task.assignedDriverId && task.assignedDriverId !== auth.driver.id) {
        return res.status(403).json({
          ok: false,
          error: 'أمر التوصيل هذا مخصص لناقل آخر.',
        });
      }
      return res.json({ ok: true, task: sanitizeDriverTaskPublic(task) });
    } catch (error) {
      console.error('Get driver task by code error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر البحث عن كود التوصيل.' });
    }
  });

  app.get('/api/driver/task/:token', async (req, res) => {
    try {
      const auth = await requireAuthorizedDriver(req);
      if (!auth.ok) {
        return res.status(auth.status).json({
          ok: false,
          code: auth.code,
          error: auth.error,
          driver: auth.driver ? sanitizeDriverAccountPublic(auth.driver) : null,
        });
      }

      const token = typeof req.params.token === 'string' ? req.params.token.trim() : '';
      if (!token) {
        return res.status(404).json({ ok: false, error: 'رابط أمر الناقل غير صالح.' });
      }
      const task = await getDriverTaskByToken(token);
      if (!task) {
        return res.status(404).json({ ok: false, error: 'أمر التوصيل غير موجود أو انتهت صلاحيته.' });
      }
      if (task.ownerKey !== auth.driver.ownerKey) {
        return res.status(403).json({
          ok: false,
          error: 'أمر التوصيل هذا لا يتبع للمتجر الذي فعّل حسابك.',
        });
      }
      if (task.assignedDriverId && task.assignedDriverId !== auth.driver.id) {
        return res.status(403).json({
          ok: false,
          error: 'أمر التوصيل هذا مخصص لناقل آخر.',
        });
      }
      return res.json({ ok: true, task: sanitizeDriverTaskPublic(task) });
    } catch (error) {
      console.error('Get driver task error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر قراءة بيانات الرحلة.' });
    }
  });

  app.post('/api/driver/task/:token/confirm', async (req, res) => {
    try {
      const auth = await requireAuthorizedDriver(req);
      if (!auth.ok) {
        return res.status(auth.status).json({
          ok: false,
          code: auth.code,
          error: auth.error,
          driver: auth.driver ? sanitizeDriverAccountPublic(auth.driver) : null,
        });
      }

      const token = typeof req.params.token === 'string' ? req.params.token.trim() : '';
      if (!token) {
        return res.status(404).json({ ok: false, error: 'معرّف الرحلة غير صالح.' });
      }
      const existing = await getDriverTaskByToken(token);
      if (!existing) {
        return res.status(404).json({ ok: false, error: 'أمر التوصيل غير موجود.' });
      }
      if (existing.ownerKey !== auth.driver.ownerKey) {
        return res.status(403).json({
          ok: false,
          error: 'غير مصرح لك بتحديث أمر توصيل لا يتبع لمتجرك.',
        });
      }
      if (existing.assignedDriverId && existing.assignedDriverId !== auth.driver.id) {
        return res.status(403).json({
          ok: false,
          error: 'غير مصرح لك بتحديث أمر توصيل مخصص لناقل آخر.',
        });
      }

      const body = req.body || {};
      const allowedStatuses = new Set(['loading', 'on_the_way', 'delivered']);
      const nextStatus = typeof body.status === 'string' && allowedStatuses.has(body.status) ? body.status : 'delivered';
      const nowIso = new Date().toISOString();

      const carrierName =
        typeof body.carrierName === 'string' && body.carrierName.trim()
          ? body.carrierName.trim().slice(0, 120)
          : existing.carrierName || auth.driver.fullName;
      const stutaNumber =
        typeof body.stutaNumber === 'string' && body.stutaNumber.trim()
          ? body.stutaNumber.trim().slice(0, 60)
          : existing.stutaNumber || auth.driver.stutaNumber;
      const receiverName =
        typeof body.receiverName === 'string' ? body.receiverName.trim().slice(0, 140) : existing.receiverName;
      const deliveryNote =
        typeof body.deliveryNote === 'string' ? body.deliveryNote.trim().slice(0, 260) : existing.deliveryNote;

      let proofPhoto: string | null | undefined = undefined;
      if (
        typeof body.proofPhoto === 'string' &&
        /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(body.proofPhoto) &&
        body.proofPhoto.length <= 750_000
      ) {
        proofPhoto = body.proofPhoto;
      }

      const updatedTask = await updateDriverTaskDeliveryStatus({
        token: existing.token,
        status: nextStatus,
        carrierName,
        stutaNumber,
        receiverName,
        deliveryNote,
        driverProofPhoto: proofPhoto,
        dispatchedAt:
          nextStatus === 'on_the_way' || nextStatus === 'delivered'
            ? existing.dispatchedAt || nowIso
            : existing.dispatchedAt,
        deliveredAt: nextStatus === 'delivered' ? nowIso : existing.deliveredAt,
      });

      if (!updatedTask) {
        return res.status(500).json({ ok: false, error: 'تعذر تحديث حالة التوصيل.' });
      }

      const driverDisplay = updatedTask.carrierName || auth.driver.fullName || 'الناقل';
      const stageText =
        nextStatus === 'loading'
          ? `بدأ ${driverDisplay} تحميل البضاعة (فاتورة #${updatedTask.invoiceNumber} — ${updatedTask.partyName})`
          : nextStatus === 'on_the_way'
            ? `انطلق ${driverDisplay} بالطريق لتوصيل فاتورة #${updatedTask.invoiceNumber} إلى ${updatedTask.partyName}`
            : `وصلت البضاعة وتم التسليم: أكد ${driverDisplay} استلام فاتورة #${updatedTask.invoiceNumber} (${updatedTask.partyName})${updatedTask.receiverName ? ` — المستلم: ${updatedTask.receiverName}` : ''}`;

      const notification = await createDeliveryNotificationRecord({
        id: `ntf-${crypto.randomBytes(10).toString('hex')}`,
        ownerKey: updatedTask.ownerKey,
        taskToken: updatedTask.token,
        invoiceId: updatedTask.invoiceId,
        invoiceNumber: updatedTask.invoiceNumber,
        partyName: updatedTask.partyName,
        carrierName: updatedTask.carrierName,
        stutaNumber: updatedTask.stutaNumber,
        receiverName: updatedTask.receiverName,
        deliveryNote: updatedTask.deliveryNote,
        proofPhoto: updatedTask.driverProofPhoto || null,
        eventType: nextStatus,
        message: stageText,
        createdAt: nowIso,
      });

      // Push live instant alert over SSE to the owner's main app
      broadcastDeliveryNotification(updatedTask.ownerKey, {
        notification,
        task: sanitizeDriverTaskPublic(updatedTask),
      });

      return res.json({
        ok: true,
        task: sanitizeDriverTaskPublic(updatedTask),
        notification,
      });
    } catch (error) {
      console.error('Driver confirm delivery error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر إرسال تأكيد الوصول للإدارة.' });
    }
  });

  app.get('/api/driver/notifications', async (req, res) => {
    try {
      const ownerAuth = await resolveDriverOwnerKey(req);
      if (!ownerAuth) {
        return res.status(401).json({ ok: false, error: 'يرجى تسجيل الدخول للسحابة لعرض الإشعارات.' });
      }
      const { ownerKey } = ownerAuth;
      const list = await listDeliveryNotificationsForOwner(ownerKey, 50);
      const unreadCount = list.filter((n) => !n.isRead).length;
      return res.json({ ok: true, notifications: list, unreadCount });
    } catch (error) {
      console.error('List delivery notifications error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر جلب إشعارات الناقلين.' });
    }
  });

  app.post('/api/driver/notifications/read', async (req, res) => {
    try {
      const ownerAuth = await resolveDriverOwnerKey(req);
      if (!ownerAuth) {
        return res.status(401).json({ ok: false, error: 'يرجى تسجيل الدخول للسحابة لتحديث الإشعارات.' });
      }
      const { ownerKey } = ownerAuth;
      const notificationId =
        typeof req.body?.notificationId === 'string' && req.body.notificationId.trim()
          ? req.body.notificationId.trim()
          : undefined;
      await markDeliveryNotificationsRead(ownerKey, notificationId);
      return res.json({ ok: true });
    } catch (error) {
      console.error('Mark delivery notifications read error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر تحديث حالة قراءة الإشعارات.' });
    }
  });

  app.get('/api/driver/stream', async (req, res) => {
    try {
      const ownerAuth = await resolveDriverOwnerKey(req);
      if (!ownerAuth) {
        return res.status(401).json({ ok: false, error: 'يرجى تسجيل الدخول للسحابة لفتح بث الإشعارات.' });
      }
      const { ownerKey } = ownerAuth;
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      let clients = driverSseSubscribers.get(ownerKey);
      if (!clients) {
        clients = new Set();
        driverSseSubscribers.set(ownerKey, clients);
      }
      clients.add(res);

      res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, ownerKey })}\n\n`);

      const heartbeat = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          clearInterval(heartbeat);
        }
      }, 25_000);

      req.on('close', () => {
        clearInterval(heartbeat);
        clients?.delete(res);
        if (clients && clients.size === 0) {
          driverSseSubscribers.delete(ownerKey);
        }
      });
    } catch (error) {
      console.error('Driver SSE stream error:', error);
      res.status(500).end();
    }
  });

  // ================= ISOLATED LEDGER SYNC ENDPOINTS =================

  app.get('/api/ledger', async (req, res) => {
    try {
      const session = await getAuthenticatedSession(req);
      const accountId = session?.accountId ?? null;
      if (!accountId) {
        return res.json({ initialized: false, isolated: true, state: null });
      }

      const account = await getCloudAccountById(accountId);
      if (!account) {
        return res.status(401).json({ initialized: false, isolated: true, state: null });
      }

      if (
        account.subscriptionStatus === 'cancelled' ||
        (account.expiresAt && account.expiresAt < todayIso())
      ) {
        return res.json({
          initialized: false,
          isolated: true,
          accountId,
          subscriptionInactive: true,
          state: null,
        });
      }

      if (!isValidAccountId(accountId)) {
        return res.status(400).json({ error: 'معرف الحساب غير صالح' });
      }

      const snapshot = await getAccountLedgerSnapshot(accountId);
      if (!snapshot || !snapshot.state) {
        return res.json({
          initialized: false,
          isolated: true,
          accountId,
          staffContext: session?.staffMeta ?? null,
          state: null,
        });
      }

      return res.json({
        initialized: true,
        isolated: true,
        accountId,
        staffContext: session?.staffMeta ?? null,
        syncedAt: snapshot.syncedAt ?? null,
        state: snapshot.state,
      });
    } catch (error) {
      console.error('Failed to read isolated ledger:', error);
      return res.status(500).json({ error: 'فشل في قراءة بيانات السحابة الخاصة بك' });
    }
  });

  app.put('/api/ledger', async (req, res) => {
    try {
      const session = await getAuthenticatedSession(req);
      const accountId = session?.accountId ?? null;
      if (!accountId) {
        return res.status(401).json({
          ok: false,
          error: 'غير مسجل الدخول للسحابة — البيانات محفوظة محلياً على جهازك فقط',
        });
      }

      const account = await getCloudAccountById(accountId);
      if (!account) {
        return res.status(401).json({ ok: false, error: 'الحساب السحابي غير موجود' });
      }

      if (
        account.subscriptionStatus === 'cancelled' ||
        (account.expiresAt && account.expiresAt < todayIso())
      ) {
        return res.status(402).json({
          ok: false,
          code:
            account.subscriptionStatus === 'cancelled'
              ? 'SUBSCRIPTION_CANCELLED'
              : 'SUBSCRIPTION_EXPIRED',
          error:
            account.subscriptionStatus === 'cancelled'
              ? 'تم إلغاء الاشتراك. تم حفظ التغييرات محلياً فقط.'
              : 'انتهت صلاحية اشتراك السحابة. تم حفظ التغييرات محلياً فقط.',
        });
      }

      const body = req.body;
      if (
        !body ||
        typeof body !== 'object' ||
        !Array.isArray(body.parties) ||
        !Array.isArray(body.products) ||
        !Array.isArray(body.invoices) ||
        !Array.isArray(body.transactions) ||
        !body.settings
      ) {
        return res.status(400).json({ error: 'بيانات السجل غير صالحة' });
      }

      if (!isValidAccountId(accountId)) {
        return res.status(400).json({ error: 'معرف الحساب غير صالح' });
      }

      let mergedSettings = {
        ...body.settings,
        cloudAccount: sanitizeAccount(account),
      };

      if (session?.staffMeta && !session.staffMeta.permissions.canManageSettings) {
        const existingSnapshot = await getAccountLedgerSnapshot(accountId);
        const existingSettings =
          existingSnapshot?.state?.settings && typeof existingSnapshot.state.settings === 'object'
            ? (existingSnapshot.state.settings as Record<string, unknown>)
            : null;
        if (existingSettings) {
          mergedSettings = {
            ...existingSettings,
            nextInvoiceSeq: body.settings.nextInvoiceSeq ?? existingSettings.nextInvoiceSeq,
            nextQuoteSeq: body.settings.nextQuoteSeq ?? existingSettings.nextQuoteSeq,
            nextReturnSeq: body.settings.nextReturnSeq ?? existingSettings.nextReturnSeq,
            nextVoucherSeq: body.settings.nextVoucherSeq ?? existingSettings.nextVoucherSeq,
            nextReceiptSeq: body.settings.nextReceiptSeq ?? existingSettings.nextReceiptSeq,
            cloudAccount: sanitizeAccount(account),
          };
        }
      }

      const syncedAt = new Date().toISOString();
      const sanitizedState = {
        ...body,
        settings: mergedSettings,
      };
      await saveAccountLedgerSnapshot(accountId, syncedAt, sanitizedState);
      return res.json({ ok: true, isolated: true, accountId, savedAt: syncedAt });
    } catch (error) {
      console.error('Failed to write isolated ledger:', error);
      return res.status(500).json({ error: 'فشل في حفظ البيانات السحابية' });
    }
  });

  // ================= CLOUD AUTH & EMAIL VERIFICATION SERVER =================

  app.get('/api/cloud/email-status', (_req, res) => {
    const status = getEmailServiceStatus();
    res.json({
      configured: status.configured,
      provider: status.provider,
      fromAddress: status.fromAddress,
      otpTtlSec: Math.floor(OTP_TTL_MS / 1000),
      resendCooldownSec: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000),
    });
  });

  // Meta WhatsApp Webhook Verification & Event Receiver (legacy webhook support)
  const handleWebhookVerify = (req: express.Request, res: express.Response) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const { verifyToken } = getWhatsAppConfig();

    if (mode === 'subscribe' && verifyToken && token === verifyToken) {
      return res.status(200).send(typeof challenge === 'string' ? challenge : '');
    }
    return res.sendStatus(403);
  };

  const handleWebhookReceive = async (req: express.Request, res: express.Response) => {
    const rawBody = (req as express.Request & { rawBody?: Buffer }).rawBody;
    const signatureHeader = req.headers['x-hub-signature-256'];
    const sig = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;

    if (!rawBody || !verifyWebhookSignature(rawBody, sig)) {
      logSecurityEvent('whatsapp_webhook_rejected', {
        ip: req.ip || req.socket.remoteAddress || 'unknown',
        hasBody: Boolean(rawBody),
        hasSignature: Boolean(sig),
      });
      return res.status(403).send('INVALID_SIGNATURE');
    }

    try {
      await processWhatsAppWebhookPayload(req.body);
    } catch (err) {
      console.error('WhatsApp webhook processing error:', err);
    }
    return res.status(200).send('EVENT_RECEIVED');
  };

  app.get('/webhook', handleWebhookVerify);
  app.post('/webhook', handleWebhookReceive);
  app.get('/api/whatsapp/webhook', handleWebhookVerify);
  app.post('/api/whatsapp/webhook', handleWebhookReceive);

  app.post('/api/cloud/email-otp/send', async (req, res) => {
    try {
      const normalizedEmail = normalizeEmail(req.body?.email);
      const purpose: PendingOtpRecord['purpose'] =
        req.body?.purpose === 'login' || req.body?.purpose === 'verify'
          ? req.body.purpose
          : 'register';

      if (!isValidEmailFormat(normalizedEmail)) {
        return res.status(400).json({
          ok: false,
          error: 'يرجى إدخال عنوان بريد إلكتروني صحيح (مثال: name@example.com).',
        });
      }

      const existing = await findCloudAccountByEmail(normalizedEmail);

      if (purpose === 'login' && !existing) {
        const providerCheck = detectEmailProvider();
        if (providerCheck === 'none') {
          return res.status(503).json({
            ok: false,
            code: 'EMAIL_NOT_CONFIGURED',
            error:
              'خادم البريد الإلكتروني غير مربوط بعد في إعدادات الأسرار (SMTP_HOST و SMTP_USER و SMTP_PASS أو RESEND_API_KEY). يمكنك الآن التسجيل والدخول بالبريد الإلكتروني وكلمة المرور مباشرة.',
          });
        }
        return res.json({
          ok: true,
          maskedEmail: maskEmail(normalizedEmail),
          expiresInSec: Math.floor(OTP_TTL_MS / 1000),
        });
      }

      if (purpose === 'register' && existing) {
        return res.status(409).json({
          ok: false,
          error: 'هذا البريد الإلكتروني مسجل مسبقاً، يمكنك التبديل إلى تبويب تسجيل الدخول.',
        });
      }

      const prevOtp = await getValidOtpByEmail(normalizedEmail);
      if (prevOtp && Date.now() - prevOtp.lastSentAt < OTP_RESEND_COOLDOWN_MS) {
        const waitSec = Math.ceil(
          (OTP_RESEND_COOLDOWN_MS - (Date.now() - prevOtp.lastSentAt)) / 1000
        );
        return res.status(429).json({
          ok: false,
          error: `يرجى الانتظار ${waitSec} ثانية قبل إعادة إرسال الرمز.`,
        });
      }

      const provider = detectEmailProvider();
      if (provider === 'none') {
        return res.status(503).json({
          ok: false,
          code: 'EMAIL_NOT_CONFIGURED',
          error:
            'خادم البريد الإلكتروني غير مربوط بعد في إعدادات الأسرار (SMTP_HOST و SMTP_USER و SMTP_PASS أو RESEND_API_KEY). يمكنك الآن التسجيل والدخول بالبريد الإلكتروني وكلمة المرور مباشرة.',
        });
      }

      const code = String(crypto.randomInt(100000, 1000000));
      const { hash, salt } = hashSecret(code);
      const challengeId = `otp-${crypto.randomUUID()}`;

      await upsertOtpRecord({
        challengeId,
        email: normalizedEmail,
        codeHash: hash,
        salt,
        purpose,
        expiresAt: Date.now() + OTP_TTL_MS,
        attempts: 0,
        lastSentAt: Date.now(),
      });

      let deliveryResult: { provider: EmailProvider; messageId: string | null };
      try {
        deliveryResult = await sendVerificationEmail(normalizedEmail, code, purpose);
      } catch (sendErr) {
        await deleteOtpByEmail(normalizedEmail).catch(() => {});
        console.error('Email OTP delivery failed:', sendErr);
        return res.status(502).json({
          ok: false,
          error: 'تعذر إرسال الرسالة عبر خادم البريد الإلكتروني، تأكد من صحة البريد وإعدادات الخادم.',
        });
      }

      return res.json({
        ok: true,
        challengeId,
        messageId: deliveryResult.messageId,
        provider: deliveryResult.provider,
        maskedEmail: maskEmail(normalizedEmail),
        expiresInSec: Math.floor(OTP_TTL_MS / 1000),
      });
    } catch (error) {
      console.error('Email OTP send error:', error);
      return res.status(500).json({ ok: false, error: 'حدث خطأ أثناء إرسال رمز التحقق.' });
    }
  });

  app.post('/api/cloud/email-otp/verify', async (req, res) => {
    try {
      const normalizedEmail = normalizeEmail(req.body?.email);
      const otpCode =
        typeof req.body?.otpCode === 'string' ? normalizeAsciiDigits(req.body.otpCode).trim() : '';

      if (!isValidEmailFormat(normalizedEmail)) {
        return res.status(400).json({ ok: false, error: 'البريد الإلكتروني غير صالح.' });
      }

      const check = await verifyOtpForEmail(normalizedEmail, otpCode);
      if (!check.ok) {
        return res.status(400).json({ ok: false, error: check.error });
      }

      const verificationToken = await createEmailVerificationProof(normalizedEmail);
      return res.json({
        ok: true,
        verificationToken,
        maskedEmail: maskEmail(normalizedEmail),
      });
    } catch (error) {
      console.error('Email OTP verify error:', error);
      return res.status(500).json({ ok: false, error: 'حدث خطأ أثناء التحقق من الرمز.' });
    }
  });

  app.post('/api/cloud/masterkey/verify', async (req, res) => {
    try {
      if (process.env.ALLOW_TEST_PAYMENTS !== 'true') {
        return res.status(503).json({
          ok: false,
          code: 'PAYMENT_GATEWAY_NOT_CONFIGURED',
          error:
            'الدفع المباشر ببطاقة الماستر كي غير مفعّل حالياً لعدم ربط بوابة دفع موثقة (Webhook). يرجى استخدام الدفع النقدي (كاش) حالياً.',
        });
      }
      const cardDigits = normalizeAsciiDigits(req.body?.cardNumber).replace(/\D/g, '');
      const cvvDigits = normalizeAsciiDigits(req.body?.cvv).replace(/\D/g, '');
      const holderName = String(req.body?.holderName || '').trim();

      if (holderName.length < 2) {
        return res.status(400).json({
          ok: false,
          error: 'يرجى إدخال اسم حامل بطاقة الماستر كي (حرفين على الأقل).',
        });
      }

      if (!isValidCardLuhn(cardDigits)) {
        return res.status(400).json({
          ok: false,
          error: 'رقم بطاقة الماستر كي غير صحيح. تأكد من إدخال الأرقام الـ 16 بدقة.',
        });
      }

      const expCheck = validateCardExpiry(req.body?.expiryMonth, req.body?.expiryYear);
      if (!expCheck.ok) {
        return res.status(400).json({ ok: false, error: expCheck.error });
      }

      if (cvvDigits.length < 3 || cvvDigits.length > 4) {
        return res.status(400).json({
          ok: false,
          error: 'رمز الأمان (CVV) يجب أن يتكون من 3 أو 4 أرقام خلف البطاقة.',
        });
      }

      const cardLast4 = cardDigits.slice(-4);
      const cardBrand = detectMasterKeyBrand(cardDigits);
      const { token, verifiedAt } = await createCardVerificationToken(cardLast4, cardBrand);

      return res.json({
        ok: true,
        cardVerificationToken: token,
        cardLast4,
        maskedCard: `•••• •••• •••• ${cardLast4}`,
        cardBrand,
        verifiedAt,
        expiresInSec: Math.floor(CARD_VERIFICATION_TTL_MS / 1000),
      });
    } catch (error) {
      console.error('MasterKey verify error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر التحقق من بطاقة الماستر كي حالياً.' });
    }
  });

  app.get('/api/cloud/cash-code/status', async (_req, res) => {
    try {
      const status = await getCashCodeStatus();
      return res.json({ ok: true, ...status });
    } catch (error) {
      console.error('Cash code status error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر قراءة حالة رمز الدفع النقدي.' });
    }
  });

  app.post('/api/cloud/cash-code/setup', async (req, res) => {
    try {
      const currentStatus = await getCashCodeStatus();
      if (currentStatus.configured) {
        return res.status(409).json({
          ok: false,
          error: 'رمز الدفع النقدي مضبوط مسبقاً ولا يمكن تغييره من الواجهة.',
        });
      }

      const rawCode = normalizeAsciiDigits(req.body?.cashCode).trim();
      if (rawCode.length < 4 || rawCode.length > 24) {
        return res.status(400).json({
          ok: false,
          error: 'يرجى إدخال رمز دفع نقدي يتكون من 4 أحرف أو أرقام على الأقل (حد أقصى 24).',
        });
      }

      const { hash, salt } = hashSecret(rawCode);
      await writeCashCodeConfig({
        codeHash: hash,
        salt,
        claimedAt: new Date().toISOString(),
      });

      return res.json({
        ok: true,
        configured: true,
        source: 'claimed',
      });
    } catch (error) {
      console.error('Cash code setup error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر حفظ رمز الدفع النقدي.' });
    }
  });

  app.post('/api/cloud/cash/verify', async (req, res) => {
    try {
      const clientKey = req.ip || 'unknown';
      const now = Date.now();
      const failure = cashVerifyFailures.get(clientKey);
      if (failure && failure.lockedUntil > now) {
        const waitSec = Math.ceil((failure.lockedUntil - now) / 1000);
        return res.status(429).json({
          ok: false,
          error: `تم تجاوز محاولات إدخال رمز الدفع النقدي. يرجى الانتظار ${waitSec} ثانية.`,
        });
      }

      const status = await getCashCodeStatus();
      if (!status.configured) {
        return res.status(400).json({
          ok: false,
          code: 'CASH_CODE_NOT_CONFIGURED',
          error: 'يرجى تعيين رمز اعتماد الدفع النقدي أولاً قبل التحقق.',
        });
      }

      const rawCode = normalizeAsciiDigits(req.body?.cashCode).trim();
      if (rawCode.length < 4) {
        return res.status(400).json({
          ok: false,
          error: 'يرجى إدخال رمز التحقق من الدفع النقدي (4 رموز على الأقل).',
        });
      }

      const matched = await verifyCashCodeSecret(rawCode);
      if (!matched) {
        const nextCount = (failure?.count ?? 0) + 1;
        cashVerifyFailures.set(clientKey, {
          count: nextCount,
          lockedUntil: nextCount >= CASH_VERIFY_MAX_FAILURES ? now + CASH_VERIFY_LOCKOUT_MS : 0,
        });
        return res.status(401).json({
          ok: false,
          error: 'رمز التحقق من الدفع النقدي غير صحيح.',
        });
      }

      cashVerifyFailures.delete(clientKey);
      const { token, verifiedAt } = await createCashVerificationToken();
      return res.json({
        ok: true,
        cashVerificationToken: token,
        verifiedAt,
        expiresInSec: Math.floor(CASH_VERIFICATION_TTL_MS / 1000),
      });
    } catch (error) {
      console.error('Cash payment verify error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر التحقق من رمز الدفع النقدي حالياً.' });
    }
  });

  app.post('/api/cloud/register', async (req, res) => {
    try {
      const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
      const rawPhone =
        typeof req.body?.phone === 'string' ? normalizeAsciiDigits(req.body.phone).trim() : '';
      const rawEmail = normalizeEmail(req.body?.email);
      const authMode = req.body?.authMode === 'code_only' ? 'code_only' : 'password';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const otpCode =
        typeof req.body?.otpCode === 'string' ? normalizeAsciiDigits(req.body.otpCode).trim() : '';
      const verificationToken =
        typeof req.body?.verificationToken === 'string' ? req.body.verificationToken.trim() : '';
      const paymentMethod: 'masterkey' | 'cash' =
        req.body?.paymentMethod === 'cash'
          ? 'cash'
          : req.body?.paymentMethod === 'masterkey' || !req.body?.paymentMethod
            ? 'masterkey'
            : ('invalid' as 'masterkey');

      if (fullName.length < 2) {
        return res.status(400).json({ ok: false, error: 'يرجى إدخال الاسم الكامل (حرفين على الأقل).' });
      }

      if (!isValidEmailFormat(rawEmail)) {
        return res.status(400).json({
          ok: false,
          error: 'يرجى إدخال عنوان بريد إلكتروني صحيح.',
        });
      }

      const normalizedPhone = rawPhone ? normalizePhone(rawPhone) : '';
      if (rawPhone && !isValidPhone(normalizedPhone)) {
        return res.status(400).json({
          ok: false,
          error: 'رقم الهاتف الاختياري غير صالح (مثال: 0770xxxxxxx).',
        });
      }

      if (authMode === 'password' && password.length < 6) {
        return res.status(400).json({
          ok: false,
          error: 'لحماية حسابك، يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.',
        });
      }

      if (authMode === 'code_only' && !verificationToken && !otpCode) {
        return res.status(400).json({
          ok: false,
          error: 'في وضع التحقق عبر الرمز فقط، يرجى إرسال وإدخال رمز التحقق المرسل لبريدك الإلكتروني.',
        });
      }

      const existingByEmail = await findCloudAccountByEmail(rawEmail);
      if (existingByEmail) {
        return res.status(409).json({
          ok: false,
          error: 'يوجد حساب مسجل مسبقاً بهذا البريد الإلكتروني، يرجى تسجيل الدخول.',
        });
      }
      if (normalizedPhone) {
        const existingByPhone = await findCloudAccountByPhone(normalizedPhone);
        if (existingByPhone) {
          return res.status(409).json({
            ok: false,
            error: 'رقم الهاتف المدخل مسجل مسبقاً لحساب آخر.',
          });
        }
      }

      if (paymentMethod !== 'masterkey' && paymentMethod !== 'cash') {
        return res.status(400).json({
          ok: false,
          error: 'طريقة الدفع غير صالحة. اختر الدفع النقدي (كاش) أو بطاقة الماستر كي.',
        });
      }

      const cardVerificationToken =
        typeof req.body?.cardVerificationToken === 'string'
          ? req.body.cardVerificationToken.trim()
          : '';
      const cashVerificationToken =
        typeof req.body?.cashVerificationToken === 'string'
          ? req.body.cashVerificationToken.trim()
          : '';

      if (paymentMethod === 'cash') {
        const peekedCash = await peekCashVerificationToken(cashVerificationToken);
        if (!peekedCash) {
          return res.status(400).json({
            ok: false,
            error: 'يرجى إتمام التحقق عبر رمز الدفع النقدي أولاً قبل تفعيل الاشتراك.',
          });
        }
      } else {
        const peekedCard = await peekCardVerificationToken(cardVerificationToken);
        if (!peekedCard) {
          return res.status(400).json({
            ok: false,
            error: 'يرجى إتمام التحقق من بطاقة الماستر كي أولاً قبل تفعيل الاشتراك.',
          });
        }
      }

      let emailVerified = false;
      if (verificationToken) {
        const proofValid = await consumeEmailVerificationProof(rawEmail, verificationToken);
        if (!proofValid) {
          return res.status(400).json({
            ok: false,
            error: 'انتهت صلاحية توثيق البريد الإلكتروني، يرجى التحقق مجدداً.',
          });
        }
        emailVerified = true;
      } else if (otpCode) {
        const otpCheck = await verifyOtpForEmail(rawEmail, otpCode);
        if (!otpCheck.ok) {
          return res.status(400).json({ ok: false, error: otpCheck.error });
        }
        emailVerified = true;
      } else {
        const pendingOtp = await getValidOtpByEmail(rawEmail);
        if (detectEmailProvider() !== 'none' && pendingOtp) {
          return res.status(400).json({
            ok: false,
            error: 'يرجى إدخال رمز التحقق المرسل إلى بريدك الإلكتروني لإتمام التوثيق.',
          });
        }
      }

      if (authMode === 'code_only' && !emailVerified) {
        return res.status(400).json({
          ok: false,
          error: 'يتطلب التسجيل بالرمز فقط توثيق البريد الإلكتروني برمز التحقق أولاً.',
        });
      }

      let paymentRef = '';
      let cardLast4: string | undefined;
      let cardBrand = 'دفع نقدي (كاش)';

      if (paymentMethod === 'cash') {
        const verifiedCash = await consumeCashVerificationToken(cashVerificationToken);
        if (!verifiedCash) {
          return res.status(400).json({
            ok: false,
            error: 'انتهت صلاحية رمز التحقق النقدي، يرجى إعادة التحقق من الرمز.',
          });
        }
        paymentRef = `CASH-${Date.now().toString(36).toUpperCase()}`;
      } else {
        const verifiedCard = await consumeCardVerificationToken(cardVerificationToken);
        if (!verifiedCard) {
          return res.status(400).json({
            ok: false,
            error: 'انتهت صلاحية التحقق من بطاقة الماستر كي، يرجى التحقق من البطاقة مجدداً.',
          });
        }
        paymentRef = `MK-${Date.now().toString(36).toUpperCase()}`;
        cardLast4 = verifiedCard.cardLast4;
        cardBrand = verifiedCard.cardBrand;
      }

      const today = todayIso();
      const expiresAt = addDaysIso(today, CLOUD_SUBSCRIPTION_DURATION_DAYS);
      const recordedAsExpense = Boolean(req.body?.recordAsExpense);

      const initialSubRecord: CloudSubscriptionRecord = {
        id: `sub-${crypto.randomUUID().slice(0, 8)}`,
        planName: CLOUD_SUBSCRIPTION_PLAN_NAME,
        amountIQD: CLOUD_SUBSCRIPTION_PRICE_IQD,
        durationDays: CLOUD_SUBSCRIPTION_DURATION_DAYS,
        activatedAt: today,
        expiresAt,
        type: 'activation',
        paymentMethod,
        paymentRef,
        cardLast4,
        cardBrand,
        cardVerified: true,
        recordedAsExpense,
      };
      const newAccount: StoredCloudAccount = {
        id: `acc-${crypto.randomUUID()}`,
        fullName,
        phone: normalizedPhone,
        phoneDisplay: rawPhone,
        email: rawEmail,
        passwordHash: authMode === 'password' ? hashPassword(password) : '',
        phoneVerified: false,
        emailVerified,
        createdAt: today,
        expiresAt,
        subscriptionStatus: 'active',
        subscriptionPlanName: CLOUD_SUBSCRIPTION_PLAN_NAME,
        subscriptionPriceIQD: CLOUD_SUBSCRIPTION_PRICE_IQD,
        subscriptionDurationDays: CLOUD_SUBSCRIPTION_DURATION_DAYS,
        subscriptionLastRenewedAt: today,
        subscriptionHistory: [initialSubRecord],
        devices: [
          {
            id: `dev-${Date.now().toString(36)}`,
            name: 'الجهاز الرئيسي الحالي',
            platform: 'متصفح الويب',
            addedAt: today,
          },
        ],
      };

      const savedAccount = await upsertCloudAccount(newAccount);
      const token = await createSession(savedAccount.id);
      setSessionCookie(req, res, token);

      return res.json({
        ok: true,
        token,
        account: sanitizeAccount(savedAccount),
      });
    } catch (error) {
      console.error('Register cloud error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر إنشاء الحساب السحابي.' });
    }
  });

  app.post('/api/cloud/login', async (req, res) => {
    try {
      const mode = req.body?.mode === 'email_otp' ? 'email_otp' : 'password';

      let account: StoredCloudAccount | null = null;

      if (mode === 'email_otp') {
        const normalizedEmail = normalizeEmail(req.body?.email);
        const otpCode =
          typeof req.body?.otpCode === 'string'
            ? normalizeAsciiDigits(req.body.otpCode).trim()
            : '';
        const verificationToken =
          typeof req.body?.verificationToken === 'string'
            ? req.body.verificationToken.trim()
            : '';

        if (!isValidEmailFormat(normalizedEmail)) {
          return res.status(400).json({ ok: false, error: 'يرجى إدخال بريد إلكتروني صحيح.' });
        }

        account = await findCloudAccountByEmail(normalizedEmail);
        if (!account) {
          return res.status(404).json({ ok: false, error: 'لا يوجد حساب مسجل بهذا البريد الإلكتروني.' });
        }

        if (verificationToken) {
          const proofValid = await consumeEmailVerificationProof(normalizedEmail, verificationToken);
          if (!proofValid) {
            return res.status(400).json({
              ok: false,
              error: 'انتهت صلاحية رمز التحقق، يرجى طلب رمز جديد.',
            });
          }
        } else {
          const otpCheck = await verifyOtpForEmail(normalizedEmail, otpCode);
          if (!otpCheck.ok) {
            return res.status(400).json({ ok: false, error: otpCheck.error });
          }
        }

        if (!account.emailVerified) {
          account.emailVerified = true;
          account = await upsertCloudAccount(account);
        }
      } else {
        const identifier =
          typeof req.body?.identifier === 'string'
            ? normalizeAsciiDigits(req.body.identifier).trim()
            : '';
        const password = typeof req.body?.password === 'string' ? req.body.password : '';

        if (!identifier || !password) {
          return res.status(400).json({
            ok: false,
            error: 'يرجى إدخال البريد الإلكتروني أو رقم الهاتف وكلمة المرور.',
          });
        }

        const lowerEmail = identifier.toLowerCase();
        const normalizedPhone = normalizePhone(identifier);
        const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
        const lockKey = `cloud_login:${clientIp}:${lowerEmail}`;
        const waitSec = getAuthLockWaitSec(lockKey);
        if (waitSec > 0) {
          return res.status(429).json({
            ok: false,
            error: `تم إيقاف محاولات الدخول مؤقتاً بسبب تكرار الخطأ. يرجى الانتظار ${waitSec} ثانية.`,
          });
        }

        account = await findCloudAccountByIdentifier(lowerEmail, normalizedPhone);

        if (!account || !account.passwordHash || !verifyPassword(password, account.passwordHash)) {
          recordAuthFailure(lockKey, 'cloud_login_failed', clientIp, maskIdentifier(lowerEmail));
          return res.status(401).json({
            ok: false,
            error: 'بيانات الدخول غير صحيحة.',
          });
        }
        clearAuthFailures(lockKey);
      }

      const token = await createSession(account.id);
      setSessionCookie(req, res, token);
      return res.json({
        ok: true,
        token,
        account: sanitizeAccount(account),
      });
    } catch (error) {
      console.error('Login cloud error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر تسجيل الدخول حالياً.' });
    }
  });

  app.get('/api/cloud/session', async (req, res) => {
    try {
      const session = await getAuthenticatedSession(req);
      if (!session) {
        return res.status(401).json({ ok: false, error: 'الجلسة غير نشطة.' });
      }
      const account = await getCloudAccountById(session.accountId);
      if (!account) {
        return res.status(404).json({ ok: false, error: 'الحساب غير موجود.' });
      }
      const snapshot = isValidAccountId(session.accountId)
        ? await getAccountLedgerSnapshot(session.accountId)
        : null;
      const sanitized = sanitizeAccount(account);
      return res.json({
        ok: true,
        account: session.staffMeta ? { ...sanitized, staffContext: session.staffMeta } : sanitized,
        staffContext: session.staffMeta ?? null,
        hasCloudSnapshot: Boolean(snapshot),
        lastSyncedAt: snapshot?.syncedAt ?? null,
      });
    } catch (error) {
      console.error('Cloud session error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر التحقق من الجلسة.' });
    }
  });

  // ================= MULTI-STAFF INVITES & LIVE DEVICE JOIN =================

  app.post('/api/cloud/staff/invite', async (req, res) => {
    try {
      const session = await getAuthenticatedSession(req);
      if (!session) {
        return res.status(401).json({ ok: false, error: 'يرجى تسجيل الدخول للسحابة أولاً.' });
      }
      if (session.staffMeta && !session.staffMeta.permissions.canManageSettings) {
        return res.status(403).json({
          ok: false,
          error: 'لا تملك صلاحية إنشاء أكواد ربط الموظفين.',
        });
      }

      const sellerId = typeof req.body?.sellerId === 'string' ? req.body.sellerId.trim() : '';
      const sellerName = typeof req.body?.sellerName === 'string' ? req.body.sellerName.trim().slice(0, 120) : '';
      const roleTitle = typeof req.body?.roleTitle === 'string' ? req.body.roleTitle.trim().slice(0, 120) : 'كاشير';
      const rawPerms = req.body?.permissions && typeof req.body.permissions === 'object' ? req.body.permissions : {};

      if (!sellerId || !sellerName) {
        return res.status(400).json({ ok: false, error: 'بيانات الموظف غير مكتملة.' });
      }

      const permissions: StaffPermissionsJson = {
        canCreateInvoice: Boolean(rawPerms.canCreateInvoice),
        canApplyDiscount: Boolean(rawPerms.canApplyDiscount),
        canProcessReturn: Boolean(rawPerms.canProcessReturn),
        canManageInventory: Boolean(rawPerms.canManageInventory),
        canViewReports: Boolean(rawPerms.canViewReports),
        canManageSettings: Boolean(rawPerms.canManageSettings),
      };

      const code = generateStaffJoinCode();
      const invite = await createStaffInviteRecord({
        code,
        accountId: session.accountId,
        sellerId,
        sellerName,
        roleTitle,
        permissions,
        createdAt: new Date().toISOString(),
      });

      return res.json({ ok: true, invite });
    } catch (error) {
      console.error('Create staff invite error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر توليد كود ربط الموظف.' });
    }
  });

  app.get('/api/cloud/staff/invites', async (req, res) => {
    try {
      const session = await getAuthenticatedSession(req);
      if (!session) {
        return res.status(401).json({ ok: false, error: 'يرجى تسجيل الدخول للسحابة أولاً.' });
      }
      if (session.staffMeta && !session.staffMeta.permissions.canManageSettings) {
        return res.status(403).json({
          ok: false,
          error: 'لا تملك صلاحية استعراض أكواد الموظفين.',
        });
      }
      const invites = await listStaffInvitesForAccount(session.accountId);
      return res.json({ ok: true, invites });
    } catch (error) {
      console.error('List staff invites error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر جلب أكواد ربط الموظفين.' });
    }
  });

  app.post('/api/cloud/staff/revoke', async (req, res) => {
    try {
      const session = await getAuthenticatedSession(req);
      if (!session) {
        return res.status(401).json({ ok: false, error: 'يرجى تسجيل الدخول للسحابة أولاً.' });
      }
      if (session.staffMeta && !session.staffMeta.permissions.canManageSettings) {
        return res.status(403).json({
          ok: false,
          error: 'لا تملك صلاحية إيقاف أكواد الموظفين.',
        });
      }
      const code = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
      if (!code) {
        return res.status(400).json({ ok: false, error: 'كود الربط مطلوب.' });
      }
      await revokeStaffInviteByCode(session.accountId, code);
      return res.json({ ok: true });
    } catch (error) {
      console.error('Revoke staff invite error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر إيقاف كود الربط.' });
    }
  });

  app.post('/api/cloud/staff/join', async (req, res) => {
    try {
      const code = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
      if (!code) {
        return res.status(400).json({ ok: false, error: 'يرجى إدخال كود ربط الموظف.' });
      }

      const invite = await getActiveStaffInviteByCode(code);
      if (!invite) {
        return res.status(404).json({ ok: false, error: 'كود الربط غير صحيح أو تم إيقافه من الإدارة.' });
      }

      const account = await getCloudAccountById(invite.accountId);
      if (!account) {
        return res.status(404).json({ ok: false, error: 'الحساب السحابي المرتبط غير موجود.' });
      }

      if (
        account.subscriptionStatus === 'cancelled' ||
        (account.expiresAt && account.expiresAt < todayIso())
      ) {
        return res.status(402).json({
          ok: false,
          error: 'اشتراك السحابة الرئيسي غير نشط حالياً. يرجى مراجعة المدير.',
        });
      }

      const staffMeta: StaffSessionMeta = {
        sellerId: invite.sellerId,
        sellerName: invite.sellerName,
        roleTitle: invite.roleTitle,
        permissions: invite.permissions,
      };

      const token = await createSession(account.id, staffMeta);
      setSessionCookie(req, res, token);

      const snapshot = isValidAccountId(account.id)
        ? await getAccountLedgerSnapshot(account.id)
        : null;
      const sanitized = sanitizeAccount(account);

      return res.json({
        ok: true,
        token,
        staffContext: staffMeta,
        account: { ...sanitized, staffContext: staffMeta },
        hasCloudSnapshot: Boolean(snapshot),
        lastSyncedAt: snapshot?.syncedAt ?? null,
      });
    } catch (error) {
      console.error('Staff join error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر تسجيل الدخول بكود الموظف.' });
    }
  });

  app.post('/api/cloud/verify-email', async (req, res) => {
    try {
      const session = await getAuthenticatedSession(req);
      if (!session?.accountId) {
        return res.status(401).json({ ok: false, error: 'انتهت جلسة الدخول، يرجى إعادة تسجيل الدخول.' });
      }
      if (session.staffMeta) {
        return res.status(403).json({ ok: false, error: 'هذا الإجراء مخصص لصاحب الحساب الرئيسي فقط.' });
      }
      const accountId = session.accountId;

      const normalizedEmail = normalizeEmail(req.body?.email);
      const otpCode =
        typeof req.body?.otpCode === 'string' ? normalizeAsciiDigits(req.body.otpCode).trim() : '';
      const verificationToken =
        typeof req.body?.verificationToken === 'string' ? req.body.verificationToken.trim() : '';

      if (!isValidEmailFormat(normalizedEmail)) {
        return res.status(400).json({ ok: false, error: 'يرجى إدخال بريد إلكتروني صحيح.' });
      }

      if (verificationToken) {
        const valid = await consumeEmailVerificationProof(normalizedEmail, verificationToken);
        if (!valid) {
          return res.status(400).json({ ok: false, error: 'انتهت صلاحية رمز التوثيق.' });
        }
      } else {
        const otpCheck = await verifyOtpForEmail(normalizedEmail, otpCode);
        if (!otpCheck.ok) {
          return res.status(400).json({ ok: false, error: otpCheck.error });
        }
      }

      const duplicate = await findCloudAccountByEmail(normalizedEmail);
      if (duplicate && duplicate.id !== accountId) {
        return res.status(409).json({ ok: false, error: 'هذا البريد الإلكتروني مرتبط بحساب آخر.' });
      }

      const target = await getCloudAccountById(accountId);
      if (!target) {
        return res.status(404).json({ ok: false, error: 'الحساب غير موجود.' });
      }

      target.email = normalizedEmail;
      target.emailVerified = true;
      const saved = await upsertCloudAccount(target);

      return res.json({ ok: true, account: sanitizeAccount(saved) });
    } catch (error) {
      console.error('Verify email error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر توثيق البريد الإلكتروني.' });
    }
  });

  // ================= GOOGLE ACCOUNT DIRECT LINKING & APPROVAL =================

  const GOOGLE_CLIENT_ID_REGEX = /^[0-9]+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/;

  const getFirebaseAppletOAuthClientId = (): string => {
    const id = String(firebaseConfig?.oAuthClientId || '').trim();
    return GOOGLE_CLIENT_ID_REGEX.test(id) ? id : '';
  };

  const getRawGoogleClientId = (): string =>
    (process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '').trim();

  const getAllowedGoogleClientIds = (): string[] => {
    const ids = new Set<string>();
    const firebaseClientId = getFirebaseAppletOAuthClientId();
    if (firebaseClientId) ids.add(firebaseClientId);
    const envClientId = getRawGoogleClientId();
    if (GOOGLE_CLIENT_ID_REGEX.test(envClientId)) ids.add(envClientId);
    return Array.from(ids);
  };

  async function verifyGoogleProfileWithGoogle(params: {
    accessToken?: string;
    idToken?: string;
    expectedClientIds: string[];
  }): Promise<{
    sub: string;
    email: string;
    name: string;
    picture?: string;
  }> {
    const { accessToken, idToken, expectedClientIds } = params;

    if (accessToken) {
      const tokenInfoRes = await fetch(
        `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(accessToken)}`
      );
      if (!tokenInfoRes.ok) {
        throw new Error('تعذر التحقق من صلاحية إذن Google، يرجى إعادة الموافقة.');
      }
      const tokenInfo = (await tokenInfoRes.json()) as {
        aud?: string;
        azp?: string;
        sub?: string;
        email?: string;
        email_verified?: string | boolean;
      };
      const audMatch =
        (tokenInfo.aud && expectedClientIds.includes(tokenInfo.aud)) ||
        (tokenInfo.azp && expectedClientIds.includes(tokenInfo.azp));
      if (!audMatch) {
        throw new Error('رمز موافقة Google لا يطابق معرف التطبيق المعتمد.');
      }

      const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!userInfoRes.ok) {
        throw new Error('تعذر جلب بيانات البريد الإلكتروني المعتمدة من Google.');
      }
      const userInfo = (await userInfoRes.json()) as {
        sub?: string;
        email?: string;
        email_verified?: boolean | string;
        name?: string;
        picture?: string;
      };
      const verified = userInfo.email_verified === true || userInfo.email_verified === 'true';
      const email = normalizeEmail(userInfo.email);
      if (!userInfo.sub || !isValidEmailFormat(email) || !verified) {
        throw new Error('يرجى الموافقة على مشاركة بريد إلكتروني موثق من حساب Google.');
      }
      return {
        sub: String(userInfo.sub),
        email,
        name: String(userInfo.name || '').trim() || email.split('@')[0],
        picture: typeof userInfo.picture === 'string' ? userInfo.picture : undefined,
      };
    }

    if (idToken) {
      const tokenInfoRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
      );
      if (!tokenInfoRes.ok) {
        throw new Error('تعذر التحقق من بطاقة هوية Google، يرجى المحاولة مجدداً.');
      }
      const payload = (await tokenInfoRes.json()) as {
        aud?: string;
        sub?: string;
        email?: string;
        email_verified?: string | boolean;
        name?: string;
        picture?: string;
      };
      if (!payload.aud || !expectedClientIds.includes(payload.aud)) {
        throw new Error('رمز هوية Google لا يطابق معرف التطبيق المعتمد.');
      }
      const verified = payload.email_verified === true || payload.email_verified === 'true';
      const email = normalizeEmail(payload.email);
      if (!payload.sub || !isValidEmailFormat(email) || !verified) {
        throw new Error('يرجى استخدام حساب Google ببريد إلكتروني موثق.');
      }
      return {
        sub: String(payload.sub),
        email,
        name: String(payload.name || '').trim() || email.split('@')[0],
        picture: typeof payload.picture === 'string' ? payload.picture : undefined,
      };
    }

    throw new Error('لم يتم استلام موافقة أو رمز التحقق من Google.');
  }

  app.get('/api/cloud/google/config', (_req, res) => {
    const raw = getRawGoogleClientId();
    const firebaseClientId = getFirebaseAppletOAuthClientId();
    const allowedIds = getAllowedGoogleClientIds();
    const primaryClientId = allowedIds[0] || null;
    res.json({
      ok: true,
      configured: allowedIds.length > 0,
      firebaseAuthEnabled: Boolean(firebaseClientId),
      invalidFormat: Boolean(raw) && !GOOGLE_CLIENT_ID_REGEX.test(raw) && allowedIds.length === 0,
      clientId: primaryClientId,
    });
  });

  app.post('/api/cloud/google/auth', async (req, res) => {
    try {
      const raw = getRawGoogleClientId();
      const allowedIds = getAllowedGoogleClientIds();
      if (allowedIds.length === 0) {
        return res.status(503).json({
          ok: false,
          code: raw ? 'GOOGLE_OAUTH_INVALID_CLIENT_ID' : 'GOOGLE_OAUTH_NOT_CONFIGURED',
          error: raw
            ? 'قيمة GOOGLE_CLIENT_ID في Secrets غير صالحة؛ يجب وضع معرّف العميل الحقيقي الذي ينتهي بـ .apps.googleusercontent.com.'
            : 'خدمة ربط Google المباشر تحتاج إلى تفعيل إعدادات Google OAuth أولاً.',
        });
      }

      const accessToken =
        typeof req.body?.accessToken === 'string' ? req.body.accessToken.trim() : '';
      const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
      const firebaseIdToken =
        typeof req.body?.firebaseIdToken === 'string' ? req.body.firebaseIdToken.trim() : '';
      const mode: 'login_or_register' | 'link' =
        req.body?.mode === 'link' ? 'link' : 'login_or_register';

      if (!accessToken && !idToken && !firebaseIdToken) {
        return res.status(400).json({
          ok: false,
          error: 'يرجى إتمام نافذة موافقة Google لاختيار البريد الإلكتروني.',
        });
      }

      let verifiedFirebaseUid: string | undefined;
      let decodedFirebaseUser: Awaited<ReturnType<typeof verifyFirebaseIdToken>> = null;
      if (firebaseIdToken) {
        decodedFirebaseUser = await verifyFirebaseIdToken(firebaseIdToken);
        if (!decodedFirebaseUser) {
          return res.status(401).json({
            ok: false,
            error: 'تعذر التحقق من جلسة Firebase، يرجى إعادة تسجيل الدخول.',
          });
        }
        verifiedFirebaseUid = decodedFirebaseUser.uid;
      }

      let profile: { sub: string; email: string; name: string; picture?: string };
      try {
        if (accessToken || idToken) {
          profile = await verifyGoogleProfileWithGoogle({
            accessToken: accessToken || undefined,
            idToken: idToken || undefined,
            expectedClientIds: allowedIds,
          });
        } else if (decodedFirebaseUser && decodedFirebaseUser.email && decodedFirebaseUser.email_verified) {
          const email = normalizeEmail(decodedFirebaseUser.email);
          profile = {
            sub: decodedFirebaseUser.uid,
            email,
            name: String(decodedFirebaseUser.name || '').trim() || email.split('@')[0],
            picture: typeof decodedFirebaseUser.picture === 'string' ? decodedFirebaseUser.picture : undefined,
          };
        } else {
          throw new Error('يرجى الموافقة على مشاركة بريد إلكتروني موثق من حساب Google.');
        }
      } catch (verifyErr) {
        return res.status(401).json({
          ok: false,
          error:
            verifyErr instanceof Error
              ? verifyErr.message
              : 'فشل التحقق من موافقة حساب Google.',
        });
      }

      if (verifiedFirebaseUid) {
        await getOrCreateUser(verifiedFirebaseUid, profile.email);
      }

      const today = todayIso();

      if (mode === 'link') {
        const accountId = await getAuthenticatedAccountId(req);
        if (!accountId) {
          return res.status(401).json({
            ok: false,
            error: 'يرجى تسجيل الدخول للسحابة أولاً قبل ربط حساب Google.',
          });
        }

        const conflict = await findConflictingGoogleAccount(accountId, profile.sub, profile.email);
        if (conflict) {
          return res.status(409).json({
            ok: false,
            error: 'بريد Google هذا مرتبط بالفعل بسحابة حساب آخر.',
          });
        }

        const target = await getCloudAccountById(accountId);
        if (!target) {
          return res.status(404).json({ ok: false, error: 'الحساب السحابي غير موجود.' });
        }

        target.googleSub = profile.sub;
        target.googleEmail = profile.email;
        target.googleName = profile.name;
        target.googlePicture = profile.picture;
        target.googleLinkedAt = today;
        if (verifiedFirebaseUid) {
          target.firebaseUid = verifiedFirebaseUid;
        }
        if (!target.email || target.email.toLowerCase() === profile.email) {
          target.email = profile.email;
          target.emailVerified = true;
        }
        const savedTarget = await upsertCloudAccount(target);

        return res.json({
          ok: true,
          linked: true,
          account: sanitizeAccount(savedTarget),
        });
      }

      let account = await findCloudAccountByGoogle(profile.sub, profile.email);
      let isNewAccount = false;

      if (account) {
        account.googleSub = profile.sub;
        account.googleEmail = profile.email;
        account.googleName = profile.name;
        account.googlePicture = profile.picture;
        account.googleLinkedAt = account.googleLinkedAt || today;
        if (verifiedFirebaseUid) {
          account.firebaseUid = verifiedFirebaseUid;
        }
        if (!account.email) account.email = profile.email;
        if (account.email.toLowerCase() === profile.email) {
          account.emailVerified = true;
        }
        account = await upsertCloudAccount(account);
      } else {
        isNewAccount = true;
        const expiresAt = addDaysIso(today, CLOUD_SUBSCRIPTION_DURATION_DAYS);
        account = await upsertCloudAccount({
          id: `acc-${crypto.randomUUID()}`,
          firebaseUid: verifiedFirebaseUid,
          fullName: profile.name,
          phone: '',
          phoneDisplay: '',
          email: profile.email,
          passwordHash: '',
          phoneVerified: false,
          emailVerified: true,
          googleSub: profile.sub,
          googleEmail: profile.email,
          googleName: profile.name,
          googlePicture: profile.picture,
          googleLinkedAt: today,
          createdAt: today,
          expiresAt,
          subscriptionStatus: 'active',
          subscriptionPlanName: 'مساحة سحابية مستقلة (مرتبطة بحساب Google)',
          subscriptionPriceIQD: 0,
          subscriptionDurationDays: CLOUD_SUBSCRIPTION_DURATION_DAYS,
          subscriptionLastRenewedAt: today,
          subscriptionHistory: [],
          devices: [
            {
              id: `dev-${Date.now().toString(36)}`,
              name: 'الجهاز المرتبط بحساب Google',
              platform: 'متصفح الويب',
              addedAt: today,
            },
          ],
        });
      }

      const token = await createSession(account.id);
      setSessionCookie(req, res, token);

      const snapshot = isValidAccountId(account.id)
        ? await getAccountLedgerSnapshot(account.id)
        : null;

      return res.json({
        ok: true,
        token,
        isNewAccount,
        hasCloudSnapshot: Boolean(snapshot),
        account: sanitizeAccount(account),
      });
    } catch (error) {
      console.error('Google cloud auth error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر إتمام ربط حساب Google حالياً.' });
    }
  });

  app.post('/api/cloud/google/unlink', async (req, res) => {
    try {
      const session = await getAuthenticatedSession(req);
      if (!session?.accountId) {
        return res.status(401).json({ ok: false, error: 'يرجى تسجيل الدخول أولاً.' });
      }
      if (session.staffMeta) {
        return res.status(403).json({ ok: false, error: 'هذا الإجراء مخصص لصاحب الحساب الرئيسي فقط.' });
      }
      const accountId = session.accountId;
      const target = await getCloudAccountById(accountId);
      if (!target) {
        return res.status(404).json({ ok: false, error: 'الحساب غير موجود.' });
      }
      if (!target.passwordHash && !target.emailVerified) {
        return res.status(400).json({
          ok: false,
          error: 'لا يمكن فك ارتباط Google بدون وجود بريد موثق أو كلمة مرور بديلة للحساب.',
        });
      }
      target.googleSub = undefined;
      target.googleEmail = undefined;
      target.googleName = undefined;
      target.googlePicture = undefined;
      target.googleLinkedAt = undefined;
      const saved = await upsertCloudAccount(target);

      return res.json({ ok: true, account: sanitizeAccount(saved) });
    } catch (error) {
      console.error('Google unlink error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر فك ارتباط حساب Google.' });
    }
  });

  app.get('/api/cloud/subscription/plan', (_req, res) => {
    res.json({
      ok: true,
      planName: CLOUD_SUBSCRIPTION_PLAN_NAME,
      priceIQD: CLOUD_SUBSCRIPTION_PRICE_IQD,
      durationDays: CLOUD_SUBSCRIPTION_DURATION_DAYS,
    });
  });

  app.post('/api/cloud/subscription/renew', async (req, res) => {
    try {
      const session = await getAuthenticatedSession(req);
      if (!session?.accountId) {
        return res.status(401).json({ ok: false, error: 'يرجى تسجيل الدخول للسحابة لتجديد الاشتراك.' });
      }
      if (session.staffMeta) {
        return res.status(403).json({ ok: false, error: 'تجديد الاشتراك مخصص لصاحب الحساب الرئيسي فقط.' });
      }
      const accountId = session.accountId;

      const target = await getCloudAccountById(accountId);
      if (!target) {
        return res.status(404).json({ ok: false, error: 'الحساب غير موجود.' });
      }

      const paymentMethod: 'masterkey' | 'cash' =
        req.body?.paymentMethod === 'cash'
          ? 'cash'
          : req.body?.paymentMethod === 'masterkey' || !req.body?.paymentMethod
            ? 'masterkey'
            : ('invalid' as 'masterkey');

      if (paymentMethod !== 'masterkey' && paymentMethod !== 'cash') {
        return res.status(400).json({
          ok: false,
          error: 'طريقة الدفع غير صالحة. اختر الدفع النقدي (كاش) أو بطاقة الماستر كي.',
        });
      }

      let paymentRef = '';
      let cardLast4: string | undefined;
      let cardBrand = 'دفع نقدي (كاش)';

      if (paymentMethod === 'cash') {
        const cashVerificationToken =
          typeof req.body?.cashVerificationToken === 'string'
            ? req.body.cashVerificationToken.trim()
            : '';
        const verifiedCash = await consumeCashVerificationToken(cashVerificationToken);
        if (!verifiedCash) {
          return res.status(400).json({
            ok: false,
            error: 'يرجى التحقق عبر رمز الدفع النقدي أولاً قبل تجديد الاشتراك.',
          });
        }
        paymentRef = `CASH-${Date.now().toString(36).toUpperCase()}`;
      } else {
        const cardVerificationToken =
          typeof req.body?.cardVerificationToken === 'string'
            ? req.body.cardVerificationToken.trim()
            : '';
        const verifiedCard = await consumeCardVerificationToken(cardVerificationToken);
        if (!verifiedCard) {
          return res.status(400).json({
            ok: false,
            error: 'يرجى التحقق من بطاقة الماستر كي أولاً قبل تجديد الاشتراك.',
          });
        }
        paymentRef = `MK-${Date.now().toString(36).toUpperCase()}`;
        cardLast4 = verifiedCard.cardLast4;
        cardBrand = verifiedCard.cardBrand;
      }

      const today = todayIso();
      const isCancelled = target.subscriptionStatus === 'cancelled';
      const baseDate =
        !isCancelled && target.expiresAt && target.expiresAt >= today ? target.expiresAt : today;
      const nextExpiresAt = addDaysIso(baseDate, CLOUD_SUBSCRIPTION_DURATION_DAYS);
      const recordedAsExpense = Boolean(req.body?.recordAsExpense);

      const renewalRecord: CloudSubscriptionRecord = {
        id: `sub-${crypto.randomUUID().slice(0, 8)}`,
        planName: CLOUD_SUBSCRIPTION_PLAN_NAME,
        amountIQD: CLOUD_SUBSCRIPTION_PRICE_IQD,
        durationDays: CLOUD_SUBSCRIPTION_DURATION_DAYS,
        activatedAt: today,
        expiresAt: nextExpiresAt,
        type: 'renewal',
        paymentMethod,
        paymentRef,
        cardLast4,
        cardBrand,
        cardVerified: true,
        recordedAsExpense,
      };

      target.expiresAt = nextExpiresAt;
      target.subscriptionStatus = 'active';
      target.cancelledAt = undefined;
      target.subscriptionPlanName = CLOUD_SUBSCRIPTION_PLAN_NAME;
      target.subscriptionPriceIQD = CLOUD_SUBSCRIPTION_PRICE_IQD;
      target.subscriptionDurationDays = CLOUD_SUBSCRIPTION_DURATION_DAYS;
      target.subscriptionLastRenewedAt = today;
      target.subscriptionHistory = [
        renewalRecord,
        ...(Array.isArray(target.subscriptionHistory) ? target.subscriptionHistory : []),
      ].slice(0, 24);

      const saved = await upsertCloudAccount(target);
      return res.json({
        ok: true,
        account: sanitizeAccount(saved),
        renewal: renewalRecord,
      });
    } catch (error) {
      console.error('Renew cloud subscription error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر تجديد اشتراك السحابة حالياً.' });
    }
  });

  app.post('/api/cloud/subscription/cancel', async (req, res) => {
    try {
      const session = await getAuthenticatedSession(req);
      if (!session?.accountId) {
        return res.status(401).json({
          ok: false,
          error: 'انتهت جلسة الدخول، يرجى تسجيل الدخول لإلغاء الاشتراك.',
        });
      }
      if (session.staffMeta) {
        return res.status(403).json({
          ok: false,
          error: 'إلغاء الاشتراك مخصص لصاحب الحساب الرئيسي فقط.',
        });
      }
      const accountId = session.accountId;

      const target = await getCloudAccountById(accountId);
      if (!target) {
        return res.status(404).json({ ok: false, error: 'الحساب غير موجود.' });
      }

      if (target.subscriptionStatus === 'cancelled') {
        return res.status(409).json({
          ok: false,
          error: 'تم إلغاء هذا الاشتراك مسبقاً.',
        });
      }

      const today = todayIso();
      if (!target.expiresAt || target.expiresAt < today) {
        return res.status(400).json({
          ok: false,
          error: 'الاشتراك منتهي الصلاحية بالفعل ولا يوجد اشتراك نشط للإلغاء.',
        });
      }

      const history = Array.isArray(target.subscriptionHistory) ? target.subscriptionHistory : [];
      const latestPaid = history.find((item) => item.type !== 'cancellation_refund' && item.amountIQD > 0);
      if (!latestPaid || latestPaid.amountIQD <= 0) {
        return res.status(400).json({
          ok: false,
          error: 'لا يوجد سجل دفع مدفوع قابل للاسترداد على هذه الخطة.',
        });
      }
      const refundAmountIQD = latestPaid.amountIQD;
      const isCashRefund = latestPaid.paymentMethod === 'cash';
      const refundMethod: 'cash' | 'masterkey' = isCashRefund ? 'cash' : 'masterkey';
      const cardLast4 = isCashRefund ? undefined : latestPaid.cardLast4 || '0000';
      const cardBrand = isCashRefund
        ? 'طلب استرداد نقدي (قيد المراجعة)'
        : latestPaid.cardBrand || 'بطاقة الماستر كي';
      const refundRef = `RFD-${Date.now().toString(36).toUpperCase()}`;
      const cancelReason =
        typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 200) : '';

      const cancellationRecord: CloudSubscriptionRecord = {
        id: `rfd-${crypto.randomUUID().slice(0, 8)}`,
        planName: `إلغاء ${target.subscriptionPlanName || CLOUD_SUBSCRIPTION_PLAN_NAME} وطلب استرداد`,
        amountIQD: refundAmountIQD,
        durationDays: 0,
        activatedAt: today,
        expiresAt: today,
        type: 'cancellation_refund',
        paymentMethod: refundMethod,
        paymentRef: refundRef,
        cardLast4,
        cardBrand,
        cardVerified: false,
        refundAmountIQD,
        refundStatus: 'pending_manual',
        refundRef,
        refundMethod,
        cancelledAt: today,
        cancelReason: cancelReason || undefined,
      };

      target.subscriptionStatus = 'cancelled';
      target.cancelledAt = today;
      target.expiresAt = today;
      target.lastRefundAmountIQD = refundAmountIQD;
      target.lastRefundRef = refundRef;
      target.lastRefundMethod = refundMethod;
      target.lastRefundCardLast4 = cardLast4;
      target.subscriptionHistory = [cancellationRecord, ...history].slice(0, 24);

      const saved = await upsertCloudAccount(target);
      return res.json({
        ok: true,
        account: sanitizeAccount(saved),
        refund: cancellationRecord,
      });
    } catch (error) {
      console.error('Cancel cloud subscription error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر إلغاء الاشتراك واسترداد المبلغ حالياً.' });
    }
  });

  app.post('/api/cloud/sync/push', async (req, res) => {
    try {
      const session = await getAuthenticatedSession(req);
      if (!session?.accountId) {
        return res.status(401).json({ ok: false, error: 'يرجى تسجيل الدخول للسحابة للمزامنة.' });
      }
      const accountId = session.accountId;

      const account = await getCloudAccountById(accountId);
      if (!account) {
        return res.status(401).json({ ok: false, error: 'الحساب السحابي غير موجود أو انتهت الجلسة.' });
      }
      if (account.subscriptionStatus === 'cancelled' || (account.expiresAt && account.expiresAt < todayIso())) {
        return res.status(402).json({
          ok: false,
          code: account.subscriptionStatus === 'cancelled' ? 'SUBSCRIPTION_CANCELLED' : 'SUBSCRIPTION_EXPIRED',
          error:
            account.subscriptionStatus === 'cancelled'
              ? 'تم إلغاء الاشتراك واسترداد المبلغ. يرجى إعادة تفعيل الاشتراك نقداً أو بالماستر كي (15,000 د.ع) للمزامنة.'
              : 'انتهت صلاحية اشتراك السحابة الشهري. يرجى تجديد الاشتراك (15,000 د.ع) للمزامنة.',
        });
      }

      const state = req.body?.state;
      if (
        !state ||
        typeof state !== 'object' ||
        !Array.isArray(state.parties) ||
        !Array.isArray(state.products) ||
        !Array.isArray(state.invoices) ||
        !Array.isArray(state.transactions)
      ) {
        return res.status(400).json({ ok: false, error: 'بيانات المزامنة غير صالحة.' });
      }

      if (!isValidAccountId(accountId)) {
        return res.status(400).json({ ok: false, error: 'معرف الحساب غير صالح.' });
      }

      let mergedSettings: Record<string, unknown> = {
        ...(state.settings || {}),
        cloudAccount: sanitizeAccount(account),
      };

      if (session.staffMeta && !session.staffMeta.permissions.canManageSettings) {
        const existingSnapshot = await getAccountLedgerSnapshot(accountId);
        const existingSettings =
          existingSnapshot?.state?.settings && typeof existingSnapshot.state.settings === 'object'
            ? (existingSnapshot.state.settings as Record<string, unknown>)
            : null;
        if (existingSettings) {
          const incomingSettings =
            state.settings && typeof state.settings === 'object'
              ? (state.settings as Record<string, unknown>)
              : {};
          mergedSettings = {
            ...existingSettings,
            nextInvoiceSeq: incomingSettings.nextInvoiceSeq ?? existingSettings.nextInvoiceSeq,
            nextQuoteSeq: incomingSettings.nextQuoteSeq ?? existingSettings.nextQuoteSeq,
            nextReturnSeq: incomingSettings.nextReturnSeq ?? existingSettings.nextReturnSeq,
            nextVoucherSeq: incomingSettings.nextVoucherSeq ?? existingSettings.nextVoucherSeq,
            nextReceiptSeq: incomingSettings.nextReceiptSeq ?? existingSettings.nextReceiptSeq,
            cloudAccount: sanitizeAccount(account),
          };
        }
      }

      const syncedAt = new Date().toISOString();
      const sanitizedState = {
        ...state,
        settings: mergedSettings,
      };
      await saveAccountLedgerSnapshot(accountId, syncedAt, sanitizedState);
      return res.json({ ok: true, syncedAt });
    } catch (error) {
      console.error('Cloud sync push error:', error);
      return res.status(500).json({ ok: false, error: 'فشل رفع النسخة السحابية.' });
    }
  });

  app.get('/api/cloud/sync/pull', async (req, res) => {
    try {
      const accountId = await getAuthenticatedAccountId(req);
      if (!accountId) {
        return res.status(401).json({ ok: false, error: 'يرجى تسجيل الدخول للسحابة للاستعادة.' });
      }

      const account = await getCloudAccountById(accountId);
      if (account && (account.subscriptionStatus === 'cancelled' || (account.expiresAt && account.expiresAt < todayIso()))) {
        return res.status(402).json({
          ok: false,
          code: account.subscriptionStatus === 'cancelled' ? 'SUBSCRIPTION_CANCELLED' : 'SUBSCRIPTION_EXPIRED',
          error:
            account.subscriptionStatus === 'cancelled'
              ? 'تم إلغاء الاشتراك واسترداد المبلغ. يرجى إعادة تفعيل الاشتراك نقداً أو بالماستر كي (15,000 د.ع) للاستعادة.'
              : 'انتهت صلاحية اشتراك السحابة الشهري. يرجى تجديد الاشتراك (15,000 د.ع) للاستعادة.',
        });
      }

      if (!isValidAccountId(accountId)) {
        return res.status(400).json({ ok: false, error: 'معرف الحساب غير صالح.' });
      }

      const snapshot = await getAccountLedgerSnapshot(accountId);
      if (!snapshot || !snapshot.state) {
        return res.status(404).json({ ok: false, error: 'لا توجد نسخة مرفوعة على السحابة لهذا الحساب بعد.' });
      }

      return res.json({ ok: true, syncedAt: snapshot.syncedAt, state: snapshot.state });
    } catch (error) {
      console.error('Cloud sync pull error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر استعادة البيانات من السحابة.' });
    }
  });

  app.post('/api/cloud/devices', async (req, res) => {
    try {
      const session = await getAuthenticatedSession(req);
      if (!session) {
        return res.status(401).json({ ok: false, error: 'يرجى تسجيل الدخول للسحابة أولاً.' });
      }
      if (session.staffMeta && !session.staffMeta.permissions.canManageSettings) {
        return res.status(403).json({ ok: false, error: 'لا تملك صلاحية إدارة الأجهزة.' });
      }
      const target = await getCloudAccountById(session.accountId);
      if (!target) {
        return res.status(404).json({ ok: false, error: 'الحساب السحابي غير موجود.' });
      }

      const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 80) : '';
      const platform =
        typeof req.body?.platform === 'string' && req.body.platform.trim()
          ? req.body.platform.trim().slice(0, 60)
          : 'جهاز مرتبط';
      if (!name) {
        return res.status(400).json({ ok: false, error: 'يرجى إدخال اسم الجهاز.' });
      }

      const currentDevices = Array.isArray(target.devices) ? target.devices : [];
      if (currentDevices.length >= 3) {
        return res.status(400).json({ ok: false, error: 'تم بلوغ الحد الأقصى للأجهزة (3 أجهزة).' });
      }

      target.devices = [
        ...currentDevices,
        {
          id: `dev-${Date.now().toString(36)}`,
          name,
          platform,
          addedAt: todayIso(),
        },
      ];
      const saved = await upsertCloudAccount(target);
      return res.json({ ok: true, account: sanitizeAccount(saved) });
    } catch (error) {
      console.error('Add cloud device error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر إضافة الجهاز إلى السحابة.' });
    }
  });

  app.delete('/api/cloud/devices/:deviceId', async (req, res) => {
    try {
      const session = await getAuthenticatedSession(req);
      if (!session) {
        return res.status(401).json({ ok: false, error: 'يرجى تسجيل الدخول للسحابة أولاً.' });
      }
      if (session.staffMeta && !session.staffMeta.permissions.canManageSettings) {
        return res.status(403).json({ ok: false, error: 'لا تملك صلاحية إدارة الأجهزة.' });
      }
      const target = await getCloudAccountById(session.accountId);
      if (!target) {
        return res.status(404).json({ ok: false, error: 'الحساب السحابي غير موجود.' });
      }

      const deviceId = typeof req.params.deviceId === 'string' ? req.params.deviceId.trim() : '';
      target.devices = (Array.isArray(target.devices) ? target.devices : []).filter(
        (d) => d.id !== deviceId
      );
      const saved = await upsertCloudAccount(target);
      return res.json({ ok: true, account: sanitizeAccount(saved) });
    } catch (error) {
      console.error('Remove cloud device error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر إزالة الجهاز من السحابة.' });
    }
  });

  app.post('/api/cloud/logout', async (req, res) => {
    await revokeSession(req);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.delete('/api/cloud/account', async (req, res) => {
    try {
      const session = await getAuthenticatedSession(req);
      if (!session?.accountId) {
        return res.status(401).json({ ok: false, error: 'يرجى تسجيل الدخول للسحابة أولاً لحذف الحساب.' });
      }
      if (session.staffMeta) {
        return res.status(403).json({ ok: false, error: 'حذف الحساب مخصص لصاحب الحساب الرئيسي فقط.' });
      }
      const accountId = session.accountId;
      await revokeSession(req);
      clearSessionCookie(req, res);

      logSecurityEvent('cloud_account_deleted', {
        ip: req.ip || req.socket.remoteAddress || 'unknown',
        accountId,
      });
      await deleteCloudAccountById(accountId);
      return res.json({ ok: true });
    } catch (error) {
      console.error('Delete cloud account error:', error);
      return res.status(500).json({ ok: false, error: 'تعذر حذف الحساب.' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });

    // Serve the completely separate Driver App entrypoint BEFORE Vite's index.html SPA fallback
    app.get(['/driver', '/driver/*'], async (req, res, next) => {
      try {
        const driverHtmlPath = path.resolve(__dirname, 'driver.html');
        const rawHtml = fs.readFileSync(driverHtmlPath, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const isolated = transformed
          .replace(/<link\s+rel=["']manifest["']\s+href=["']\/manifest\.webmanifest["']\s*\/?>/gi, '')
          .replace(/<script\s+id=["']vite-plugin-pwa:register-dev-sw["'][^>]*>[\s\S]*?<\/script>/gi, '');
        res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(isolated);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          }
        },
      })
    );
    app.get(['/driver', '/driver/*'], (_req, res) => {
      const driverHtmlFile = path.join(distDir, 'driver.html');
      if (fs.existsSync(driverHtmlFile)) {
        return res.sendFile(driverHtmlFile);
      }
      return res.sendFile(path.join(distDir, 'index.html'));
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Al-Furaidawi Steel Ledger running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
