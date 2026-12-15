/**
 * Für welche Künstler:innen die Migrationen laufen (cloudbuild-backend.yaml, #444):
 * die Websites aus Terraform (seitenAus) und alle im Register websites/{a} (#443),
 * auch die ohne eigenen Trigger. Gibt die Kennungen durch Leerzeichen getrennt aus.
 */
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { seitenAus } from "./seiten.js";

initializeApp();
const db = getFirestore(process.env.FIRESTORE_DATABASE || "werkverzeichnis");
const kennungen = new Set(Object.keys(seitenAus(process.env)));
// Nur Einträge mit Künstler:in: migrieren.js legte sonst intern/schema unter einer
// Kennung an, die es nicht gibt (etwa nach einem Tippfehler im Register).
for (const ref of await db.collection("websites").listDocuments()) {
  if ((await db.collection("artists").doc(ref.id).get()).exists) kennungen.add(ref.id);
}
console.log([...kennungen].join(" "));
