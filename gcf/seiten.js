/**
 * Welche Websites dieses Projekt baut (#409): Künstler:in → Name des
 * Cloud-Build-Triggers ihrer Seite. cloudbuild-backend.yaml schreibt sie als
 * JSON nach `SEITEN` in gcf/.env (aus Terraform, infra/gcp). Ohne `SEITEN`
 * (Projekte von vor #409) die eine Website aus KUENSTLER und BRANCH, wie bisher.
 */
export function seitenAus(env) {
  if (env.SEITEN?.trim()) {
    const seiten = JSON.parse(env.SEITEN);
    const gueltig = seiten && typeof seiten === "object" && !Array.isArray(seiten)
      && Object.entries(seiten).every(([k, t]) => /^[a-z0-9][a-z0-9-]*$/.test(k) && typeof t === "string" && t);
    if (!gueltig) throw new Error(`SEITEN in gcf/.env ist keine Zuordnung Künstler:in → Trigger: ${env.SEITEN}`);
    // Die Künstler:in des Projekts (KUENSTLER) gehört immer dazu; sonst fehlten ihr Veröffentlichen und ihre Migrationen still.
    if (env.KUENSTLER && !Object.hasOwn(seiten, env.KUENSTLER)) throw new Error(`SEITEN in gcf/.env ohne „${env.KUENSTLER}“ (KUENSTLER)`);
    return seiten;
  }
  return env.KUENSTLER ? { [env.KUENSTLER]: `werkverzeichnis-${env.BRANCH}` } : {};
}

// Pages-Branches, die keine Website als Daten bekommen darf: sie gehören den Websites aus
// Terraform (main ist der Produktions-Branch des Pages-Projekts, #445; alt und test aus #409).
// Bekommt eine Terraform-Website im selben Pages-Projekt einen neuen Branch, gehört er hierher.
const BELEGT = new Set(["main", "alt", "test", "haupt", "production", "preview"]);

/**
 * Wirft, wenn `kennung` nicht als Kennung und Pages-Branch einer Website als Daten
 * geht. „pr-…“ ist für die Vorschau je Pull Request reserviert (#293).
 */
function pruefeKennung(kennung, env) {
  if (typeof kennung !== "string" || !/^[a-z0-9]([a-z0-9-]{0,26}[a-z0-9])?$/.test(kennung)) {
    throw new Error("Kennung: nur Kleinbuchstaben, Ziffern und Bindestriche (nicht am Anfang oder Ende), höchstens 28 Zeichen.");
  }
  if (BELEGT.has(kennung) || kennung === env.BRANCH || kennung.startsWith("pr-")) {
    throw new Error(`Die Kennung „${kennung}“ ist reserviert.`);
  }
}

/**
 * Eine Website ohne eigenen Trigger (#444): Sie steht als Daten in
 * websites/{kuenstler} (`adresse`, #443; nur das Admin SDK schreibt es,
 * Super-Admins lesen es) und baut mit dem Trigger der
 * Projekt-Website, deren Substitutionen beim Start ersetzt werden. Der
 * Pages-Branch ist die Kennung der Künstler:in (höchstens 28 Zeichen: länger
 * kürzt Cloudflare den Alias, zwei Kennungen teilten ihn sich), so kann sie
 * keine andere Website überschreiben. Ein Push auf main baut nur die
 * Projekt-Website; ist sie fertig, folgen die Websites als Daten (neueVersion in publish.js). Die Werte gehen in die Shell des Builds
 * (cloudbuild.yaml), darum streng geprüft. Gibt die Substitutionen zurück; für eine
 * gelöschte Website (`geloescht`) solche, mit denen der Build sie vom Netz nimmt.
 */
export function substitutionenFuer(kuenstler, daten, env) {
  pruefeKennung(kuenstler, env);
  const adresse = daten?.adresse;
  if (typeof adresse !== "string" || !/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(adresse)) {
    throw new Error(`websites/${kuenstler}: keine gültige adresse (https://…, ohne Pfad).`);
  }
  return { _ARTIST: kuenstler, _SITE: adresse, _PAGES_BRANCH: kuenstler, ...(daten.geloescht && { _OFFLINE: "1" }) };
}

/**
 * Ob `build` (Nachricht von Cloud Build) die Projekt-Website mit dem Code des
 * Projekt-Branches fertig gebaut hat. Nicht für die Builds der Websites als
 * Daten: Derselbe Trigger baut sie, sie lösten sich sonst endlos selbst aus.
 */
export function istProjektBuild(build, env) {
  const s = build.substitutions ?? {};
  return build.status === "SUCCESS" && !!s.COMMIT_SHA && !!env.KUENSTLER && s._ARTIST === env.KUENSTLER
    && s.BRANCH_NAME === env.BRANCH && s.TRIGGER_NAME === seitenAus(env)[env.KUENSTLER];
}

/**
 * Was eine neue Website als Daten bekommt (#443), aus der Anfrage der Verwaltung
 * (`kennung`, `name`, `admin` oder leer): ihre Adresse neben der der
 * Projekt-Website (`projektAdresse`, https://<KUENSTLER>.<domain>) und das
 * Künstler:in-Dokument ohne updatedAt. Felder und Vorgaben wie zentrale/kuenstler.js
 * und gueltigerKuenstler in firestore.rules. Wirft mit einer Meldung für die Verwaltung.
 */
export function neueWebsite({ kennung, name, admin }, projektAdresse, env) {
  pruefeKennung(kennung, env);
  if (Object.hasOwn(seitenAus(env), kennung)) throw new Error(`Die Website „${kennung}“ gibt es schon.`);
  const titel = String(name ?? "").trim();
  if (!titel) throw new Error("Der Name fehlt.");
  if (titel.length > 150) throw new Error("Name: höchstens 150 Zeichen.");
  const email = String(admin ?? "").trim().toLowerCase();
  if (email && (email.length > 200 || !/^[^\s@`\\]+@[^\s@`\\]+\.[^\s@`\\]+$/.test(email))) throw new Error("Keine gültige E-Mail-Adresse.");
  const anfang = `https://${env.KUENSTLER}.`;
  if (!projektAdresse?.startsWith(anfang)) throw new Error(`websites/${env.KUENSTLER}: Adresse beginnt nicht mit ${anfang}`);
  const adresse = `https://${kennung}.${projektAdresse.slice(anfang.length)}`;
  substitutionenFuer(kennung, { adresse }, env);   // dieselbe Prüfung wie beim Bauen
  return { adresse, kuenstler: {
    titel, websiteTitel: `Werkverzeichnis von ${titel}`, titelZeile1: "Werkverzeichnis von", titelZeile2: titel,
    copyright: titel, roles: email ? { [email]: "admin" } : {},
  } };
}

// So lange lässt sich eine gelöschte Website wiederherstellen.
export const FRIST_TAGE = 30;

/**
 * Prüft eine Anfrage, eine Website als Daten zu löschen oder wiederherzustellen
 * (#443); `daten` ist ihr Eintrag im Register. Wirft mit einer Meldung für die Verwaltung.
 */
export function pruefeAenderung({ kennung, art }, daten, env) {
  if (!["loeschen", "wiederherstellen"].includes(art)) throw new Error("Unbekannte Änderung.");
  if (Object.hasOwn(seitenAus(env), kennung)) throw new Error(`Die Website „${kennung}“ gehört zur Einrichtung des Projekts und lässt sich hier nicht löschen.`);
  if (!daten) throw new Error(`Die Website „${kennung}“ gibt es nicht.`);
  if (art === "loeschen" && daten.geloescht) throw new Error(`Die Website „${kennung}“ ist schon gelöscht.`);
  if (art === "wiederherstellen" && !daten.geloescht) throw new Error(`Die Website „${kennung}“ ist nicht gelöscht.`);
}
