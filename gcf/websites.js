/**
 * Neue Website im gemeinsamen Projekt (#443). Super-Admins legen in der Verwaltung
 * neueWebsites/{id} an (firestore.rules prüft den Claim); `websiteAnlegen` legt die
 * Künstler:in, den Eintrag im Register und die erste Veröffentlichung an, alles oder
 * nichts. Die baut `veroeffentlichen` (publish.js), und damit entsteht die Adresse.
 *
 * Status der Anfrage: angefordert → angelegt (mit `adresse`) | fehler (mit `meldung`).
 */
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { logger } from "firebase-functions";
import { neueWebsite } from "./seiten.js";

const PROJEKT = process.env.GCLOUD_PROJECT;

export const websiteAnlegen = onDocumentCreated({
  document: "neueWebsites/{id}",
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
      if (anfrage?.status !== "angefordert") return;   // dasselbe Ereignis noch einmal
      const projekt = await tx.get(db.collection("websites").doc(process.env.KUENSTLER));
      const { adresse, kuenstler } = neueWebsite(anfrage, projekt.get("adresse"), process.env);
      const eintrag = db.collection("websites").doc(anfrage.kennung);
      const kuenstlerRef = db.collection("artists").doc(anfrage.kennung);
      if ((await tx.getAll(eintrag, kuenstlerRef)).some(d => d.exists)) {
        throw new Error(`Die Website „${anfrage.kennung}“ gibt es schon.`);
      }
      tx.create(kuenstlerRef, { ...kuenstler, updatedAt: FieldValue.serverTimestamp() });
      tx.create(eintrag, { adresse });
      tx.create(kuenstlerRef.collection("veroeffentlichungen").doc("erste"), {
        von: anfrage.von, notiz: "Neue Website", angefordert: FieldValue.serverTimestamp(), status: "angefordert" });
      tx.update(ref, { status: "angelegt", adresse });
      logger.info(`${anfrage.kennung}: angelegt von ${anfrage.von}`);
    });
  } catch (e) {
    logger.error(e);
    // Nur solange nichts angelegt ist: Der Commit kann durch sein, auch wenn seine Antwort verloren ging.
    await db.runTransaction(async tx => {
      if ((await tx.get(ref)).get("status") === "angefordert") tx.update(ref, { status: "fehler", meldung: String(e.message ?? e) });
    });
  }
});
