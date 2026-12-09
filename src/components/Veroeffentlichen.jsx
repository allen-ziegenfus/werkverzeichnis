import { useEffect, useMemo, useRef, useState } from "react";
import {
  addDoc, collection, deleteField, doc, limit, onSnapshot, orderBy, query, runTransaction,
  serverTimestamp, where,
} from "firebase/firestore";
import { db } from "./firebaseClient.js";
import { marked } from "marked";
import { feldNamen, gleicherWert, werkWert, mitFrueher, nichtZuruecknehmbar } from "./werkFeld.js";
import { felderVon } from "../werkverzeichnis/felder.js";
import { einstellungsAenderungen } from "./einstellungsNamen.js";
import { wann } from "./zeit.js";
import { veroeffentlichenKnopf } from "./knoepfe.js";
import { client } from "./abfragen.js";

/**
 * Änderungen gehen erst online, wenn jemand auf Veröffentlichen drückt: Das legt
 * eine Anfrage an, und gcf/publish.js baut und deployt die Seite (cloudbuild.yaml).
 * Die Liste folgt den Anfragen live.
 */

export const STATUS = {
  angefordert: "angefordert", wartet: "wartet auf laufenden Build", läuft: "läuft …",
  fertig: "veröffentlicht", fehler: "fehlgeschlagen",
};
export const FARBE = { fertig: "text-green-700", fehler: "text-red-700" };
export const LAEUFT = ["angefordert", "wartet", "läuft"];
/** Dreht sich, solange eine Veröffentlichung läuft (#86); `dunkel` für dunklen Grund (#278). */
export const Dreht = ({ dunkel = false }) => <span aria-hidden="true" className={"inline-block w-3 h-3 mr-1.5 align-[-1px] rounded-full border-2 animate-spin motion-reduce:[animation-duration:3s] "
  + (dunkel ? "border-stone-600 border-t-stone-200" : "border-gray-300 border-t-gray-700")} />;
export const HOECHSTENS = 100;
export const NOTIZ_LAENGE = 500;   // wie in firestore.rules
export const anzahl = n => n > HOECHSTENS ? `über ${HOECHSTENS}` : n;
const zeit = t => t?.toMillis() ?? Infinity;   // noch ohne Serverzeit: gerade eben
export const SEITENFELDER = { titel: "Titel", kategorie: "Ort", reihenfolge: "Reihe", text: "Text" };
// Seitentexte so, wie die Website sie zeigt (marked wie in build_data.ts): Was der
// Editor beim Laden umschreibt, etwa Leerzeilen oder Listenzeichen, zählt nicht (#132).
const html = t => marked.parse(t ?? "");
/** Die Felder, in denen sich zwei Fassungen einer Seite sichtbar unterscheiden. */
export const seitenUnterschiede = (a, b) => Object.keys(SEITENFELDER)
  .filter(k => k === "text" ? a[k] !== b[k] && html(a[k]) !== html(b[k]) : a[k] !== b[k]);
export const seitenGleich = (a, b) => (!a && !b) || (!!a && !!b && !seitenUnterschiede(a, b).length);

/**
 * Was netto seit der letzten Veröffentlichung geändert ist (#67): je Werk der
 * Stand vor dem ersten Eintrag gegen den nach dem letzten, je Feld. Felder, die
 * wieder beim veröffentlichten Wert sind, zählen nicht; ein Werk ohne solche
 * Felder fällt heraus. Ebenso Seiten, über ihre ganzen Fassungen.
 *
 * Die Inv. Nr. ändert sich nie und steht nicht in `felder`; steht sie mit
 * from: null im Verlauf, ist das Werk seitdem angelegt (`angelegt`, #179). Ein
 * angelegtes Werk zählt auch ohne weitere Felder, ausgeblendet nicht (#283).
 */
export function netto(history, seitenverlauf) {
  const werke = new Map();
  for (const h of [...history].sort((a, b) => zeit(a.at) - zeit(b.at))) {
    const w = werke.get(h.work) ?? { werk: h.work, felder: {}, von: new Set() };
    for (const [f, c] of Object.entries(h.changes ?? {})) {
      if (f === "InvNr") { if (c.from == null) w.angelegt = true; continue; }
      w.felder[f] = { from: f in w.felder ? w.felder[f].from : c.from ?? null, to: c.to ?? null };
    }
    w.von.add(h.by);
    w.t = h.at;
    werke.set(h.work, w);
  }
  for (const w of werke.values()) {
    for (const [f, c] of Object.entries(w.felder)) if (gleicherWert(c.from, c.to)) delete w.felder[f];
  }

  const seiten = new Map();
  for (const e of [...seitenverlauf].sort((a, b) => zeit(a.at) - zeit(b.at))) {
    const s = seiten.get(e.seite) ?? { seite: e.seite, vorher: e.vorher, von: new Set() };
    s.nachher = e.nachher;
    s.von.add(e.by);
    s.t = e.at;
    seiten.set(e.seite, s);
  }
  return {
    // Nur frueher geändert (hin und zurück verschoben, #413): auf der Website ändert sich nichts.
    werke: [...werke.values()].filter(w => w.angelegt ? !w.felder.ausgeblendet?.to
      : Object.keys(w.felder).some(f => !nichtZuruecknehmbar(f))),
    seiten: [...seiten.values()].filter(s => !seitenGleich(s.vorher, s.nachher)),
  };
}

/** Was an einem Werk aus netto() geändert ist, für Listen: „angelegt“ oder die Felder. */
export const werkAenderung = (w, werkFeld) =>
  [w.angelegt && "angelegt", ...Object.keys(w.felder).map(werkFeld)].filter(Boolean).join(", ");

/**
 * Setzt die netto geänderten Felder eines Werks (aus netto()) auf ihren Wert
 * davor zurück, als neue Änderung mit Verlaufseintrag. Felder, deren Wert sich
 * inzwischen noch einmal geändert hat, bleiben. Gibt die zurückgesetzten Felder.
 * Ein seitdem angelegtes Werk wird außerdem ausgeblendet, wenn es danach nicht
 * mehr geändert wurde: Löschen erlauben die Regeln nicht, die Inv. Nr. bleibt
 * vergeben (#283).
 */
export async function werkZuruecksetzen(kuenstlerId, ich, w) {
  const ref = doc(db, "artists", kuenstlerId, "works", w.werk);
  const eintrag = doc(collection(db, "artists", kuenstlerId, "history"));
  return runTransaction(db, async tx => {
    const daten = (await tx.get(ref)).data() ?? {};
    // Nach Inhalt: Bilder sind Listen, die nie === sind (#275).
    let zurueck = Object.entries(w.felder).filter(([f, c]) => !nichtZuruecknehmbar(f) && gleicherWert(daten[f] ?? null, c.to));
    // Vorher gab es das angelegte Werk nicht: ausblenden. from/to wie in w.felder, also vom Ziel aus.
    // Nur, wenn seit dem letzten Eintrag aus netto() nichts mehr am Werk geschrieben wurde: Ein
    // seitdem erneut geändertes Werk ist gepflegt und bleibt. Jeder Schreibvorgang setzt updatedAt
    // mit derselben Serverzeit wie sein Verlaufseintrag.
    const unberuehrt = (daten.updatedAt?.toMillis() ?? 0) <= zeit(w.t);
    if (w.angelegt && unberuehrt && !daten.ausgeblendet) {
      zurueck = [...zurueck.filter(([f]) => f !== "ausgeblendet"), ["ausgeblendet", { from: true, to: daten.ausgeblendet ?? null }]];
    }
    if (!zurueck.length) return [];
    // Zurück in die alte Werkgruppe: Die bisherige leitet dann weiter (#413).
    const werte = mitFrueher(daten, Object.fromEntries(zurueck.map(([f, c]) => [f, c.from ?? null])));
    tx.set(eintrag, { work: w.werk, by: ich, at: serverTimestamp(), zurueckgesetzt: true,
      changes: Object.fromEntries(Object.entries(werte).map(([f, v]) => [f, { from: daten[f] ?? null, to: v }])) });
    tx.update(ref, {
      ...Object.fromEntries(Object.entries(werte).map(([f, v]) => [f, v ?? deleteField()])),
      updatedAt: serverTimestamp(),
      lastChange: eintrag.id,
    });
    return zurueck.map(([f]) => f);
  });
}

/** Der Stand der Veröffentlichung, live; geteilt von Verwaltung und Werkzeugleiste. */
export function useVeroeffentlichung(kuenstlerId, ich) {
  const [liste, setListe] = useState();
  const [zuletzt, setZuletzt] = useState();  // null: nie veröffentlicht
  const [aenderungen, setAenderungen] = useState();
  const [fehler, setFehler] = useState();
  const [felder, setFelder] = useState(); // Feldliste der Werke, für die Namen (#257)
  const sammlung = collection(db, "artists", kuenstlerId, "veroeffentlichungen");

  useEffect(() => onSnapshot(query(sammlung, orderBy("angefordert", "desc"), limit(5)),
    snap => setListe(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
    e => setFehler(e.message)), [kuenstlerId]);

  // Welchen Stand der letzte erfolgreiche Build gelesen hat; eigens abgefragt,
  // denn er kann älter sein als die fünf gelisteten Anfragen. `gelesen` meldet
  // der Build selbst (#67); ältere Anfragen haben nur `gestartet`, das etwas zu
  // früh liegt: Was kurz danach gespeichert wurde, ist schon online.
  useEffect(() => onSnapshot(query(sammlung, where("status", "==", "fertig"), orderBy("gestartet", "desc"), limit(1)),
    snap => {
      setZuletzt(snap.docs[0]?.get("gelesen") ?? snap.docs[0]?.get("gestartet") ?? null);
      // Neuer Stand online: die Werktabelle liest neu, was die Website zeigt (#248).
      client.invalidateQueries({ queryKey: ["veroeffentlicht"] });
    },
    e => setFehler(e.message)), [kuenstlerId]);

  // Änderungen seitdem, live, damit das Speichern einer Seite sie aktualisiert;
  // höchstens HOECHSTENS + 1 werden gelesen.
  useEffect(() => {
    if (zuletzt === undefined) return;
    setAenderungen({});
    const seit = (c, feld, nachsichtig = false) => onSnapshot(
      query(collection(db, "artists", kuenstlerId, c), ...(zuletzt ? [where(feld, ">", zuletzt)] : []),
        orderBy(feld, "desc"), limit(HOECHSTENS + 1)),
      snap => setAenderungen(a => ({ ...a, [c]: snap.docs.map(d => ({ id: d.id, ...d.data() })) })),
      // Bildeinträge dürfen erst die Regeln aus #4 lesen; bis die deployt sind, ohne sie.
      e => nachsichtig ? setAenderungen(a => ({ ...a, [c]: [] })) : setFehler(e.message));
    // Die Einstellungen der Künstler:in (Titel, Copyright) baut catalog.ts mit ein.
    // updatedAt ändert sich auch bei Rollen; dann zählt eine Änderung zu viel.
    const einstellungen = onSnapshot(doc(db, "artists", kuenstlerId), d => {
      setFelder(felderVon(d.data()));
      const t = d.get("updatedAt");
      setAenderungen(a => ({ ...a, einstellungen:
        t && (!zuletzt || t.toMillis() > zuletzt.toMillis()) ? [{ id: "einstellungen", updatedAt: t }] : [] }));
    }, e => setFehler(e.message));
    // Seiten über ihren Verlauf (#41), damit auch gelöschte zählen (#2).
    // Bilder, die die Bildfunktion erst nach dem letzten Build fertig hatte (#4).
    // Was an den Einstellungen geändert ist, im Einzelnen aus ihrem Verlauf (#325).
    const beenden = [seit("history", "at"), seit("seitenverlauf", "at"), seit("werkgruppen", "updatedAt"),
      seit("medien", "erstellt", true), seit("einstellungsverlauf", "at"), einstellungen];
    return () => beenden.forEach(f => f());
  }, [kuenstlerId, zuletzt]);

  const geladen = ["history", "seitenverlauf", "werkgruppen", "medien", "einstellungsverlauf", "einstellungen"].every(c => aenderungen?.[c] !== undefined);
  // Mehr als HOECHSTENS Einträge sind nicht alle gelesen; dann nur „über …“.
  // Ohne den Einstellungsverlauf: Er beschreibt nur, er wird nicht zurückgesetzt.
  const zuViele = geladen && Object.entries(aenderungen).some(([c, l]) => c !== "einstellungsverlauf" && l.length > HOECHSTENS);
  // Unvollständig gelesen ergäbe netto() einen falschen veröffentlichten Stand,
  // und Zurücksetzen schriebe ihn ins Werk.
  const n = geladen && !zuViele && netto(aenderungen.history, aenderungen.seitenverlauf);
  const offen = !geladen ? undefined : zuViele ? HOECHSTENS + 1
    : n.werke.length + n.seiten.length + aenderungen.werkgruppen.length + aenderungen.medien.length
      + aenderungen.einstellungen.length;
  // „wartet“ heißt: Ein Build läuft schon, diese Anfrage kommt danach.
  const beschaeftigt = liste?.some(v => LAEUFT.includes(v.status));

  /** Legt die Anfrage an; eine Notiz (#48) wird nur mitgeschickt, wenn es eine gibt. */
  async function veroeffentlichen(notiz = "") {
    setFehler(undefined);
    notiz = notiz.trim();
    try {
      await addDoc(sammlung, { von: ich, angefordert: serverTimestamp(), status: "angefordert",
        ...(notiz ? { notiz } : {}) });
      return true;
    } catch (e) {
      setFehler(e.code === "permission-denied" ? "Von den Regeln abgelehnt." : e.message);
      return false;
    }
  }

  /** Setzt ein Werk auf den veröffentlichten Stand zurück (werkZuruecksetzen). */
  async function zuruecksetzen(w) {
    setFehler(undefined);
    try {
      return await werkZuruecksetzen(kuenstlerId, ich, w);
    } catch (e) {
      setFehler(e.code === "permission-denied" ? "Von den Regeln abgelehnt." : e.message);
    }
  }

  return { liste, zuletzt, aenderungen: geladen ? aenderungen : undefined, netto: n || undefined, zuViele, offen, fehler, felder,
    beschaeftigt, veroeffentlichen, zuruecksetzen };
}

/**
 * Der Stand für Werkzeugleiste und Verwaltungskopf: offene Änderungen, läuft,
 * fehlgeschlagen oder alles veröffentlicht, mit dem Knopf für Admins. Ein Klick
 * auf den Stand klappt die Einzelheiten auf (Tafel), nach oben in der Leiste
 * unten, nach unten im Kopf. „Veröffentlichen“ klappt sie mit einem Feld für
 * eine Notiz auf; erst der Knopf dort legt die Anfrage an. `dunkel` für den
 * dunklen Kopf der Verwaltung (#278), „Alles veröffentlicht“ dort rosa wie in
 * Horsts Entwurf; die Tafel bleibt hell.
 */
export function Stand({ kuenstlerId, ich, erlaubt, darfWerke = false, darfSeiten = false, nachOben = false, dunkel = false, className = "" }) {
  const v = useVeroeffentlichung(kuenstlerId, ich);
  const { liste, offen: n, fehler, beschaeftigt, veroeffentlichen } = v;
  const letzte = liste?.[0];
  // Ohne Änderungen seit dem letzten Build ist der Knopf aus (#4); nach einem
  // Fehler bleibt er an. Für den Notfall (z. B. ein kaputter Build nach Push)
  // bietet die Tafel „Trotzdem veröffentlichen“.
  const nichtsZuTun = n === 0 && letzte?.status !== "fehler";
  const [auf, setAuf] = useState(false);
  const [fragen, setFragen] = useState(false);   // Tafel mit Notizfeld
  const ref = useRef();
  const rot = dunkel ? "text-red-400" : "text-red-700";
  // Fehler mit Zeichen, nicht nur rot: im dunklen Kopf liegt Rot nah am Rosa von
  // „Alles veröffentlicht“. FE0E: als Schrift, nicht als buntes Emoji (Safari).
  const warnung = <span aria-hidden="true">{"\u26A0\uFE0E "}</span>;

  useEffect(() => {
    if (!auf) { setFragen(false); return; }
    const schliessen = e => { if (e.key === "Escape" || (e.type === "pointerdown" && !ref.current.contains(e.target))) setAuf(false); };
    document.addEventListener("pointerdown", schliessen);
    document.addEventListener("keydown", schliessen);
    return () => {
      document.removeEventListener("pointerdown", schliessen);
      document.removeEventListener("keydown", schliessen);
    };
  }, [auf]);

  return (
    <span ref={ref} className={`relative flex items-center gap-2 ${className}`}>
      <button className="hover:underline text-left" aria-expanded={auf} onClick={() => setAuf(!auf)}>
        {fehler ? <span className={rot}>{warnung}{fehler}</span>
          : beschaeftigt ? <span><Dreht dunkel={dunkel} />Veröffentlichung läuft …</span>
          : letzte?.status === "fehler" ? <span className={rot}>{warnung}Letzte Veröffentlichung fehlgeschlagen</span>
          : n === undefined ? <span>…</span>
          : n === 0 ? <span className={dunkel ? "text-pink-400" : "text-green-700"}>Alles veröffentlicht</span>
          : <span>● {anzahl(n)} offene Änderung{n === 1 ? "" : "en"}</span>}
        {" "}<span className={dunkel ? "text-stone-400" : "text-gray-600"}>{auf === nachOben ? "▾" : "▴"}</span>
      </button>
      {erlaubt && (
        <button className={veroeffentlichenKnopf} onClick={() => { setAuf(true); setFragen(true); }}
                disabled={!liste || (auf && fragen) || nichtsZuTun}
                title={nichtsZuTun ? "Keine offenen Änderungen" : undefined}>Veröffentlichen</button>
      )}
      {auf && (
        <div className={"absolute z-50 w-[min(32rem,calc(100vw-2rem))] max-h-[60vh] overflow-auto p-3 "
          + "bg-white text-black border border-gray-400 rounded shadow-lg text-sm "
          + (nachOben ? "bottom-full left-0 mb-2" : "top-full right-0 mt-2")}>
          {fragen && <Notiz {...v} fertig={() => setAuf(false)} />}
          <Tafel {...v} darfWerke={darfWerke} darfSeiten={darfSeiten}
                 trotzdem={erlaubt && nichtsZuTun && !fragen ? () => setFragen(true) : undefined} />
        </div>
      )}
    </span>
  );
}

/** Notiz eingeben und die Anfrage abschicken. */
function Notiz({ veroeffentlichen, beschaeftigt, fertig }) {
  const [notiz, setNotiz] = useState("");
  const [sendet, setSendet] = useState(false);
  async function senden(e) {
    e.preventDefault();
    setSendet(true);
    if (await veroeffentlichen(notiz)) fertig();
    else setSendet(false);
  }
  return (
    <form className="mb-3 pb-3 border-b space-y-2" onSubmit={senden}>
      <label className="block">
        <span className="font-bold">Notiz (freiwillig)</span>
        <input className="border border-gray-400 rounded p-1 w-full bg-white text-black" autoFocus maxLength={NOTIZ_LAENGE}
               placeholder="z. B. Neue Werkgruppe" value={notiz}
               onChange={e => setNotiz(e.target.value)} />
      </label>
      <div className="flex items-center gap-2">
        <button className={veroeffentlichenKnopf} disabled={sendet}>Jetzt veröffentlichen</button>
        <button type="button" className="underline" onClick={fertig}>Abbrechen</button>
        {beschaeftigt && <span className="text-gray-600">Läuft gerade; kommt danach dran.</span>}
      </div>
    </form>
  );
}

/** Was seit der letzten Veröffentlichung geändert wurde, und die letzten Veröffentlichungen. */
function Tafel({ liste, zuletzt, aenderungen, netto, zuViele, fehler, felder, darfWerke, darfSeiten, zuruecksetzen, trotzdem }) {
  const werkFeld = useMemo(() => feldNamen(felder ?? felderVon()), [felder]);
  const [laeuft, setLaeuft] = useState();   // Werk, das gerade zurückgesetzt wird
  const [hinweis, setHinweis] = useState();
  const von = s => [...s].join(", ");
  // Erster und letzter Eintrag seit der letzten Veröffentlichung; leer ohne Verlauf (Personen, ältere Änderungen).
  const verlauf = [...aenderungen?.einstellungsverlauf ?? []].sort((a, b) => (a.at?.toMillis() ?? Infinity) - (b.at?.toMillis() ?? Infinity));
  // Mehr als HOECHSTENS gelesen: Der älteste fehlt, „vorher“ wäre falsch.
  const einstellungen = verlauf.length > HOECHSTENS ? ["viele Änderungen"]
    : verlauf.length ? einstellungsAenderungen(verlauf[0].vorher, verlauf.at(-1).nachher) : [];

  async function zurueck(w) {
    const text = [w.angelegt
      ? `Werk ${w.werk} ist noch nie veröffentlicht. Zurücksetzen leert seine Felder und blendet es aus; `
        + "es bleibt in der Verwaltung, die Inv. Nr. bleibt vergeben."
      : "Auf den veröffentlichten Stand zurücksetzen?", "",
      ...Object.entries(w.felder).filter(([f]) => !w.angelegt || f !== "ausgeblendet")
        .map(([f, c]) => `  ${werkFeld(f)}: „${werkWert(c.to)}“ → „${werkWert(c.from)}“`)].join("\n");
    if (!window.confirm(text)) return;
    setLaeuft(w.werk); setHinweis(undefined);
    const felder = await zuruecksetzen(w);
    setLaeuft(undefined);
    if (felder) setHinweis(felder.length
      ? `Werk ${w.werk} zurückgesetzt (${felder.map(werkFeld).join(", ")}).`
      : `Werk ${w.werk}: inzwischen erneut geändert, nichts zurückgesetzt.`);
  }

  const zeilen = netto && [
    ...netto.werke.map(w => ({ id: "w" + w.werk, t: w.t,
      text: <>
        {darfWerke
          ? <a className="underline" href={`/verwaltung/werke/?werk=${encodeURIComponent(w.werk)}`}>Werk {w.werk}</a>
          : <>Werk {w.werk}</>}
        : {werkAenderung(w, werkFeld)} · {von(w.von)}
        {darfWerke && <> · <button className="underline disabled:opacity-40" disabled={!!laeuft}
          onClick={() => zurueck(w)}>{laeuft === w.werk ? "setzt zurück…" : "Zurücksetzen"}</button></>}
      </> })),
    ...netto.seiten.map(s => ({ id: "s" + s.seite, t: s.t,
      text: <>
        {s.nachher && darfSeiten
          ? <a className="underline" href={`/verwaltung/seiten/?seite=${encodeURIComponent(s.seite)}`}>Seite „{s.nachher.titel}“</a>
          : <>Seite „{s.nachher?.titel ?? s.vorher?.titel ?? s.seite}“</>}
        {" "}{!s.vorher ? "angelegt" : !s.nachher ? "gelöscht"
          : seitenUnterschiede(s.vorher, s.nachher).map(k => SEITENFELDER[k]).join(", ")}
        {" "}· {von(s.von)}
      </> })),
    ...aenderungen.werkgruppen.slice(0, HOECHSTENS).map(g => ({ id: "g" + g.id, t: g.updatedAt,
      text: <>Werkgruppe „{g.titel || g.id}“</> })),
    ...aenderungen.medien.slice(0, HOECHSTENS).map(m => ({ id: "m" + m.id, t: m.erstellt,
      text: <>Bild verarbeitet: {m.original?.split("/").pop() ?? m.id}{m.art === "fehler" && <span className="text-red-700"> (nicht lesbar)</span>}</> })),
    ...aenderungen.einstellungen.map(e => ({ id: "e", t: e.updatedAt,
      text: <>{einstellungen.length ? <>Einstellungen: {einstellungen.join(", ")}</> : "Einstellungen oder Personen"}</> })),
  ].sort((a, b) => (b.t?.toMillis() ?? 0) - (a.t?.toMillis() ?? 0));

  return (
    <div className="space-y-3">
      {fehler && <p className="text-red-700">{fehler}</p>}
      {hinweis && <p className="text-green-700">{hinweis}</p>}
      <div>
        <h3 className="font-bold">
          {zuletzt ? `Seit der letzten Veröffentlichung (${wann(zuletzt)})` : "Noch nie veröffentlicht"}
        </h3>
        {zuViele ? <p className="text-gray-600">Über {HOECHSTENS} Änderungen, zu viele für eine Übersicht hier.</p>
          : !zeilen ? <p>…</p> : !zeilen.length ? (
            <p className="text-gray-600">
              Keine offenen Änderungen; die Website ist auf dem Stand.
              {trotzdem && <> <button className="underline" onClick={trotzdem}>Trotzdem veröffentlichen</button></>}
            </p>
          ) : (
          <ul className="space-y-0.5">
            {zeilen.map(z => <li key={z.id}><span className="text-gray-600">{wann(z.t)}</span> · {z.text}</li>)}
          </ul>
        )}
      </div>
      <div>
        <h3 className="font-bold">Letzte Veröffentlichungen</h3>
        {!liste?.length ? <p className="text-gray-600">Noch keine.</p> : (
          <ul className="space-y-0.5">
            {liste.map(v => (
              <li key={v.id}>
                <span className="text-gray-600">{wann(v.angefordert)}</span> · {v.von} ·{" "}
                <span className={FARBE[v.status] ?? ""}>{LAEUFT.includes(v.status) && <Dreht />}{STATUS[v.status] ?? v.status}</span>
                {v.meldung && <span className="text-red-700"> ({v.meldung})</span>}
                {v.hinweis && <span className="text-gray-600"> ({v.hinweis})</span>}
                {v.logUrl && <> · <a className="underline" href={v.logUrl} target="_blank" rel="noreferrer">Log</a></>}
                {v.notiz && <div className="pl-4 italic break-words">„{v.notiz}“</div>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
