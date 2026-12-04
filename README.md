# Ultimate Football

A football app that combines live scores (FotMob-style), deep statistics (Sofascore-style) and news (OneFootball-style) in one product. It also includes an AI analyst that answers only from real data.

> **Core principle:** the app never shows invented data. Every value comes from a named provider.
> When something is missing, the app says what is missing and why, for example "Matchhändelser levereras inte av källan" ("Match events are not supplied by the source").

## Structure

| Path | Contents |
|---|---|
| `packages/core` | Domain model, league catalog (incl. World Cup groups), transparent ratings, availability/injuries, transfers, Build XI (formations, role fit, share codes), form index, finder, knowledge graph, daily briefing, provider adapters (API-Football, football-data.org, openfootball), DataHub (fallback + cache), table engine, per-90 comparison, prediction model with backtest, notification logic, search, news ranking. |
| `apps/server` | Hono API, live poller + Expo push, AI analyst (Claude with tool use), RSS news from licensed sources and news clusters, TV guide from verified sources (XMLTV/EPG, Sportmonks, editorial file), ScoreBat video, labelled test-data provider (`DEMO_DATA=1`). |
| `apps/mobile` | Expo SDK 58 / React Native / TypeScript / expo-router. iOS, Android and web. |
| `supabase/migrations` | Postgres schema with RLS, user data and a `delete_my_data()` function. |
| `docs/` | [STATUS.md](docs/STATUS.md) (what is done and what needs keys or agreements), [DATA_PROVIDERS.md](docs/DATA_PROVIDERS.md), screenshots. |

## Getting started

```bash
npm install                      # core + server
npm --prefix apps/mobile install # app

cp apps/server/.env.example apps/server/.env   # fill in the keys you have (all are optional)
npm run dev:server                              # http://localhost:8787

cd apps/mobile
cp .env.example .env             # EXPO_PUBLIC_API_URL; use the computer's LAN IP on a physical phone
npx expo start                   # i = iOS, a = Android, w = web
```

Without any keys the server runs on **openfootball** (open data, not live). In that mode you get fixtures, results, tables, team pages, head-to-head, search and validated predictions for PL, La Liga, Bundesliga, Serie A and Ligue 1.
Add `API_FOOTBALL_KEY` for live scores, events, lineups, statistics, players, injuries and the Swedish competitions.

## Phase 2 – navigation and features

The app has ten sections: **Hem, Live, Matcher, Nyheter, TV-guide, Ligor, Spelare, Mina elvor, AI-analytiker, Favoriter**.
On phones five of them are tabs and the rest are reached via **Mer**. On wide screens (≥ 900 px) all ten are shown in a left rail.
See [STATUS.md](docs/STATUS.md#phase-2) for what is verified with real data, what is verified only with test data, and what needs keys.

### Phase 3 – the best features from the established apps

Each of these takes inspiration from a feature in a well-known app; nothing is copied:

- Home, away, form (last 5) and live tables (FlashScore/FotMob).
- Position chart, round by round (FotMob).
- Season forecast, a Monte Carlo simulation run only with a validated model and up-to-date results.
- Knockout bracket with penalties (FotMob/Sofascore).
- Streaks, such as "obesegrade i 6 matcher" (Sofascore/365Scores).
- Schedule difficulty (FPL style).
- Fan votes in "Vem vinner?" (Forza/Sofascore).
- Calendar subscription (.ics).
- Spoiler-free mode.

See [STATUS.md](docs/STATUS.md#phase-3).

### Test data

`DEMO_DATA=1` in `apps/server/.env` turns on a separate, invented league ("Testligan"). Its ids all start with `demo:`, and every view shows a **TESTDATA** badge.
It never mixes with real data and must never be enabled in production.

## Checks

```bash
npm test           # 110 tests (core 76 + server 34)
npm run typecheck  # core, server, mobile
npm run backtest   # walk-forward validation of the prediction model per league
```

## Architecture in brief

- **Normalised model:** every endpoint returns `Result<T>`, which is one of:
  - `{ data, source: { provider, fetchedAt, live } }`
  - `{ unavailable: true, capability, reason, message }`

  The app always shows the source, and always shows the reason when data is missing.
- **DataHub:** for each capability (live, events, lineups, …) it picks the first provider that supports it and falls back to the next on errors.
  - IDs are prefixed with their provider (`af:`, `fd:`, `of:`), so lookups always go to the right source.
  - Caching is stale-while-revalidate with request coalescing.
- **Live:**
  - The server polls the live source and diffs snapshots into alerts: goal, red card, kickoff, half-time, full time, lineups.
  - Alerts are filtered per device by followed teams, players and leagues, per-entity settings and quiet hours.
  - A dedup store makes sure each alert is sent once.
  - Delivery uses the Expo push API.
  - The app gets live updates over SSE (`/live/stream`) or via polling.
- **Predictions:** time-weighted Poisson / Dixon–Coles.
  - Probabilities are shown **only** if the model beats a baseline in walk-forward backtesting: at least 150 matches, with lower RPS and log-loss than the base rates.
  - Uncertainty and the validation figures are always shown.
- **AI analyst:** Claude, using tools that read only from the DataHub.
  - The answer comes as a JSON schema split into facts, statistical conclusions, tactical interpretations, predictions and data gaps.
  - Any "fact" whose source is not a tool actually called is removed on the server and reported as a data gap.
