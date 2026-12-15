import { useEffect, useRef, useState } from "react";
import { addDoc, collection, doc, onSnapshot, serverTimestamp } from "firebase/firestore";
import { auth, db } from "./firebaseClient.js";
import { hauptknopf, knopf } from "./knoepfe.js";
import { Dreht } from "./Veroeffentlichen.jsx";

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

// Übliche Dauer eines Builds, nur für den geschätzten Balken.
const BAUZEIT = 70_000;

/**
 * Balken während des Builds. Cloud Build meldet nur Anfang und Ende, also geschätzt
 * nach der Zeit: wird immer langsamer und bleibt unter 95 %, bis der Build fertig ist.
 */
function Balken() {
  const [anteil, setAnteil] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const uhr = setInterval(() => setAnteil(0.95 * (1 - Math.exp(-2 * (Date.now() - start) / BAUZEIT))), 500);
    return () => clearInterval(uhr);
  }, []);
  return (
    <span aria-hidden="true" className="mt-1 block h-1.5 overflow-hidden rounded bg-stone-200">
      <span className="block h-full rounded bg-blue-700 transition-[width] duration-500" style={{ width: `${anteil * 100}%` }} />
    </span>
  );
}

// Schritte im Dialog; `stand` → der Schritt, der gerade läuft.
const SCHRITTE = ["Anlegen", "Bauen", "Online"];
const SCHRITT = { wartet: 0, langsam: 0, baut: 1, baufehler: 1, fertig: 3 };

function Schritte({ stand, angelegt }) {
  const jetzt = SCHRITT[stand] ?? (angelegt ? 1 : 0);   // unklar: so weit war es
  return (
    <ol className="space-y-1.5">
      {SCHRITTE.map((s, i) => {
        const laeuft = i === jetzt && !["baufehler", "unklar"].includes(stand);
        return (
          <li key={s} className="flex gap-2" aria-current={laeuft ? "step" : undefined}>
            <span className="w-4 shrink-0 text-center">
              {i < jetzt ? <span className="text-green-700">✓<span className="sr-only"> erledigt:</span></span>
                : laeuft ? <Dreht />
                : i === jetzt && stand === "baufehler" ? <span className="text-red-700">✗<span className="sr-only"> gescheitert:</span></span>
                : <span aria-hidden="true" className="text-stone-400">○</span>}
            </span>
            <span className={"flex-1 " + (i > jetzt ? "text-stone-500" : "")}>{s}{stand === "baut" && i === 1 && <Balken />}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** `domain`: was hinter der Kennung steht, für die Vorschau der Adresse. */
export default function NeueWebsite({ domain, schliessen }) {
  const dialog = useRef();
  const zu = useRef();   // „Schließen“: bekommt den Fokus, wenn das Formular den Schritten weicht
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
  useEffect(() => {
    if (stand !== "wartet") return;
    zu.current?.focus();
    const uhr = setTimeout(() => setStand(s => s === "wartet" ? "langsam" : s), LANGSAM);   // auch offline
    return () => clearTimeout(uhr);
  }, [stand]);

  // Ein Ergebnis bleibt stehen, auch wenn danach die Verbindung abbricht.
  const unlesbar = () => setStand(s => s === "fertig" || s === "baufehler" ? s : "unklar");

  useEffect(() => {
    if (!anfrage) return;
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
    }, unlesbar);
    return weg;
  }, [anfrage]);

  useEffect(() => {
    if (!bau) return;
    return onSnapshot(bau, d => {
      if (d.get("status") === "fertig") setStand("fertig");
      if (d.get("status") === "fehler") { setFehler(d.get("meldung")); setStand("baufehler"); }
    }, unlesbar);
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
    zu.current?.focus();   // der Knopf verschwindet
    try {
      setBau(await addDoc(collection(db, "artists", kennung, "veroeffentlichungen"), { von: auth.currentUser.email,
        angefordert: serverTimestamp(), status: "angefordert", notiz: "Neue Website, noch einmal" }));
    } catch (f) {
      setFehler(f.message);
      setStand("baufehler");
    }
  }

  const meldung = {
    wartet: `„${wer}“ wird angelegt…`,
    langsam: "Noch keine Antwort. Vielleicht wird gerade eine neue Version eingespielt; später noch einmal im Menü der Websites nachsehen.",
    baut: `„${wer}“ ist angelegt. Die Website wird jetzt gebaut, das dauert meist ein bis zwei Minuten. Dieses Fenster kann zu; das Menü der Websites zeigt, solange gebaut wird.`,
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
        {!stand ? (
          <div className="space-y-3">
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
          </div>
        ) : <Schritte stand={stand} angelegt={!!adresse} />}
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
