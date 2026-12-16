import { addDoc, collection, onSnapshot, serverTimestamp } from "firebase/firestore";
import { auth, db } from "./firebaseClient.js";
import { LAEUFT } from "./Veroeffentlichen.jsx";

const FRIST = 60_000;   // so lange auf die Funktion warten

/**
 * Eine Website löschen oder wiederherstellen (#443), nur Super-Admins: legt eine
 * Anfrage websiteAenderungen/{id} an und wartet, bis die Funktion websiteAendern
 * (gcf/websites.js) das Register geändert hat. Den Build danach zeigt bauStand().
 */
export async function websiteAendern(kennung, art) {
  const ref = await addDoc(collection(db, "websiteAenderungen"), { kennung, art,
    von: auth.currentUser.email, angefordert: serverTimestamp(), status: "angefordert" });
  let weg, uhr;
  try {
    await new Promise((fertig, scheitert) => {
      uhr = setTimeout(() => scheitert(new Error("Noch keine Antwort. Vielleicht wird gerade eine neue Version eingespielt; in ein paar Minuten nachsehen.")), FRIST);
      weg = onSnapshot(ref, d => {
        if (d.get("status") === "erledigt") fertig();
        if (d.get("status") === "fehler") scheitert(new Error(d.get("meldung") || "Das hat nicht geklappt."));
      }, scheitert);
    });
  } finally {
    weg?.();
    clearTimeout(uhr);
  }
}

/**
 * Noch ein Build nach einem gescheiterten; nimmt eine gelöschte Website vom Netz
 * (gcf/publish.js). Ihre eigene Verwaltung ist dafür vielleicht nicht erreichbar.
 */
export const nochmalBauen = kennung => addDoc(collection(db, "artists", kennung, "veroeffentlichungen"),
  { von: auth.currentUser.email, angefordert: serverTimestamp(), status: "angefordert" });

// Ältere Anfragen haben ihre Statusmeldung verloren (wie VERALTET in gcf/publish.js).
const VERALTET = 30 * 60 * 1000;
const wann = d => d.get("angefordert")?.toMillis() ?? Infinity;   // noch ohne Serverzeit: gerade eben

/** Die letzte Veröffentlichung: "baut", "fertig", "fehler" oder "unklar" (keine, oder ihre Statusmeldung ging verloren). */
export function bauStand(docs) {
  const letzte = docs.reduce((a, b) => a && wann(a) >= wann(b) ? a : b, undefined);
  const status = letzte?.get("status");
  if (LAEUFT.includes(status)) return wann(letzte) > Date.now() - VERALTET ? "baut" : "unklar";
  return status === "fertig" || status === "fehler" ? status : "unklar";
}

/** „14.1.2027“ aus einem Firestore-Timestamp. */
export const tag = t => t ? t.toDate().toLocaleDateString("de-DE") : "…";
