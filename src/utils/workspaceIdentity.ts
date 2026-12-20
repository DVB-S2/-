const WORKSPACE_STORAGE_KEY = 'alfuraidawi_owner_workspace_id_v1';

export function getOrCreateOwnerWorkspaceKey(): string {
  if (typeof window === 'undefined') return 'ws-server-default';
  try {
    const existing = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const randomPart =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '')
        : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
    const nextKey = `ws-${randomPart}`;
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, nextKey);
    return nextKey;
  } catch {
    return 'ws-local-fallback';
  }
}

const CLOUD_TOKEN_KEY = 'alfuraidawi_cloud_session_token_v1';

export function getCloudAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...extra,
  };
  if (typeof window !== 'undefined') {
    try {
      const token = window.localStorage.getItem(CLOUD_TOKEN_KEY)?.trim();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // ignore storage errors
    }
  }
  return headers;
}

export function playDeliveryAlertTone(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [587.33, 880.0, 1174.66]; // D5 -> A5 -> D6 crisp royal chime
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);
      gain.gain.setValueAtTime(0.001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.36);
    });

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1000);
  } catch {
    // Ignore autoplay / audio restrictions
  }
}
