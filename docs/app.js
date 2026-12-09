import { decifra } from "./core.js";

const CHIAVE_LS = "bacheca-frase";
const CACHE_LS = "bacheca-ultimi-dati";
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

let dati = null;
let filtro = sessionStorage.getItem("bacheca-filtro") || "tutto";

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

async function scaricaPacchetto() {
  const res = await fetch(`dati.json?t=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(res.status === 404 ? "ancora nessun dato pubblicato" : `errore ${res.status}`);
  const testo = await res.text();
  localStorage.setItem(CACHE_LS, testo);
  return JSON.parse(testo);
}

async function carica() {
  const frase = localStorage.getItem(CHIAVE_LS);
  if (!frase) return mostraAccesso();
  let pacchetto, offline = false;
  try {
    pacchetto = await scaricaPacchetto();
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
  disegna(offline);
}

function mostraAccesso(errore = "") {
  $("stato").textContent = "Da configurare";
  $("filtri").hidden = true;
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

function disegnaFiltri() {
  const f = $("filtri");
  f.hidden = false;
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
  disegnaFiltri();
  const da = isoLocale(piuGiorni(0));
  const a = isoLocale(piuGiorni(GIORNI));
  const prossimi = dati.eventi.filter((e) => e.data >= da && e.data <= a);
  const settimana = prossimi.filter((e) => e.data <= isoLocale(piuGiorni(7)));
  const conta = (t) => settimana.filter((e) => e.tipo === t).length;

  let html = `<div class="riepilogo">
      <div class="verifica"><b>${conta("verifica")}</b><span>verifiche</span></div>
      <div class="interrogazione"><b>${conta("interrogazione")}</b><span>interrogazioni</span></div>
      <div class="compito"><b>${conta("compito")}</b><span>compiti</span></div>
    </div>
    <div class="stato" style="text-align:center;margin-top:6px">nei prossimi 7 giorni</div>`;

  const visibili = prossimi.filter((e) => filtro === "tutto" || e.tipo === filtro);
  if (!visibili.length) {
    html += `<div class="vuoto">Niente in programma nei prossimi ${GIORNI} giorni${filtro === "tutto" ? "" : " per questo filtro"}.</div>`;
  }
  const perGiorno = Map.groupBy ? Map.groupBy(visibili, (e) => e.data) : visibili.reduce((m, e) => m.set(e.data, [...(m.get(e.data) ?? []), e]), new Map());
  const ordine = { verifica: 0, interrogazione: 1, compito: 2, promemoria: 3 };
  for (const [giorno, voci] of perGiorno) {
    const [rel, data] = etichettaGiorno(giorno);
    voci.sort((x, y) => ordine[x.tipo] - ordine[y.tipo]);
    html += `<section class="giorno"><h2><span class="rel">${esc(rel)}</span><span class="data">${esc(data)}</span></h2>`;
    for (const e of voci) {
      html += `<article class="voce ${esc(e.tipo)}">
        <div class="riga1"><span class="tipo">${esc(NOMI[e.tipo] ?? e.tipo)}</span>${e.materia ? `<span class="materia">${esc(e.materia)}</span>` : ""}${e.ora ? `<span>${esc(e.ora)}</span>` : ""}</div>
        <p>${esc(e.testo)}</p>
        ${e.docente ? `<div class="chi">${esc(e.docente)}</div>` : ""}
      </article>`;
    }
    html += `</section>`;
  }
  html += `<footer><button id="esci">Dimentica la frase segreta su questo telefono</button></footer>`;
  $("contenuto").innerHTML = html;
  $("esci").onclick = () => {
    if (!confirm("Vuoi togliere la frase segreta da questo telefono?")) return;
    localStorage.removeItem(CHIAVE_LS);
    localStorage.removeItem(CACHE_LS);
    dati = null;
    mostraAccesso();
  };
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && dati) carica();
});
carica();
