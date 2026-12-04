import { Ionicons } from '@expo/vector-icons';
import { analyzeXI, assign, changeFormation, decodeXI, emptyXI, encodeXI, FORMATIONS, ROLE_LABELS, type SavedXI, swap, type XIKind } from '@ufa/core';
import { router, useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, Share, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { TestDataBadge } from '@/components/feature';
import { PlayerPicker } from '@/components/picker';
import { Card, Loading, Pill, Screen, SectionHeader, UnavailableNote } from '@/components/ui';
import { XI_KIND_LABEL, XIPitch } from '@/components/xi';
import { api, dataOf, unavailable, useSources, useTeamOfPeriod, type XIAiAnalysis } from '@/lib/api';
import { usePrefs } from '@/lib/store';
import { font, radius, space, useTheme } from '@/lib/theme';

const newId = () => `xi-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export default function XIEditor() {
  const params = useLocalSearchParams<{ id: string; kind?: XIKind; code?: string; period?: 'week' | 'month' | 'season'; competition?: string }>();
  const { c } = useTheme();
  const { width } = useWindowDimensions();
  const saved = usePrefs((s) => s.lineups.find((x) => x.id === params.id));
  const save = usePrefs((s) => s.saveLineup);
  const remove = usePrefs((s) => s.deleteLineup);
  const sources = useSources();
  const period = useTeamOfPeriod(params.competition ?? '', params.period ?? 'week', !!params.period && !!params.competition);

  const initial = useMemo<SavedXI | null>(() => {
    if (saved) return saved;
    if (params.code) { try { return { ...decodeXI(params.code, newId()), name: `${decodeXI(params.code).name} (delad)` }; } catch { return null; } }
    if (params.period) return null; // fylls när perioden laddats
    return emptyXI(newId(), `Min ${XI_KIND_LABEL[params.kind ?? 'dream'].toLowerCase()}`, '4-3-3', params.kind ?? 'dream');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id, params.code]);
  const [xi, setXI] = useState<SavedXI | null>(initial);
  const [selected, setSelected] = useState<string | null>(null);
  const [picking, setPicking] = useState<string | null>(null);
  const [dirty, setDirty] = useState(!saved);
  const [ai, setAi] = useState<{ loading: boolean; result?: XIAiAnalysis | null; error?: string }>({ loading: false });
  const [shared, setShared] = useState<string | null>(null);

  useEffect(() => {
    const d = dataOf(period.data);
    if (params.period && d && !xi) setXI({ ...d.xi, id: newId() });
  }, [period.data, params.period, xi]);

  if (params.period && !xi) {
    return <Screen>{period.isPending ? <Loading label="Räknar fram elvan ur matchbetygen…" /> : unavailable(period.data) ? <UnavailableNote info={period.data} /> : null}</Screen>;
  }
  if (!xi) return <Screen><UnavailableNote info="Elvan kunde inte öppnas." /></Screen>;

  const update = (next: SavedXI) => { setXI(next); setDirty(true); setAi({ loading: false }); };
  const analysis = analyzeXI(xi);
  const slots = FORMATIONS[xi.formation] ?? [];
  const pitchW = Math.min(width - space(8), 440);
  const hasDemo = Object.values(xi.players).some((p) => p.id.startsWith('demo:'));

  const onSlot = (slotId: string) => {
    if (selected && selected !== slotId) { update(swap(xi, selected, slotId)); setSelected(null); return; }
    if (selected === slotId) { setPicking(slotId); setSelected(null); return; }
    if (!xi.players[slotId]) { setPicking(slotId); return; }
    setSelected(slotId);
  };
  const doSave = () => { save(xi); setDirty(false); if (params.id === 'new') router.setParams({ id: xi.id }); };
  const share = async () => {
    const code = encodeXI(xi);
    const link = `ultimatefootball://xi?code=${code}`;
    setShared(code);
    if (Platform.OS !== 'web') await Share.share({ message: `${xi.name} (${xi.formation})\n${link}\n\nKod: ${code}` }).catch(() => undefined);
  };
  const runAi = async () => {
    setAi({ loading: true });
    try {
      const r = await api.analyzeXI(xi, true);
      setAi({ loading: false, result: r.ai, error: r.aiError });
    } catch (e) {
      setAi({ loading: false, error: (e as Error).message });
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: xi.name }} />
      <Screen>
        <TextInput value={xi.name} onChangeText={(name) => update({ ...xi, name })} style={[font.h2, { color: c.text, padding: space(2), borderRadius: radius.md, backgroundColor: c.card }]} accessibilityLabel="Elvans namn" />
        <View style={{ flexDirection: 'row', gap: space(2), alignItems: 'center' }}>
          <Text style={[font.small, { color: c.textDim }]}>{XI_KIND_LABEL[xi.kind]}</Text>
          {xi.generated && <Text style={[font.tiny, { color: c.textFaint }]}>· genererad: {xi.generated.method}</Text>}
          <TestDataBadge show={hasDemo} />
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2) }}>
          {Object.keys(FORMATIONS).map((f) => <Pill key={f} label={f} active={xi.formation === f} onPress={() => update(changeFormation(xi, f))} />)}
        </ScrollView>
        <View style={{ alignItems: 'center', gap: space(2) }}>
          <XIPitch xi={xi} width={pitchW} selected={selected} onSlotPress={onSlot} onSwap={(a, b) => { update(swap(xi, a, b)); setSelected(null); }} />
          <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500', textAlign: 'center' }]}>
            {selected ? `Vald: ${ROLE_LABELS[slots.find((s) => s.id === selected)!.role]}. Tryck på en annan position för att byta plats, eller samma igen för att byta spelare.` : 'Tryck på en tom position för att välja spelare. Dra en spelare – eller tryck på två positioner – för att byta plats.'}
          </Text>
          {selected && xi.players[selected] && (
            <Pill label={`Ta bort ${xi.players[selected]!.name}`} icon="trash-outline" onPress={() => { update(assign(xi, selected, null)); setSelected(null); }} />
          )}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
          <Pill label={dirty ? 'Spara' : 'Sparad'} icon={dirty ? 'save-outline' : 'checkmark'} active={dirty} onPress={doSave} />
          <Pill label="Dela" icon="share-outline" onPress={() => void share()} />
          {saved && <Pill label="Radera" icon="trash-outline" onPress={() => { remove(xi.id); router.back(); }} />}
        </View>
        {shared && (
          <Card style={{ padding: space(4), gap: space(2) }}>
            <Text style={[font.small, { color: c.textDim }]}>Delningskod (kan klistras in under "Öppna delad elva"):</Text>
            <Text selectable style={[font.small, { color: c.text, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) }]}>{shared}</Text>
          </Card>
        )}

        <SectionHeader title="Analys" icon="analytics" />
        <Card style={{ padding: space(4), gap: space(2) }}>
          <Text style={{ color: c.text }}>{analysis.filled}/11 spelare · positionspassning {analysis.positionalFit === null ? '–' : `${analysis.positionalFit}%`}</Text>
          <Text style={[font.small, { color: c.textDim }]}>Försvar {analysis.lines.defence} · mittfält {analysis.lines.midfield} · anfall {analysis.lines.attack}</Text>
          {analysis.totals.withStats > 0 && <Text style={[font.small, { color: c.textDim }]}>Säsong (summerat, {analysis.totals.withStats} spelare med statistik): {analysis.totals.goals} mål, {analysis.totals.assists} assist{analysis.totals.avgRating !== null ? `, snittbetyg ${analysis.totals.avgRating}` : ''}</Text>}
          {analysis.clubs.length > 0 && <Text style={[font.small, { color: c.textDim }]}>Klubbar: {analysis.clubs.slice(0, 5).map((x) => `${x.team} (${x.count})`).join(', ')}</Text>}
          {analysis.strengths.map((s) => <Text key={s} style={{ color: c.win }}>+ {s}</Text>)}
          {analysis.weaknesses.map((s) => <Text key={s} style={{ color: c.warning }}>– {s}</Text>)}
          {analysis.outOfPosition.map((o) => <Text key={o.slotId} style={[font.small, { color: c.textDim }]}>⚠ {o.player} spelar {ROLE_LABELS[o.role].toLowerCase()} ({o.position ?? 'okänd position'})</Text>)}
          {analysis.unknownPosition.length > 0 && <Text style={[font.tiny, { color: c.textFaint }]}>Position saknas i källan för: {analysis.unknownPosition.join(', ')}</Text>}
        </Card>
        <Card style={{ padding: space(4), gap: space(2) }}>
          <Pressable onPress={() => void runAi()} disabled={ai.loading || !sources.data?.ai} style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
            <Ionicons name="sparkles" size={18} color={sources.data?.ai ? c.accent : c.textFaint} />
            <Text style={[font.h3, { color: sources.data?.ai ? c.text : c.textFaint, flex: 1 }]}>AI-analys av elvan</Text>
            {ai.loading && <Loading />}
          </Pressable>
          {!sources.data?.ai && <Text style={[font.small, { color: c.textDim }]}>Kräver att servern har en Anthropic API-nyckel.</Text>}
          {ai.error && <UnavailableNote compact info={ai.error} />}
          {ai.result && (
            <View style={{ gap: space(2) }}>
              <Text style={{ color: c.text, lineHeight: 21 }}>{ai.result.summary}</Text>
              {ai.result.strengths.map((s) => <Text key={s} style={{ color: c.win }}>+ {s}</Text>)}
              {ai.result.weaknesses.map((s) => <Text key={s} style={{ color: c.warning }}>– {s}</Text>)}
              <Text style={{ color: c.textDim }}>Balans: {ai.result.balance}</Text>
              {ai.result.suggestions.map((s) => <Text key={s} style={{ color: c.textDim }}>→ {s}</Text>)}
              <Text style={[font.tiny, { color: c.textFaint }]}>AI-tolkning av elvan ovan och appens analys – inte fakta.</Text>
            </View>
          )}
        </Card>
      </Screen>
      <PlayerPicker
        visible={!!picking}
        title={picking ? `Välj ${ROLE_LABELS[slots.find((s) => s.id === picking)?.role ?? 'CM'].toLowerCase()}` : ''}
        onClose={() => setPicking(null)}
        onPick={(p) => { if (picking) update(assign(xi, picking, p)); setPicking(null); }}
      />
    </>
  );
}
