/* ============================================================
   views/settings.js — paramètres & données
   ============================================================ */
"use strict";

const ViewSettings = {

  JSON_DOC: `{
  "account": {
    "number": 12345678,
    "name": "Darwinex Zero",
    "currency": "EUR",
    "balance": 100250.40,
    "equity": 100310.15
  },
  "updated": "2026.07.18 14:30:00",
  "open_trades": [
    { "ticket": 1012, "symbol": "XAUUSD", "type": "buy", "lots": 0.10,
      "open_time": "2026.07.18 09:15:00", "open_price": 2431.5,
      "sl": 2420.0, "tp": 2455.0, "profit": 35.20, "magic": 10101 }
  ],
  "trades": [
    { "ticket": 1001, "symbol": "EURUSD", "type": "sell", "lots": 0.25,
      "open_time": "2026.07.16 10:00:00", "close_time": "2026.07.16 16:40:00",
      "open_price": 1.0850, "close_price": 1.0820,
      "commission": -1.75, "swap": 0, "profit": 75.00,
      "magic": 20202, "comment": "MonEA-set3" }
  ]
}`,

  bind() {
    const s = () => Store.state.settings;

    U.$("set-capital").addEventListener("change", e => {
      const v = U.parseNum(e.target.value);
      if (isFinite(v) && v > 0) { s().capital = v; Store.save(); App.refresh(); }
    });
    U.$("set-risk").addEventListener("change", e => {
      const v = U.parseNum(e.target.value);
      if (isFinite(v) && v > 0 && v <= 10) { s().riskPct = v; Store.save(); App.syncRiskUI(); App.refresh(); }
    });
    U.$("set-start-date").addEventListener("change", e => {
      s().startDate = e.target.value || null; Store.save(); App.refresh();
    });
    U.$("set-dz-maxdd").addEventListener("change", e => {
      const v = U.parseNum(e.target.value);
      if (isFinite(v) && v > 0) { s().dz.maxDD = v; Store.save(); App.refresh(); }
    });
    U.$("set-dz-target").addEventListener("change", e => {
      const v = U.parseNum(e.target.value);
      if (isFinite(v) && v >= 0) { s().dz.target = v; Store.save(); App.refresh(); }
    });
    U.$("set-dz-fee").addEventListener("change", e => {
      const v = U.parseNum(e.target.value);
      if (isFinite(v) && v >= 0) { s().dz.fee = v; Store.save(); App.refresh(); }
    });

    U.$("set-export").addEventListener("click", () => Store.exportBackup());

    U.$("set-import").addEventListener("change", async e => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const text = await U.readFileText(f);
        Store.importBackup(text);
      } catch (err) {
        U.toast("✖ Restauration impossible : " + U.esc(err.message), "err", 6000);
      }
      e.target.value = "";
    });

    U.$("set-reset").addEventListener("click", async () => {
      if (await U.confirm("Tout réinitialiser",
        "Supprime définitivement tous les backtests, les données live et les paramètres stockés dans ce navigateur. Pense à exporter une sauvegarde avant.")) {
        Store.reset();
      }
    });
  },

  render() {
    const s = Store.state.settings;
    U.$("set-capital").value = s.capital;
    U.$("set-risk").value = s.riskPct;
    U.$("set-start-date").value = s.startDate || "";
    U.$("set-dz-maxdd").value = s.dz.maxDD;
    U.$("set-dz-target").value = s.dz.target;
    U.$("set-dz-fee").value = s.dz.fee;
    U.$("json-doc").textContent = ViewSettings.JSON_DOC;
  }
};
