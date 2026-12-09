/**
 * Anzeige von Werkfeldern und ihrer Werte: Felder außerhalb des Formulars (#181,
 * #180), und der Freitext „Werkgruppe“ als „Art“ (#189).
 */
export const werkFeld = f => ({ ausgeblendet: "Ausgeblendet", Werkgruppe: "Art", images: "Bilder",
  // Verschieben (#413): die Werkgruppe auf der Website, nicht der Freitext „Werkgruppe“.
  werkgruppe: "Werkgruppe (Website)", frueher: "Frühere Werkgruppen" })[f] ?? f;
/** Wie werkFeld, mit den Namen aus der Feldliste (#257), auch archivierter Felder. */
export function feldNamen(felder) {
  const namen = new Map(felder.map(f => [f.schluessel, f.name]));
  return f => namen.get(f) ?? werkFeld(f);
}
// Bilder (#180) mit Dateinamen statt vollem Pfad im Bucket.
export const werkWert = v => v == null || v === "" ? "∅" : v === true ? "ja" : v === false ? "nein"
  : Array.isArray(v) ? (v.length ? v.map(p => String(p).startsWith("artists/") ? String(p).split("/").pop() : String(p)).join(", ") : "∅")
  : String(v);

/**
 * `frueher` (#413) wächst nur: Jede Werkgruppe, in der ein Werk je stand, behält
 * ihre Weiterleitung, auch nach Rückgängig oder Zurücknehmen. Wechselt `werte`
 * die Werkgruppe, kommt die bisherige dazu; ein `frueher` in `werte` (aus dem
 * Verlauf) fällt weg. Gibt die zu schreibenden Werte zurück.
 */
export function mitFrueher(davor, werte) {
  const { frueher: _, ...rest } = werte;
  if (!("werkgruppe" in rest) || rest.werkgruppe === davor.werkgruppe) return rest;
  const frueher = [...new Set([...(davor.frueher ?? []), davor.werkgruppe])].filter(g => g && g !== rest.werkgruppe);
  return { ...rest, frueher: frueher.length ? frueher : null };
}
/** Felder, die sich nicht von Hand zurücknehmen lassen. */
export const nichtZuruecknehmbar = f => f === "frueher";

/** Zwei Werte eines Felds gleich? Listen (Bilder) nach Inhalt, nicht nach Identität. */
export const gleicherWert = (a, b) => Array.isArray(a) || Array.isArray(b) ? JSON.stringify(a) === JSON.stringify(b) : a === b;
