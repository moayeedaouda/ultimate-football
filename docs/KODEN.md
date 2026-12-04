# Kodens uppbyggnad

En karta över koden: vad som ligger var, hur delarna pratar med varandra och var man börjar när man vill ändra något.

## Översikt

```
 Telefon / webb                     Server (valfri)                    Datakällor
┌──────────────────┐   HTTP/JSON   ┌──────────────────────┐          ┌──────────────────┐
│ apps/mobile      │ ────────────▶ │ apps/server          │ ───────▶ │ API-Football     │
│ skärmar, UI      │               │ Hono-API, live, push │          │ football-data    │
│ lib/api.ts       │               │ AI, nyheter, TV      │          │ openfootball     │
└──────────────────┘               └──────────┬───────────┘          └──────────────────┘
         │ inbyggt läge                        │
         └──────────────┐                      │
                        ▼                      ▼
                ┌──────────────────────────────────────┐
                │ packages/core                        │
                │ datamodell, DataHub, tabeller,       │
                │ prognoser, statistik, insikter       │
                └──────────────────────────────────────┘
```

- **packages/core** innehåller all fotbollslogik. Den vet ingenting om skärmar eller servrar.
- **apps/server** gör core tillgänglig som ett API och lägger till sådant som kräver nycklar: live, notiser, AI, nyheter och TV.
- **apps/mobile** är appen. Den hämtar allt via `src/lib/api.ts`. Utan server kör appen serverns API inuti sig själv (**inbyggt läge**, `src/lib/embedded.ts`).

## Tre regler som gäller överallt

1. **Allt har en källa.** Varje svar är ett `Result<T>`: antingen `{ data, source }` eller `{ unavailable, reason, message }`. Appen visar källan, eller förklarar varför data saknas.
2. **Inget påhittat.** Saknas ett värde visas det som saknat – aldrig som en gissning eller en nolla.
3. **Testdata märks.** Den påhittade testligan har id som börjar med `demo:` och märks **TESTDATA** i appen.

## packages/core – logiken

| Fil | Ansvar |
|---|---|
| `types.ts` | Datamodellen: match, lag, spelare, tabell, `Result<T>`. Alla källor översätts till dessa typer. |
| `hub.ts` | **DataHub** – navet. Väljer rätt källa för varje fråga, faller tillbaka på nästa vid fel och cachar svaren. |
| `providers/` | En fil per datakälla: `apiFootball.ts`, `footballData.ts`, `openFootball.ts`. `provider.ts` beskriver vad en källa måste kunna. |
| `competitions.ts` | Alla ligor och cuper, med zonregler (Champions League-platser, nedflyttning …). |
| `standings.ts` | Räknar fram tabeller, även hemma, borta och senaste N matcher. |
| `prediction.ts` | Prognosmodellen (tidsviktad Poisson) och dess validering mot historiska matcher. |
| `insights.ts` | Sviter, tabellkurva, svårighetsgrad på kommande matcher, säsongssimulering, slutspelsträd. |
| `analytics.ts`, `stats.ts` | Jämförelser lag mot lag och spelare per 90 minuter. |
| `ratings.ts` | Spelarbetyg där varje faktor syns. |
| `lineup.ts` | Mina elvor: formationer, positionsroller, delningskoder. |
| `people.ts` | Skador, avstängningar, övergångar, födelsedagar. |
| `news.ts`, `feed.ts`, `tv.ts` | Nyhetskluster, dagens briefing och tidslinje, TV-guide. |
| `notifications.ts` | Vilka händelser som blir notiser, och för vem. |
| `calendar.ts` | Kalenderexport (.ics). |
| `search.ts`, `text.ts`, `linking.ts` | Sök, textnormalisering och ihopkoppling av samma lag från olika källor. |
| `cache.ts` | Cache som svarar direkt och uppdaterar i bakgrunden. |
| `index.ts` | Exporterar allt ovan. |

Tester: `packages/core/test/`, med riktiga matchfiler från openfootball i `test/fixtures/`.

## apps/server – API:t

| Fil | Ansvar |
|---|---|
| `main.ts` | Startpunkt. Läser `.env`, kopplar ihop källor och tjänster och startar servern. |
| `config.ts` | Läser och kontrollerar inställningarna i `.env`. |
| `app.ts` | Grundläggande endpoints: matcher, tabeller, lag, spelare, sök, enheter, AI. |
| `features.ts` | Endpoints för fas 2: briefing, tidslinje, skador, övergångar, elvor, kunskapsgraf. |
| `insights.ts` | Endpoints för fas 3: tabellvyer, tabellkurva, prognos, slutspelsträd, sviter, röster, kalender. |
| `live.ts`, `push.ts`, `digest.ts` | Bevakar pågående matcher och skickar pushnotiser. |
| `news.ts`, `tv.ts`, `video.ts` | Nyheter från licensierade flöden, TV-tablåer, höjdpunkter. |
| `store.ts` | Registrerade enheter och deras notisinställningar. |
| `demo.ts` | Den märkta testligan (`DEMO_DATA=1`). |
| `ai/` | AI-analytikern (`analyst.ts`), dess verktyg mot datalagret (`tools.ts`) och mindre AI-uppgifter (`extra.ts`). |

Tester: `apps/server/test/`.

## apps/mobile – appen

| Mapp / fil | Ansvar |
|---|---|
| `src/app/` | Skärmarna. Filnamnet är adressen (expo-router): `match/[id].tsx` är matchsidan, `league/[id].tsx` ligasidan. |
| `src/app/(tabs)/` | De tio huvudsektionerna: Hem, Live, Matcher, Nyheter, TV, Ligor, Spelare, Mina elvor, AI, Favoriter. |
| `src/components/` | Återanvändbara delar: matchrader (`match.tsx`), diagram (`charts.tsx`), insiktskort (`insights.tsx`), grundkomponenter (`ui.tsx`). |
| `src/lib/api.ts` | **Alla** anrop till API:t, och en React-hook per anrop (`useStandings`, `useMatch` …). |
| `src/lib/embedded.ts` | Inbyggt läge: kör serverns API i appen när ingen server är angiven. |
| `src/lib/store.ts` | Det som sparas på telefonen: följda lag, inställningar, spoilerläge. |
| `src/lib/theme.ts` | Färger, typsnitt och avstånd (ljust och mörkt läge). |
| `src/lib/spoiler.ts`, `format.ts`, `i18n.ts` | Spoilerfritt läge, datum- och talformat, texter. |
| `metro.config.js` | Låter appen bygga med koden i `packages/core` och `apps/server/src`. |

## apps/web-demo – webbversion

`build.sh` bygger en fristående webbversion: appens webbexport, API:t som körs i webbläsaren (`shim.ts`) och en ögonblicksbild av openfootball-data (`snapshot.mts`).

## supabase – databas

`supabase/migrations/` innehåller tabellerna för användardata och röster, med radbaserad behörighet och en funktion som raderar all data för en användare.

## Så lägger du till …

**… en ny skärm:** skapa en fil i `apps/mobile/src/app/`, till exempel `records.tsx`. Den nås då på `/records`. Hämta data med en hook från `src/lib/api.ts`.

**… ny data från servern:**
1. Räkna fram den i `packages/core` (ren funktion + test).
2. Exponera den i `apps/server/src` (endpoint som returnerar `Result<T>`) + test.
3. Lägg till anropet och en hook i `apps/mobile/src/lib/api.ts`.
4. Visa den på en skärm. Visa källan, och `UnavailableNote` när data saknas.

**… en ny liga:** lägg till den i `packages/core/src/competitions.ts` med id hos de källor som täcker den.

**… en ny datakälla:** skapa en fil i `packages/core/src/providers/` som följer `provider.ts`, och koppla in den i `apps/server/src/main.ts`.
