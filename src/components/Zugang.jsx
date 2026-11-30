import { useEffect, useState } from "react";
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup } from "firebase/auth";
import { getDoc } from "firebase/firestore";
import { darf } from "../werkverzeichnis/permissions.js";
import { auth, kuenstler } from "./firebaseClient.js";
import Skelett from "./Skelett.jsx";
import { knopf } from "./knoepfe.js";
import { gemessen, zeit } from "./messen.js";

/**
 * Wer angemeldet ist und was er bei der Künstler:in dieser Website darf.
 * `nutzer`: undefined solange unbekannt, sonst null oder der Firebase-Nutzer.
 * `wer`: undefined solange unbekannt, null ohne Rolle, sonst { superAdmin, rolle }
 * für darf() aus permissions.js. `fehler`: Das Laden scheiterte (etwa offline);
 * `erneut()` versucht es noch einmal.
 */
// Die letzte Prüfung gilt weiter, solange die Seite nicht neu lädt: Ein Wechsel
// des Bereichs in der Verwaltung (#90) zeigt so nicht jedes Mal erst „…“.
const bekannt = { nutzer: undefined, wer: undefined, pruefung: undefined };

// Kopf, Werkzeugleiste und Zugang rufen useZugang() gleichzeitig auf (#390): Die
// laufende Prüfung je Nutzer wird geteilt, damit das Dokument nur einmal gelesen
// wird. Scheitert sie, wird sie vergessen; erneut() startet ohnehin neu.
function pruefen(nutzer) {
  if (bekannt.pruefung?.nutzer === nutzer) return bekannt.pruefung.ergebnis;
  const ergebnis = gemessen("Rollenprüfung", async () => {
    const superAdmin = (await nutzer.getIdTokenResult()).claims.superAdmin === true;
    let rolle;
    try {
      rolle = (await getDoc(kuenstler)).get("roles")?.[nutzer.email];
    } catch (e) {
      // Ohne Rolle darf man das Dokument nicht lesen; alles andere ist ein Fehler.
      if (e.code !== "permission-denied") throw e;
    }
    const wer = superAdmin || rolle ? { superAdmin, rolle } : null;
    if (nutzer === bekannt.nutzer) bekannt.wer = wer;
    return wer;
  });
  const pruefung = { nutzer, ergebnis };
  bekannt.pruefung = pruefung;
  ergebnis.catch(() => { if (bekannt.pruefung === pruefung) bekannt.pruefung = undefined; });
  return ergebnis;
}

export function useZugang() {
  const [nutzer, setNutzer] = useState(bekannt.nutzer);
  const [wer, setWer] = useState(bekannt.wer);
  const [fehler, setFehler] = useState();
  const [versuch, setVersuch] = useState(0);

  useEffect(() => onAuthStateChanged(auth, n => {
    if (bekannt.nutzer === undefined) zeit(`Anmeldung bekannt (${n ? "angemeldet" : "nicht angemeldet"})`);
    if (n?.uid !== bekannt.nutzer?.uid) bekannt.wer = undefined;
    bekannt.nutzer = n;
    setNutzer(n);
  }), []);

  useEffect(() => {
    if (nutzer && versuch === 0 && nutzer === bekannt.nutzer && bekannt.wer !== undefined) {
      setWer(bekannt.wer);
      return;
    }
    setWer(undefined);
    setFehler(undefined);
    if (!nutzer) return;
    if (versuch > 0) bekannt.pruefung = undefined;
    let aktuell = true;
    pruefen(nutzer).then(
      ergebnis => { if (aktuell) setWer(ergebnis); },
      e => { if (aktuell) setFehler(e.message); });
    return () => { aktuell = false; };
  }, [nutzer, versuch]);

  return { nutzer, wer, fehler, erneut: () => setVersuch(v => v + 1) };
}


/**
 * Rahmen jeder Verwaltungsseite: Anmeldung, dann `kinder({ nutzer, wer })`, wenn
 * `berechtigung` erlaubt ist. Durchgesetzt wird das von firestore.rules; dies
 * blendet nur aus, was man ohnehin nicht dürfte.
 */
export default function Zugang({ berechtigung = "lesen", kinder }) {
  const { nutzer, wer, fehler: ladefehler, erneut } = useZugang();
  const [fehler, setFehler] = useState();

  if (nutzer && ladefehler) return (
    <div className="space-y-2">
      <p className="text-red-700">Anmeldung konnte nicht geprüft werden: {ladefehler}</p>
      <button className={knopf} onClick={erneut}>Erneut versuchen</button>
    </div>
  );

  if (nutzer === undefined || (nutzer && wer === undefined)) return <Skelett />;

  if (!nutzer) return (
    <div className="space-y-2">
      {fehler && <p className="text-red-700">{fehler}</p>}
      <button className={knopf} onClick={() =>
        signInWithPopup(auth, new GoogleAuthProvider()).catch(e => setFehler(e.message))}>
        Mit Google anmelden
      </button>
    </div>
  );

  if (!wer || !darf(wer, berechtigung)) return (
    <p>Kein Zugriff: {nutzer.email} darf das bei dieser Website nicht.</p>
  );

  return kinder({ nutzer, wer });
}
