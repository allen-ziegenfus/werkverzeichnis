/**
 * Website löschen in den Einstellungen und Wiederherstellen im Menü (#443): nur
 * für Super-Admins, nur Websites als Daten.
 */
import { test, expect, daten } from "./vorlage.mjs";

const register = d => {
  d["artists/allenz"] = { titel: "Allen Ziegenfus" };
  d["websites/k"] = { adresse: "https://k.example.org" };
  d["websites/allenz"] = { adresse: "https://allenz.example.org" };
};
const bereich = page => page.getByRole("region", { name: "Website löschen" });
const feld = page => bereich(page).getByLabel(/Kennung eingeben/);
const loeschen = page => bereich(page).getByRole("button", { name: "Website löschen" });
const knopf = page => page.getByRole("button", { name: /^Verwaltung · / });

test("Löschen: erst nach Eingabe der Kennung, dann vom Netz, dann wiederherstellen", async ({ verwaltung }, info) => {
  const page = await verwaltung("/verwaltung/einstellungen/", { daten: register, schalter: { __superAdmin: true, __bauStatus: "läuft" } });
  await expect(loeschen(page)).toBeDisabled();
  await feld(page).fill("allenz");
  await expect(loeschen(page)).toBeDisabled();
  await feld(page).fill("k");
  await bereich(page).screenshot({ path: info.outputPath("loeschen.png") });
  await loeschen(page).click();
  await expect(bereich(page).getByRole("status")).toContainText("wird gerade vom Netz genommen");
  await bereich(page).screenshot({ path: info.outputPath("geloescht.png") });
  const d = await daten(page);
  expect(Object.entries(d).find(([k]) => k.startsWith("websiteAenderungen/"))[1])
    .toMatchObject({ kennung: "k", art: "loeschen", von: "testperson@example.org" });
  const stand = status => page.evaluate(s => { for (const [k, v] of Object.entries(window.__daten))
    if (/veroeffentlichungen\/website-/.test(k)) v.status = s; window.__melden(); }, status);
  await stand("fehler");
  await expect(bereich(page).getByRole("status")).toContainText("noch online");
  await expect(bereich(page).getByRole("button", { name: "Noch einmal abschalten" })).toBeVisible();
  await stand("fertig");
  await expect(bereich(page).getByRole("status")).toHaveText("Sie ist nicht mehr online.");
  await bereich(page).getByRole("button", { name: "Wiederherstellen" }).click();
  await expect(feld(page)).toHaveValue("");
  expect((await daten(page))["websites/k"]).toEqual({ adresse: "https://k.example.org" });
});

test("Löschen scheitert: Meldung, die Website bleibt", async ({ verwaltung }) => {
  const page = await verwaltung("/verwaltung/einstellungen/", { daten: register,
    schalter: { __superAdmin: true, __aendernScheitert: "Das geht nicht." } });
  await feld(page).fill("k");
  await loeschen(page).click();
  await expect(bereich(page).getByRole("alert")).toHaveText("Das geht nicht.");
  await expect(loeschen(page)).toBeEnabled();
});

test("Kein Löschen bei der Website des Projekts und ohne Super-Admin", async ({ verwaltung }) => {
  const projekt = d => { register(d); d["websites/k"].projekt = true; };
  const page = await verwaltung("/verwaltung/einstellungen/", { daten: projekt, schalter: { __superAdmin: true } });
  await expect(knopf(page)).toBeVisible();   // Register geladen
  await expect(page.getByRole("heading", { name: "Felder der Werke" })).toBeVisible();
  await expect(bereich(page)).toHaveCount(0);
});

test("Kein Löschen für Admins", async ({ verwaltung }) => {
  const page = await verwaltung("/verwaltung/einstellungen/", { daten: register });
  await expect(page.getByRole("heading", { name: "Felder der Werke" })).toBeVisible();
  await expect(bereich(page)).toHaveCount(0);
});

test("Menü: gelöschte Website abgesetzt, wiederherstellen", async ({ verwaltung }, info) => {
  const page = await verwaltung("/verwaltung/", { schalter: { __superAdmin: true, __bauStatus: "läuft" }, daten: d => {
    register(d); Object.assign(d["websites/allenz"], { geloescht: { __ms: Date.UTC(2026, 11, 15) }, loeschenAb: { __ms: Date.UTC(2027, 0, 14, 12) } }); } });
  await knopf(page).click();
  const banner = page.getByRole("banner");
  await expect(banner.getByRole("link", { name: /Allen Ziegenfus/ })).toHaveCount(0);
  await expect(banner).toContainText("bis 14.1.2027");
  await page.screenshot({ path: info.outputPath("menue-geloescht.png"), clip: { x: 0, y: 0, width: 1200, height: 420 } });
  await banner.getByRole("button", { name: "Allen Ziegenfus wiederherstellen" }).click();
  await expect(banner.getByRole("link", { name: /Allen Ziegenfus/ })).toContainText("wird gebaut");
  await expect(knopf(page)).toBeFocused();
  await expect(banner.getByRole("status")).toHaveText("Allen Ziegenfus wird wiederhergestellt.");
});

test("Menü: gescheitertes Abschalten und gescheiterter Build lassen sich wiederholen", async ({ verwaltung }, info) => {
  const page = await verwaltung("/verwaltung/", { schalter: { __superAdmin: true, __bauStatus: "fertig" }, daten: d => {
    register(d);
    const gescheitert = { status: "fehler", angefordert: { __ms: Date.UTC(2026, 11, 15) } };
    d["artists/erika"] = { titel: "Erika B" }; d["websites/erika"] = { adresse: "https://erika.example.org" };
    d["artists/erika/veroeffentlichungen/a"] = gescheitert;
    Object.assign(d["websites/allenz"], { geloescht: { __ms: Date.UTC(2026, 11, 15) }, loeschenAb: { __ms: Date.UTC(2027, 0, 14, 12) } });
    d["artists/allenz/veroeffentlichungen/a"] = { ...gescheitert }; } });
  await knopf(page).click();
  const banner = page.getByRole("banner");
  await expect(banner).toContainText("noch online, Abschalten gescheitert");
  await expect(banner.getByRole("link", { name: /Erika B/ }).filter({ hasText: "Build gescheitert" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("menue-gescheitert.png"), clip: { x: 0, y: 0, width: 1200, height: 420 } });
  await page.setViewportSize({ width: 390, height: 700 });
  await expect(banner.getByRole("button", { name: "Allen Ziegenfus wiederherstellen" })).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 1200, height: 900 });
  await banner.getByRole("button", { name: "Allen Ziegenfus noch einmal abschalten" }).click();
  await expect(banner).not.toContainText("noch online");
  await banner.getByRole("button", { name: "Erika B noch einmal bauen" }).click();
  await expect(banner).not.toContainText("Build gescheitert");
});
