import { addDoc, collection, onSnapshot, serverTimestamp } from "firebase/firestore";
import { auth, db } from "./firebaseClient.js";
import { LAEUFT } from "./Veroeffentlichen.jsx";

/**
 * Eine Website löschen oder wiederherstellen (#443), nur Super-Admins: legt eine
 * Anfrage websiteAenderungen/{id} an und wartet, bis die Funktion websiteAendern
 * (gcf/websites.js) das Register geändert hat. Den Build danach zeigt bauStand().
 */
export async function websiteAendern(kennung, art) {
  const ref = await addDoc(collection(db, "websiteAenderungen"), { kennung, art,
    von: auth.currentUser.email, angefordert: serverTimestamp(), status: "angefordert" });
  let weg;
  try {
    await new Promise((fertig, scheitert) => {
      weg = onSnapshot(ref, d => {
        if (d.get("status") === "erledigt") fertig();
        if (d.get("status") === "fehler") scheitert(new Error(d.get("meldung") || "Das hat nicht geklappt."));
      }, scheitert);
    });
  } finally {
    weg?.();
  }
}

// Ältere Anfragen haben ihre Statusmeldung verloren (wie VERALTET in gcf/publish.js).
const VERALTET = 30 * 60 * 1000;
const wann = d => d.get("angefordert")?.toMillis() ?? Infinity;   // noch ohne Serverzeit: gerade eben

/** Die letzte Veröffentlichung: "baut", "fehler" oder undefined. */
export function bauStand(docs) {
  const letzte = docs.reduce((a, b) => a && wann(a) >= wann(b) ? a : b, undefined);
  if (LAEUFT.includes(letzte?.get("status"))) return wann(letzte) > Date.now() - VERALTET ? "baut" : undefined;
  return letzte?.get("status") === "fehler" ? "fehler" : undefined;
}

/** „14.1.2027“ aus einem Firestore-Timestamp. */
export const tag = t => t ? t.toDate().toLocaleDateString("de-DE") : "…";
