# Status – what is done and what requires keys or agreements

Legend: **✅ Done & tested** · **🔑 Code done, needs an API key/account** · **📄 Needs an agreement/licence with a third party** · **⛔ Not built (and why)**

## Verified

- `npm test`: **45 tests pass**.
  - Core, 33 tests:
    - Provider mapping against real response formats.
    - The PL 2024/25 table computed from real results: Liverpool 84 points; Leicester, Ipswich and Southampton relegated.
    - Prediction model, notification diffing (including no false kickoff after a restart), search, news.
  - Server, 12 tests: HTTP API, AI tool loop with a mocked model, live → push, RSS.
- `npm run typecheck`: core, server and mobile are clean.
- `npx expo export --platform web` builds. The web version was clicked through in Chromium (Playwright) in dark and light mode: home, matches, league, match, team, search, AI, settings. No console errors. Screenshots are in `docs/screenshots/`.
- The server was run against live data from openfootball: tables, fixtures, team pages, search with typos, and predictions.
- AI flow in a browser test: with a scripted model response, the answer rendered in its sections, and an ungrounded "fact" was removed and shown as a data gap.
- **Not tested:** native builds on a real iPhone or Android device (needs Xcode/EAS), and real calls to API-Football, football-data, Claude, ScoreBat and Supabase (no keys in this environment). Those adapters are tested against recorded or documented response formats.

## Per section of the specification

| # | Area | Status | Notes |
|---|---|---|---|
| 1 | Design, dark/light | ✅ | Its own visual identity: a green-turquoise accent, an orange live colour. Follows system setting or manual choice. |
| 2 | Personalised home page | ✅ | Followed teams' matches, live now, today's matches by followed leagues, news for followed teams. Sections can be reordered and hidden. |
| 3 | Live centre | ✅ / 🔑 | Date strip, filters (live/followed/league), SSE and polling. **Real live data requires `API_FOOTBALL_KEY`** (or `FOOTBALL_DATA_KEY`). Competitions configured: Allsvenskan, Superettan, Svenska cupen, Damallsvenskan, PL, La Liga, Bundesliga, Serie A, Ligue 1, CL/EL/UECL, internationals (Nations League, WC qualifiers, friendlies), women's CL, U21. |
| 4 | Match centre | ✅ / 🔑 | Tabs: overview, statistics, lineups (pitch), events, ratings, table impact, analysis (prediction + form + head-to-head), comments. Events, lineups, stats and ratings require API-Football. Without it each tab shows exactly what is missing. |
| 5 | Team statistics | ✅ / 🔑 | Form (home/away), goals, clean sheets, results. Match statistics such as possession, shots and xG are shown only when the provider supplies them. |
| 6 | Player statistics | 🔑 | Season stats, per-90 values and match ratings via API-Football. |
| 7 | Player profile | 🔑 | Bio, seasons per competition, per-90, radar by position. |
| 8 | Team profile | ✅ / 🔑 | Results, upcoming matches, form. Squad and injuries require API-Football. |
| 9 | Leagues & tables | ✅ | Zones (CL/EL/UECL/relegation/play-off), form view, top scorers and assists (🔑), adapts to screen width. |
| 10 | News | 🔑📄 | RSS/Atom with source, time and link. Only a summary of at most 280 characters is shown, never full articles. **Requires licensed feeds** in `NEWS_FEEDS`; sources without `licensed: true` are ignored. Categorisation, team tagging and deduplication are done. |
| 11 | AI analyst | 🔑 | Claude with 12 data tools. Answers are split into facts, statistics, tactics, predictions and data gaps, with grounding checked on the server. Context comes from the current screen. **Requires `ANTHROPIC_API_KEY`.** |
| 12 | AI predictions | ✅ | Validated per league via walk-forward backtest (table below). Uncertainty and validation figures are always shown. No probabilities are shown for a league without enough data. |
| 13 | Player comparison | 🔑 | Per 90, minimum 450 minutes, metrics by position. Warns when positions, minutes or competitions differ. |
| 14 | Tactical analysis | ✅ / ⛔ | Formations and lineup on a pitch (🔑), and AI interpretations clearly marked as interpretations. **Heatmaps, shot maps, pass networks and pressing data are not built.** They need event data with coordinates (Opta/Stats Perform, StatsBomb, Sportradar), see DATA_PROVIDERS.md. |
| 15 | Personal feed | ✅ | News ranked by followed teams (strongest), followed leagues/categories, then recency; duplicates across sources are removed. Matches on the home page are filtered by followed teams and leagues. |
| 16 | Push notifications | ✅ / 🔑 | Goal, red card, kickoff, half-time, full time, lineups; per team, player and league with per-entity overrides and quiet hours; deduplicated. **Requires an EAS project ID** in `app.json` and a native build to receive push. Optionally, Supabase for persistence. |
| 17 | Search | ✅ | Teams, leagues and players. Tolerates typos and missing diacritics. Includes today's matches and news. |
| 18 | Video | 🔑📄 | Only licensed embeds via the ScoreBat API (`SCOREBAT_TOKEN`). Nothing else is embedded. |
| 19 | Smart memory | ✅ | Everything is stored locally on the device and is visible in settings. Search history can be switched off. "Delete all my data" clears the device and calls `DELETE /devices/:id`. Supabase has `delete_my_data()`. |
| 20 | Data/API layer | ✅ | Multiple providers with fallback, SWR caching, source shown on every view, an explicit "missing" message per capability. |
| 21 | Performance | ✅ | Persisted React Query cache (offline start), polling only while live and in focus, server caching and request coalescing, lazy loading of match details. |
| 22 | Testing | ✅ | See above. |
| – | Comments | ⛔ | The tab exists but shows that the feature is not active. Comments need accounts, moderation and reporting (DSA). Supabase auth is prepared in the schema. |
| – | Live text commentary | ⛔ | API-Football has no running commentary; it needs Sportradar or Stats Perform. |

## Prediction model, walk-forward backtest (2025/26, openfootball)

| League | Matches | RPS model | RPS baseline | Log-loss | Hit rate | Validated |
|---|---|---|---|---|---|---|
| Premier League | 327 | 0.2088 | 0.2290 | 1.050 | 45.0 % | yes |
| La Liga | 346 | 0.2106 | 0.2251 | 1.001 | 51.2 % | yes |
| Bundesliga | 239 | 0.2017 | 0.2305 | 1.003 | 52.7 % | yes |
| Serie A | 327 | 0.2051 | 0.2383 | 0.988 | 52.0 % | yes |
| Ligue 1 | 248 | 0.2119 | 0.2331 | 1.019 | 52.0 % | yes |

The Swedish leagues are not in openfootball. With API-Football, the model is fitted and validated on the same terms from that league's results. If the gate is not passed, no probabilities are shown.

## Before launch – checklist

1. **Data agreement:** API-Football Pro or higher (or Sportmonks) for live data covering all competitions. Check the terms for commercial display and attribution.
2. **News agreements:** written permission or a partner feed from each news source, or an aggregator agreement.
3. **Video:** ScoreBat agreement, or rights holders for Allsvenskan highlights (Discovery+/the Swedish Football League's rights).
4. **Anthropic API key** and a cost ceiling. The server has a rate limit of 10 questions per IP (topped up by 5 per minute).
5. **EAS:** `eas init` (sets `projectId`), Apple Developer and Google Play accounts, push certificates via EAS.
6. **Supabase:** run `supabase/migrations/0001_init.sql` and set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
7. **Privacy:** a privacy policy, and a GDPR data-processing record for push tokens and follows.
8. **Hosting:** the server is a plain Node process (Fly.io, Railway, Render or similar). `ALLOWED_ORIGINS` should be restricted.
