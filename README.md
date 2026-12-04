# Ultimate Football

En fotbollsapp som samlar liveresultat, djup statistik, tabeller, prognoser och nyheter i en och samma app – för iOS, Android och webben.

> **Grundprincip:** appen visar aldrig påhittade data. Varje värde kommer från en namngiven källa.
> Saknas något säger appen vad som saknas och varför, till exempel *"Matchhändelser levereras inte av källan"*.

## Innehåll

- [Kom igång på 2 minuter](#kom-igång-på-2-minuter)
- [Vad appen kan](#vad-appen-kan)
- [Projektets delar](#projektets-delar)
- [Köra med egen server](#köra-med-egen-server)
- [Tester och kontroller](#tester-och-kontroller)
- [Mer dokumentation](#mer-dokumentation)

## Kom igång på 2 minuter

Du behöver [Node.js LTS](https://nodejs.org) på datorn och **Expo Go** på telefonen.

```bash
git clone https://github.com/moayeedaouda/ultimate-football
cd ultimate-football/apps/mobile
npm install
npx expo start --clear
```

Skanna QR-koden med Expo Go (Android) eller kameran (iPhone). Datorn och telefonen ska vara på samma wifi – annars `npx expo start --tunnel`.

Utan server körs appen i **inbyggt läge**: den hämtar öppen data från openfootball direkt och räknar fram tabeller, prognoser och statistik själv. Se [Testa på mobilen](docs/TESTA-PA-MOBILEN.md).

## Vad appen kan

| Område | Funktioner |
|---|---|
| **Matcher** | Dagens matcher, matchsida med händelser, statistik, uppställningar, betyg, tabellpåverkan, prognos och "Vem vinner?"-röster |
| **Tabeller** | Hela tabellen, hemma, borta, form (senaste 5) och live; tabellkurva omgång för omgång |
| **Prognoser** | Matchprognoser och säsongsprognos – visas bara när modellen klarat en validering mot historiska matcher |
| **Cuper** | Slutspelsträd med straffar, VM- och EM-grupper |
| **Lag & spelare** | Lagsidor med sviter och kommande motstånd, spelarjämförelse per 90 minuter, skador, övergångar |
| **Eget** | Följ lag och ligor, Mina elvor (bygg en startelva), spoilerfritt läge, notisinställningar |
| **Med server och nycklar** | Liveresultat, pushnotiser, AI-analytiker, nyheter från licensierade källor, TV-guide, höjdpunkter |

Appen har tio sektioner: **Hem, Live, Matcher, Nyheter, TV-guide, Ligor, Spelare, Mina elvor, AI-analytiker, Favoriter**. På telefonen ligger fem som flikar och resten under **Mer**; på breda skärmar visas alla i en sidomeny.

## Projektets delar

```
ultimate-football/
├── apps/
│   ├── mobile/      Appen (Expo SDK 58, React Native, TypeScript, expo-router)
│   ├── server/      API-servern (Hono): datakällor, live, notiser, AI, nyheter, TV
│   └── web-demo/    Bygger en fristående webbversion av appen
├── packages/
│   └── core/        Gemensam logik: datamodell, datakällor, tabeller, prognoser, statistik
├── supabase/        Databasschema (användardata, röster)
└── docs/            Dokumentation och skärmbilder
```

En genomgång fil för fil finns i **[Kodens uppbyggnad](docs/KODEN.md)**.

## Köra med egen server

Servern behövs för liveresultat, notiser, AI, nyheter och TV-guide.

```bash
npm install                                      # i repots rot
cp apps/server/.env.example apps/server/.env     # fyll i de nycklar du har (alla är valfria)
npm run dev:server                               # startar på http://localhost:8787

cd apps/mobile
cp .env.example .env    # EXPO_PUBLIC_API_URL=http://<datorns-ip>:8787 för en riktig telefon
npx expo start --clear
```

| Nyckel i `apps/server/.env` | Ger |
|---|---|
| *(inga)* | openfootball: matcher, resultat, tabeller, lagsidor, prognoser (ej live) |
| `API_FOOTBALL_KEY` | Liveresultat, händelser, uppställningar, statistik, spelare, skador, svenska ligor |
| `FOOTBALL_DATA_KEY` | Extra källa för de stora ligorna |
| `ANTHROPIC_API_KEY` + `AI_MODEL` | AI-analytikern |
| `NEWS_FEEDS`, `SCOREBAT_TOKEN`, `TV_EPG_FEEDS` | Nyheter, höjdpunkter, TV-tablå |

**Testdata:** `DEMO_DATA=1` slår på en påhittad liga ("Testligan"). Den är märkt **TESTDATA** överallt, blandas aldrig med riktiga data och ska aldrig vara på i produktion.

## Tester och kontroller

```bash
npm test           # 111 tester (core 76 + server 35)
npm run typecheck  # core, server och appen
npm run backtest   # validerar prognosmodellen per liga
```

## Mer dokumentation

| Sida | Innehåll |
|---|---|
| [Kodens uppbyggnad](docs/KODEN.md) | Hur koden hänger ihop, mapp för mapp, och hur man lägger till något |
| [Testa på mobilen](docs/TESTA-PA-MOBILEN.md) | Steg för steg med Expo Go |
| [Status](docs/STATUS.md) | Vad som är klart, vad som är testat och vad som kräver nycklar eller avtal |
| [Datakällor](docs/DATA_PROVIDERS.md) | Vilka källor som stöds och vad de täcker |
