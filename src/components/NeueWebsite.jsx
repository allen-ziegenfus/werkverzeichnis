import { useEffect, useRef, useState } from "react";
import { addDoc, collection, doc, onSnapshot, serverTimestamp } from "firebase/firestore";
import { auth, db } from "./firebaseClient.js";
import { hauptknopf, knopf } from "./knoepfe.js";

/**
 * „Neue Website…“ im Menü der Websites (#443), nur für Super-Admins: legt eine
 * Anfrage neueWebsites/{id} an; die Funktion websiteAnlegen (gcf/websites.js)
 * prüft sie, legt die Website an und startet den ersten Build. Der Dialog zeigt,
 * wie weit es ist; schließen kann man ihn jederzeit, es läuft weiter.
 */

// Der letzte Teil des Namens: „Erika Beispiel“ → „beispiel“.
const vorschlag = name => name.trim().split(/\s+/).pop().toLowerCase()
  .replaceAll("ä", "ae").replaceAll("ö", "oe").replaceAll("ü", "ue").replaceAll("ß", "ss")
  .normalize("NFD").replace(/[^a-z0-9-]/g, "").slice(0, 28).replace(/^-+|-+$/g, "");

const feld = "border p-1 w-full";

// Nach dieser Zeit ohne Antwort der Funktion ein Hinweis (etwa während eines Deploys).
const LANGSAM = 60_000;

/** `domain`: was hinter der Kennung steht, für die Vorschau der Adresse. */
export default function NeueWebsite({ domain, schliessen }) {
  const dialog = useRef();
  const zu = useRef();   // „Schließen“: bekommt den Fokus, wenn das Formular gesperrt wird
  const [name, setName] = useState("");
  const [eigene, setEigene] = useState();     // undefined: folgt dem Namen
  const [admin, setAdmin] = useState("");
  const [anfrage, setAnfrage] = useState();   // Dokument in neueWebsites, sobald abgeschickt
  const [bau, setBau] = useState();           // Dokument der Veröffentlichung, sobald angelegt
  const [adresse, setAdresse] = useState();
  // undefined (Formular) | wartet | langsam | baut | fertig | baufehler | unklar
  const [stand, setStand] = useState();
  const [fehler, setFehler] = useState();
  const kennung = eigene ?? vorschlag(name);
  const wer = name.trim();

  useEffect(() => { dialog.current.showModal(); }, []);
  useEffect(() => { if (stand === "wartet") zu.current?.focus(); }, [stand]);

  useEffect(() => {
    if (!anfrage) return;
    const uhr = setTimeout(() => setStand(s => s === "wartet" ? "langsam" : s), LANGSAM);
    const weg = onSnapshot(anfrage, d => {
      if (d.get("status") === "fehler") {
        setFehler(d.get("meldung") || "Anlegen gescheitert.");
        setStand(undefined);
        setAnfrage(undefined);
      } else if (d.get("status") === "angelegt") {
        setAdresse(d.get("adresse"));
        setStand(s => s === "wartet" || s === "langsam" ? "baut" : s);
        setBau(b => b ?? doc(db, "artists", d.get("kennung"), "veroeffentlichungen", "erste"));
      }
    }, () => setStand("unklar"));
    return () => { clearTimeout(uhr); weg(); };
  }, [anfrage]);

  useEffect(() => {
    if (!bau) return;
    return onSnapshot(bau, d => {
      if (d.get("status") === "fertig") setStand("fertig");
      if (d.get("status") === "fehler") { setFehler(d.get("meldung")); setStand("baufehler"); }
    }, () => setStand("unklar"));
  }, [bau]);

  async function anlegen(e) {
    e.preventDefault();
    setFehler(undefined);
    setStand("wartet");
    try {
      setAnfrage(await addDoc(collection(db, "neueWebsites"), { kennung, name: wer, admin: admin.trim(),
        von: auth.currentUser.email, angefordert: serverTimestamp(), status: "angefordert" }));
    } catch (f) {
      setFehler(f.message);
      setStand(undefined);
    }
  }

  // Wie der Knopf „Veröffentlichen“ der neuen Website; ihre Verwaltung gibt es ohne ersten Build noch nicht.
  async function nochmal() {
    setFehler(undefined);
    setStand("baut");
    try {
      setBau(await addDoc(collection(db, "artists", kennung, "veroeffentlichungen"), { von: auth.currentUser.email,
        angefordert: serverTimestamp(), status: "angefordert", notiz: "Neue Website, noch einmal" }));
    } catch (f) {
      setFehler(f.message);
      setStand("baufehler");
    }
  }

  const meldung = {
    wartet: "Wird angelegt…",
    langsam: "Noch keine Antwort. Vielleicht wird gerade eine neue Version eingespielt; später noch einmal im Menü der Websites nachsehen.",
    baut: `„${wer}“ ist angelegt. Die Website wird jetzt gebaut, das dauert etwa zwei Minuten. Dieses Fenster kann zu.`,
    fertig: `„${wer}“ ist online. In der Verwaltung dort noch einmal anmelden.`,
    baufehler: `„${wer}“ ist angelegt, aber der Build ist gescheitert.`,
    unklar: "Der Stand lässt sich gerade nicht lesen. Es läuft weiter; später im Menü der Websites nachsehen.",
  }[stand];

  return (
    <dialog ref={dialog} aria-labelledby="neue-website" onClose={schliessen}
            className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded border border-stone-950 bg-white p-5 text-sm
                       text-black shadow-lg backdrop:bg-black/50">
      <h2 id="neue-website" className="mb-3 text-lg">Neue Website</h2>
      <form onSubmit={anlegen} className="space-y-3">
        {!adresse && (
          <fieldset disabled={!!stand} className="space-y-3">
            <label className="block">Name der Künstlerin oder des Künstlers
              <input className={feld} value={name} required maxLength={150} autoFocus autoComplete="off"
                     onChange={e => setName(e.target.value)} />
            </label>
            <label className="block">Kennung
              <input className={feld} value={kennung} required maxLength={28} autoComplete="off" autoCapitalize="none" spellCheck={false}
                     pattern="[a-z0-9]([a-z0-9\-]*[a-z0-9])?" title="Kleinbuchstaben, Ziffern und Bindestriche (nicht am Anfang oder Ende)"
                     aria-describedby="neue-website-adresse" onChange={e => setEigene(e.target.value.toLowerCase())} />
            </label>
            <p id="neue-website-adresse" className="text-gray-600 break-all">
              Adresse: {kennung || "…"}.{domain}<br />Die Kennung lässt sich später nicht ändern.
            </p>
            <label className="block">E-Mail der ersten Admin (kann leer bleiben)
              <input className={feld} type="email" value={admin} maxLength={200} autoComplete="off" placeholder="name@gmail.com"
                     onChange={e => setAdmin(e.target.value)} />
            </label>
          </fieldset>
        )}
        {/* Immer im DOM, damit Screenreader jede Änderung ansagen. */}
        <p role="status" className="empty:hidden">{meldung}</p>
        <p role="alert" className="text-red-700 empty:hidden">{fehler}</p>
        {adresse && (
          <p className="break-all">{stand === "fertig"
            ? <a className="underline hover:no-underline" href={`${adresse}/verwaltung/`}>{adresse}/verwaltung/</a> : adresse}</p>
        )}
        <div className="flex justify-end gap-2">
          <button ref={zu} type="button" className={knopf} onClick={() => dialog.current.close()}>{stand ? "Schließen" : "Abbrechen"}</button>
          {!stand && <button className={hauptknopf}>Anlegen</button>}
          {stand === "baufehler" && <button type="button" className={hauptknopf} onClick={nochmal}>Noch einmal bauen</button>}
        </div>
      </form>
    </dialog>
  );
}
