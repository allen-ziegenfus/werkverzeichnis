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
  // Andere Schreibweise eines vorhandenen Werts: die vorhandene.
  expect(pruefen([zeile(4, "A4", "holz;NACHT")], vorhanden, { listen }).neu[0].felder.Schlagworte).toEqual(["Holz", "Nacht"]);
});

test("Einstellungen: Liste aus und wieder an hinterlässt nichts; Jahr wird keine Liste", async ({ verwaltung }) => {
  const page = await verwaltung("/verwaltung/einstellungen/");
  await expect(zeile(page, "Jahr").getByLabel("Liste")).toBeDisabled();
  const z = zeile(page, "Technik");
  await z.getByLabel("Liste").check();
  await z.getByLabel("Liste").uncheck();
  // Nichts geändert: Speichern ist nicht nötig (keine Leiste mit Ungespeichertem).
  await expect(page.getByText("Ungespeichert")).toHaveCount(0);
  // Intern geschaltet nimmt „als Link“ mit.
  await z.getByLabel("als Link").check();
  await z.getByLabel("auf der Website").uncheck();
  await z.getByLabel("auf der Website").check();
  await expect(z.getByLabel("als Link")).not.toBeChecked();
});

test("Konflikt mit einer langen Liste zeigt den Unterschied, ohne abzustürzen", async ({ verwaltung }) => {
  const viele = Array.from({ length: 15 }, (_, i) => "Schlagwort " + i);
  const page = await verwaltung("/verwaltung/werke/?werk=ob3");
  await page.getByLabel("Schlagworte: neuer Eintrag").fill(viele.join(", "));
  // Jemand anders speichert inzwischen eine andere Liste.
  await page.evaluate(([k, l]) => { Object.assign(window.__daten[k], { Schlagworte: l, updatedAt: { toMillis: () => Date.now(), toDate: () => new Date() } }); },
    [W + "ob3", viele.slice(0, 12).reverse()]);
  await page.getByRole("button", { name: "Speichern" }).first().click();
  await expect(page.getByText("hier und woanders unterschiedlich geändert")).toBeVisible();
  await expect(page.getByText(/Unterschied \(− gespeichert, \+ meins\)/)).toBeVisible();
});
