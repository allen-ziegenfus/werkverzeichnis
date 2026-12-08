/**
 * Werkgruppen mit Untergruppen (#233): Testdaten Städte › Köln › Altstadt und
 * Städte › Bonn, dazu Objekte und Film- und Videoarbeiten oben.
 */
import { test, expect, daten } from "./vorlage.mjs";

const SEITE = "/verwaltung/werkgruppen/";
const gehoertZu = (page, titel) => page.getByLabel(`${titel} gehört zu`, { exact: true });
const G = "artists/k/werkgruppen/";

test("Reihenfolge wie der Baum; zur Wahl steht nichts, was darunter liegt", async ({ verwaltung }) => {
  const page = await verwaltung(SEITE);
  await expect(page.getByLabel(/^Titel von /)).toHaveCount(6);
  expect(await page.getByLabel(/^Titel von /).evaluateAll(f => f.map(x => x.value)))
    .toEqual(["Objekte", "Film- und Videoarbeiten", "Städte", "Köln", "Altstadt", "Bonn"]);
  await expect(gehoertZu(page, "Köln")).toHaveValue("staedte");
  expect(await gehoertZu(page, "Köln").locator("option").allTextContents())
    .toEqual(["– oben –", "Objekte", "Film- und Videoarbeiten", "Städte", "Städte › Bonn"]);
});

test("Umordnen und wieder nach oben, je mit Verlaufseintrag", async ({ verwaltung }) => {
  const page = await verwaltung(SEITE);
  await gehoertZu(page, "Objekte").selectOption("bonn");
  await expect(page.getByLabel("Titel von Städte › Bonn › Objekte")).toBeVisible();
  let d = await daten(page);
  let g = d[G + "objekte"];
  expect(g.obergruppe).toBe("bonn");
  let e = d[`artists/k/werkgruppenverlauf/${g.lastChange}`];
  expect(e.vorher).not.toHaveProperty("obergruppe");
  expect(e.nachher.obergruppe).toBe("bonn");

  await gehoertZu(page, "Objekte").selectOption("");
  await expect(page.getByLabel("Titel von Objekte", { exact: true })).toBeVisible();
  d = await daten(page);
  g = d[G + "objekte"];
  expect(g.obergruppe).toBeNull();
  e = d[`artists/k/werkgruppenverlauf/${g.lastChange}`];
  expect(e.vorher.obergruppe).toBe("bonn");
  expect(e.nachher).not.toHaveProperty("obergruppe");   // wie werkgruppenFassung() in den Regeln
});

test("Inzwischen woanders umgeordnet: kein Kreis", async ({ verwaltung }) => {
  const page = await verwaltung(SEITE);
  await expect(gehoertZu(page, "Städte")).toBeVisible();
  // Jemand anders stellt Objekte unter Köln; diese Seite weiß davon noch nichts.
  await page.evaluate(k => { window.__daten[k].obergruppe = "koeln"; }, G + "objekte");
  await gehoertZu(page, "Städte").selectOption("objekte");
  await expect(page.getByText("„Städte“ kann nicht unter einer eigenen Untergruppe stehen.")).toBeVisible();
  expect((await daten(page))[G + "staedte"].obergruppe).toBeUndefined();
});

test("Neue Werkgruppe gleich unter einer anderen; die Wahl bleibt für die nächste", async ({ verwaltung }) => {
  const page = await verwaltung(SEITE);
  await page.getByLabel("Neue Werkgruppe gehört zu").selectOption("staedte");
  await page.getByPlaceholder("Neue Werkgruppe").fill("Aachen");
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByLabel("Titel von Städte › Aachen")).toBeVisible();
  await expect(page.getByLabel("Neue Werkgruppe gehört zu")).toHaveValue("staedte");
  const d = await daten(page);
  expect(d[G + "aachen"].obergruppe).toBe("staedte");
  expect(d[`artists/k/werkgruppenverlauf/${d[G + "aachen"].lastChange}`].nachher.obergruppe).toBe("staedte");
});

test("Werke: Liste eingerückt, Brotkrumen mit dem ganzen Pfad", async ({ verwaltung }) => {
  const page = await verwaltung("/verwaltung/werke/");
  const liste = page.getByRole("list", { name: "Werkgruppen" });
  await expect(liste.getByRole("button", { name: /Städte/ })).toContainText("nur Untergruppen");
  await expect(liste.getByRole("button", { name: /Bonn/ })).toContainText("0 Werke");
  await liste.getByRole("button", { name: /Altstadt/ }).click();
  await expect(page.getByText("Gasse")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Brotkrumen" })).toHaveText(/Werke\s*›\s*Städte › Köln › Altstadt/);
});

test("Auf dem Handy scrollt nur die Tabelle, nicht die Seite", async ({ page, verwaltung }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await verwaltung(SEITE);
  await expect(gehoertZu(page, "Köln")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
