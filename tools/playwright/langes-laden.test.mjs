/**
 * Langes Laden (#141): Nach 5 s sagt der Platzhalter „Dauert länger als
 * gewohnt…“ und bietet Neuladen an. Die Konsole zeigt, was wie lange dauerte.
 */
import { test, expect } from "./vorlage.mjs";

function zeiten(page) {
  const z = [];
  page.on("console", m => m.text().startsWith("Zeit: ") && z.push(m.text()));
  return z;
}

test("Hängt die Rollenprüfung: nach 5 s Hinweis und „Erneut versuchen“ lädt neu", async ({ page, verwaltung }) => {
  let geladen = 0;
  page.on("load", () => geladen++);
  await verwaltung("/verwaltung/werkgruppen/", { schalter: { __kuenstlerVerzoegern: 60_000 } });
  await expect(page.getByRole("status")).toBeVisible();
  await page.waitForTimeout(3000);
  await expect(page.getByText("Dauert länger als gewohnt")).toHaveCount(0);
  await expect(page.getByText("Dauert länger als gewohnt")).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: "Erneut versuchen" }).click();
  await expect.poll(() => geladen).toBe(2);
  await expect(page.getByText("Dauert länger als gewohnt")).toHaveCount(0);
});

// Ohne Prüfung auf „kein Hinweis“: Auf einem ausgelasteten Rechner dauert auch normales Laden im Dev-Server mal über 5 s.
test("Normales Laden: Zeiten in der Konsole", async ({ page, verwaltung }) => {
  const z = zeiten(page);
  await verwaltung("/verwaltung/werkgruppen/");
  await expect(page.getByRole("row", { name: /Objekte/ })).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => z.join("\n")).toMatch(/Abfrage \["werkgruppen"\] \d+ ms/);
  const text = z.join("\n");
  expect(text).toMatch(/Zeit: Anmeldung bekannt \(angemeldet\) \d+ ms \(seit Seitenstart \d+\.\d s\)/);
  expect(text).toMatch(/Zeit: Rollenprüfung \d+ ms/);
  expect(text).toMatch(/Zeit: Bereich \/verwaltung\/werkgruppen\/ geladen \d+ ms/);
});
