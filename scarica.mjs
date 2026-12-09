// Legge il registro Argo (accesso didUP Famiglia) e scrive docs/dati.json cifrato.
// Gira su GitHub Actions. Credenziali e frase segreta arrivano dai "secrets" del repository.
// Uso locale di prova (senza Argo):  node scarica.mjs --demo

import { writeFile } from "node:fs/promises";
import { cifra, estraiEventi } from "./docs/core.js";

const CLIENT_ID = "72fd6dea-d0ab-4bb9-8eaa-3ac24c84886c";
const REDIRECT = "it.argosoft.didup.famiglia.new://login-callback";
const VERSIONE_APP = "1.27.0";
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
async function seguiFinoAlCodice(url, opzioni) {
  // Nei log (pubblici) scriviamo solo indirizzi generici, mai dati personali.
  const passi = [];
  let res = await chiama(url, opzioni);
  for (let i = 0; i < 10; i++) {
    const u = new URL(url);
    passi.push(`${res.status} ${u.host}${u.pathname}`);
    const loc = res.headers.get("location");
    if (!loc) break;
    const prossimo = new URL(loc, url).toString();
    if (prossimo.startsWith(REDIRECT)) return new URL(prossimo.replace(REDIRECT, "https://callback.local/")).searchParams;
    url = prossimo;
    res = await chiama(url);
  }
  const pagina = await res.text();
  console.error("Passaggi del login:\n  " + passi.join("\n  "));
  const titolo = pagina.match(/<title[^>]*>([^<]*)</i)?.[1]?.trim() ?? "";
  const messaggi = [...pagina.matchAll(/class="[^"]*(?:error|alert|danger|invalid)[^"]*"[^>]*>\s*([^<]{3,160})</gi)]
    .map((m) => m[1].trim()).filter(Boolean).slice(0, 3);
  console.error(`Pagina di risposta: "${titolo}"; messaggi: ${messaggi.map((m) => `"${m}"`).join(", ") || "nessuno"}`);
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
      authorization: `Bearer ${token.access_token}`,
      "x-date-exp-auth": formatta(token.scadenza),
    };
    if (body) headers["content-type"] = "application/json";
    if (loginData) {
      headers["x-auth-token"] = loginData.token;
      headers["x-cod-min"] = loginData.codMin;
    }
    const res = await fetch(`${BASE}/appfamiglia/api/rest/${percorso}`, {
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
  // Gli elementi segnati come cancellati ("D") non servono.
  for (const k of ["registro", "promemoria"]) dati[k] = (dati[k] ?? []).filter((x) => x.operazione !== "D");

  const classe = profilo.scheda?.classe ? `${profilo.scheda.classe.desDenominazione}${profilo.scheda.classe.desSezione}` : "";
  // Teniamo solo da tre giorni fa in avanti: il resto dell'anno non serve alla bacheca.
  const limite = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10);
  const eventi = estraiEventi(dati).filter((e) => e.data >= limite);
  return { nome: profilo.alunno?.nome ?? "", classe, eventi };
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
