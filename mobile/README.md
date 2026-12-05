# App mobile — Agent et Propriétaire (Expo SDK 58)

Une seule application : l'espace s'ouvre selon le rôle du compte (agent ou propriétaire).

## Installation (une fois)

Depuis la racine du dépôt :

```bash
bash mobile/setup-mobile.sh
```

Le script crée le projet Expo avec le SDK le plus récent, installe les modules natifs aux versions
compatibles (`npx expo install`), copie le code de `src/` et configure `app.json`, `package.json`,
`tsconfig.json` et `.env` (adresse de l'API = IP du PC sur le Wi-Fi).

## Lancer

```bash
cd mobile
npx expo start
```

Scanner le QR affiché avec **Expo Go** (Android) ou l'appareil photo (iPhone). Le téléphone doit être
sur le **même Wi-Fi** que le PC. Si ça ne se connecte pas : `npx expo start --tunnel`.

Sur Fedora, ouvrir les ports de l'API et de Metro :

```bash
sudo firewall-cmd --add-port=8000/tcp --add-port=8081/tcp
```

## Comptes de démonstration

`docker compose run --rm api python -m app.seed.demo` affiche à la fin les mots de passe de
`agent.demo@toamasina.mg` et `proprietaire.demo@toamasina.mg` (une seule fois).

## Agent

- Scan du QR : signature Ed25519 vérifiée **sur le téléphone**, même sans réseau ; QR révoqué détecté
- Recherche par immatriculation
- Résultat : verdict, 3 documents, propriétaire, conducteur, dernier contrôle
- Décision (en règle / avertissement / infraction) + motif, enregistrée dans SQLite puis envoyée
- File d'attente hors ligne, envoi idempotent (aucun doublon même si on renvoie)
- Signalements : infraction, accident, anomalie

## Propriétaire

- Ses véhicules uniquement (le serveur filtre par compte)
- Documents, impayés avec montant, conducteur, contrôles récents (sans le nom de l'agent)
- Alertes : à régler, échéances, contrôles

Web : http://localhost:5173	admin@toamasina.mg	celui que tu as mis dans ADMIN_PASSWORD du fichier .env
Agent (police municipale)	App mobile	agent.demo@toamasina.mg	DemoLHipHr6kEH0Z7
Propriétaire	App mobile	proprietaire.demo@toamasina.mg	Demodpp73BX3_TQs7
