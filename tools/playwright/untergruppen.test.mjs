/**
 * Werkgruppen mit Untergruppen (#233): Testdaten Städte › Köln › Altstadt und
 * Städte › Bonn, dazu Objekte und Film- und Videoarbeiten oben.
 */
import { test, expect, daten } from "./vorlage.mjs";
import { alsBaum } from "../../src/werkverzeichnis/baum.js";
import { gruppenFinder } from "../../src/werkverzeichnis/zuordnung.js";

const SEITE = "/verwaltung/werkgruppen/";
const gehoertZu = (page, titel) => page.getByLabel(`${titel} gehört zu`, { exact: true });
const G = "artists/k/werkgruppen/";

test("Reihenfolge wie der Baum; zur Wahl steht nichts, was darunter liegt", async ({ verwaltung }) => {
  const page = await verwaltung(SEITE);
  await expect(page.getByLabel(/^Titel von /)).toHaveCount(6);
  expect(await page.getByLabel(/^Titel von /).evaluateAll(f => f.map(x => x.value)))
    .toEqual(["Objekte", "Film- und Videoarbeiten", "Städte", "Köln", "Altstadt", "Bonn"]);
  await expect(gehoertZu(page, "Städte › Köln")).toHaveValue("staedte");
  expect(await gehoertZu(page, "Städte › Köln").locator("option").allTextContents())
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

  await gehoertZu(page, "Städte › Bonn › Objekte").selectOption("");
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
  await expect(gehoertZu(page, "Städte › Köln")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("Gleichnamige Untergruppe unter einer anderen Gruppe: eigene Kennung", async ({ verwaltung }) => {
  const page = await verwaltung(SEITE);
  const anlegen = async () => {
    await page.getByPlaceholder("Neue Werkgruppe").fill("Altstadt");
    await page.getByRole("button", { name: "Hinzufügen" }).click();
  };
  await anlegen();   // oben: kein Zusatz möglich
  await expect(page.getByText("„altstadt“ gibt es schon.")).toBeVisible();
  await page.getByLabel("Neue Werkgruppe gehört zu").selectOption("koeln");
  await anlegen();   // dieselbe noch einmal
  await expect(page.getByText("„altstadt“ gibt es schon.")).toBeVisible();
  expect((await daten(page))[G + "koeln-altstadt"]).toBeUndefined();
  await page.getByLabel("Neue Werkgruppe gehört zu").selectOption("bonn");
  await anlegen();
  await expect(page.getByLabel("Titel von Städte › Bonn › Altstadt")).toBeVisible();
  expect((await daten(page))[G + "bonn-altstadt"]).toMatchObject({ titel: "Altstadt", obergruppe: "bonn" });
  await anlegen();
  await expect(page.getByText("„bonn-altstadt“ gibt es schon.")).toBeVisible();
});

test("Zurücknehmen stellt getauschte Ober- und Untergruppe wieder her", async ({ verwaltung }) => {
  const t = std => ({ __ms: Date.UTC(2026, 10, 1, std) });
  const fassung = (titel, reihenfolge, obergruppe) => ({ titel, kurztitel: null, reihenfolge, cover: null, ...(obergruppe && { obergruppe }) });
  const page = await verwaltung("/verwaltung/verlauf/", { daten: d => {
    // Köln stand unter Städte; erst Köln nach oben, dann Städte unter Köln, dann veröffentlicht.
    Object.assign(d[G + "koeln"], { obergruppe: null, updatedAt: t(2), lastChange: "v1" });
    Object.assign(d[G + "staedte"], { obergruppe: "koeln", updatedAt: t(3), lastChange: "v2" });
    const v = "artists/k/werkgruppenverlauf/";
    d[v + "v1"] = { werkgruppe: "koeln", by: "a", at: t(2), vorher: fassung("Köln", 1, "staedte"), nachher: fassung("Köln", 1) };
    d[v + "v2"] = { werkgruppe: "staedte", by: "a", at: t(3), vorher: fassung("Städte", 3), nachher: fassung("Städte", 3, "koeln") };
    const p = "artists/k/veroeffentlichungen/";
    d[p + "p2"] = { von: "a", status: "fertig", buildId: "b2", angefordert: t(4), gelesen: t(4) };
    d[p + "p1"] = { von: "a", status: "fertig", buildId: "b1", angefordert: t(1), gelesen: t(1) };
  } });
  page.on("dialog", d => d.accept());
  await page.getByRole("button", { name: /Was ging online/ }).first().click();
  await page.getByRole("button", { name: "Zurücknehmen" }).click();
  await expect(page.getByText(/^2 zurückgesetzt\. Online/)).toBeVisible();
  const d = await daten(page);
  expect(d[G + "koeln"].obergruppe).toBe("staedte");
  expect(d[G + "staedte"].obergruppe).toBeNull();
});

test("Import: ein Titel, den zwei Gruppen haben, gilt als unbekannt", () => {
  const g = (id, titel, obergruppe) => ({ id, titel, reihenfolge: 1, obergruppe });
  const finden = gruppenFinder(alsBaum([g("koeln", "Köln"), g("bonn", "Bonn"), g("altstadt", "Altstadt", "koeln"), g("bonn-altstadt", "Altstadt", "bonn")]));
  expect(finden("Altstadt")).toBeUndefined();
  expect(finden("Bonn › Altstadt")).toBe("bonn-altstadt");
  expect(finden("Köln › Altstadt")).toBe("altstadt");
  expect(finden("altstadt")).toBe("altstadt");   // genau die Kennung
  expect(finden("Köln")).toBe("koeln");
});
