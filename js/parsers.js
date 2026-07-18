/* ============================================================
   parsers.js — import des données
   ------------------------------------------------------------
   - Rapports HTML du Strategy Tester MT5 (EN/FR, UTF-16 géré)
   - Rapports HTML MT4 (tester & statement) — best effort
   - Trade list CSV exportée par QuantAnalyzer
   - Rapports PDF QuantAnalyzer (stats globales uniquement)
   - Fichier JSON du compte réel (EA DZ Json Reporter)

   Sortie commune (stratégie) :
   { name, source, initialDeposit, trades:[TradeNorm], summaryOnly, summary }

   TradeNorm :
   { id, symbol, type, lots, openTime, closeTime, openPrice,
     closePrice, profit (net), commission, swap, magic, comment,
     balanceAfter, r }
   ============================================================ */
"use strict";

const Parsers = {

  /* ================= HTML (MT4 / MT5) ================= */

  parseHtmlReport(text, fileName) {
    const doc = new DOMParser().parseFromString(text, "text/html");
    // 1) rapport MT5 (tester ou relevé) : table "Deals / Transactions" avec Direction
    let res = Parsers._parseMT5Deals(doc);
    if (!res) res = Parsers._parseMT4Statement(doc);
    if (!res) res = Parsers._parseMT4Tester(doc);
    if (!res) throw new Error("Structure du rapport non reconnue (MT4/MT5 attendu)");

    const title = (doc.querySelector("title")?.textContent || "").trim();
    const name = Parsers._guessName(doc, fileName);
    res.name = name || title || fileName;
    res.source = res.source || "HTML";
    return res;
  },

  _guessName(doc, fileName) {
    // Le rapport MT5 contient souvent "Expert: NomEA" dans le tableau de config
    const cells = doc.querySelectorAll("td, th");
    for (let i = 0; i < cells.length - 1; i++) {
      const k = cells[i].textContent.trim().toLowerCase();
      if (k === "expert:" || k === "expert advisor:" || k === "expert") {
        const v = cells[i + 1].textContent.trim();
        if (v) return v;
      }
    }
    return (fileName || "").replace(/\.(html?|htm)$/i, "");
  },

  // Cherche des paires "Label: valeur" dans les tableaux de synthèse
  _summaryMap(doc) {
    const map = {};
    const cells = doc.querySelectorAll("td");
    for (let i = 0; i < cells.length - 1; i++) {
      const k = cells[i].textContent.trim().replace(/\s+/g, " ");
      if (/:$/.test(k) && k.length < 60) {
        map[k.slice(0, -1).toLowerCase()] = cells[i + 1].textContent.trim();
      }
    }
    return map;
  },

  _headerIndex(cells, aliases) {
    for (let i = 0; i < cells.length; i++) {
      const t = cells[i].toLowerCase().trim();
      if (aliases.some(a => t === a)) return i;
    }
    return -1;
  },

  /* ---- MT5 : table des deals ---- */
  _parseMT5Deals(doc) {
    const rows = [...doc.querySelectorAll("tr")];
    let headIdx = -1, cols = null;

    for (let i = 0; i < rows.length; i++) {
      const cells = [...rows[i].querySelectorAll("td, th")].map(c => c.textContent.trim());
      if (cells.length < 8) continue;
      const dir = Parsers._headerIndex(cells, ["direction"]);
      const profit = Parsers._headerIndex(cells, ["profit", "profit/perte"]);
      const bal = Parsers._headerIndex(cells, ["balance", "solde"]);
      if (dir >= 0 && profit >= 0 && bal >= 0) {
        headIdx = i;
        cols = {
          time: Parsers._headerIndex(cells, ["time", "heure", "temps"]),
          deal: Parsers._headerIndex(cells, ["deal", "transaction"]),
          symbol: Parsers._headerIndex(cells, ["symbol", "symbole"]),
          type: Parsers._headerIndex(cells, ["type"]),
          dir,
          volume: Parsers._headerIndex(cells, ["volume"]),
          price: Parsers._headerIndex(cells, ["price", "prix"]),
          commission: Parsers._headerIndex(cells, ["commission"]),
          swap: Parsers._headerIndex(cells, ["swap"]),
          profit, bal,
          comment: Parsers._headerIndex(cells, ["comment", "commentaire"])
        };
        break;
      }
    }
    if (headIdx < 0) return null;

    const trades = [];
    let initialDeposit = null;
    let prevBalance = null;
    const openBySymbol = new Map();   // approximation du temps d'entrée

    for (let i = headIdx + 1; i < rows.length; i++) {
      const tds = [...rows[i].querySelectorAll("td")].map(c => c.textContent.trim());
      if (tds.length < 6) continue;
      const type = (tds[cols.type] || "").toLowerCase();
      const dirV = (tds[cols.dir] || "").toLowerCase();
      const time = U.parseTime(tds[cols.time]);
      const balance = U.parseNum(tds[cols.bal]);

      if (type === "balance" || type === "solde") {
        if (initialDeposit === null && isFinite(balance)) initialDeposit = balance;
        if (isFinite(balance)) prevBalance = balance;
        continue;
      }
      if (!time) continue;

      const symbol = tds[cols.symbol] || "";
      if (dirV === "in" || dirV === "entrée" || dirV === "entree") {
        openBySymbol.set(symbol, time);
        continue;
      }
      const isOut = dirV.includes("out") || dirV.includes("sort");
      if (!isOut) continue;

      const commission = U.parseNum(tds[cols.commission]) || 0;
      const swap = U.parseNum(tds[cols.swap]) || 0;
      const rawProfit = U.parseNum(tds[cols.profit]);
      if (!isFinite(rawProfit)) continue;
      const net = rawProfit + commission + swap;
      const balAfter = isFinite(balance) ? balance : (prevBalance !== null ? prevBalance + net : null);
      const balBefore = balAfter !== null ? balAfter - net : null;
      if (balAfter !== null) prevBalance = balAfter;

      trades.push({
        id: tds[cols.deal] || String(trades.length + 1),
        symbol,
        type: type.includes("sell") || type.includes("vente") ? "sell" : "buy",
        lots: U.parseNum(tds[cols.volume]) || null,
        openTime: openBySymbol.get(symbol) || time,
        closeTime: time,
        openPrice: null,
        closePrice: U.parseNum(tds[cols.price]) || null,
        profit: net,
        commission, swap,
        comment: cols.comment >= 0 ? tds[cols.comment] : "",
        balanceAfter: balAfter,
        r: (balBefore && balBefore > 0) ? net / balBefore : null
      });
      openBySymbol.delete(symbol);
    }

    if (!trades.length) return null;
    Parsers._fillMissingR(trades, initialDeposit);
    return { trades, initialDeposit, source: "MT5 HTML", summaryOnly: false };
  },

  /* ---- MT4 statement (relevé de compte) ---- */
  _parseMT4Statement(doc) {
    const rows = [...doc.querySelectorAll("tr")];
    let headIdx = -1, cols = null;
    for (let i = 0; i < rows.length; i++) {
      const cells = [...rows[i].querySelectorAll("td, th")].map(c => c.textContent.trim());
      if (cells.length < 10) continue;
      const ticket = Parsers._headerIndex(cells, ["ticket"]);
      const closeT = Parsers._headerIndex(cells, ["close time", "heure de fermeture"]);
      const profit = Parsers._headerIndex(cells, ["profit"]);
      if (ticket >= 0 && closeT >= 0 && profit >= 0) {
        headIdx = i;
        cols = {
          ticket,
          openTime: Parsers._headerIndex(cells, ["open time", "heure d'ouverture"]),
          type: Parsers._headerIndex(cells, ["type"]),
          lots: Parsers._headerIndex(cells, ["size", "lots", "volume"]),
          symbol: Parsers._headerIndex(cells, ["item", "symbol", "symbole"]),
          closeTime: closeT,
          commission: Parsers._headerIndex(cells, ["commission"]),
          swap: Parsers._headerIndex(cells, ["swap"]),
          profit
        };
        break;
      }
    }
    if (headIdx < 0) return null;

    const trades = [];
    for (let i = headIdx + 1; i < rows.length; i++) {
      const tds = [...rows[i].querySelectorAll("td")].map(c => c.textContent.trim());
      if (tds.length < 10) continue;
      const type = (tds[cols.type] || "").toLowerCase();
      if (type !== "buy" && type !== "sell") continue;
      const closeTime = U.parseTime(tds[cols.closeTime]);
      const rawProfit = U.parseNum(tds[cols.profit]);
      if (!closeTime || !isFinite(rawProfit)) continue;
      const commission = U.parseNum(tds[cols.commission]) || 0;
      const swap = U.parseNum(tds[cols.swap]) || 0;
      trades.push({
        id: tds[cols.ticket],
        symbol: tds[cols.symbol] || "",
        type,
        lots: U.parseNum(tds[cols.lots]) || null,
        openTime: U.parseTime(tds[cols.openTime]) || closeTime,
        closeTime,
        openPrice: null, closePrice: null,
        profit: rawProfit + commission + swap,
        commission, swap,
        comment: "", balanceAfter: null, r: null
      });
    }
    if (!trades.length) return null;
    Parsers._fillMissingR(trades, null);
    return { trades, initialDeposit: null, source: "MT4 statement", summaryOnly: false };
  },

  /* ---- MT4 tester report ---- */
  _parseMT4Tester(doc) {
    const rows = [...doc.querySelectorAll("tr")];
    let headIdx = -1, cols = null;
    for (let i = 0; i < rows.length; i++) {
      const cells = [...rows[i].querySelectorAll("td, th")].map(c => c.textContent.trim());
      if (cells.length < 8) continue;
      const time = Parsers._headerIndex(cells, ["time", "heure"]);
      const profit = Parsers._headerIndex(cells, ["profit"]);
      const bal = Parsers._headerIndex(cells, ["balance", "solde"]);
      const order = Parsers._headerIndex(cells, ["order", "ordre"]);
      if (time >= 0 && profit >= 0 && bal >= 0 && order >= 0) {
        headIdx = i;
        cols = {
          time,
          type: Parsers._headerIndex(cells, ["type"]),
          order,
          lots: Parsers._headerIndex(cells, ["size", "lots"]),
          price: Parsers._headerIndex(cells, ["price", "prix"]),
          profit, bal
        };
        break;
      }
    }
    if (headIdx < 0) return null;

    const trades = [];
    let initialDeposit = null;
    for (let i = headIdx + 1; i < rows.length; i++) {
      const tds = [...rows[i].querySelectorAll("td")].map(c => c.textContent.trim());
      if (tds.length < 6) continue;
      const profit = U.parseNum(tds[cols.profit]);
      const balance = U.parseNum(tds[cols.bal]);
      const time = U.parseTime(tds[cols.time]);
      if (!time || !isFinite(profit) || !isFinite(balance)) continue;
      trades.push({
        id: tds[cols.order] || String(trades.length + 1),
        symbol: "",
        type: (tds[cols.type] || "").toLowerCase().includes("sell") ? "sell" : "buy",
        lots: U.parseNum(tds[cols.lots]) || null,
        openTime: time, closeTime: time,
        openPrice: null, closePrice: U.parseNum(tds[cols.price]) || null,
        profit, commission: 0, swap: 0,
        comment: "", balanceAfter: balance,
        r: (balance - profit) > 0 ? profit / (balance - profit) : null
      });
      if (initialDeposit === null) initialDeposit = balance - profit;
    }
    if (!trades.length) return null;
    return { trades, initialDeposit, source: "MT4 tester", summaryOnly: false };
  },

  // r manquants : balance courante reconstituée depuis le dépôt initial
  _fillMissingR(trades, initialDeposit) {
    const missing = trades.filter(t => !isFinite(t.r) || t.r === null);
    if (!missing.length) return;
    let bal = initialDeposit;
    if (!isFinite(bal) || !bal) {
      // à défaut : dépôt = 100 000 (le r reste proportionnel, donc cohérent
      // pour un backtest à risque fixe en %)
      bal = 100000;
    }
    trades.slice().sort((a, b) => a.closeTime - b.closeTime).forEach(t => {
      if (!isFinite(t.r) || t.r === null) t.r = bal > 0 ? t.profit / bal : 0;
      bal += t.profit;
    });
  },

  /* ================= CSV (QuantAnalyzer) ================= */

  parseCsv(text, fileName) {
    const lines = text.split(/\r?\n/).filter(l => l.trim() !== "");
    if (lines.length < 2) throw new Error("CSV vide");
    const delim = (lines[0].split(";").length > lines[0].split(",").length) ? ";" : ",";
    const parseLine = (l) => {
      // gestion basique des guillemets
      const out = []; let cur = "", inQ = false;
      for (const ch of l) {
        if (ch === '"') inQ = !inQ;
        else if (ch === delim && !inQ) { out.push(cur); cur = ""; }
        else cur += ch;
      }
      out.push(cur);
      return out.map(s => s.trim());
    };
    const header = parseLine(lines[0]).map(h => h.toLowerCase());
    const idx = (aliases) => header.findIndex(h => aliases.some(a => h === a || h.startsWith(a)));

    const cols = {
      openTime: idx(["open time", "opentime", "open date", "time open", "date open", "entry time"]),
      closeTime: idx(["close time", "closetime", "close date", "time close", "date close", "exit time"]),
      symbol: idx(["symbol", "symbole", "instrument", "item"]),
      type: idx(["action", "type", "direction", "side"]),
      lots: idx(["size", "lots", "volume", "quantity"]),
      openPrice: idx(["open price", "openprice", "entry price"]),
      closePrice: idx(["close price", "closeprice", "exit price"]),
      profit: idx(["p/l", "pl", "profit/loss", "profit", "net profit", "pnl"]),
      profitPct: idx(["p/l %", "pl %", "profit %", "% p/l", "gain %"]),
      balance: idx(["balance", "account balance", "cumulative p/l", "equity"]),
      magic: idx(["magic", "magicnumber", "magic number"]),
      comment: idx(["comment", "commentaire", "note"])
    };
    if (cols.closeTime < 0 || cols.profit < 0) {
      throw new Error("Colonnes 'Close time' / 'P/L' introuvables dans le CSV");
    }

    const trades = [];
    for (let i = 1; i < lines.length; i++) {
      const c = parseLine(lines[i]);
      if (c.length < 3) continue;
      const closeTime = U.parseTime(c[cols.closeTime]);
      const profit = U.parseNum(c[cols.profit]);
      if (!closeTime || !isFinite(profit)) continue;
      const pct = cols.profitPct >= 0 ? U.parseNum(c[cols.profitPct]) : NaN;
      const balAfter = cols.balance >= 0 ? U.parseNum(c[cols.balance]) : NaN;
      trades.push({
        id: String(i),
        symbol: cols.symbol >= 0 ? c[cols.symbol] : "",
        type: cols.type >= 0 && /sell|short|vente/i.test(c[cols.type]) ? "sell" : "buy",
        lots: cols.lots >= 0 ? U.parseNum(c[cols.lots]) || null : null,
        openTime: cols.openTime >= 0 ? (U.parseTime(c[cols.openTime]) || closeTime) : closeTime,
        closeTime,
        openPrice: cols.openPrice >= 0 ? U.parseNum(c[cols.openPrice]) || null : null,
        closePrice: cols.closePrice >= 0 ? U.parseNum(c[cols.closePrice]) || null : null,
        profit, commission: 0, swap: 0,
        magic: cols.magic >= 0 ? U.parseNum(c[cols.magic]) || null : null,
        comment: cols.comment >= 0 ? c[cols.comment] : "",
        balanceAfter: isFinite(balAfter) ? balAfter : null,
        r: isFinite(pct) ? pct / 100 :
           (isFinite(balAfter) && (balAfter - profit) > 0 ? profit / (balAfter - profit) : null)
      });
    }
    if (!trades.length) throw new Error("Aucun trade exploitable dans le CSV");
    Parsers._fillMissingR(trades, null);
    return {
      name: (fileName || "CSV").replace(/\.csv$/i, ""),
      trades, initialDeposit: null,
      source: "QuantAnalyzer CSV", summaryOnly: false
    };
  },

  /* ================= PDF (QuantAnalyzer) ================= */

  async parsePdf(file) {
    if (typeof pdfjsLib === "undefined") {
      throw new Error("pdf.js non chargé (connexion internet requise au premier chargement)");
    }
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    const buf = await U.readFileBuffer(file);
    const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
    let text = "";
    const maxPages = Math.min(pdf.numPages, 30);
    for (let p = 1; p <= maxPages; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      text += tc.items.map(it => it.str).join(" ") + "\n";
    }

    const grab = (patterns) => {
      for (const re of patterns) {
        const m = text.match(re);
        if (m) {
          const n = U.parseNum(m[1]);
          if (isFinite(n)) return n;
        }
      }
      return null;
    };
    const num = "([-+]?[\\d\\s.,]+)";
    const summary = {
      netProfit: grab([new RegExp("Net\\s*Profit\\s*[:\\s]" + num, "i")]),
      netProfitPct: grab([new RegExp("Net\\s*Profit\\s*%\\s*[:\\s]" + num, "i"),
                          new RegExp("Return\\s*[:\\s]" + num + "\\s*%", "i")]),
      annualPct: grab([new RegExp("Annual\\s*%?\\s*Return\\s*[:\\s]" + num, "i"),
                       new RegExp("CAGR\\s*[:\\s]" + num, "i")]),
      maxDDPct: grab([new RegExp("Max(?:imal|imum)?\\s*(?:DD|Drawdown)\\s*%\\s*[:\\s]" + num, "i"),
                      new RegExp("Drawdown\\s*[:\\s]" + num + "\\s*%", "i"),
                      new RegExp("Max(?:imal|imum)?\\s*(?:DD|Drawdown)\\s*[:\\s]" + num + "\\s*%", "i")]),
      profitFactor: grab([new RegExp("Profit\\s*[Ff]actor\\s*[:\\s]" + num)]),
      sharpe: grab([new RegExp("Sharpe(?:\\s*Ratio)?\\s*[:\\s]" + num, "i")]),
      trades: grab([new RegExp("(?:#|Number)\\s*of\\s*[Tt]rades\\s*[:\\s]" + num, "i"),
                    new RegExp("Trades\\s*[:\\s]" + num, "i")]),
      winRate: grab([new RegExp("Win(?:ning)?\\s*(?:%|Percentage|Rate)\\s*[:\\s]" + num, "i")]),
      retDD: grab([new RegExp("Ret(?:urn)?\\s*/\\s*DD(?:\\s*[Rr]atio)?\\s*[:\\s]" + num, "i")])
    };

    const found = Object.values(summary).some(v => v !== null);
    if (!found) throw new Error("Impossible d'extraire des statistiques de ce PDF");

    return {
      name: file.name.replace(/\.pdf$/i, ""),
      trades: [],
      initialDeposit: null,
      source: "QuantAnalyzer PDF",
      summaryOnly: true,
      summary
    };
  },

  /* ================= JSON live (compte réel MT5) ================= */

  parseLiveJson(input) {
    let obj = input;
    if (typeof input === "string") {
      // retire un éventuel BOM
      obj = JSON.parse(input.replace(/^﻿/, ""));
    }
    if (Array.isArray(obj)) obj = { trades: obj };
    if (!obj || typeof obj !== "object") throw new Error("JSON invalide");

    const account = Parsers._normAccount(obj.account || obj.Account || obj.info || obj);
    const rawTrades = obj.trades || obj.Trades || obj.history || obj.deals || obj.closed_trades || [];
    const rawOpen = obj.open_trades || obj.openTrades || obj.positions || obj.open || [];
    if (!Array.isArray(rawTrades)) throw new Error("Champ 'trades' manquant ou invalide");

    const trades = rawTrades.map(Parsers._normTrade).filter(t => t && t.closeTime);
    trades.sort((a, b) => a.closeTime - b.closeTime);
    const openTrades = (Array.isArray(rawOpen) ? rawOpen : []).map(Parsers._normTrade).filter(Boolean);

    const updated = U.parseTime(obj.updated || obj.timestamp || obj.time || obj.last_update) || Date.now();

    // si la balance n'est pas fournie, reconstruction depuis les trades
    if (!isFinite(account.balance)) {
      account.balance = trades.reduce((a, t) => a + t.profit, 0);
    }
    if (!isFinite(account.equity)) {
      const floating = openTrades.reduce((a, t) => a + (t.profit ?? 0), 0);
      account.equity = account.balance + floating;
    }
    return { account, trades, openTrades, updated };
  },

  _normAccount(a) {
    if (!a || typeof a !== "object") a = {};
    const pick = (...keys) => {
      for (const k of keys) if (a[k] !== undefined && a[k] !== null) return a[k];
      return undefined;
    };
    return {
      number: pick("number", "login", "account", "account_number"),
      name: pick("name", "account_name", "holder") || "",
      broker: pick("broker", "company", "server") || "",
      currency: pick("currency", "cur") || "",
      balance: U.parseNum(pick("balance", "Balance")),
      equity: U.parseNum(pick("equity", "Equity")),
      margin: U.parseNum(pick("margin")),
      floating: U.parseNum(pick("profit", "floating", "floating_pl"))
    };
  },

  _normTrade(t) {
    if (!t || typeof t !== "object") return null;
    const pick = (...keys) => {
      for (const k of keys) {
        if (t[k] !== undefined && t[k] !== null) return t[k];
        // variante casse différente
        const found = Object.keys(t).find(x => x.toLowerCase() === k.toLowerCase());
        if (found && t[found] !== undefined && t[found] !== null) return t[found];
      }
      return undefined;
    };
    let type = pick("type", "action", "side", "direction");
    if (typeof type === "number") type = type === 1 ? "sell" : "buy";
    else type = /sell|short|1/i.test(String(type)) ? "sell" : "buy";

    const rawProfit = U.parseNum(pick("profit", "pl", "pnl", "profit_loss"));
    const commission = U.parseNum(pick("commission", "comm")) || 0;
    const swap = U.parseNum(pick("swap", "storage")) || 0;
    const closeTime = U.parseTime(pick("close_time", "closetime", "time_close", "close", "time_done"));
    const openTime = U.parseTime(pick("open_time", "opentime", "time_open", "open", "time_setup"));

    return {
      id: String(pick("ticket", "id", "deal", "position", "order") ?? ""),
      symbol: String(pick("symbol", "instrument", "pair") ?? ""),
      type,
      lots: U.parseNum(pick("lots", "volume", "size")) || null,
      openTime: openTime || closeTime || null,
      closeTime: closeTime || null,
      openPrice: U.parseNum(pick("open_price", "priceopen", "price_open", "entry")) || null,
      closePrice: U.parseNum(pick("close_price", "priceclose", "price_close", "exit", "price_current")) || null,
      sl: U.parseNum(pick("sl", "stop_loss", "stoploss")) || null,
      tp: U.parseNum(pick("tp", "take_profit", "takeprofit")) || null,
      profit: (isFinite(rawProfit) ? rawProfit : 0) + commission + swap,
      commission, swap,
      magic: (() => { const m = U.parseNum(pick("magic", "magic_number", "magicnumber")); return isFinite(m) ? m : null; })(),
      comment: String(pick("comment", "note") ?? "")
    };
  },

  /* ---------- données de démonstration (bouton démo) ---------- */
  demoLiveData(capital = 100000) {
    const symbols = ["EURUSD", "XAUUSD", "GBPUSD", "USDJPY"];
    const magics = [10101, 20202, 30303];
    const start = Date.now() - 9 * 86400000;
    const trades = [];
    let bal = capital;
    let t = start;
    let id = 1000;
    // ~2 trades / jour ouvré, winrate ~62 %, R moyen ≈ +0.25
    while (t < Date.now() - 3600000) {
      const d = new Date(t);
      if (d.getDay() !== 0 && d.getDay() !== 6) {
        const nTr = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < nTr; i++) {
          const win = Math.random() < 0.62;
          const risk = bal * 0.01;
          const profit = win ? risk * (0.8 + Math.random() * 1.6) : -risk * (0.55 + Math.random() * 0.65);
          const closeT = t + 3600000 * (2 + Math.random() * 8);
          trades.push({
            ticket: id++,
            symbol: symbols[Math.floor(Math.random() * symbols.length)],
            type: Math.random() < 0.5 ? "buy" : "sell",
            lots: +(0.1 + Math.random() * 0.4).toFixed(2),
            open_time: Math.floor(t / 1000),
            close_time: Math.floor(closeT / 1000),
            open_price: 1.1, close_price: 1.1,
            commission: -2, swap: 0,
            profit: +profit.toFixed(2),
            magic: magics[Math.floor(Math.random() * magics.length)],
            comment: "demo"
          });
          bal += profit - 2;
        }
      }
      t += 86400000;
    }
    return {
      account: {
        number: 999999, name: "Compte démo", currency: "EUR",
        balance: +bal.toFixed(2), equity: +bal.toFixed(2)
      },
      updated: Math.floor(Date.now() / 1000),
      open_trades: [],
      trades
    };
  }
};
