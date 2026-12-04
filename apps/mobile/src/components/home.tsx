import { router } from 'expo-router';
import { Text, View } from 'react-native';
import { AvailabilityRow, Badge, TestDataBadge, TimelineRow, TvEntryCard, isDemo } from '@/components/feature';
import { Card, Divider, Loading, Pill, SectionHeader, UnavailableNote } from '@/components/ui';
import { XIPitch } from '@/components/xi';
import { dataOf, unavailable, useBirthdays, useCompetitionSummary, useFeed, useInjuryRadar, useTeamOfPeriod, useTeamStats, useTransferRadar, useTv } from '@/lib/api';
import { isoDate } from '@/lib/format';
import { usePrefs } from '@/lib/store';
import { font, space, useTheme } from '@/lib/theme';

const useFollowIds = () => {
  const teams = usePrefs((s) => s.teams);
  const nat = usePrefs((s) => s.nationalTeams);
  const players = usePrefs((s) => s.players);
  const comps = usePrefs((s) => s.competitions);
  return { teams: [...teams, ...nat].map((x) => x.id), players: players.map((x) => x.id), competitions: comps.map((x) => x.id) };
};

function FollowHint({ text }: { text: string }) {
  const { c } = useTheme();
  return (
    <Card style={{ padding: space(4), gap: space(3) }}>
      <Text style={{ color: c.textDim }}>{text}</Text>
      <View style={{ flexDirection: 'row' }}><Pill label="Välj favoriter" icon="star" active onPress={() => router.push('/favorites')} /></View>
    </Card>
  );
}

/** Football Daily Briefing – bara verkliga, källbelagda poster om det användaren följer. */
export function BriefingSection() {
  const { c } = useTheme();
  const follow = useFollowIds();
  const feed = useFeed(follow);
  const b = feed.data?.briefing;
  return (
    <View style={{ gap: space(3) }}>
      <SectionHeader title="Dagens briefing" icon="sunny" action="Tidslinje" onAction={() => router.push('/timeline')} />
      {!follow.teams.length && !follow.competitions.length && !follow.players.length ? <FollowHint text="Följ lag, spelare eller ligor så sammanställer appen dagens viktigaste: matcher, resultat, skador, övergångar, TV och födelsedagar." /> :
        feed.isPending ? <Loading /> : feed.isError ? <UnavailableNote info={feed.error.message} compact /> : !b || b.empty ? (
          <Text style={{ color: c.textDim }}>Inget nytt idag om det du följer – appen fyller inte ut med påhittat innehåll.</Text>
        ) : (
          <Card>
            {b.sections.map((s, i) => (
              <View key={s.key}>
                {i > 0 && <Divider />}
                <Text style={[font.tiny, { color: c.textFaint, paddingHorizontal: space(4), paddingTop: space(3) }]}>{s.title.toUpperCase()}</Text>
                {s.items.slice(0, 4).map((it) => <TimelineRow key={it.id} it={it} />)}
              </View>
            ))}
          </Card>
        )}
    </View>
  );
}

export function TvTodaySection() {
  const { c } = useTheme();
  const follow = useFollowIds();
  const tv = useTv(isoDate(new Date()), { only: true });
  const list = tv.data && !unavailable(tv.data) ? tv.data.entries ?? [] : [];
  const mine = list.filter((e) => follow.teams.includes(e.fixture.home.id) || follow.teams.includes(e.fixture.away.id) || follow.competitions.includes(e.fixture.competition.id));
  const shown = (mine.length ? mine : list).slice(0, 3);
  return (
    <View style={{ gap: space(3) }}>
      <SectionHeader title="På TV idag" icon="tv" action="TV-guide" onAction={() => router.push('/tv')} />
      {tv.isPending ? <Loading /> : unavailable(tv.data) ? <UnavailableNote info={tv.data} compact /> : shown.length === 0 ? (
        <Text style={{ color: c.textDim }}>Inga bekräftade sändningar idag i anslutna tablåer.</Text>
      ) : shown.map((e) => <TvEntryCard key={e.fixture.id} e={e} />)}
    </View>
  );
}

export function InjuriesSection() {
  const { c } = useTheme();
  const follow = useFollowIds();
  const radar = useInjuryRadar(follow.teams.slice(0, 10));
  const records = (radar.data?.groups ?? []).flatMap((g) => g.records).slice(0, 5);
  return (
    <View style={{ gap: space(3) }}>
      <SectionHeader title="Skador i mina lag" icon="medkit" action="Skaderadar" onAction={() => router.push('/injuries')} />
      {!follow.teams.length ? <FollowHint text="Följ lag för att se skador, avstängningar och spelare som är tillbaka." /> :
        radar.isPending ? <Loading /> : records.length ? (
          <Card>{records.map((r, i) => <View key={r.id}>{i > 0 && <Divider />}<AvailabilityRow r={r} showTeam /></View>)}</Card>
        ) : radar.data?.unavailable.length ? <UnavailableNote info={radar.data.unavailable[0]!.message} compact /> : <Text style={{ color: c.textDim }}>Inga rapporterade frånvaron i dina lag.</Text>}
    </View>
  );
}

export function TransfersSection() {
  const { c } = useTheme();
  const follow = useFollowIds();
  const radar = useTransferRadar(follow.teams.slice(0, 10));
  const r = radar.data?.radar;
  const items = [
    ...(r?.confirmed ?? []).slice(0, 3).map((t) => ({ id: t.id, title: `${t.player.name}: ${t.from?.name ?? '?'} → ${t.to?.name ?? '?'}`, sub: [t.type, t.date].filter(Boolean).join(' · '), badge: 'Genomförd', demo: t.source.kind === 'demo' })),
    ...(r?.official ?? []).slice(0, 2).map((n) => ({ id: n.id, title: n.title, sub: n.source, badge: 'Officiellt', demo: false })),
    ...(r?.rumours ?? []).slice(0, 2).map((n) => ({ id: n.id, title: n.title, sub: n.source, badge: 'Rykte', demo: false })),
  ];
  return (
    <View style={{ gap: space(3) }}>
      <SectionHeader title="Övergångar" icon="swap-horizontal" action="Transferradar" onAction={() => router.push('/transfers')} />
      {radar.isPending ? <Loading /> : items.length === 0 ? (
        radar.data?.unavailable.length ? <UnavailableNote info={radar.data.unavailable[0]!.message} compact /> : <Text style={{ color: c.textDim }}>Inga övergångar att visa för dina lag.</Text>
      ) : (
        <Card>{items.map((it, i) => (
          <View key={it.id}>{i > 0 && <Divider />}
            <View style={{ padding: space(4), gap: 4 }}>
              <View style={{ flexDirection: 'row', gap: space(2) }}><Badge label={it.badge} color={it.badge === 'Rykte' ? c.warning : c.win} /><TestDataBadge show={it.demo} /></View>
              <Text style={[font.body, { color: c.text }]}>{it.title}</Text>
              {it.sub ? <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{it.sub}</Text> : null}
            </View>
          </View>
        ))}</Card>
      )}
    </View>
  );
}

export function BirthdaysSection() {
  const { c } = useTheme();
  const follow = useFollowIds();
  const q = useBirthdays({ teams: follow.teams.length ? follow.teams.slice(0, 15) : undefined, days: 7 });
  const list = q.data && !unavailable(q.data) ? q.data.data.slice(0, 5) : [];
  return (
    <View style={{ gap: space(3) }}>
      <SectionHeader title="Födelsedagar" icon="gift" action="Kalender" onAction={() => router.push('/birthdays')} />
      {q.isPending ? <Loading /> : unavailable(q.data) ? <UnavailableNote info={q.data} compact /> : list.length === 0 ? (
        <Text style={{ color: c.textDim }}>Inga födelsedagar de kommande 7 dagarna.</Text>
      ) : (
        <Card>{list.map((b, i) => (
          <View key={`${b.player.id}-${b.date}`}>{i > 0 && <Divider />}
            <View style={{ flexDirection: 'row', padding: space(4), gap: space(3), alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <Text style={[font.body, { color: c.text }]}>{b.player.name} fyller {b.turns}</Text>
                <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{b.date}{b.team ? ` · ${b.team.name}` : ''}</Text>
              </View>
              <TestDataBadge show={isDemo(b.player.id)} />
            </View>
          </View>
        ))}</Card>
      )}
    </View>
  );
}

function TeamForm({ id, name }: { id: string; name: string }) {
  const { c } = useTheme();
  const q = useTeamStats(id);
  const d = dataOf(q.data);
  if (q.isPending) return <Loading />;
  if (!d) return <View style={{ padding: space(4) }}><Text style={{ color: c.text }}>{name}</Text>{unavailable(q.data) && <Text style={[font.small, { color: c.textDim }]}>{q.data.message}</Text>}</View>;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', padding: space(4), gap: space(3) }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[font.body, { color: c.text, fontWeight: '600' }]}>{name}</Text>
        <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Form Index ({d.formIndex.basis}) · {d.formIndex.matches} matcher · senaste 5: {d.splits.last5.won}V {d.splits.last5.drawn}O {d.splits.last5.lost}F</Text>
      </View>
      <Text style={[font.h2, { color: d.formIndex.index === null ? c.textFaint : d.formIndex.index >= 60 ? c.win : d.formIndex.index >= 40 ? c.warning : c.loss }]}>{d.formIndex.index ?? '–'}</Text>
    </View>
  );
}

export function FormSection() {
  const teams = usePrefs((s) => s.teams);
  if (!teams.length) return <View style={{ gap: space(3) }}><SectionHeader title="Form" icon="pulse" /><FollowHint text="Följ lag för att se deras Form Index – hur laget presterat de senaste matcherna, inte bara resultaten." /></View>;
  return (
    <View style={{ gap: space(3) }}>
      <SectionHeader title="Form" icon="pulse" action="Jämför" onAction={() => router.push('/stats')} />
      <Card>{teams.slice(0, 5).map((t, i) => <View key={t.id}>{i > 0 && <Divider />}<TeamForm id={t.id} name={t.name} /></View>)}</Card>
    </View>
  );
}

export function WeekStatsSection({ width }: { width: number }) {
  const { c } = useTheme();
  const comps = usePrefs((s) => s.competitions);
  const comp = comps[0];
  const sum = useCompetitionSummary(comp?.id ?? '', undefined);
  const xi = useTeamOfPeriod(comp?.id ?? '', 'week', !!comp);
  if (!comp) return null;
  const s = dataOf(sum.data);
  const x = dataOf(xi.data);
  return (
    <View style={{ gap: space(3) }}>
      <SectionHeader title={`Statistik · ${comp.name}`} icon="stats-chart" action="Mer" onAction={() => router.push({ pathname: '/league/[id]', params: { id: comp.id } })} />
      <Card style={{ padding: space(4), gap: space(2) }}>
        {sum.isPending ? <Loading /> : unavailable(sum.data) ? <UnavailableNote info={sum.data} compact /> : s && (
          <Text style={{ color: c.textDim, lineHeight: 21 }}>
            {s.matches} spelade matcher · {s.goalsPerMatch ?? '–'} mål/match · hemmaseger {s.homeWinPct === null ? '–' : `${s.homeWinPct}%`} · båda gör mål {s.bttsPct === null ? '–' : `${s.bttsPct}%`}
          </Text>
        )}
      </Card>
      {x ? (
        <Card style={{ padding: space(3), gap: space(2), alignItems: 'center' }}>
          <Text style={[font.h3, { color: c.text, alignSelf: 'flex-start' }]}>Veckans elva</Text>
          <XIPitch xi={x.xi} width={Math.min(width - space(14), 360)} readOnly />
          <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500', alignSelf: 'flex-start' }]}>{x.xi.generated?.method} · {x.matches} matcher {x.from}–{x.to}</Text>
        </Card>
      ) : xi.data && unavailable(xi.data) ? <UnavailableNote info={xi.data} compact /> : null}
    </View>
  );
}

