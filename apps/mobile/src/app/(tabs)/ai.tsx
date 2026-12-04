import { Ionicons } from '@expo/vector-icons';
import { useMutation } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, type ScrollViewInstance, Text, TextInput, View } from 'react-native';
import { Card, Pill, UnavailableNote } from '@/components/ui';
import { type AnalystAnswer, api, useSources } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { font, radius, space, useTheme } from '@/lib/theme';

const SUGGESTIONS = [
  'Vilka matcher visas på TV ikväll?',
  'Vilka spelare fyller år idag?',
  'Vilka spelare är skadade i Malmö FF?',
  'Vilken liga har flest mål per match?',
  'Var kan jag se Arsenals nästa match?',
  'Vilka övergångar är bekräftade och vilka är rykten?',
  'Varför vann laget?',
  'Vem var matchens bästa spelare?',
  'Vilket lag skapade flest chanser?',
  'Hur har laget utvecklats senaste fem matcherna?',
  'Vad visar xG-statistiken?',
  'Vilka styrkor och svagheter har laget?',
  'Vilka taktiska skillnader fanns?',
  'Hur ser tabellen ut i Premier League?',
];

interface Turn { q: string; a?: AnalystAnswer; error?: string }

function AnswerView({ a }: { a: AnalystAnswer }) {
  const { c } = useTheme();
  const t = useT();
  const section = (title: string, icon: keyof typeof Ionicons.glyphMap, color: string, items: Array<{ text: string; meta?: string }>) =>
    items.length === 0 ? null : (
      <View style={{ gap: space(2) }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
          <Ionicons name={icon} size={14} color={color} />
          <Text style={[font.tiny, { color, textTransform: 'uppercase' }]}>{title}</Text>
        </View>
        {items.map((it, i) => (
          <View key={i} style={{ borderLeftWidth: 2, borderColor: color, paddingLeft: space(3), gap: 2 }}>
            <Text style={[font.body, { color: c.text, lineHeight: 21 }]}>{it.text}</Text>
            {it.meta && <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{it.meta}</Text>}
          </View>
        ))}
      </View>
    );
  return (
    <View style={{ gap: space(4) }}>
      <Text style={[font.body, { color: c.text, lineHeight: 22 }]}>{a.summary}</Text>
      {section(t('facts'), 'checkmark-circle', c.win, a.facts.map((f) => ({ text: f.text, meta: `Källa: ${f.source}${f.asOf ? ` · per ${f.asOf}` : ''}` })))}
      {section(t('statistical'), 'stats-chart', c.away, a.statistical.map((f) => ({ text: f.text, meta: `Underlag: ${f.basis}` })))}
      {section(t('tactical'), 'git-network', c.warning, a.tactical.map((f) => ({ text: f.text, meta: `Tolkning · ${f.basis}` })))}
      {section(t('predictions'), 'telescope', c.live, a.predictions.map((f) => ({ text: f.text, meta: `Osäkerhet: ${f.uncertainty}` })))}
      {section('Spekulation och rykten', 'chatbubbles', c.warning, (a.speculation ?? []).map((f) => ({ text: f.text, meta: `Ej bekräftat · ${f.basis}` })))}
      {section(t('dataGaps'), 'alert-circle', c.textDim, a.dataGaps.map((d) => ({ text: d })))}
      {a.toolsUsed.length > 0 && <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Data hämtad via: {a.toolsUsed.join(', ')}</Text>}
    </View>
  );
}

export default function Analyst() {
  const { c } = useTheme();
  const t = useT();
  const params = useLocalSearchParams<{ fixtureId?: string; teamId?: string; playerId?: string; competitionId?: string; title?: string }>();
  const sources = useSources();
  const [text, setText] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const scroll = useRef<ScrollViewInstance>(null);
  const context = Object.fromEntries(Object.entries({ fixtureId: params.fixtureId, teamId: params.teamId, playerId: params.playerId, competitionId: params.competitionId }).filter(([, v]) => !!v)) as Record<string, string>;

  const ask = useMutation({
    mutationFn: (q: string) =>
      api.ask({
        question: q,
        context,
        history: turns.filter((x) => x.a).flatMap((x) => [{ role: 'user' as const, content: x.q }, { role: 'assistant' as const, content: x.a!.summary }]),
      }),
    onSuccess: (a, q) => setTurns((ts) => ts.map((x) => (x.q === q && !x.a ? { ...x, a } : x))),
    onError: (e, q) => setTurns((ts) => ts.map((x) => (x.q === q && !x.a ? { ...x, error: (e as Error).message } : x))),
  });

  const submit = (q: string) => {
    const question = q.trim();
    if (!question || ask.isPending) return;
    setTurns((ts) => [...ts, { q: question }]);
    setText('');
    ask.mutate(question);
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <ScrollView ref={scroll} contentContainerStyle={{ padding: space(4), gap: space(4), paddingBottom: space(8) }}>
        {params.title && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), padding: space(3), borderRadius: radius.md, backgroundColor: c.cardAlt }}>
            <Ionicons name="link" size={14} color={c.accent} />
            <Text style={[font.small, { color: c.text, flex: 1 }]}>Sammanhang: {params.title}</Text>
          </View>
        )}
        {sources.data && !sources.data.ai && <UnavailableNote info={{ reason: 'not-configured', message: 'AI-analytikern är inte aktiverad på servern (ANTHROPIC_API_KEY eller AI_MODEL saknas).' }} />}
        {turns.length === 0 && (
          <Card style={{ padding: space(4), gap: space(3) }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
              <Ionicons name="sparkles" size={20} color={c.accent} />
              <Text style={[font.h2, { color: c.text }]}>{t('analyst')}</Text>
            </View>
            <Text style={{ color: c.textDim, lineHeight: 21 }}>
              Analytikern hämtar resultat, statistik och tabeller från appens datakällor innan den svarar. Fakta, statistiska slutsatser, taktiska tolkningar och prognoser visas separat. Saknas data säger den det i stället för att gissa.
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
              {SUGGESTIONS.map((s) => <Pill key={s} label={s} onPress={() => submit(s)} />)}
            </View>
          </Card>
        )}
        {turns.map((tu, i) => (
          <View key={i} style={{ gap: space(3) }}>
            <View style={{ alignSelf: 'flex-end', maxWidth: '85%', backgroundColor: c.accent, padding: space(3), borderRadius: radius.lg, borderBottomRightRadius: 4 }}>
              <Text style={{ color: c.accentText, fontWeight: '600' }}>{tu.q}</Text>
            </View>
            <Card style={{ padding: space(4) }}>
              {tu.a ? <AnswerView a={tu.a} /> : tu.error ? <Text style={{ color: c.loss }}>{tu.error}</Text> : (
                <View style={{ flexDirection: 'row', gap: space(2), alignItems: 'center' }}>
                  <Ionicons name="hourglass-outline" size={16} color={c.textDim} />
                  <Text style={{ color: c.textDim }}>Hämtar data och analyserar…</Text>
                </View>
              )}
            </Card>
          </View>
        ))}
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: space(2), padding: space(3), borderTopWidth: 1, borderColor: c.border, backgroundColor: c.surface }}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={t('ask')}
          placeholderTextColor={c.textFaint}
          onSubmitEditing={() => submit(text)}
          returnKeyType="send"
          maxLength={1000}
          style={{ flex: 1, color: c.text, backgroundColor: c.cardAlt, borderRadius: radius.pill, paddingHorizontal: space(4), paddingVertical: space(3), fontSize: 15 }}
        />
        <Pressable onPress={() => submit(text)} disabled={ask.isPending || !text.trim()} style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center', opacity: ask.isPending || !text.trim() ? 0.5 : 1 }} accessibilityLabel="Skicka fråga">
          <Ionicons name="arrow-up" size={22} color={c.accentText} />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}
