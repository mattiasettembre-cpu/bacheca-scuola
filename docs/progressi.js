// Progressi di studio: salvati sul telefono e sincronizzati con un archivio GitHub privato.
// Ogni dato è un "record" con un orario (ts): unendo due copie vince il record più recente,
// così più dispositivi possono scrivere senza cancellarsi a vicenda.

export const VERSIONE = "3.0.1";
const LS_STATO = "spazio-progressi";
const LS_DEV = "spazio-dispositivo";

const vuoto = () => ({ v: 1, disp: {}, minuti: {}, xp: {}, piano: {}, piani: {}, umore: {}, passi: {}, stanze: {}, risposte: {}, flash: {}, orale: {}, sessioni: {} });

export const iso = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const giornoPiu = (n, base = new Date()) => { const d = new Date(base); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return d; };

let P = leggiLocale();
let cfg = null;
let inCorso = false;
let ancora = false;
let sporco = localStorage.getItem(LS_STATO + "-sporco") === "1";
let attesa = null;
const ascoltatori = new Set();
export const statoSync = { configurata: false, ok: null, quando: null, errore: "" };

export const dispositivo = localStorage.getItem(LS_DEV) || (() => {
  const id = "d" + Math.random().toString(36).slice(2, 10);
  localStorage.setItem(LS_DEV, id);
  return id;
})();

function leggiLocale() {
  try { return { ...vuoto(), ...JSON.parse(localStorage.getItem(LS_STATO) || "{}") }; } catch { return vuoto(); }
}
export const P_ = () => P;
export const quandoCambia = (f) => { ascoltatori.add(f); return () => ascoltatori.delete(f); };
const avvisa = () => ascoltatori.forEach((f) => { try { f(); } catch { /* niente */ } });

function salva() {
  localStorage.setItem(LS_STATO, JSON.stringify(P));
  sporco = true;
  localStorage.setItem(LS_STATO + "-sporco", "1");
  clearTimeout(attesa);
  attesa = setTimeout(sincronizza, 4000);
  avvisa();
}

/** Unisce due copie dei progressi. Numeri: il più alto. Record con ts: il più recente. */
export function unisci(a, b) {
  if (a === undefined || a === null) return b;
  if (b === undefined || b === null) return a;
  if (typeof a === "number" && typeof b === "number") return Math.max(a, b);
  if (typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    if ("ts" in a || "ts" in b) return (b.ts || 0) >= (a.ts || 0) ? b : a;
    const r = { ...a };
    for (const k of Object.keys(b)) r[k] = unisci(a[k], b[k]);
    return r;
  }
  return b;
}
const stabile = (o) => (o && typeof o === "object" && !Array.isArray(o)
  ? "{" + Object.keys(o).sort().map((k) => JSON.stringify(k) + ":" + stabile(o[k])).join(",") + "}"
  : JSON.stringify(o));

const daB64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, "")), (c) => c.charCodeAt(0)));
function aB64(testo) {
  const b = new TextEncoder().encode(testo);
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
function nomeDispositivo() {
  const ua = navigator.userAgent;
  const so = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "PC Windows" : /Mac/.test(ua) ? "Mac" : "dispositivo";
  const app = matchMedia("(display-mode: standalone)").matches || navigator.standalone ? "app installata" : "browser";
  return `${so} (${app})`;
}

export function configura(c) {
  cfg = c && c.repo && c.token ? c : null;
  statoSync.configurata = !!cfg;
  return sincronizza();
}

/** Scarica i progressi dall'archivio, li unisce a quelli del telefono e, se serve, salva il risultato. */
export async function sincronizza() {
  if (!cfg) return;
  if (inCorso) { ancora = true; return; }
  if (!navigator.onLine) { statoSync.ok = false; statoSync.errore = "senza rete"; avvisa(); return; }
  inCorso = true;
  const url = `https://api.github.com/repos/${cfg.repo}/contents/${cfg.file || "progressi.json"}`;
  const h = { Authorization: `Bearer ${cfg.token}`, Accept: "application/vnd.github+json" };
  try {
    // Ogni dispositivo dice quale versione dell'app usa (serve a controllare che gli aggiornamenti arrivino).
    const d = P.disp[dispositivo];
    if (!d || d.versione !== VERSIONE || Date.now() - d.ts > 6 * 36e5) {
      P.disp[dispositivo] = { nome: nomeDispositivo(), versione: VERSIONE, ts: Date.now() };
      sporco = true;
    }
    for (let tentativo = 0; tentativo < 3; tentativo++) {
      const r = await fetch(`${url}?t=${Date.now()}`, { headers: h, cache: "no-store" });
      let remoto = null, sha;
      if (r.ok) { const j = await r.json(); sha = j.sha; remoto = JSON.parse(daB64(j.content)); }
      else if (r.status !== 404) throw new Error(`archivio ${r.status}`);
      const unito = { ...vuoto(), ...(remoto ? unisci(remoto, P) : P) };
      P = unito;
      localStorage.setItem(LS_STATO, JSON.stringify(P));
      if (remoto && stabile(remoto) === stabile(unito)) { sporco = false; break; }
      if (!remoto && !sporco) break;
      const put = await fetch(url, {
        method: "PUT",
        headers: { ...h, "Content-Type": "application/json" },
        body: JSON.stringify({ message: `progressi ${iso()}`, content: aB64(JSON.stringify(unito)), ...(sha ? { sha } : {}) }),
      });
      if (put.ok) { sporco = false; break; }
      if (put.status !== 409 && put.status !== 422) throw new Error(`salvataggio ${put.status}`);
    }
    if (!sporco) localStorage.removeItem(LS_STATO + "-sporco");
    statoSync.ok = true; statoSync.quando = Date.now(); statoSync.errore = "";
  } catch (e) {
    statoSync.ok = false; statoSync.errore = e.message;
  } finally {
    inCorso = false;
    avvisa();
    if (ancora) { ancora = false; setTimeout(sincronizza, 500); }
  }
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden" && sporco) sincronizza();
  if (document.visibilityState === "visible") sincronizza();
});
addEventListener("online", () => sincronizza());

// ---------- scritture ----------
const ora = () => Date.now();
const dentro = (o, ...k) => k.reduce((x, c) => (x[c] ??= {}), o);

export function punti(p, motivo = "") {
  if (!p) return;
  const id = `${dispositivo}-${ora().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  P.xp[id] = { p, ts: ora(), g: iso(), m: motivo };
  salva();
}
// Mentre il timer di concentrazione è acceso, il tempo lo conta il timer (niente doppi conteggi).
let focusAcceso = false;
export const impostaFocus = (v) => { focusAcceso = !!v; };
export function totaleVecchio(id, n) { if (n && P.tot?.[id]?.n !== n) { (P.tot ??= {})[id] = { n, ts: ora() }; salva(); } }
export function aggiungiSecondi(sec, daFocus = false) {
  sec = Math.round(sec);
  if (sec <= 0 || (focusAcceso && !daFocus)) return;
  const g = dentro(P.minuti, iso());
  g[dispositivo] = (g[dispositivo] || 0) + sec;
  salva();
}
export function sessione(min) {
  P.sessioni[`${dispositivo}-${ora().toString(36)}`] = { min, ts: ora(), g: iso() };
  salva();
}
export function spuntaPiano(chiave, ok) { dentro(P.piano, iso())[chiave] = { ok, ts: ora() }; salva(); }
export function impostaUmore(v) { P.umore[iso()] = { v, ts: ora() }; salva(); }
export function salvaPiano(voci, umore) { P.piani[iso()] = { ts: ora(), umore, voci }; salva(); }
export function passoFatto(mat, chiave) { if (dentro(P.passi, mat)[chiave]) return; P.passi[mat][chiave] = { ts: ora() }; salva(); }
export function stanzaFatta(mat, chiave, adesivo, titolo) { dentro(P.stanze, mat)[chiave] = { ts: ora(), a: adesivo, t: titolo }; salva(); }
export function risposta(mat, chiave, ok) { dentro(P.risposte, mat)[chiave] = { ok, ts: ora() }; salva(); }
export function orale(mat, chiave, detti, tot) { dentro(P.orale, mat)[chiave] = { detti, tot, ts: ora() }; salva(); }

// Ripasso a intervalli: "La so" allunga l'attesa (1, 3, 7, 14, 30 giorni), "Non ancora" la riporta a domani.
const INTERVALLI = [1, 3, 7, 14, 30];
export function flashcard(chiave, carta, sa) {
  const prima = P.flash[chiave];
  const box = sa ? Math.min((prima?.box ?? -1) + 1, INTERVALLI.length - 1) : 0;
  P.flash[chiave] = { ...carta, box, sa: !!sa, prossima: iso(giornoPiu(sa ? INTERVALLI[box] : 1)), ts: ora() };
  salva();
}
export const flashDaRipassare = () => Object.entries(P.flash).filter(([, c]) => c.prossima <= iso()).map(([k, c]) => ({ chiave: k, ...c }));

// ---------- letture ----------
export const xpTotale = () => Object.values(P.xp).reduce((n, e) => n + (e.p || 0), 0);
export function secondiGiorno(g) { return Object.values(P.minuti[g] || {}).reduce((n, s) => n + s, 0); }
export function giornoAttivo(g) {
  return secondiGiorno(g) > 0 || Object.values(P.xp).some((e) => e.g === g) || Object.values(P.piano[g] || {}).some((x) => x.ok);
}
/** Giorni di fila con almeno un po' di studio. La domenica non conta e non spezza la catena. */
export function giorniDiFila() {
  let n = 0;
  let d = giornoPiu(0);
  if (!giornoAttivo(iso(d))) d = giornoPiu(-1);
  for (let i = 0; i < 400; i++) {
    if (giornoAttivo(iso(d))) n++;
    else if (d.getDay() !== 0) break;
    d = giornoPiu(-1, d);
  }
  return n;
}
export function percentualeMateriale(m) {
  if (!m.totale && P.tot?.[m.id]) m = { ...m, totale: P.tot[m.id].n };
  if (!m.totale) return null;
  const fatti = Object.keys(P.passi[m.id] || {}).length;
  return Math.min(100, Math.round((100 * fatti) / m.totale));
}
/** Quanto sai di un materiale: risposte giuste, flashcard sapute, punti detti all'orale. */
export function quantoSai(id) {
  let ok = 0, tot = 0;
  for (const r of Object.values(P.risposte[id] || {})) { tot++; if (r.ok) ok++; }
  for (const c of Object.values(P.flash)) if (c.mat === id) { tot++; if (c.sa) ok++; }
  for (const o of Object.values(P.orale[id] || {})) { tot += o.tot; ok += o.detti; }
  return tot ? Math.round((100 * ok) / tot) : null;
}
