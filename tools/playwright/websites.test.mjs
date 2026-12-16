/**
 * Menü der Websites im Kopf der Verwaltung (#443): nur für Super-Admins, aus dem
 * Register websites/{a}.
 */
import { test, expect, daten } from "./vorlage.mjs";

const knopf = page => page.getByRole("button", { name: /^Verwaltung · / });
const eintrag = (page, name) => page.getByRole("banner").getByRole("link", { name });
const register = d => {
  d["artists/allenz"] = { titel: "Allen Ziegenfus" };
  d["websites/k"] = { adresse: "https://k.example.org" };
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
  for (let i = 0; i < 4; i++) await page.keyboard.press("Tab");   // zwei Einträge, „Neue Website…“, dann hinaus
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
  await expect(page.getByRole("banner").getByRole("listitem")).toHaveCount(4);   // zwei Websites, „Neue Website…“ und die Meldungen
});

const dialog = page => page.getByRole("dialog", { name: "Neue Website" });
async function dialogOeffnen(page) {
  await knopf(page).click();
  await page.getByRole("button", { name: "Neue Website…" }).click();
  await expect(dialog(page)).toBeVisible();
}

test("Neue Website: Kennung aus dem Namen, anlegen, Link zur Verwaltung, danach im Menü", async ({ verwaltung }, info) => {
  const page = await verwaltung("/verwaltung/", { daten: register, schalter: { __superAdmin: true } });
  await dialogOeffnen(page);
  await dialog(page).getByLabel(/^Name/).fill("Jörg Müller");
  await expect(dialog(page).getByLabel("Kennung")).toHaveValue("mueller");
  await expect(dialog(page)).toContainText("mueller.example.org");
  await dialog(page).getByLabel(/^E-Mail/).fill("joerg@example.org");
  await page.screenshot({ path: info.outputPath("neu.png"), clip: { x: 0, y: 0, width: 1200, height: 700 } });
  await page.setViewportSize({ width: 390, height: 700 });
  await page.screenshot({ path: info.outputPath("neu-handy.png") });
  await page.setViewportSize({ width: 1200, height: 900 });
  await dialog(page).getByRole("button", { name: "Anlegen" }).click();
  await expect(dialog(page).getByRole("link")).toHaveAttribute("href", "https://mueller.example.org/verwaltung/");
  await page.screenshot({ path: info.outputPath("neu-fertig.png"), clip: { x: 0, y: 0, width: 1200, height: 700 } });
  const anfrage = Object.entries(await daten(page)).find(([k]) => k.startsWith("neueWebsites/"))[1];
  expect(anfrage).toMatchObject({ kennung: "mueller", name: "Jörg Müller", admin: "joerg@example.org", von: "testperson@example.org" });
  await dialog(page).getByRole("button", { name: "Schließen" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(knopf(page)).toBeFocused();
  await knopf(page).click();
  await expect(eintrag(page, /Jörg Müller/)).toHaveAttribute("href", "https://mueller.example.org/verwaltung/");
});

test("Neue Website: Fehler stehen im Dialog, die Eingaben bleiben", async ({ verwaltung }) => {
  const page = await verwaltung("/verwaltung/", { daten: register, schalter: { __superAdmin: true } });
  await dialogOeffnen(page);
  await dialog(page).getByLabel(/^Name/).fill("Noch Jemand");
  await dialog(page).getByLabel("Kennung").fill("allenz");
  await dialog(page).getByRole("button", { name: "Anlegen" }).click();
  await expect(dialog(page).getByRole("alert")).toHaveText("Die Website „allenz“ gibt es schon.");
  await expect(dialog(page).getByLabel(/^Name/)).toHaveValue("Noch Jemand");
  await dialog(page).getByLabel("Kennung").fill("jemand");
  await dialog(page).getByRole("button", { name: "Anlegen" }).click();
  await expect(dialog(page).getByRole("link")).toHaveAttribute("href", "https://jemand.example.org/verwaltung/");
});

test("Neue Website: gescheiterter erster Build, noch einmal bauen; Escape schließt", async ({ verwaltung }) => {
  const page = await verwaltung("/verwaltung/", { daten: register, schalter: { __superAdmin: true, __bauStatus: "fehler" } });
  await dialogOeffnen(page);
  await dialog(page).getByLabel(/^Name/).fill("Erika B");
  await dialog(page).getByLabel("Kennung").fill("erika-b");
  await dialog(page).getByRole("button", { name: "Anlegen" }).click();
  await expect(dialog(page).getByRole("status")).toContainText("der Build ist gescheitert");
  await dialog(page).getByRole("button", { name: "Noch einmal bauen" }).click();
  await expect(dialog(page).getByRole("link")).toHaveAttribute("href", "https://erika-b.example.org/verwaltung/");
  expect(Object.keys(await daten(page)).filter(k => k.startsWith("artists/erika-b/veroeffentlichungen/"))).toHaveLength(2);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
});

test("Neue Website: Schritte während des Builds, danach „wird gebaut“ im Menü", async ({ verwaltung }, info) => {
  const page = await verwaltung("/verwaltung/", { daten: register, schalter: { __superAdmin: true, __bauStatus: "läuft" } });
  await dialogOeffnen(page);
  await dialog(page).getByLabel(/^Name/).fill("Erika Muster");
  await dialog(page).getByRole("button", { name: "Anlegen" }).click();
  await expect(dialog(page).getByRole("listitem").filter({ hasText: "Bauen" })).toHaveAttribute("aria-current", "step");
  await expect(dialog(page).getByRole("listitem").first()).toContainText("erledigt");
  await expect(dialog(page).getByRole("button", { name: "Schließen" })).toBeFocused();
  await page.waitForTimeout(3000);   // der Balken ist unterwegs
  await page.screenshot({ path: info.outputPath("schritte.png"), clip: { x: 0, y: 0, width: 1200, height: 700 } });
  await dialog(page).getByRole("button", { name: "Schließen" }).click();
  await knopf(page).click();
  await expect(eintrag(page, /Erika Muster/)).toContainText("wird gebaut");
  await expect(eintrag(page, /Allen Ziegenfus/)).not.toContainText("wird gebaut");
  await page.setViewportSize({ width: 390, height: 700 });
  await expect(eintrag(page, /Erika Muster/)).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.screenshot({ path: info.outputPath("menue-baut.png"), clip: { x: 0, y: 0, width: 1200, height: 420 } });
});

const erste = (page, status) => page.evaluate(s => {
  window.__daten["artists/muster/veroeffentlichungen/erste"].status = s; window.__melden(); }, status);

test("Neue Website: Dialog und Menü folgen dem Build", async ({ verwaltung }) => {
  const page = await verwaltung("/verwaltung/", { daten: register, schalter: { __superAdmin: true, __bauStatus: "läuft" } });
  await dialogOeffnen(page);
  await dialog(page).getByLabel(/^Name/).fill("Erika Muster");
  await dialog(page).getByRole("button", { name: "Anlegen" }).click();
  await expect(dialog(page).getByRole("status")).toContainText("wird jetzt gebaut");
  await erste(page, "fertig");
  await expect(dialog(page).getByRole("link")).toHaveAttribute("href", "https://muster.example.org/verwaltung/");
  await erste(page, "läuft");
  await dialog(page).getByRole("button", { name: "Schließen" }).click();
  await knopf(page).click();
  await expect(eintrag(page, /Erika Muster/)).toContainText("wird gebaut");
  await erste(page, "fehler");
  await expect(eintrag(page, /Erika Muster/)).toContainText("Build gescheitert");
  await erste(page, "fertig");
  await expect(eintrag(page, /Erika Muster/)).not.toContainText(/gebaut|gescheitert/);
});

test("Personen & Rollen: Hinweis für Super-Admins", async ({ verwaltung }, info) => {
  const hinweis = p => p.getByText("Du hast als Super-Admin Zugriff, auch ohne Eintrag hier.");
  const page = await verwaltung("/verwaltung/personen/", { daten: register, schalter: { __superAdmin: true } });
  await expect(hinweis(page)).toBeVisible();
  await page.screenshot({ path: info.outputPath("personen.png"), clip: { x: 0, y: 0, width: 1200, height: 420 } });
});

test("Personen & Rollen ohne Super-Admin: kein Hinweis", async ({ verwaltung }) => {
  const page = await verwaltung("/verwaltung/personen/", { daten: register });
  await expect(page.getByPlaceholder("name@gmail.com")).toBeVisible();
  await expect(page.getByText("Du hast als Super-Admin Zugriff")).toHaveCount(0);
});
