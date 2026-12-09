// Codice condiviso fra il lettore (Node, su GitHub) e l'app sul telefono (browser).
// Usa solo Web Crypto, disponibile in entrambi.

const enc = new TextEncoder();
const dec = new TextDecoder();
const ITERAZIONI = 600000;

const b64 = (buf) => {
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s);
};
const daB64 = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));

async function chiave(frase, sale, iterazioni) {
  const base = await crypto.subtle.importKey("raw", enc.encode(frase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: sale, iterations: iterazioni },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** Cifra un oggetto con la frase segreta (AES-GCM, chiave PBKDF2). */
export async function cifra(oggetto, frase) {
  const sale = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await chiave(frase, sale, ITERAZIONI);
  const testo = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, enc.encode(JSON.stringify(oggetto)));
  return { v: 1, iterazioni: ITERAZIONI, sale: b64(sale), iv: b64(iv), dati: b64(testo) };
}

/** Decifra; lancia un errore se la frase è sbagliata. */
export async function decifra(pacchetto, frase) {
  const k = await chiave(frase, daB64(pacchetto.sale), pacchetto.iterazioni);
  const testo = await crypto.subtle.decrypt({ name: "AES-GCM", iv: daB64(pacchetto.iv) }, k, daB64(pacchetto.dati));
  return JSON.parse(dec.decode(testo));
}

const giorno = (s) => (typeof s === "string" ? s.slice(0, 10) : null);
const pulisci = (s) => String(s ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

/** Riconosce il tipo di un evento dal testo. */
export function tipoDaTesto(testo, predefinito) {
  const t = testo.toLowerCase();
  if (/interrog|\borale\b|orali\b/.test(t)) return "interrogazione";
  if (/verific|compito in classe|compiti in classe|\btest\b|prova scritta|prova di |\bprova\b|esercitazione scritta|simulazione/.test(t)) return "verifica";
  return predefinito;
}

/**
 * Estrae dalla dashboard di Argo i compiti (registro) e i promemoria
 * dei docenti (dove di solito si segnano verifiche e interrogazioni).
 */
export function estraiEventi(dashboard) {
  const eventi = [];
  const visti = new Set();
  const aggiungi = (e) => {
    const chiave = [e.data, e.tipo, e.materia, e.testo].join("|");
    if (!e.data || !e.testo || visti.has(chiave)) return;
    visti.add(chiave);
    eventi.push(e);
  };

  for (const r of dashboard.registro ?? []) {
    for (const c of r.compiti ?? []) {
      const testo = pulisci(c.compito);
      aggiungi({
        data: giorno(c.dataConsegna) ?? giorno(r.datGiorno),
        tipo: tipoDaTesto(testo, "compito"),
        materia: pulisci(r.materia),
        testo,
        docente: pulisci(r.docente),
        assegnato: giorno(r.datGiorno),
      });
    }
  }

  for (const p of dashboard.promemoria ?? []) {
    const testo = pulisci(p.desAnnotazioni);
    const ora = p.oraInizio && p.oraInizio !== "00:00" ? `${p.oraInizio}${p.oraFine ? "–" + p.oraFine : ""}` : "";
    aggiungi({
      data: giorno(p.datGiorno),
      tipo: tipoDaTesto(testo, "promemoria"),
      materia: "",
      testo,
      docente: pulisci(p.docente),
      ora,
    });
  }

  eventi.sort((a, b) => a.data.localeCompare(b.data) || a.tipo.localeCompare(b.tipo) || a.materia.localeCompare(b.materia));
  return eventi;
}
