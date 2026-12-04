import { Ionicons } from '@expo/vector-icons';
import type { SearchDoc } from '@ufa/core';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { MatchRow } from '@/components/match';
import { Avatar, Card, Crest, Divider, Loading, Pill, Screen, SectionHeader } from '@/components/ui';
import { useSearch } from '@/lib/api';
import { usePrefs } from '@/lib/store';
import { font, radius, space, useTheme } from '@/lib/theme';

const KIND_LABEL: Record<SearchDoc['kind'], string> = { team: 'Lag', player: 'Spelare', competition: 'Tävling', fixture: 'Match', coach: 'Tränare', news: 'Nyhet' };

function useDebounced(v: string, ms = 180) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

export default function Search() {
  const { c } = useTheme();
  const [text, setText] = useState('');
  const q = useDebounced(text);
  const s = useSearch(q);
  const prefs = usePrefs();
  const open = (r: SearchDoc) => {
    prefs.addSearch(q);
    const path = r.kind === 'team' ? '/team/[id]' : r.kind === 'player' ? '/player/[id]' : r.kind === 'competition' ? '/league/[id]' : '/match/[id]';
    router.push({ pathname: path, params: { id: r.id } });
  };
  const kindOf = (r: SearchDoc) => (r.kind === 'team' ? 'teams' : r.kind === 'player' ? 'players' : r.kind === 'competition' ? 'competitions' : null);
  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), backgroundColor: c.cardAlt, borderRadius: radius.pill, paddingHorizontal: space(4) }}>
        <Ionicons name="search" size={18} color={c.textFaint} />
        <TextInput autoFocus value={text} onChangeText={setText} placeholder="Spelare, lag, ligor, matcher, nyheter…" placeholderTextColor={c.textFaint} style={{ flex: 1, color: c.text, paddingVertical: space(3), fontSize: 16 }} returnKeyType="search" onSubmitEditing={() => prefs.addSearch(text)} />
        {text ? <Pressable onPress={() => setText('')} hitSlop={10}><Ionicons name="close-circle" size={18} color={c.textFaint} /></Pressable> : null}
      </View>
      {q.length < 2 && prefs.recentSearches.length > 0 && (
        <>
          <SectionHeader title="Senaste sökningar" action="Rensa" onAction={prefs.clearSearches} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>{prefs.recentSearches.map((r) => <Pill key={r} label={r} icon="time-outline" onPress={() => setText(r)} />)}</View>
        </>
      )}
      {s.isFetching && !s.data && <Loading />}
      {s.data && (
        <>
          {s.data.results.length > 0 && (
            <Card>
              {s.data.results.map((r, i) => {
                const k = kindOf(r);
                const following = k ? prefs[k].some((x) => x.id === r.id) : false;
                return (
                  <View key={`${r.kind}:${r.id}`}>
                    {i > 0 && <Divider />}
                    <Pressable onPress={() => open(r)} style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), padding: space(3), paddingHorizontal: space(4) }}>
                      {r.kind === 'player' ? <Avatar uri={r.image} name={r.title} size={32} /> : <Crest uri={r.image} name={r.title} size={30} />}
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: c.text, fontWeight: '600' }}>{r.title}</Text>
                        <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{KIND_LABEL[r.kind]}{r.subtitle ? ` · ${r.subtitle}` : ''}</Text>
                      </View>
                      {k && (
                        <Pressable onPress={() => prefs.toggleFollow(k, { id: r.id, name: r.title, image: r.image, subtitle: r.subtitle })} hitSlop={10} accessibilityLabel={following ? 'Sluta följa' : 'Följ'}>
                          <Ionicons name={following ? 'star' : 'star-outline'} size={20} color={following ? c.accent : c.textFaint} />
                        </Pressable>
                      )}
                    </Pressable>
                  </View>
                );
              })}
            </Card>
          )}
          {s.data.fixtures.length > 0 && <><SectionHeader title="Matcher idag" /><Card>{s.data.fixtures.map((f) => <MatchRow key={f.id} f={f} showCompetition />)}</Card></>}
          {s.data.news.length > 0 && <><SectionHeader title="Nyheter" /><Card>{s.data.news.map((n) => <Text key={n.id} style={{ color: c.text, padding: space(4) }}>{n.title}</Text>)}</Card></>}
          {q.length >= 2 && !s.isFetching && !s.data.results.length && !s.data.fixtures.length && <Text style={{ color: c.textDim }}>Inga träffar för "{q}".</Text>}
        </>
      )}
    </Screen>
  );
}
