/**
 * Werkgruppen als Baum (#233): `obergruppe` ist die Kennung der Gruppe darüber,
 * ohne sie steht die Gruppe oben. Für den Build (build_data.ts) und die
 * Verwaltung (abfragen.js), damit beide dieselbe Reihenfolge zeigen.
 */

/**
 * Die Gruppen ({ id, titel, reihenfolge, obergruppe }) in der Reihenfolge des
 * Baums: jede vor ihren Untergruppen, Geschwister nach `reihenfolge`, dann
 * Kennung. Dazu je Gruppe
 *   ebene       0 = oben
 *   pfad        Kennungen von oben bis zu ihr selbst
 *   untere      Kennungen der direkten Untergruppen
 *   name        Titel des ganzen Pfads, „Städte › Köln“
 * Gruppen mit unbekannter Obergruppe oder in einem Kreis gehen nicht verloren:
 * Sie stehen oben; `melden(id, grund)` erfährt davon.
 */
export function alsBaum(ungeordnet, melden = (_id, _grund) => {}) {
  // Zuerst ordnen: So löst jeder denselben Kreis gleich auf.
  const gruppen = [...ungeordnet].sort((a, b) => a.reihenfolge - b.reihenfolge || a.id.localeCompare(b.id));
  const nach = new Map(gruppen.map(g => [g.id, g]));
  const eltern = new Map();
  for (const g of gruppen) {
    const oben = g.obergruppe ?? null;
    if (oben !== null && !nach.has(oben)) melden(g.id, `unbekannte Obergruppe „${oben}“`);
    eltern.set(g.id, nach.has(oben) ? oben : null);
  }
  // Kreise auflösen: Wer beim Hochgehen wieder bei sich ankommt, kommt nach oben.
  for (const g of gruppen) {
    const gesehen = new Set();
    let x = eltern.get(g.id);
    while (x && x !== g.id && !gesehen.has(x)) { gesehen.add(x); x = eltern.get(x); }
    if (x === g.id) { melden(g.id, "steht unter sich selbst"); eltern.set(g.id, null); }
  }
  const kinder = new Map();
  for (const g of gruppen) kinder.set(eltern.get(g.id), [...kinder.get(eltern.get(g.id)) ?? [], g]);
  const ergebnis = [];
  (function gehen(oben, pfad, titel) {
    for (const g of kinder.get(oben) ?? []) {
      const p = [...pfad, g.id], t = [...titel, g.titel];
      const x = { ...g, ebene: pfad.length, pfad: p, untere: [], name: t.join(" › ") };
      ergebnis.push(x);
      gehen(g.id, p, t);
      x.untere = ergebnis.filter(u => u.ebene === x.ebene + 1 && u.pfad.includes(g.id)).map(u => u.id);
    }
  })(null, [], []);
  return ergebnis;
}
