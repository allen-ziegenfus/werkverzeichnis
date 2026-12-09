/**
 * Ergebnisseite der Website (#410): /suche/?wert=…, eingrenzen nach Jahren und
 * Werkgruppe, die Adresse folgt. Testdaten: „Holz“ an OB1 (1970) und OB2 A/B (1972-1974).
 */
import { test, expect } from "@playwright/test";

const werke = page => page.getByRole("list", { name: "Werke" }).getByRole("listitem");

test("Link auf der Werkseite führt zu allen Werken mit dem Wert", async ({ page }) => {
  await page.goto("/objekte/ob1/");
  await page.getByRole("link", { name: "Holz" }).click();
  await expect(page).toHaveURL(/\/suche\/\?wert=Holz$/);
  await expect(page.getByRole("heading", { name: "„Holz“: 2 Werke" })).toBeVisible();
  await expect(werke(page)).toHaveCount(2);
});

test("Andere Schreibweise in der Adresse, eingrenzen, Adresse folgt", async ({ page }) => {
  await page.goto("/suche/?wert=holz");
  await expect(page.getByRole("heading", { name: "„Holz“: 2 Werke" })).toBeVisible();
  await page.getByLabel("Bis").selectOption("1971");
  await expect(page.getByRole("heading", { name: "„Holz“: 1 Werk" })).toBeVisible();
  await expect(page).toHaveURL(/\?wert=holz&bis=1971$/);
  await page.getByRole("button", { name: "Eingrenzung aufheben" }).click();
  await page.getByLabel("Werkgruppe").selectOption({ label: "Film- und Videoarbeiten" });
  await expect(page.getByText("Keine Werke mit „Holz“ in dieser Auswahl.")).toBeVisible();
});

test("Ohne Wert alle Werke; Werkgruppe schließt Untergruppen ein", async ({ page }) => {
  await page.goto("/suche/?gruppe=staedte");
  await expect(page.getByRole("heading", { name: "Alle Werke: 2 Werke" })).toBeVisible();
});

test("Jahre: ein Jahr des Werks muss in der Spanne liegen", async ({ page }) => {
  // OB3: „1980, 1985“, also nicht 1982–1983.
  await page.goto("/suche/?von=1982&bis=1983");
  await expect(page.getByRole("heading", { name: "Alle Werke: 0 Werke" })).toBeVisible();
  await page.goto("/suche/?von=1984&bis=1986");
  await expect(page.getByRole("heading", { name: "Alle Werke: 1 Werk" })).toBeVisible();
});
