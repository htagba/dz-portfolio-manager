# DZ Portfolio Manager — Darwinex Zero

Application web (100 % statique, sans serveur) pour gérer un portefeuille de sets d'EA
qui tournent sur MT5 avec un compte **Darwinex Zero** :

- 📊 **Dashboard** — vue d'ensemble : compte réel, jauges Darwinex Zero (drawdown / objectif mensuel), performance par EA, résumé du portefeuille de backtests.
- 🛰️ **Compte Réel** — lit le fichier **JSON** exporté par un EA sur le VPS (import manuel ou URL avec auto-refresh) : balance, equity, drawdown, P&L mensuel, positions ouvertes, historique, répartition par magic number.
- ⇪ **Backtests** — importe les **rapports HTML MT4/MT5**, les **trade lists CSV QuantAnalyzer** et les **rapports PDF QuantAnalyzer**. Stats complètes par stratégie (équity, DD, PF, espérance en R, heatmap mensuelle, insights jour/symbole) + **score de robustesse**.
- ◔ **Portfolio** — statistiques combinées de toutes les stratégies cochées, **au risque choisi** (les backtests de référence sont à **1 % par trade** ; le slider recalcule tout pour 0,25 → 3 %), matrice de **corrélation**, **Monte Carlo** (distribution des drawdowns, probabilité de toucher la limite Darwinex).
- ⇄ **Réel vs Backtest** — superpose la trajectoire réelle au **cône Monte Carlo** des trajectoires attendues d'après les backtests, avec verdict automatique.
- ⚙ **Paramètres** — capital, risque, limites Darwinex Zero, sauvegarde/restauration. Toutes les données restent dans le navigateur (localStorage).

## Démarrage rapide

Ouvre simplement `index.html` dans un navigateur, ou héberge le dossier sur GitHub Pages.

## Le fichier JSON du compte réel

Deux options :

1. **Ton propre EA** : n'importe quel JSON respectant la structure documentée dans l'onglet *Paramètres* est accepté (les noms de champs usuels sont reconnus automatiquement : `ticket/id`, `lots/volume`, `open_time/time_open`, etc.).
2. **L'EA fourni** : compile `tools/DZ_JsonReporter.mq5` (MetaEditor → F7), attache-le à un graphique du MT5 du VPS. Il écrit `darwinex_report.json` toutes les 60 s.

### Lire le JSON automatiquement depuis l'app en ligne

Un site statique ne peut lire un fichier distant que si le serveur autorise le CORS.
La solution la plus simple et gratuite : **pousser le JSON dans un dépôt GitHub depuis le VPS**
(script `tools/vps-sync-github.ps1` + Planificateur de tâches), puis donner à l'app l'URL :

```
https://raw.githubusercontent.com/<compte>/<repo>/main/darwinex_report.json
```

Sinon : importer le fichier manuellement (bouton *Importer le fichier JSON*).

## Mise à l'échelle du risque

Chaque trade d'un backtest est converti en **rendement fractionnaire** `r = profit / balance_avant_trade`
(risque de référence 1 %). Pour un risque de *k* %, le rendement devient `r × k` et l'équity est
recomposée trade par trade (`eq ← eq × (1 + r·k)`). Winrate et payoff sont inchangés ;
rendement, drawdown, Sharpe, etc. sont recalculés exactement — pas une simple multiplication.

Les PDF QuantAnalyzer ne contenant pas la liste des trades, seules leurs stats globales sont
extraites (mise à l'échelle linéaire approximative) et ils sont exclus du portfolio combiné —
exporte la **trade list en CSV** depuis QuantAnalyzer pour l'analyse complète.

## Déploiement sur GitHub Pages

1. Créer un dépôt GitHub (ex. `dz-portfolio-manager`).
2. Pousser tout le dossier :
   ```bash
   git init
   git add .
   git commit -m "DZ Portfolio Manager"
   git branch -M main
   git remote add origin https://github.com/<compte>/dz-portfolio-manager.git
   git push -u origin main
   ```
3. Sur GitHub : **Settings → Pages → Source : Deploy from a branch → main / root → Save**.
4. L'app est en ligne sur `https://<compte>.github.io/dz-portfolio-manager/` (1-2 min).

> Les données (backtests importés, JSON live, réglages) sont stockées **dans le navigateur de
> chaque appareil** — utilise *Paramètres → Exporter la sauvegarde* pour les transférer d'un
> appareil à l'autre.

## Structure

```
index.html            interface (6 onglets)
css/style.css         thème sombre
js/                   moteur : utils, stats, parseurs, charts, store, vues
tools/DZ_JsonReporter.mq5    EA d'export JSON pour le VPS
tools/vps-sync-github.ps1    synchronisation VPS → GitHub
```

Librairies : [Chart.js](https://www.chartjs.org/) et [pdf.js](https://mozilla.github.io/pdf.js/) via CDN.
