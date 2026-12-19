export interface GmailProfile {
  emailAddress: string;
  messagesTotal?: number;
  threadsTotal?: number;
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
  isUnread: boolean;
  labelIds: string[];
}

export interface GmailMessageDetail extends GmailMessageSummary {
  to: string;
  bodyText: string;
}

const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

function decodeBase64UrlUtf8(input: string): string {
  if (!input) return '';
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = base64.length % 4 === 0 ? '' : '='.repeat(4 - (base64.length % 4));
  try {
    const binary = atob(base64 + pad);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return '';
  }
}

function encodeBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeRfc2047Subject(subject: string): string {
  const bytes = new TextEncoder().encode(subject);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

function getHeader(
  headers: Array<{ name?: string; value?: string }> | undefined,
  targetName: string
): string {
  if (!headers) return '';
  const lower = targetName.toLowerCase();
  return headers.find((h) => (h.name || '').toLowerCase() === lower)?.value || '';
}

interface GmailPayloadPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPayloadPart[];
}

function extractBodyText(payload?: GmailPayloadPart): string {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return decodeBase64UrlUtf8(payload.body.data);
  }
  if (Array.isArray(payload.parts)) {
    for (const part of payload.parts) {
      const text = extractBodyText(part);
      if (text) return text;
    }
    for (const part of payload.parts) {
      if (part.mimeType === 'text/html' && part.body?.data) {
        const html = decodeBase64UrlUtf8(part.body.data);
        return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      }
    }
  }
  if (payload.body?.data) {
    return decodeBase64UrlUtf8(payload.body.data).replace(/<[^>]+>/g, ' ').trim();
  }
  return '';
}

async function gmailFetch<T>(
  accessToken: string,
  path: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(`${GMAIL_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    let message = `خطأ في الاتصال بخدمة Gmail (${res.status})`;
    try {
      const errData = (await res.json()) as { error?: { message?: string } };
      if (errData?.error?.message) {
        message = errData.error.message;
      }
    } catch {
      // ignore json parse failure
    }
    const err = new Error(message) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return (await res.json()) as T;
}

export async function fetchGmailProfile(accessToken: string): Promise<GmailProfile> {
  return gmailFetch<GmailProfile>(accessToken, '/profile');
}

export async function listGmailMessages(
  accessToken: string,
  query: string = '',
  maxResults: number = 12
): Promise<GmailMessageSummary[]> {
  const params = new URLSearchParams({
    maxResults: String(maxResults),
  });
  if (query.trim()) {
    params.set('q', query.trim());
  }
  const listRes = await gmailFetch<{ messages?: Array<{ id: string; threadId: string }> }>(
    accessToken,
    `/messages?${params.toString()}`
  );
  const refs = listRes.messages || [];
  if (refs.length === 0) return [];

  const details = await Promise.all(
    refs.map((ref) =>
      gmailFetch<{
        id: string;
        threadId: string;
        snippet?: string;
        labelIds?: string[];
        payload?: { headers?: Array<{ name?: string; value?: string }> };
      }>(
        accessToken,
        `/messages/${encodeURIComponent(ref.id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`
      ).catch(() => null)
    )
  );

  return details
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .map((item) => {
      const headers = item.payload?.headers;
      const labelIds = item.labelIds || [];
      return {
        id: item.id,
        threadId: item.threadId,
        subject: getHeader(headers, 'Subject') || '(بدون موضوع)',
        from: getHeader(headers, 'From') || 'غير معروف',
        date: getHeader(headers, 'Date') || '',
        snippet: item.snippet || '',
        isUnread: labelIds.includes('UNREAD'),
        labelIds,
      };
    });
}

export async function getGmailMessageDetail(
  accessToken: string,
  messageId: string
): Promise<GmailMessageDetail> {
  const item = await gmailFetch<{
    id: string;
    threadId: string;
    snippet?: string;
    labelIds?: string[];
    payload?: GmailPayloadPart & { headers?: Array<{ name?: string; value?: string }> };
  }>(accessToken, `/messages/${encodeURIComponent(messageId)}?format=full`);

  const headers = item.payload?.headers;
  const labelIds = item.labelIds || [];
  return {
    id: item.id,
    threadId: item.threadId,
    subject: getHeader(headers, 'Subject') || '(بدون موضوع)',
    from: getHeader(headers, 'From') || 'غير معروف',
    to: getHeader(headers, 'To') || '',
    date: getHeader(headers, 'Date') || '',
    snippet: item.snippet || '',
    isUnread: labelIds.includes('UNREAD'),
    labelIds,
    bodyText: extractBodyText(item.payload) || item.snippet || '',
  };
}

export async function sendGmailMessage(
  accessToken: string,
  params: { to: string; subject: string; body: string }
): Promise<{ id: string }> {
  const cleanTo = params.to.replace(/[\r\n]/g, '').trim();
  const cleanSubject = params.subject.replace(/[\r\n]/g, ' ').trim();
  const rawMime = [
    `To: ${cleanTo}`,
    `Subject: ${encodeRfc2047Subject(cleanSubject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    btoa(
      Array.from(new TextEncoder().encode(params.body), (b) => String.fromCharCode(b)).join('')
    ),
  ].join('\r\n');

  const raw = encodeBase64UrlUtf8(rawMime);
  return gmailFetch<{ id: string }>(accessToken, '/messages/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw }),
  });
}

export async function markGmailReadState(
  accessToken: string,
  messageId: string,
  markAsRead: boolean
): Promise<void> {
  await gmailFetch(accessToken, `/messages/${encodeURIComponent(messageId)}/modify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(
      markAsRead ? { removeLabelIds: ['UNREAD'] } : { addLabelIds: ['UNREAD'] }
    ),
  });
}

export async function trashGmailMessage(accessToken: string, messageId: string): Promise<void> {
  await gmailFetch(accessToken, `/messages/${encodeURIComponent(messageId)}/trash`, {
    method: 'POST',
  });
}
