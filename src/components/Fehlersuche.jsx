import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { knopfKlein } from "./knoepfe.js";
import {
  fehlersucheAn, fehlersucheSetzen, protokollAbonnieren, protokollEintraege, protokollLeeren, protokollText,
} from "./protokoll.js";

/**
 * Fehlersuche (#288): ausgeschaltet nur ein Link am Ende der Seite.
 * Eingeschaltet unten eine Leiste mit der Zahl der Einträge, „Protokoll
 * kopieren“, „Leeren“ und „Ausschalten“; aufgeklappt die letzten Einträge.
 */
const ZEIGEN = 200;

export default function Fehlersuche() {
  if (!fehlersucheAn) return (
    <p className="max-w-5xl mx-auto px-4 pb-6 text-sm text-gray-500">
      <button className="underline" onClick={() => fehlersucheSetzen(true)}>Fehlersuche einschalten</button>
      {" "}(Protokoll in diesem Browser, zum Kopieren für die Fehlersuche; lädt die Seite neu)
    </p>
  );
  return <Leiste />;
}

function Leiste() {
  // Die Zahl als Schnappschuss: Das Feld selbst ändert sich, nicht seine Identität.
  const anzahl = useSyncExternalStore(protokollAbonnieren, () => protokollEintraege().length);
  const [offen, setOffen] = useState(false);
  const [kopiert, setKopiert] = useState();
  useEffect(() => { if (!kopiert) return; const t = setTimeout(() => setKopiert(undefined), 3000); return () => clearTimeout(t); }, [kopiert]);

  const kopieren = () => navigator.clipboard.writeText(protokollText())
    .then(() => setKopiert("Kopiert."), e => setKopiert(`Nicht kopiert: ${e.message}`));
  const letzte = offen ? protokollEintraege().slice(-ZEIGEN) : [];
  // Neueste unten im Blick; wer nach oben gescrollt hat, bleibt dort.
  const feld = useRef(), unten = useRef(true);
  useLayoutEffect(() => { if (feld.current && unten.current) feld.current.scrollTop = feld.current.scrollHeight; }, [offen, anzahl]);
  const scrollen = e => { const f = e.currentTarget; unten.current = f.scrollHeight - f.scrollTop - f.clientHeight < 20; };

  return (
    <>
      {/* Platz, damit die Leiste nichts verdeckt. */}
      <div aria-hidden="true" className={offen ? "h-72 sm:h-80" : "h-24 sm:h-14"} />
      <section aria-label="Fehlersuche" className="fixed inset-x-0 bottom-0 z-50 border-t-2 border-amber-500 bg-amber-50 text-sm shadow-lg">
        <div className="max-w-5xl mx-auto px-4 py-2 flex flex-wrap items-center gap-2">
          <strong>Fehlersuche</strong>
          <span className="text-gray-700">{anzahl} Einträge</span>
          <button className={knopfKlein} aria-expanded={offen} onClick={() => setOffen(o => !o)}>{offen ? "Zuklappen" : "Anzeigen"}</button>
          <button className={knopfKlein} onClick={kopieren}>Protokoll kopieren</button>
          <button className={knopfKlein} onClick={protokollLeeren}>Leeren</button>
          <button className={knopfKlein} onClick={() => fehlersucheSetzen(false)}>Ausschalten</button>
          <span role="status" className="text-gray-700">{kopiert}</span>
        </div>
        {offen && (
          <div className="max-w-5xl mx-auto px-4 pb-2">
            <pre ref={feld} onScroll={scrollen} className="h-40 sm:h-60 overflow-auto whitespace-pre-wrap break-all bg-white border rounded p-2 text-xs">
              {letzte.map(e => <div key={e.nr}><span className="text-gray-500">{e.zeit.slice(11, 23)}</span> <span className="text-amber-800">{e.art}</span> {e.text}</div>)}
            </pre>
          </div>
        )}
      </section>
    </>
  );
}
