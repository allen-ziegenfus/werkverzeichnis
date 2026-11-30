/**
 * Fehlersuche (#288): Schalter je Browser, Protokoll unten mit Kopieren,
 * Leeren und Ausschalten; Firestore-SDK im Debug-Modus; nichts Geheimes im
 * Protokoll.
 */
import { test, expect } from "./vorlage.mjs";

const OB1 = "/verwaltung/werke/?werk=ob1";
const leiste = page => page.getByRole("region", { name: "Fehlersuche" });

test("Ausgeschaltet: nur der Link, kein Protokoll, SDK nicht im Debug-Modus", async ({ verwaltung }) => {
  const page = await verwaltung(OB1);
  await expect(page.getByRole("button", { name: "Fehlersuche einschalten" })).toBeVisible();
  await expect(leiste(page)).toHaveCount(0);
  expect(await page.evaluate(() => [window.__logLevel, window.__logLevelLite])).toEqual([undefined, undefined]);
  // Kein Mehraufwand: Die Konsole ist die des Browsers.
  expect(await page.evaluate(() => ["debug", "log", "info", "warn", "error"].every(s => /\[native code\]/.test(String(console[s]))))).toBe(true);
});

test("Einschalten, Speichern steht im Protokoll, kopieren, leeren, ausschalten", async ({ page, context, verwaltung }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await verwaltung(OB1);
  await page.getByRole("button", { name: "Fehlersuche einschalten" }).click();
  await expect(leiste(page)).toBeVisible();
  // Firestore Lite lädt erst etwas nach der Leiste (firestoreLite.js); darauf warten.
  await expect.poll(() => page.evaluate(() => [window.__logLevel, window.__logLevelLite])).toEqual(["debug", "debug"]);

  await page.getByLabel("Jahr", { exact: true }).fill("1971");
  await page.getByRole("button", { name: "Speichern" }).last().click();
  await expect(page.getByRole("button", { name: "Speichern" }).last()).toBeDisabled();

  await leiste(page).getByRole("button", { name: "Anzeigen" }).click();
  await expect(leiste(page).locator("pre")).toContainText("gespeichert artists/k/works/ob1");

  await page.evaluate(() => console.log("Mail an testperson@example.org"));
  await leiste(page).getByRole("button", { name: "Protokoll kopieren" }).click();
  await expect(leiste(page).getByText("Kopiert.")).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toMatch(/^Fehlersuche \d{4}-/);
  expect(text).toMatch(/speichern artists\/k\/works\/ob1 \{"lastChange":/);
  expect(text).toMatch(/Zeit: Bereich \/verwaltung\/werke\/ geladen/);   // die Konsole kommt mit
  expect(text).toContain("Mail an t…@example.org");
  expect(text).not.toContain("testperson@example.org");

  await leiste(page).getByRole("button", { name: "Leeren" }).click();
  await expect(leiste(page)).toContainText("0 Einträge");

  await leiste(page).getByRole("button", { name: "Ausschalten" }).click();
  await expect(page.getByRole("button", { name: "Fehlersuche einschalten" })).toBeVisible();
  await expect(leiste(page)).toHaveCount(0);
});

test("Bereinigt: E-Mail gekürzt, Tokens, Schlüssel und Signaturen ersetzt", async ({ verwaltung }) => {
  const page = await verwaltung("/verwaltung/");
  const ergebnis = await page.evaluate(async () => {
    const { bereinigen } = await import("/src/components/protokoll.js");
    return bereinigen([
      "von horst.kutscher@example.de",
      "roles/horst%40example.de",
      "Authorization: Bearer eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJl",
      "$httpHeaders=Authorization%3ABearer%20ya29.a0AfB_byC-xyz",
      "token eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2ln allein",
      "key AIzaSyA1234567890abcdefghijklmnopqrstu",
      "https://storage.googleapis.com/b/o.jpg?X-Goog-Algorithm=GOOG4&X-Goog-Credential=sa%40p.iam&X-Goog-Signature=abc123&x=1",
    ].join("\n"));
  });
  expect(ergebnis).toContain("h…@example.de");
  expect(ergebnis).not.toMatch(/horst\.kutscher|horst%40/);
  expect(ergebnis).not.toMatch(/eyJ|ya29|AIzaSy|abc123|sa%40p/);
  expect(ergebnis).toContain("X-Goog-Signature=‹…›&x=1");
});

test("Voller Ring: 2000 Einträge, die Anzeige läuft weiter; unbehandelte Fehler stehen drin", async ({ page, verwaltung }) => {
  await verwaltung("/verwaltung/", { erlaubteFehler: [/absichtlich/] });
  await page.getByRole("button", { name: "Fehlersuche einschalten" }).click();
  await leiste(page).getByRole("button", { name: "Anzeigen" }).click();
  await page.evaluate(() => { for (let i = 0; i < 2100; i++) console.debug(`zeile ${i}`); });
  await expect(leiste(page)).toContainText("2000 Einträge");
  await expect(leiste(page).locator("pre")).toContainText("zeile 2099");
  await page.evaluate(() => console.debug("danach"));
  await expect(leiste(page).locator("pre")).toContainText("danach");   // läuft auch bei vollem Ring weiter
  await page.evaluate(() => { Promise.reject(new Error("absichtlich")); });
  await expect(leiste(page).locator("pre")).toContainText("unbehandelt: Error: absichtlich");
});

test("Die Speicherleiste steht über der Fehlersuche, nicht darunter", async ({ page, verwaltung }) => {
  await page.setViewportSize({ width: 1200, height: 500 });
  await page.addInitScript(() => localStorage.setItem("fehlersuche", "1"));
  await verwaltung("/verwaltung/einstellungen/");
  const knopf = page.getByRole("button", { name: "Speichern" }).last();
  await expect(knopf).toBeInViewport();
  const [k, l] = await Promise.all([knopf.boundingBox(), leiste(page).boundingBox()]);
  expect(k.y + k.height).toBeLessThanOrEqual(l.y + 1);
});
