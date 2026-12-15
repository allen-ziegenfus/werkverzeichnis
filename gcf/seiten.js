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
 * Eine Website ohne eigenen Trigger (#444): Sie steht als Daten in
 * websites/{kuenstler} (`adresse`, #443; nur das Admin SDK schreibt es,
 * Super-Admins lesen es) und baut mit dem Trigger der
 * Projekt-Website, deren Substitutionen beim Start ersetzt werden. Der
 * Pages-Branch ist die Kennung der Künstler:in (höchstens 28 Zeichen: länger
 * kürzt Cloudflare den Alias, zwei Kennungen teilten ihn sich), so kann sie
 * keine andere Website überschreiben. Ein Push auf main baut nur die
 * Projekt-Website; ist sie fertig, folgen die Websites als Daten (neueVersion in publish.js). Die Werte gehen in die Shell des Builds
 * (cloudbuild.yaml), darum streng geprüft. Gibt die Substitutionen zurück.
 */
export function substitutionenFuer(kuenstler, daten, env) {
  if (!/^[a-z0-9][a-z0-9-]{0,27}$/.test(kuenstler) || BELEGT.has(kuenstler) || kuenstler === env.BRANCH) {
    throw new Error(`„${kuenstler}“ geht nicht als Pages-Branch einer Website.`);
  }
  const adresse = daten?.adresse;
  if (typeof adresse !== "string" || !/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(adresse)) {
    throw new Error(`websites/${kuenstler}: keine gültige adresse (https://…, ohne Pfad).`);
  }
  return { _ARTIST: kuenstler, _SITE: adresse, _PAGES_BRANCH: kuenstler };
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
