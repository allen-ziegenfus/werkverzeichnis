/**
 * Fehlersuche (#288): ein Protokoll im Browser, je Browser eingeschaltet
 * (localStorage), damit Fehler wie #279/#287 ohne HAR-Datei zu finden sind.
 * Nichts verlässt den Browser; kopiert wird nur auf Knopfdruck.
 *
 * Eingeschaltet kommen ins Protokoll: alles aus der Konsole (auch das
 * Debug-Protokoll des Firestore-SDK und die Zeiten aus messen.js), unbehandelte
 * Fehler und die eigenen Ereignisse (`protokoll(...)`). Ausgeschaltet tut
 * `protokoll` nichts, die Konsole bleibt unberührt.
 *
 * Bereinigt wird jeder Eintrag: E-Mail-Adressen gekürzt, Tokens, Schlüssel und
 * Signaturen ersetzt.
 */
const SCHALTER = "fehlersuche";
const HOECHSTENS = 2000;
const LAENGE = 4000;

export const fehlersucheAn = (() => {
  try { return localStorage.getItem(SCHALTER) === "1"; } catch { return false; }
})();

/** Ein- oder ausschalten; gilt ab dem Neuladen, damit alles von Anfang an im Protokoll steht. */
export function fehlersucheSetzen(an) {
  try { if (an) localStorage.setItem(SCHALTER, "1"); else localStorage.removeItem(SCHALTER); } catch {}
  location.reload();
}

export function bereinigen(text) {
  return text
    .replace(/(Bearer)(\s|%20|\+)+[\w.~+/=%-]+/gi, "$1 ‹token›")
    .replace(/eyJ[\w-]+(?:\.[\w-]*){0,2}/g, "‹token›")   // auch angeschnitten
    .replace(/ya29\.[\w.-]+/g, "‹token›")
    .replace(/AIza[\w-]{30,}/g, "‹schlüssel›")
    // Parameter signierter URLs, auch als \u0026/\u003d in rohem JSON.
    .replace(/((?:[?&]|\\u0026)(?:X-Goog-[\w-]+|access_token|id_token|token|key|signature|Signature|Expires)(?:=|\\u003d))[^&\s"'\\]+/g, "$1‹…›")
    .replace(/\b[0-9a-f]{64,}\b/g, "‹…›")   // lange Hex-Folgen: Signaturen
    .replace(/([\w.%+-])[\w.%+-]*(?:@|%40)([\w-]+(?:\.[\w-]+)+)/g, "$1…@$2");
}

const eintraege = [];
const hoerer = new Set();
let nummer = 0;
// Wächst bei jeder Änderung, auch wenn der Ring voll ist oder geleert wird: der Schnappschuss für React.
let stand = 0;

const fehlerText = e => `${e.name}: ${e.message}${e.code ? ` (${e.code})` : ""}${e.stack ? `\n${e.stack}` : ""}`;
function alsText(x) {
  if (typeof x === "string") return x;
  if (x instanceof Error) return fehlerText(x);
  try {
    return JSON.stringify(x, (_, v) => typeof v === "bigint" ? String(v) : v instanceof Error ? fehlerText(v) : v) ?? String(x);
  } catch { return String(x); }
}

// Gebündelt benachrichtigen: Das SDK schreibt im Debug-Modus viele Zeilen
// hintereinander, und ein console.* mitten im Rendern soll kein Update auslösen.
let geplant = false;
function melden() {
  stand++;
  if (geplant) return;
  geplant = true;
  queueMicrotask(() => { geplant = false; for (const h of hoerer) h(); });
}

function eintragen(art, teile) {
  // Erst grob kürzen (große Antworten), dann bereinigen, dann genau: So bleibt kein angeschnittenes Geheimnis.
  let text = bereinigen(teile.map(alsText).join(" ").slice(0, 2 * LAENGE));
  if (text.length > LAENGE) text = text.slice(0, LAENGE) + " …";
  eintraege.push({ nr: ++nummer, zeit: new Date().toISOString(), art, text });
  if (eintraege.length > HOECHSTENS) eintraege.splice(0, eintraege.length - HOECHSTENS);
  melden();
}

/** Ein eigenes Ereignis, z. B. protokoll("speichern", "works/x", { lastChange }). */
export function protokoll(art, ...teile) {
  if (fehlersucheAn) eintragen(art, teile);
}

/** Das Wichtigste eines Firestore-Snapshots fürs Protokoll (ohne die Daten selbst). */
export function snapshot(snap) {
  if (!snap?.exists?.()) return { da: false, cache: snap?.metadata?.fromCache };
  const ms = snap.get("updatedAt")?.toMillis?.();
  return {
    da: true, cache: snap.metadata?.fromCache, ausstehend: snap.metadata?.hasPendingWrites,
    updatedAt: ms && new Date(ms).toISOString(), lastChange: snap.get("lastChange"),
  };
}

export const protokollEintraege = () => eintraege;
export const protokollStand = () => stand;
export const protokollAbonnieren = h => { hoerer.add(h); return () => hoerer.delete(h); };
export function protokollLeeren() { eintraege.length = 0; melden(); }
export const protokollText = () => [
  `Fehlersuche ${new Date().toISOString()} · ${location.pathname}${location.search} · ${navigator.userAgent}`,
  ...eintraege.map(e => `${e.zeit} ${e.art} ${e.text}`),
].join("\n");

if (fehlersucheAn) {
  for (const stufe of ["debug", "log", "info", "warn", "error"]) {
    const original = console[stufe].bind(console);
    console[stufe] = (...args) => { original(...args); try { eintragen(`konsole.${stufe}`, args); } catch {} };
  }
  addEventListener("error", e => eintragen("fehler", [e.error ?? e.message, e.filename ? `${e.filename}:${e.lineno}` : ""]));
  addEventListener("unhandledrejection", e => eintragen("fehler", ["unbehandelt:", e.reason]));
  eintragen("start", [location.href]);
}
