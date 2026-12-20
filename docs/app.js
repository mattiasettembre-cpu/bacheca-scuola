import { decifra } from "./core.js";

const CHIAVE_LS = "bacheca-frase";
const CACHE_LS = "bacheca-ultimi-dati";
const CACHE_MAT_LS = "bacheca-ultimi-materiali";
const GIORNI = 14;
const NOMI = { compito: "Compito", verifica: "Verifica", interrogazione: "Interrogazione", promemoria: "Promemoria" };
const FILTRI = [
  ["tutto", "Tutto"], ["verifica", "Verifiche"], ["interrogazione", "Interrogazioni"],
  ["compito", "Compiti"], ["promemoria", "Promemoria"],
];

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const isoLocale = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const piuGiorni = (n) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return d; };
const chiaveVerifica = (e) => `${e.data}|${e.testo}`;

let dati = null;
let materiali = [];
let filtro = sessionStorage.getItem("bacheca-filtro") || "tutto";
let vista = sessionStorage.getItem("bacheca-vista") || "bacheca";

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

async function scaricaJson(percorso, cache) {
  const res = await fetch(`${percorso}?t=${Date.now()}`, { cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`errore ${res.status}`);
  const testo = await res.text();
  if (cache) localStorage.setItem(cache, testo);
  return JSON.parse(testo);
}

async function carica() {
  const frase = localStorage.getItem(CHIAVE_LS);
  if (!frase) return mostraAccesso();
  let pacchetto, offline = false;
  try {
    pacchetto = await scaricaJson("dati.json", CACHE_LS);
    if (!pacchetto) return mostraErrore("Non ci sono ancora dati pubblicati.");
  } catch (e) {
    const salvato = localStorage.getItem(CACHE_LS);
    if (!salvato) return mostraErrore(`Non riesco a scaricare i dati (${e.message}).`);
    pacchetto = JSON.parse(salvato);
    offline = true;
  }
  try {
    dati = await decifra(pacchetto, frase);
  } catch {
    localStorage.removeItem(CHIAVE_LS);
    return mostraAccesso("La frase segreta non apre i dati. Riprova.");
  }
  materiali = await caricaMateriali(frase, offline);
  disegna(offline);
}

async function caricaMateriali(frase, offline) {
  let pacchetto = null;
  try {
    pacchetto = offline ? null : await scaricaJson("materiali/indice.json", CACHE_MAT_LS);
  } catch { /* uso la copia salvata */ }
  if (!pacchetto) {
    const salvato = localStorage.getItem(CACHE_MAT_LS);
    if (!salvato) return [];
    pacchetto = JSON.parse(salvato);
  }
  try {
    const indice = await decifra(pacchetto, frase);
    return (indice.materiali ?? []).sort((a, b) => (a.verifica?.data ?? "").localeCompare(b.verifica?.data ?? ""));
  } catch {
    return [];
  }
}

function mostraAccesso(errore = "") {
  $("stato").textContent = "Da configurare";
  $("filtri").hidden = true;
  $("schede").hidden = true;
  $("contenuto").innerHTML = `
    <form class="accesso" id="accesso">
      <h2>Inserisci la frase segreta</h2>
      <p>È la stessa frase che hai salvato su GitHub come <b>CHIAVE_BACHECA</b>. Serve una sola volta: il telefono la ricorda.</p>
      <input id="frase" type="password" autocomplete="current-password" autocapitalize="off" spellcheck="false" placeholder="Frase segreta" required>
      <button class="bottone" type="submit">Apri la bacheca</button>
      ${errore ? `<div class="errore">${esc(errore)}</div>` : ""}
    </form>`;
  $("accesso").addEventListener("submit", (ev) => {
    ev.preventDefault();
    localStorage.setItem(CHIAVE_LS, $("frase").value);
    $("contenuto").innerHTML = `<div class="vuoto">Apro i dati…</div>`;
    carica();
  });
}

function mostraErrore(msg) {
  $("stato").textContent = "Errore";
  $("contenuto").innerHTML = `<div class="vuoto">${esc(msg)}</div>`;
}

function descriviAggiornamento(offline) {
  const quando = new Date(dati.aggiornato);
  const ore = (Date.now() - quando) / 36e5;
  const testo = quando.toLocaleString("it-IT", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const el = $("stato");
  el.textContent = `${dati.classe ? "Classe " + dati.classe + " · " : ""}aggiornata ${testo}${offline ? " · senza rete" : ""}`;
  el.classList.toggle("vecchio", ore > 14);
  if (ore > 14) el.textContent += " · dati non recenti";
}

function disegnaSchede() {
  const s = $("schede");
  s.hidden = false;
  const nuovi = materiali.filter((m) => (m.verifica?.data ?? "9999") >= isoLocale(piuGiorni(0))).length;
  s.innerHTML = `
    <button data-v="bacheca" aria-pressed="${vista === "bacheca"}">Bacheca</button>
    <button data-v="materiali" aria-pressed="${vista === "materiali"}">Materiali di studio${nuovi ? ` <span class="conta">${nuovi}</span>` : ""}</button>`;
  s.onclick = (ev) => {
    const b = ev.target.closest("button");
    if (!b) return;
    vista = b.dataset.v;
    sessionStorage.setItem("bacheca-vista", vista);
    disegna();
    window.scrollTo(0, 0);
  };
}

function disegnaFiltri() {
  const f = $("filtri");
  f.hidden = vista !== "bacheca";
  f.innerHTML = FILTRI.map(([k, t]) => `<button data-k="${k}" aria-pressed="${k === filtro}">${t}</button>`).join("");
  f.onclick = (ev) => {
    const b = ev.target.closest("button");
    if (!b) return;
    filtro = b.dataset.k;
    sessionStorage.setItem("bacheca-filtro", filtro);
    disegna();
  };
}

function etichettaGiorno(iso) {
  const oggi = isoLocale(piuGiorni(0));
  const domani = isoLocale(piuGiorni(1));
  const d = new Date(iso + "T12:00:00");
  const data = d.toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" });
  if (iso === oggi) return ["Oggi", data];
  if (iso === domani) return ["Domani", data];
  return [data.charAt(0).toUpperCase() + data.slice(1), ""];
}

function disegna(offline = false) {
  descriviAggiornamento(offline);
  disegnaSchede();
  disegnaFiltri();
  if (vista === "materiali") disegnaMateriali();
  else disegnaBacheca();
}

function disegnaBacheca() {
  const da = isoLocale(piuGiorni(0));
  const a = isoLocale(piuGiorni(GIORNI));
  const futuri = dati.eventi.filter((e) => e.data >= da);
  const vicini = futuri.filter((e) => e.data <= a);
  // Se nei prossimi giorni non c'è niente (per esempio durante le vacanze), mostriamo comunque i primi impegni più avanti.
  const lontani = !vicini.length && futuri.length;
  const prossimi = lontani ? futuri : vicini;
  const settimana = vicini.filter((e) => e.data <= isoLocale(piuGiorni(7)));
  const conta = (t) => settimana.filter((e) => e.tipo === t).length;
  const perVerifica = new Map(materiali.filter((m) => m.verifica).map((m) => [chiaveVerifica(m.verifica), m]));

  let html = `<div class="riepilogo">
      <div class="verifica"><b>${conta("verifica")}</b><span>verifiche</span></div>
      <div class="interrogazione"><b>${conta("interrogazione")}</b><span>interrogazioni</span></div>
      <div class="compito"><b>${conta("compito")}</b><span>compiti</span></div>
    </div>
    <div class="stato" style="text-align:center;margin-top:6px">nei prossimi 7 giorni</div>`;

  const visibili = prossimi.filter((e) => filtro === "tutto" || e.tipo === filtro);
  if (lontani && visibili.length) {
    html += `<div class="vuoto">Niente in programma nei prossimi ${GIORNI} giorni. Ecco i prossimi impegni già segnati sul registro:</div>`;
  } else if (!visibili.length) {
    html += `<div class="vuoto">Niente in programma nei prossimi ${GIORNI} giorni${filtro === "tutto" ? "" : " per questo filtro"}.</div>`;
  }
  const perGiorno = visibili.reduce((m, e) => m.set(e.data, [...(m.get(e.data) ?? []), e]), new Map());
  const ordine = { verifica: 0, interrogazione: 1, compito: 2, promemoria: 3 };
  for (const [giorno, voci] of perGiorno) {
    const [rel, data] = etichettaGiorno(giorno);
    voci.sort((x, y) => ordine[x.tipo] - ordine[y.tipo]);
    html += `<section class="giorno"><h2><span class="rel">${esc(rel)}</span><span class="data">${esc(data)}</span></h2>`;
    for (const e of voci) {
      const mat = perVerifica.get(chiaveVerifica(e));
      html += `<article class="voce ${esc(e.tipo)}">
        <div class="riga1"><span class="tipo">${esc(NOMI[e.tipo] ?? e.tipo)}</span>${e.materia ? `<span class="materia">${esc(e.materia)}</span>` : ""}${e.ora ? `<span>${esc(e.ora)}</span>` : ""}</div>
        <p>${esc(e.testo)}</p>
        ${e.docente ? `<div class="chi">${esc(e.docente)}</div>` : ""}
        ${mat ? `<button class="apri-mat" data-id="${esc(mat.id)}">📚 Materiale di studio pronto</button>` : ""}
      </article>`;
    }
    html += `</section>`;
  }
  html += piede();
  $("contenuto").innerHTML = html;
  collegaComuni();
}

function disegnaMateriali() {
  const oggi = isoLocale(piuGiorni(0));
  const prossimi = materiali.filter((m) => (m.verifica?.data ?? "9999") >= oggi);
  const passati = materiali.filter((m) => (m.verifica?.data ?? "9999") < oggi).reverse();
  const scheda = (m) => {
    const prog = JSON.parse(localStorage.getItem("bacheca-prog-" + m.id) || "{}");
    const fatti = Object.values(prog.check ?? {}).filter(Boolean).length;
    const [rel, data] = m.verifica?.data ? etichettaGiorno(m.verifica.data) : ["", ""];
    return `<button class="mat" data-id="${esc(m.id)}">
      <span class="mat-materia">${esc(m.materia || "Studio")}</span>
      <span class="mat-titolo">${esc(m.titolo)}</span>
      ${m.verifica ? `<span class="mat-quando">${m.verifica.tipo === "interrogazione" ? "Interrogazione" : "Verifica"}: ${esc(rel)}${data ? " · " + esc(data) : ""}</span>` : ""}
      ${m.fonte ? `<span class="mat-fonte">${esc(m.fonte)}</span>` : ""}
      ${prog.totale ? `<span class="barra"><span style="width:${Math.round((fatti / prog.totale) * 100)}%"></span></span>` : ""}
    </button>`;
  };
  let html = `<p class="intro">Schede di studio preparate dal libro di testo per le prossime verifiche e interrogazioni: brevi, a blocchi, con mappe e quiz.</p>`;
  if (!materiali.length) html += `<div class="vuoto">Ancora nessun materiale. Quando compare una verifica o un'interrogazione nuova, il materiale viene preparato e pubblicato qui dopo l'approvazione.</div>`;
  if (prossimi.length) html += `<h2 class="sez">Per le prossime verifiche e interrogazioni</h2><div class="griglia">${prossimi.map(scheda).join("")}</div>`;
  if (passati.length) html += `<h2 class="sez">Archivio</h2><div class="griglia">${passati.map(scheda).join("")}</div>`;
  html += piede();
  $("contenuto").innerHTML = html;
  collegaComuni();
}

function piede() {
  return `<footer><button id="esci">Dimentica la frase segreta su questo telefono</button></footer>`;
}

function collegaComuni() {
  $("esci").onclick = () => {
    if (!confirm("Vuoi togliere la frase segreta da questo telefono?")) return;
    for (const k of [CHIAVE_LS, CACHE_LS, CACHE_MAT_LS]) localStorage.removeItem(k);
    dati = null;
    materiali = [];
    mostraAccesso();
  };
  $("contenuto").querySelectorAll("[data-id]").forEach((b) => (b.onclick = () => apriMateriale(b.dataset.id)));
}

// ---------- lettore dei materiali ----------
let materialeAperto = null;

async function apriMateriale(id) {
  const m = materiali.find((x) => x.id === id);
  if (!m) return;
  const lettore = $("lettore");
  $("lettore-titolo").textContent = m.titolo;
  const frame = $("lettore-frame");
  frame.srcdoc = `<p style="font-family:sans-serif;padding:20px;color:#667085">Apro il materiale…</p>`;
  lettore.hidden = false;
  document.body.classList.add("bloccato");
  history.pushState({ lettore: true }, "");
  materialeAperto = id;
  const cache = "bacheca-mat-" + id;
  let pacchetto = null;
  try {
    pacchetto = await scaricaJson(`materiali/${encodeURIComponent(id)}.json`, cache);
  } catch { /* offline */ }
  if (!pacchetto) {
    const salvato = localStorage.getItem(cache);
    pacchetto = salvato ? JSON.parse(salvato) : null;
  }
  if (!pacchetto) {
    frame.srcdoc = `<p style="font-family:sans-serif;padding:20px">Materiale non disponibile senza rete.</p>`;
    return;
  }
  try {
    const contenuto = await decifra(pacchetto, localStorage.getItem(CHIAVE_LS));
    frame.srcdoc = contenuto.htmlgz ? await decomprimi(contenuto.htmlgz) : contenuto.html;
  } catch {
    frame.srcdoc = `<p style="font-family:sans-serif;padding:20px">Non riesco ad aprire questo materiale.</p>`;
  }
}

async function decomprimi(b64) {
  const byte = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const flusso = new Blob([byte]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(flusso).text();
}

function chiudiLettore() {
  $("lettore").hidden = true;
  $("lettore-frame").srcdoc = "";
  document.body.classList.remove("bloccato");
  materialeAperto = null;
  if (dati) disegna();
}

$("lettore-chiudi").onclick = () => {
  chiudiLettore();
  if (history.state?.lettore) history.back();
};
window.addEventListener("popstate", () => { if (!$("lettore").hidden) chiudiLettore(); });

// Il materiale gira in un riquadro isolato: salva i progressi (checklist, quiz) tramite messaggi.
window.addEventListener("message", (ev) => {
  if (ev.source !== $("lettore-frame").contentWindow || !materialeAperto) return;
  const msg = ev.data ?? {};
  const chiave = "bacheca-prog-" + materialeAperto;
  if (msg.tipo === "progresso") localStorage.setItem(chiave, JSON.stringify(msg.stato ?? {}));
  if (msg.tipo === "pronto") $("lettore-frame").contentWindow.postMessage({ tipo: "ripristina", stato: JSON.parse(localStorage.getItem(chiave) || "{}") }, "*");
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && dati && $("lettore").hidden) carica();
});
carica();
