/* ============================================================
   charts.js — habillage Chart.js + fabriques de graphiques
   ============================================================ */
"use strict";

const Charts = {
  _registry: new Map(),   // canvasId → Chart

  init() {
    if (typeof Chart === "undefined") return;
    const c = Chart.defaults;
    c.color = "#8a8f9c";
    c.borderColor = "#262b35";
    c.font.family = '"Inter", system-ui, sans-serif';
    c.font.size = 11.5;
    c.plugins.legend.labels.boxWidth = 12;
    c.plugins.legend.labels.boxHeight = 12;
    c.plugins.tooltip.backgroundColor = "#232834";
    c.plugins.tooltip.borderColor = "rgba(255,255,255,0.14)";
    c.plugins.tooltip.borderWidth = 1;
    c.plugins.tooltip.titleColor = "#f2f4f8";
    c.plugins.tooltip.bodyColor = "#c3c7d1";
    c.plugins.tooltip.padding = 10;
    c.plugins.tooltip.cornerRadius = 8;
    c.animation.duration = 400;
  },

  render(canvasId, config) {
    const cv = U.$(canvasId);
    if (!cv || typeof Chart === "undefined") return null;
    const prev = Charts._registry.get(canvasId);
    if (prev) prev.destroy();
    const chart = new Chart(cv.getContext("2d"), config);
    Charts._registry.set(canvasId, chart);
    return chart;
  },

  destroy(canvasId) {
    const prev = Charts._registry.get(canvasId);
    if (prev) { prev.destroy(); Charts._registry.delete(canvasId); }
  },

  /* labels de dates espacés automatiquement */
  _dateTicks(nLabels) {
    return {
      maxTicksLimit: 8,
      maxRotation: 0,
      autoSkip: true
    };
  },

  gradient(ctx, colorTop, colorBottom) {
    const g = ctx.createLinearGradient(0, 0, 0, ctx.canvas.height || 300);
    g.addColorStop(0, colorTop);
    g.addColorStop(1, colorBottom);
    return g;
  },

  /* ---------- courbe d'équity (une ou plusieurs séries) ----------
     series : [{ label, color, points:[{t, v}] , fill }]
     yFmt : fonction de format de l'axe Y                          */
  equity(canvasId, series, { yLabel = "", yFmt = v => U.fmtNum(v, 0), showLegend = null } = {}) {
    const cv = U.$(canvasId);
    if (!cv) return;
    const datasets = series.map((s, i) => ({
      label: s.label,
      data: s.points.map(p => ({ x: p.t, y: p.v })),
      borderColor: s.color,
      backgroundColor: s.fill
        ? Charts.gradient(cv.getContext("2d"), s.color + "44", s.color + "00")
        : "transparent",
      fill: !!s.fill,
      borderWidth: s.width || 2,
      borderDash: s.dash || undefined,
      pointRadius: s.points.length > 80 ? 0 : 2.5,
      pointHoverRadius: 4,
      tension: 0.15
    }));
    return Charts.render(canvasId, {
      type: "line",
      data: { datasets },
      options: {
        responsive: true, maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: showLegend ?? series.length > 1 },
          tooltip: {
            callbacks: {
              title: items => items.length ? U.fmtDateTime(items[0].parsed.x) : "",
              label: item => ` ${item.dataset.label} : ${yFmt(item.parsed.y)}`
            }
          }
        },
        scales: {
          x: {
            type: "linear",
            ticks: {
              maxTicksLimit: 7, maxRotation: 0,
              callback: v => U.fmtDate(v)
            },
            grid: { color: "#1d222c" }
          },
          y: {
            title: yLabel ? { display: true, text: yLabel } : undefined,
            ticks: { callback: v => yFmt(v) },
            grid: { color: "#1d222c" }
          }
        }
      }
    });
  },

  /* ---------- aire de drawdown (valeurs négatives) ---------- */
  drawdown(canvasId, points, color = "#e66767") {
    const cv = U.$(canvasId);
    if (!cv) return;
    return Charts.render(canvasId, {
      type: "line",
      data: {
        datasets: [{
          label: "Drawdown",
          data: points.map(p => ({ x: p.t, y: -Math.abs(p.v) })),
          borderColor: color,
          backgroundColor: Charts.gradient(cv.getContext("2d"), color + "10", color + "55"),
          fill: "origin",
          borderWidth: 1.5,
          pointRadius: 0,
          tension: 0.1
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              title: items => items.length ? U.fmtDateTime(items[0].parsed.x) : "",
              label: item => ` DD : ${U.fmtPct(Math.abs(item.parsed.y))}`
            }
          }
        },
        scales: {
          x: {
            type: "linear",
            ticks: { maxTicksLimit: 7, maxRotation: 0, callback: v => U.fmtDate(v) },
            grid: { color: "#1d222c" }
          },
          y: {
            max: 0,
            ticks: { callback: v => U.fmtPct(Math.abs(v), 1) },
            grid: { color: "#1d222c" }
          }
        }
      }
    });
  },

  /* ---------- barres mensuelles ---------- */
  monthlyBars(canvasId, monthlyPct, { moneyMode = false, cur = "" } = {}) {
    const keys = [...monthlyPct.keys()].sort();
    const vals = keys.map(k => monthlyPct.get(k));
    const fmt = moneyMode ? (v => U.fmtMoney(v, cur, 0)) : (v => U.fmtPct(v, 2, true));
    return Charts.render(canvasId, {
      type: "bar",
      data: {
        labels: keys,
        datasets: [{
          data: vals,
          backgroundColor: vals.map(v => v >= 0 ? "rgba(53,201,91,0.65)" : "rgba(255,123,114,0.65)"),
          borderColor: vals.map(v => v >= 0 ? "#35c95b" : "#ff7b72"),
          borderWidth: 1,
          borderRadius: 4
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: item => " " + fmt(item.parsed.y) } }
        },
        scales: {
          x: { grid: { display: false } },
          y: { ticks: { callback: v => fmt(v) }, grid: { color: "#1d222c" } }
        }
      }
    });
  },

  /* ---------- cône Monte Carlo ----------
     mc : résultat de Stats.monteCarlo ; overlay : {label, xs, ys, color} */
  mcFan(canvasId, mc, overlay = null, xLabel = "Trades") {
    const colors = { 0.05: "#e66767", 0.25: "#c98500", 0.5: "#3987e5", 0.75: "#c98500", 0.95: "#199e70" };
    const names = { 0.05: "p5 (pessimiste)", 0.25: "p25", 0.5: "médiane", 0.75: "p75", 0.95: "p95 (optimiste)" };
    const datasets = mc.paths.map(path => ({
      label: names[path.p] || ("p" + path.p * 100),
      data: path.values.map((v, i) => ({ x: mc.checkpoints[i], y: v })),
      borderColor: colors[path.p] || "#8a8f9c",
      borderWidth: path.p === 0.5 ? 2.2 : 1.2,
      borderDash: path.p === 0.5 ? undefined : [5, 4],
      pointRadius: 0,
      fill: false,
      tension: 0.2
    }));
    if (overlay) {
      datasets.push({
        label: overlay.label,
        data: overlay.xs.map((x, i) => ({ x, y: overlay.ys[i] })),
        borderColor: overlay.color || "#f2f4f8",
        backgroundColor: overlay.color || "#f2f4f8",
        borderWidth: 2.6,
        pointRadius: overlay.xs.length <= 60 ? 3 : 0,
        fill: false,
        tension: 0.05
      });
    }
    return Charts.render(canvasId, {
      type: "line",
      data: { datasets },
      options: {
        responsive: true, maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: true },
          tooltip: {
            callbacks: {
              title: items => items.length ? `Trade #${items[0].parsed.x}` : "",
              label: item => ` ${item.dataset.label} : ${U.fmtPct(item.parsed.y, 2, true)}`
            }
          }
        },
        scales: {
          x: {
            type: "linear",
            title: { display: true, text: xLabel },
            grid: { color: "#1d222c" }
          },
          y: {
            ticks: { callback: v => U.fmtPct(v, 0, true) },
            grid: { color: "#1d222c" }
          }
        }
      }
    });
  },

  /* ---------- couleur de heatmap (rendement mensuel) ---------- */
  heatColor(v, maxAbs = 8) {
    if (v === null || v === undefined || !isFinite(v)) return "transparent";
    const t = Math.max(-1, Math.min(1, v / maxAbs));
    if (t >= 0) return `rgba(25,158,112,${0.12 + t * 0.55})`;
    return `rgba(230,103,103,${0.12 + (-t) * 0.55})`;
  },

  corrColor(v) {
    if (v === null || v === undefined || !isFinite(v)) return "transparent";
    const t = Math.max(-1, Math.min(1, v));
    if (t >= 0) return `rgba(230,103,103,${t * 0.6})`;      // corrélation positive = risque
    return `rgba(25,158,112,${-t * 0.6})`;                   // négative = diversification
  }
};
