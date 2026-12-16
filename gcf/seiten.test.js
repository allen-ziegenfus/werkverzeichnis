// node --test gcf/   (reine Funktionen aus seiten.js)
import { test } from "node:test";
import assert from "node:assert/strict";
import { istProjektBuild, neueWebsite, pruefeAenderung, substitutionenFuer } from "./seiten.js";

const env = { KUENSTLER: "kutscher", BRANCH: "main" };
const push = { status: "SUCCESS", substitutions: { _ARTIST: "kutscher", BRANCH_NAME: "main",
  TRIGGER_NAME: "werkverzeichnis-main", COMMIT_SHA: "abc" } };
const mit = (s, o = {}) => ({ ...push, ...o, substitutions: { ...push.substitutions, ...s } });

test("Nur der fertige Build der Projekt-Website löst die anderen aus (#443)", () => {
  assert.equal(istProjektBuild(push, env), true);
  assert.equal(istProjektBuild(mit({}, { status: "FAILURE" }), env), false);
  assert.equal(istProjektBuild(mit({ _ARTIST: "allenz", _PAGES_BRANCH: "allenz" }), env), false, "sonst eine Schleife");
  assert.equal(istProjektBuild(mit({ TRIGGER_NAME: "werkverzeichnis-backend-main" }), env), false);
  assert.equal(istProjektBuild(mit({ BRANCH_NAME: "pr" }), env), false);
  assert.equal(istProjektBuild(mit({ COMMIT_SHA: undefined }), env), false);
  assert.equal(istProjektBuild({ status: "SUCCESS" }, env), false);
  assert.equal(istProjektBuild(push, { ...env, SEITEN: '{"kutscher":"eigener"}' }), false);
});

test("Substitutionen einer Website als Daten: streng geprüft (#444)", () => {
  const adresse = "https://allenz.example.org";
  assert.deepEqual(substitutionenFuer("allenz", { adresse }, env), { _ARTIST: "allenz", _SITE: adresse, _PAGES_BRANCH: "allenz" });
  for (const k of ["main", "alt", "Allenz", "a".repeat(29), "a'b", "pr-12", "a-"]) assert.throws(() => substitutionenFuer(k, { adresse }, env), k);
  for (const a of [undefined, "http://a.b", "https://a.b/x", "https://a.b'", "https://$(id).b"]) assert.throws(() => substitutionenFuer("allenz", { adresse: a }, env));
});

test("Neue Website: Adresse neben der Projekt-Website, Angaben geprüft (#443)", () => {
  const basis = "https://kutscher.example.org", gut = { kennung: "erika-b", name: " Erika Beispiel ", admin: " E@Example.org " };
  const { adresse, kuenstler } = neueWebsite(gut, basis, env);
  assert.equal(adresse, "https://erika-b.example.org");
  assert.deepEqual(kuenstler, { titel: "Erika Beispiel", websiteTitel: "Werkverzeichnis von Erika Beispiel",
    titelZeile1: "Werkverzeichnis von", titelZeile2: "Erika Beispiel", copyright: "Erika Beispiel", roles: { "e@example.org": "admin" } });
  assert.deepEqual(neueWebsite({ ...gut, admin: "" }, basis, env).kuenstler.roles, {});
  for (const [anders, meldung] of [[{ kennung: "kutscher" }, /gibt es schon/], [{ kennung: "main" }, /reserviert/], [{ kennung: "pr-1" }, /reserviert/],
    [{ kennung: "Ö" }, /Kennung/], [{ kennung: undefined }, /Kennung/], [{ name: "  " }, /Name/], [{ admin: "keine" }, /E-Mail/]]) {
    assert.throws(() => neueWebsite({ ...gut, ...anders }, basis, env), meldung);
  }
  assert.throws(() => neueWebsite(gut, "https://main.example.org", env), /beginnt nicht/);
  assert.throws(() => neueWebsite(gut, undefined, env), /beginnt nicht/);
});

test("Löschen und wiederherstellen: nur Websites als Daten, nur im passenden Zustand (#443)", () => {
  const da = { adresse: "https://erika.example.org" }, weg = { ...da, geloescht: new Date() };
  pruefeAenderung({ kennung: "erika", art: "loeschen" }, da, env);
  pruefeAenderung({ kennung: "erika", art: "wiederherstellen" }, weg, env);
  for (const [anfrage, daten, meldung] of [
    [{ kennung: "kutscher", art: "loeschen" }, da, /Einrichtung/], [{ kennung: "erika", art: "loeschen" }, undefined, /gibt es nicht/],
    [{ kennung: "erika", art: "loeschen" }, weg, /schon gelöscht/], [{ kennung: "erika", art: "wiederherstellen" }, da, /nicht gelöscht/],
    [{ kennung: "erika", art: "weg" }, da, /Unbekannte/]]) assert.throws(() => pruefeAenderung(anfrage, daten, env), meldung);
  assert.equal(substitutionenFuer("erika", weg, env)._OFFLINE, "1");
  assert.ok(!("_OFFLINE" in substitutionenFuer("erika", da, env)));
});
