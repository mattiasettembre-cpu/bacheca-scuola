// Legge il registro Argo (accesso didUP Famiglia) e scrive docs/dati.json cifrato.
// Gira su GitHub Actions. Credenziali e frase segreta arrivano dai "secrets" del repository.
// Uso locale di prova (senza Argo):  node scarica.mjs --demo

import { writeFile } from "node:fs/promises";
import { cifra, estraiEventi } from "./docs/core.js";

const CLIENT_ID = "72fd6dea-d0ab-4bb9-8eaa-3ac24c84886c";
const REDIRECT = "it.argosoft.didup.famiglia.new://login-callback";
const VERSIONE_APP = "4.1.0"; // didUP Famiglia Web
// Dal 17/11/2026 l'API dell'app (www.portaleargo.it/appfamiglia) risponde 503: si usa quella di didUP Famiglia Web.
const API = "https://didattica.portaleargo.it/famiglia/api/";
const BASE = "https://www.portaleargo.it";
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";

const env = process.env;
const demo = process.argv.includes("--demo");

function richiesto(nome) {
  const v = (env[nome] ?? "").trim();
  if (!v) throw new Error(`Manca il secret ${nome}: aggiungilo in Settings → Secrets and variables → Actions.`);
  return v;
}

// ---------- utilità ----------
const caratteri = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const casuale = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => caratteri[b % caratteri.length]).join("");
const b64url = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const p2 = (n, l = 2) => String(n).padStart(l, "0");
const formatta = (d) => {
  d = new Date(d);
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}.${p2(d.getMilliseconds(), 3)}`;
};

// Piccolo contenitore di cookie, sufficiente per il login.
const cookie = new Map(); // "dominio|nome" -> { dominio, nome, valore }
function salvaCookie(url, res) {
  const host = new URL(url).hostname;
  for (const riga of res.headers.getSetCookie?.() ?? []) {
    const [coppia, ...attr] = riga.split(";");
    const i = coppia.indexOf("=");
    if (i < 0) continue;
    const nome = coppia.slice(0, i).trim();
    const valore = coppia.slice(i + 1).trim();
    let dominio = host;
    for (const a of attr) {
      const [k, v] = a.split("=");
      if (k.trim().toLowerCase() === "domain" && v) dominio = v.trim().replace(/^\./, "");
    }
    cookie.set(`${dominio}|${nome}`, { dominio, nome, valore });
  }
}
function cookiePer(url) {
  const host = new URL(url).hostname;
  return [...cookie.values()]
    .filter((c) => host === c.dominio || host.endsWith("." + c.dominio))
    .map((c) => `${c.nome}=${c.valore}`)
    .join("; ");
}
async function chiama(url, opzioni = {}) {
  const headers = { "user-agent": UA, ...(opzioni.headers ?? {}) };
  const c = cookiePer(url);
  if (c) headers.cookie = c;
  const res = await fetch(url, { ...opzioni, headers, redirect: "manual" });
  salvaCookie(url, res);
  return res;
}
/** Segue i redirect finché non arriva all'indirizzo dell'app (che contiene il codice). */
const decodifica = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const attributo = (s, nome) => {
  const m = s.match(new RegExp(`\\b${nome}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? decodifica(m[1] ?? m[2] ?? m[3] ?? "") : undefined;
};
const SI = /accett|consent|allow|autorizz|confer|continu|prosegu|\bok\b|\bs[iì]\b/i;
const NO = /rifiut|neg|deny|reject|annull|cancel/i;

/** Trova nella pagina di consenso il modulo "accetta" e prepara l'invio. */
function moduloConsenso(html, base) {
  const scelte = [];
  for (const f of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    const campi = [];
    const bottoni = [];
    for (const m of f[2].matchAll(/<input\b([^>]*)>/gi)) {
      const nome = attributo(m[1], "name");
      if (!nome) continue;
      const tipo = (attributo(m[1], "type") ?? "text").toLowerCase();
      const valore = attributo(m[1], "value") ?? "";
      if (tipo === "submit") bottoni.push({ nome, valore, testo: valore });
      else if (tipo === "checkbox") campi.push([nome, valore || "on"]);
      else if (tipo === "radio") { if (/\bchecked\b/i.test(m[1])) campi.push([nome, valore]); }
      else campi.push([nome, valore]);
    }
    for (const m of f[2].matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)) {
      bottoni.push({ nome: attributo(m[1], "name"), valore: attributo(m[1], "value") ?? "", testo: m[2].replace(/<[^>]*>/g, " ").trim() });
    }
    const descr = (b) => `${b.testo} ${b.valore} ${b.nome ?? ""}`;
    const bottone = bottoni.find((b) => SI.test(descr(b)) && !NO.test(descr(b))) ?? (bottoni.length === 1 && !NO.test(descr(bottoni[0])) ? bottoni[0] : null);
    if (!bottone && bottoni.length) continue;
    if (bottone?.nome) campi.push([bottone.nome, bottone.valore]);
    scelte.push({
      azione: new URL(attributo(f[1], "action") || base, base).toString(),
      metodo: (attributo(f[1], "method") ?? "GET").toUpperCase(),
      campi,
      bottone: bottone ? bottone.testo || bottone.valore : "(nessuno)",
    });
  }
  return scelte[0] ?? null;
}

async function seguiFinoAlCodice(url, opzioni) {
  // Nei log (pubblici) scriviamo solo indirizzi e nomi dei campi, mai valori o dati personali.
  const passi = [];
  let inviati = 0;
  let res = await chiama(url, opzioni);
  for (let i = 0; i < 15; i++) {
    const u = new URL(url);
    passi.push(`${res.status} ${u.host}${u.pathname}`);
    const loc = res.headers.get("location");
    if (loc) {
      const prossimo = new URL(loc, url).toString();
      if (prossimo.startsWith(REDIRECT)) return new URL(prossimo.replace(REDIRECT, "https://callback.local/")).searchParams;
      url = prossimo;
      res = await chiama(url);
      continue;
    }
    if (res.status !== 200 || inviati >= 2 || !u.pathname.includes("consent")) break;
    const html = await res.text();
    // Pagina di conferma di Argo: un link "prosegui" porta all'ultimo passaggio del login.
    const link = html.match(/<a\b[^>]*data-auth-app-redirect[^>]*>/i);
    const href = link && attributo(link[0], "href");
    if (href) {
      inviati++;
      const prossimo = new URL(href, url).toString();
      passi.push(`   segue il link di conferma verso ${prossimo.startsWith(REDIRECT) ? "l'app" : new URL(prossimo).host + new URL(prossimo).pathname}`);
      if (prossimo.startsWith(REDIRECT)) return new URL(prossimo.replace(REDIRECT, "https://callback.local/")).searchParams;
      url = prossimo;
      res = await chiama(url);
      continue;
    }
    const modulo = moduloConsenso(html, url);
    if (!modulo) { res = new Response(html, { status: res.status }); break; }
    inviati++;
    const corpo = new URLSearchParams(modulo.campi).toString();
    passi.push(`   invio consenso: ${modulo.metodo} ${new URL(modulo.azione).pathname} campi [${modulo.campi.map((c) => c[0]).join(", ")}] pulsante "${modulo.bottone}"`);
    url = modulo.azione;
    res = modulo.metodo === "POST"
      ? await chiama(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: corpo })
      : await chiama(`${url}${url.includes("?") ? "&" : "?"}${corpo}`);
  }
  const pagina = await res.text();
  console.error("Passaggi del login:\n  " + passi.join("\n  "));
  const titolo = pagina.match(/<title[^>]*>([^<]*)</i)?.[1]?.trim() ?? "";
  const messaggi = [...pagina.matchAll(/class="[^"]*(?:error|alert|danger|invalid)[^"]*"[^>]*>\s*([^<]{3,160})</gi)]
    .map((m) => m[1].trim()).filter(Boolean).slice(0, 3);
  console.error(`Pagina di risposta: "${titolo}"; messaggi: ${messaggi.map((m) => `"${m}"`).join(", ") || "nessuno"}`);
  // Solo struttura della pagina (nessun testo libero che possa contenere dati personali).
  const tag = (re) => [...pagina.matchAll(re)].map((m) => m[0].replace(/\s+value\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "").slice(0, 140));
  console.error("Struttura: " + JSON.stringify({
    lunghezza: pagina.length,
    form: tag(/<form\b[^>]*>/gi),
    input: tag(/<input\b[^>]*>/gi),
    bottoni: [...pagina.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/gi)].map((m) => m[1].replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 40)),
    script: [...pagina.matchAll(/<script\b[^>]*src\s*=\s*["']?([^"'\s>]+)/gi)].map((m) => m[1].split("?")[0]),
    scriptInline: [...pagina.matchAll(/<script\b(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1].length),
    percorsi: [...new Set([...pagina.matchAll(/["'`](\/(?:auth|oauth2|appfamiglia)\/[^"'`?\s]*)/gi)].map((m) => m[1]))],
    parole: ["privacy", "condizioni", "termini", "informativa", "password", "scadut", "profil", "selezion", "consens", "autorizz", "accett", "javascript", "challenge", "fetch(", "submit"]
      .filter((p) => pagina.toLowerCase().includes(p)),
  }));
  throw new Error(`Login non riuscito (stato HTTP ${res.status}). Controlla codice scuola, nome utente e password.`);
}

// ---------- login OAuth (come l'app didUP Famiglia) ----------
async function login({ scuola, utente, password }) {
  const verifier = casuale(43);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const authUrl =
    `https://auth.portaleargo.it/oauth2/auth?redirect_uri=${encodeURIComponent(REDIRECT)}` +
    `&client_id=${CLIENT_ID}&response_type=code&prompt=login&state=${casuale(22)}&nonce=${casuale(22)}` +
    `&scope=${encodeURIComponent("openid offline profile user.roles argo")}` +
    `&code_challenge=${challenge}&code_challenge_method=S256`;

  const r1 = await chiama(authUrl);
  const loc1 = r1.headers.get("location");
  const loginChallenge = loc1 && new URL(loc1, authUrl).searchParams.get("login_challenge");
  if (!loginChallenge) throw new Error(`Argo non ha risposto come previsto alla richiesta di login (HTTP ${r1.status}).`);

  const parametri = await seguiFinoAlCodice(`${BASE}/auth/sso/login`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      challenge: loginChallenge,
      client_id: CLIENT_ID,
      famiglia_customer_code: scuola,
      login: "true",
      password,
      username: utente,
    }).toString(),
  });
  const code = parametri.get("code");
  if (!code) throw new Error("Login rifiutato da Argo: controlla le credenziali.");

  const rt = await fetch("https://auth.portaleargo.it/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": UA },
    body: new URLSearchParams({
      code,
      grant_type: "authorization_code",
      redirect_uri: REDIRECT,
      code_verifier: verifier,
      client_id: CLIENT_ID,
    }).toString(),
  });
  const token = await rt.json();
  if (token.error) throw new Error(`Token non ottenuto: ${token.error} ${token.error_description ?? ""}`);
  const scadenza = new Date(rt.headers.get("date") ?? Date.now());
  scadenza.setSeconds(scadenza.getSeconds() + token.expires_in);
  return { ...token, scadenza };
}

function creaApi(token) {
  let loginData;
  const api = async (percorso, body) => {
    const headers = {
      accept: "application/json",
      "argo-client-version": VERSIONE_APP,
      "os-type": "WEB",
      authorization: `Bearer ${token.access_token}`,
      "x-date-exp-auth": formatta(token.scadenza),
    };
    if (body) headers["content-type"] = "application/json";
    if (loginData) {
      headers["x-auth-token"] = loginData.token;
      headers["x-cod-min"] = loginData.codMin;
    }
    const res = await fetch(`${API}${percorso}`, {
      method: body ? "POST" : "GET",
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const testo = await res.text();
    let json;
    try { json = JSON.parse(testo); } catch { throw new Error(`Risposta non valida da ${percorso} (HTTP ${res.status}).`); }
    if (json.success === false) throw new Error(`Argo (${percorso}): ${json.msg ?? "errore"}`);
    return json;
  };
  api.impostaLogin = (d) => (loginData = d);
  return api;
}

// Riepilogo per capire cosa manda Argo. Il log è pubblico: solo nomi di campi, conteggi e date, mai testi.
function diagnosi(data, dati) {
  const date = (arr, k) => arr.map((x) => x?.[k]).filter((v) => typeof v === "string").map((v) => v.slice(0, 10)).sort();
  const riga = (arr, k) => { const d = date(arr, k); return d.length ? `${k} ${d[0]}…${d[d.length - 1]}` : ""; };
  console.log("Diagnosi: dati[] =", (data.dati ?? []).length, "| campi in data:", Object.keys(data).join(", "));
  for (const [k, v] of Object.entries(dati)) {
    if (!Array.isArray(v)) continue;
    const campi = v[0] && typeof v[0] === "object" ? Object.keys(v[0]).join(",") : "";
    const op = v.reduce((m, x) => ((m[x?.operazione ?? "-"] = (m[x?.operazione ?? "-"] ?? 0) + 1), m), {});
    console.log(`  ${k}: ${v.length} | op ${JSON.stringify(op)} | ${["datGiorno", "data", "dataConsegna", "datEvento"].map((c) => riga(v, c)).filter(Boolean).join(" | ")} | campi: ${campi.slice(0, 300)}`);
  }
  const reg = dati.registro ?? [];
  const compiti = reg.flatMap((r) => (r.compiti ?? []).map((c) => ({ ...c, datGiorno: r.datGiorno, op: r.operazione })));
  console.log(`  compiti nel registro: ${compiti.length} | ${riga(compiti, "dataConsegna")} | assegnati: ${riga(compiti, "datGiorno")} | campi compito: ${Object.keys(compiti[0] ?? {}).join(",")}`);
  const recenti = compiti.filter((c) => (c.datGiorno ?? "").slice(0, 10) >= "2026-12-14").map((c) => `${String(c.datGiorno).slice(0, 10)}→${String(c.dataConsegna ?? "-").slice(0, 10)} op=${c.op ?? "-"}`);
  console.log(`  compiti assegnati dal 14/12: ${recenti.join("  ")}`);
  const CASA = /per casa|a casa|compit|studiare|ripassare|svolgere|esercizi|leggere|pag\./i;
  const lezioni = reg.filter((r) => (r.datGiorno ?? "").slice(0, 10) >= "2026-12-14").map((r) => `${r.datGiorno.slice(0, 10)} ${r.pkMateria} compiti=${(r.compiti ?? []).length} attivitàConParoleCompito=${CASA.test(String(r.attivita ?? ""))}`);
  console.log(`  lezioni dal 14/12: ${lezioni.length}`);
}

async function leggiArgo() {
  const credenziali = {
    scuola: richiesto("ARGO_CODICE_SCUOLA"),
    utente: richiesto("ARGO_UTENTE"),
    password: richiesto("ARGO_PASSWORD"),
  };
  const token = await login(credenziali);
  const api = creaApi(token);

  const l = await api("login", { "lista-opzioni-notifiche": "{}", "lista-x-auth-token": "[]", clientID: casuale(163) });
  const loginData = l.data[0];
  api.impostaLogin(loginData);

  const profilo = (await api("profilo")).data;
  const dash = await api("dashboard/dashboard", {
    dataultimoaggiornamento: formatta(profilo.anno.dataInizio),
    opzioni: JSON.stringify(Object.fromEntries((loginData.opzioni ?? []).map((o) => [o.chiave, o.valore]))),
  });
  const dati = dash.data.dati[0];
  diagnosi(dash.data, dati);
  // Gli elementi segnati come cancellati ("D") non servono.
  for (const k of ["registro", "promemoria"]) dati[k] = (dati[k] ?? []).filter((x) => x.operazione !== "D");

  const classe = profilo.scheda?.classe ? `${profilo.scheda.classe.desDenominazione}${profilo.scheda.classe.desSezione}` : "";
  // Teniamo solo da tre giorni fa in avanti: il resto dell'anno non serve alla bacheca.
  const limite = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10);
  const eventi = estraiEventi(dati).filter((e) => e.data >= limite);
  // I promemoria non hanno la materia: la ricaviamo dal docente.
  const docenti = dati.listaDocentiClasse ?? [];
  for (const e of eventi) {
    if (e.materia || !e.docente) continue;
    const d = docenti.find((x) => x.desCognome && e.docente.toUpperCase().includes(x.desCognome.toUpperCase()));
    if (d?.materie?.length) e.materia = d.materie.join(" / ");
  }
  // Lezioni recenti (cifrate insieme al resto): servono a controllare i compiti scritti nelle "attività".
  const daSett = new Date(Date.now() - 10 * 864e5).toISOString().slice(0, 10);
  const lezioniRecenti = (dati.registro ?? []).filter((r) => (r.datGiorno ?? "").slice(0, 10) >= daSett)
    .map((r) => ({ data: r.datGiorno.slice(0, 10), materia: r.materia, docente: r.docente, attivita: r.attivita, compiti: r.compiti }));
  return { nome: profilo.alunno?.nome ?? "", classe, eventi, lezioniRecenti };
}

function datiDemo() {
  const g = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  return {
    nome: "Demo", classe: "3A",
    eventi: [
      { data: g(0), tipo: "compito", materia: "MATEMATICA", testo: "Pag. 112 es. 4-9", docente: "Rossi Anna" },
      { data: g(1), tipo: "verifica", materia: "", testo: "Verifica di storia: Rivoluzione francese", docente: "Bianchi Luca", ora: "09:00–10:00" },
      { data: g(1), tipo: "compito", materia: "INGLESE", testo: "Read pp. 40-41 and answer the questions", docente: "Verdi Sara" },
      { data: g(2), tipo: "interrogazione", materia: "", testo: "Interrogazioni di scienze (gruppo 2)", docente: "Neri Paolo" },
      { data: g(4), tipo: "promemoria", materia: "", testo: "Uscita didattica al museo: portare il pranzo", docente: "Rossi Anna" },
      { data: g(6), tipo: "verifica", materia: "", testo: "Compito in classe di matematica: equazioni", docente: "Rossi Anna" },
    ],
  };
}

const contenuto = demo ? datiDemo() : await leggiArgo();
contenuto.aggiornato = new Date().toISOString();
const frase = demo ? env.CHIAVE_BACHECA || "demo" : richiesto("CHIAVE_BACHECA");
await writeFile(new URL("./docs/dati.json", import.meta.url), JSON.stringify(await cifra(contenuto, frase)));
const conta = (t) => contenuto.eventi.filter((e) => e.tipo === t).length;
console.log(`Fatto: ${contenuto.eventi.length} voci (compiti ${conta("compito")}, verifiche ${conta("verifica")}, interrogazioni ${conta("interrogazione")}, promemoria ${conta("promemoria")}).`);
