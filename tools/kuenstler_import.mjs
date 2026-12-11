/**
 * Importiert einen Export (tools/kuenstler_export.mjs, #430) in ein Projekt: das
 * Künstler-Dokument, alle Dokumente darunter und die Originale. Mit den eigenen
 * Zugangsdaten; nur durch die Repo-Eigentümer:in.
 *
 *   node tools/kuenstler_import.mjs --projekt=kuenstlerseiten --bucket=kuenstlerseiten-originale \
 *     --quelle=/Pfad/zum/ordner [--ueberschreiben] [--abgleichen] [--ohne-originale]
 *
 * --ueberschreiben  Die Künstler:in gibt es im Ziel schon (zweiter Lauf vor dem Umstellen).
 * --quelle kann auch ein Bucket sein (gs://…, #431); die Originale gehen dann von
 *                   Bucket zu Bucket.
 * --abgleichen      Was im Ziel steht, aber nicht mehr im Export, wird gelöscht
 *                   (Dokumente und Originale), damit das Ziel genau dem Export gleicht.
 *
 * In das Projekt, aus dem exportiert wurde, schreibt es nie. Originale lädt es nur
 * hoch, wenn das Zielprojekt die R2-Schlüssel hat: Jedes neue Original verarbeitet
 * dort die Bildfunktion, ohne Schlüssel scheiterte sie bei jedem und versuchte es neu.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { Firestore } from "@google-cloud/firestore";
import os from "node:os";
import { ablegen, argumente, ausJson, imBucket, NICHT, NICHT_DOKUMENTE, rsync } from "./kuenstler_daten.mjs";

const a = argumente(["projekt", "bucket", "quelle"], "Siehe den Kommentar oben in tools/kuenstler_import.mjs.",
  { werte: ["datenbank"], schalter: ["ueberschreiben", "abgleichen", "ohne-originale"] });
// Aus einem Bucket erst die JSON-Dateien holen; info.json zuerst: Ohne sie ist der Export unvollständig.
const lokal = imBucket(a.quelle) ? fs.mkdtempSync(path.join(os.tmpdir(), "import-")) : a.quelle;
if (imBucket(a.quelle)) for (const d of ["info.json", "kuenstler.json", "dokumente.jsonl"]) ablegen(spawnSync, `${a.quelle.replace(/\/$/, "")}/${d}`, lokal);
if (!fs.existsSync(path.join(lokal, "info.json"))) throw new Error(`${a.quelle}: ohne info.json, der Export ist unvollständig.`);
const info = JSON.parse(fs.readFileSync(path.join(lokal, "info.json"), "utf8"));
const zeilenDa = fs.readFileSync(path.join(lokal, "dokumente.jsonl"), "utf8").split("\n").filter(z => z.trim()).length;
if (info.zeilen !== undefined && info.zeilen !== zeilenDa) {
  throw new Error(`dokumente.jsonl hat ${zeilenDa} Zeilen, info.json sagt ${info.zeilen}: Export unvollständig.`);
}
// Dieselbe Kennung wie im Export: Die Pfade der Bilder in den Daten enthalten sie (artists/<k>/…).
const kuenstler = info.kuenstler;
if (a.projekt === info.projekt) throw new Error(`Der Export stammt aus ${info.projekt}; dorthin wird nicht importiert.`);
const gcloud = (...args) => spawnSync("gcloud", args, { encoding: "utf8" });
// Der Bucket muss zum Zielprojekt gehören: Mit dem der Quelle (aus dem Export-Aufruf kopiert)
// löschte --abgleichen dort die neuesten Uploads.
if (info.originale.startsWith(`gs://${a.bucket}/`)) throw new Error(`gs://${a.bucket} ist der Bucket der Quelle.`);
{
  const b = gcloud("storage", "buckets", "describe", `gs://${a.bucket}`, "--format=value(project_number)");
  const p = gcloud("projects", "describe", a.projekt, "--format=value(projectNumber)");
  if (b.status !== 0 || p.status !== 0 || b.stdout.trim() !== p.stdout.trim()) {
    throw new Error(`gs://${a.bucket} gehört nicht zum Projekt ${a.projekt} (oder ist nicht lesbar).`);
  }
}

if (!a["ohne-originale"] && info.originale !== "nicht exportiert") {
  for (const s of ["r2-access-key-id", "r2-secret-access-key"]) {
    const r = gcloud("secrets", "versions", "list", s, `--project=${a.projekt}`, "--filter=state=enabled", "--format=value(name)");
    if (r.status !== 0 || !r.stdout.trim()) throw new Error(`${a.projekt} hat noch keinen Wert für ${s}; erst setzen (BOOTSTRAP.md §4) oder --ohne-originale.`);
  }
}

const db = new Firestore({ projectId: a.projekt, databaseId: a.datenbank ?? info.datenbank });
const wurzel = db.collection("artists").doc(kuenstler);
if ((await wurzel.get()).exists && !a.ueberschreiben) {
  throw new Error(`artists/${kuenstler} gibt es in ${a.projekt} schon; mit --ueberschreiben (und ggf. --abgleichen) noch einmal.`);
}

// Erst alle Dokumente, dann das Künstler-Dokument: Bis es da ist, kann sich niemand anmelden (Rollen).
const schreiber = db.bulkWriter();
let fehler = 0;
schreiber.onWriteError(e => { if (e.failedAttempts < 5) return true; fehler++; console.error(`  ! ${e.documentRef.path}: ${e.message}`); return false; });
const exportiert = new Set();
const zeilen = readline.createInterface({ input: fs.createReadStream(path.join(lokal, "dokumente.jsonl")) });
let n = 0;
for await (const zeile of zeilen) {
  if (!zeile.trim()) continue;
  const { pfad, daten } = JSON.parse(zeile);
  exportiert.add(pfad);
  schreiber.set(db.doc(`artists/${kuenstler}/${pfad}`), ausJson(daten));
  if (++n % 1000 === 0) console.log(`  ${n} Dokumente…`);
}

if (a.abgleichen) {
  let weg = 0;
  async function sammlungen(ref, relativ) {
    for (const s of await ref.listCollections()) {
      const name = relativ ? `${relativ}/${s.id}` : s.id;
      if (!relativ && NICHT.has(s.id)) continue;
      for (const d of (await s.get()).docs) {
        const pfad = `${name}/${d.id}`;
        if (NICHT_DOKUMENTE.has(pfad)) continue;
        if (!exportiert.has(pfad)) { schreiber.delete(d.ref); weg++; }
      }
    }
  }
  await sammlungen(wurzel, "");
  console.log(`  ${weg} Dokumente gelöscht, die es im Export nicht mehr gibt.`);
}
await schreiber.close();
if (fehler) throw new Error(`${fehler} Dokumente ließen sich nicht schreiben; nichts weiter getan, noch einmal ausführen.`);
await wurzel.set(ausJson(JSON.parse(fs.readFileSync(path.join(lokal, "kuenstler.json"), "utf8"))));
console.log(`  ${n} Dokumente und artists/${kuenstler} geschrieben.`);

if (!a["ohne-originale"] && info.originale !== "nicht exportiert") {
  const quelle = imBucket(a.quelle) ? `${a.quelle.replace(/\/$/, "")}/originale/artists/${kuenstler}`
    : path.join(a.quelle, "originale", "artists", kuenstler);
  rsync(spawnSync, quelle, `gs://${a.bucket}/artists/${kuenstler}`, a.abgleichen ? ["--delete-unmatched-destination-objects"] : []);
}
console.log(`Importiert nach ${a.projekt}.`);
