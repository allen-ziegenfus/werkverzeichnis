/**
 * Listenfelder (#410): in den Einstellungen als Liste und „als Link“, im Werk
 * mehrere Werte mit Vorschlägen aus anderen Werken, im Import geteilt.
 */
import { test, expect, daten } from "./vorlage.mjs";
import { pruefen } from "../../src/werkverzeichnis/importPruefen.js";

const zeile = (page, schluessel) => page.getByRole("listitem").filter({ has: page.getByLabel(`Name des Felds ${schluessel}`) });
const W = "artists/k/works/";

test("Einstellungen: Liste und als Link, mit Verlauf", async ({ verwaltung }) => {
  const page = await verwaltung("/verwaltung/einstellungen/");
  const z = zeile(page, "Technik");
  await z.getByLabel("Liste").check();
  await expect(z.getByLabel("mehrzeilig")).toBeDisabled();
  await z.getByLabel("als Link").check();
  // Interne Felder sind nie Links.
  await expect(zeile(page, "Standort").getByLabel("als Link")).toBeDisabled();
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Gespeichert", { timeout: 10_000 });
  const d = await daten(page);
  expect(d["artists/k"].felder.find(f => f.schluessel === "Technik")).toMatchObject({ liste: true, link: true, lang: false });
});

test("Werk: Werte eintippen, Vorschlag mit seiner Schreibweise, entfernen, speichern", async ({ verwaltung }) => {
  const page = await verwaltung("/verwaltung/werke/?werk=ob3");
  const neu = page.getByLabel("Schlagworte: neuer Eintrag");
  const liste = page.getByRole("list", { name: "Schlagworte" });
  // „holz“ gibt es bei anderen Werken als „Holz“.
  await neu.fill("holz");
  await neu.press("Enter");
  await neu.fill("Nacht, Regen; Nacht");
  await expect(liste.getByRole("listitem")).toHaveText(["Holz×", "Nacht×", "Regen×"]);
  await page.getByRole("button", { name: "Regen entfernen" }).click();
  await page.getByRole("button", { name: "Speichern" }).first().click();
  await expect(page.getByText(/Gespeichert \(Schlagworte\)/)).toBeVisible();
  const d = await daten(page);
  const w = d[W + "ob3"];
  expect(w.Schlagworte).toEqual(["Holz", "Nacht"]);
  expect(d[`artists/k/history/${w.lastChange}`].changes.Schlagworte).toEqual({ from: null, to: ["Holz", "Nacht"] });
});

test("Werk: alles entfernt speichert kein leeres Feld; ein alter Text ist ein Eintrag", async ({ verwaltung }) => {
  const page = await verwaltung("/verwaltung/werke/?werk=st2");
  const liste = page.getByRole("list", { name: "Schlagworte" });
  await expect(liste.getByRole("listitem")).toHaveText(["Köln×"]);
  await page.getByRole("button", { name: "Köln entfernen" }).click();
  await page.getByRole("button", { name: "Speichern" }).first().click();
  await expect(page.getByText(/Gespeichert \(Schlagworte\)/)).toBeVisible();
  expect((await daten(page))[W + "st2"]).not.toHaveProperty("Schlagworte");
});

test("Import: Listenfelder an Komma und Semikolon geteilt, gleiche Listen unverändert", () => {
  const listen = new Set(["Schlagworte"]);
  const vorhanden = new Map([
    ["a1", { data: { InvNr: "A1", werkgruppe: "g", Schlagworte: ["Holz", "Nacht"] }, stand: 1 }],
    ["a2", { data: { InvNr: "A2", werkgruppe: "g", Schlagworte: "Köln" }, stand: 1 }],
  ]);
  const zeile = (nr, InvNr, s) => ({ nr, InvNr, werte: { Schlagworte: s }, werkgruppe: "g", gruppeWert: "" });
  const e = pruefen([zeile(1, "A1", "Holz, Nacht"), zeile(2, "A2", "Köln"), zeile(3, "A3", " Rhein ;Köln,, Rhein")], vorhanden, { listen });
  expect(e.gleich.map(x => x.InvNr)).toEqual(["A1", "A2"]);
  expect(e.neu[0].felder.Schlagworte).toEqual(["Rhein", "Köln"]);
});
