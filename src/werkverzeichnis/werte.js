/**
 * Werte von Feldern vergleichen (#410), für Verwaltung und Website gleich:
 * Groß-/Kleinschreibung, Unicode-Form und Leerraum zählen nicht.
 */
export const vergleichbar = v => String(v).normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("de");

/** Ein gespeicherter Wert als Liste von Texten; ein einzelner Text oder eine Zahl ist ein Eintrag. */
export const alsListe = v => (Array.isArray(v) ? v : [v])
  .filter(x => typeof x === "number" || typeof x === "string" && x.trim()).map(x => String(x).trim());

/** Kennungen, die eine Seite der Website schon belegt; keine Werkgruppe darf so heißen. */
export const BELEGTE_KENNUNGEN = ["suche", "allgemein", "verwaltung", "bilder"];

/** Adresse der Ergebnisseite für einen Wert. */
export const ergebnisAdresse = text => `/suche/?wert=${encodeURIComponent(text)}`;
