import { useId, useState } from "react";

/**
 * Mehrere Werte eines Listenfelds (#410), etwa Schlagworte: frei eintippen,
 * Enter, Komma oder Semikolon nimmt den Wert auf; vorhandene Werte anderer Werke
 * werden vorgeschlagen. Unterscheidet sich ein Wert nur in Groß-/Kleinschreibung
 * oder Leerzeichen von einem vorhandenen, gilt der vorhandene.
 *
 * `werte`: die Liste (oder ein Text aus der Zeit vor der Umstellung, siehe
 * alsListe); `aendern(liste | null)`: null, wenn sie leer ist.
 */
export const vergleichbar = v => String(v).normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("de");

/** Ein gespeicherter Wert als Liste: Text von vor der Umstellung als ein Eintrag. */
export const alsListe = v => Array.isArray(v) ? v.filter(x => typeof x === "string" && x.trim())
  : typeof v === "string" && v.trim() ? [v.trim()] : [];

export default function ListenEingabe({ name, werte, aendern, vorschlaege = [], gesperrt, nurLesen }) {
  const liste = alsListe(werte);
  const [text, setText] = useState("");
  const id = useId();
  const schonDa = new Set(liste.map(vergleichbar));

  function aufnehmen(roh) {
    const neue = [];
    for (const teil of roh.split(/[;,]/)) {
      const t = teil.trim().replace(/\s+/g, " ");
      if (!t || schonDa.has(vergleichbar(t)) || neue.some(n => vergleichbar(n) === vergleichbar(t))) continue;
      // Gleich bis auf Schreibweise: die vorhandene nehmen.
      neue.push(vorschlaege.find(v => vergleichbar(v) === vergleichbar(t)) ?? t);
    }
    if (neue.length) aendern([...liste, ...neue]);
    setText("");
  }
  const entfernen = i => { const rest = liste.filter((_, j) => j !== i); aendern(rest.length ? rest : null); };

  return (
    <div className="border p-1 flex flex-wrap gap-1 items-center bg-white has-[:disabled]:bg-gray-100">
      <ul className="contents" aria-label={name}>
        {liste.map((w, i) => (
          <li key={w} className="flex items-center gap-1 rounded bg-gray-200 pl-2 pr-1 text-sm">
            {w}
            {!nurLesen && (
              <button type="button" className="px-1 text-gray-600 hover:text-black disabled:opacity-40" disabled={gesperrt}
                      aria-label={`${w} entfernen`} onClick={() => entfernen(i)}>×</button>
            )}
          </li>
        ))}
      </ul>
      {!nurLesen && (
        <>
          <input className="flex-1 min-w-32 p-0.5 outline-none bg-transparent" list={id} value={text} disabled={gesperrt}
                 aria-label={`${name}: neuer Eintrag`} placeholder={liste.length ? "" : "eintippen, Enter"}
                 onChange={e => /[;,]/.test(e.target.value) ? aufnehmen(e.target.value) : setText(e.target.value)}
                 onKeyDown={e => {
                   if (e.key === "Enter") { e.preventDefault(); aufnehmen(text); }
                   else if (e.key === "Backspace" && !text && liste.length) entfernen(liste.length - 1);
                 }}
                 // Weggeklickt mit Text: nicht verlieren.
                 onBlur={() => text.trim() && aufnehmen(text)} />
          <datalist id={id}>
            {vorschlaege.filter(v => !schonDa.has(vergleichbar(v))).map(v => <option key={v} value={v} />)}
          </datalist>
        </>
      )}
    </div>
  );
}
