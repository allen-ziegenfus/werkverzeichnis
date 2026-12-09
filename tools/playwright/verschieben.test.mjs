/**
 * Werke in eine andere Werkgruppe verschieben (#413), mit Verlaufseintrag und
 * der bisherigen Gruppe in `frueher` (für die Weiterleitung der alten Adresse).
 */
import { test, expect, daten } from "./vorlage.mjs";

const krumen = page => page.getByRole("navigation", { name: "Brotkrumen" });

test("Verschieben: neue Werkgruppe, frueher, Verlauf; die Ansicht folgt", async ({ verwaltung }) => {
  const page = await verwaltung("/verwaltung/werke/?werk=ob3");
  page.on("dialog", d => d.accept());
  await page.getByLabel("Werk verschieben nach").selectOption({ label: "Städte › Köln" });
  await expect(page.getByText("Nach „Städte › Köln“ verschoben")).toBeVisible();
  await expect(krumen(page)).toContainText("Städte › Köln");
  let d = await daten(page);
  let w = d["artists/k/works/ob3"];
  expect(w).toMatchObject({ werkgruppe: "koeln", frueher: ["objekte"] });
  expect(d[`artists/k/history/${w.lastChange}`].changes).toEqual({
    werkgruppe: { from: "objekte", to: "koeln" }, frueher: { from: null, to: ["objekte"] } });

  // Weiter nach Bonn: beide früheren merken; zurück nach Objekte nimmt es aus frueher.
  await page.getByLabel("Werk verschieben nach").selectOption({ label: "Städte › Bonn" });
  await expect(page.getByText("Nach „Städte › Bonn“ verschoben")).toBeVisible();
  await page.getByLabel("Werk verschieben nach").selectOption({ label: "Objekte" });
  await expect(page.getByText("Nach „Objekte“ verschoben")).toBeVisible();
  w = (await daten(page))["artists/k/works/ob3"];
  expect(w).toMatchObject({ werkgruppe: "objekte", frueher: ["koeln", "bonn"] });

  // Die Liste der Werkgruppen zählt richtig.
  await krumen(page).getByRole("button", { name: "Werke" }).click();
  const liste = page.getByRole("list", { name: "Werkgruppen" });
  await expect(liste.getByRole("button", { name: /Objekte/ })).toContainText("4 Werke");
  await expect(liste.getByRole("button", { name: /Bonn/ })).toContainText("0 Werke");
});

test("Abbrechen verschiebt nichts; mit ungespeicherten Änderungen gesperrt", async ({ verwaltung }) => {
  const page = await verwaltung("/verwaltung/werke/?werk=ob3");
  page.once("dialog", d => d.dismiss());
  await page.getByLabel("Werk verschieben nach").selectOption({ label: "Städte › Köln" });
  expect((await daten(page))["artists/k/works/ob3"].werkgruppe).toBe("objekte");
  await page.getByLabel("Jahr", { exact: true }).fill("1999");
  await expect(page.getByLabel("Werk verschieben nach")).toBeDisabled();
});

test("Im Verlauf rückgängig: zurück in die alte Werkgruppe", async ({ verwaltung }) => {
  const page = await verwaltung("/verwaltung/werke/?werk=ob3");
  page.on("dialog", d => d.accept());
  await page.getByLabel("Werk verschieben nach").selectOption({ label: "Städte › Köln" });
  await expect(page.getByText("Nach „Städte › Köln“ verschoben")).toBeVisible();
  await expect(page.getByTitle("Frühere Werkgruppen auf den Stand davor setzen")).toHaveCount(0);   // wächst nur
  await page.getByTitle("Werkgruppe (Website) auf den Stand davor setzen").click();
  await expect.poll(async () => (await daten(page))["artists/k/works/ob3"].werkgruppe).toBe("objekte");
  // Köln war schon die Adresse (nach einer Veröffentlichung): leitet jetzt weiter.
  expect((await daten(page))["artists/k/works/ob3"].frueher).toEqual(["koeln"]);
  // Die Ansicht folgt dem Werk zurück.
  await expect(krumen(page)).toContainText("Objekte");
  await expect(krumen(page)).not.toContainText("Köln");
});

test("Auf dem Handy bricht die Zeile um, die Seite scrollt nicht seitwärts", async ({ page, verwaltung }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await verwaltung("/verwaltung/werke/?werk=ob3");
  await expect(page.getByLabel("Werk verschieben nach")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
