import { collection, doc, runTransaction, serverTimestamp } from "firebase/firestore";
import { db, KUENSTLER } from "./firebaseClient.js";

/**
 * Was der Verlauf je Werkgruppe festhält, wie werkgruppenFassung() in
 * firestore.rules: `obergruppe` (#233) nur, wenn die Gruppe eine hat.
 */
export const werkgruppenFassung = d => d && ({ titel: d.titel, kurztitel: d.kurztitel ?? null,
  reihenfolge: d.reihenfolge, cover: d.cover ?? null, ...(d.obergruppe && { obergruppe: d.obergruppe }) });

/**
 * Stünde die Gruppe `id` unter `obergruppe` unter sich selbst (#233)? Liest die
 * Gruppen darüber in der Transaktion: Ordnet jemand gleichzeitig eine davon um,
 * läuft sie noch einmal.
 */
export async function imKreis(tx, id, obergruppe) {
  const gesehen = new Set();
  for (let x = obergruppe; x && !gesehen.has(x); x = (await tx.get(doc(db, "artists", KUENSTLER, "werkgruppen", x))).data()?.obergruppe) {
    if (x === id) return true;
    gesehen.add(x);
  }
  return false;
}

/**
 * Felder einer Werkgruppe ändern, mit Eintrag in `werkgruppenverlauf` (#106), in
 * einer Transaktion auf dem Stand des Servers. Für die Seite Werkgruppen und
 * das hochgeladene Titelbild (#380).
 */
export async function werkgruppeAendern(id, aenderungen, ich) {
  const ref = doc(db, "artists", KUENSTLER, "werkgruppen", id);
  const verlauf = collection(db, "artists", KUENSTLER, "werkgruppenverlauf");
  await runTransaction(db, async tx => {
    const jetzt = (await tx.get(ref)).data();
    if (aenderungen.obergruppe && await imKreis(tx, id, aenderungen.obergruppe)) {
      throw new Error(`„${jetzt.titel}“ kann nicht unter einer eigenen Untergruppe stehen.`);
    }
    const eintrag = doc(verlauf);
    tx.set(eintrag, { werkgruppe: id, by: ich, at: serverTimestamp(),
      vorher: werkgruppenFassung(jetzt), nachher: werkgruppenFassung({ ...jetzt, ...aenderungen }) });
    tx.update(ref, { ...aenderungen, updatedAt: serverTimestamp(), lastChange: eintrag.id });
  });
}
