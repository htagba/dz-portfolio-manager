/* ============================================================
   util.js — helpers génériques (format, DOM, fichiers, temps)
   ============================================================ */
"use strict";

const U = {

  /* ---------- DOM ---------- */
  $(id) { return document.getElementById(id); },

  esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  },

  /* ---------- formats ---------- */
  fmtNum(v, dec = 2) {
    if (v === null || v === undefined || !isFinite(v)) return "—";
    return v.toLocaleString("fr-FR", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  },

  fmtPct(v, dec = 2, signed = false) {
    if (v === null || v === undefined || !isFinite(v)) return "—";
    const s = signed && v > 0 ? "+" : "";
    return s + v.toLocaleString("fr-FR", { minimumFractionDigits: dec, maximumFractionDigits: dec }) + "%";
  },

  fmtMoney(v, cur = "", dec = 2) {
    if (v === null || v === undefined || !isFinite(v)) return "—";
    const s = v.toLocaleString("fr-FR", { minimumFractionDigits: dec, maximumFractionDigits: dec });
    return cur ? s + " " + cur : s;
  },

  fmtDate(t) {
    if (!t) return "—";
    const d = new Date(t);
    return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
  },

  fmtDateTime(t) {
    if (!t) return "—";
    const d = new Date(t);
    return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit" }) + " " +
           d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  },

  cls(v) { return v > 0 ? "pos" : v < 0 ? "neg" : ""; },

  /* ---------- temps ---------- */
  // Accepte : ms epoch, s epoch, "2024.03.05 14:30:00", ISO, "2024-03-05 14:30"
  parseTime(v) {
    if (v === null || v === undefined || v === "") return null;
    if (typeof v === "number") {
      if (v > 1e12) return v;              // ms
      if (v > 1e9) return v * 1000;        // s
      return null;
    }
    const s = String(v).trim();
    if (/^\d+$/.test(s)) return U.parseTime(Number(s));
    // "2024.03.05 14:30:00" (format MT4/MT5)
    let m = s.match(/^(\d{4})[.\-\/](\d{1,2})[.\-\/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (m) {
      return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)).getTime();
    }
    // "05/03/2024 14:30" (format FR jour/mois/année)
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (m) {
      return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)).getTime();
    }
    const t = Date.parse(s);
    return isNaN(t) ? null : t;
  },

  monthKey(t) {
    const d = new Date(t);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  },

  daysBetween(t1, t2) { return Math.abs(t2 - t1) / 86400000; },

  /* ---------- nombres ---------- */
  // "1 234,56" / "1,234.56" / "-12.3" → Number
  parseNum(v) {
    if (typeof v === "number") return v;
    if (v === null || v === undefined) return NaN;
    let s = String(v).replace(/[\s  ]/g, "").replace(/[€$£]/g, "");
    if (s === "" || s === "-") return NaN;
    const lastComma = s.lastIndexOf(","), lastDot = s.lastIndexOf(".");
    if (lastComma > -1 && lastDot > -1) {
      // les deux présents : le dernier est le séparateur décimal
      if (lastComma > lastDot) s = s.replace(/\./g, "").replace(",", ".");
      else s = s.replace(/,/g, "");
    } else if (lastComma > -1) {
      // virgule seule : décimale si 1-2 chiffres derrière, sinon millier
      const after = s.length - lastComma - 1;
      s = (after <= 2) ? s.replace(",", ".") : s.replace(/,/g, "");
    }
    const n = parseFloat(s);
    return isNaN(n) ? NaN : n;
  },

  percentile(sortedArr, p) {
    if (!sortedArr.length) return NaN;
    const idx = (sortedArr.length - 1) * p;
    const lo = Math.floor(idx), hi = Math.ceil(idx);
    if (lo === hi) return sortedArr[lo];
    return sortedArr[lo] + (sortedArr[hi] - sortedArr[lo]) * (idx - lo);
  },

  /* ---------- fichiers ---------- */
  // Lit un File en texte en détectant le BOM (les rapports MT5 sont souvent en UTF-16LE)
  readFileText(file) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onerror = () => reject(new Error("Lecture du fichier impossible"));
      fr.onload = () => {
        const buf = fr.result;
        const b = new Uint8Array(buf.slice(0, 4));
        let enc = "utf-8";
        if (b[0] === 0xFF && b[1] === 0xFE) enc = "utf-16le";
        else if (b[0] === 0xFE && b[1] === 0xFF) enc = "utf-16be";
        try {
          resolve(new TextDecoder(enc).decode(buf));
        } catch (e) {
          resolve(new TextDecoder("utf-8").decode(buf));
        }
      };
      fr.readAsArrayBuffer(file);
    });
  },

  readFileBuffer(file) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onerror = () => reject(new Error("Lecture du fichier impossible"));
      fr.onload = () => resolve(fr.result);
      fr.readAsArrayBuffer(file);
    });
  },

  download(filename, text, mime = "application/json") {
    const blob = new Blob([text], { type: mime });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },

  /* ---------- UI : toasts & modales ---------- */
  toast(msg, type = "", ms = 3800) {
    const wrap = U.$("toast-wrap");
    const el = document.createElement("div");
    el.className = "toast " + type;
    el.innerHTML = msg;
    wrap.appendChild(el);
    setTimeout(() => { el.style.opacity = "0"; el.style.transition = "opacity .4s"; }, ms - 400);
    setTimeout(() => el.remove(), ms);
  },

  // modale générique — bodyHtml peut contenir un <input id="modal-input">
  modal({ title, bodyHtml, okLabel = "OK", showCancel = true }) {
    return new Promise(resolve => {
      const bd = U.$("modal-backdrop");
      U.$("modal-title").textContent = title;
      U.$("modal-body").innerHTML = bodyHtml || "";
      const okBtn = U.$("modal-ok"), cancelBtn = U.$("modal-cancel");
      okBtn.textContent = okLabel;
      cancelBtn.style.display = showCancel ? "" : "none";
      bd.hidden = false;
      const input = U.$("modal-input");
      if (input) { input.focus(); input.select && input.select(); }

      const close = (val) => {
        bd.hidden = true;
        okBtn.onclick = cancelBtn.onclick = bd.onclick = null;
        document.removeEventListener("keydown", onKey);
        resolve(val);
      };
      const onKey = (e) => {
        if (e.key === "Escape") close(null);
        if (e.key === "Enter" && document.activeElement === input) okBtn.click();
      };
      okBtn.onclick = () => close(input ? input.value : true);
      cancelBtn.onclick = () => close(null);
      bd.onclick = (e) => { if (e.target === bd) close(null); };
      document.addEventListener("keydown", onKey);
    });
  },

  prompt(title, def = "") {
    return U.modal({
      title,
      bodyHtml: `<input type="text" id="modal-input" value="${U.esc(def)}">`
    });
  },

  confirm(title, msg) {
    return U.modal({ title, bodyHtml: `<p class="muted">${msg}</p>`, okLabel: "Confirmer" })
      .then(v => v !== null);
  },

  /* ---------- divers ---------- */
  debounce(fn, ms) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  },

  uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); },

  // palette de couleurs pour les stratégies (variables CSS --s1..--s8)
  stratColor(i) {
    const colors = ["#3987e5", "#199e70", "#c98500", "#4caf50", "#9085e9", "#e66767", "#d55181", "#d95926"];
    return colors[i % colors.length];
  },

  shuffleInPlace(arr, rng = Math.random) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
  }
};
