/**
 * Für welche Künstler:innen die Migrationen laufen (cloudbuild-backend.yaml, #444):
 * die Websites aus Terraform (seitenAus) und die Websites als Daten, also jede
 * Künstler:in mit artists/{a}/intern/seite. Gibt die Kennungen durch Leerzeichen
 * getrennt aus.
 */
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { seitenAus } from "./seiten.js";

initializeApp();
const db = getFirestore(process.env.FIRESTORE_DATABASE || "werkverzeichnis");
const kennungen = new Set(Object.keys(seitenAus(process.env)));
for (const ref of await db.collection("artists").listDocuments()) {
  if ((await ref.collection("intern").doc("seite").get()).exists) kennungen.add(ref.id);
}
console.log([...kennungen].join(" "));
