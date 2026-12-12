/**
 * Gemeinsames für Export und Import einer Künstler:in (#430): Firestore-Werte
 * als JSON und zurück, welche Sammlungen dazugehören.
 */
import { Timestamp } from "@google-cloud/firestore";

/** Untersammlungen, die nicht mitgehen: laufende Uploads, Veröffentlichungen (im Ziel startete jede einen Build). */
export const NICHT = new Set(["uploads", "veroeffentlichungen"]);
/** Einzelne Dokumente, die nicht mitgehen: Sperren laufender Vorgänge. */
export const NICHT_DOKUMENTE = new Set(["intern/veroeffentlichen"]);

/** Ein Wert aus Firestore als JSON: Zeitstempel als { __zeit: ISO-Text }. Anderes Unbekanntes ist ein Fehler. */
export function alsJson(v, wo) {
  if (v instanceof Timestamp) return { __zeit: v.toDate().toISOString(), __ns: v.nanoseconds % 1e6 };
  if (Array.isArray(v)) return v.map(x => alsJson(x, wo));
  if (v && typeof v === "object") {
    if (Object.getPrototypeOf(v) !== Object.prototype) throw new Error(`${wo}: Wert der Art ${v.constructor?.name} wird nicht unterstützt`);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, alsJson(x, `${wo}.${k}`)]));
  }
  return v;
}

/** Zurück: { __zeit } wird wieder ein Zeitstempel, auf die Nanosekunde. */
export function ausJson(v) {
  if (Array.isArray(v)) return v.map(ausJson);
  if (v && typeof v === "object") {
    if (typeof v.__zeit === "string") {
      const ms = Date.parse(v.__zeit);
      const s = Math.floor(ms / 1000);   // auch vor 1970: Nanosekunden nie negativ
      return new Timestamp(s, (ms - s * 1000) * 1e6 + (v.__ns ?? 0));
    }
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, ausJson(x)]));
  }
  return v;
}

/**
 * Argumente --name=wert und Schalter --name als Objekt. Unbekannte, Werte ohne
 * „=“ und Schalter mit Wert sind Fehler: Ein Tippfehler in --abgleichen soll
 * nicht still einen Lauf ohne Löschen ergeben.
 */
export function argumente(pflicht, hilfe, { werte = [], schalter = [] } = {}) {
  const a = {};
  for (const x of process.argv.slice(2)) {
    const m = x.match(/^--([a-z-]+)(?:=(.+))?$/);
    const k = m?.[1];
    if (!m || (!pflicht.includes(k) && !werte.includes(k) && !schalter.includes(k))) {
      console.error(`Unbekannt: ${x}\n\n${hilfe}`); process.exit(2);
    }
    if (schalter.includes(k) ? m[2] !== undefined : m[2] === undefined) {
      console.error(`${schalter.includes(k) ? "Ohne Wert" : "Mit =wert"}: --${k}\n\n${hilfe}`); process.exit(2);
    }
    a[k] = m[2] ?? true;
  }
  const fehlt = pflicht.filter(k => !a[k]);
  if (fehlt.length) { console.error(`Fehlt: ${fehlt.map(k => "--" + k).join(", ")}\n\n${hilfe}`); process.exit(2); }
  return a;
}

/** Ein Ort für Export oder Import: ein Ordner oder ein Bucket (gs://…, #431). */
export const imBucket = ort => String(ort).startsWith("gs://");

/**
 * gcloud storage rsync, bis zu dreimal: Bricht eine Übertragung ab (gesehen bei
 * großen Videos), holt der nächste Lauf nur, was noch fehlt.
 */
export function rsync(spawnSync, quelle, ziel, extra = []) {
  for (let versuch = 1; versuch <= 3; versuch++) {
    // Große Dateien am Stück: In Teilen geladen kamen sie leer an (Prüfsumme AAAAAA==, #430).
    // Hochladen nie zusammengesetzt: Solche Objekte haben keine MD5, die braucht die Bildfunktion.
    // .DS_Store (Finder) nicht: Es sähe im Bucket aus wie ein Original.
    const r = spawnSync("gcloud", ["storage", "rsync", "--recursive", "--exclude=(^|.*/)\\.DS_Store$", ...extra, quelle, ziel],
      { stdio: "inherit", env: { ...process.env, CLOUDSDK_STORAGE_SLICED_OBJECT_DOWNLOAD_THRESHOLD: "0",
        CLOUDSDK_STORAGE_PARALLEL_COMPOSITE_UPLOAD_ENABLED: "False" } });
    if (r.status === 0) return;
    console.log(`rsync gescheitert (Versuch ${versuch} von 3)${versuch < 3 ? ", noch einmal…" : ""}`);
  }
  throw new Error(`gcloud storage rsync ${quelle} → ${ziel} ist gescheitert.`);
}

/** Eine Datei nach `ziel` (Ordner oder gs://…) kopieren. */
export function ablegen(spawnSync, datei, ziel) {
  const r = spawnSync("gcloud", ["storage", "cp", datei, `${ziel.replace(/\/$/, "")}/`], { stdio: "inherit" });
  if (r.status !== 0) throw new Error(`${datei} ließ sich nicht nach ${ziel} kopieren.`);
}
