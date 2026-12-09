import { useEffect, useMemo, useState } from "react";
import { vergleichbar } from "../werkverzeichnis/werte.js";

/**
 * Die Ergebnisseite (#410): alle Werke mit einem Wert (?wert=Köln) über alle
 * Felder mit „als Link“, eingrenzbar nach Jahren (?von=, ?bis=) und Werkgruppe
 * samt Untergruppen (?gruppe=). Die Auswahl steht in der Adresse und lässt sich
 * teilen. Liest searchData.json und searchMetadata.json wie die Suche.
 */
const JE_SEITE = 48;

function auswahlLesen() {
  const p = new URLSearchParams(location.search);
  const zahl = k => (/^\d{1,4}$/.test(p.get(k) ?? "") ? Number(p.get(k)) : undefined);
  return { wert: p.get("wert") ?? "", von: zahl("von"), bis: zahl("bis"), gruppe: p.get("gruppe") ?? "" };
}

export default function Ergebnisse() {
  const [daten, setDaten] = useState();
  const [fehler, setFehler] = useState();
  const [auswahl, setAuswahl] = useState(auswahlLesen);
  const [anzahl, setAnzahl] = useState(JE_SEITE);

  useEffect(() => {
    Promise.all(["/searchData.json", "/searchMetadata.json"].map(u => fetch(u).then(r => r.json())))
      .then(([werke, meta]) => setDaten({ werke, meta }))
      .catch(() => setFehler("Die Werke ließen sich nicht laden."));
    const zurueck = () => setAuswahl(auswahlLesen());
    window.addEventListener("popstate", zurueck);
    return () => window.removeEventListener("popstate", zurueck);
  }, []);

  function aendern(neu) {
    const a = { ...auswahl, ...neu };
    setAuswahl(a); setAnzahl(JE_SEITE);
    const p = new URLSearchParams(Object.entries(a).filter(([, v]) => v !== undefined && v !== ""));
    history.replaceState(null, "", `${location.pathname}${p.size ? "?" + p : ""}`);
  }

  const gruppen = daten?.meta.Werkgruppen ?? [];
  const treffer = useMemo(() => {
    if (!daten) return [];
    const k = auswahl.wert && vergleichbar(auswahl.wert);
    const mit = auswahl.gruppe && (gruppen.find(g => g.WerkgruppenSlug === auswahl.gruppe)?.MitUntergruppen ?? [auswahl.gruppe]);
    return daten.werke.filter(w =>
      (!k || w.Werte?.includes(k))
      && (!mit || mit.includes(w.WerkgruppeSlug))
      // Mit Jahren eingegrenzt fallen Werke ohne Jahr heraus; ein Jahr des Werks muss in die Spanne fallen
      // („1980, 1985“ liegt nicht in 1982–1983).
      && (auswahl.von === undefined && auswahl.bis === undefined
        || w.Jahre.some(j => (auswahl.von === undefined || j >= auswahl.von) && (auswahl.bis === undefined || j <= auswahl.bis))));
  }, [daten, auswahl]);

  if (fehler) return <p className="my-4 text-red-700 dark:text-red-400">{fehler}</p>;
  if (!daten) return <p className="my-4 text-gray-500" role="status">Lädt…</p>;

  const titel = auswahl.wert ? daten.meta.Links?.[vergleichbar(auswahl.wert)] ?? auswahl.wert : "Alle Werke";
  const jahre = daten.meta.MinYear && daten.meta.MaxYear
    ? Array.from({ length: daten.meta.MaxYear - daten.meta.MinYear + 1 }, (_, i) => daten.meta.MinYear + i) : [];
  const auswahlFeld = "border rounded p-1 bg-white dark:bg-neutral-800 dark:border-neutral-600";

  return (
    <div className="my-3">
      <h2 className="text-lg md:text-2xl py-3">
        {auswahl.wert ? <>„{titel}“</> : titel}: {treffer.length} {treffer.length === 1 ? "Werk" : "Werke"}
      </h2>
      <form className="flex flex-wrap gap-3 items-end mb-4 print:hidden" onSubmit={e => e.preventDefault()}
            aria-label="Eingrenzen">
        {jahre.length > 0 && (
          <>
            <label className="text-sm">Von
              <select className={"block " + auswahlFeld} value={auswahl.von ?? ""}
                      onChange={e => aendern({ von: e.target.value ? Number(e.target.value) : undefined })}>
                <option value="">–</option>
                {jahre.map(j => <option key={j}>{j}</option>)}
              </select>
            </label>
            <label className="text-sm">Bis
              <select className={"block " + auswahlFeld} value={auswahl.bis ?? ""}
                      onChange={e => aendern({ bis: e.target.value ? Number(e.target.value) : undefined })}>
                <option value="">–</option>
                {jahre.map(j => <option key={j}>{j}</option>)}
              </select>
            </label>
          </>
        )}
        <label className="text-sm">Werkgruppe
          <select className={"block max-w-64 " + auswahlFeld} value={auswahl.gruppe}
                  onChange={e => aendern({ gruppe: e.target.value })}>
            <option value="">Alle</option>
            {gruppen.map(g => <option key={g.WerkgruppenSlug} value={g.WerkgruppenSlug}>{g.WerkgruppenTitel}</option>)}
          </select>
        </label>
        {(auswahl.von !== undefined || auswahl.bis !== undefined || auswahl.gruppe) && (
          <button type="button" className="text-sm underline" onClick={() => aendern({ von: undefined, bis: undefined, gruppe: "" })}>
            Eingrenzung aufheben
          </button>
        )}
      </form>
      {treffer.length === 0 && <p>Keine Werke{auswahl.wert && <> mit „{titel}“</>} in dieser Auswahl.</p>}
      <ul className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4" aria-label="Werke">
        {treffer.slice(0, anzahl).map(w => (
          <li key={w.Slug} className="list-none border-2 rounded-lg p-3 text-center hover:border-gray-600 dark:hover:border-neutral-300">
            <a className="flex flex-col" href={`/${w.WerkgruppeSlug}/${w.Slug}/`}>
              <img src={w.Thumbnail} alt={w.Titel ?? w.InvNr} loading="lazy" className="w-full aspect-square object-contain" />
              <span className="pt-2 break-words" style={{ hyphens: "auto" }}>{w.Titel}</span>
              <span className="text-sm text-gray-600 dark:text-gray-400">{w.InvNr}{w.Jahr && ` · ${w.Jahr}`}</span>
            </a>
          </li>
        ))}
      </ul>
      {treffer.length > anzahl && (
        <button type="button" className="mt-4 border rounded px-3 py-1 print:hidden" onClick={() => setAnzahl(n => n + JE_SEITE)}>
          Weitere {Math.min(JE_SEITE, treffer.length - anzahl)} von {treffer.length - anzahl} zeigen
        </button>
      )}
    </div>
  );
}
