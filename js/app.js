/* ============================================================
   app.js — navigation, cycle de vie, liaison globale
   ============================================================ */
"use strict";

const App = {
  currentView: "dashboard",

  VIEWS: {
    dashboard: { title: "Dashboard", obj: () => ViewDashboard },
    live: { title: "Compte Réel — MT5", obj: () => ViewLive },
    backtests: { title: "Backtests", obj: () => ViewBacktests },
    portfolio: { title: "Portfolio combiné", obj: () => ViewPortfolio },
    compare: { title: "Réel vs Backtest", obj: () => ViewCompare },
    settings: { title: "Paramètres", obj: () => ViewSettings }
  },

  init() {
    Charts.init();
    Store.load();
    Store._updateStorageInfo();

    // navigation
    document.querySelectorAll(".nav-item").forEach(btn => {
      btn.addEventListener("click", () => {
        App.show(btn.dataset.view);
        U.$("sidebar").classList.remove("open");
      });
    });
    U.$("burger").addEventListener("click", () => U.$("sidebar").classList.toggle("open"));

    // slider de risque global
    U.$("global-risk-slider").addEventListener("input", e => {
      Store.state.settings.riskPct = +e.target.value;
      U.$("global-risk-value").textContent = U.fmtPct(+e.target.value, 2);
    });
    U.$("global-risk-slider").addEventListener("change", () => {
      Store.save();
      App.refresh();
    });

    // liaisons des vues
    ViewLive.bind();
    ViewBacktests.bind();
    ViewPortfolio.bind();
    ViewSettings.bind();

    App.syncRiskUI();
    App.refresh();
    ViewLive.setupTimer();

    // premier fetch auto si URL configurée
    if (Store.state.settings.liveUrl && Store.state.settings.autoRefresh) {
      ViewLive.fetchUrl(false);
    }
  },

  show(view) {
    if (!App.VIEWS[view]) return;
    App.currentView = view;
    document.querySelectorAll(".nav-item").forEach(b =>
      b.classList.toggle("active", b.dataset.view === view));
    document.querySelectorAll(".view").forEach(v =>
      v.classList.toggle("active", v.id === "view-" + view));
    U.$("view-title").textContent = App.VIEWS[view].title;
    App.renderCurrent();
  },

  renderCurrent() {
    const v = App.VIEWS[App.currentView];
    if (v) v.obj().render();
  },

  /* re-rend la vue active + les éléments transverses */
  refresh() {
    App.updateBadges();
    App.updateLiveStatus();
    App.renderCurrent();
  },

  syncRiskUI() {
    const r = Store.state.settings.riskPct;
    U.$("global-risk-slider").value = r;
    U.$("global-risk-value").textContent = U.fmtPct(r, 2);
  },

  updateBadges() {
    const btBadge = U.$("nav-bt-badge");
    const n = Store.state.strategies.length;
    btBadge.hidden = n === 0;
    btBadge.textContent = n;

    const liveBadge = U.$("nav-live-badge");
    const live = Store.state.live;
    liveBadge.hidden = !live;
    if (live) liveBadge.textContent = live.trades.length;
  },

  updateLiveStatus() {
    const live = Store.state.live;
    const dot = U.$("live-status").querySelector(".live-dot");
    const txt = U.$("live-status-text");
    if (!live) {
      dot.classList.add("off");
      txt.textContent = "Live non connecté";
      return;
    }
    const ageMin = (Date.now() - live.updated) / 60000;
    if (ageMin < 30) {
      dot.classList.remove("off");
      txt.textContent = "Live · à jour " + (ageMin < 1 ? "à l'instant" : `il y a ${Math.round(ageMin)} min`);
    } else {
      dot.classList.add("off");
      txt.textContent = "Live · dernier export " + U.fmtDateTime(live.updated);
    }
  }
};

document.addEventListener("DOMContentLoaded", App.init);
