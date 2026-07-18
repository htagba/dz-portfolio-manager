/* ============================================================
   stats.js — moteur de calcul
   ------------------------------------------------------------
   Modèle : chaque trade porte `r` = rendement fractionnaire du
   trade par rapport à la balance au moment du trade, tel que
   mesuré dans le backtest de référence (risque 1% par trade).

   Pour un risque choisi k%, le rendement du trade devient
   r × (k / 1) et l'équity se compose de façon multiplicative :
   eq ← eq × (1 + r × mult).
   ============================================================ */
"use strict";

const Stats = {

  /* Multiplicateur de risque : les backtests de référence sont à 1 % */
  riskMult(riskPct) { return (riskPct || 1) / 1; },

  /* ------------------------------------------------------------
     Statistiques complètes sur une liste de trades normalisés
     trades : [{ closeTime, r, profit, symbol, ... }] triés ou non
     ------------------------------------------------------------ */
  compute(trades, riskPct = 1) {
    const mult = Stats.riskMult(riskPct);
    const list = (trades || []).filter(t => isFinite(t.r) && t.closeTime)
      .slice().sort((a, b) => a.closeTime - b.closeTime);
    if (!list.length) return null;

    let eq = 1, peak = 1, maxDD = 0, ddStart = null, maxDDDur = 0, lastPeakT = list[0].closeTime;
    let grossWin = 0, grossLoss = 0, wins = 0, losses = 0;
    let sumWin = 0, sumLoss = 0;
    let consecLoss = 0, maxConsecLoss = 0, consecWin = 0, maxConsecWin = 0;
    let stagnation = 0;
    const equity = [];      // {t, eq, dd}
    const returns = [];     // rendements par trade (échelle risque choisie)
    const monthly = new Map();   // "YYYY-MM" → eq relative du mois
    const byDay = new Array(7).fill(0).map(() => ({ n: 0, ret: 0, wins: 0 }));
    const bySymbol = new Map();

    for (const t of list) {
      const ret = t.r * mult;
      returns.push(ret);
      eq *= (1 + ret);
      if (eq > peak) {
        peak = eq;
        const dur = U.daysBetween(lastPeakT, t.closeTime);
        if (dur > stagnation) stagnation = dur;
        lastPeakT = t.closeTime;
      }
      const dd = (peak - eq) / peak;
      if (dd > maxDD) { maxDD = dd; }
      const durNow = U.daysBetween(lastPeakT, t.closeTime);
      if (dd > 0 && durNow > maxDDDur) maxDDDur = durNow;
      equity.push({ t: t.closeTime, eq, dd });

      if (ret > 0) {
        wins++; grossWin += ret; sumWin += ret;
        consecWin++; consecLoss = 0;
        if (consecWin > maxConsecWin) maxConsecWin = consecWin;
      } else if (ret < 0) {
        losses++; grossLoss += -ret; sumLoss += -ret;
        consecLoss++; consecWin = 0;
        if (consecLoss > maxConsecLoss) maxConsecLoss = consecLoss;
      }

      const mk = U.monthKey(t.closeTime);
      monthly.set(mk, (monthly.get(mk) ?? 1) * (1 + ret));

      const day = new Date(t.closeTime).getDay();
      byDay[day].n++; byDay[day].ret += ret; if (ret > 0) byDay[day].wins++;

      const sym = t.symbol || "?";
      if (!bySymbol.has(sym)) bySymbol.set(sym, { n: 0, ret: 0, wins: 0 });
      const bs = bySymbol.get(sym);
      bs.n++; bs.ret += ret; if (ret > 0) bs.wins++;
    }

    // stagnation finale (depuis le dernier sommet jusqu'au dernier trade)
    const tailStag = U.daysBetween(lastPeakT, list[list.length - 1].closeTime);
    if (tailStag > stagnation) stagnation = tailStag;

    const n = list.length;
    const firstDate = list[0].closeTime, lastDate = list[n - 1].closeTime;
    const years = Math.max(U.daysBetween(firstDate, lastDate) / 365.25, 1 / 365.25);
    const netPct = (eq - 1) * 100;
    const cagr = years >= 0.75 ? (Math.pow(eq, 1 / years) - 1) * 100 : null;

    // rendements mensuels en %
    const monthlyPct = new Map();
    for (const [k, v] of monthly) monthlyPct.set(k, (v - 1) * 100);
    const monthVals = [...monthlyPct.values()];

    // Sharpe / Sortino annualisés sur les rendements mensuels
    let sharpe = null, sortino = null;
    if (monthVals.length >= 4) {
      const mean = monthVals.reduce((a, b) => a + b, 0) / monthVals.length;
      const varr = monthVals.reduce((a, b) => a + (b - mean) ** 2, 0) / (monthVals.length - 1);
      const sd = Math.sqrt(varr);
      if (sd > 0) sharpe = (mean / sd) * Math.sqrt(12);
      const downs = monthVals.filter(v => v < 0);
      if (downs.length) {
        const dvar = downs.reduce((a, b) => a + b * b, 0) / downs.length;
        const dsd = Math.sqrt(dvar);
        if (dsd > 0) sortino = (mean / dsd) * Math.sqrt(12);
      }
    }

    const pf = grossLoss > 0 ? grossWin / grossLoss : (grossWin > 0 ? Infinity : 0);
    const expectancyPct = returns.reduce((a, b) => a + b, 0) / n * 100;
    // Expectancy en R : rendement moyen exprimé en unités de risque (k%)
    const riskUnit = 0.01 * mult;
    const expectancyR = expectancyPct / 100 / riskUnit;

    return {
      n, wins, losses,
      winRate: n ? wins / n * 100 : 0,
      netPct, cagr,
      maxDDPct: maxDD * 100,
      maxDDDurDays: Math.round(maxDDDur),
      stagnationDays: Math.round(stagnation),
      pf,
      expectancyPct, expectancyR,
      avgWinPct: wins ? sumWin / wins * 100 : 0,
      avgLossPct: losses ? sumLoss / losses * 100 : 0,
      payoff: (losses && sumLoss > 0 && wins) ? (sumWin / wins) / (sumLoss / losses) : null,
      sharpe, sortino,
      recovery: maxDD > 0 ? netPct / (maxDD * 100) : null,
      maxConsecLoss, maxConsecWin,
      firstDate, lastDate,
      tradesPerMonth: n / Math.max(years * 12, 1 / 30),
      monthlyPct,
      bestMonth: monthVals.length ? Math.max(...monthVals) : null,
      worstMonth: monthVals.length ? Math.min(...monthVals) : null,
      equity, returns,
      byDay, bySymbol,
      finalEq: eq
    };
  },

  /* ------------------------------------------------------------
     Score de robustesse simplifié (0–100) + verdict.
     Volontairement conservateur : signale les backtests « trop
     beaux pour être vrais » (winrate extrême, PF extrême).
     ------------------------------------------------------------ */
  robustness(s) {
    if (!s) return null;
    let score = 0;
    const notes = [];

    // taille d'échantillon (0–25)
    if (s.n >= 800) score += 25;
    else if (s.n >= 400) score += 20;
    else if (s.n >= 200) score += 15;
    else if (s.n >= 100) score += 9;
    else { score += 4; notes.push(`Échantillon faible (${s.n} trades) : résultats peu significatifs.`); }

    // rentabilité (0–25)
    if (s.expectancyR > 0.05 && s.pf > 1.1) {
      score += Math.min(25, Math.round(10 + s.expectancyR * 40));
    } else notes.push("Espérance de gain faible ou négative.");

    // drawdown & recovery (0–25)
    if (s.recovery !== null) {
      if (s.recovery >= 8) score += 25;
      else if (s.recovery >= 4) score += 19;
      else if (s.recovery >= 2) score += 13;
      else if (s.recovery >= 1) score += 7;
      else notes.push("Recovery factor < 1 : le gain ne couvre pas le drawdown.");
    }

    // régularité (0–25)
    const negM = [...s.monthlyPct.values()].filter(v => v < 0).length;
    const totM = s.monthlyPct.size;
    if (totM >= 6) {
      const posShare = (totM - negM) / totM;
      score += Math.round(posShare * 20);
      if (s.stagnationDays <= 120) score += 5;
      else notes.push(`Stagnation longue : ${s.stagnationDays} jours sans nouveau sommet.`);
    } else score += 10;

    // signaux suspects → plafonnement
    let verdict, badge;
    const suspicious = (s.winRate > 95 && s.n > 100) || (s.pf > 10 && s.n > 100);
    if (suspicious) {
      score = Math.min(score, 35);
      notes.push("⚠ Winrate ou profit factor extrême : vérifier martingale / grid / sur-optimisation.");
    }
    score = Math.max(0, Math.min(100, score));

    if (suspicious) { verdict = "SUSPECT"; badge = "suspect"; }
    else if (score >= 75) { verdict = "ROBUSTE"; badge = "robust"; }
    else if (score >= 55) { verdict = "CORRECT"; badge = "ok"; }
    else if (score >= 35) { verdict = "FRAGILE"; badge = "fragile"; }
    else { verdict = "FAIBLE"; badge = "suspect"; }

    return { score, verdict, badge, notes };
  },

  /* ------------------------------------------------------------
     Fusion de plusieurs stratégies en un portefeuille :
     tous les trades sont rejoués chronologiquement sur une
     équity commune.
     ------------------------------------------------------------ */
  mergeTrades(strategies) {
    const all = [];
    for (const st of strategies) {
      if (!st.trades || !st.trades.length) continue;
      for (const t of st.trades) {
        if (isFinite(t.r) && t.closeTime) all.push({ ...t, stratId: st.id, stratName: st.name });
      }
    }
    all.sort((a, b) => a.closeTime - b.closeTime);
    return all;
  },

  /* ------------------------------------------------------------
     Corrélation de Pearson entre stratégies (retours mensuels)
     ------------------------------------------------------------ */
  correlationMatrix(strategies, riskPct) {
    const stats = strategies.map(st => ({
      st,
      monthly: (Stats.compute(st.trades, riskPct) || { monthlyPct: new Map() }).monthlyPct
    }));
    const nn = stats.length;
    const matrix = [];
    for (let i = 0; i < nn; i++) {
      matrix[i] = [];
      for (let j = 0; j < nn; j++) {
        if (i === j) { matrix[i][j] = 1; continue; }
        matrix[i][j] = Stats._pearsonMaps(stats[i].monthly, stats[j].monthly);
      }
    }
    return { names: stats.map(x => x.st.name), colors: stats.map(x => x.st.color), matrix };
  },

  _pearsonMaps(mapA, mapB) {
    const xs = [], ys = [];
    for (const [k, v] of mapA) {
      if (mapB.has(k)) { xs.push(v); ys.push(mapB.get(k)); }
    }
    const n = xs.length;
    if (n < 3) return null;
    const mx = xs.reduce((a, b) => a + b, 0) / n;
    const my = ys.reduce((a, b) => a + b, 0) / n;
    let num = 0, dx = 0, dy = 0;
    for (let i = 0; i < n; i++) {
      num += (xs[i] - mx) * (ys[i] - my);
      dx += (xs[i] - mx) ** 2;
      dy += (ys[i] - my) ** 2;
    }
    const den = Math.sqrt(dx * dy);
    return den > 0 ? num / den : null;
  },

  /* ------------------------------------------------------------
     Monte Carlo : permutation de l'ordre des trades.
     rs        : rendements par trade (déjà au risque choisi)
     nSims     : nombre de tirages
     nCheckpts : points de la courbe conservés par tirage
     Retour    : { finals[], maxDDs[], paths (percentiles) }
     ------------------------------------------------------------ */
  monteCarlo(rs, nSims = 1000, nCheckpts = 60) {
    const n = rs.length;
    if (!n) return null;
    const step = Math.max(1, Math.floor(n / nCheckpts));
    const cpIdx = [];
    for (let i = step - 1; i < n; i += step) cpIdx.push(i);
    if (cpIdx[cpIdx.length - 1] !== n - 1) cpIdx.push(n - 1);

    const finals = new Float64Array(nSims);
    const maxDDs = new Float64Array(nSims);
    const cpValues = cpIdx.map(() => new Float64Array(nSims));
    const work = rs.slice();

    for (let s = 0; s < nSims; s++) {
      U.shuffleInPlace(work);
      let eq = 1, peak = 1, mdd = 0, cp = 0;
      for (let i = 0; i < n; i++) {
        eq *= (1 + work[i]);
        if (eq > peak) peak = eq;
        const dd = (peak - eq) / peak;
        if (dd > mdd) mdd = dd;
        if (cp < cpIdx.length && i === cpIdx[cp]) { cpValues[cp][s] = eq; cp++; }
      }
      finals[s] = (eq - 1) * 100;
      maxDDs[s] = mdd * 100;
    }

    const sf = Array.from(finals).sort((a, b) => a - b);
    const sd = Array.from(maxDDs).sort((a, b) => a - b);
    const pct = p => U.percentile(sf, p);
    const pctDD = p => U.percentile(sd, p);

    // chemins par percentile pour le graphique en cône
    const pLevels = [0.05, 0.25, 0.5, 0.75, 0.95];
    const paths = pLevels.map(p => ({
      p,
      values: cpValues.map(arr => {
        const sorted = Array.from(arr).sort((a, b) => a - b);
        return (U.percentile(sorted, p) - 1) * 100;
      })
    }));

    return {
      nSims, nTrades: n,
      checkpoints: cpIdx.map(i => i + 1),  // numéro de trade (1-based)
      final: { p5: pct(0.05), p25: pct(0.25), p50: pct(0.5), p75: pct(0.75), p95: pct(0.95) },
      maxDD: { p50: pctDD(0.5), p75: pctDD(0.75), p95: pctDD(0.95), p99: pctDD(0.99), max: sd[sd.length - 1] },
      probDDAbove: (limit) => Array.from(maxDDs).filter(d => d >= limit).length / nSims * 100,
      probLoss: sf.filter(v => v < 0).length / nSims * 100,
      paths
    };
  },

  /* ------------------------------------------------------------
     Équity/DD journalière du compte réel à partir des trades
     et de la balance actuelle (reconstruction rétrograde).
     ------------------------------------------------------------ */
  liveEquitySeries(trades, currentBalance) {
    const list = (trades || []).filter(t => t.closeTime)
      .slice().sort((a, b) => a.closeTime - b.closeTime);
    if (!list.length) return { points: [], initialBalance: currentBalance };
    const totalPL = list.reduce((a, t) => a + (t.profit ?? 0), 0);
    let bal = currentBalance - totalPL;   // balance de départ
    const initialBalance = bal;
    const points = [{ t: list[0].closeTime - 1, bal }];
    for (const t of list) {
      bal += (t.profit ?? 0);
      points.push({ t: t.closeTime, bal });
    }
    // drawdown
    let peak = -Infinity, maxDD = 0, curDD = 0;
    for (const p of points) {
      if (p.bal > peak) peak = p.bal;
      p.dd = peak > 0 ? (peak - p.bal) / peak * 100 : 0;
      if (p.dd > maxDD) maxDD = p.dd;
    }
    curDD = points[points.length - 1].dd;
    return { points, initialBalance, maxDD, curDD };
  },

  /* Convertit les trades live en rendements fractionnaires (r réels) */
  liveReturns(trades, currentBalance) {
    const list = (trades || []).filter(t => t.closeTime)
      .slice().sort((a, b) => a.closeTime - b.closeTime);
    const totalPL = list.reduce((a, t) => a + (t.profit ?? 0), 0);
    let bal = currentBalance - totalPL;
    const out = [];
    for (const t of list) {
      if (bal > 0) out.push({ ...t, r: (t.profit ?? 0) / bal });
      bal += (t.profit ?? 0);
    }
    return out;
  }
};
