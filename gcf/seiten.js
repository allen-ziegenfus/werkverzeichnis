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
