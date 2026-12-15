import { useEffect, useRef, useState } from "react";
import { collection, doc, getDoc, getDocs } from "firebase/firestore";
import { db, KUENSTLER } from "./firebaseClient.js";

/**
 * Der Name der Website im Kopf der Verwaltung, für Super-Admins als Menü aller
 * Websites des Projekts (#443): aus dem Register websites/{a} (nur sie dürfen es
 * lesen), Namen aus artists/{a}.titel. Ein Eintrag öffnet die Verwaltung der
 * anderen Adresse; Wechsel an Ort und Stelle kommt später. Ohne Super-Admin oder
 * mit nur einer Website: nur der Name.
 */
export default function WebsiteMenue({ kuenstlerName, superAdmin }) {
  const [websites, setWebsites] = useState();
  const [offen, setOffen] = useState(false);
  const rahmen = useRef();

  useEffect(() => {
    if (!superAdmin) return;
    let aktiv = true;
    (async () => {
      const snap = await getDocs(collection(db, "websites"));
      const liste = await Promise.all(snap.docs.map(async d => ({
        id: d.id,
        adresse: d.get("adresse"),
        name: (await getDoc(doc(db, "artists", d.id)).catch(() => null))?.get("titel") || d.id,
      })));
      liste.sort((a, b) => a.name.localeCompare(b.name, "de"));
      if (aktiv) setWebsites(liste);
    })().catch(() => aktiv && setWebsites([]));   // ohne Register: nur der Name
    return () => { aktiv = false; };
  }, [superAdmin]);

  // Schließen bei Klick daneben und mit Escape.
  useEffect(() => {
    if (!offen) return;
    const klick = e => rahmen.current?.contains(e.target) || setOffen(false);
    const taste = e => e.key === "Escape" && setOffen(false);
    document.addEventListener("mousedown", klick);
    document.addEventListener("keydown", taste);
    return () => { document.removeEventListener("mousedown", klick); document.removeEventListener("keydown", taste); };
  }, [offen]);

  const name = <><b>Verwaltung</b> · {kuenstlerName}</>;
  if (!websites || websites.length < 2) return <a href="/verwaltung/" className="text-base">{name}</a>;

  return (
    <span ref={rahmen} className="relative text-base">
      <button type="button" aria-haspopup="menu" aria-expanded={offen} onClick={() => setOffen(o => !o)}
              className="hover:underline">
        {name} <span aria-hidden="true">▾</span>
      </button>
      {offen && (
        <ul role="menu" className="absolute left-0 top-full mt-1 min-w-60 rounded border border-stone-950
                                   bg-white text-black shadow-lg py-1 text-sm z-50">
          {websites.map(w => {
            const aktuell = w.id === KUENSTLER;
            return (
              <li key={w.id} role="none">
                <a role="menuitem" aria-current={aktuell ? "page" : undefined}
                   href={aktuell ? "/verwaltung/" : `${w.adresse}/verwaltung/`}
                   className="flex items-baseline gap-2 px-3 py-1.5 hover:bg-stone-100">
                  <span className="w-4" aria-hidden="true">{aktuell ? "✓" : ""}</span>
                  <span>{w.name}</span>
                  <span className="ml-auto text-xs text-stone-500">{w.id}</span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </span>
  );
}
