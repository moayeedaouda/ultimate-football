# Testa appen på mobilen med Expo Go

Appen kör sitt API **inbyggt** när ingen server är angiven, så det behövs ingen server.
Data hämtas av telefonen direkt från openfootball (öppen data, ej live).

## En gång

1. Installera **Node.js LTS** på datorn och **Expo Go** på telefonen. Uppdatera Expo Go:
   appen använder Expo SDK 58.
2. Hämta koden och installera:

   ```bash
   git clone <repo-adress> ultimate-football
   cd ultimate-football/apps/mobile
   npm install
   ```

## Varje gång

```bash
cd ultimate-football/apps/mobile
npx expo start --clear
```

Skanna QR-koden med kameran (iPhone) eller i Expo Go (Android). Telefonen och datorn
ska vara på samma wifi. Fungerar inte det (t.ex. jobb- eller skolnät): kör
`npx expo start --tunnel` i stället.

## Vad som fungerar i inbyggt läge

- Matcher, tabeller (även hemma/borta/form), tabellkurva, säsongsprognos, slutspelsträd,
  sviter, lagsidor, sök, jämförelser, spoilerfritt läge, fansens röster.
- **Inte:** liveresultat, AI-analytiker, TV-tablå, nyheter, push-notiser och
  kalenderprenumeration. De kräver API-nycklar och servern i `apps/server`.
- Röster och enhetsinställningar sparas bara i minnet tills appen startas om.

## Med server

Sätt `EXPO_PUBLIC_API_URL` (se `apps/mobile/.env.example`) till serverns adress, t.ex.
`http://<datorns-ip>:8787`, och starta servern med `npm run dev:server` i repots rot.
