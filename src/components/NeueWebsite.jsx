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

/** `domain`: was hinter der Kennung steht, für die Vorschau der Adresse. */
export default function NeueWebsite({ domain, schliessen }) {
  const dialog = useRef();
  const [name, setName] = useState("");
  const [eigene, setEigene] = useState();   // undefined: folgt dem Namen
  const [admin, setAdmin] = useState("");
  const [anfrage, setAnfrage] = useState();   // { ref, kennung }, sobald abgeschickt
  const [stand, setStand] = useState();       // sendet | angefordert | angelegt | fertig | baufehler
  const [adresse, setAdresse] = useState();
  const [fehler, setFehler] = useState();
  const kennung = eigene ?? vorschlag(name);

  useEffect(() => { dialog.current.showModal(); }, []);

  // Erst die Anfrage, dann ihre erste Veröffentlichung.
  useEffect(() => {
    if (!anfrage) return;
    const scheitert = e => { setFehler(e.message); setStand(undefined); setAnfrage(undefined); };
    let wegBau;
    const weg = onSnapshot(anfrage.ref, d => {
      if (d.get("status") === "fehler") scheitert(new Error(d.get("meldung") || "Anlegen gescheitert."));
      if (d.get("status") !== "angelegt" || wegBau) return;
      setAdresse(d.get("adresse"));
      setStand("angelegt");
      wegBau = onSnapshot(doc(db, "artists", anfrage.kennung, "veroeffentlichungen", "erste"), b => {
        if (b.get("status") === "fertig") setStand("fertig");
        if (b.get("status") === "fehler") { setStand("baufehler"); setFehler(b.get("meldung")); }
      }, () => setStand("baufehler"));
    }, scheitert);
    return () => { weg(); wegBau?.(); };
  }, [anfrage]);

  async function anlegen(e) {
    e.preventDefault();
    setFehler(undefined);
    setStand("sendet");
    try {
      const ref = await addDoc(collection(db, "neueWebsites"), { kennung, name: name.trim(), admin: admin.trim(),
        von: auth.currentUser.email, angefordert: serverTimestamp(), status: "angefordert" });
      setStand("angefordert");
      setAnfrage({ ref, kennung });
    } catch (f) {
      setFehler(f.message);
      setStand(undefined);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="neue-website" onClose={schliessen}
            className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded border border-stone-950 bg-white p-5 text-sm
                       text-black shadow-lg backdrop:bg-black/50">
      <h2 id="neue-website" className="mb-3 text-lg">Neue Website</h2>
      {!adresse ? (
        <form onSubmit={anlegen} className="space-y-3">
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
          {fehler && <p role="alert" className="text-red-700">{fehler}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className={knopf} onClick={() => dialog.current.close()}>{stand ? "Schließen" : "Abbrechen"}</button>
            <button className={hauptknopf} disabled={!!stand}>{stand ? "Wird angelegt…" : "Anlegen"}</button>
          </div>
        </form>
      ) : (
        <div className="space-y-3">
          <div role="status">
            {stand === "angelegt" && <p>„{name.trim()}“ ist angelegt. Die Website wird jetzt gebaut, das dauert etwa zwei Minuten.
              Dieses Fenster kann zu.</p>}
            {stand === "fertig" && <p>„{name.trim()}“ ist online. In der Verwaltung dort noch einmal anmelden.</p>}
            {stand === "baufehler" && <p className="text-red-700">„{name.trim()}“ ist angelegt, aber der erste Build ist
              gescheitert{fehler ? `: ${fehler}` : "."}</p>}
          </div>
          <p className="break-all">{stand === "fertig"
            ? <a className="underline hover:no-underline" href={`${adresse}/verwaltung/`}>{adresse}/verwaltung/</a> : adresse}</p>
          <div className="flex justify-end">
            <button type="button" className={knopf} onClick={() => dialog.current.close()}>Schließen</button>
          </div>
        </div>
      )}
    </dialog>
  );
}
