import { useEffect, useState } from "react";
import { collection, serverTimestamp } from "firebase/firestore";
import { client, SCHLUESSEL, useKuenstler, useWerteJeFeld, werteZaehlen } from "./abfragen.js";
import { feldweiseSpeichern, gleich } from "./feldweise.js";
import { kuenstler } from "./firebaseClient.js";
import FelderBearbeiten, { felderProbleme } from "./FelderBearbeiten.jsx";
import Feldfehler, { fehlerAttribute, fehlerRand } from "./Feldfehler.jsx";
import { EINSTELLUNGEN, einstellungsName } from "./einstellungsNamen.js";
import Skelett from "./Skelett.jsx";
import { useUngespeichert } from "./ungespeichert.js";
import Zugang from "./Zugang.jsx";
import Speicherleiste from "./Speicherleiste.jsx";
import WebsiteLoeschen from "./WebsiteLoeschen.jsx";
import { felderVon, gueltigeFelder, STANDARD_FELDER } from "../werkverzeichnis/felder.js";

/**
 * Einstellungen der Künstler:in dieser Website. Speichert nur die geänderten
 * dieser Felder (#126), was andere inzwischen geändert haben, bleibt; jede
 * Änderung mit Eintrag in `einstellungsverlauf` (#106); wer
 * was darf, steht auf der Seite Personen (Personen.jsx). Die Künstler:in legt
 * die Zentrale an (#27).
 */

/**
 * Die Felder aus dem Dokument, fehlende leer; wie einstellungen() in
 * firestore.rules. Dazu die Feldliste der Werke (#256), nur wenn gespeichert:
 * Die Regeln verlangen sie im Verlauf genau dann.
 */
export const lesen = d => ({ ...Object.fromEntries(EINSTELLUNGEN.map(([k]) => [k, d[k] ?? ""])),
  ...(d.felder !== undefined && { felder: d.felder }) });
const meldung = e => e.code === "permission-denied" ? "Von den Regeln abgelehnt." : e.message;

export default function EinstellungenSeite() {
  return <Zugang berechtigung="einstellungen.bearbeiten" kinder={({ nutzer, wer }) => <>
    <Einstellungen ich={nutzer.email} />
    {wer.superAdmin && <WebsiteLoeschen />}
  </>} />;
}

function Einstellungen({ ich }) {
  const [entwurf, setEntwurf] = useState();
  const [stand, setStand] = useState();   // die Felder beim Öffnen bzw. letzten Speichern
  const [speichert, setSpeichert] = useState(false);
  const [fehler, setFehler] = useState();
  const [hinweis, setHinweis] = useState();
  const [runde, setRunde] = useState(0);   // Verwerfen leert auch das Eingabefeld für neue Felder

  // Aus dem Cache, wenn schon geladen; der Entwurf wird nur einmal gefüllt.
  const { data, error } = useKuenstler();
  useEffect(() => {
    if (data && !entwurf) { setEntwurf(lesen(data)); setStand(lesen(data)); }
  }, [data]);
  useEffect(() => { if (error) setFehler(meldung(error)); }, [error]);

  const setze = (k, v) => { setEntwurf(e => ({ ...e, [k]: v })); setHinweis(undefined); };
  // Ohne gespeicherte Liste stehen die Standardfelder im Formular; geschrieben wird sie erst, wenn sich etwas ändert.
  // Eine unbrauchbare gespeicherte Liste (die Regeln prüfen die Einträge nicht
  // einzeln) zeigt, solange unangetastet, die Standardfelder; ändert man sie,
  // ersetzt Speichern die Liste. Nur dann: Ein Entwurf mit leerem Namen ist
  // ebenfalls „ungültig“, muss aber sichtbar bleiben und Speichern sperren.
  const unbrauchbar = entwurf?.felder !== undefined && entwurf.felder === stand?.felder && !gueltigeFelder(entwurf.felder);
  const felder = entwurf?.felder === undefined || unbrauchbar ? STANDARD_FELDER : entwurf.felder;
  // Prüffehler stehen am Feld (#329); die Leiste zählt sie.
  const titelFehler = entwurf && !entwurf.titel.trim() ? "Ohne Namen lässt sich nicht speichern." : undefined;
  const probleme = (entwurf ? felderProbleme(felder).anzahl : 0) + (titelFehler ? 1 : 0);
  // Werte je gespeichertem Feld (#326); scheitert das Zählen, fehlen nur Anzahl und „Entfernen“.
  const gespeichert = felderVon(stand).map(f => f.schluessel);
  const werte = useWerteJeFeld(stand ? gespeichert : []);
  // Vor dem Verlassen warnen (#324); ohne gespeicherte Liste zählen die Standardfelder als Stand.
  const alsListe = l => l === undefined ? STANDARD_FELDER : l;
  useUngespeichert(!!entwurf && !!stand && Object.keys({ ...entwurf, ...stand })
    .some(k => k === "felder" ? !gleich(alsListe(entwurf.felder), alsListe(stand.felder)) : entwurf[k] !== stand[k]));

  async function speichern() {
    setSpeichert(true); setFehler(undefined); setHinweis(undefined);
    try {
      // Namen ohne Leerzeichen am Rand; die Liste bleibt weg, solange sie die Standardliste ist.
      // Eine unbrauchbare, nicht angefasste Liste bleibt, wie sie ist (nicht geändert, nicht geschrieben).
      const mein = entwurf.felder && !unbrauchbar
        ? { ...entwurf, felder: entwurf.felder.map(f => ({ ...f, name: f.name.trim() })) } : { ...entwurf };
      // Nie eine unbrauchbare Liste schreiben; felderProbleme sollte das schon gesperrt haben.
      if (mein.felder && !unbrauchbar && !gueltigeFelder(mein.felder)) {
        setFehler("Die Felder der Werke sind unvollständig; nichts gespeichert.");
        return;
      }
      // Entfernte gespeicherte Felder: Hat inzwischen jemand einen Wert eingetragen, lieber archivieren.
      const weg = gespeichert.filter(s => !felder.some(f => f.schluessel === s));
      if (weg.length) {
        const jetzt = await werteZaehlen(weg);
        const belegt = weg.filter(s => jetzt[s] > 0);
        if (belegt.length) {
          client.invalidateQueries({ queryKey: ["werteJeFeld"] });
          // Wieder in die Liste, ans Ende, damit man sie archivieren kann.
          const zurueck = belegt.map(s => felderVon(stand).find(f => f.schluessel === s));
          setEntwurf(e => ({ ...e, felder: [...felder, ...zurueck] }));
          setFehler(`Inzwischen mit Werten: ${zurueck.map(f => f.name).join(", ")}. Nichts gespeichert; `
            + "die Felder sind wieder in der Liste, bitte archivieren statt entfernen.");
          return;
        }
      }
      // Hin und zurück geändert: keine Liste schreiben, damit Änderungen an STANDARD_FELDER weiter gelten.
      if (stand.felder === undefined && gleich(mein.felder, STANDARD_FELDER)) delete mein.felder;
      const r = await feldweiseSpeichern({ ref: kuenstler, stand, mein, lesen, ergaenzen: true,
        verlauf: { sammlung: collection(kuenstler, "einstellungsverlauf"),
          eintrag: (vorher, nachher) => ({ by: ich, at: serverTimestamp(), vorher, nachher }) } });
      setEntwurf(r.formular); setStand(r.stand);
      // Der Cache bekommt nur, was gespeichert ist.
      client.setQueryData(SCHLUESSEL.kuenstler, d => d && { ...d, ...r.stand });
      if (r.konflikte.length) {
        setFehler(`Inzwischen woanders geändert: ${r.konflikte.map(k => k === "felder" ? einstellungsName(k)
          : `${einstellungsName(k)} (jetzt „${r.stand[k]}“)`).join(", ")}. `
          + "Nichts gespeichert; erneut speichern übernimmt die Werte von hier.");
        return;
      }
      setHinweis(r.fremd ? "Gespeichert; Änderungen anderer an weiteren Feldern sind übernommen." : "Gespeichert.");
    } catch (e) {
      setFehler(meldung(e));
    } finally {
      setSpeichert(false);
    }
  }

  if (!entwurf) return fehler ? <p className="text-red-700">{fehler}</p> : <Skelett />;

  return (
    <div className="space-y-3">
      {EINSTELLUNGEN.map(([k, beschriftung]) => (
        <label key={k} className="block">
          <span className="text-sm text-gray-600">{beschriftung}</span>
          {/* Während des Speicherns gesperrt: Das Ergebnis ersetzt das Formular. */}
          <input className={"border p-1 w-full disabled:bg-gray-100 " + (k === "titel" && titelFehler ? fehlerRand : "")}
                 value={entwurf[k]} disabled={speichert} {...(k === "titel" && fehlerAttribute("fehler-titel", titelFehler))}
                 onChange={e => setze(k, e.target.value)} />
          {k === "titel" && <Feldfehler id="fehler-titel" text={titelFehler} />}
        </label>
      ))}

      <h2 className="pt-4 text-lg font-semibold">Felder der Werke</h2>
      <FelderBearbeiten key={runde} felder={felder} setFelder={f => setze("felder", f)} gesperrt={speichert}
                        gespeichert={new Set(gespeichert)} werte={werte.error ? null : werte.data} />

      <Speicherleiste speichern={speichern} speichert={speichert} kannSpeichern={!probleme} probleme={probleme}
                      verwerfen={() => {
                        // Aus dem Cache, wie beim Öffnen; derselbe Stand für beide, damit `unbrauchbar` gleich bleibt.
                        const d = client.getQueryData(SCHLUESSEL.kuenstler), neu = d ? lesen(d) : stand;
                        setEntwurf(neu); setStand(neu); setRunde(n => n + 1); setFehler(undefined); setHinweis(undefined);
                      }}
                      hinweis={hinweis} fehler={fehler} />
    </div>
  );
}
