/* ============================================================
   views/compare.js — compte réel vs portefeuille de backtests
   ------------------------------------------------------------
   Principe : le portefeuille de backtests fournit la distribution
   des rendements par trade. Un Monte Carlo trade-par-trade trace
   le cône des trajectoires attendues sur les N premiers trades ;
   la courbe réelle est superposée pour vérifier si le compte
   évolue dans la zone attendue.
   ============================================================ */
"use strict";

const ViewCompare = {

  render() {
    const live = Store.state.live;
    const incl = Store.includedStrategies();
    const empty = U.$("cmp-empty"), content = U.$("cmp-content");
    const reason = U.$("cmp-empty-reason");

    const hasLive = live && live.trades && live.trades.length > 0;
    const hasBt = incl.length > 0;
    if (!hasLive || !hasBt) {
      empty.hidden = false; content.hidden = true;
      reason.textContent = !hasLive && !hasBt
        ? "Il faut à la fois des données du compte réel (onglet Compte Réel) et au moins un backtest inclus au portfolio (onglet Backtests)."
        : !hasLive
          ? "Aucune donnée du compte réel : importe le fichier JSON dans l'onglet Compte Réel."
          : "Aucun backtest inclus au portfolio : importe un rapport HTML/CSV et coche-le dans l'onglet Backtests.";
      return;
    }
    empty.hidden = true; content.hidden = false;

    const risk = Store.state.settings.riskPct;
    const mult = Stats.riskMult(risk);

    // --- réel : rendements fractionnaires successifs
    const liveRts = Stats.liveReturns(live.trades, live.account.balance);
    const liveStats = Stats.compute(liveRts, 1);
    const nLive = liveRts.length;

    // --- backtest : distribution des r au risque choisi
    const merged = Stats.mergeTrades(incl);
    const btStats = Stats.compute(merged, risk);
    const rs = merged.filter(t => isFinite(t.r)).map(t => t.r * mult);

    // cône MC sur l'horizon des trades réels (min 30 points pour l'allure)
    const horizon = Math.max(nLive, 30);
    const sample = [];
    // tirage avec remise pour construire des séquences de la longueur voulue
    const nSims = 1500;
    const cpIdx = [];
    for (let i = 0; i < horizon; i++) cpIdx.push(i);
    const cpValues = cpIdx.map(() => new Float64Array(nSims));
    for (let s = 0; s < nSims; s++) {
      let eq = 1;
      for (let i = 0; i < horizon; i++) {
        eq *= (1 + rs[Math.floor(Math.random() * rs.length)]);
        cpValues[i][s] = eq;
      }
    }
    const pLevels = [0.05, 0.25, 0.5, 0.75, 0.95];
    const mcLike = {
      checkpoints: cpIdx.map(i => i + 1),
      paths: pLevels.map(p => ({
        p,
        values: cpValues.map(arr => {
          const sorted = Array.from(arr).sort((a, b) => a - b);
          return (U.percentile(sorted, p) - 1) * 100;
        })
      }))
    };

    // courbe réelle cumulée en %
    let eq = 1;
    const liveXs = [], liveYs = [];
    liveRts.forEach((t, i) => {
      eq *= (1 + t.r);
      liveXs.push(i + 1);
      liveYs.push((eq - 1) * 100);
    });

    Charts.mcFan("cmp-chart", mcLike, {
      label: "Compte réel", xs: liveXs, ys: liveYs, color: "#f2f4f8"
    }, "Nombre de trades");

    // --- verdict
    const finalLive = liveYs[liveYs.length - 1] ?? 0;
    const idx = nLive - 1;
    const bandAt = (p) => {
      const path = mcLike.paths.find(x => x.p === p);
      return path ? path.values[Math.min(idx, path.values.length - 1)] : null;
    };
    const p5 = bandAt(0.05), p25 = bandAt(0.25), p50 = bandAt(0.5), p75 = bandAt(0.75), p95 = bandAt(0.95);

    let verdict;
    if (finalLive < p5) {
      verdict = { type: "crit", ico: "🚨", txt: `Le compte réel (${U.fmtPct(finalLive, 2, true)}) est <strong>sous le percentile 5</strong> des trajectoires attendues (${U.fmtPct(p5, 2, true)}). L'exécution réelle dévie nettement des backtests : vérifie spreads, slippage, VPS, et que les sets tournent bien avec le risque prévu.` };
    } else if (finalLive < p25) {
      verdict = { type: "warn", ico: "⚠️", txt: `Le compte réel (${U.fmtPct(finalLive, 2, true)}) est dans la zone basse (entre p5 et p25). Ce n'est pas encore anormal — surveille l'évolution.` };
    } else if (finalLive > p95) {
      verdict = { type: "info", ico: "🚀", txt: `Le compte réel (${U.fmtPct(finalLive, 2, true)}) est <strong>au-dessus du percentile 95</strong> (${U.fmtPct(p95, 2, true)}). Excellente période — mais ne surestime pas la suite, la médiane reste ${U.fmtPct(p50, 2, true)}.` };
    } else {
      verdict = { type: "info", ico: "✅", txt: `Le compte réel (${U.fmtPct(finalLive, 2, true)}) évolue <strong>dans la zone attendue</strong> des backtests (médiane ${U.fmtPct(p50, 2, true)} après ${nLive} trades). Le portefeuille se comporte conformément à son historique.` };
    }
    const smallSample = nLive < 30
      ? `<div class="alert info"><span class="ico">🧪</span><span>Seulement <strong>${nLive} trades réels</strong> : l'échantillon est encore trop petit pour une conclusion statistique fiable (vise ≥ 30-50 trades). Le cône montre l'éventail normal des débuts possibles.</span></div>` : "";
    U.$("cmp-verdict").innerHTML = smallSample +
      `<div class="alert ${verdict.type}"><span class="ico">${verdict.ico}</span><span>${verdict.txt}</span></div>`;

    // --- tableau de métriques
    const row = (label, liveV, btV, fmt = v => U.fmtNum(v, 2)) => {
      const l = liveV === null || liveV === undefined || (typeof liveV === "number" && !isFinite(liveV)) ? "—" : fmt(liveV);
      const b = btV === null || btV === undefined || (typeof btV === "number" && !isFinite(btV)) ? "—" : fmt(btV);
      return `<tr><td>${label}</td><td>${l}</td><td>${b}</td></tr>`;
    };
    // expectancy réelle en R : rendement moyen / risque réel paramétré
    const liveExpR = liveStats ? liveStats.expectancyPct / risk : null;
    U.$("cmp-table").innerHTML = `
      <div class="tbl-wrap"><table class="tbl">
        <thead><tr><th>Métrique</th><th>Compte réel (${nLive} trades)</th><th>Backtest portfolio (${btStats.n} trades)</th></tr></thead>
        <tbody>
          ${row("Winrate", liveStats?.winRate, btStats.winRate, v => U.fmtPct(v, 1))}
          ${row("Profit factor", liveStats?.pf, btStats.pf, v => v === Infinity ? "∞" : U.fmtNum(v, 2))}
          ${row("Espérance / trade (%)", liveStats?.expectancyPct, btStats.expectancyPct, v => U.fmtPct(v, 3, true))}
          ${row("Espérance / trade (R)", liveExpR, btStats.expectancyR, v => U.fmtNum(v, 2))}
          ${row("Gain moyen (%)", liveStats?.avgWinPct, btStats.avgWinPct, v => U.fmtPct(v, 2))}
          ${row("Perte moyenne (%)", liveStats?.avgLossPct, btStats.avgLossPct, v => U.fmtPct(v, 2))}
          ${row("Payoff (gain/perte)", liveStats?.payoff, btStats.payoff)}
          ${row("Max drawdown", liveStats?.maxDDPct, btStats.maxDDPct, v => U.fmtPct(v, 2))}
          ${row("Pertes consécutives max", liveStats?.maxConsecLoss, btStats.maxConsecLoss, v => U.fmtNum(v, 0))}
          ${row("Trades / mois", liveStats?.tradesPerMonth, btStats.tradesPerMonth, v => U.fmtNum(v, 1))}
        </tbody>
      </table></div>
      <p class="muted small" style="margin-top:8px">Les métriques du backtest sont calculées au risque sélectionné (${U.fmtPct(risk, 2)}/trade).
      L'espérance en R du réel suppose le même risque par trade sur le compte.</p>`;
  }
};
