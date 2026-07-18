/* ============================================================
   views/backtests.js — import & analyse des backtests
   ============================================================ */
"use strict";

const ViewBacktests = {
  selectedId: null,

  bind() {
    const dz = U.$("bt-dropzone");
    const input = U.$("bt-file-input");
    dz.addEventListener("click", () => input.click());
    dz.addEventListener("dragover", e => { e.preventDefault(); dz.classList.add("drag"); });
    dz.addEventListener("dragleave", () => dz.classList.remove("drag"));
    dz.addEventListener("drop", e => {
      e.preventDefault(); dz.classList.remove("drag");
      ViewBacktests.importFiles([...e.dataTransfer.files]);
    });
    input.addEventListener("change", e => {
      ViewBacktests.importFiles([...e.target.files]);
      e.target.value = "";
    });

    U.$("bt-detail-rename").addEventListener("click", async () => {
      const st = Store.getStrategy(ViewBacktests.selectedId);
      if (!st) return;
      const name = await U.prompt("Renommer la stratégie", st.name);
      if (name && name.trim()) { st.name = name.trim(); Store.save(); App.refresh(); }
    });

    U.$("bt-detail-delete").addEventListener("click", async () => {
      const st = Store.getStrategy(ViewBacktests.selectedId);
      if (!st) return;
      if (await U.confirm("Supprimer la stratégie", `Supprimer « ${U.esc(st.name)} » et ses ${st.trades.length} trades ?`)) {
        Store.removeStrategy(st.id);
        ViewBacktests.selectedId = null;
        App.refresh();
      }
    });
  },

  async importFiles(files) {
    const log = U.$("bt-import-log");
    log.innerHTML = "";
    const addLog = (msg, ok) => {
      const div = document.createElement("div");
      div.className = "log-line " + (ok ? "ok" : "err");
      div.innerHTML = msg;
      log.appendChild(div);
    };
    let added = 0;
    for (const f of files.slice(0, 30)) {
      try {
        let parsed;
        const ext = f.name.toLowerCase().split(".").pop();
        if (ext === "html" || ext === "htm") {
          const text = await U.readFileText(f);
          parsed = Parsers.parseHtmlReport(text, f.name);
        } else if (ext === "csv") {
          const text = await U.readFileText(f);
          parsed = Parsers.parseCsv(text, f.name);
        } else if (ext === "pdf") {
          parsed = await Parsers.parsePdf(f);
        } else {
          throw new Error("Extension non gérée");
        }
        const st = Store.addStrategy(parsed);
        added++;
        addLog(`✔ <strong>${U.esc(st.name)}</strong> — ${st.summaryOnly
          ? "stats globales extraites du PDF (pas de liste de trades : exclu du portfolio combiné)"
          : st.trades.length + " trades (" + U.esc(st.source) + ")"}`, true);
      } catch (err) {
        addLog(`✖ ${U.esc(f.name)} : ${U.esc(err.message)}`, false);
      }
    }
    if (added) App.refresh();
  },

  render() {
    const strategies = Store.state.strategies;
    U.$("bt-empty").hidden = strategies.length > 0;
    U.$("bt-content").hidden = strategies.length === 0;
    if (!strategies.length) { Charts.destroy("bt-detail-eq"); return; }

    U.$("bt-count").textContent = strategies.length;
    ViewBacktests.renderList();
    ViewBacktests.renderDetail();
  },

  renderList() {
    const risk = Store.state.settings.riskPct;
    const rows = Store.state.strategies.map(st => {
      let s = null, rb = null;
      if (!st.summaryOnly) {
        s = Stats.compute(st.trades, risk);
        rb = Stats.robustness(s);
      }
      return { st, s, rb };
    });
    U.$("bt-list").innerHTML = `
      <div class="tbl-wrap"><table class="tbl">
        <thead><tr>
          <th></th><th>Stratégie</th><th>Source</th><th>Trades</th><th>Période</th>
          <th>Net %</th><th>Max DD</th><th>PF</th><th>Winrate</th><th>Esp. (R)</th><th>Score</th>
        </tr></thead>
        <tbody>
          ${rows.map(({ st, s, rb }) => `
            <tr class="clickable ${st.id === ViewBacktests.selectedId ? "selected" : ""}" data-id="${st.id}">
              <td><input type="checkbox" data-include="${st.id}" ${st.include ? "checked" : ""} ${st.summaryOnly ? "disabled title='PDF sans liste de trades'" : ""}></td>
              <td><span class="strat-color" style="background:${st.color}"></span>${U.esc(st.name)}</td>
              <td class="muted small">${U.esc(st.source)}</td>
              <td>${st.summaryOnly ? (st.summary?.trades ?? "—") : st.trades.length}</td>
              <td class="muted small">${s ? U.fmtDate(s.firstDate) + " → " + U.fmtDate(s.lastDate) : "—"}</td>
              <td class="${U.cls(s ? s.netPct : st.summary?.netProfitPct)}">${s ? U.fmtPct(s.netPct, 1, true) : U.fmtPct(st.summary?.netProfitPct !== null && st.summary?.netProfitPct !== undefined ? st.summary.netProfitPct * risk : null, 1, true)}</td>
              <td>${s ? U.fmtPct(s.maxDDPct, 1) : U.fmtPct(st.summary?.maxDDPct !== null && st.summary?.maxDDPct !== undefined ? st.summary.maxDDPct * risk : null, 1)}</td>
              <td>${s ? (s.pf === Infinity ? "∞" : U.fmtNum(s.pf, 2)) : U.fmtNum(st.summary?.profitFactor, 2)}</td>
              <td>${s ? U.fmtPct(s.winRate, 1) : U.fmtPct(st.summary?.winRate, 1)}</td>
              <td>${s ? U.fmtNum(s.expectancyR, 2) : "—"}</td>
              <td>${rb ? `<span class="badge ${rb.badge}">${rb.score}</span>` : `<span class="muted small">PDF</span>`}</td>
            </tr>`).join("")}
        </tbody>
      </table></div>`;

    U.$("bt-list").querySelectorAll("tr.clickable").forEach(tr => {
      tr.addEventListener("click", (e) => {
        if (e.target.matches("input[type=checkbox]")) return;
        ViewBacktests.selectedId = tr.dataset.id;
        ViewBacktests.render();
        U.$("bt-detail-card").scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
    U.$("bt-list").querySelectorAll("[data-include]").forEach(cb => {
      cb.addEventListener("change", () => {
        const st = Store.getStrategy(cb.dataset.include);
        if (st) { st.include = cb.checked; Store.save(); App.refresh(); }
      });
    });
  },

  renderDetail() {
    const card = U.$("bt-detail-card");
    const st = Store.getStrategy(ViewBacktests.selectedId);
    if (!st) { card.hidden = true; return; }
    card.hidden = false;
    U.$("bt-detail-title").innerHTML =
      `<span class="strat-color" style="background:${st.color}"></span>${U.esc(st.name)} <span class="muted small">· ${U.esc(st.source)}</span>`;

    const body = U.$("bt-detail-body");
    const risk = Store.state.settings.riskPct;

    if (st.summaryOnly) {
      const sm = st.summary || {};
      const sc = risk / 1;
      body.innerHTML = `
        <div class="alert info"><span class="ico">ℹ️</span><span>Rapport PDF : seules les statistiques globales ont été extraites.
        Les valeurs en % sont mises à l'échelle linéairement pour un risque de ${U.fmtPct(risk, 2)} (approximation).
        Pour l'analyse complète (équity, Monte Carlo, corrélations), exporte la <strong>trade list en CSV</strong> depuis QuantAnalyzer.</span></div>
        <div class="stat-list">
          <div><span class="k">Net profit</span><span class="v">${U.fmtMoney(sm.netProfit, "", 0)}</span></div>
          <div><span class="k">Net profit %</span><span class="v">${U.fmtPct(sm.netProfitPct !== null && sm.netProfitPct !== undefined ? sm.netProfitPct * sc : null, 1, true)}</span></div>
          <div><span class="k">Rendement annuel</span><span class="v">${U.fmtPct(sm.annualPct !== null && sm.annualPct !== undefined ? sm.annualPct * sc : null, 1, true)}</span></div>
          <div><span class="k">Max drawdown</span><span class="v">${U.fmtPct(sm.maxDDPct !== null && sm.maxDDPct !== undefined ? sm.maxDDPct * sc : null, 1)}</span></div>
          <div><span class="k">Profit factor</span><span class="v">${U.fmtNum(sm.profitFactor, 2)}</span></div>
          <div><span class="k">Sharpe</span><span class="v">${U.fmtNum(sm.sharpe, 2)}</span></div>
          <div><span class="k">Trades</span><span class="v">${sm.trades ?? "—"}</span></div>
          <div><span class="k">Winrate</span><span class="v">${U.fmtPct(sm.winRate, 1)}</span></div>
          <div><span class="k">Return / DD</span><span class="v">${U.fmtNum(sm.retDD, 2)}</span></div>
        </div>`;
      return;
    }

    const s = Stats.compute(st.trades, risk);
    const rb = Stats.robustness(s);
    if (!s) { body.innerHTML = "<p class='muted'>Aucun trade exploitable.</p>"; return; }

    const ringColor = rb.badge === "robust" ? "#35c95b" : rb.badge === "ok" ? "#3987e5" : rb.badge === "fragile" ? "#fab219" : "#ff7b72";
    const circ = 2 * Math.PI * 36;

    body.innerHTML = `
      <div class="detail-grid">
        <div>
          <div class="score-ring-wrap" style="margin-bottom:14px">
            <div class="score-ring">
              <svg width="86" height="86" viewBox="0 0 86 86">
                <circle cx="43" cy="43" r="36" fill="none" stroke="#232834" stroke-width="8"/>
                <circle cx="43" cy="43" r="36" fill="none" stroke="${ringColor}" stroke-width="8"
                  stroke-linecap="round" stroke-dasharray="${(rb.score / 100 * circ).toFixed(1)} ${circ.toFixed(1)}"/>
              </svg>
              <div class="num">${rb.score}</div>
            </div>
            <div>
              <span class="badge ${rb.badge}">${rb.verdict}</span>
              <p class="muted small" style="margin-top:6px">Score de robustesse (taille d'échantillon, espérance, recovery, régularité).</p>
            </div>
          </div>
          ${rb.notes.length ? `<div class="alert warn"><span class="ico">⚠️</span><span>${rb.notes.map(n => U.esc(n)).join("<br>")}</span></div>` : ""}
          <div class="stat-list">
            <div><span class="k">Trades</span><span class="v">${s.n}</span></div>
            <div><span class="k">Période</span><span class="v">${U.fmtDate(s.firstDate)} → ${U.fmtDate(s.lastDate)}</span></div>
            <div><span class="k">Net % <span class="muted">(risque ${U.fmtPct(risk, 2)})</span></span><span class="v ${U.cls(s.netPct)}">${U.fmtPct(s.netPct, 1, true)}</span></div>
            <div><span class="k">CAGR</span><span class="v">${U.fmtPct(s.cagr, 1, true)}</span></div>
            <div><span class="k">Max drawdown</span><span class="v">${U.fmtPct(s.maxDDPct, 2)}</span></div>
            <div><span class="k">Stagnation max</span><span class="v">${s.stagnationDays} j</span></div>
            <div><span class="k">Profit factor</span><span class="v">${s.pf === Infinity ? "∞" : U.fmtNum(s.pf, 2)}</span></div>
            <div><span class="k">Winrate</span><span class="v">${U.fmtPct(s.winRate, 1)}</span></div>
            <div><span class="k">Espérance / trade</span><span class="v ${U.cls(s.expectancyPct)}">${U.fmtPct(s.expectancyPct, 3, true)} (${U.fmtNum(s.expectancyR, 2)} R)</span></div>
            <div><span class="k">Gain moyen / perte moyenne</span><span class="v">${U.fmtPct(s.avgWinPct, 2)} / ${U.fmtPct(s.avgLossPct, 2)}</span></div>
            <div><span class="k">Sharpe (mensuel ann.)</span><span class="v">${U.fmtNum(s.sharpe, 2)}</span></div>
            <div><span class="k">Recovery factor</span><span class="v">${U.fmtNum(s.recovery, 2)}</span></div>
            <div><span class="k">Pertes consécutives max</span><span class="v">${s.maxConsecLoss}</span></div>
            <div><span class="k">Trades / mois</span><span class="v">${U.fmtNum(s.tradesPerMonth, 1)}</span></div>
            <div><span class="k">Meilleur mois</span><span class="v pos">${U.fmtPct(s.bestMonth, 2, true)}</span></div>
            <div><span class="k">Pire mois</span><span class="v neg">${U.fmtPct(s.worstMonth, 2, true)}</span></div>
          </div>
        </div>
        <div>
          <div class="chart-box"><canvas id="bt-detail-eq"></canvas></div>
          <div class="chart-box" style="height:170px;margin-top:14px"><canvas id="bt-detail-dd"></canvas></div>
        </div>
      </div>
      <div class="grid grid-2" style="margin-top:16px">
        <div>
          <h4 class="muted" style="margin-bottom:8px;font-size:13px">RENDEMENTS MENSUELS</h4>
          <div class="scroll-x">${ViewBacktests.monthlyHeatmap(s.monthlyPct)}</div>
        </div>
        <div>
          <h4 class="muted" style="margin-bottom:8px;font-size:13px">INSIGHTS — JOUR DE SEMAINE & SYMBOLE</h4>
          ${ViewBacktests.insightsTable(s)}
        </div>
      </div>`;

    Charts.equity("bt-detail-eq", [{
      label: "Équity (base 100)",
      color: st.color, fill: true,
      points: s.equity.map(p => ({ t: p.t, v: p.eq * 100 }))
    }], { yFmt: v => U.fmtNum(v, 0) });
    Charts.drawdown("bt-detail-dd", s.equity.map(p => ({ t: p.t, v: p.dd * 100 })));
  },

  monthlyHeatmap(monthlyPct) {
    const byYear = new Map();
    for (const [k, v] of monthlyPct) {
      const [y, m] = k.split("-");
      if (!byYear.has(y)) byYear.set(y, new Array(12).fill(null));
      byYear.get(y)[+m - 1] = v;
    }
    const years = [...byYear.keys()].sort();
    const monthNames = ["Jan", "Fév", "Mar", "Avr", "Mai", "Juin", "Juil", "Août", "Sep", "Oct", "Nov", "Déc"];
    return `<table class="heat">
      <thead><tr><th></th>${monthNames.map(m => `<th>${m}</th>`).join("")}<th>Année</th></tr></thead>
      <tbody>${years.map(y => {
        const vals = byYear.get(y);
        const yearRet = (vals.reduce((a, v) => a * (1 + (v ?? 0) / 100), 1) - 1) * 100;
        return `<tr><th>${y}</th>${vals.map(v =>
          `<td style="background:${Charts.heatColor(v)}">${v === null ? "" : U.fmtNum(v, 1)}</td>`).join("")}
          <td class="tot ${U.cls(yearRet)}" style="background:${Charts.heatColor(yearRet, 20)}">${U.fmtNum(yearRet, 1)}</td></tr>`;
      }).join("")}</tbody>
    </table>`;
  },

  insightsTable(s) {
    const dayNames = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
    const dayRows = s.byDay
      .map((d, i) => ({ name: dayNames[i], ...d }))
      .filter(d => d.n > 0)
      .map(d => `<tr><td>${d.name}</td><td>${d.n}</td><td>${U.fmtPct(d.wins / d.n * 100, 0)}</td>
        <td class="${U.cls(d.ret)}">${U.fmtPct(d.ret * 100, 2, true)}</td></tr>`).join("");
    const symRows = [...s.bySymbol.entries()]
      .sort((a, b) => b[1].ret - a[1].ret)
      .map(([sym, d]) => `<tr><td>${U.esc(sym)}</td><td>${d.n}</td><td>${U.fmtPct(d.wins / d.n * 100, 0)}</td>
        <td class="${U.cls(d.ret)}">${U.fmtPct(d.ret * 100, 2, true)}</td></tr>`).join("");
    return `
      <div class="tbl-wrap"><table class="tbl">
        <thead><tr><th>Jour</th><th>Trades</th><th>WR</th><th>Cumul %</th></tr></thead>
        <tbody>${dayRows}</tbody>
      </table></div>
      ${symRows ? `<div class="tbl-wrap" style="margin-top:10px"><table class="tbl">
        <thead><tr><th>Symbole</th><th>Trades</th><th>WR</th><th>Cumul %</th></tr></thead>
        <tbody>${symRows}</tbody>
      </table></div>` : ""}`;
  }
};
