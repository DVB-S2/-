import nodemailer from 'nodemailer';

export type EmailProvider = 'smtp' | 'resend' | 'sendgrid' | 'gateway' | 'none';

export interface EmailServiceStatus {
  configured: boolean;
  provider: EmailProvider;
  fromAddress: string | null;
}

const PRIVATE_OR_LOCAL_IPV4_RE =
  /^(127\.|10\.|0\.|169\.254\.|172\.(1[6-9]|2\d|3[0-1])\.|192\.168\.)/;

function isSafeExternalGatewayUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('INVALID_EMAIL_GATEWAY_PROTOCOL');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname === '::1' ||
    hostname === '[::1]' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    PRIVATE_OR_LOCAL_IPV4_RE.test(hostname) ||
    hostname.startsWith('fe80:') ||
    hostname.startsWith('fc') ||
    hostname.startsWith('fd')
  ) {
    throw new Error('UNSAFE_EMAIL_GATEWAY_HOST');
  }
  return parsed;
}

function resolveSmtpHost(): string {
  const explicit = process.env.SMTP_HOST?.trim();
  if (explicit) return explicit;
  const user = process.env.SMTP_USER?.trim().toLowerCase() || '';
  if (user.endsWith('@gmail.com') || user.endsWith('@googlemail.com')) {
    return 'smtp.gmail.com';
  }
  return '';
}

export function detectEmailProvider(): EmailProvider {
  if (
    resolveSmtpHost() &&
    process.env.SMTP_USER?.trim() &&
    process.env.SMTP_PASS?.trim()
  ) {
    return 'smtp';
  }
  if (process.env.RESEND_API_KEY?.trim()) {
    return 'resend';
  }
  if (process.env.SENDGRID_API_KEY?.trim() && process.env.EMAIL_FROM?.trim()) {
    return 'sendgrid';
  }
  if (process.env.EMAIL_GATEWAY_URL?.trim()) {
    try {
      isSafeExternalGatewayUrl(process.env.EMAIL_GATEWAY_URL.trim());
      return 'gateway';
    } catch {
      return 'none';
    }
  }
  return 'none';
}

export function getEmailServiceStatus(): EmailServiceStatus {
  const provider = detectEmailProvider();
  const fromAddress =
    process.env.SMTP_FROM?.trim() ||
    process.env.EMAIL_FROM?.trim() ||
    process.env.SMTP_USER?.trim() ||
    (provider === 'resend' ? 'onboarding@resend.dev' : null);
  return {
    configured: provider !== 'none',
    provider,
    fromAddress,
  };
}

function buildOtpEmailHtml(code: string, purposeLabel: string): string {
  return `
<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:24px;background:#F2F3F5;font-family:Tahoma,Arial,sans-serif;direction:rtl;text-align:right;color:#18191F;">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:20px;border:1px solid #D6D9E0;overflow:hidden;">
    <div style="background:#18191F;padding:20px 24px;border-bottom:3px solid #C89B3C;">
      <div style="color:#E5B94C;font-size:18px;font-weight:bold;">حساب السحابة — التحقق بالبريد الإلكتروني</div>
      <div style="color:#D1D5DB;font-size:12px;margin-top:4px;">${purposeLabel}</div>
    </div>
    <div style="padding:24px;">
      <p style="margin:0 0 14px;font-size:14px;line-height:1.7;">
        مرحباً بك، استخدم رمز التحقق التالي لإتمام عملية التحقق لحسابك السحابي:
      </p>
      <div style="margin:18px 0;padding:16px;border-radius:14px;background:#18191F;text-align:center;border:1px solid #C89B3C;">
        <span style="font-size:28px;font-weight:bold;letter-spacing:8px;color:#E5B94C;font-family:monospace;">${code}</span>
      </div>
      <p style="margin:0;font-size:12px;color:#6B7280;line-height:1.6;">
        هذا الرمز صالح لمدة 5 دقائق فقط. لا تشارك هذا الرمز مع أي شخص.
      </p>
    </div>
  </div>
</body>
</html>`.trim();
}

export async function sendVerificationEmail(
  recipientEmail: string,
  code: string,
  purpose: 'register' | 'login' | 'verify'
): Promise<{ provider: EmailProvider; messageId: string | null }> {
  const provider = detectEmailProvider();
  const purposeLabel =
    purpose === 'login'
      ? 'تسجيل الدخول إلى السحابة'
      : purpose === 'register'
        ? 'تأكيد البريد الإلكتروني لإنشاء الحساب'
        : 'توثيق البريد الإلكتروني للحساب';

  const subject = `رمز التحقق (${code}) — ${purposeLabel}`;
  const textBody = `رمز التحقق الخاص بحسابك السحابي (${purposeLabel}) هو: ${code}\nصالح لمدة 5 دقائق. لا تشارك هذا الرمز مع أي شخص.`;
  const htmlBody = buildOtpEmailHtml(code, purposeLabel);

  if (provider === 'smtp') {
    const host = resolveSmtpHost();
    const port = Number(process.env.SMTP_PORT || 587);
    const secure =
      process.env.SMTP_SECURE === 'true' || port === 465;
    const user = process.env.SMTP_USER!.trim();
    const pass = process.env.SMTP_PASS!.trim();
    const from = process.env.SMTP_FROM?.trim() || process.env.EMAIL_FROM?.trim() || user;

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
    });

    const info = await transporter.sendMail({
      from,
      to: recipientEmail,
      subject,
      text: textBody,
      html: htmlBody,
    });

    return {
      provider: 'smtp',
      messageId: info.messageId || null,
    };
  }

  if (provider === 'resend') {
    const apiKey = process.env.RESEND_API_KEY!.trim();
    const from = process.env.EMAIL_FROM?.trim() || 'الفريداوي <onboarding@resend.dev>';
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [recipientEmail],
        subject,
        text: textBody,
        html: htmlBody,
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`RESEND_ERROR:${res.status}:${errText.slice(0, 200)}`);
    }
    const data = (await res.json().catch(() => ({}))) as { id?: string };
    return { provider: 'resend', messageId: data.id || null };
  }

  if (provider === 'sendgrid') {
    const apiKey = process.env.SENDGRID_API_KEY!.trim();
    const from = process.env.EMAIL_FROM!.trim();
    const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: recipientEmail }] }],
        from: { email: from },
        subject,
        content: [
          { type: 'text/plain', value: textBody },
          { type: 'text/html', value: htmlBody },
        ],
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`SENDGRID_ERROR:${res.status}:${errText.slice(0, 200)}`);
    }
    return {
      provider: 'sendgrid',
      messageId: res.headers.get('x-message-id'),
    };
  }

  if (provider === 'gateway') {
    const parsedUrl = isSafeExternalGatewayUrl(process.env.EMAIL_GATEWAY_URL!.trim());
    const gatewayToken = process.env.EMAIL_GATEWAY_TOKEN?.trim();
    const res = await fetch(parsedUrl.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(gatewayToken ? { Authorization: `Bearer ${gatewayToken}` } : {}),
      },
      body: JSON.stringify({
        to: recipientEmail,
        subject,
        text: textBody,
        html: htmlBody,
        code,
        purpose,
        channel: 'email',
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`EMAIL_GATEWAY_ERROR:${res.status}:${errText.slice(0, 200)}`);
    }
    return { provider: 'gateway', messageId: null };
  }

  throw new Error('EMAIL_NOT_CONFIGURED');
}
