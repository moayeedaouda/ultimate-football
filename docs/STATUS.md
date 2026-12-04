# Status – what is done and what requires keys or agreements

Legend: **✅ Done & tested** · **🔑 Code done, needs an API key/account** · **📄 Needs an agreement/licence with a third party** · **⛔ Not built (and why)**

## Verified

- `npm test`: **88 tests pass** (core 64, server 24). The phase 1 breakdown is below; phase 2 added 31 core and 12 server tests (see Phase 2).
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

## Phase 2

Phase 2 is the second specification: TV guide, news centre, transparent ratings, Build XI, all leagues, injuries, national teams, briefing, timeline and the ten-section navigation.

### How phase 2 was verified

- **Automated checks:**
  - Core: 64 tests. They include World Cup 2026 group tables computed from openfootball data, ratings, XI share codes, TV source rules and news clustering.
  - Server: 24 tests. They include every new endpoint and the test-data provider.
  - Typecheck is clean, and the web export builds.
- **Clicked through in Chromium (Playwright), with labelled test data (`DEMO_DATA=1`):**
  - Every tab and every new screen was opened, with no console errors.
  - Flows that passed:
    - Build XI: create, pick from a squad, tap to swap, drag to swap, save, share code, open from code.
    - Match ratings with the factor breakdown.
    - The match centre's post-match and TV tabs.
    - "Var kan jag se matchen?"
    - Following a country.
    - Notification settings.
    - The tablet rail.
- **Real data (openfootball):**
  - The briefing shows real upcoming PL fixtures.
  - The PL table is correct.
  - The World Cup 2026 shows one table per group, with no knockout matches.
  - The FA Cup shows "no table" (knockout only).
  - TV, news, injuries and birthdays show honest "source missing" messages instead of invented content.
- **Screenshots:**
  - `docs/screenshots/v2-real-*` are real data.
  - `docs/screenshots/v2-demo-*` are labelled test data.

### Phase 2 per section

| # | Area | Status | Notes |
|---|---|---|---|
| 1 | News centre | ✅ (test data) / 📄 | Clusters of articles about the same event, with status labels (official / reported / rumour) and source, time and a link to the original. Filters for category, team/player, status, source and search. It shows only a short summary, never the full text. The AI summary can never upgrade a rumour to a fact. **Needs licensed feeds** (`NEWS_FEEDS` with `licensed: true`). Nothing is scraped. |
| 2 | Swedish TV guide | ✅ (test data) / 🔑📄 | Sources: XMLTV/EPG (`TV_EPG_FEEDS`), Sportmonks TV (`SPORTMONKS_TOKEN`) and an editorial file where every entry needs an https `sourceUrl`. "Confirmed" is shown only for official sources. **With no source configured, nothing is shown**: no channels, commentators, times or streaming links are ever invented. |
| 3 | Match centre | ✅ / 🔑 | Tabs: overview, live events, statistics, lineups, ratings, tactics, news, TV, post-match, table impact, analysis/prediction, comments. |
| 4 | Transparent ratings | ✅ (test data) / 🔑 | Every rating shows its factors with weights and a data-quality level. Ratings need event and player statistics (API-Football). |
| 5 | Build XI | ✅ | Formations, role fit (warns when a player is out of position), drag-and-drop, share codes and deep links, comparison of two XIs, and AI analysis (🔑 `ANTHROPIC_API_KEY`). Generated XIs (team of the week/month) need player data (🔑). |
| 6 | All leagues | ✅ | A catalog of the competitions in the code, with coverage badges per capability. Group tables for tournaments; knockout-only cups say they have no table. |
| 7 | Player profiles | 🔑 | Career, transfers, injury history, national team, trophies. Market value is shown only when it has a source. |
| 8 | Injuries and availability | ✅ (test data) / 🔑 | An injury radar and team availability (out / doubtful / suspended), with source and date. |
| 9 | National teams | ✅ / 🔑 | Follow countries, and see national fixtures from openfootball (World Cup). Squads need API-Football. |
| 10 | AI analyst | 🔑 | New: a separate "speculation" section, and an "as of" date on facts. |
| 11 | Personal feed and briefing | ✅ | Daily briefing, a timeline of upcoming then past items, and home sections for TV today, injuries, transfers, birthdays, form and the week in stats. |
| 12 | Notifications | ✅ / 🔑 | New types: TV changes, injuries, transfers, lineups. The same delivery and dedup as phase 1. |
| 13 | Statistics tools | ✅ / 🔑 | Competition summary, team/competition/season comparison, Form Index, a finder (filter search) and a knowledge graph ("connections"). |
| 14 | Ten-section design | ✅ | Six tabs on phones (the last one is "Mer"); a left rail with all sections on wide screens. |
| 15 | Data layer | ✅ | Migration `0002_features.sql` adds TV channels and broadcasts, news sources and items, availability, transfers, saved XIs (`user_lineups`) and notification settings. |

### Known limitations (phase 2)

- Only openfootball was reachable in the build environment. API-Football, Sportmonks, EPG feeds, news feeds and Claude were not called for real.
- There is no alias table between providers yet, so names such as "Man City" and "Manchester City FC" are matched by text only.
- No native build (iOS/Android) has been tested.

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
2. **TV data:** a licensed EPG/XMLTV feed, or Sportmonks with TV data, or an editorial process with a source link for every entry.
3. **News agreements:** written permission or a partner feed from each news source, or an aggregator agreement.
4. **Video:** ScoreBat agreement, or rights holders for Allsvenskan highlights (Discovery+/the Swedish Football League's rights).
5. **Anthropic API key** and a cost ceiling. The server has a rate limit of 10 questions per IP (topped up by 5 per minute).
6. **EAS:** `eas init` (sets `projectId`), Apple Developer and Google Play accounts, push certificates via EAS.
7. **Supabase:** run `supabase/migrations/0001_init.sql` and `0002_features.sql`, and set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
8. **Privacy:** a privacy policy, and a GDPR data-processing record for push tokens and follows.
9. **Hosting:** the server is a plain Node process (Fly.io, Railway, Render or similar). `ALLOWED_ORIGINS` should be restricted.
