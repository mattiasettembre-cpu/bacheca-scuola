// Motore dei materiali di studio (formato 2): stanze, sfida finale, "Ho perso il filo" e tutti i tipi di esercizio.
import * as PR from "./progressi.js";

const VOCE = "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// Testo dei materiali: si permettono solo pochi tag di formattazione.
const ricco = (s) => esc(s).replace(/&lt;(\/?)(b|i|mark|small|sub|sup)&gt;/g, "<$1$2>").replace(/&lt;br\s*\/?&gt;/g, "<br>");
const semplice = (s) => String(s ?? "").replace(/<[^>]+>/g, " ").replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, "").replace(/\s+/g, " ").trim();
const mescola = (n, seme) => {
  const a = [...Array(n).keys()];
  let s = seme;
  for (let i = n - 1; i > 0; i--) { s = (s * 9301 + 49297) % 233280; const j = Math.floor((s / 233280) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  if (n > 1 && a.every((v, i) => v === i)) a.push(a.shift());
  return a;
};
const hash = (s) => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

/**
 * Apre un materiale dentro `root`.
 * m: { id, titolo, logo, sub, lingua?, stanze?: [{ic,t,min,adesivo,passi}], passi?, boss?: {e,t,x,passi}, filo?: [{h,x}] }
 * opz: { quando: "domani"/..., chiudi(), stanzaIniziale }
 */
export function apri(root, m, opz = {}) {
  const S = { stanza: null, passo: 0, filo: false, vinte: 0, sapute: 0, ripeti: 0 };
  let ultimo = Date.now();
  const conStanze = Array.isArray(m.stanze) && m.stanze.length;
  reset();

  // Tempo di studio: conta il tempo fra un tocco e l'altro, al massimo 3 minuti per volta.
  function attivita() {
    const ora = Date.now();
    const d = (ora - ultimo) / 1000;
    if (document.visibilityState === "visible") PR.aggiungiSecondi(Math.min(d, 180));
    ultimo = ora;
  }
  const visib = () => { if (document.visibilityState === "visible") ultimo = Date.now(); else attivita(); };
  document.addEventListener("visibilitychange", visib);

  const lista = () => (S.stanza === null ? m.passi || [] : S.stanza === "boss" ? m.boss.passi : m.stanze[S.stanza].passi);
  const chiaveStanza = () => (S.stanza === null ? "p" : S.stanza === "boss" ? "boss" : "s" + S.stanza);
  const chiavePasso = (i = S.passo) => `${chiaveStanza()}.${i}`;
  const fatti = () => PR.P_().passi[m.id] || {};
  const stanzaFatta = (k) => !!(PR.P_().stanze[m.id] || {})[k];
  function reset() { Object.assign(S, { risposto: null, girata: false, mostrate: 1, ordine: [], err: null, sel: null, coppie: {}, riempiti: 0, oral: 0, checks: {} }); if (VOCE) speechSynthesis.cancel(); }

  function parla(testo, lingua) {
    if (!VOCE) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(semplice(testo));
    u.lang = lingua || "it-IT";
    u.rate = 0.95;
    const v = speechSynthesis.getVoices().find((x) => x.lang?.replace("_", "-").startsWith(u.lang.slice(0, 2)));
    if (v) u.voice = v;
    speechSynthesis.speak(u);
  }
  const btnVoce = (l) => (VOCE ? `<button type="button" class="say" data-a="parla">🔊 ${l || "Ascolta"}</button>` : "");

  function xpBar() {
    const xp = PR.xpTotale();
    return `<div class="xp">⭐ ${xp} punti<span class="bar"><i style="width:${xp % 200 / 2}%"></i></span></div>`;
  }

  function testa(titolo, indietro, sub = "") {
    return `<header class="top"><button type="button" class="back" data-a="${indietro}">‹ ${esc(indietro === "chiudi" ? "Indietro" : m.titolo)}</button><h1>${titolo}</h1>${sub ? `<div class="sub">${esc(sub)}</div>` : ""}${xpBar()}</header>`;
  }

  function percStanza(i, passi) {
    const k = "s" + i;
    return passi.length ? passi.filter((_, j) => fatti()[`${k}.${j}`]).length / passi.length : 0;
  }

  function elenco() {
    let c = `<div class="hint">Ogni stanza dura pochi minuti: finita una, ti guadagni un adesivo</div>`;
    m.stanze.forEach((s, i) => {
      const fatta = stanzaFatta("s" + i);
      const p = Math.round(100 * percStanza(i, s.passi));
      c += `<button type="button" class="room${fatta ? " done" : ""}" data-a="stanza" data-v="${i}"><span class="ic">${esc(s.ic || "📘")}</span><span class="tx"><b>Stanza ${i + 1} · ${esc(s.t)}</b><small>${s.min ? s.min + " minuti" : ""}${!fatta && p ? ` · ${p}% fatto` : ""}</small></span><span class="st">${fatta ? esc(s.adesivo || "⭐") : "›"}</span></button>`;
    });
    if (m.boss) {
      const vinto = stanzaFatta("boss");
      c += `<button type="button" class="room boss" data-a="stanza" data-v="boss"><span class="ic">${esc(m.boss.e || "👾")}</span><span class="tx"><b>Sfida finale · ${esc(m.boss.t)}</b><small>${m.boss.passi.length} domande per batterlo</small></span><span class="st">${vinto ? "🏆" : "›"}</span></button>`;
    }
    if (m.filo?.length) c += `<button type="button" class="lost" data-a="filo">🧭 Ho perso il filo</button>`;
    return testa(`${esc(m.logo || "📚")} ${esc(m.titolo)}`, "chiudi", m.sub) + `<main class="body">${c}</main>` + (S.filo ? filo() : "");
  }

  function filo() {
    return `<div class="pop" data-a="chiudifilo"><div class="sheet"><b>🧭 Riassunto per punti</b>${btnVoce("Ascolta")}<div class="sum">${m.filo.map((r) => `<div class="sec"><h6>${ricco(r.h)}</h6><p>${ricco(r.x)}</p></div>`).join("")}</div><button type="button" class="next" data-a="chiudifilo">Ok, riparto!</button></div></div>`;
  }

  function schermoStanza() {
    if (S.stanza === null) {
      return testa(`${esc(m.logo || "📚")} ${esc(m.titolo)}`, "chiudi", m.sub) + `<main class="body">${passo(lista())}${m.filo?.length ? `<button type="button" class="lost" data-a="filo">🧭 Ho perso il filo</button>` : ""}</main>` + (S.filo ? filo() : "");
    }
    const s = S.stanza === "boss" ? m.boss : m.stanze[S.stanza];
    const tit = S.stanza === "boss" ? `${esc(s.e || "👾")} ${esc(s.t)}` : `${esc(s.ic || "📘")} ${esc(s.t)}`;
    const intro = S.stanza === "boss" && S.passo === 0 && S.risposto === null ? `<div class="card dark"><div class="e">${esc(s.e || "👾")}</div><p>${ricco(s.x || "Rispondi giusto a tutte le domande per batterlo!")}</p></div>` : "";
    return testa(tit, "indietro") + `<main class="body">${intro}${passo(s.passi)}${m.filo?.length ? `<button type="button" class="lost" data-a="filo">🧭 Ho perso il filo</button>` : ""}</main>` + (S.filo ? filo() : "");
  }

  function fine(passi) {
    let premio;
    if (S.stanza === "boss") {
      const tutte = S.vinte === passi.length;
      premio = tutte
        ? `<div class="big">🏆</div><h2>Hai battuto ${esc(m.boss.t)}!</h2><p>${opz.quando ? `Sei pronto/a per ${esc(opz.quando)}.` : "Ottimo lavoro."}</p>`
        : `<div class="big">💪</div><h2>${S.vinte} su ${passi.length}</h2><p>Quasi! Ripassa le stanze e riprova: per batterlo servono tutte giuste.</p>`;
    } else if (S.stanza !== null) {
      const s = m.stanze[S.stanza];
      premio = `<div class="big">${esc(s.adesivo || "⭐")}</div><h2>Stanza completata!</h2><p>Nuovo adesivo nel tuo album.</p>`;
    } else {
      const tot = S.sapute + S.ripeti;
      premio = `<div class="big">🎉</div><h2>${m.ripasso ? "Ripasso finito!" : "Materiale completato!"}</h2>` +
        (tot ? `<p>Sai <b>${S.sapute} ${S.sapute === 1 ? "carta" : "carte"} su ${tot}</b>. ${S.ripeti ? "Quelle che non sai ancora tornano domani: si ripassa proprio quello che serve." : "Tutte! 🔥"}</p>` : "");
    }
    const torna = S.stanza !== null && conStanze ? "indietro" : "chiudi";
    return `<div class="win">${premio}<button type="button" class="next" data-a="${torna}">${torna === "indietro" ? "Torna alle stanze" : "Torna allo spazio"}</button></div>`;
  }

  function passo(passi) {
    if (S.passo >= passi.length) return fine(passi);
    const p = passi[S.passo];
    const dots = `<div class="dots">${passi.map((_, i) => `<i class="${i === S.passo ? "on" : fatti()[chiavePasso(i)] ? "ok" : ""}"></i>`).join("")}</div>`;
    const seme = hash(m.id + chiavePasso());
    let h = "";
    if (p.tipo === "card" || p.tipo === "move") {
      h = `<div class="card${p.tipo === "move" ? " move" : ""}">${p.tipo === "card" ? btnVoce() : ""}<div class="e">${esc(p.e || (p.tipo === "move" ? "🕺" : "💡"))}</div><h2>${ricco(p.t)}</h2><p>${ricco(p.x)}</p></div><button type="button" class="next" data-a="avanti">${p.tipo === "move" ? "Fatto! ✅" : "Avanti →"}</button>`;
    } else if (p.tipo === "quiz") {
      h = `<div class="card"><div class="e">❓</div><h2>${ricco(p.q)}</h2>${p.o.map((o, i) => {
        let c = "";
        if (S.risposto !== null) { if (i === p.a) c = " ok"; else if (i === S.risposto) c = " no"; }
        return `<button type="button" class="opt${c}" data-a="risp" data-v="${i}">${ricco(o)}</button>`;
      }).join("")}${S.risposto !== null ? `<div class="fb">${S.risposto === p.a ? "✅ Giusto! +10 punti. " : "💡 Quasi! "}${ricco(p.w || "")}</div>` : ""}</div>` +
        (S.risposto !== null ? `<button type="button" class="next" data-a="avanti">Avanti →</button>` : "");
    } else if (p.tipo === "flash") {
      const lingua = p.lingua || m.lingua;
      h = `<div class="card">${btnVoce(lingua && lingua !== "it-IT" ? "Pronuncia" : "")}<div class="e">🃏</div><h2>Flashcard: tocca per girarla</h2><button type="button" class="flip${S.girata ? " on" : ""}" data-a="gira"><span class="in"><span class="f">${ricco(p.f)}</span><span class="b">${ricco(p.b)}</span></span></button></div>` +
        (S.girata ? `<div class="two"><button type="button" class="next alt" data-a="ripeti">🔁 Non ancora</button><button type="button" class="next" data-a="laso">✅ La so</button></div>` : `<button type="button" class="next alt" data-a="salta">Salta →</button>`);
    } else if (p.tipo === "map") {
      h = `<div class="card"><div class="e">🧠</div><h2>${ricco(p.t)}</h2><div class="map"><div class="c">${ricco(p.c)}</div><div class="rami">${p.rami.map((r) => `<div><b>${ricco(r.h)}</b><span>${ricco(r.x)}</span></div>`).join("")}</div></div></div><button type="button" class="next" data-a="avanti">Avanti →</button>`;
    } else if (p.tipo === "sum") {
      h = `<div class="card">${btnVoce("Ascolta il riassunto")}<div class="e">📝</div><h2>${ricco(p.t)}</h2><div class="sum">${p.sezioni.map((s) => `<div class="sec"><h6>${ricco(s.h)}</h6><p>${ricco(s.x)}</p></div>`).join("")}</div></div><button type="button" class="next" data-a="avanti">Letto, avanti →</button>`;
    } else if (p.tipo === "reveal") {
      h = `<div class="card"><div class="e">${esc(p.e || "🧮")}</div><h2>${ricco(p.t)}</h2>${p.parti.slice(0, S.mostrate).map((x) => `<p class="parte">${ricco(x)}</p>`).join("")}</div>` +
        (S.mostrate < p.parti.length ? `<button type="button" class="next alt" data-a="mostra">Mostra il passo successivo</button>` : `<button type="button" class="next" data-a="avanti">Ho capito →</button>`);
    } else if (p.tipo === "order") {
      const finito = S.ordine.length === p.ev.length;
      const ord = finito ? p.ev.map((_, i) => i) : mescola(p.ev.length, seme);
      h = `<div class="card"><div class="e">⏳</div><h2>${ricco(p.t || "Metti in ordine")}</h2>${ord.map((i) => {
        const k = S.ordine.indexOf(i);
        return `<button type="button" class="ev${k >= 0 ? " ok" : ""}${S.err === i ? " shake" : ""}" data-a="ord" data-v="${i}"><span class="num">${k >= 0 ? k + 1 : ""}</span><span><b>${k >= 0 ? ricco(p.ev[i].a) : "Quando?"}</b>${ricco(p.ev[i].x)}</span></button>`;
      }).join("")}${finito ? `<div class="fb">✅ Perfetto! +10 punti. Ecco la linea del tempo in ordine.</div>` : `<p class="note">Tocca gli eventi dal primo all'ultimo</p>`}</div>${finito ? `<button type="button" class="next" data-a="avanti">Avanti →</button>` : ""}`;
    } else if (p.tipo === "match") {
      const tutte = Object.keys(S.coppie).length === p.c.length;
      h = `<div class="card"><div class="e">🧩</div><h2>${ricco(p.t || "Abbina")}</h2><div class="match"><div>${p.c.map((c, i) => `<button type="button" class="mt${S.coppie[i] ? " ok" : S.sel === i ? " sel" : ""}" data-a="msx" data-v="${i}">${ricco(c[0])}</button>`).join("")}</div><div>${mescola(p.c.length, seme).map((j) => `<button type="button" class="mt r${S.coppie[j] ? " ok" : ""}${S.err === j ? " shake" : ""}" data-a="mdx" data-v="${j}">${ricco(p.c[j][1])}</button>`).join("")}</div></div>` +
        (tutte ? `<div class="fb">✅ Tutte giuste! +10 punti</div>` : `<p class="note">${S.sel === null ? "Tocca una parola a sinistra, poi il suo significato" : "Ora tocca il significato giusto a destra"}</p>`) + `</div>` +
        (tutte ? `<button type="button" class="next" data-a="avanti">Avanti →</button>` : "");
    } else if (p.tipo === "fill") {
      const n = S.riempiti, finito = n === p.parole.length;
      const frase = p.testo.map((x) => (typeof x === "number" ? `<span class="blank${x < n ? " ok" : ""}">${x < n ? esc(p.parole[x]) : "…"}</span>` : ricco(x))).join("");
      const usate = (w) => p.parole.slice(0, n).filter((x) => x === w).length >= p.chips.filter((x) => x === w).length;
      h = `<div class="card"><div class="e">✏️</div><h2>${ricco(p.t || "Completa la frase")}</h2><p class="frase">${frase}</p>` +
        (finito ? `<div class="fb">✅ Completa! +10 punti</div>` : `<div class="chips">${p.chips.map((w) => `<button type="button" class="chip${usate(w) ? " used" : ""}${S.err === w ? " shake" : ""}" data-a="fill" data-v="${esc(w)}">${esc(w)}</button>`).join("")}</div><p class="note">Tocca le parole nell'ordine giusto</p>`) + `</div>` +
        (finito ? `<button type="button" class="next" data-a="avanti">Avanti →</button>` : "");
    } else if (p.tipo === "oral") {
      let c = `<div class="card oral"><div class="e">🎙️</div><h2>Allenamento interrogazione</h2><p class="q">${ricco(p.q)}</p>`;
      if (S.oral === 0) c += `<p>Rispondi <b>ad alta voce</b>, come se fossi alla cattedra. Prenditi tutto il tempo che ti serve: qui nessuno ti giudica 😉</p></div><button type="button" class="next" data-a="oral">Ho risposto: vedi i punti chiave</button>`;
      else if (S.oral === 1) c += `<p>Tocca i punti che hai detto:</p>${p.punti.map((x, i) => `<button type="button" class="chk${S.checks[i] ? " on" : ""}" data-a="chk" data-v="${i}"><i>${S.checks[i] ? "✓" : ""}</i>${ricco(x)}</button>`).join("")}</div><button type="button" class="next" data-a="oral">Valuta la mia risposta</button>`;
      else {
        const ok = p.punti.filter((_, i) => S.checks[i]).length, manca = p.punti.filter((_, i) => !S.checks[i]);
        c += `<div class="score"><b>${ok}/${p.punti.length}</b><span>${ok === p.punti.length ? "Risposta completa: ci sei! 🏆" : ok >= Math.ceil(p.punti.length * 0.6) ? "Ottima base! Aggiungi i punti mancanti e ci sei." : "Buon inizio: ripassa i punti qui sotto e riprova."}</span></div>` +
          (manca.length ? `<p><b>Da aggiungere la prossima volta:</b></p><ul class="miss">${manca.map((x) => `<li>${ricco(x)}</li>`).join("")}</ul>` : "") +
          (p.modello ? `<details class="modello"><summary>Leggi una risposta modello</summary><p>${ricco(p.modello)}</p></details>` : "") +
          `</div><div class="two"><button type="button" class="next alt" data-a="oralrifai">🔁 Riprova</button><button type="button" class="next" data-a="avanti">Avanti →</button></div>`;
      }
      h = c;
    } else {
      h = `<div class="card"><p>Questo passo non si può mostrare.</p></div><button type="button" class="next" data-a="avanti">Avanti →</button>`;
    }
    return dots + h;
  }

  function render() {
    const corpo = root.querySelector(".body");
    const y = corpo ? corpo.scrollTop : 0;
    const chiave = `${S.stanza}|${S.passo}`;
    root.innerHTML = conStanze && S.stanza === null ? elenco() : schermoStanza();
    const nuovo = root.querySelector(".body");
    if (nuovo) nuovo.scrollTop = chiave === root._k ? y : 0;
    root._k = chiave;
  }

  function sbaglio(v) { S.err = v; setTimeout(() => { S.err = null; render(); }, 450); }

  function completaPasso(passi) {
    PR.passoFatto(m.id, chiavePasso());
    S.passo++;
    reset();
    if (S.passo >= passi.length) {
      if (S.stanza === "boss") {
        if (S.vinte === passi.length) { PR.stanzaFatta(m.id, "boss", "🏆", m.boss.t); PR.punti(30, "sfida finale"); }
      } else if (S.stanza !== null) {
        if (!stanzaFatta("s" + S.stanza)) PR.punti(20, "stanza");
        const s = m.stanze[S.stanza];
        PR.stanzaFatta(m.id, "s" + S.stanza, s.adesivo || "⭐", s.t);
      } else PR.punti(10, "materiale");
    }
  }

  function apriStanza(v) {
    S.stanza = v === "boss" ? "boss" : +v;
    S.vinte = 0;
    reset();
    // Riparte dal primo passo non ancora fatto (la sfida finale riparte sempre da capo).
    const ps = lista();
    S.passo = 0;
    if (S.stanza !== "boss") { const i = ps.findIndex((_, j) => !fatti()[chiavePasso(j)]); S.passo = i < 0 ? 0 : i; }
  }

  function chiudi() {
    attivita();
    document.removeEventListener("visibilitychange", visib);
    if (VOCE) speechSynthesis.cancel();
    root.onclick = null;
    opz.chiudi?.();
  }

  root.onclick = (e) => {
    const b = e.target.closest("[data-a]");
    if (!b || !root.contains(b)) return;
    const a = b.dataset.a, v = b.dataset.v;
    const passi = lista(), p = passi[S.passo];
    if (a !== "chiudifilo" && a !== "parla") attivita();
    if (a === "chiudi") return chiudi();
    if (a === "indietro") { S.stanza = null; S.passo = 0; reset(); }
    else if (a === "stanza") apriStanza(v);
    else if (a === "filo") S.filo = true;
    else if (a === "chiudifilo") { if (e.target.closest(".sheet") && !e.target.closest(".next")) return; S.filo = false; }
    else if (a === "parla") {
      if (S.filo) return parla(m.filo.map((r) => `${r.h}. ${r.x}`).join(" "));
      if (!p) return;
      if (p.tipo === "flash") return parla(`${p.f}. ${S.girata ? p.b.split(/<br\s*\/?>/i)[0].replace(/·/g, ",") : ""}`, p.lingua || m.lingua);
      if (p.tipo === "sum") return parla(`${p.t}. ${p.sezioni.map((s) => `${s.h.replace(/^\d+\s*·\s*/, "")}. ${s.x}`).join(" ")}`);
      return parla(`${p.t ? p.t + ". " : ""}${p.x || ""}`);
    }
    else if (a === "risp") {
      if (S.risposto !== null) return;
      S.risposto = +v;
      const ok = +v === p.a;
      PR.risposta(m.id, chiavePasso(), ok);
      if (ok) { PR.punti(10, "quiz"); if (S.stanza === "boss") S.vinte++; }
    }
    else if (a === "gira") { S.girata = !S.girata; if (S.girata && !S.girataPunti) { PR.punti(2, "flashcard"); S.girataPunti = true; } }
    else if (a === "mostra") S.mostrate++;
    else if (a === "laso" || a === "ripeti") {
      const k = p.chiave || `${m.id}:${hash(p.f)}`;
      PR.flashcard(k, { mat: p.mat || m.id, f: p.f, b: p.b, lingua: p.lingua || m.lingua || "" }, a === "laso");
      if (a === "laso") { S.sapute++; PR.punti(3, "flashcard saputa"); } else S.ripeti++;
      S.girataPunti = false;
      completaPasso(passi);
    }
    else if (a === "avanti" || a === "salta") { if (p?.tipo === "move") PR.punti(2, "pausa"); S.girataPunti = false; completaPasso(passi); }
    else if (a === "ord") {
      const i = +v;
      if (S.ordine.includes(i)) return;
      if (i === S.ordine.length) { S.ordine.push(i); if (S.ordine.length === p.ev.length) PR.punti(10, "linea del tempo"); }
      else return sbaglio(i), render();
    }
    else if (a === "msx") { if (!S.coppie[+v]) S.sel = +v; }
    else if (a === "mdx") {
      const j = +v;
      if (S.coppie[j] || S.sel === null) return;
      if (j === S.sel) { S.coppie[j] = true; S.sel = null; if (Object.keys(S.coppie).length === p.c.length) PR.punti(10, "abbina"); }
      else return sbaglio(j), render();
    }
    else if (a === "fill") {
      if (v === p.parole[S.riempiti]) { S.riempiti++; if (S.riempiti === p.parole.length) PR.punti(10, "completa"); }
      else return sbaglio(v), render();
    }
    else if (a === "oral") {
      S.oral++;
      if (S.oral === 2) {
        const detti = Object.values(S.checks).filter(Boolean).length;
        PR.orale(m.id, chiavePasso(), detti, p.punti.length);
        PR.punti(5 * detti, "interrogazione");
      }
    }
    else if (a === "oralrifai") { S.oral = 0; S.checks = {}; }
    else if (a === "chk") S.checks[+v] = !S.checks[+v];
    render();
  };

  if (opz.stanzaIniziale !== undefined && conStanze) apriStanza(opz.stanzaIniziale);
  else if (!conStanze) { const ps = lista(); const i = ps.findIndex((_, j) => !fatti()[chiavePasso(j)]); S.passo = i < 0 || m.ripasso ? 0 : i; }
  render();
  return { chiudi };
}

/** Conta i passi di un materiale (per la percentuale). */
export const contaPassi = (m) => (m.stanze || []).reduce((n, s) => n + s.passi.length, 0) + (m.passi || []).length + (m.boss ? m.boss.passi.length : 0);
