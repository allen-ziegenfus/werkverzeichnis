import { useEffect, useState } from "react";
import { ROLLEN_NAMEN, ROLLEN } from "../werkverzeichnis/permissions.js";
import { client, SCHLUESSEL, useKuenstler } from "./abfragen.js";
import { feldweiseSpeichern, gleich, rollenPfad } from "./feldweise.js";
import { kuenstler } from "./firebaseClient.js";
import Skelett from "./Skelett.jsx";
import Feldfehler, { fehlerAttribute, fehlerRand } from "./Feldfehler.jsx";
import Speicherleiste from "./Speicherleiste.jsx";
import { useUngespeichert } from "./ungespeichert.js";
import Zugang from "./Zugang.jsx";
import { knopf } from "./knoepfe.js";

/**
 * Wer bei der Künstler:in dieser Website was darf (artists/{a}.roles). Speichert
 * nur die geänderten Einträge (#126): Wen jemand anderes inzwischen eingetragen
 * hat, bleibt.
 */

const istEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const meldung = e => e.code === "permission-denied" ? "Von den Regeln abgelehnt." : e.message;

export default function PersonenSeite() {
  return <Zugang berechtigung="rollen.verwalten" kinder={({ nutzer, wer }) =>
    <Personen ich={wer.superAdmin ? null : nutzer.email} />} />;
}

function Personen({ ich }) {
  const [rollen, setRollen] = useState();
  const [stand, setStand] = useState();   // die Rollen beim Öffnen bzw. letzten Speichern
  const [geaendert, setGeaendert] = useState(false);
  const [speichert, setSpeichert] = useState(false);
  const [fehler, setFehler] = useState();
  const [hinweis, setHinweis] = useState();
  const [runde, setRunde] = useState(0);   // Verwerfen leert auch das Eingabefeld
  useUngespeichert(!!rollen && !!stand && !gleich(rollen, stand));   // #324

  // Aus dem Cache, wenn schon geladen; neuere Daten ersetzen nur, was noch nicht geändert ist.
  const { data, error } = useKuenstler();
  useEffect(() => { if (data && !geaendert) { setRollen(data.roles ?? {}); setStand(data.roles ?? {}); } }, [data]);
  useEffect(() => { if (error) setFehler(meldung(error)); }, [error]);

  async function speichern() {
    setSpeichert(true); setFehler(undefined); setHinweis(undefined);
    try {
      const r = await feldweiseSpeichern({ ref: kuenstler, stand, mein: rollen,
        lesen: d => ({ ...d.roles }), pfad: rollenPfad });
      setRollen(r.formular); setStand(r.stand);
      // Der Cache bekommt nur, was gespeichert ist.
      client.setQueryData(SCHLUESSEL.kuenstler, d => d && { ...d, roles: r.stand });
      if (r.konflikte.length) {
        setFehler(`Inzwischen woanders geändert: ${r.konflikte.map(e => `${e} (jetzt ${ROLLEN_NAMEN[r.stand[e]] ?? "entfernt"})`).join(", ")}. `
          + "Nichts gespeichert; erneut speichern übernimmt die Einträge von hier.");
        return;
      }
      setGeaendert(false);
      setHinweis(r.fremd ? "Gespeichert; Änderungen anderer an weiteren Einträgen sind übernommen." : "Gespeichert.");
    } catch (e) {
      setFehler(meldung(e));
    } finally {
      setSpeichert(false);
    }
  }

  if (!rollen) return fehler ? <p className="text-red-700">{fehler}</p> : <Skelett />;

  return (
    <div className="space-y-3">
      {ich === null && <p className="text-sm text-gray-600">Du hast als Super-Admin Zugriff, auch ohne Eintrag hier.</p>}
      <Rollen key={runde} rollen={rollen} ich={ich} nurLesen={speichert}
              onAenderung={r => { setRollen(r); setGeaendert(true); setHinweis(undefined); }} />
      <Speicherleiste speichern={speichern} speichert={speichert} kannSpeichern={geaendert}
                      verwerfen={() => {
                        // Aus dem Cache: Was inzwischen geladen ist, hat der Effekt oben bei Änderungen übergangen.
                        const d = client.getQueryData(SCHLUESSEL.kuenstler), neu = d ? d.roles ?? {} : stand;
                        setRollen(neu); setStand(neu); setGeaendert(false); setRunde(n => n + 1); setFehler(undefined); setHinweis(undefined);
                      }}
                      hinweis={hinweis} fehler={fehler} />
    </div>
  );
}

/**
 * Wer welche Rolle bei dieser Künstler:in hat. `ich` (null bei Super-Admins)
 * kann den eigenen Eintrag nicht ändern, damit sich ein Admin nicht versehentlich
 * aussperrt.
 */
function Rollen({ rollen, ich, onAenderung, nurLesen = false }) {
  const [eingabe, setEingabe] = useState("");
  const [rolle, setRolle] = useState("editor");
  useUngespeichert(!!eingabe.trim());   // eingetippt, aber nicht hinzugefügt (#324)
  const email = eingabe.trim().toLowerCase();
  const gueltig = istEmail(email) && !(email in rollen);
  // Am Feld (#329): schon vorhanden sofort, ungültig erst nach dem Verlassen des Felds (nicht beim Tippen).
  const [fertig, setFertig] = useState(false);
  const eingabeFehler = !email ? undefined : email in rollen ? "Steht schon in der Liste."
    : fertig && !istEmail(email) ? "Keine gültige E-Mail-Adresse." : undefined;
  const hinzufuegen = () => { if (gueltig) { onAenderung({ ...rollen, [email]: rolle }); setEingabe(""); } };
  const ohne = e => Object.fromEntries(Object.entries(rollen).filter(([k]) => k !== e));
  const auswahl = "border p-1 disabled:bg-gray-100";

  return (
    <div>
      <ul className="text-sm space-y-1">
        {Object.entries(rollen).sort(([a], [b]) => a.localeCompare(b)).map(([e, r]) => (
          <li key={e} className="flex gap-2 items-center">
            <span className="flex-1">{e}</span>
            <select className={auswahl} value={r} disabled={nurLesen || e === ich}
                    onChange={ev => onAenderung({ ...rollen, [e]: ev.target.value })}>
              {ROLLEN.map(x => <option key={x} value={x}>{ROLLEN_NAMEN[x]}</option>)}
            </select>
            {!nurLesen && e !== ich && (
              <button className="text-red-700" title="Entfernen" onClick={() => onAenderung(ohne(e))}>×</button>
            )}
          </li>
        ))}
        {!Object.keys(rollen).length && <li className="text-gray-600">—</li>}
      </ul>
      {!nurLesen && (
        <div className="flex gap-2 pt-1 items-start">
          <span className="flex-1">
            <input className={"border p-1 w-full " + (eingabeFehler ? fehlerRand : "")} placeholder="name@gmail.com" value={eingabe}
                   aria-label="E-Mail-Adresse" {...fehlerAttribute("fehler-email", eingabeFehler)}
                   onChange={e => { setEingabe(e.target.value); setFertig(false); }} onBlur={() => setFertig(true)}
                   onKeyDown={e => { if (e.key === "Enter") { setFertig(true); hinzufuegen(); } }} />
            <Feldfehler id="fehler-email" text={eingabeFehler} />
          </span>
          <select className={auswahl} value={rolle} onChange={e => setRolle(e.target.value)}>
            {ROLLEN.map(x => <option key={x} value={x}>{ROLLEN_NAMEN[x]}</option>)}
          </select>
          <button className={knopf} disabled={!gueltig} onClick={hinzufuegen}>Hinzufügen</button>
        </div>
      )}
    </div>
  );
}
