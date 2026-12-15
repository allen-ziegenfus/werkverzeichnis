/**
 * Neue Website im gemeinsamen Projekt (#443). Super-Admins legen in der Verwaltung
 * neueWebsites/{id} an (firestore.rules prüft den Claim); `websiteAnlegen` legt die
 * Künstler:in, den Eintrag im Register und die erste Veröffentlichung an, alles oder
 * nichts. Die baut `veroeffentlichen` (publish.js), und damit entsteht die Adresse.
 *
 * Status der Anfrage: angefordert → angelegt (mit `adresse`) | fehler (mit `meldung`).
 *
 * Löschen und wiederherstellen: websiteAenderungen/{id} (`kennung`, `art`), ebenso nur
 * für Super-Admins. `websiteAendern` setzt oder entfernt `geloescht` im Register und
 * fragt einen Build an, der die Website vom Netz nimmt oder neu baut. Die Daten
 * bleiben bis `loeschenAb`; die Kennung bleibt so lange vergeben.
 */
import { getFirestore, FieldValue, Timestamp } from "firebase-admin/firestore";
import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { logger } from "firebase-functions";
import { FRIST_TAGE, neueWebsite, pruefeAenderung } from "./seiten.js";

const PROJEKT = process.env.GCLOUD_PROJECT;

/** Eine Funktion, die jede neue Anfrage in `sammlung` in einer Transaktion ausführt: ausfuehren(tx, db, anfrage, ref). */
const anfragen = (sammlung, ausfuehren) => onDocumentCreated({
  document: `${sammlung}/{id}`,
  database: "werkverzeichnis",
  region: "europe-west3",
  // Dieselben Rechte wie das Veröffentlichen: Firestore lesen und schreiben.
  serviceAccount: `publish-function@${PROJEKT}.iam.gserviceaccount.com`,
}, async ereignis => {
  const ref = ereignis.data.ref;
  const db = getFirestore("werkverzeichnis");
  try {
    await db.runTransaction(async tx => {
      const anfrage = (await tx.get(ref)).data();
      if (anfrage?.status === "angefordert") await ausfuehren(tx, db, anfrage, ref);   // sonst dasselbe Ereignis noch einmal
    });
  } catch (e) {
    logger.error(e);
    // Nur solange nichts geschehen ist: Der Commit kann durch sein, auch wenn seine Antwort verloren ging.
    await db.runTransaction(async tx => {
      if ((await tx.get(ref)).get("status") === "angefordert") tx.update(ref, { status: "fehler", meldung: String(e.message ?? e) });
    });
  }
});

export const websiteAnlegen = anfragen("neueWebsites", async (tx, db, anfrage, ref) => {
  const projekt = await tx.get(db.collection("websites").doc(process.env.KUENSTLER));
  const { adresse, kuenstler } = neueWebsite(anfrage, projekt.get("adresse"), process.env);
  const eintrag = db.collection("websites").doc(anfrage.kennung);
  const kuenstlerRef = db.collection("artists").doc(anfrage.kennung);
  const [e, k] = await tx.getAll(eintrag, kuenstlerRef);
  if (e.get("geloescht")) throw new Error(`Die Kennung „${anfrage.kennung}“ gehört noch einer gelöschten Website. Sie lässt sich im Menü wiederherstellen.`);
  if (e.exists || k.exists) throw new Error(`Die Website „${anfrage.kennung}“ gibt es schon.`);
  tx.create(kuenstlerRef, { ...kuenstler, updatedAt: FieldValue.serverTimestamp() });
  tx.create(eintrag, { adresse });
  tx.create(kuenstlerRef.collection("veroeffentlichungen").doc("erste"), {
    von: anfrage.von, notiz: "Neue Website", angefordert: FieldValue.serverTimestamp(), status: "angefordert" });
  tx.update(ref, { status: "angelegt", adresse });
  logger.info(`${anfrage.kennung}: angelegt von ${anfrage.von}`);
});

// Status der Anfrage: angefordert → erledigt | fehler (mit `meldung`).
export const websiteAendern = anfragen("websiteAenderungen", async (tx, db, anfrage, ref) => {
  const { kennung, art, von } = anfrage;
  if (typeof kennung !== "string" || !/^[a-z0-9-]+$/.test(kennung)) throw new Error("Keine gültige Kennung.");
  const eintrag = db.collection("websites").doc(kennung);
  pruefeAenderung(anfrage, (await tx.get(eintrag)).data(), process.env);
  const loeschen = art === "loeschen";
  tx.update(eintrag, loeschen
    ? { geloescht: FieldValue.serverTimestamp(), geloeschtVon: von, loeschenAb: Timestamp.fromMillis(Date.now() + FRIST_TAGE * 24 * 60 * 60 * 1000) }
    : { geloescht: FieldValue.delete(), geloeschtVon: FieldValue.delete(), loeschenAb: FieldValue.delete() });
  // neueVersion: auch dann bauen, wenn sich an den Daten nichts geändert hat (buildStatus in publish.js).
  tx.create(db.collection("artists").doc(kennung).collection("veroeffentlichungen").doc(`website-${ref.id}`), {
    von, notiz: loeschen ? "Website gelöscht" : "Website wiederhergestellt", neueVersion: true,
    angefordert: FieldValue.serverTimestamp(), status: "angefordert" });
  tx.update(ref, { status: "erledigt" });
  logger.info(`${kennung}: ${art} von ${von}`);
});
