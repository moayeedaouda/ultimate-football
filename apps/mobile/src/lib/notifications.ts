import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from './api';
import { type PrefsState, toServerPrefs } from './store';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

export type PushSetupResult = { ok: true } | { ok: false; reason: string };

/**
 * Begär tillstånd, hämtar Expo-pushtoken och registrerar enheten + inställningar hos servern.
 * Kräver fysisk enhet och ett EAS-projekt-id (app.json → extra.eas.projectId).
 */
export async function enablePush(prefs: PrefsState): Promise<PushSetupResult> {
  if (Platform.OS === 'web') return { ok: false, reason: 'Pushnotiser stöds i iOS- och Android-appen.' };
  if (!Device.isDevice) return { ok: false, reason: 'Pushnotiser kräver en fysisk enhet.' };
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('matches', { name: 'Matchhändelser', importance: Notifications.AndroidImportance.HIGH });
  }
  const { status: existing } = await Notifications.getPermissionsAsync();
  const status = existing === 'granted' ? existing : (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return { ok: false, reason: 'Notiser är inte tillåtna i systeminställningarna.' };
  const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
  if (!projectId) return { ok: false, reason: 'EAS-projekt-id saknas (app.json → extra.eas.projectId). Kör "eas init".' };
  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  await syncPush(prefs, token);
  return { ok: true };
}

let lastToken: string | undefined;
export async function syncPush(prefs: PrefsState, token = lastToken): Promise<void> {
  if (!token) return;
  lastToken = token;
  await api.registerDevice(prefs.deviceId, {
    pushToken: token,
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    prefs: toServerPrefs(prefs, -new Date().getTimezoneOffset()),
  });
}

export async function disablePush(deviceId: string): Promise<void> {
  await api.unregisterDevice(deviceId).catch(() => undefined);
}
