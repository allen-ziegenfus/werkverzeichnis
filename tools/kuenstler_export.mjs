/**
 * Exportiert alles einer Künstler:in in einen Ordner (#430): das Künstler-Dokument,
 * alle Untersammlungen und die Originale aus dem Bucket. Nur eine Ebene: Das
 * Datenmodell (firestore.rules) kennt keine Sammlungen unter artists/<k>/<s>/<id>;
 * je Dokument danach zu fragen, kostete bei Kutscher eine Stunde.
 * Nur lesend. Mit den eigenen Zugangsdaten (gcloud auth application-default login):
 *
 *   node tools/kuenstler_export.mjs --projekt=vollrad-werkverzeichnis --kuenstler=kutscher \
 *     --bucket=vollrad-werkverzeichnis.firebasestorage.app --ziel=/Pfad/zum/ordner [--ohne-originale]
 *
 * --ziel kann auch ein Bucket sein (gs://sicherungen/kutscher/2026-12-10, #431):
 * Die Originale gehen dann von Bucket zu Bucket, ohne den eigenen Rechner.
 *
 * Im Ordner: kuenstler.json, dokumente.jsonl (je Zeile { pfad, daten }, Pfad unter
 * artists/<k>/), originale/ (wie im Bucket, ab artists/<k>/), info.json.
 * Ein vorhandener Ordner wird ergänzt: Originale nur, was fehlt oder sich geändert hat.
 * info.json kommt zuletzt: Ohne sie ist ein Export unvollständig.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Firestore, Timestamp } from "@google-cloud/firestore";
import os from "node:os";
import { ablegen, alsJson, argumente, imBucket, NICHT, NICHT_DOKUMENTE, rsync } from "./kuenstler_daten.mjs";

const a = argumente(["projekt", "kuenstler", "bucket", "ziel"], "Siehe den Kommentar oben in tools/kuenstler_export.mjs.",
  { werte: ["datenbank"], schalter: ["ohne-originale"] });
const db = new Firestore({ projectId: a.projekt, databaseId: a.datenbank ?? "werkverzeichnis" });
const wurzel = db.collection("artists").doc(a.kuenstler);
// Die JSON-Dateien entstehen lokal; bei einem Bucket als Ziel in einem Arbeitsordner.
const lokal = imBucket(a.ziel) ? fs.mkdtempSync(path.join(os.tmpdir(), "export-")) : a.ziel;
fs.mkdirSync(lokal, { recursive: true });
// Ein früherer Export am selben Ort gilt nicht mehr, bis dieser fertig ist: Bricht er ab,
// soll kein Import ihn für vollständig halten (und mit --abgleichen löschen, was fehlt).
if (imBucket(a.ziel)) spawnSync("gcloud", ["storage", "rm", `${a.ziel.replace(/\/$/, "")}/info.json`], { stdio: "ignore" });
else fs.rmSync(path.join(lokal, "info.json"), { force: true });

const k = await wurzel.get();
if (!k.exists) throw new Error(`artists/${a.kuenstler} gibt es in ${a.projekt} nicht.`);
fs.writeFileSync(path.join(lokal, "kuenstler.json"), JSON.stringify(alsJson(k.data(), "kuenstler"), null, 2));

// Alle Dokumente der Untersammlungen, alle zum selben Zeitpunkt gelesen (wie build_data):
// Ein Werk und sein Verlaufseintrag passen dann zusammen, auch wenn jemand gerade speichert.
const aus = fs.createWriteStream(path.join(lokal, "dokumente.jsonl"));
const zahl = {};
const namen = (await wurzel.listCollections()).map(s => s.id).filter(s => {
  if (NICHT.has(s)) console.log(`  ${s}: nicht exportiert`);
  return !NICHT.has(s);
});
const gelesen = Timestamp.fromMillis(Date.now() - 1000);
const stände = await db.runTransaction(tx => Promise.all(namen.map(s => tx.get(wurzel.collection(s)))),
  { readOnly: true, readTime: gelesen });
namen.forEach((s, i) => {
  for (const d of stände[i].docs) {
    const pfad = `${s}/${d.id}`;
    if (NICHT_DOKUMENTE.has(pfad)) continue;
    aus.write(JSON.stringify({ pfad, daten: alsJson(d.data(), pfad) }) + "\n");
    zahl[s] = (zahl[s] ?? 0) + 1;
  }
});
await new Promise(r => aus.end(r));
for (const [s, n] of Object.entries(zahl)) console.log(`  ${s}: ${n}`);

// Originale: gcloud storage rsync kopiert nur, was fehlt oder anders ist.
let originale = "nicht exportiert";
if (!a["ohne-originale"]) {
  const ziel = imBucket(a.ziel) ? `${a.ziel.replace(/\/$/, "")}/originale/artists/${a.kuenstler}`
    : path.join(a.ziel, "originale", "artists", a.kuenstler);
  if (!imBucket(a.ziel)) fs.mkdirSync(ziel, { recursive: true });
  // Spiegeln: Was im Bucket inzwischen gelöscht ist, verschwindet auch aus dem Export.
  rsync(spawnSync, `gs://${a.bucket}/artists/${a.kuenstler}`, ziel, ["--delete-unmatched-destination-objects"]);
  originale = `gs://${a.bucket}/artists/${a.kuenstler}`;
}
fs.writeFileSync(path.join(lokal, "info.json"), JSON.stringify({
  kuenstler: a.kuenstler, projekt: a.projekt, datenbank: a.datenbank ?? "werkverzeichnis", originale,
  am: new Date().toISOString(), gelesen: gelesen.toDate().toISOString(), dokumente: zahl,
  zeilen: Object.values(zahl).reduce((a, b) => a + b, 0),
}, null, 2));
if (imBucket(a.ziel)) for (const d of ["kuenstler.json", "dokumente.jsonl", "info.json"]) ablegen(spawnSync, path.join(lokal, d), a.ziel);
console.log(`Exportiert nach ${a.ziel}.`);
