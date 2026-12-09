import { useId, useState } from "react";

/**
 * Mehrere Werte eines Listenfelds (#410), etwa Schlagworte: frei eintippen,
 * Enter, Komma oder Semikolon nimmt den Wert auf; vorhandene Werte anderer Werke
 * werden vorgeschlagen. Unterscheidet sich ein Wert nur in Groß-/Kleinschreibung
 * oder Leerzeichen von einem vorhandenen, gilt der vorhandene.
 *
 * `werte`: die Liste (oder ein Text aus der Zeit vor der Umstellung, siehe
 * alsListe); `aendern(liste | null)`: null, wenn sie leer ist. Ein Wert mit
 * Komma oder Semikolon lässt sich nicht eintippen: beide trennen Einträge.
 */
export const vergleichbar = v => String(v).normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("de");

/** Ein gespeicherter Wert als Liste: Text von vor der Umstellung als ein Eintrag. */
export const alsListe = v => (Array.isArray(v) ? v : [v])
  .filter(x => typeof x === "number" || typeof x === "string" && x.trim()).map(x => String(x).trim());

export default function ListenEingabe({ name, werte, aendern, vorschlaege = [], gesperrt, nurLesen, beiFokus }) {
  const liste = alsListe(werte);
  const [text, setText] = useState("");
  const id = useId();
  const namensId = useId();
  const schonDa = new Set(liste.map(vergleichbar));

  function aufnehmen(roh) {
    const neue = [];
    for (const teil of roh.split(/[;,]/)) {
      const t = teil.normalize("NFC").trim().replace(/\s+/g, " ");
      if (!t || schonDa.has(vergleichbar(t)) || neue.some(n => vergleichbar(n) === vergleichbar(t))) continue;
      // Gleich bis auf Schreibweise: die vorhandene nehmen.
      neue.push(vorschlaege.find(v => vergleichbar(v) === vergleichbar(t)) ?? t);
    }
    if (neue.length) aendern([...liste, ...neue]);
    setText("");
  }
  const entfernen = i => { const rest = liste.filter((_, j) => j !== i); aendern(rest.length ? rest : null); };

  return (
    <div className="border p-1 flex flex-wrap gap-1 items-center bg-white has-[:disabled]:bg-gray-100"
         role="group" aria-labelledby={namensId}>
      <span id={namensId} className="sr-only">{name}</span>
      <ul className="contents" aria-label={name}>
        {liste.map((w, i) => (
          <li key={i + "\0" + w} className="flex items-center gap-1 rounded bg-gray-200 pl-2 pr-1 text-sm">
            {w}
            {!nurLesen && (
              <button type="button" className="px-1 text-gray-600 hover:text-black disabled:opacity-40" disabled={gesperrt}
                      aria-label={`${w} entfernen`} onClick={() => entfernen(i)}>×</button>
            )}
          </li>
        ))}
      </ul>
      {/* Beim Speichern nur lesend statt weg: Der Fokus bleibt. */}
      {(
        <>
          <input className="flex-1 min-w-32 p-0.5 outline-none bg-transparent" list={id} value={text} disabled={gesperrt}
                 readOnly={nurLesen} onFocus={beiFokus}
                 aria-label={`${name}: neuer Eintrag`} placeholder={liste.length ? "" : "eintippen, Enter"}
                 onChange={e => {
                   // Aus den Vorschlägen gewählt: gleich übernehmen. Nur, wenn der Wert einer ist; dieselbe
                   // Art Eingabe schickt auch die Autokorrektur (iOS, macOS) mitten im Wort.
                   const v = e.target.value;
                   if ((e.nativeEvent.inputType === "insertReplacementText" || !e.nativeEvent.inputType)
                       && vorschlaege.some(x => vergleichbar(x) === vergleichbar(v))) aufnehmen(v);
                   else if (/[;,]/.test(v)) aufnehmen(v);
                   else setText(v);
                 }}
                 onKeyDown={e => {
                   if (e.nativeEvent.isComposing || nurLesen) return;   // Enter bestätigt hier die Eingabe per IME
                   if (e.key === "Enter") { e.preventDefault(); aufnehmen(text); }
                   else if (e.key === "Backspace" && !e.repeat && !text && liste.length) entfernen(liste.length - 1);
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
