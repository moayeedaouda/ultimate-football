/**
 * Skickar pushnotiser via Expo Push Service (fungerar för både iOS/APNs och Android/FCM
 * när appen är byggd med EAS och har push-credentials). Docs: docs.expo.dev/push-notifications
 */
export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  /** Samma collapseId ersätter tidigare notis (t.ex. ständigt uppdaterad matchstatus). */
  collapseId?: string;
}

export interface PushResult {
  sent: number;
  invalidTokens: string[];
  errors: string[];
}

export class ExpoPushSender {
  constructor(private accessToken?: string, private fetchFn: typeof fetch = fetch) {}

  async send(messages: PushMessage[]): Promise<PushResult> {
    const result: PushResult = { sent: 0, invalidTokens: [], errors: [] };
    for (let i = 0; i < messages.length; i += 100) {
      const batch = messages.slice(i, i + 100);
      const res = await this.fetchFn('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: {
          accept: 'application/json', 'content-type': 'application/json',
          ...(this.accessToken ? { authorization: `Bearer ${this.accessToken}` } : {}),
        },
        body: JSON.stringify(batch.map((m) => ({ to: m.to, title: m.title, body: m.body, data: m.data, sound: 'default', priority: 'high', ...(m.collapseId ? { collapseId: m.collapseId } : {}) }))),
      });
      if (!res.ok) {
        result.errors.push(`Expo push HTTP ${res.status}`);
        continue;
      }
      const body = (await res.json()) as { data?: Array<{ status: 'ok' | 'error'; message?: string; details?: { error?: string } }> };
      (body.data ?? []).forEach((t, j) => {
        if (t.status === 'ok') result.sent++;
        else if (t.details?.error === 'DeviceNotRegistered') result.invalidTokens.push(batch[j]!.to);
        else result.errors.push(t.message ?? 'okänt fel');
      });
    }
    return result;
  }
}
