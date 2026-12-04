import { Ionicons } from '@expo/vector-icons';
import type { Fixture, MatchEvent } from '@ufa/core';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { isFinished, isLive, statusLabel } from '@/lib/format';
import { useSpoiler } from '@/lib/spoiler';
import { usePrefs } from '@/lib/store';
import { font, radius, space, useTheme } from '@/lib/theme';
import { Card, Crest, Divider, LiveDot } from './ui';

export function openMatch(id: string) {
  router.push({ pathname: '/match/[id]', params: { id } });
}

/** Kompakt matchrad (FotMob-stil): status | lag + resultat. */
export function MatchRow({ f, showCompetition }: { f: Fixture; showCompetition?: boolean }) {
  const { c } = useTheme();
  const lang = usePrefs((s) => s.language);
  const live = isLive(f.status);
  const done = isFinished(f.status);
  const teams = usePrefs((s) => s.teams);
  const fav = teams.some((t) => t.id === f.home.id || t.id === f.away.id);
  const { hidden } = useSpoiler(f);
  const winner = !hidden && done && f.score.home !== null && f.score.away !== null ? (f.score.home > f.score.away ? 'home' : f.score.away > f.score.home ? 'away' : null) : null;
  const side = (s: 'home' | 'away') => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2.5) }}>
      <Crest uri={f[s].logo} name={f[s].name} size={20} />
      <Text numberOfLines={1} style={[font.body, { flex: 1, color: c.text, fontWeight: winner === s ? '700' : '500', opacity: winner && winner !== s ? 0.7 : 1 }]}>
        {f[s].shortName ?? f[s].name}
      </Text>
      <Text style={[font.score, { fontSize: 16, color: live ? c.live : c.text, minWidth: 18, textAlign: 'right', opacity: winner && winner !== s ? 0.7 : 1 }]}>
        {hidden ? '•' : f.score[s] ?? ''}
      </Text>
    </View>
  );
  return (
    <Pressable onPress={() => openMatch(f.id)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', paddingVertical: space(3), paddingHorizontal: space(4), gap: space(3), backgroundColor: pressed ? c.cardAlt : 'transparent' })} accessibilityRole="button" accessibilityLabel={`${f.home.name} mot ${f.away.name}${hidden ? ', resultat dolt' : ''}`}>
      <View style={{ width: 54, alignItems: 'center', gap: 3 }}>
        {live && <LiveDot />}
        <Text style={[font.small, { color: live ? c.live : f.status === 'unknown' ? c.warning : c.textDim, fontWeight: live ? '800' : '600', textAlign: 'center', fontSize: f.status === 'unknown' ? 10 : 13 }]}>
          {statusLabel(f, lang)}
        </Text>
      </View>
      <View style={{ flex: 1, gap: space(2) }}>
        {showCompetition && <Text style={[font.tiny, { color: c.textFaint }]}>{f.competition.name}</Text>}
        {side('home')}
        {side('away')}
      </View>
      {fav && <Ionicons name="star" size={12} color={c.accent} />}
    </Pressable>
  );
}

/** Matcher grupperade per tävling. */
export function FixtureList({ fixtures, emptyText }: { fixtures: Fixture[]; emptyText?: string }) {
  const { c } = useTheme();
  const groups = new Map<string, Fixture[]>();
  for (const f of fixtures) groups.set(f.competition.id, [...(groups.get(f.competition.id) ?? []), f]);
  if (fixtures.length === 0) return <Text style={{ color: c.textDim, padding: space(2) }}>{emptyText ?? 'Inga matcher'}</Text>;
  return (
    <View style={{ gap: space(3) }}>
      {[...groups.values()].map((list) => (
        <Card key={list[0]!.competition.id}>
          <Pressable onPress={() => router.push({ pathname: '/league/[id]', params: { id: list[0]!.competition.id } })} style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), padding: space(3), paddingHorizontal: space(4), backgroundColor: c.cardAlt }}>
            <Crest uri={list[0]!.competition.logo} name={list[0]!.competition.name} size={18} />
            <Text style={[font.small, { color: c.text, fontWeight: '700', flex: 1 }]}>{list[0]!.competition.name}</Text>
            {list[0]!.competition.country && <Text style={[font.tiny, { color: c.textFaint }]}>{list[0]!.competition.country.name}</Text>}
            <Ionicons name="chevron-forward" size={14} color={c.textFaint} />
          </Pressable>
          {list.map((f, i) => (
            <View key={f.id}>
              {i > 0 && <Divider />}
              <MatchRow f={f} />
            </View>
          ))}
        </Card>
      ))}
    </View>
  );
}

/** Stort matchkort för horisontella listor (live / största matcherna). */
export function MatchCard({ f, highlight }: { f: Fixture; highlight?: string }) {
  const { c } = useTheme();
  const lang = usePrefs((s) => s.language);
  const live = isLive(f.status);
  const { hidden } = useSpoiler(f);
  return (
    <Card onPress={() => openMatch(f.id)} style={{ width: 236, padding: space(4), gap: space(3), borderColor: live ? c.live : c.border, borderWidth: live ? 1 : undefined }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text numberOfLines={1} style={[font.tiny, { color: c.textFaint, flex: 1 }]}>{f.competition.name}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          {live && <LiveDot />}
          <Text style={[font.tiny, { color: live ? c.live : c.textDim }]}>{statusLabel(f, lang)}</Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        {(['home', 'away'] as const).map((s) => (
          <View key={s} style={{ alignItems: 'center', gap: space(2), width: 70 }}>
            <Crest uri={f[s].logo} name={f[s].name} size={36} />
            <Text numberOfLines={1} style={[font.tiny, { color: c.text, textAlign: 'center' }]}>{f[s].shortName ?? f[s].name}</Text>
          </View>
        ))}
        <Text style={[font.score, { fontSize: 24, color: live ? c.live : c.text, position: 'absolute', left: 0, right: 0, textAlign: 'center' }]}>
          {hidden ? '• – •' : f.score.home !== null ? `${f.score.home} – ${f.score.away}` : 'vs'}
        </Text>
      </View>
      {highlight && <Text numberOfLines={2} style={[font.tiny, { color: c.accent, fontWeight: '600' }]}>{highlight}</Text>}
    </Card>
  );
}

const EVENT_ICON: Record<MatchEvent['type'], { icon: keyof typeof Ionicons.glyphMap; color: (c: ReturnType<typeof useTheme>['c']) => string }> = {
  goal: { icon: 'football', color: (c) => c.text },
  'penalty-goal': { icon: 'football', color: (c) => c.text },
  'own-goal': { icon: 'football', color: (c) => c.loss },
  'missed-penalty': { icon: 'close-circle-outline', color: (c) => c.loss },
  yellow: { icon: 'square', color: () => '#FACC15' },
  'second-yellow': { icon: 'square', color: () => '#F97316' },
  red: { icon: 'square', color: () => '#EF4444' },
  substitution: { icon: 'swap-vertical', color: (c) => c.accent },
  var: { icon: 'tv-outline', color: (c) => c.textDim },
};

export function EventTimeline({ events, homeId }: { events: MatchEvent[]; homeId: string }) {
  const { c } = useTheme();
  const label = (e: MatchEvent) =>
    ({ goal: 'Mål', 'penalty-goal': 'Mål (straff)', 'own-goal': 'Självmål', 'missed-penalty': 'Missad straff', yellow: 'Gult kort', 'second-yellow': 'Andra gula', red: 'Rött kort', substitution: 'Byte', var: 'VAR' })[e.type];
  return (
    <View style={{ gap: 0 }}>
      {events.map((e) => {
        const home = e.teamId === homeId;
        const ic = EVENT_ICON[e.type];
        return (
          <View key={e.id} style={{ flexDirection: home ? 'row' : 'row-reverse', alignItems: 'center', paddingVertical: space(2.5), gap: space(3) }}>
            <View style={{ flex: 1, alignItems: home ? 'flex-start' : 'flex-end' }}>
              <Text style={[font.body, { color: c.text, fontWeight: '600', textAlign: home ? 'left' : 'right' }]}>
                {e.type === 'substitution' ? e.related?.name ?? '' : e.player?.name ?? label(e)}
              </Text>
              <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500', textAlign: home ? 'left' : 'right' }]}>
                {e.type === 'substitution' ? `Ut: ${e.player?.name ?? '–'}` : e.related?.name && e.type.includes('goal') ? `Assist: ${e.related.name}` : label(e)}
              </Text>
            </View>
            <View style={{ alignItems: 'center', width: 64, gap: 2 }}>
              <Ionicons name={ic.icon} size={15} color={ic.color(c)} />
              <Text style={[font.tiny, { color: c.textDim }]}>{e.minute}{e.extraMinute ? `+${e.extraMinute}` : ''}'</Text>
            </View>
            <View style={{ flex: 1 }} />
          </View>
        );
      })}
    </View>
  );
}

export function ScoreHeader({ f }: { f: Fixture }) {
  const { c } = useTheme();
  const { hidden, reveal } = useSpoiler(f);
  const lang = usePrefs((s) => s.language);
  const live = isLive(f.status);
  const team = (s: 'home' | 'away') => (
    <Pressable onPress={() => router.push({ pathname: '/team/[id]', params: { id: f[s].id } })} style={{ flex: 1, alignItems: 'center', gap: space(2) }}>
      <Crest uri={f[s].logo} name={f[s].name} size={56} />
      <Text numberOfLines={2} style={[font.h3, { color: c.text, textAlign: 'center' }]}>{f[s].shortName ?? f[s].name}</Text>
    </Pressable>
  );
  return (
    <View style={{ padding: space(4), paddingTop: space(2), gap: space(3), backgroundColor: c.surface, borderBottomWidth: 1, borderColor: c.border }}>
      <Text style={[font.tiny, { color: c.textFaint, textAlign: 'center' }]}>{f.competition.name}{f.round ? ` · ${f.round}` : ''}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {team('home')}
        <View style={{ alignItems: 'center', minWidth: 110, gap: 4 }}>
          {hidden ? (
            <Pressable onPress={reveal} accessibilityRole="button" accessibilityLabel="Visa resultat" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space(3), paddingVertical: space(2), borderRadius: radius.pill, borderWidth: 1, borderColor: c.border }}>
              <Ionicons name="eye-outline" size={16} color={c.accent} />
              <Text style={[font.small, { color: c.text }]}>Visa resultat</Text>
            </Pressable>
          ) : (
            <Text style={[font.score, { fontSize: 38, color: live ? c.live : c.text }]}>
              {f.score.home !== null ? `${f.score.home} – ${f.score.away}` : new Date(f.kickoff).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })}
            </Text>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space(2.5), paddingVertical: 3, borderRadius: radius.pill, backgroundColor: live ? c.live + '22' : c.cardAlt }}>
            {live && <LiveDot />}
            <Text style={[font.tiny, { color: live ? c.live : c.textDim }]}>{f.status === 'scheduled' ? (lang === 'sv' ? 'Ej startad' : 'Not started') : statusLabel(f, lang)}</Text>
          </View>
          {!hidden && f.halftime && <Text style={[font.tiny, { color: c.textFaint }]}>HT {f.halftime.home}–{f.halftime.away}</Text>}
          {!hidden && f.penalties && <Text style={[font.tiny, { color: c.textFaint }]}>Straffar {f.penalties.home}–{f.penalties.away}</Text>}
        </View>
        {team('away')}
      </View>
      <Text style={[font.tiny, { color: c.textFaint, textAlign: 'center', fontWeight: '500' }]}>
        {new Date(f.kickoff).toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' })}
        {f.venue ? ` · ${f.venue}` : ''}{f.referee ? ` · Domare: ${f.referee}` : ''}
      </Text>
    </View>
  );
}
