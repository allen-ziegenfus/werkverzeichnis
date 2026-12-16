import { useEffect, useId, useRef, useState } from "react";
import { collection, doc, getDoc, getDocs, limit, onSnapshot, orderBy, query } from "firebase/firestore";
import { db, KUENSTLER } from "./firebaseClient.js";
import { knopfKlein } from "./knoepfe.js";
import NeueWebsite from "./NeueWebsite.jsx";
import { Dreht } from "./Veroeffentlichen.jsx";
import { bauStand, nochmalBauen, tag, websiteAendern } from "./websiteAendern.js";

/**
 * Der Name der Website im Kopf der Verwaltung, für Super-Admins als Menü aller
 * Websites des Projekts (#443): aus dem Register websites/{a} (nur sie dürfen es
 * lesen), Namen aus artists/{a}.titel. Ein Eintrag öffnet die Verwaltung der
 * anderen Adresse (dort eigene Anmeldung); Wechsel an Ort und Stelle kommt später.
 * Daneben steht, ob eine Website gerade gebaut wird oder ihr letzter Build gescheitert ist. Darunter „Neue Website…“
 * und gelöschte Websites, solange sie sich wiederherstellen lassen. Ohne Super-Admin oder ohne Register (Projekte mit
 * einer Website): nur der Name.
 *
 * Aufklappen als Disclosure (Knopf mit aria-expanded und einer Liste von Links),
 * kein ARIA-Menü: Das verspräche Pfeiltasten und Fokusführung.
 */

// Wie in gcf/seiten.js: nur https://host, ohne Pfad.
const ADRESSE = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+$/;

export default function WebsiteMenue({ kuenstlerName, superAdmin }) {
  const [websites, setWebsites] = useState();
  const [bau, setBau] = useState({});         // Kennung → bauStand
  const [offen, setOffen] = useState(false);
  const [neu, setNeu] = useState(false);      // Dialog „Neue Website“
  const [holt, setHolt] = useState();         // Kennung, die gerade wiederhergestellt wird
  const [fehler, setFehler] = useState();
  const [meldung, setMeldung] = useState();   // was zuletzt gelang, auch für Screenreader
  const [runde, setRunde] = useState(0);      // zählt hoch, um die Liste neu zu laden
  const rahmen = useRef();
  const knopf = useRef();
  const listeId = useId();

  useEffect(() => {
    if (!superAdmin) { setWebsites(undefined); setOffen(false); return; }
    let aktiv = true;
    (async () => {
      const snap = await getDocs(collection(db, "websites"));
      const liste = await Promise.all(snap.docs
        .filter(d => ADRESSE.test(d.get("adresse") ?? ""))
        .map(async d => ({
          id: d.id,
          adresse: d.get("adresse"),
          geloescht: !!d.get("geloescht"),
          loeschenAb: d.get("loeschenAb"),
          name: (await getDoc(doc(db, "artists", d.id)).catch(() => null))?.get("titel") || d.id,
        })));
      liste.sort((a, b) => a.name.localeCompare(b.name, "de"));
      if (aktiv) setWebsites(liste);
    })().catch(() => aktiv && setWebsites(w => w ?? []));   // ohne Register: nur der Name; beim Neuladen bleibt die alte Liste
    return () => { aktiv = false; };
  }, [superAdmin, runde]);

  // Stand der Builds, nur solange das Menü offen ist. An den Kennungen, nicht an der
  // Liste: Die lädt bei jedem Öffnen neu.
  const kennungen = websites?.map(w => w.id).sort().join(" ");
  useEffect(() => {
    if (!offen) { setBau({}); return; }
    if (!kennungen) return;
    const weg = kennungen.split(" ").map(id => onSnapshot(
      query(collection(db, "artists", id, "veroeffentlichungen"), orderBy("angefordert", "desc"), limit(1)),
      s => setBau(b => ({ ...b, [id]: bauStand(s.docs) })),
      () => setBau(b => ({ ...b, [id]: undefined }))));
    return () => weg.forEach(w => w());
  }, [offen, kennungen]);

  // Schließen bei Tipp oder Klick daneben (pointerdown: iOS schickt dort kein
  // mousedown) und mit Escape; dann zurück auf den Knopf.
  useEffect(() => {
    if (!offen) return;
    const daneben = e => rahmen.current?.contains(e.target) || setOffen(false);
    const taste = e => { if (e.key === "Escape") { setOffen(false); knopf.current?.focus(); } };
    document.addEventListener("pointerdown", daneben);
    document.addEventListener("keydown", taste);
    return () => { document.removeEventListener("pointerdown", daneben); document.removeEventListener("keydown", taste); };
  }, [offen]);

  // Knöpfe im Menü bleiben dabei fokussierbar (aria-disabled): Verlöre einer den Fokus, schlösse das Menü.
  async function ausfuehren(w, tun, gelungen) {
    if (holt) return;
    setFehler(undefined); setMeldung(undefined); setHolt(w.id);
    try {
      await tun();
      knopf.current?.focus();   // der geklickte Knopf verschwindet
      setMeldung(gelungen);
    } catch (e) {
      setFehler(e.message);
    } finally {
      setHolt(undefined);
      setRunde(r => r + 1);   // auch nach einem Fehler: Vielleicht war jemand anders schneller
    }
  }
  const wiederherstellen = w => ausfuehren(w, () => websiteAendern(w.id, "wiederherstellen"), `${w.name} wird wiederhergestellt.`);
  const nochmal = w => ausfuehren(w, () => nochmalBauen(w.id), `${w.name}: noch ein Versuch läuft.`);
  const kleiner = `${knopfKlein} whitespace-nowrap text-xs aria-disabled:opacity-40`;

  const name = <><b>Verwaltung</b> · {kuenstlerName}</>;
  if (!websites?.length) return <a href="/verwaltung/" className="text-base">{name}</a>;

  // Neue Adressen entstehen neben der dieser Website: https://<kennung>.<domain>.
  const hier = websites.find(w => w.id === KUENSTLER)?.adresse;
  const domain = hier?.startsWith(`https://${KUENSTLER}.`) ? hier.slice(`https://${KUENSTLER}.`.length) : undefined;

  const geloeschte = websites.filter(w => w.geloescht && w.id !== KUENSTLER);

  return (
    // Fokus verlässt das Menü (Tab hinaus): schließen.
    <span ref={rahmen} className="relative text-base"
          onBlur={e => rahmen.current?.contains(e.relatedTarget) || setOffen(false)}>
      <button ref={knopf} type="button" aria-expanded={offen} aria-controls={listeId}
              onClick={() => { if (!offen) setRunde(r => r + 1); setOffen(!offen); setMeldung(undefined); setFehler(undefined); }} className="hover:underline">
        {name} <span aria-hidden="true">▾</span>
      </button>
      <ul id={listeId} hidden={!offen}
          className="absolute left-0 top-full mt-1 w-max min-w-60 max-w-[calc(100vw-2rem)] rounded border border-stone-950
                     bg-white text-black shadow-lg py-1 text-sm z-50">
        {websites.filter(w => !w.geloescht || w.id === KUENSTLER).map(w => {
          const aktuell = w.id === KUENSTLER;
          return (
            <li key={w.id} className="flex items-baseline">
              <a aria-current={aktuell ? "page" : undefined}
                 href={aktuell ? "/verwaltung/" : `${w.adresse}/verwaltung/`}
                 className="flex min-w-0 grow items-baseline gap-2 px-3 py-1.5 hover:bg-stone-100 focus:bg-stone-100">
                <span className="w-4 shrink-0" aria-hidden="true">{aktuell ? "✓" : ""}</span>
                <span className="min-w-0 break-words">{w.name}</span>
                {bau[w.id] === "fehler" && <span className="whitespace-nowrap text-xs text-red-700">Build gescheitert</span>}
                {bau[w.id] === "baut" && <span className="whitespace-nowrap text-xs text-stone-600"><Dreht />wird gebaut</span>}
                <span className="ml-auto min-w-0 break-all text-xs text-stone-500">{w.id}</span>
              </a>
              {bau[w.id] === "fehler" && (
                <button type="button" className={kleiner + " mr-3"} aria-disabled={!!holt} aria-label={`${w.name} noch einmal bauen`}
                        onClick={() => nochmal(w)}>Noch einmal</button>
              )}
            </li>
          );
        })}
        {domain && (
          <li className="mt-1 border-t border-stone-300 pt-1">
            <button type="button" className="w-full py-1.5 pl-9 pr-3 text-left hover:bg-stone-100 focus:bg-stone-100"
                    onClick={() => { setOffen(false); setNeu(true); }}>
              Neue Website…
            </button>
          </li>
        )}
        {geloeschte.length > 0 && (
          <li className="mt-1 border-t border-stone-300 pt-1">
            <p className="py-1 pl-9 pr-3 text-xs text-stone-500">Gelöscht</p>
            <ul>
              {geloeschte.map(w => (
                <li key={w.id} className="flex items-baseline gap-2 py-1 pl-9 pr-3">
                  <span className="min-w-0 break-words text-stone-600">{w.name} <span className="text-xs">bis {tag(w.loeschenAb)}</span>
                    {bau[w.id] === "baut" && <span className="block text-xs"><Dreht />wird abgeschaltet</span>}
                    {bau[w.id] === "fehler" && <span className="block text-xs text-red-700">noch online, Abschalten gescheitert</span>}
                    {bau[w.id] === "unklar" && <span className="block text-xs text-red-700">vielleicht noch online</span>}
                  </span>
                  <span className="ml-auto flex shrink-0 gap-1">
                    {["fehler", "unklar"].includes(bau[w.id]) && (
                      <button type="button" className={kleiner} aria-disabled={!!holt} aria-label={`${w.name} noch einmal abschalten`}
                              onClick={() => nochmal(w)}>Abschalten</button>
                    )}
                    <button type="button" className={kleiner} aria-disabled={!!holt} aria-label={`${w.name} wiederherstellen`}
                            onClick={() => wiederherstellen(w)}>{holt === w.id ? "Moment…" : "Wiederherstellen"}</button>
                  </span>
                </li>
              ))}
            </ul>
          </li>
        )}
        <li className="max-w-80 pl-9 pr-3">
          <p role="status" className="py-1 empty:py-0">{meldung}</p>
          <p role="alert" className="py-1 text-red-700 empty:py-0">{fehler}</p>
        </li>
      </ul>
      {neu && <NeueWebsite domain={domain}
                           schliessen={() => { setNeu(false); setRunde(r => r + 1); knopf.current?.focus(); }} />}
    </span>
  );
}
