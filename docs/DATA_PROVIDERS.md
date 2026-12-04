# Data providers – comparison and recommendation

Prices and plans change often. The figures below are **rough levels**: check current price lists and terms before signing.
Nothing in this table has been negotiated or confirmed with any provider.

| Provider | Coverage (incl. Swedish football) | Depth | Live update frequency | Cost level | Terms to check | Status in code |
|---|---|---|---|---|---|---|
| **API-Football (api-sports.io)** | Very wide, ~1000 leagues incl. Allsvenskan, Superettan, Svenska cupen, Damallsvenskan, youth and internationals | Events, lineups with grid, team statistics (incl. xG for some leagues), player ratings per match, season stats, injuries, top scorers | About 15 s for live matches | Free plan for development (low daily quota); paid plans with higher quotas at low cost | Commercial use allowed on paid plans; check attribution and caching rules | **Fully integrated** (`apiFootball.ts`) – recommended primary source for launch |
| **football-data.org** | Top leagues + CL; Swedish leagues only on paid plans | Free: fixtures, results, tables, scorers. Paid: lineups, events | Free plan delayed; paid closer to live | Free plan + moderate monthly fee | Attribution required | **Integrated** (`footballData.ts`) – fallback |
| **openfootball** | PL, La Liga, Bundesliga, Serie A, Ligue 1 (more leagues exist in the repo) | Results and fixtures only | Not live (updated manually, can lag) | Free, public domain | None | **Integrated** (`openFootball.ts`) – keyless fallback, history, model training |
| **Sportmonks** | Wide, incl. Scandinavia | Similar to API-Football, plus predictions, xG and more detailed player data on higher plans | Live, a few seconds | Mid-range, per league pack | Commercial licence per plan | Not integrated – the `FootballProvider` interface allows a new adapter without changes elsewhere |
| **Sportradar** | Global, official data partner for many leagues | Very deep, live commentary, positional data on some products | Real-time | High, enterprise agreement | Strict display terms, often exclusivity issues | Not integrated – needed for live text commentary |
| **Stats Perform (Opta)** | Global, the industry standard for event data | Event data with coordinates (heatmaps, shot maps, pass networks), advanced metrics | Real-time | High, enterprise agreement | Licence per product/market | Not integrated – needed for full tactical analysis |
| **StatsBomb (Hudl)** | Selected leagues | Very rich event data incl. freeze frames, high-quality xG | Live on some products | High | Enterprise agreement | Not integrated |

## Recommendation

1. **Launch:** API-Football on a paid plan as the primary source, with football-data as fallback and openfootball for history.
   This covers the whole specification except coordinate-based tactical analysis and live commentary.
2. **Phase 2:** evaluate Sportmonks or Sportradar if you need more stable SLAs, official data or live commentary.
3. **Phase 3 (premium/coach mode):** Opta or StatsBomb for heatmaps, shot maps and pass networks.
   The UI already has places reserved for these, marked "Kräver positionsdata" ("Requires positional data").

## How to add a provider

Implement `FootballProvider` (`packages/core/src/providers/provider.ts`): declare `capabilities` and `supportsCompetition`, and map responses to the domain model in `types.ts`.
Add the instance in `buildProviders` (`apps/server/src/config.ts`). The DataHub then routes to it automatically by capability, with fallback.
Add tests against real, recorded responses in `packages/core/test/fixtures/`.

## News and video

- **News:** only feeds you have permission to display. The app shows the title, a short summary (at most 280 characters), the source, the time and a link to the original. Full text is never shown. Ask the publisher about RSS use in an app, or sign a partner agreement.
- **Video:** only licensed embeds (ScoreBat). Allsvenskan highlights need an agreement with the rights holder.

## TV guide (phase 2)

TV and streaming information is shown **only** from a verified source. If no source is configured, the app says that, and shows no channels, commentators, times or links.

| Source | What it gives | Config | Status |
|---|---|---|---|
| XMLTV/EPG feed from a channel or a licensed listings provider | Channel, start time, programme title (matched to fixtures by team names and time) | `TV_EPG_FEEDS` (JSON). `official: true` only when the feed comes from the rights holder. | Integrated and tested with a fixture feed. Needs an agreement for real feeds. |
| Sportmonks TV stations | TV stations per fixture and country | `SPORTMONKS_TOKEN`, `SPORTMONKS_TV_COUNTRY_ID` | Adapter written to the documented format; no automated test and not called for real. |
| Editorial file | Manually verified broadcasts | `TV_EDITORIAL_FILE`. Every entry needs an `https` `sourceUrl`. | Integrated and tested. |

Free versus subscription access is shown only when it has been verified (`access`); otherwise it is shown as "okänt" ("unknown").

## News licensing (phase 2)

- News clusters are built only from `NEWS_FEEDS` entries marked `licensed: true`. No website is scraped.
- Each item shows its title, a short summary, the source, the time and a link to the original publication.
- Status labels (official / reported / rumour) come from the source's own wording and type. The AI summary must keep a rumour labelled as a rumour.
