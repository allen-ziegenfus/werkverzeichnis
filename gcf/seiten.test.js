// node --test gcf/   (reine Funktionen aus seiten.js)
import { test } from "node:test";
import assert from "node:assert/strict";
import { istProjektBuild, substitutionenFuer } from "./seiten.js";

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
  for (const k of ["main", "alt", "Allenz", "a".repeat(29), "a'b"]) assert.throws(() => substitutionenFuer(k, { adresse }, env), k);
  for (const a of [undefined, "http://a.b", "https://a.b/x", "https://a.b'", "https://$(id).b"]) assert.throws(() => substitutionenFuer("allenz", { adresse: a }, env));
});
