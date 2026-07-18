/* ============================================================
   views/live.js — compte réel MT5 (fichier JSON)
   ============================================================ */
"use strict";

const ViewLive = {
  _timer: null,

  bind() {
    U.$("live-file-input").addEventListener("change", async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const text = await U.readFileText(f);
        const data = Parsers.parseLiveJson(text);
        Store.setLive(data, f.name);
        U.toast(`✔ ${data.trades.length} trades chargés depuis ${U.esc(f.name)}`, "ok");
        App.refresh();
      } catch (err) {
        U.toast("✖ JSON invalide : " + U.esc(err.message), "err", 6000);
      }
      e.target.value = "";
    });

    U.$("live-url-btn").addEventListener("click", () => {
      const url = U.$("live-url-input").value.trim();
      if (!url) { U.toast("Renseigne l'URL du fichier JSON", "err"); return; }
      Store.state.settings.liveUrl = url;
      Store.save();
      ViewLive.fetchUrl(true);
    });

    U.$("live-autorefresh").addEventListener("change", (e) => {
      Store.state.settings.autoRefresh = e.target.checked;
      Store.save();
      ViewLive.setupTimer();
    });
    U.$("live-refresh-interval").addEventListener("change", (e) => {
      Store.state.settings.refreshSec = +e.target.value;
      Store.save();
      ViewLive.setupTimer();
    });

    U.$("live-demo-btn").addEventListener("click", () => {
      const data = Parsers.parseLiveJson(Parsers.demoLiveData(Store.state.settings.capital));
      Store.setLive(data, "démo");
      U.toast("Données de démonstration chargées — remplace-les par ton vrai JSON quand tu veux.", "ok", 5000);
      App.refresh();
    });

    U.$("live-filter-magic").addEventListener("change", () => ViewLive.renderTrades());
    U.$("btn-refresh-live").addEventListener("click", () => {
      if (Store.state.settings.liveUrl) ViewLive.fetchUrl(true);
      else U.toast("Aucune URL configurée — importe le fichier JSON manuellement.", "");
    });
  },

  async fetchUrl(manual = false) {
    const url = Store.state.settings.liveUrl;
    if (!url) return;
    try {
      const res = await fetch(url + (url.includes("?") ? "&" : "?") + "_ts=" + Date.now(), { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const text = await res.text();
      const data = Parsers.parseLiveJson(text);
      Store.setLive(data, url);
      if (manual) U.toast(`✔ Données actualisées (${data.trades.length} trades)`, "ok");
      App.refresh();
    } catch (err) {
      if (manual) {
        U.toast("✖ Récupération impossible : " + U.esc(err.message) +
          "<br><span class='small muted'>Le serveur doit autoriser le CORS — voir README (solution GitHub).</span>", "err", 8000);
      }
    }
  },

  setupTimer() {
    clearInterval(ViewLive._timer);
    ViewLive._timer = null;
    const s = Store.state.settings;
    if (s.autoRefresh && s.liveUrl) {
      ViewLive._timer = setInterval(() => ViewLive.fetchUrl(false), Math.max(15, s.refreshSec) * 1000);
    }
  },

  render() {
    const s = Store.state.settings;
    U.$("live-url-input").value = s.liveUrl || "";
    U.$("live-autorefresh").checked = !!s.autoRefresh;
    U.$("live-refresh-interval").value = String(s.refreshSec || 60);

    const live = Store.state.live;
    const empty = U.$("live-empty"), content = U.$("live-content");
    const info = U.$("live-source-info");

    if (!live) {
      empty.hidden = false; content.hidden = true;
      info.textContent = "";
      return;
    }
    empty.hidden = true; content.hidden = false;
    const acc = live.account;
    info.innerHTML = `Source : <strong>${U.esc(live.sourceName || "?")}</strong>` +
      ` · dernier export : ${U.fmtDateTime(live.updated)}` +
      (acc.number ? ` · compte ${U.esc(String(acc.number))}` : "") +
      (acc.broker ? ` · ${U.esc(acc.broker)}` : "");

    ViewLive.renderKpis();
    ViewLive.renderCharts();
    ViewLive.renderEaTable();
    ViewLive.renderOpenTable();
    ViewLive.renderMagicFilter();
    ViewLive.renderTrades();
  },

  _ctx() {
    const live = Store.state.live;
    const eq = Stats.liveEquitySeries(live.trades, live.account.balance);
    const rts = Stats.liveReturns(live.trades, live.account.balance);
    const stats = Stats.compute(rts, 1);
    return { live, eq, stats };
  },

  renderKpis() {
    const { live, eq, stats } = ViewLive._ctx();
    const cur = live.account.currency || "";
    const floating = live.account.equity - live.account.balance;
    const netPL = live.trades.reduce((a, t) => a + t.profit, 0);
    const netPct = eq.initialBalance > 0 ? netPL / eq.initialBalance * 100 : null;

    const kpis = [
      { label: "Balance", value: U.fmtMoney(live.account.balance, cur), accent: "#3987e5" },
      { label: "Equity", value: U.fmtMoney(live.account.equity, cur), accent: "#9085e9" },
      { label: "P&L flottant", value: U.fmtMoney(floating, cur), cls: U.cls(floating), accent: floating >= 0 ? "#199e70" : "#e66767" },
      { label: "P&L net fermé", value: `${U.fmtMoney(netPL, cur)} (${U.fmtPct(netPct, 2, true)})`, cls: U.cls(netPL), accent: netPL >= 0 ? "#199e70" : "#e66767" },
      { label: "Max drawdown", value: U.fmtPct(eq.maxDD), accent: "#c98500" },
      { label: "DD actuel", value: U.fmtPct(eq.curDD), accent: "#d95926" },
      { label: "Winrate", value: stats ? `${U.fmtPct(stats.winRate, 1)} (${stats.wins}/${stats.n})` : "—", accent: "#4caf50" },
      { label: "Profit factor", value: stats ? (stats.pf === Infinity ? "∞" : U.fmtNum(stats.pf, 2)) : "—", accent: "#d55181" }
    ];
    U.$("live-kpis").innerHTML = kpis.map(k => `
      <div class="kpi" style="--kpi-accent:${k.accent}">
        <div class="kpi-label">${k.label}</div>
        <div class="kpi-value ${k.cls || ""}">${k.value}</div>
      </div>`).join("");
  },

  renderCharts() {
    const { live, eq, stats } = ViewLive._ctx();
    const cur = live.account.currency || "";
    Charts.equity("live-equity-chart", [{
      label: "Balance", color: "#3987e5", fill: true,
      points: eq.points.map(p => ({ t: p.t, v: p.bal }))
    }], { yFmt: v => U.fmtMoney(v, cur, 0) });

    Charts.drawdown("live-dd-chart", eq.points.map(p => ({ t: p.t, v: p.dd })));

    // P&L mensuel en devise
    const monthly = new Map();
    for (const t of live.trades) {
      const k = U.monthKey(t.closeTime);
      monthly.set(k, (monthly.get(k) || 0) + t.profit);
    }
    Charts.monthlyBars("live-monthly-chart", monthly, { moneyMode: true, cur });
  },

  renderEaTable() {
    const { live } = ViewLive._ctx();
    const cur = live.account.currency || "";
    const groups = new Map();
    for (const t of live.trades) {
      const k = t.magic ?? "—";
      if (!groups.has(k)) groups.set(k, { n: 0, pl: 0, wins: 0, loss: 0, win: 0 });
      const g = groups.get(k);
      g.n++; g.pl += t.profit;
      if (t.profit > 0) { g.wins++; g.win += t.profit; } else g.loss += -t.profit;
    }
    const rows = [...groups.entries()].sort((a, b) => b[1].pl - a[1].pl);
    U.$("live-ea-table").innerHTML = `
      <div class="tbl-wrap"><table class="tbl">
        <thead><tr><th>EA / Set</th><th>Trades</th><th>Winrate</th><th>PF</th><th>P&L (${cur || "devise"})</th><th></th></tr></thead>
        <tbody>
          ${rows.map(([magic, g]) => `
            <tr>
              <td>${U.esc(Store.magicName(magic))} <span class="muted small">#${U.esc(String(magic))}</span></td>
              <td>${g.n}</td>
              <td>${U.fmtPct(g.wins / g.n * 100, 0)}</td>
              <td>${g.loss > 0 ? U.fmtNum(g.win / g.loss, 2) : "∞"}</td>
              <td class="${U.cls(g.pl)}">${U.fmtMoney(g.pl, "", 2)}</td>
              <td><span class="link small" data-magic="${U.esc(String(magic))}">renommer</span></td>
            </tr>`).join("")}
        </tbody>
      </table></div>`;
    U.$("live-ea-table").querySelectorAll("[data-magic]").forEach(el => {
      el.addEventListener("click", async () => {
        const magic = el.dataset.magic;
        const name = await U.prompt(`Nom de l'EA (magic ${magic})`, Store.state.settings.magicNames[magic] || "");
        if (name !== null) {
          if (name.trim()) Store.state.settings.magicNames[magic] = name.trim();
          else delete Store.state.settings.magicNames[magic];
          Store.save();
          App.refresh();
        }
      });
    });
  },

  renderOpenTable() {
    const { live } = ViewLive._ctx();
    const box = U.$("live-open-table");
    if (!live.openTrades || !live.openTrades.length) {
      box.innerHTML = `<p class="muted small">Aucune position ouverte au dernier export.</p>`;
      return;
    }
    box.innerHTML = `
      <div class="tbl-wrap"><table class="tbl">
        <thead><tr><th>Symbole</th><th>Sens</th><th>Lots</th><th>Ouvert le</th><th>Prix</th><th>SL</th><th>TP</th><th>P&L flottant</th><th>EA</th></tr></thead>
        <tbody>
          ${live.openTrades.map(t => `
            <tr>
              <td>${U.esc(t.symbol)}</td>
              <td>${t.type === "sell" ? "🔻 Sell" : "🔺 Buy"}</td>
              <td>${U.fmtNum(t.lots, 2)}</td>
              <td>${U.fmtDateTime(t.openTime)}</td>
              <td>${t.openPrice ?? "—"}</td>
              <td>${t.sl ?? "—"}</td>
              <td>${t.tp ?? "—"}</td>
              <td class="${U.cls(t.profit)}">${U.fmtMoney(t.profit, "", 2)}</td>
              <td class="muted">${U.esc(Store.magicName(t.magic))}</td>
            </tr>`).join("")}
        </tbody>
      </table></div>`;
  },

  renderMagicFilter() {
    const { live } = ViewLive._ctx();
    const sel = U.$("live-filter-magic");
    const current = sel.value;
    const magics = [...new Set(live.trades.map(t => t.magic ?? "—"))];
    sel.innerHTML = `<option value="">Tous les EA</option>` +
      magics.map(m => `<option value="${U.esc(String(m))}">${U.esc(Store.magicName(m))}</option>`).join("");
    if ([...sel.options].some(o => o.value === current)) sel.value = current;
  },

  renderTrades() {
    const { live } = ViewLive._ctx();
    const filter = U.$("live-filter-magic").value;
    let trades = live.trades.slice().sort((a, b) => b.closeTime - a.closeTime);
    if (filter !== "") trades = trades.filter(t => String(t.magic ?? "—") === filter);
    const shown = trades.slice(0, 200);
    U.$("live-trades-table").innerHTML = `
      <div class="tbl-wrap"><table class="tbl">
        <thead><tr><th>Fermé le</th><th>Symbole</th><th>Sens</th><th>Lots</th><th>P&L net</th><th>EA</th><th>Commentaire</th></tr></thead>
        <tbody>
          ${shown.map(t => `
            <tr>
              <td>${U.fmtDateTime(t.closeTime)}</td>
              <td>${U.esc(t.symbol)}</td>
              <td>${t.type === "sell" ? "Sell" : "Buy"}</td>
              <td>${U.fmtNum(t.lots, 2)}</td>
              <td class="${U.cls(t.profit)}">${U.fmtMoney(t.profit, "", 2)}</td>
              <td class="muted">${U.esc(Store.magicName(t.magic))}</td>
              <td class="muted small">${U.esc(t.comment || "")}</td>
            </tr>`).join("")}
        </tbody>
      </table></div>
      ${trades.length > 200 ? `<p class="muted small">Affichage des 200 derniers trades sur ${trades.length}.</p>` : ""}`;
  }
};
