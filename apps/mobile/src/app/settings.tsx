import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { type AlertType, DEFAULT_ALERT_TYPES } from '@ufa/core';
import { useState } from 'react';
import { Alert, Platform, Pressable, Switch, Text, View } from 'react-native';
import { Card, Divider, Pill, Screen, SectionHeader, UnavailableNote } from '@/components/ui';
import { useSources } from '@/lib/api';
import { disablePush, enablePush, syncPush } from '@/lib/notifications';
import { type FollowEntity, type HomeSection, usePrefs } from '@/lib/store';
import { font, space, useTheme } from '@/lib/theme';

const SECTION_LABEL: Record<HomeSection, string> = {
  live: 'Live-matcher', favorites: 'Mina lag', bigMatches: 'Största matcherna', today: 'Dagens matcher', upcoming: 'Kommande',
  results: 'Senaste resultat', ai: 'AI-analyser', news: 'Nyheter', leagues: 'Populära ligor',
};
const ALERT_LABEL: Record<AlertType, string> = {
  kickoff: 'Matchstart', goal: 'Mål', halftime: 'Halvtid', fulltime: 'Slutresultat', 'red-card': 'Röda kort', lineups: 'Startelvor',
  'penalty-missed': 'Missade straffar', var: 'VAR-beslut', transfer: 'Transfernyheter', 'player-performance': 'Favoritspelares prestationer',
};

function ToggleRow({ label, value, onChange, sub }: { label: string; value: boolean; onChange: (v: boolean) => void; sub?: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', padding: space(4), gap: space(3) }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.text }}>{label}</Text>
        {sub && <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{sub}</Text>}
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: c.accent, false: c.border }} thumbColor="#fff" />
    </View>
  );
}

function confirm(title: string, msg: string, onOk: () => void) {
  if (Platform.OS === 'web') { if (globalThis.confirm?.(`${title}\n\n${msg}`)) onOk(); return; }
  Alert.alert(title, msg, [{ text: 'Avbryt', style: 'cancel' }, { text: 'Radera', style: 'destructive', onPress: onOk }]);
}

export default function Settings() {
  const { c } = useTheme();
  const qc = useQueryClient();
  const prefs = usePrefs();
  const sources = useSources();
  const [pushMsg, setPushMsg] = useState<string>();
  const [expanded, setExpanded] = useState<string>();

  const togglePush = async (on: boolean) => {
    if (on) {
      const r = await enablePush(usePrefs.getState());
      if (r.ok) { prefs.setNotifications({ enabled: true }); setPushMsg(undefined); } else setPushMsg(r.reason);
    } else {
      await disablePush(prefs.deviceId);
      prefs.setNotifications({ enabled: false });
    }
  };
  const afterChange = () => { if (usePrefs.getState().notifications.enabled) void syncPush(usePrefs.getState()).catch(() => undefined); };

  const followList = (kind: 'teams' | 'players' | 'competitions', title: string, prefix: string) => (
    prefs[kind].length === 0 ? null : (
      <View>
        <Text style={[font.tiny, { color: c.textFaint, paddingHorizontal: space(4), paddingTop: space(3) }]}>{title.toUpperCase()}</Text>
        {prefs[kind].map((e: FollowEntity) => {
          const key = `${prefix}:${e.id}`;
          const ov = prefs.notifications.overrides[key] ?? {};
          return (
            <View key={e.id}>
              <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space(4), paddingVertical: space(2.5), gap: space(3) }}>
                <Text style={{ color: c.text, flex: 1 }}>{e.name}</Text>
                <Pressable onPress={() => setExpanded(expanded === key ? undefined : key)} hitSlop={8} accessibilityLabel={`Notiser för ${e.name}`}>
                  <Ionicons name="notifications-outline" size={18} color={Object.keys(ov).length ? c.accent : c.textFaint} />
                </Pressable>
                <Pressable onPress={() => { prefs.toggleFollow(kind, e); afterChange(); }} hitSlop={8} accessibilityLabel={`Sluta följa ${e.name}`}>
                  <Ionicons name="close-circle-outline" size={20} color={c.textFaint} />
                </Pressable>
              </View>
              {expanded === key && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2), paddingHorizontal: space(4), paddingBottom: space(3) }}>
                  {(Object.keys(ALERT_LABEL) as AlertType[]).filter((t) => t !== 'transfer' || kind !== 'players').map((t) => {
                    const eff = ov[t] ?? prefs.notifications.types[t] ?? DEFAULT_ALERT_TYPES[t];
                    return <Pill key={t} label={ALERT_LABEL[t]} active={eff} onPress={() => { prefs.setOverride(key, t, !eff); afterChange(); }} />;
                  })}
                </View>
              )}
            </View>
          );
        })}
      </View>
    )
  );

  return (
    <Screen>
      <SectionHeader title="Utseende" icon="color-palette" />
      <Card style={{ padding: space(4), gap: space(3) }}>
        <View style={{ flexDirection: 'row', gap: space(2) }}>
          {(['system', 'dark', 'light'] as const).map((t) => <Pill key={t} label={{ system: 'System', dark: 'Mörkt', light: 'Ljust' }[t]} active={prefs.theme === t} onPress={() => prefs.setTheme(t)} />)}
        </View>
        <View style={{ flexDirection: 'row', gap: space(2) }}>
          {(['sv', 'en'] as const).map((l) => <Pill key={l} label={l === 'sv' ? 'Svenska' : 'English'} active={prefs.language === l} onPress={() => prefs.setLanguage(l)} />)}
        </View>
      </Card>

      <SectionHeader title="Startsida" icon="home" />
      <Card>
        {prefs.homeSections.map((s, i) => (
          <View key={s.id}>
            {i > 0 && <Divider />}
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space(4), paddingVertical: space(2), gap: space(3) }}>
              <Switch value={s.visible} onValueChange={() => prefs.toggleSection(s.id)} trackColor={{ true: c.accent, false: c.border }} thumbColor="#fff" />
              <Text style={{ color: s.visible ? c.text : c.textFaint, flex: 1 }}>{SECTION_LABEL[s.id]}</Text>
              <Pressable onPress={() => prefs.moveSection(s.id, -1)} hitSlop={8} accessibilityLabel="Flytta upp"><Ionicons name="chevron-up" size={20} color={c.textDim} /></Pressable>
              <Pressable onPress={() => prefs.moveSection(s.id, 1)} hitSlop={8} accessibilityLabel="Flytta ned"><Ionicons name="chevron-down" size={20} color={c.textDim} /></Pressable>
            </View>
          </View>
        ))}
      </Card>

      <SectionHeader title="Notiser" icon="notifications" />
      <Card>
        <ToggleRow label="Pushnotiser" value={prefs.notifications.enabled} onChange={(v) => void togglePush(v)} sub="För följda lag, spelare och ligor. Inga dubbletter." />
        {pushMsg && <View style={{ paddingHorizontal: space(4), paddingBottom: space(3) }}><UnavailableNote compact info={pushMsg} /></View>}
        <Divider />
        {(Object.keys(ALERT_LABEL) as AlertType[]).map((t) => (
          <ToggleRow key={t} label={ALERT_LABEL[t]} value={prefs.notifications.types[t] ?? DEFAULT_ALERT_TYPES[t]} onChange={(v) => { prefs.setNotifications({ types: { ...prefs.notifications.types, [t]: v } }); afterChange(); }} />
        ))}
        <Divider />
        <ToggleRow label="Tysta timmar 23–07" sub="Endast mål skickas under natten" value={!!prefs.notifications.quietHours} onChange={(v) => { prefs.setNotifications({ quietHours: v ? { from: 23, to: 7 } : undefined }); afterChange(); }} />
      </Card>

      <SectionHeader title="Följer" icon="star" />
      <Card>
        {followList('teams', 'Lag', 'team')}
        {followList('players', 'Spelare', 'player')}
        {followList('competitions', 'Ligor & turneringar', 'competition')}
        {!prefs.teams.length && !prefs.players.length && !prefs.competitions.length && <Text style={{ color: c.textDim, padding: space(4) }}>Du följer inget ännu.</Text>}
      </Card>

      <SectionHeader title="Smart minne & integritet" icon="shield-checkmark" />
      <Card>
        <ToggleRow label="Kom ihåg sökningar" value={prefs.rememberSearches} onChange={prefs.setRememberSearches} sub={`${prefs.recentSearches.length} sparade`} />
        <Divider />
        <Pressable onPress={() => { prefs.clearSearches(); }} style={{ padding: space(4) }}><Text style={{ color: c.text }}>Rensa sökhistorik</Text></Pressable>
        <Divider />
        <Pressable onPress={() => { qc.clear(); }} style={{ padding: space(4) }}><Text style={{ color: c.text }}>Töm sparad matchdata (cache)</Text></Pressable>
        <Divider />
        <Pressable onPress={() => confirm('Radera all sparad information?', 'Favoriter, inställningar, sökhistorik och notisregistrering tas bort från enheten och servern.', () => { void disablePush(prefs.deviceId); qc.clear(); prefs.resetAll(); })} style={{ padding: space(4) }}>
          <Text style={{ color: c.loss, fontWeight: '700' }}>Radera all min data</Text>
        </Pressable>
        <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500', paddingHorizontal: space(4), paddingBottom: space(4) }]}>
          Allt sparas lokalt på enheten. Servern får bara pushtoken och notisinställningar när du slår på notiser – inget namn, ingen e-post.
        </Text>
      </Card>

      <SectionHeader title="Datakällor" icon="server" />
      <Card style={{ padding: space(4), gap: space(3) }}>
        {sources.data?.football.map((s) => (
          <View key={s.id} style={{ gap: 2 }}>
            <Text style={{ color: c.text, fontWeight: '700' }}>{s.label} {s.live ? '· live' : '· ej live'}</Text>
            <Text style={[font.tiny, { color: c.textDim, fontWeight: '500' }]}>{s.attribution}</Text>
          </View>
        ))}
        <Text style={[font.tiny, { color: c.textDim }]}>AI-analytiker: {sources.data?.ai ? 'aktiv' : 'ej konfigurerad'} · Nyheter: {sources.data?.news ? 'aktiva' : 'ej konfigurerade'} · Video: {sources.data?.video ? 'aktiv' : 'ej konfigurerad'}</Text>
      </Card>
    </Screen>
  );
}
