import { decifra } from "./core.js";
import * as PR from "./progressi.js";
import { apri as apriMotore } from "./materiale.js";

const CHIAVE_LS = "bacheca-frase";
const CACHE = { dati: "bacheca-ultimi-dati", mat: "bacheca-ultimi-materiali", msg: "spazio-messaggi", sync: "spazio-sync" };
const NOMI = { compito: "Compito", verifica: "Verifica", interrogazione: "Interrogazione", promemoria: "Promemoria" };
const NAV = [["oggi", "🏠", "Oggi"], ["agenda", "📅", "Agenda"], ["mat", "📚", "Materiali"], ["prog", "🏆", "Progressi"], ["gen", "👪", "Genitori"]];
const UMORI = [
  { e: "😴", l: "Stanco/a", r: "Ok, oggi andiamo piano: tappe più corte e una pausa in più." },
  { e: "🙂", l: "Così così", r: "Va bene così: un passo alla volta, ce la fai." },
  { e: "⚡", l: "Carico/a!", r: "Grande! Ti ho aggiunto una sfida bonus 🔥" },
];
const LIVELLI = [0, 100, 250, 450, 700, 1000, 1400, 1900, 2500, 3200, 4000];
const NOMI_LIVELLO = ["Primi passi", "In cammino", "Esplorazione", "Buon ritmo", "Esperienza", "Costanza", "Sicurezza", "Padronanza", "Maestria", "Leggenda", "Leggenda+"];

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const { iso, giornoPiu } = PR;
const pb = (p) => `<span class="pb"><i style="width:${Math.max(0, Math.min(100, p))}%"></i></span>`;
const maiuscola = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const nomeProprio = (s) => String(s || "").toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase());
const materiaBreve = (s) => maiuscola(String(s || "").toLowerCase().split(/[\/(]/)[0].trim());

let dati = null, materiali = [], messaggi = {}, tab = sessionStorage.getItem("spazio-tab") || "oggi", filtro = "tutto";
let offline = false, aperto = null, motore = null, focus = null, focusTimer = null;

// ---------- aggiornamenti dell'app (arrivano da soli anche sull'app installata) ----------
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((reg) => {
    const controlla = () => reg.update().catch(() => {});
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") controlla(); });
    setInterval(controlla, 30 * 60e3);
  }).catch(() => {});
  let ricaricata = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // Nuova versione installata: ricarico, ma mai a metà di un esercizio o del timer.
    if (ricaricata) return;
    const ricarica = () => { if (!ricaricata && !aperto && !focus) { ricaricata = true; location.reload(); } };
    ricarica();
    if (!ricaricata) document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && ricarica());
  });
}

// ---------- caricamento dei dati ----------
async function scaricaJson(percorso, cache) {
  const res = await fetch(`${percorso}?t=${Date.now()}`, { cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`errore ${res.status}`);
  const testo = await res.text();
  if (cache) localStorage.setItem(cache, testo);
  return JSON.parse(testo);
}
async function apriPacchetto(percorso, cache, frase) {
  let p = null;
  try { p = offline ? null : await scaricaJson(percorso, cache); } catch { /* uso la copia */ }
  if (!p) { const s = localStorage.getItem(cache); p = s ? JSON.parse(s) : null; }
  if (!p) return null;
  try { return await decifra(p, frase); } catch { return null; }
}

async function carica() {
  const frase = localStorage.getItem(CHIAVE_LS);
  if (!frase) return mostraAccesso();
  let pacchetto;
  offline = false;
  try {
    pacchetto = await scaricaJson("dati.json", CACHE.dati);
    if (!pacchetto) return mostraErrore("Non ci sono ancora dati pubblicati.");
  } catch (e) {
    const s = localStorage.getItem(CACHE.dati);
    if (!s) return mostraErrore(`Non riesco a scaricare i dati (${e.message}).`);
    pacchetto = JSON.parse(s);
    offline = true;
  }
  try { dati = await decifra(pacchetto, frase); } catch {
    localStorage.removeItem(CHIAVE_LS);
    return mostraAccesso("La frase segreta non apre i dati. Riprova.");
  }
  const [indice, msg, sync] = await Promise.all([
    apriPacchetto("materiali/indice.json", CACHE.mat, frase),
    apriPacchetto("messaggi.json", CACHE.msg, frase),
    apriPacchetto("sync.json", CACHE.sync, frase),
  ]);
  materiali = (indice?.materiali ?? []).sort((a, b) => (a.verifica?.data ?? "").localeCompare(b.verifica?.data ?? ""));
  messaggi = msg || {};
  disegna();
  avvisoNuovoMateriale();
  if (sync) PR.configura(sync);
}

function mostraAccesso(errore = "") {
  $("nav").hidden = true;
  $("testa").innerHTML = `<h1>Spazio di studio di Jordan</h1><div class="sub">Da configurare</div>`;
  $("corpo").innerHTML = `
    <form class="accesso" id="accesso">
      <h2>Inserisci la frase segreta</h2>
      <p>Serve una sola volta: questo telefono la ricorda. È la stessa frase per Jordan e per i genitori.</p>
      <input id="frase" type="password" autocomplete="current-password" autocapitalize="off" spellcheck="false" placeholder="Frase segreta" required>
      <button class="bottone" type="submit">Apri lo spazio di studio</button>
      ${errore ? `<div class="errore">${esc(errore)}</div>` : ""}
    </form>`;
  $("accesso").onsubmit = (ev) => {
    ev.preventDefault();
    localStorage.setItem(CHIAVE_LS, $("frase").value);
    $("corpo").innerHTML = `<div class="vuoto">Apro i dati…</div>`;
    carica();
  };
}
function mostraErrore(msg) { $("corpo").innerHTML = `<div class="vuoto">${esc(msg)}</div>`; }

// ---------- utilità sulle date e sulle scadenze ----------
const oggiIso = () => iso();
function etichettaGiorno(d) {
  const oggi = oggiIso(), domani = iso(giornoPiu(1));
  const data = new Date(d + "T12:00:00").toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" });
  if (d === oggi) return ["Oggi", data];
  if (d === domani) return ["Domani", data];
  return [maiuscola(data), ""];
}
function quandoBreve(d) {
  const diff = Math.round((new Date(d + "T12:00:00") - giornoPiu(0)) / 864e5);
  if (diff === 0) return "oggi";
  if (diff === 1) return "domani";
  const g = new Date(d + "T12:00:00");
  if (diff > 1 && diff < 7) return g.toLocaleDateString("it-IT", { weekday: "long" });
  return g.toLocaleDateString("it-IT", { day: "numeric", month: "short" });
}
const chiaveVerifica = (e) => `${e.data}|${e.testo}`;
const perVerifica = () => new Map(materiali.filter((m) => m.verifica).map((m) => [chiaveVerifica(m.verifica), m]));
const futuri = () => (dati?.eventi ?? []).filter((e) => e.data >= oggiIso());
const nomeStudente = () => nomeProprio(dati?.nome) || "Jordan";

// ---------- disegno generale ----------
function disegna() {
  if (!dati) return;
  const tit = { oggi: `Ciao ${esc(nomeStudente())} 👋`, agenda: "Agenda", mat: "I miei materiali", prog: "I miei progressi", gen: "Vista genitori" }[tab];
  const q = new Date(dati.aggiornato);
  const ore = (Date.now() - q) / 36e5;
  const agg = q.toLocaleString("it-IT", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const sub = tab === "gen" ? "Quello che vedete voi dal vostro telefono" : `${dati.classe ? "Classe " + esc(dati.classe) + " · " : ""}registro aggiornato ${agg}${offline ? " · senza rete" : ""}${ore > 14 ? " · dati non recenti" : ""}`;
  const xp = tab === "oggi" || tab === "prog" ? barraPunti() : "";
  $("testa").innerHTML = `<h1>${tit}</h1><div class="sub${ore > 14 ? " vecchio" : ""}">${sub}</div>${xp}`;
  const y = $("corpo").scrollTop;
  $("corpo").innerHTML = ({ oggi, agenda, mat: listaMateriali, prog: progressi, gen: genitori })[tab]() + piede();
  $("corpo").scrollTop = y;
  const nav = $("nav");
  nav.hidden = false;
  nav.innerHTML = NAV.map(([k, e, l]) => `<button type="button" data-tab="${k}" class="${tab === k ? "on" : ""}"><span>${e}</span>${l}</button>`).join("");
}
function livello(xp) {
  let i = 0;
  while (i + 1 < LIVELLI.length && xp >= LIVELLI[i + 1]) i++;
  const da = LIVELLI[i], a = LIVELLI[i + 1] ?? da + 1000;
  return { n: i + 1, nome: NOMI_LIVELLO[i], da, a, perc: Math.round((100 * (xp - da)) / (a - da)) };
}
function barraPunti() {
  const xp = PR.xpTotale(), l = livello(xp);
  return `<div class="xp">⭐ ${xp} punti<span class="bar"><i style="width:${l.perc}%"></i></span>Liv. ${l.n}</div>`;
}
function piede() {
  const s = PR.statoSync;
  let t = "";
  if (!s.configurata) t = `<div class="sync">I progressi sono salvati su questo dispositivo.</div>`;
  else if (s.ok === false) t = `<div class="sync err">Progressi salvati sul telefono; li sincronizzo appena possibile (${esc(s.errore)}).</div>`;
  else if (s.ok) t = `<div class="sync">✓ Progressi sincronizzati alle ${new Date(s.quando).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}</div>`;
  return `${t}<footer><button type="button" data-a="esci">Dimentica la frase segreta su questo dispositivo</button><div class="sync">versione ${PR.VERSIONE}</div></footer>`;
}

// ---------- OGGI ----------
function scadenzeVicine(giorni) {
  const lim = iso(giornoPiu(giorni));
  return futuri().filter((e) => e.data <= lim);
}
function prossimoGiornoScuola() {
  const d = giornoPiu(1);
  while (d.getDay() === 0) d.setDate(d.getDate() + 1);
  return iso(d);
}
/** Il piano di oggi, costruito dalle scadenze vere e da come ti senti. */
function piano() {
  const u = PR.P_().umore[oggiIso()]?.v ?? null, corto = u === 0;
  const min = (n) => Math.max(5, Math.round(corto ? n * 0.65 : n));
  const voci = [];
  const pv = perVerifica();
  // 1. verifiche e interrogazioni dei prossimi 7 giorni
  for (const e of scadenzeVicine(7).filter((e) => e.tipo === "verifica" || e.tipo === "interrogazione")) {
    const m = pv.get(chiaveVerifica(e));
    const q = quandoBreve(e.data);
    if (m) {
      const perc = PR.percentualeMateriale(m) ?? 0;
      const st = PR.P_().stanze[m.id] || {};
      let stanza = null;
      for (let i = 0; i < (m.stanze || 0); i++) if (!st["s" + i]) { stanza = i; break; }
      const bossFatto = !m.boss || st.boss;
      const tutto = m.formato === 2 && m.stanze ? stanza === null && bossFatto : perc >= 100;
      const sub = m.formato === 2 && m.stanze ? (stanza !== null ? `Stanza ${stanza + 1}` : !bossFatto ? "Sfida finale" : "Tutto fatto: ripasso") : `${perc}% fatto`;
      voci.push({ k: `mat:${m.id}`, e: m.logo || "📚", t: `${materiaBreve(m.materia || e.materia)} · ${m.titolo}`, d: `${sub} · ${e.tipo} ${q}`, min: min(15), mat: m.id, stanza: stanza ?? (!bossFatto ? "boss" : undefined), auto: tutto });
    } else {
      voci.push({ k: `rip:${chiaveVerifica(e)}`, e: "📖", t: `Ripassa ${materiaBreve(e.materia) || "per la " + e.tipo}`, d: `${maiuscola(e.tipo)} ${q}: ${e.testo}`, min: min(20) });
    }
  }
  // 2. flashcard da ripassare (tornano il giorno dopo se non le sapevi)
  const dovute = PR.flashDaRipassare();
  if (dovute.length) voci.push({ k: "flash", e: "🃏", t: `Ripasso · ${Math.min(dovute.length, corto ? 8 : 15)} flashcard`, d: "quelle che non sapevi ancora", min: min(Math.min(dovute.length, 15) * 0.6 + 2), flash: true });
  // 3. compiti per il prossimo giorno di scuola (e quelli di oggi, se c'è scuola)
  const giornoCompiti = prossimoGiornoScuola();
  for (const e of futuri().filter((e) => e.tipo === "compito" && e.data <= giornoCompiti).slice(0, 4)) {
    voci.push({ k: `comp:${chiaveVerifica(e)}`, e: "✏️", t: `Compito di ${materiaBreve(e.materia) || "scuola"}`, d: `per ${quandoBreve(e.data)}: ${e.testo}`, min: min(20) });
  }
  // pause
  if (voci.length >= 2) voci.splice(1, 0, { k: "pausa", e: "🕺", t: "Pausa movimento", d: "alzati, muoviti, bevi un sorso d'acqua", min: 5 });
  if (corto && voci.length >= 4) voci.splice(3, 0, { k: "pausa2", e: "💧", t: "Pausa acqua", d: "2 minuti lontano dallo schermo", min: 3 });
  // sfida bonus se carico/a
  if (u === 2) {
    const m = materiali.find((m) => m.formato === 2 && m.boss && (m.verifica?.data ?? "") >= oggiIso() && !(PR.P_().stanze[m.id] || {}).boss);
    if (m) voci.push({ k: `bonus:${m.id}`, e: "👾", t: `Sfida bonus · ${m.titolo}`, d: "batti la sfida finale", min: 5, mat: m.id, stanza: "boss", bonus: true });
    else voci.push({ k: "bonus", e: "🔥", t: "Sfida bonus", d: "10 minuti in più su quello che ti piace di meno", min: 10, bonus: true });
  }
  const spunte = PR.P_().piano[oggiIso()] || {};
  for (const v of voci) v.ok = spunte[v.k] ? spunte[v.k].ok : !!v.auto;
  return voci;
}

function oggi() {
  let h = "";
  const m = messaggi.oggi;
  if (m?.testo) h += `<div class="msg"><span class="av">MS</span><p><b>Mattia · ${esc(quandoBreve(m.data) === "oggi" ? "oggi" : new Date(m.data + "T12:00:00").toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" }))}</b>${esc(m.testo)}</p></div>`;
  const u = PR.P_().umore[oggiIso()]?.v ?? null;
  h += `<div class="box"><b class="h">Come ti senti oggi?</b><div class="mood">${UMORI.map((x, i) => `<button type="button" data-a="umore" data-v="${i}" class="${u === i ? "on" : ""}"><span>${x.e}</span>${x.l}</button>`).join("")}</div>${u !== null ? `<p class="mood-r">${UMORI[u].r}</p>` : ""}</div>`;
  const p = piano();
  if (p.length) {
    const tot = Math.round(p.reduce((n, x) => n + x.min, 0)), fatti = p.filter((x) => x.ok).length;
    h += `<div class="box"><b class="h">📋 Il piano di oggi <small>${fatti}/${p.length} · ${tot} min</small></b>${p.map((x) => `
      <div class="task${x.ok ? " ok" : ""}"><button type="button" class="ck" data-a="spunta" data-v="${esc(x.k)}" aria-label="Fatto">${x.ok ? "✓" : ""}</button>
      <button type="button" class="go" data-a="${x.mat ? "piano-mat" : x.flash ? "piano-flash" : "spunta"}" data-v="${esc(x.k)}"><span class="e">${esc(x.e)}</span><span class="tx">${esc(x.t)}<em>${esc(x.d)}</em></span><small>${Math.round(x.min)} min${x.mat || x.flash ? ' <span class="apri">›</span>' : ""}</small></button></div>`).join("")}
      ${pb(Math.round((100 * fatti) / p.length))}</div>`;
    if (fatti === p.length) h += `<div class="hint">🎉 Piano di oggi completato! Ottimo lavoro.</div>`;
  } else {
    h += `<div class="box"><b class="h">📋 Il piano di oggi</b><p class="vuoto" style="padding:10px">Nessuna scadenza nei prossimi giorni: oggi sei libero/a! Se vuoi, ripassa un materiale.</p></div>`;
  }
  h += `<button type="button" class="focusbtn" data-a="focus">⏱️ Avvia la modalità concentrazione</button>`;
  const fila = PR.giorniDiFila();
  h += `<div class="streak">🔥 <b>${fila} ${fila === 1 ? "giorno" : "giorni"} di fila</b> · ${fila ? "non spezzare la catena!" : "inizia oggi la tua catena!"}</div>`;
  return h;
}

// ---------- AGENDA ----------
function agenda() {
  const tutti = futuri();
  const sett = tutti.filter((e) => e.data <= iso(giornoPiu(7)));
  const c = (t) => sett.filter((e) => e.tipo === t).length;
  let h = `<div class="qsum"><div><b style="color:var(--verifica)">${c("verifica")}</b><span>Verifiche</span></div><div><b style="color:var(--interr)">${c("interrogazione")}</b><span>Interrog.</span></div><div><b style="color:var(--compito)">${c("compito")}</b><span>Compiti</span></div></div><div class="nota" style="margin-top:4px">nei prossimi 7 giorni</div>`;
  h += `<div class="filtri">${[["tutto", "Tutto"], ["verifica", "Verifiche"], ["interrogazione", "Interrogazioni"], ["compito", "Compiti"], ["promemoria", "Promemoria"]].map(([k, t]) => `<button type="button" data-a="filtro" data-v="${k}" class="${filtro === k ? "on" : ""}">${t}</button>`).join("")}</div>`;
  const vis = tutti.filter((e) => filtro === "tutto" || e.tipo === filtro);
  if (!vis.length) return h + `<div class="vuoto">Niente in programma${filtro === "tutto" ? "" : " per questo filtro"}.</div>`;
  const pv = perVerifica();
  const ordine = { verifica: 0, interrogazione: 1, compito: 2, promemoria: 3 };
  const perGiorno = vis.reduce((m, e) => m.set(e.data, [...(m.get(e.data) ?? []), e]), new Map());
  for (const [g, voci] of perGiorno) {
    const [r, d] = etichettaGiorno(g);
    h += `<div class="qday"><span class="r">${esc(r)}</span><span class="d">${esc(d)}</span></div>`;
    for (const e of voci.sort((a, b) => ordine[a.tipo] - ordine[b.tipo])) {
      const m = pv.get(chiaveVerifica(e));
      h += `<div class="qitem k-${esc(e.tipo)}"><span class="t">${esc(NOMI[e.tipo] ?? e.tipo)}</span>${e.materia ? `<span class="m">${esc(materiaBreve(e.materia))}</span>` : ""}${e.ora ? `<span class="o">${esc(e.ora)}</span>` : ""}<p>${esc(e.testo)}</p>${e.docente ? `<div class="chi">${esc(e.docente)}</div>` : ""}${m ? `<button type="button" class="open" data-a="apri" data-v="${esc(m.id)}">Apri il materiale ›</button>` : ""}</div>`;
    }
  }
  return h;
}

// ---------- MATERIALI ----------
function listaMateriali() {
  let h = `<div class="hint">Preparati da Mattia per ${esc(nomeStudente())}: tappe brevi, sfide e pause</div>`;
  if (!materiali.length) return h + `<div class="vuoto">Ancora nessun materiale. Quando compare una verifica o un'interrogazione, il materiale arriva qui.</div>`;
  const prossimi = materiali.filter((m) => (m.verifica?.data ?? "9999") >= oggiIso());
  const passati = materiali.filter((m) => (m.verifica?.data ?? "9999") < oggiIso()).reverse();
  const scheda = (m) => {
    const p = PR.percentualeMateriale(m) ?? 0;
    const v = m.verifica ? `${m.verifica.tipo === "interrogazione" ? "Interrogazione" : "Verifica"} ${quandoBreve(m.verifica.data)}` : "";
    return `<button type="button" class="matb" data-a="apri" data-v="${esc(m.id)}"><span class="e">${esc(m.logo || "📘")}</span><span class="tx"><b>${esc(m.titolo)}</b><small>${esc(materiaBreve(m.materia))}${v ? " · " + esc(v) : ""}</small>${pb(p)}</span><span class="pc">${p}%</span></button>`;
  };
  if (prossimi.length) h += `<h2 class="sez">Per le prossime scadenze</h2>${prossimi.map(scheda).join("")}`;
  if (passati.length) h += `<h2 class="sez">Archivio</h2>${passati.map(scheda).join("")}`;
  const dovute = PR.flashDaRipassare().length;
  if (dovute) h += `<button type="button" class="matb" data-a="piano-flash"><span class="e">🃏</span><span class="tx"><b>Ripasso flashcard</b><small>${dovute} da ripassare oggi</small></span><span class="pc">›</span></button>`;
  return h;
}

// ---------- PROGRESSI ----------
function giorniSettimana() {
  const oggi = giornoPiu(0), lun = giornoPiu(-((oggi.getDay() + 6) % 7));
  return ["L", "M", "M", "G", "V", "S", "D"].map((l, i) => { const g = iso(giornoPiu(i, lun)); return { l, g, on: PR.giornoAttivo(g), oggi: g === iso() }; });
}
function progressi() {
  const xp = PR.xpTotale(), l = livello(xp);
  let h = `<div class="lvl"><div class="n">${l.n}</div><div style="flex:1"><b>Livello ${l.n} · ${l.nome}</b><small>${xp} / ${l.a} punti per il livello ${l.n + 1}</small>${pb(l.perc)}</div></div>`;
  const w = giorniSettimana();
  h += `<div class="box"><b class="h">🔥 Questa settimana <small>${w.filter((x) => x.on).length === 1 ? "1 giorno" : w.filter((x) => x.on).length + " giorni"} su 7</small></b><div class="week">${w.map((x) => `<span class="${x.on ? "on" : ""}${x.oggi ? " oggi" : ""}">${x.l}</span>`).join("")}</div></div>`;
  const arg = materiali.map((m) => [m, PR.quantoSai(m.id)]).filter(([, p]) => p !== null);
  h += `<div class="box"><b class="h">🧠 Quanto sai <small>si aggiorna mentre studi</small></b>${arg.length ? arg.map(([m, p]) => `<div class="skill"><div><span>${esc(m.logo || "📘")} ${esc(m.titolo)}</span><span>${p}%</span></div>${pb(p)}</div>`).join("") : `<p class="nota">Rispondi a quiz e flashcard nei materiali: qui vedrai quanto sai di ogni argomento.</p>`}</div>`;
  // album: adesivi guadagnati + quelli ancora da sbloccare nei materiali attuali
  const vinti = [], daFare = [];
  for (const m of materiali) {
    const st = PR.P_().stanze[m.id] || {};
    for (const [, s] of Object.entries(st)) vinti.push(s.a || "⭐");
    if (m.formato === 2 && m.stanze && (m.verifica?.data ?? "9999") >= oggiIso()) {
      const tot = m.stanze + (m.boss ? 1 : 0), fatti = Object.keys(st).length;
      for (let i = fatti; i < tot; i++) daFare.push(m);
    }
  }
  const caselle = [...vinti.map((e) => `<span>${esc(e)}</span>`), ...daFare.map(() => `<span class="no">?</span>`)];
  while (caselle.length < 8) caselle.push(`<span class="no">?</span>`);
  h += `<div class="box"><b class="h">🎖️ Album degli adesivi <small>${vinti.length}${daFare.length ? "/" + (vinti.length + daFare.length) : ""}</small></b><div class="album">${caselle.join("")}</div><p class="nota">${daFare.length ? "Completa le stanze dei materiali per sbloccarli" : "Ogni stanza completata ti regala un adesivo"}</p></div>`;
  h += votiBox();
  return h;
}
function votiBox() {
  const voti = (dati.voti ?? []).filter((v) => v.voto || v.valore != null);
  if (!voti.length) return "";
  const ultimi = voti.slice(-4).reverse();
  let h = `<div class="box"><b class="h">📈 Ultimi voti <small>dal registro</small></b><div class="grades">${ultimi.map((v) => `<div><b>${esc(v.voto || v.valore)}</b><span>${esc(materiaBreve(v.materia))}</span></div>`).join("")}</div>`;
  const num = voti.filter((v) => typeof v.valore === "number" && v.valore > 0 && /^\d/.test(String(v.voto)));
  if (num.length >= 6) {
    const media = (a) => a.reduce((n, v) => n + v.valore, 0) / a.length;
    const ult = media(num.slice(-3)), prima = media(num.slice(-6, -3));
    if (ult - prima >= 0.4) h += `<p class="up">↗ Gli ultimi tre voti sono più alti dei tre precedenti</p>`;
    else if (prima - ult >= 0.4) h += `<p class="up giu">Gli ultimi voti sono un po' più bassi: niente panico, si recupera a tappe</p>`;
  }
  return h + `</div>`;
}

// ---------- GENITORI ----------
function genitori() {
  const giorni = [...Array(7)].map((_, i) => giornoPiu(i - 6));
  const sec = giorni.map((d) => PR.secondiGiorno(iso(d)));
  const totMin = Math.round(sec.reduce((a, b) => a + b, 0) / 60);
  const da = iso(giorni[0]);
  const P = PR.P_();
  let tappe = 0;
  for (const [g, voci] of Object.entries(P.piano)) if (g >= da) tappe += Object.values(voci).filter((x) => x.ok).length;
  for (const st of Object.values(P.stanze)) tappe += Object.values(st).filter((s) => s.ts >= giorni[0].setHours(0, 0, 0, 0)).length;
  const attivi = giorni.filter((d) => PR.giornoAttivo(iso(d))).length;
  const tempo = totMin >= 60 ? `${Math.floor(totMin / 60)} h ${String(totMin % 60).padStart(2, "0")}'` : `${totMin}'`;
  let h = `<div class="kpi"><div><b>${tempo}</b><span>di studio</span></div><div><b>${tappe}</b><span>tappe fatte</span></div><div><b>${attivi} su 7</b><span>giorni attivi</span></div></div>`;
  const max = Math.max(30 * 60, ...sec);
  h += `<div class="box"><b class="h">⏱️ Minuti di studio <small>ultimi 7 giorni</small></b><div class="chart">${giorni.map((d, i) => `<div class="${i === 6 ? "oggi" : ""}">${sec[i] >= 60 ? `<em>${Math.round(sec[i] / 60)}</em>` : ""}<i style="height:${Math.max(3, (80 * sec[i]) / max)}px"></i>${"DLMMGVS"[d.getDay()]}</div>`).join("")}</div><p class="nota">Tempo misurato dal timer di concentrazione e dagli esercizi fatti nell'app</p></div>`;
  const pv = perVerifica();
  const arrivo = futuri().filter((e) => e.tipo === "verifica" || e.tipo === "interrogazione").slice(0, 6);
  h += `<div class="box"><b class="h">📅 In arrivo</b>${arrivo.length ? arrivo.map((e) => {
    const m = pv.get(chiaveVerifica(e));
    const p = m ? PR.percentualeMateriale(m) : null;
    const st = m ? (p ? `ripassato al ${p}%` : "materiale pronto ✓") : "";
    return `<div class="uprow"><span><b>${esc(materiaBreve(e.materia) || maiuscola(e.tipo))}</b> · ${esc(e.tipo)} ${esc(quandoBreve(e.data))}</span><small class="${m ? "" : "no"}">${st || "senza materiale"}</small></div>`;
  }).join("") : `<p class="nota">Nessuna verifica o interrogazione in calendario.</p>`}</div>`;
  const r = messaggi.mensile;
  if (r?.testo) h += `<div class="box report"><b class="h">✉️ Aggiornamento mensile di Mattia <small>${esc(new Date(r.data + "T12:00:00").toLocaleDateString("it-IT", { day: "numeric", month: "long" }))}</small></b><p>${esc(r.testo)}</p></div>`;
  return h;
}

// ---------- materiali: apertura ----------
async function decomprimi(b64) {
  const byte = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return new Response(new Blob([byte]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
}
async function leggiMateriale(id) {
  return apriPacchetto(`materiali/${encodeURIComponent(id)}.json`, "bacheca-mat-" + id, localStorage.getItem(CHIAVE_LS));
}
async function apriMateriale(id, stanza) {
  const info = materiali.find((x) => x.id === id);
  if (!info) return;
  aperto = id;
  history.pushState({ schermo: "mat" }, "");
  const scr = $("mat");
  scr.hidden = false;
  scr.innerHTML = `<div class="top"><button type="button" class="back" data-a="chiudi">‹ Indietro</button><h1>${esc(info.logo || "📚")} ${esc(info.titolo)}</h1></div><main class="body"><p class="vuoto">Apro il materiale…</p></main>`;
  scr.onclick = (e) => { if (e.target.closest("[data-a=chiudi]")) chiudiSchermo(); };
  const c = await leggiMateriale(id);
  if (aperto !== id) return;
  if (!c) { scr.querySelector(".body").innerHTML = `<p class="vuoto">Materiale non disponibile senza rete.</p>`; return; }
  if (c.formato === 2 || c.jsongz) {
    const m = { ...JSON.parse(await decomprimi(c.jsongz)), id };
    const q = info.verifica ? `${info.verifica.tipo === "interrogazione" ? "l'interrogazione" : "la verifica"} di ${quandoBreve(info.verifica.data)}` : "";
    m.sub ??= info.verifica ? `${maiuscola(info.verifica.tipo)} ${quandoBreve(info.verifica.data)}` : info.fonte;
    motore = apriMotore(scr, m, { quando: q, stanzaIniziale: stanza, chiudi: chiudiSchermo });
  } else {
    // Materiali del primo formato (pagina completa): si aprono nel lettore isolato.
    scr.hidden = true;
    $("lettore").hidden = false;
    $("lettore-titolo").textContent = info.titolo;
    $("lettore-frame").srcdoc = c.htmlgz ? await decomprimi(c.htmlgz) : c.html;
    inizioLettore = Date.now();
  }
}
let inizioLettore = 0;
function chiudiSchermo() {
  if (!aperto) return;
  motore = null;
  if (!$("lettore").hidden) {
    PR.aggiungiSecondi(Math.min((Date.now() - inizioLettore) / 1000, 180));
    $("lettore").hidden = true;
    $("lettore-frame").srcdoc = "";
  }
  const scr = $("mat");
  scr.hidden = true;
  scr.innerHTML = "";
  scr.onclick = null;
  aperto = null;
  if (history.state?.schermo === "mat") history.back();
  disegna();
}
$("lettore-chiudi").onclick = () => chiudiSchermo();

// Il materiale del primo formato salva i progressi tramite messaggi.
window.addEventListener("message", (ev) => {
  if (ev.source !== $("lettore-frame").contentWindow || !aperto) return;
  const msg = ev.data ?? {};
  if (msg.tipo === "progresso") {
    const s = msg.stato ?? {};
    for (const [k, v] of Object.entries(s.check ?? {})) if (v) PR.passoFatto(aperto, "c." + k);
    PR.totaleVecchio(aperto, s.totale);
    PR.aggiungiSecondi(Math.min((Date.now() - inizioLettore) / 1000, 180));
    inizioLettore = Date.now();
  }
  if (msg.tipo === "pronto") {
    const check = Object.fromEntries(Object.keys(PR.P_().passi[aperto] || {}).filter((k) => k.startsWith("c.")).map((k) => [k.slice(2), true]));
    $("lettore-frame").contentWindow.postMessage({ tipo: "ripristina", stato: { check } }, "*");
  }
});

// Ripasso delle flashcard che tornano oggi.
function apriRipasso() {
  const dovute = PR.flashDaRipassare().slice(0, 15);
  if (!dovute.length) return;
  aperto = "ripasso";
  history.pushState({ schermo: "mat" }, "");
  const scr = $("mat");
  scr.hidden = false;
  const m = { id: "ripasso", logo: "🃏", titolo: "Ripasso flashcard", sub: `${dovute.length} carte da ripassare`, ripasso: true,
    passi: dovute.map((c) => ({ tipo: "flash", f: c.f, b: c.b, lingua: c.lingua || undefined, chiave: c.chiave, mat: c.mat })) };
  motore = apriMotore(scr, m, { chiudi: () => { if (!PR.flashDaRipassare().length) PR.spuntaPiano("flash", true); chiudiSchermo(); } });
}

// ---------- modalità concentrazione ----------
const FOCUS_LS = "spazio-focus";
function focusPop() {
  const C = 326.7;
  if (!focus) return "";
  if (focus.fine) return `<div class="pop"><div class="sheet" style="text-align:center"><div style="font-size:2.8rem">🎉</div><b>Sessione completata!</b><p>${focus.tot} minuti di concentrazione: +15 punti. Ora 5 minuti di pausa, te li sei meritati.</p><button type="button" class="next" data-a="chiudifocus">Torna al piano</button></div></div>`;
  if (!focus.inizio) {
    const u = PR.P_().umore[oggiIso()]?.v;
    const durate = u === 0 ? [10, 15, 20] : [15, 20, 25];
    return `<div class="pop" data-a="chiudifocus-fuori"><div class="sheet" style="text-align:center"><b>⏱️ Modalità concentrazione</b><p>Quanto vuoi concentrarti? Quando è ora della pausa ti avviso io.</p><div class="durate">${durate.map((d) => `<button type="button" data-a="durata" data-v="${d}" class="${focus.tot === d ? "on" : ""}">${d} min</button>`).join("")}</div><button type="button" class="next" data-a="via">Si parte!</button><button type="button" class="next alt" data-a="chiudifocus">Non ora</button></div></div>`;
  }
  const rest = Math.max(0, focus.inizio + focus.tot * 60e3 - Date.now());
  const min = Math.ceil(rest / 60e3);
  return `<div class="pop"><div class="sheet" style="text-align:center"><b>⏱️ Modalità concentrazione</b><p>Telefono a faccia in giù e si parte. Quando è ora della pausa ti avviso io.</p>
    <svg viewBox="0 0 120 120" class="ring"><circle cx="60" cy="60" r="52" class="bg"></circle><circle cx="60" cy="60" r="52" class="fg" style="stroke-dasharray:${C};stroke-dashoffset:${C * (1 - rest / (focus.tot * 60e3))}"></circle><text x="60" y="62" text-anchor="middle" class="n">${min}</text><text x="60" y="78" text-anchor="middle" class="l">${min === 1 ? "minuto" : "minuti"}</text></svg>
    <small class="nota">Lascia l'app aperta: l'avviso suona alla fine</small><button type="button" class="next alt" data-a="interrompi">Interrompi</button></div></div>`;
}
function disegnaFocus() { $("popup").innerHTML = focusPop(); }
function avviaFocus(ripresa) {
  if (!ripresa) { focus.inizio = Date.now(); localStorage.setItem(FOCUS_LS, JSON.stringify(focus)); }
  PR.impostaFocus(true);
  // Tiene lo schermo acceso, se il telefono lo permette.
  navigator.wakeLock?.request("screen").then((l) => (focus.lock = l)).catch(() => {});
  clearInterval(focusTimer);
  focusTimer = setInterval(tickFocus, 1000);
  tickFocus();
}
function tickFocus() {
  if (!focus?.inizio) return;
  if (Date.now() >= focus.inizio + focus.tot * 60e3) return fineFocus(true);
  disegnaFocus();
}
function fineFocus(completa) {
  clearInterval(focusTimer);
  const sec = Math.min((Date.now() - focus.inizio) / 1000, focus.tot * 60);
  PR.impostaFocus(false);
  PR.aggiungiSecondi(sec, true);
  focus.lock?.release?.().catch(() => {});
  localStorage.removeItem(FOCUS_LS);
  if (completa) {
    PR.sessione(focus.tot);
    PR.punti(15, "concentrazione");
    focus.fine = true;
    suona();
    disegnaFocus();
  } else { focus = null; disegnaFocus(); disegna(); }
}
function suona() {
  try { navigator.vibrate?.([300, 150, 300, 150, 300]); } catch { /* niente */ }
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.35, 0.7].forEach((t, i) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = [660, 784, 988][i];
      g.gain.setValueAtTime(0.0001, ac.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.3, ac.currentTime + t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + t + 0.3);
      o.connect(g).connect(ac.destination);
      o.start(ac.currentTime + t); o.stop(ac.currentTime + t + 0.32);
    });
  } catch { /* niente */ }
  if ("Notification" in window && Notification.permission === "granted" && document.visibilityState === "hidden") {
    navigator.serviceWorker?.ready.then((r) => r.showNotification("Pausa! 🎉", { body: "Sessione di concentrazione completata: +15 punti.", icon: "icone/icona-192.png" })).catch(() => {});
  }
}
// Se l'app era stata chiusa durante il timer, lo riprendo (o lo chiudo se è già finito).
try {
  const f = JSON.parse(localStorage.getItem(FOCUS_LS) || "null");
  if (f?.inizio) { focus = f; avviaFocus(true); }
} catch { /* niente */ }

// ---------- avviso "nuovo materiale" ----------
function avvisoNuovoMateriale() {
  const visti = JSON.parse(localStorage.getItem("spazio-mat-visti") || "null");
  const ids = materiali.map((m) => m.id);
  if (!visti) { localStorage.setItem("spazio-mat-visti", JSON.stringify(ids)); return; }
  const nuovo = materiali.find((m) => !visti.includes(m.id) && (m.verifica?.data ?? "9999") >= oggiIso());
  localStorage.setItem("spazio-mat-visti", JSON.stringify([...new Set([...visti, ...ids])]));
  if (!nuovo) return;
  const t = $("toast");
  t.hidden = false;
  t.innerHTML = `<span class="av">MS</span><span><b>Nuovo materiale da Mattia</b><br>${esc(materiaBreve(nuovo.materia))}: pronto per ${esc(quandoBreve(nuovo.verifica.data))}</span>`;
  t.onclick = () => { t.classList.remove("show"); apriMateriale(nuovo.id); };
  requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add("show")));
  setTimeout(() => t.classList.remove("show"), 8000);
}

// ---------- tocchi ----------
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-tab]");
  if (t) { tab = t.dataset.tab; sessionStorage.setItem("spazio-tab", tab); $("corpo").scrollTop = 0; disegna(); $("corpo").scrollTop = 0; return; }
  const b = e.target.closest("[data-a]");
  if (!b || $("mat").contains(b)) return;
  const a = b.dataset.a, v = b.dataset.v;
  if (a === "esci") {
    if (!confirm("Vuoi togliere la frase segreta da questo dispositivo?")) return;
    localStorage.removeItem(CHIAVE_LS);
    Object.values(CACHE).forEach((k) => localStorage.removeItem(k));
    dati = null; materiali = [];
    PR.configura(null);
    return mostraAccesso();
  }
  if (a === "umore") { PR.impostaUmore(+v); return disegna(); }
  if (a === "spunta") {
    const voce = piano().find((x) => x.k === v);
    if (!voce) return;
    PR.spuntaPiano(v, !voce.ok);
    if (!voce.ok) PR.punti(5, "tappa del piano");
    return disegna();
  }
  if (a === "piano-mat") { const voce = piano().find((x) => x.k === v); if (voce) apriMateriale(voce.mat, voce.stanza); return; }
  if (a === "piano-flash") return apriRipasso();
  if (a === "apri") return apriMateriale(v);
  if (a === "filtro") { filtro = v; return disegna(); }
  if (a === "focus") {
    const u = PR.P_().umore[oggiIso()]?.v;
    focus = { tot: u === 0 ? 15 : 20 };
    history.pushState({ schermo: "focus" }, "");
    if ("Notification" in window && Notification.permission === "default") Notification.requestPermission().catch(() => {});
    return disegnaFocus();
  }
  if (a === "durata") { focus.tot = +v; return disegnaFocus(); }
  if (a === "via") return avviaFocus(false);
  if (a === "interrompi") return fineFocus(false);
  if (a === "chiudifocus" || (a === "chiudifocus-fuori" && e.target === b)) {
    focus = null; disegnaFocus(); disegna();
    if (history.state?.schermo === "focus") history.back();
  }
});

window.addEventListener("popstate", () => {
  if (aperto) {
    // Tasto Indietro del telefono: da una stanza torna all'elenco delle stanze, altrimenti chiude il materiale.
    const back = $("mat").querySelector(".top .back");
    if (!$("mat").hidden && back?.dataset.a === "indietro") { history.pushState({ schermo: "mat" }, ""); back.click(); return; }
    if (motore) motore.chiudi(); else chiudiSchermo();
  }
  else if (focus && !focus.inizio) { focus = null; disegnaFocus(); }
  else if (focus?.fine) { focus = null; disegnaFocus(); disegna(); }
});

PR.quandoCambia(() => { if (dati && !aperto) disegna(); });

// Una sola volta: porto nei nuovi progressi le spunte dei materiali salvate dalla versione precedente.
if (!localStorage.getItem("spazio-migrato")) {
  for (const k of Object.keys(localStorage)) {
    if (!k.startsWith("bacheca-prog-")) continue;
    try {
      const id = k.slice(13), s = JSON.parse(localStorage.getItem(k) || "{}");
      for (const [c, v] of Object.entries(s.check ?? {})) if (v) PR.passoFatto(id, "c." + c);
      PR.totaleVecchio(id, s.totale);
    } catch { /* niente */ }
  }
  localStorage.setItem("spazio-migrato", "1");
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && dati && !aperto && !focus?.inizio) carica();
});
carica();
