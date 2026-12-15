import { useEffect, useState } from "react";
import { addDoc, collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp } from "firebase/firestore";
import { auth, db, KUENSTLER, kuenstler } from "./firebaseClient.js";
import { gefahrknopf, knopf } from "./knoepfe.js";
import { Dreht } from "./Veroeffentlichen.jsx";
import { bauStand, tag, websiteAendern } from "./websiteAendern.js";

/**
 * „Website löschen“ am Ende der Einstellungen (#443), nur für Super-Admins und nur
 * bei Websites als Daten; die aus Terraform tragen `projekt` im Register. Gelöscht
 * heißt: vom Netz, die Daten bleiben bis `loeschenAb`. Wiederherstellen geht hier,
 * solange diese Seite noch offen ist, und im Menü jeder anderen Website.
 */
export default function WebsiteLoeschen() {
  const [eintrag, setEintrag] = useState();
  const [eingabe, setEingabe] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState();

  useEffect(() => onSnapshot(doc(db, "websites", KUENSTLER), d => setEintrag(d.data()), () => setEintrag(undefined)), []);
  if (!eintrag || eintrag.projekt) return null;

  async function aendern(art) {
    setFehler(undefined); setLaeuft(true);
    try {
      await websiteAendern(KUENSTLER, art);
      setEingabe("");
    } catch (e) {
      setFehler(e.message);
    } finally {
      setLaeuft(false);
    }
  }

  return (
    <section aria-labelledby="website-loeschen" className="mt-10 space-y-3 rounded border border-red-700 p-4">
      <h2 id="website-loeschen" className="text-lg font-semibold">Website löschen</h2>
      {eintrag.geloescht ? (
        <>
          <p>Diese Website ist gelöscht. Werke und Bilder bleiben bis {tag(eintrag.loeschenAb)} erhalten. So lange lässt sie
            sich wiederherstellen, auch im Menü der Websites oben auf jeder anderen Website.</p>
          <Netz />
          <button type="button" className={knopf} disabled={laeuft} onClick={() => aendern("wiederherstellen")}>
            {laeuft ? "Wird wiederhergestellt…" : "Wiederherstellen"}
          </button>
        </>
      ) : (
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (eingabe === KUENSTLER) aendern("loeschen"); }}>
          <p>Die Website geht sofort vom Netz, auch diese Verwaltung. Werke und Bilder bleiben 30 Tage erhalten, so lange
            lässt sie sich wiederherstellen. Danach wird alles endgültig gelöscht.</p>
          <label className="block">
            <span className="text-sm text-gray-600">Zur Bestätigung die Kennung eingeben: <b>{KUENSTLER}</b></span>
            <input className="border p-1 w-full disabled:bg-gray-100" value={eingabe} disabled={laeuft} autoComplete="off"
                   autoCapitalize="none" spellCheck={false} onChange={e => setEingabe(e.target.value.trim())} />
          </label>
          <button className={gefahrknopf} disabled={laeuft || eingabe !== KUENSTLER}>
            {laeuft ? "Wird gelöscht…" : "Website löschen"}
          </button>
        </form>
      )}
      <p role="alert" className="text-red-700 empty:hidden">{fehler}</p>
    </section>
  );
}

/** Ob die gelöschte Website schon vom Netz ist: der Stand ihres letzten Builds. */
function Netz() {
  const [bau, setBau] = useState("baut");
  const [fehler, setFehler] = useState();
  const sammlung = collection(kuenstler, "veroeffentlichungen");
  useEffect(() => onSnapshot(query(sammlung, orderBy("angefordert", "desc"), limit(1)),
    s => setBau(bauStand(s.docs)), () => setBau("unklar")), []);
  // Ein Build einer gelöschten Website nimmt sie vom Netz (gcf/publish.js).
  const nochmal = () => addDoc(sammlung, { von: auth.currentUser.email, angefordert: serverTimestamp(), status: "angefordert" })
    .then(() => setFehler(undefined), e => setFehler(e.message));
  return (
    <>
      <p role="status">
        {bau === "baut" && <><Dreht />Sie wird gerade vom Netz genommen, das dauert etwa eine Minute.</>}
        {bau === "fehler" && "Sie ist noch online: Das Abschalten ist gescheitert."}
        {bau === "unklar" && "Ob sie noch online ist, lässt sich gerade nicht lesen."}
        {!bau && "Sie ist nicht mehr online."}
      </p>
      {bau === "fehler" && <button type="button" className={gefahrknopf} onClick={nochmal}>Noch einmal abschalten</button>}
      <p role="alert" className="text-red-700 empty:hidden">{fehler}</p>
    </>
  );
}
