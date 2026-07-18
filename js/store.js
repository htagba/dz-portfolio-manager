/* ============================================================
   store.js — état global + persistance localStorage
   ============================================================ */
"use strict";

const Store = {
  KEY: "dzpm_v1",

  state: {
    settings: {
      capital: 100000,          // capital de référence (Darwinex Zero ≈ 100k virtuels)
      riskPct: 1,               // risque par trade sélectionné (les backtests sont à 1 %)
      startDate: null,          // date de départ du suivi réel (ISO yyyy-mm-dd)
      dz: {
        maxDD: 10,              // perte max autorisée en %
        target: 3,              // objectif de rendement mensuel en %
        fee: 38                 // abonnement mensuel Darwinex Zero
      },
      liveUrl: "",
      autoRefresh: false,
      refreshSec: 60,
      magicNames: {}            // { "10101": "Mon EA Gold" }
    },
    strategies: [],             // backtests importés
    live: null                  // { account, trades, openTrades, updated, sourceName }
  },

  load() {
    try {
      const raw = localStorage.getItem(Store.KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      // fusion douce pour garder les nouveaux champs par défaut
      if (data.settings) {
        Store.state.settings = {
          ...Store.state.settings, ...data.settings,
          dz: { ...Store.state.settings.dz, ...(data.settings.dz || {}) }
        };
      }
      if (Array.isArray(data.strategies)) Store.state.strategies = data.strategies;
      if (data.live) Store.state.live = data.live;
    } catch (e) {
      console.error("Chargement localStorage impossible :", e);
    }
  },

  save: null,   // défini plus bas (debounce)

  _saveNow() {
    try {
      localStorage.setItem(Store.KEY, JSON.stringify(Store.state));
      Store._updateStorageInfo();
    } catch (e) {
      U.toast("⚠ Sauvegarde impossible : stockage plein. Supprime des backtests ou exporte une sauvegarde.", "err", 6000);
    }
  },

  _updateStorageInfo() {
    const el = U.$("storage-info");
    if (!el) return;
    try {
      const bytes = (localStorage.getItem(Store.KEY) || "").length * 2;
      el.textContent = `Stockage : ${(bytes / 1024 / 1024).toFixed(2)} Mo / ~5 Mo`;
    } catch (e) { /* ignore */ }
  },

  /* ---------- stratégies ---------- */
  addStrategy(parsed) {
    const st = {
      id: U.uid(),
      name: parsed.name || "Sans nom",
      color: U.stratColor(Store.state.strategies.length),
      source: parsed.source,
      include: !parsed.summaryOnly,
      summaryOnly: !!parsed.summaryOnly,
      initialDeposit: parsed.initialDeposit ?? null,
      importedAt: Date.now(),
      trades: parsed.trades || [],
      summary: parsed.summary || null
    };
    Store.state.strategies.push(st);
    Store.save();
    return st;
  },

  removeStrategy(id) {
    Store.state.strategies = Store.state.strategies.filter(s => s.id !== id);
    Store.save();
  },

  getStrategy(id) {
    return Store.state.strategies.find(s => s.id === id) || null;
  },

  includedStrategies() {
    return Store.state.strategies.filter(s => s.include && !s.summaryOnly && s.trades.length);
  },

  /* ---------- live ---------- */
  setLive(data, sourceName) {
    Store.state.live = { ...data, sourceName, loadedAt: Date.now() };
    Store.save();
  },

  magicName(magic) {
    if (magic === null || magic === undefined) return "—";
    return Store.state.settings.magicNames[String(magic)] || ("Magic " + magic);
  },

  /* ---------- sauvegarde / restauration ---------- */
  exportBackup() {
    U.download(
      "dz-portfolio-backup-" + new Date().toISOString().slice(0, 10) + ".json",
      JSON.stringify(Store.state, null, 1)
    );
  },

  importBackup(text) {
    const data = JSON.parse(text);
    if (!data || typeof data !== "object" || (!data.settings && !data.strategies)) {
      throw new Error("Ce fichier n'est pas une sauvegarde de l'application");
    }
    localStorage.setItem(Store.KEY, JSON.stringify(data));
    location.reload();   // load() refusionne les défauts au démarrage
  },

  reset() {
    localStorage.removeItem(Store.KEY);
    location.reload();
  }
};

Store.save = U.debounce(Store._saveNow, 400);
