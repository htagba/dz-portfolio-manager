/* ============================================================
   views/portfolio.js — portefeuille combiné + Monte Carlo
   ============================================================ */
"use strict";

const ViewPortfolio = {
  _lastMC: null,

  bind() {
    U.$("pf-mc-run").addEventListener("click", () => ViewPortfolio.runMC());
  },

  render() {
    const incl = Store.includedStrategies();
    U.$("pf-empty").hidden = incl.length > 0;
    U.$("pf-content").hidden = incl.length === 0;
    if (!incl.length) return;

    const risk = Store.state.settings.riskPct;
    const merged = Stats.mergeTrades(incl);
    const s = Stats.compute(merged, risk);
    if (!s) return;

    U.$("pf-nstrats").textContent = incl.length;
    U.$("pf-risk-label").textContent = U.fmtPct(risk, 2);
    U.$("pf-range").textContent = `${s.n} trades · ${U.fmtDate(s.firstDate)} → ${U.fmtDate(s.lastDate)}`;

    // KPI
    const kpis = [
      { label: "Rendement total", value: U.fmtPct(s.netPct, 1, true), cls: U.cls(s.netPct), accent: "#199e70" },
      { label: "CAGR", value: U.fmtPct(s.cagr, 1, true), accent: "#3987e5" },
      { label: "Max drawdown", value: U.fmtPct(s.maxDDPct, 2), accent: "#e66767" },
      { label: "Profit factor", value: s.pf === Infinity ? "∞" : U.fmtNum(s.pf, 2), accent: "#9085e9" },
      { label: "Winrate", value: U.fmtPct(s.winRate, 1), accent: "#4caf50" },
      { label: "Espérance / trade", value: U.fmtPct(s.expectancyPct, 3, true), cls: U.cls(s.expectancyPct), accent: "#c98500" },
      { label: "Sharpe", value: U.fmtNum(s.sharpe, 2), accent: "#d55181" },
      { label: "Recovery", value: U.fmtNum(s.recovery, 2), accent: "#d95926" },
      { label: "Trades / mois", value: U.fmtNum(s.tradesPerMonth, 1), accent: "#3987e5" },
      { label: "Pire mois", value: U.fmtPct(s.worstMonth, 2, true), cls: "neg", accent: "#e66767" }
    ];
    U.$("pf-kpis").innerHTML = kpis.map(k => `
      <div class="kpi" style="--kpi-accent:${k.accent}">
        <div class="kpi-label">${k.label}</div>
        <div class="kpi-value ${k.cls || ""}">${k.value}</div>
      </div>`).join("");

    // équity combinée + courbes individuelles
    const series = [{
      label: "Portfolio", color: "#f2f4f8", width: 2.6, fill: true,
      points: s.equity.map(p => ({ t: p.t, v: p.eq * 100 }))
    }];
    for (const st of incl) {
      const ss = Stats.compute(st.trades, risk);
      if (ss) series.push({
        label: st.name, color: st.color, width: 1.2,
        points: ss.equity.map(p => ({ t: p.t, v: p.eq * 100 }))
      });
    }
    Charts.equity("pf-equity-chart", series, { yFmt: v => U.fmtNum(v, 0), showLegend: true });
    Charts.drawdown("pf-dd-chart", s.equity.map(p => ({ t: p.t, v: p.dd * 100 })));

    // heatmap mensuelle
    U.$("pf-monthly-table").innerHTML = ViewBacktests.monthlyHeatmap(s.monthlyPct);

    // corrélations
    ViewPortfolio.renderCorrelation(incl, risk);

    // Monte Carlo : reset à chaque re-render (les données ont pu changer)
    U.$("pf-mc-results").innerHTML =
      `Mélange l'ordre des trades pour estimer la distribution des drawdowns et des rendements possibles au risque de ${U.fmtPct(risk, 2)} par trade.`;
    U.$("pf-mc-chart-box").hidden = true;
    ViewPortfolio._lastMC = null;
  },

  renderCorrelation(incl, risk) {
    const box = U.$("pf-corr-matrix");
    if (incl.length < 2) {
      box.innerHTML = `<p class="muted small">Au moins 2 stratégies nécessaires pour la matrice de corrélation.</p>`;
      return;
    }
    const { names, colors, matrix } = Stats.correlationMatrix(incl, risk);
    box.innerHTML = `
      <table class="corr">
        <thead><tr><th></th>${names.map((n, i) =>
          `<th title="${U.esc(n)}"><span class="strat-color" style="background:${colors[i]}"></span></th>`).join("")}</tr></thead>
        <tbody>${matrix.map((row, i) => `
          <tr><th title="${U.esc(names[i])}"><span class="strat-color" style="background:${colors[i]}"></span>${U.esc(names[i].slice(0, 14))}</th>
          ${row.map(v => `<td style="background:${Charts.corrColor(v)}">${v === null ? "·" : U.fmtNum(v, 2)}</td>`).join("")}</tr>`).join("")}
        </tbody>
      </table>
      <p class="muted small" style="margin-top:8px">Corrélation de Pearson des rendements mensuels.
      <span style="color:var(--good-text)">Vert ≤ 0 : diversification</span> ·
      <span style="color:var(--critical-text)">rouge → 1 : les stratégies chutent ensemble</span> ·
      « · » = moins de 3 mois communs.</p>`;
  },

  runMC() {
    const incl = Store.includedStrategies();
    if (!incl.length) return;
    const risk = Store.state.settings.riskPct;
    const mult = Stats.riskMult(risk);
    const merged = Stats.mergeTrades(incl);
    const rs = merged.filter(t => isFinite(t.r)).map(t => t.r * mult);
    const nSims = +U.$("pf-mc-n").value;
    const box = U.$("pf-mc-results");
    box.innerHTML = `<span class="muted">Simulation en cours (${nSims.toLocaleString("fr-FR")} tirages × ${rs.length} trades)…</span>`;

    // laisse le navigateur peindre avant le calcul
    setTimeout(() => {
      const t0 = performance.now();
      const mc = Stats.monteCarlo(rs, nSims);
      const dt = ((performance.now() - t0) / 1000).toFixed(1);
      ViewPortfolio._lastMC = mc;
      const dzLimit = Store.state.settings.dz.maxDD;
      const probRuin = mc.probDDAbove(dzLimit);

      box.innerHTML = `
        <div class="grid kpi-grid" style="margin-bottom:12px">
          <div class="kpi" style="--kpi-accent:#199e70"><div class="kpi-label">Rendement médian</div>
            <div class="kpi-value">${U.fmtPct(mc.final.p50, 1, true)}</div>
            <div class="kpi-sub">p5 ${U.fmtPct(mc.final.p5, 1, true)} · p95 ${U.fmtPct(mc.final.p95, 1, true)}</div></div>
          <div class="kpi" style="--kpi-accent:#e66767"><div class="kpi-label">Max DD médian</div>
            <div class="kpi-value">${U.fmtPct(mc.maxDD.p50, 1)}</div>
            <div class="kpi-sub">p95 ${U.fmtPct(mc.maxDD.p95, 1)} · p99 ${U.fmtPct(mc.maxDD.p99, 1)}</div></div>
          <div class="kpi" style="--kpi-accent:#c98500"><div class="kpi-label">P(DD ≥ ${U.fmtPct(dzLimit, 0)})</div>
            <div class="kpi-value ${probRuin > 20 ? "neg" : probRuin > 5 ? "" : "pos"}">${U.fmtPct(probRuin, 1)}</div>
            <div class="kpi-sub">limite Darwinex Zero</div></div>
          <div class="kpi" style="--kpi-accent:#3987e5"><div class="kpi-label">P(perte finale)</div>
            <div class="kpi-value">${U.fmtPct(mc.probLoss, 1)}</div>
            <div class="kpi-sub">${nSims.toLocaleString("fr-FR")} tirages en ${dt}s</div></div>
        </div>
        ${probRuin > 10 ? `<div class="alert crit"><span class="ico">🚨</span><span>À ce niveau de risque (${U.fmtPct(risk, 2)}/trade), <strong>${U.fmtPct(probRuin, 1)}</strong> des scénarios touchent la limite de drawdown Darwinex Zero. Envisage de réduire le risque par trade.</span></div>`
          : probRuin > 3 ? `<div class="alert warn"><span class="ico">⚠️</span><span>${U.fmtPct(probRuin, 1)} des scénarios touchent la limite de drawdown (${U.fmtPct(dzLimit, 0)}).</span></div>`
          : `<div class="alert info"><span class="ico">✅</span><span>Moins de ${U.fmtPct(Math.max(probRuin, 0.1), 1)} des scénarios touchent la limite de drawdown — risque par trade cohérent avec l'objectif.</span></div>`}`;

      U.$("pf-mc-chart-box").hidden = false;
      Charts.mcFan("pf-mc-chart", mc);
    }, 30);
  }
};
