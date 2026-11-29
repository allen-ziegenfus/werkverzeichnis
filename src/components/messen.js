/**
 * Zeitmessung in der Konsole (#141): wie lange Anmeldung, Rollenprüfung, das
 * Laden eines Bereichs und jede Abfrage dauern, und wann das war (seit dem
 * Seitenstart). So lässt sich sehen, ob Auth, die Skripte oder Firestore die
 * Zeit kosten.
 */
const s = ms => `${(ms / 1000).toFixed(1)} s`;

/** Ins Protokoll: `was` dauerte seit `start` (performance.now()). */
export function zeit(was, start = 0) {
  const jetzt = performance.now();
  console.info(`Zeit: ${was} ${Math.round(jetzt - start)} ms (seit Seitenstart ${s(jetzt)})`);
}

/** f() ausführen und die Dauer protokollieren, auch wenn es scheitert. */
export async function gemessen(was, f) {
  const start = performance.now();
  try { return await f(); } finally { zeit(was, start); }
}
