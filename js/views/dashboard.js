/* ============================================================
   views/dashboard.js — vue d'ensemble
   ============================================================ */
"use strict";

const ViewDashboard = {

  render() {
    ViewDashboard.renderAlerts();
    ViewDashboard.renderKpis();
    ViewDashboard.renderEquity();
    ViewDashboard.renderDarwinex();
    ViewDashboard.renderEaPerf();
    ViewDashboard.renderBtSummary();
  },

  _liveCtx() {
    const live = Store.state.live;
    if (!live || !live.trades || !live.trades.length) return null;
    const eq = Stats.liveEquitySeries(live.trades, live.account.balance);
    const rts = Stats.liveReturns(live.trades, live.account.balance);
    const stats = Stats.compute(rts, 1);   // risque réel : r déjà réels → mult 1
    return { live, eq, stats };
  },

  renderAlerts() {
    const box = U.$("dash-alerts");
    const alerts = [];
    const s = Store.state.settings;
    const ctx = ViewDashboard._liveCtx();

    if (!Store.state.live) {
      alerts.push({ type: "info", ico: "🛰️", msg: `Aucune donnée du compte réel : importe le fichier JSON dans l'onglet <strong>Compte Réel</strong>.` });
    }
    if (!Store.state.strategies.length) {
      alerts.push({ type: "info", ico: "📊", msg: `Aucun backtest importé : ajoute tes rapports dans l'onglet <strong>Backtests</strong> pour construire ta référence.` });
    }
    if (ctx) {
      const dd = ctx.eq.curDD;
      const limit = s.dz.maxDD;
      if (dd >= limit) {
        alerts.push({ type: "crit", ico: "🚨", msg: `Drawdown actuel <strong>${U.fmtPct(dd)}</strong> ≥ limite Darwinex Zero (${U.fmtPct(limit, 1)}). Réduis l'exposition immédiatement.` });
      } else if (dd >= limit * 0.7) {
        alerts.push({ type: "warn", ico: "⚠️", msg: `Drawdown actuel <strong>${U.fmtPct(dd)}</strong> — à ${U.fmtNum(dd / limit * 100, 0)}% de la limite autorisée (${U.fmtPct(limit, 1)}).` });
      }
      // mois courant vs objectif
      const mk = U.monthKey(Date.now());
      const mret = ctx.stats.monthlyPct.get(mk);
      if (mret !== undefined && mret <= -s.dz.target) {
        alerts.push({ type: "warn", ico: "📉", msg: `Le mois en cours est à <strong>${U.fmtPct(mret, 2, true)}</strong>.` });
      }
    }
    box.innerHTML = alerts.map(a =>
      `<div class="alert ${a.type}"><span class="ico">${a.ico}</span><span>${a.msg}</span></div>`
    ).join("");
  },

  renderKpis() {
    const box = U.$("dash-kpis");
    const ctx = ViewDashboard._liveCtx();
    const live = Store.state.live;
    const cur = live?.account?.currency || "";
    const kpis = [];

    if (live) {
      const netPct = ctx ? (live.account.balance / ctx.eq.initialBalance - 1) * 100 : null;
      kpis.push(
        { label: "Balance", value: U.fmtMoney(live.account.balance, cur, 2), accent: "#3987e5" },
        { label: "Equity", value: U.fmtMoney(live.account.equity, cur, 2), accent: "#9085e9" },
        { label: "Performance", value: netPct !== null ? U.fmtPct(netPct, 2, true) : "—", cls: U.cls(netPct), accent: netPct >= 0 ? "#199e70" : "#e66767" },
        { label: "Drawdown actuel", value: ctx ? U.fmtPct(ctx.eq.curDD) : "—", accent: "#c98500" },
        { label: "Trades fermés", value: live.trades.length, accent: "#4caf50" },
        { label: "Winrate réel", value: ctx?.stats ? U.fmtPct(ctx.stats.winRate, 1) : "—", accent: "#d55181" }
      );
    } else {
      kpis.push({ label: "Compte réel", value: "Non connecté", accent: "#8a8f9c", sub: "Onglet Compte Réel" });
    }

    const incl = Store.includedStrategies();
    if (incl.length) {
      const merged = Stats.mergeTrades(incl);
      const pf = Stats.compute(merged, Store.state.settings.riskPct);
      if (pf) {
        kpis.push({
          label: "Portfolio backtest", value: U.fmtPct(pf.netPct, 0, true),
          sub: `${incl.length} stratégies · DD ${U.fmtPct(pf.maxDDPct, 1)}`, accent: "#199e70"
        });
      }
    }
    box.innerHTML = kpis.map(k => `
      <div class="kpi" style="--kpi-accent:${k.accent}">
        <div class="kpi-label">${k.label}</div>
        <div class="kpi-value ${k.cls || ""}">${k.value}</div>
        ${k.sub ? `<div class="kpi-sub">${k.sub}</div>` : ""}
      </div>`).join("");
  },

  renderEquity() {
    const ctx = ViewDashboard._liveCtx();
    const hint = U.$("dash-eq-hint");
    if (!ctx) {
      hint.textContent = "en attente de données";
      Charts.destroy("dash-equity-chart");
      return;
    }
    hint.textContent = `depuis le ${U.fmtDate(ctx.eq.points[0]?.t)}`;
    const cur = ctx.live.account.currency || "";
    Charts.equity("dash-equity-chart", [{
      label: "Balance",
      color: "#3987e5",
      fill: true,
      points: ctx.eq.points.map(p => ({ t: p.t, v: p.bal }))
    }], { yFmt: v => U.fmtMoney(v, cur, 0) });
  },

  renderDarwinex() {
    const box = U.$("dash-darwinex");
    const s = Store.state.settings;
    const ctx = ViewDashboard._liveCtx();

    if (!ctx) {
      box.innerHTML = `<p class="muted">Connecte le compte réel pour suivre tes objectifs Darwinex Zero.</p>`;
      return;
    }
    const dd = ctx.eq.curDD;
    const ddRatio = Math.min(dd / s.dz.maxDD, 1);
    const mk = U.monthKey(Date.now());
    const mret = ctx.stats.monthlyPct.get(mk) ?? 0;
    const targetRatio = Math.max(0, Math.min(mret / s.dz.target, 1));

    const gauge = (label, valTxt, ratio, danger) => {
      const cls = danger ? (ratio >= 0.99 ? "crit" : ratio >= 0.7 ? "warn" : "") : "";
      return `
      <div class="gauge">
        <div class="gauge-top"><span>${label}</span><span class="val">${valTxt}</span></div>
        <div class="gauge-bar"><div class="gauge-fill ${cls}" style="width:${(ratio * 100).toFixed(1)}%"></div></div>
      </div>`;
    };

    const months = [...ctx.stats.monthlyPct.entries()].sort();
    const feesPaid = Math.max(1, months.length) * s.dz.fee;

    box.innerHTML = `
      <div class="gauge-row">
        ${gauge(`Drawdown / limite ${U.fmtPct(s.dz.maxDD, 1)}`, U.fmtPct(dd), ddRatio, true)}
        ${gauge(`Mois en cours / objectif ${U.fmtPct(s.dz.target, 1)}`, U.fmtPct(mret, 2, true), targetRatio, false)}
      </div>
      <div class="stat-list" style="margin-top:14px">
        <div><span class="k">Max DD depuis le début</span><span class="v">${U.fmtPct(ctx.eq.maxDD)}</span></div>
        <div><span class="k">Meilleur mois</span><span class="v pos">${U.fmtPct(ctx.stats.bestMonth, 2, true)}</span></div>
        <div><span class="k">Frais estimés payés</span><span class="v">${U.fmtMoney(feesPaid, "€", 0)}</span></div>
        <div><span class="k">Espérance / trade</span><span class="v ${U.cls(ctx.stats.expectancyPct)}">${U.fmtPct(ctx.stats.expectancyPct, 3, true)}</span></div>
      </div>`;
  },

  renderEaPerf() {
    const box = U.$("dash-ea-perf");
    const live = Store.state.live;
    if (!live || !live.trades.length) {
      box.innerHTML = `<p class="muted">En attente de trades du compte réel.</p>`;
      return;
    }
    const cur = live.account.currency || "";
    const groups = new Map();
    for (const t of live.trades) {
      const k = t.magic ?? "—";
      if (!groups.has(k)) groups.set(k, { n: 0, pl: 0, wins: 0 });
      const g = groups.get(k);
      g.n++; g.pl += t.profit; if (t.profit > 0) g.wins++;
    }
    const rows = [...groups.entries()].sort((a, b) => b[1].pl - a[1].pl);
    box.innerHTML = `
      <div class="tbl-wrap"><table class="tbl">
        <thead><tr><th>EA / Set</th><th>Trades</th><th>Winrate</th><th>P&L (${cur || "devise"})</th></tr></thead>
        <tbody>
          ${rows.map(([magic, g]) => `
            <tr>
              <td>${U.esc(Store.magicName(magic))}</td>
              <td>${g.n}</td>
              <td>${U.fmtPct(g.wins / g.n * 100, 0)}</td>
              <td class="${U.cls(g.pl)}">${U.fmtMoney(g.pl, "", 2)}</td>
            </tr>`).join("")}
        </tbody>
      </table></div>`;
  },

  renderBtSummary() {
    const box = U.$("dash-bt-summary");
    const hint = U.$("dash-bt-hint");
    const strategies = Store.state.strategies;
    if (!strategies.length) {
      hint.textContent = "";
      box.innerHTML = `<p class="muted">Importe des backtests pour voir le résumé du portefeuille de référence.</p>`;
      return;
    }
    const risk = Store.state.settings.riskPct;
    hint.textContent = `risque ${U.fmtPct(risk, 2)} / trade`;
    const rows = strategies.map(st => {
      if (st.summaryOnly) {
        const sc = risk / 1;
        return { st, n: st.summary?.trades, net: st.summary?.netProfitPct !== null && st.summary?.netProfitPct !== undefined ? st.summary.netProfitPct * sc : null, dd: st.summary?.maxDDPct !== null && st.summary?.maxDDPct !== undefined ? st.summary.maxDDPct * sc : null, pf: st.summary?.profitFactor };
      }
      const s = Stats.compute(st.trades, risk);
      return { st, n: s?.n, net: s?.netPct, dd: s?.maxDDPct, pf: s?.pf };
    });
    box.innerHTML = `
      <div class="tbl-wrap"><table class="tbl">
        <thead><tr><th>Stratégie</th><th>Trades</th><th>Net %</th><th>Max DD</th><th>PF</th></tr></thead>
        <tbody>
          ${rows.map(r => `
            <tr>
              <td><span class="strat-color" style="background:${r.st.color}"></span>${U.esc(r.st.name)}${r.st.include && !r.st.summaryOnly ? "" : ` <span class="muted small">(hors portfolio)</span>`}</td>
              <td>${r.n ?? "—"}</td>
              <td class="${U.cls(r.net)}">${U.fmtPct(r.net, 1, true)}</td>
              <td>${U.fmtPct(r.dd, 1)}</td>
              <td>${r.pf === Infinity ? "∞" : U.fmtNum(r.pf, 2)}</td>
            </tr>`).join("")}
        </tbody>
      </table></div>`;
  }
};
