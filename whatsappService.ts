import crypto from 'node:crypto';

/**
 * WhatsApp Business Cloud API Service
 * Adapted from fbsamples/whatsapp-business-jaspers-market (app.js, config.js, graph-api.js, message-payloads.js)
 * for TypeScript ESM integration with the cloud verification server.
 */

export interface WhatsAppCloudConfig {
  accessToken: string;
  phoneNumberId: string;
  appSecret: string;
  verifyToken: string;
  apiVersion: string;
  templateName: string;
  templateLanguage: string;
}

export interface WhatsAppDeliveryStatus {
  messageId: string;
  recipientPhone: string;
  status: 'accepted' | 'sent' | 'delivered' | 'read' | 'failed';
  updatedAt: string;
  errorTitle?: string;
}

export interface WhatsAppReplyCta {
  id: string;
  title: string;
}

const deliveryStatuses = new Map<string, WhatsAppDeliveryStatus>();

export function getWhatsAppConfig(): WhatsAppCloudConfig {
  return {
    accessToken: (process.env.WHATSAPP_ACCESS_TOKEN || process.env.ACCESS_TOKEN || '').trim(),
    phoneNumberId: (
      process.env.WHATSAPP_PHONE_NUMBER_ID ||
      process.env.PHONE_NUMBER_ID ||
      ''
    ).trim(),
    appSecret: (process.env.WHATSAPP_APP_SECRET || process.env.APP_SECRET || '').trim(),
    verifyToken: (process.env.WHATSAPP_VERIFY_TOKEN || process.env.VERIFY_TOKEN || '').trim(),
    apiVersion: (process.env.WHATSAPP_API_VERSION || 'v21.0').trim(),
    templateName: (process.env.WHATSAPP_TEMPLATE_NAME || '').trim(),
    templateLanguage: (process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'ar').trim(),
  };
}

export function isMetaCloudConfigured(): boolean {
  const cfg = getWhatsAppConfig();
  return Boolean(cfg.accessToken && cfg.phoneNumberId);
}

/**
 * Verify X-Hub-Signature-256 from Meta webhook callbacks (ported from app.js verifyRequestSignature)
 */
export function verifyWebhookSignature(rawBody: Buffer, signatureHeader?: string): boolean {
  const { appSecret } = getWhatsAppConfig();
  if (!appSecret) return false;
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const providedHex = signatureHeader.slice('sha256='.length).trim();
  const expectedHex = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const providedBuf = Buffer.from(providedHex, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (providedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

export function buildOtpTemplatePayload(
  recipientPhoneNumber: string,
  code: string,
  templateName: string,
  locale = 'ar'
) {
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: recipientPhoneNumber,
    type: 'template',
    template: {
      name: templateName,
      language: { code: locale },
      components: [
        {
          type: 'body',
          parameters: [{ type: 'text', text: code }],
        },
        {
          type: 'button',
          sub_type: 'url',
          index: '0',
          parameters: [{ type: 'text', text: code }],
        },
      ],
    },
  };
}

export class WhatsAppGraphApi {
  private static async callMessagesEndpoint(
    phoneNumberId: string,
    requestBody: Record<string, unknown>
  ): Promise<{ messages?: Array<{ id?: string }> }> {
    const cfg = getWhatsAppConfig();
    const targetPhoneId = phoneNumberId || cfg.phoneNumberId;
    if (!cfg.accessToken || !targetPhoneId) {
      throw new Error('WHATSAPP_META_NOT_CONFIGURED');
    }

    const endpoint = `https://graph.facebook.com/${encodeURIComponent(cfg.apiVersion)}/${encodeURIComponent(targetPhoneId)}/messages`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`META_ERROR:${response.status}:${errText.slice(0, 240)}`);
    }

    return (await response.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
    };
  }

  static async markAsReadWithTyping(messageId: string, senderPhoneNumberId: string) {
    if (!messageId) return;
    await this.callMessagesEndpoint(senderPhoneNumberId, {
      messaging_product: 'whatsapp',
      status: 'read',
      message_id: messageId,
      typing_indicator: { type: 'text' },
    }).catch(() => {
      // Non-fatal typing indicator
    });
  }

  static async sendTextMessage(
    recipientPhoneNumber: string,
    bodyText: string,
    replyToMessageId?: string
  ): Promise<{ messageId: string | null }> {
    const cfg = getWhatsAppConfig();
    if (replyToMessageId) {
      await this.markAsReadWithTyping(replyToMessageId, cfg.phoneNumberId);
    }

    const res = await this.callMessagesEndpoint(cfg.phoneNumberId, {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: recipientPhoneNumber,
      type: 'text',
      text: {
        preview_url: false,
        body: bodyText,
      },
    });

    const messageId = res.messages?.[0]?.id ?? null;
    if (messageId) {
      recordDeliveryStatus(messageId, recipientPhoneNumber, 'accepted');
    }
    return { messageId };
  }

  static async sendOtpVerificationMessage(
    recipientPhoneNumber: string,
    code: string,
    fallbackText: string
  ): Promise<{ messageId: string | null }> {
    const cfg = getWhatsAppConfig();
    const payload = cfg.templateName
      ? buildOtpTemplatePayload(
          recipientPhoneNumber,
          code,
          cfg.templateName,
          cfg.templateLanguage || 'ar'
        )
      : {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: recipientPhoneNumber,
          type: 'text',
          text: {
            preview_url: false,
            body: fallbackText,
          },
        };

    const res = await this.callMessagesEndpoint(cfg.phoneNumberId, payload);
    const messageId = res.messages?.[0]?.id ?? null;
    if (messageId) {
      recordDeliveryStatus(messageId, recipientPhoneNumber, 'accepted');
    }
    return { messageId };
  }

  static async sendInteractiveReply(
    messageId: string | undefined,
    senderPhoneNumberId: string,
    recipientPhoneNumber: string,
    messageText: string,
    replyCTAs: WhatsAppReplyCta[]
  ) {
    if (messageId) {
      await this.markAsReadWithTyping(messageId, senderPhoneNumberId);
    }
    return this.callMessagesEndpoint(senderPhoneNumberId, {
      messaging_product: 'whatsapp',
      to: recipientPhoneNumber,
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: messageText },
        action: {
          buttons: replyCTAs.map((cta) => ({
            type: 'reply',
            reply: {
              id: cta.id,
              title: cta.title,
            },
          })),
        },
      },
    });
  }
}

export function recordDeliveryStatus(
  messageId: string,
  recipientPhone: string,
  status: WhatsAppDeliveryStatus['status'],
  errorTitle?: string
) {
  if (!messageId) return;
  if (deliveryStatuses.size > 500) {
    const firstKey = deliveryStatuses.keys().next().value;
    if (firstKey) deliveryStatuses.delete(firstKey);
  }
  deliveryStatuses.set(messageId, {
    messageId,
    recipientPhone,
    status,
    updatedAt: new Date().toISOString(),
    errorTitle,
  });
}

export function getDeliveryStatus(messageId: string): WhatsAppDeliveryStatus | null {
  return deliveryStatuses.get(messageId) ?? null;
}

interface RawWebhookPayload {
  object?: string;
  entry?: Array<{
    changes?: Array<{
      value?: {
        metadata?: { phone_number_id?: string };
        statuses?: Array<{
          id?: string;
          recipient_id?: string;
          status?: string;
          errors?: Array<{ title?: string }>;
        }>;
        messages?: Array<{
          id?: string;
          from?: string;
          type?: string;
          text?: { body?: string };
        }>;
      };
    }>;
  }>;
}

/**
 * Processes incoming Meta WhatsApp webhook events (messages + delivery statuses)
 */
export async function processWhatsAppWebhookPayload(rawPayload: unknown): Promise<{
  statusesProcessed: number;
  messagesProcessed: number;
}> {
  const payload = rawPayload as RawWebhookPayload;
  let statusesProcessed = 0;
  let messagesProcessed = 0;

  if (payload?.object !== 'whatsapp_business_account' || !Array.isArray(payload.entry)) {
    return { statusesProcessed, messagesProcessed };
  }

  for (const entry of payload.entry) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      if (!value) continue;

      if (Array.isArray(value.statuses)) {
        for (const st of value.statuses) {
          if (!st?.id || !st?.status) continue;
          const mappedStatus =
            st.status === 'sent' ||
            st.status === 'delivered' ||
            st.status === 'read' ||
            st.status === 'failed'
              ? st.status
              : 'accepted';
          recordDeliveryStatus(
            st.id,
            st.recipient_id || '',
            mappedStatus,
            st.errors?.[0]?.title
          );
          statusesProcessed += 1;
        }
      }

      if (Array.isArray(value.messages)) {
        for (const msg of value.messages) {
          if (!msg?.id || !msg?.from) continue;
          messagesProcessed += 1;
          const senderPhoneId = value.metadata?.phone_number_id || getWhatsAppConfig().phoneNumberId;
          if (senderPhoneId) {
            await WhatsAppGraphApi.markAsReadWithTyping(msg.id, senderPhoneId);
          }
        }
      }
    }
  }

  return { statusesProcessed, messagesProcessed };
}
