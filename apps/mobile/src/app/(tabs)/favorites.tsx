import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Field } from '@/components/feature';
import { Avatar, Card, Crest, Divider, Loading, Pill, Screen, SectionHeader, UnavailableNote } from '@/components/ui';
import { useNational, useSearch, useTeamSearch } from '@/lib/api';
import { useDebounced } from '@/lib/hooks';
import { type FollowEntity, type FollowKind, usePrefs } from '@/lib/store';
import { font, space, useTheme } from '@/lib/theme';

const COUNTRIES = ['Sverige', 'England', 'Spanien', 'Tyskland', 'Italien', 'Frankrike', 'Nederländerna', 'Portugal', 'Norge', 'Danmark', 'Skottland', 'Turkiet', 'Belgien', 'Österrike', 'Grekland', 'USA', 'Brasilien', 'Argentina'];

const KIND: Array<{ kind: FollowKind; title: string; icon: keyof typeof Ionicons.glyphMap }> = [
  { kind: 'teams', title: 'Klubbar', icon: 'shield' },
  { kind: 'players', title: 'Spelare', icon: 'person' },
  { kind: 'competitions', title: 'Ligor och turneringar', icon: 'trophy' },
  { kind: 'nationalTeams', title: 'Landslag', icon: 'flag' },
  { kind: 'countries', title: 'Länder', icon: 'globe' },
];

/** Favoriter: allt användaren följer, och styr startsida, flöde och notiser. Sparas bara på enheten. */
export default function Favorites() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const [text, setText] = useState('');
  const q = useDebounced(text);
  const s = useSearch(q);
  const nat = useTeamSearch(q, true);
  const national = useNational();

  const path = (k: FollowKind) => (k === 'players' ? '/player/[id]' : k === 'competitions' ? '/league/[id]' : k === 'countries' ? null : '/team/[id]');
  const list = (k: FollowKind, items: FollowEntity[]) => (
    <Card>{items.map((e, i) => (
      <View key={e.id}>{i > 0 && <Divider />}
        <Pressable onPress={() => { const p = path(k); if (p) router.push({ pathname: p, params: { id: e.id } }); }} style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), padding: space(3) }}>
          {k === 'players' ? <Avatar uri={e.image} name={e.name} size={30} /> : <Crest uri={e.image} name={e.name} size={26} />}
          <View style={{ flex: 1 }}><Text style={{ color: c.text, fontWeight: '600' }}>{e.name}</Text>{e.subtitle && <Text style={[font.tiny, { color: c.textFaint }]}>{e.subtitle}</Text>}</View>
          <Pressable onPress={() => prefs.toggleFollow(k, e)} hitSlop={10} accessibilityLabel={`Sluta följa ${e.name}`}><Ionicons name="star" size={20} color={c.accent} /></Pressable>
        </Pressable>
      </View>
    ))}</Card>
  );

  const results = s.data?.results.filter((r) => r.kind === 'team' || r.kind === 'player' || r.kind === 'competition') ?? [];
  const kindOf = (k: string): FollowKind => (k === 'team' ? 'teams' : k === 'player' ? 'players' : 'competitions');

  return (
    <Screen>
      <Field value={text} onChange={setText} placeholder="Lägg till klubb, spelare, liga eller landslag" icon="add" />
      {q.length >= 2 && (
        s.isFetching && !s.data ? <Loading /> : (
          <Card>
            {results.slice(0, 10).map((r, i) => {
              const k = kindOf(r.kind);
              const on = prefs.isFollowing(k, r.id);
              return (
                <View key={`${r.kind}:${r.id}`}>{i > 0 && <Divider />}
                  <Pressable onPress={() => prefs.toggleFollow(k, { id: r.id, name: r.title, image: r.image, subtitle: r.subtitle })} style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), padding: space(3) }}>
                    {r.kind === 'player' ? <Avatar uri={r.image} name={r.title} size={30} /> : <Crest uri={r.image} name={r.title} size={26} />}
                    <View style={{ flex: 1 }}><Text style={{ color: c.text, fontWeight: '600' }}>{r.title}</Text><Text style={[font.tiny, { color: c.textFaint }]}>{r.kind === 'team' ? 'Klubb' : r.kind === 'player' ? 'Spelare' : 'Tävling'}{r.subtitle ? ` · ${r.subtitle}` : ''}</Text></View>
                    <Ionicons name={on ? 'star' : 'star-outline'} size={20} color={on ? c.accent : c.textFaint} />
                  </Pressable>
                </View>
              );
            })}
            {(nat.data?.results ?? []).slice(0, 5).map((t) => {
              const on = prefs.isFollowing('nationalTeams', t.id);
              return (
                <View key={`nat:${t.id}`}><Divider />
                  <Pressable onPress={() => prefs.toggleFollow('nationalTeams', { id: t.id, name: t.name, image: t.logo, subtitle: 'Landslag' })} style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), padding: space(3) }}>
                    <Crest uri={t.logo} name={t.name} size={26} />
                    <View style={{ flex: 1 }}><Text style={{ color: c.text, fontWeight: '600' }}>{t.name}</Text><Text style={[font.tiny, { color: c.textFaint }]}>Landslag</Text></View>
                    <Ionicons name={on ? 'star' : 'star-outline'} size={20} color={on ? c.accent : c.textFaint} />
                  </Pressable>
                </View>
              );
            })}
            {results.length === 0 && !(nat.data?.results.length) && <Text style={{ color: c.textDim, padding: space(4) }}>Inga träffar i anslutna data.</Text>}
          </Card>
        )
      )}

      {KIND.map(({ kind, title, icon }) => (
        <View key={kind} style={{ gap: space(3) }}>
          <SectionHeader title={`${title} (${prefs[kind].length})`} icon={icon} />
          {kind === 'countries' ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
              {COUNTRIES.map((n) => <Pill key={n} label={n} active={prefs.isFollowing('countries', n)} onPress={() => prefs.toggleFollow('countries', { id: n, name: n })} />)}
            </View>
          ) : kind === 'nationalTeams' && prefs.nationalTeams.length === 0 ? (
            national.data?.featured.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
                {national.data.featured.map((t) => <Pill key={t.id} label={t.name} icon="add" onPress={() => prefs.toggleFollow('nationalTeams', { id: t.id, name: t.name, image: t.logo, subtitle: 'Landslag' })} />)}
              </View>
            ) : <UnavailableNote compact info={national.data?.note ?? 'Sök efter ett landslag ovan.'} />
          ) : prefs[kind].length === 0 ? <Text style={{ color: c.textDim }}>Inga ännu – sök ovan.</Text> : list(kind, prefs[kind])}
        </View>
      ))}
      <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Favoriter sparas bara på enheten. De styr startsidan, Daily Briefing, tidslinjen och – om du slår på notiser – vad du får notiser om. Länder används för att filtrera ligakatalog och nyheter.</Text>
    </Screen>
  );
}
