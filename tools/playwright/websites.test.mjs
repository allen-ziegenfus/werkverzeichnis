/**
 * Menü der Websites im Kopf der Verwaltung (#443): nur für Super-Admins, aus dem
 * Register websites/{a}.
 */
import { test, expect } from "./vorlage.mjs";

const knopf = page => page.getByRole("button", { name: /^Verwaltung · / });
const eintrag = (page, name) => page.getByRole("banner").getByRole("link", { name });
const register = d => {
  d["artists/allenz"] = { titel: "Allen Ziegenfus" };
  d["websites/k"] = { adresse: "https://main.example.org" };
  d["websites/allenz"] = { adresse: "https://allenz.example.org" };
};

test("Super-Admin: Menü aller Websites, die aktuelle markiert, die andere als Link", async ({ verwaltung }, info) => {
  const page = await verwaltung("/verwaltung/", { daten: register, schalter: { __superAdmin: true } });
  await expect(knopf(page)).toHaveAttribute("aria-expanded", "false");
  await expect(eintrag(page, /Allen Ziegenfus/)).toBeHidden();
  await knopf(page).click();
  await expect(knopf(page)).toHaveAttribute("aria-expanded", "true");
  await expect(eintrag(page, /Allen Ziegenfus/)).toHaveAttribute("href", "https://allenz.example.org/verwaltung/");
  await expect(eintrag(page, /Erika Beispiel/)).toHaveAttribute("aria-current", "page");
  await page.screenshot({ path: info.outputPath("menue.png"), clip: { x: 0, y: 0, width: 1200, height: 420 } });
  await page.setViewportSize({ width: 390, height: 700 });
  await expect(eintrag(page, /Allen Ziegenfus/)).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath("menue-handy.png") });
});

test("Menü schließt mit Escape (Fokus zurück), bei Klick daneben und wenn der Fokus hinausgeht", async ({ verwaltung }) => {
  const page = await verwaltung("/verwaltung/", { daten: register, schalter: { __superAdmin: true } });
  await knopf(page).click();
  await page.keyboard.press("Tab");
  await expect(eintrag(page, /Allen Ziegenfus/)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(knopf(page)).toHaveAttribute("aria-expanded", "false");
  await expect(knopf(page)).toBeFocused();

  await knopf(page).click();
  await page.mouse.click(600, 800);
  await expect(knopf(page)).toHaveAttribute("aria-expanded", "false");

  await knopf(page).click();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Tab");   // zwei Einträge, dann hinaus
  await expect(knopf(page)).toHaveAttribute("aria-expanded", "false");
});

test("Ohne Super-Admin: nur der Name", async ({ verwaltung }) => {
  const page = await verwaltung("/verwaltung/", { daten: register });
  await expect(page.getByRole("link", { name: /^Verwaltung · / })).toBeVisible();
  await expect(page.getByRole("link", { name: "Werke", exact: true }).first()).toBeVisible();   // Rolle geladen
  await expect(knopf(page)).toHaveCount(0);
});

test("Eintrag ohne gültige Adresse fällt weg", async ({ verwaltung }) => {
  const page = await verwaltung("/verwaltung/", { schalter: { __superAdmin: true },
    daten: d => { register(d); d["websites/kaputt"] = {}; d["websites/pfad"] = { adresse: "https://x.example.org/weg" }; } });
  await knopf(page).click();
  await expect(page.getByRole("banner").getByRole("listitem")).toHaveCount(2);
});
