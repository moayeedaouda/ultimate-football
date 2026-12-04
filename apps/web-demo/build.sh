#!/usr/bin/env bash
# Bygger en självständig webbdemo av appen (för en claude.ai-sida eller valfri statisk värd):
# Expo-webbexport + API:t i webbläsaren (shim.js) + ögonblicksbild av openfootball (data/).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$here/../.."
out="$here/build"
rm -rf "$out" && mkdir -p "$out"

(cd "$root/apps/mobile" && rm -rf dist && EXPO_PUBLIC_API_URL=http://localhost:8787 EXPO_OFFLINE=1 CI=1 npx expo export --platform web >/dev/null)
cp -r "$root/apps/mobile/dist/." "$out/"
rm -f "$out/metadata.json"

# Absoluta sökvägar → relativa till sidans egen adress (sidan kan ligga under valfri sökväg).
find "$out/_expo" -name '*.js' -print0 | xargs -0 sed -i \
  -e 's#"/_expo/#window.__UFA_BASE+"expo/#g' \
  -e 's#"/assets/#window.__UFA_BASE+"assets/#g' \
  -e 's#web/\[id\]-#web/id_-#g' \
  -e 's#web/_#web/u_#g'
# Värden reserverar namn som börjar med "_" och hakparenteser är otympliga: byt namn på filerna.
for f in "$out"/_expo/static/js/web/\[id\]-*.js; do mv "$f" "${f/\[id\]-/id_-}"; done
for f in "$out"/_expo/static/js/web/_*.js; do mv "$f" "$(dirname "$f")/u$(basename "$f")"; done
mv "$out/_expo" "$out/expo"

"$root/node_modules/.bin/esbuild" "$here/shim.ts" --bundle --platform=browser --format=iife --target=es2020 \
  --external:node:fs/promises --minify --outfile="$out/shim.js" --log-level=warning
(cd "$here" && npx --prefix "$root/apps/server" tsx snapshot.mts "$out")

taken="$(date -u +%Y-%m-%d)"
scripts="$(grep -o '/_expo/static/js/web/[^"]*\.js' "$out/index.html" | sed -e 's#^/_expo/#expo/#' -e 's#web/_#web/u_#' | paste -sd, -)"
python3 - "$out/index.html" "$scripts" "$taken" <<'PY'
import sys, re
path, scripts, taken = sys.argv[1], sys.argv[2].split(','), sys.argv[3]
html = open(path).read()
html = re.sub(r'<script src="/_expo[^"]*" defer></script>', '', html)
html = html.replace('<link rel="icon" href="/favicon.ico"/>', '<link rel="icon" href="favicon.ico"/>')
html = html.replace('<html lang="en">', '<html lang="sv">')
html = html.replace('body {\n        overflow: hidden;\n      }', 'body {\n        overflow: hidden; display: flex; flex-direction: column; margin: 0; background: #0B0F14;\n      }\n      #ufa-demo { font: 600 12px/1.4 system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #04140E; background: #2EE6A6; padding: 6px 12px; text-align: center; }\n      #root { min-height: 0; }')
boot = f'''<script>
  // Sidans egen adress (för filer) – sätts innan appen laddas.
  window.__UFA_BASE = location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, '');
</script>
<script src="shim.js"></script>
<script>
  // Appens router läser sökvägen: starta på startsidan oavsett var sidan ligger
  // (efter shim.js, som laddas relativt sidans egen adress).
  try {{ history.replaceState(null, '', '/'); }} catch (e) {{}}
  for (const s of {scripts!r}) {{ const el = document.createElement('script'); el.src = window.__UFA_BASE + s; el.defer = true; el.async = false; document.body.appendChild(el); }}
</script>'''
html = html.replace('<div id="root"></div>', f'<div id="ufa-demo">Webbdemo · riktiga resultat från openfootball (ögonblicksbild {taken}) · ej live, ingen AI/TV/nyheter i demon</div>\n    <div id="root"></div>\n{boot}')
open(path, 'w').write(html)
PY
echo "Klart: $out ($(du -sh "$out" | cut -f1), $(find "$out" -type f | wc -l) filer)"
