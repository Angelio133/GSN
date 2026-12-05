#!/usr/bin/env bash
# Crée le projet Expo (SDK le plus récent, 58 au 04/12/2026) et y place le code Smart Mobility 501.
# Usage, depuis la racine du dépôt :   bash mobile/setup-mobile.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/mobile"
TMP="$ROOT/.mobile-src-tmp"
APP="$ROOT/mobile"

if [ -f "$SRC/package.json" ] && [ ! -d "$TMP" ]; then
  echo "Le projet Expo est déjà installé. Rien à faire."
  exit 0
fi

if [ -d "$TMP" ] && [ -f "$APP/package.json" ]; then
  echo "Reprise d'une installation interrompue"
  cd "$APP"
else
  echo "1/6  Mise de côté du code Smart Mobility 501"
  rm -rf "$TMP" && mv "$SRC" "$TMP"

  echo "2/6  Création du projet Expo (npm)"
  cd "$ROOT"
  npx --yes create-expo-app@latest mobile --template blank-typescript --no-install
  cd "$APP"
  npm install
fi

# react-dom à la MÊME version que react (sinon conflit de peer dependencies via expo-router)
npx expo install react-dom

echo "3/6  Modules natifs aux versions compatibles avec le SDK"
npx expo install expo-router expo-camera expo-sqlite expo-secure-store expo-crypto expo-constants expo-location react-native-maps @expo/vector-icons \
  expo-linking expo-status-bar react-native-safe-area-context react-native-screens @react-navigation/bottom-tabs
npm install tweetnacl

echo "4/6  Copie du code"
cp -r "$TMP/src" "$APP/src"
cp "$TMP/setup-mobile.sh" "$TMP/README.md" "$APP/" 2>/dev/null || true
rm -f "$APP/App.tsx" "$APP/index.ts"

echo "5/6  Configuration (package.json, app.json, tsconfig.json)"
node - "$TMP/app.config.example.json" <<'EOF'
const fs = require("fs");
const example = JSON.parse(fs.readFileSync(process.argv[2], "utf8")).expo;

const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
pkg.main = "expo-router/entry";
fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");

const app = JSON.parse(fs.readFileSync("app.json", "utf8"));
app.expo = { ...app.expo, ...example, plugins: example.plugins };
fs.writeFileSync("app.json", JSON.stringify(app, null, 2) + "\n");

const ts = JSON.parse(fs.readFileSync("tsconfig.json", "utf8"));
ts.compilerOptions = { ...(ts.compilerOptions || {}), strict: true, paths: { "@/*": ["./src/*"] } };
fs.writeFileSync("tsconfig.json", JSON.stringify(ts, null, 2) + "\n");
EOF

if [ ! -f .env ]; then
  IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
  echo "EXPO_PUBLIC_API_URL=http://${IP:-192.168.1.10}:8000" > .env
fi
grep -qxF ".env" .gitignore 2>/dev/null || echo ".env" >> .gitignore

echo "6/6  Nettoyage"
rm -rf "$TMP"

echo
echo "Terminé. Adresse de l'API utilisée par l'app : $(cat .env)"
echo "Lancer :  cd mobile && npx expo start   puis scanner le QR avec Expo Go (téléphone sur le même Wi-Fi)."
