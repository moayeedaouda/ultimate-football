import { Ionicons } from '@expo/vector-icons';
import type { Position, XIPlayer } from '@ufa/core';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Field, TestDataBadge, isDemo } from '@/components/feature';
import { Avatar, Card, Crest, Divider, Loading } from '@/components/ui';
import { dataOf, unavailable, useSearch, useTeam } from '@/lib/api';
import { useDebounced } from '@/lib/hooks';
import { POSITION_LABEL } from '@/lib/format';
import { font, space, useTheme } from '@/lib/theme';

/**
 * Välj spelare: sök direkt på spelare, eller sök ett lag och välj ur truppen.
 * Bara spelare som finns i datakällan kan väljas – inga påhittade namn.
 */
export function PlayerPicker({ visible, title, onPick, onClose }: { visible: boolean; title: string; onPick: (p: XIPlayer) => void; onClose: () => void }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const [teamId, setTeamId] = useState<string | null>(null);
  const q = useDebounced(text);
  const s = useSearch(q);
  const players = (s.data?.results ?? []).filter((r) => r.kind === 'player');
  const teams = (s.data?.results ?? []).filter((r) => r.kind === 'team').slice(0, 6);
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + space(3) }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space(4), gap: space(3), marginBottom: space(3) }}>
          {teamId ? <Pressable onPress={() => setTeamId(null)} hitSlop={10} accessibilityLabel="Tillbaka"><Ionicons name="chevron-back" size={24} color={c.text} /></Pressable> : null}
          <Text style={[font.h2, { color: c.text, flex: 1 }]}>{title}</Text>
          <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Stäng"><Ionicons name="close" size={26} color={c.text} /></Pressable>
        </View>
        <ScrollView contentContainerStyle={{ padding: space(4), gap: space(3), paddingBottom: insets.bottom + space(10) }} keyboardShouldPersistTaps="handled">
          {teamId ? <Squad teamId={teamId} onPick={onPick} /> : (
            <>
              <Field value={text} onChange={setText} placeholder="Sök spelare eller lag" />
              {q.length < 2 ? <Text style={{ color: c.textDim }}>Sök på spelarens namn, eller på ett lag för att välja ur truppen.</Text> : s.isFetching && !s.data ? <Loading /> : (
                <>
                  {players.length > 0 && (
                    <Card>{players.map((r, i) => (
                      <View key={r.id}>{i > 0 && <Divider />}
                        <Pressable onPress={() => onPick({ id: r.id, name: r.title, photo: r.image, team: r.subtitle ? { id: '', name: r.subtitle } : undefined })} style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), padding: space(3) }}>
                          <Avatar uri={r.image} name={r.title} size={32} />
                          <View style={{ flex: 1 }}><Text style={{ color: c.text, fontWeight: '600' }}>{r.title}</Text>{r.subtitle && <Text style={[font.tiny, { color: c.textFaint }]}>{r.subtitle}</Text>}</View>
                          <TestDataBadge show={isDemo(r.id)} />
                        </Pressable>
                      </View>
                    ))}</Card>
                  )}
                  {teams.length > 0 && (
                    <Card>{teams.map((r, i) => (
                      <View key={r.id}>{i > 0 && <Divider />}
                        <Pressable onPress={() => setTeamId(r.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), padding: space(3) }}>
                          <Crest uri={r.image} name={r.title} size={28} />
                          <Text style={{ color: c.text, fontWeight: '600', flex: 1 }}>{r.title} – välj ur truppen</Text>
                          <Ionicons name="chevron-forward" size={18} color={c.textFaint} />
                        </Pressable>
                      </View>
                    ))}</Card>
                  )}
                  {players.length === 0 && teams.length === 0 && <Text style={{ color: c.textDim }}>Inga träffar i anslutna data.</Text>}
                </>
              )}
            </>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

function Squad({ teamId, onPick }: { teamId: string; onPick: (p: XIPlayer) => void }) {
  const { c } = useTheme();
  const q = useTeam(teamId);
  if (q.isPending) return <Loading />;
  const t = q.data && dataOf(q.data.team);
  if (!t) return q.data && unavailable(q.data.team) ? <Text style={{ color: c.textDim }}>{q.data.team.message}</Text> : null;
  if (!t.squad?.length) return <Text style={{ color: c.textDim }}>Källan levererar ingen trupp för {t.team.name}.</Text>;
  const order: Position[] = ['GK', 'DF', 'MF', 'FW'];
  const sorted = [...t.squad].sort((a, b) => order.indexOf(a.position ?? 'FW') - order.indexOf(b.position ?? 'FW'));
  return (
    <Card>
      {sorted.map((p, i) => (
        <View key={p.id}>{i > 0 && <Divider />}
          <Pressable onPress={() => onPick({ id: p.id, name: p.name, photo: p.photo, position: p.position, team: { id: t.team.id, name: t.team.name, logo: t.team.logo }, nationality: p.nationality })} style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), padding: space(3) }}>
            <Avatar uri={p.photo} name={p.name} size={32} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.text, fontWeight: '600' }}>{p.name}</Text>
              <Text style={[font.tiny, { color: c.textFaint }]}>{p.position ? POSITION_LABEL[p.position] : 'Position okänd'}{p.nationality ? ` · ${p.nationality}` : ''}</Text>
            </View>
            <TestDataBadge show={isDemo(p.id)} />
          </Pressable>
        </View>
      ))}
    </Card>
  );
}
