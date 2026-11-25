import { useEffect, useState } from "react";
import { knopf } from "./knoepfe.js";

/**
 * Platzhalter, solange noch nichts geladen ist (#107): graue Zeilen in etwa der
 * Form des Inhalts, damit die Seite nicht leer aussieht. Dauert es länger als
 * gewohnt, sagt er das und bietet Neuladen an (#141): Eine hängende Verbindung
 * zu Firestore löst sich oft nur so. Offline nicht: Neuladen brächte nur die
 * Fehlerseite des Browsers; die Abfragen warten ohnehin auf die Verbindung.
 */
const LANGE = 5000;

export default function Skelett({ zeilen = 5, className = "" }) {
  const [lange, setLange] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => { const t = setTimeout(() => setLange(true), LANGE); return () => clearTimeout(t); }, []);
  useEffect(() => {
    const pruefen = () => setOnline(navigator.onLine);
    addEventListener("online", pruefen);
    addEventListener("offline", pruefen);
    return () => { removeEventListener("online", pruefen); removeEventListener("offline", pruefen); };
  }, []);
  return (
    <div role="status" className={`space-y-2 ${className}`}>
      {lange && !online ? (
        <p className="text-gray-700">Keine Verbindung zum Internet. Es geht weiter, sobald sie wieder da ist.</p>
      ) : lange ? (
        <p className="flex flex-wrap items-center gap-2 text-gray-700">
          Dauert länger als gewohnt…
          <button className={knopf} onClick={() => location.reload()}>Erneut versuchen</button>
        </p>
      ) : <span className="sr-only">Lädt…</span>}
      {Array.from({ length: zeilen }, (_, i) => (
        <div key={i} aria-hidden="true"
             className="h-6 rounded bg-gray-200 animate-pulse motion-reduce:animate-none"
             style={{ width: `${100 - (i * 37) % 45}%` }} />
      ))}
    </div>
  );
}
