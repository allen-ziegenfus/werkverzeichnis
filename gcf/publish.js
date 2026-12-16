/**
 * Veröffentlichen. Die Verwaltungsseite legt artists/{a}/veroeffentlichungen/{id}
 * an (firestore.rules erlaubt das nur mit der Berechtigung `veroeffentlichen`);
 * `veroeffentlichen` startet den Cloud-Build-Trigger dieser Künstler:in
 * (cloudbuild.yaml), und `buildStatus` verfolgt den Build über das Pub/Sub-Topic
 * von Cloud Build.
 *
 * Status: angefordert → läuft → fertig | fehler. Eine Anfrage während eines
 * laufenden Builds wartet („wartet“); endet der Build, übernimmt ein neuer Build
 * alle wartenden Anfragen, denn ein Build liest, was beim Start in Firestore steht.
 * Hat sich seit dem, was der erfolgreiche Build gelesen hat, nichts geändert,
 * sind die wartenden ohne neuen Build fertig (#4).
 *
 * Nach einem Push baut der Trigger nur die Projekt-Website; ist sie fertig, legt
 * `buildStatus` für jede Website als Daten selbst eine Anfrage an (neueVersion, #443).
 *
 * Was ein Build tut, entscheidet das Register beim Start: Ist die Website dort
 * gelöscht, nimmt er sie vom Netz (websites.js, tools/pages_offline.mjs).
 */
import { getFirestore, FieldValue, Timestamp } from "firebase-admin/firestore";
import { CloudBuildClient } from "@google-cloud/cloudbuild";
import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { onMessagePublished } from "firebase-functions/v2/pubsub";
import { logger } from "firebase-functions";
import { istProjektBuild, seitenAus, substitutionenFuer } from "./seiten.js";

const PROJEKT = process.env.GCLOUD_PROJECT;
const REGION = "europe-west3";
const SERVICEKONTO = `publish-function@${PROJEKT}.iam.gserviceaccount.com`;

/**
 * Welcher Trigger die Seite welcher Künstler:in baut (seiten.js, #409; ein
 * Projekt kann mehrere Websites haben). Alle bauen den Branch des Projekts,
 * den cloudbuild-backend.yaml nach gcf/.env schreibt (#109).
 */
const SEITEN = Object.fromEntries(Object.entries(seitenAus(process.env))
  .map(([k, trigger]) => [k, { trigger, branch: process.env.BRANCH }]));

const ENDE = { SUCCESS: "fertig", FAILURE: "fehler", INTERNAL_ERROR: "fehler", TIMEOUT: "fehler",
  CANCELLED: "fehler", EXPIRED: "fehler" };

const db = () => getFirestore("werkverzeichnis");
let cloudBuild;

/**
 * Wer gerade baut: artists/{a}/intern/veroeffentlichen hält `seit` und `buildId`,
 * solange ein Veröffentlichungs-Build läuft (keine Regel passt darauf, Clients
 * sehen es nicht). Beide Handler lesen und schreiben es in Transaktionen: Zwei
 * Anfragen starten nicht beide einen Build, und eine Anfrage, die beim Ende
 * eines Builds eingeht, geht nicht verloren.
 */
const sperreVon = kuenstlerRef => kuenstlerRef.collection("intern").doc("veroeffentlichen");
// Eine Sperre, älter als das Build-Timeout, hat ihre Statusmeldung verloren; nicht auf sie warten.
const VERALTET = 30 * 60 * 1000;

/**
 * Gibt die Sperre nach einem gescheiterten Start frei. Inzwischen wartende
 * Anfragen schlagen ebenfalls fehl: Kein Build wird enden, der sie übernimmt.
 */
async function freigeben(kuenstlerRef, meldung) {
  const sperre = sperreVon(kuenstlerRef);
  await db().runTransaction(async tx => {
    await tx.get(sperre);
    const wartend = await tx.get(kuenstlerRef.collection("veroeffentlichungen").where("status", "==", "wartet"));
    for (const d of wartend.docs) tx.update(d.ref, { status: "fehler", meldung });
    tx.delete(sperre);
  });
}

/**
 * Der Build einer Künstler:in: ihr eigener Trigger (Terraform, SEITEN), sonst
 * eine Website als Daten (websites/{a}, #443/#444) mit dem Trigger der Projekt-Website (KUENSTLER)
 * und eigenen Substitutionen. null, wenn es keine gibt.
 */
async function seiteVon(kuenstlerRef) {
  const kuenstler = kuenstlerRef.id;
  if (SEITEN[kuenstler]) return SEITEN[kuenstler];
  const haupt = SEITEN[process.env.KUENSTLER];
  const daten = (await db().collection("websites").doc(kuenstler).get()).data();
  if (!haupt || !daten) return null;
  return { ...haupt, substitutionen: substitutionenFuer(kuenstler, daten, process.env) };
}

/** Startet einen Build für `anfragen` (einer Künstler:in, die die Sperre hält). */
async function starten(kuenstlerRef, anfragen) {
  const kuenstler = kuenstlerRef.id;
  const sperre = sperreVon(kuenstlerRef);
  let seite, meldung = `Kein Build für „${kuenstler}“ eingerichtet.`;
  try {
    seite = await seiteVon(kuenstlerRef);
  } catch (e) {
    logger.error(e);
    meldung = String(e.message ?? e);
  }
  if (!seite) {
    await Promise.all(anfragen.map(a => a.update({ status: "fehler", meldung })));
    await freigeben(kuenstlerRef, meldung);
    return;
  }
  cloudBuild ??= new CloudBuildClient();
  try {
    const [vorgang] = await cloudBuild.runBuildTrigger({
      name: `projects/${PROJEKT}/locations/${REGION}/triggers/${seite.trigger}`,
      source: { branchName: seite.branch, ...(seite.substitutionen && { substitutions: seite.substitutionen }) },
    });
    const build = vorgang.metadata.build;
    const stapel = db().batch();
    for (const a of anfragen) {
      stapel.update(a, { status: "läuft", buildId: build.id, logUrl: build.logUrl,
        gestartet: FieldValue.serverTimestamp(),
        ...(seite.substitutionen?._OFFLINE && { hinweis: "Website ist gelöscht und wird vom Netz genommen" }) });
    }
    stapel.update(sperre, { buildId: build.id });
    await stapel.commit();
    logger.info(`${kuenstler}: build ${build.id} for ${anfragen.length} request(s)`);
  } catch (e) {
    logger.error(e);
    const meldung = String(e.message ?? e);
    await Promise.all(anfragen.map(a => a.update({ status: "fehler", meldung })));
    await freigeben(kuenstlerRef, meldung);
  }
}

export const veroeffentlichen = onDocumentCreated({
  document: "artists/{kuenstler}/veroeffentlichungen/{id}",
  database: "werkverzeichnis",
  region: REGION,
  serviceAccount: SERVICEKONTO,
}, async ereignis => {
  const ref = ereignis.data.ref;
  const kuenstlerRef = ref.parent.parent;
  const sperre = sperreVon(kuenstlerRef);
  const meine = await db().runTransaction(async tx => {
    const seit = (await tx.get(sperre)).get("seit");
    if (seit && seit.toMillis() > Date.now() - VERALTET) {
      tx.update(ref, { status: "wartet" });
      // Das Schreiben der Sperre lässt die Transaktion eines endenden Builds diese Anfrage sehen.
      tx.update(sperre, { wartend: FieldValue.increment(1) });
      return false;
    }
    tx.set(sperre, { seit: Timestamp.now(), buildId: null });
    return true;
  });
  if (meine) await starten(kuenstlerRef, [ref]);
});

/**
 * Wann der Build die Daten gelesen hat: build_data.ts meldet es als Ergebnis
 * seines Schritts. Veröffentlichen zählt Änderungen ab diesem Zeitpunkt (#67).
 */
function lesezeit(build) {
  for (const ausgabe of build.results?.buildStepOutputs ?? []) {
    try {
      const { gelesen } = JSON.parse(Buffer.from(ausgabe, "base64").toString());
      if (gelesen) return Timestamp.fromDate(new Date(gelesen));
    } catch { /* ein anderer Schritt oder leer */ }
  }
  return null;
}

/**
 * Ob sich seit `t` etwas geändert hat, das der Build liest (catalog.ts): Werke
 * (Verlauf), Seiten (Verlauf, auch gelöschte), Werkgruppen, Bildeinträge und
 * Bildpfade, die Einstellungen der Künstler:in. Dieselben Zeitstempel wie die
 * Tafel in Veroeffentlichen.jsx, dazu pfade (#347): Dieselbe Datei an einem
 * zweiten Werk bekommt keinen neuen Bildeintrag, nur einen Pfad. Liest in der
 * Transaktion `tx`.
 */
async function geaendertSeit(tx, kuenstlerRef, t) {
  const proben = [["history", "at"], ["seitenverlauf", "at"], ["werkgruppen", "updatedAt"], ["medien", "erstellt"], ["pfade", "erstellt"]]
    .map(([c, feld]) => tx.get(kuenstlerRef.collection(c).where(feld, ">", t).limit(1)));
  const [k, ...rest] = await Promise.all([tx.get(kuenstlerRef), ...proben]);
  return (k.get("updatedAt")?.toMillis() ?? 0) > t.toMillis() || rest.some(s => !s.empty);
}

/**
 * Neuer Code für die Websites als Daten (#443): je Eintrag im Register ohne
 * eigenen Trigger eine Anfrage wie vom Knopf in der Verwaltung; `veroeffentlichen`
 * baut sie, mit Sperre und Warten. Nach jedem erfolgreichen Build der
 * Projekt-Website, auch einer Veröffentlichung: Sie kann einen gescheiterten
 * Push-Build nachholen. Einmal je Commit, denn er ist die Kennung der Anfrage; das
 * fängt auch wiederholte Nachrichten ab. Gebaut wird die Spitze des Branches, die
 * schon neuer sein kann als `commit`. Wirft nicht: Der nächste Build holt es nach.
 */
async function neueVersion(commit) {
  try {
    const alle = (await db().collection("websites").get()).docs;
    // Websites aus Terraform kennzeichnen: Die Verwaltung bietet dort kein Löschen an (WebsiteLoeschen.jsx).
    for (const e of await Promise.allSettled(alle.filter(d => Object.hasOwn(SEITEN, d.id) && d.get("projekt") !== true)
      .map(d => d.ref.update({ projekt: true })))) if (e.status === "rejected") logger.error(e.reason);
    const websites = alle.filter(d => !Object.hasOwn(SEITEN, d.id) && !d.get("geloescht"));
    const ergebnisse = await Promise.allSettled(websites.map(async ({ id }) => {
      const kuenstlerRef = db().collection("artists").doc(id);
      if (!(await kuenstlerRef.get()).exists) {
        logger.warn(`websites/${id}: keine Künstler:in artists/${id}, nicht gebaut`);
        return;
      }
      await kuenstlerRef.collection("veroeffentlichungen").doc(`code-${commit}`).create({
        von: "automatisch", notiz: "Neue Version der Website", neueVersion: true,
        angefordert: FieldValue.serverTimestamp(), status: "angefordert" });
      logger.info(`${id}: neue Version ${commit}`);
    }));
    for (const e of ergebnisse) {
      if (e.status === "rejected" && e.reason?.code !== 6) logger.error(e.reason);   // 6: ALREADY_EXISTS, schon angelegt
    }
  } catch (e) {
    logger.error(e);
  }
}

/**
 * Passt der fertige Build einer Website als Daten nicht zum Register (gelöscht, aber
 * gebaut, oder umgekehrt), noch einen anfragen: Ein Build, der lange in der
 * Warteschlange hing oder in der Konsole wiederholt wurde, kann nach einem neueren
 * enden. Wartet schon eine Anfrage, erledigt die es. Nie zweimal hintereinander,
 * damit kein Kreislauf entsteht. Wirft nicht: Die Sperre muss danach noch frei werden.
 */
async function abgleichen(build, anfragen) {
  try {
    const { _ARTIST: kennung, _OFFLINE: offline } = build.substitutions ?? {};
    if (build.status !== "SUCCESS" || !kennung || Object.hasOwn(SEITEN, kennung)) return;
    if (anfragen.some(d => d.id.startsWith("abgleich-"))) return;
    const eintrag = await db().collection("websites").doc(kennung).get();
    if (!eintrag.exists || !!eintrag.get("geloescht") === !!offline) return;
    const sammlung = db().collection("artists").doc(kennung).collection("veroeffentlichungen");
    if (!(await sammlung.where("status", "in", ["angefordert", "wartet"]).limit(1).get()).empty) return;
    logger.warn(`${kennung}: Build ${build.id} passt nicht zum Register, noch einmal`);
    await sammlung.doc(`abgleich-${build.id}`).create({ von: "automatisch", notiz: "Stand angeglichen", neueVersion: true,
      angefordert: FieldValue.serverTimestamp(), status: "angefordert" });
  } catch (e) {
    if (e.code !== 6) logger.error(e);   // 6: ALREADY_EXISTS, dieselbe Nachricht noch einmal
  }
}

export const buildStatus = onMessagePublished({
  topic: "cloud-builds",
  region: REGION,
  serviceAccount: SERVICEKONTO,
}, async ereignis => {
  const build = ereignis.data.message.json;
  const status = ENDE[build.status];
  if (!status) return;                       // wartet noch oder läuft
  const anfragen = await db().collectionGroup("veroeffentlichungen").where("buildId", "==", build.id).get();
  if (istProjektBuild(build, process.env)) await neueVersion(build.substitutions.COMMIT_SHA);
  await abgleichen(build, anfragen.docs);
  if (anfragen.empty) return;                // ein Build nach Push, keine Veröffentlichung
  const gelesen = lesezeit(build);
  const stapel = db().batch();
  for (const d of anfragen.docs) {
    stapel.update(d.ref, { status, buildStatus: build.status,
      fertig: build.finishTime ? Timestamp.fromDate(new Date(build.finishTime)) : FieldValue.serverTimestamp(),
      ...(gelesen && { gelesen }) });
  }
  await stapel.commit();

  // Die Sperre an die wartenden Anfragen übergeben oder freigeben. Nur einmal je
  // Build: Pub/Sub kann die Nachricht erneut zustellen.
  const kuenstlerRef = anfragen.docs[0].ref.parent.parent;
  const sperre = sperreVon(kuenstlerRef);
  const naechste = await db().runTransaction(async tx => {
    if ((await tx.get(sperre)).get("buildId") !== build.id) return [];
    const wartend = await tx.get(kuenstlerRef.collection("veroeffentlichungen").where("status", "==", "wartet"));
    // Erst nach den wartenden Anfragen prüfen: Wer erst ändert und dann anfragt,
    // dessen Änderung ist hier schon zu sehen. Ohne `gelesen` (ältere Builds)
    // im Zweifel neu bauen, ebenso für neuen Code: Der Build lief evtl. noch mit dem alten.
    const nichtsNeues = !wartend.empty && status === "fertig" && gelesen
      && !wartend.docs.some(d => d.get("neueVersion"))
      && !(await geaendertSeit(tx, kuenstlerRef, gelesen));
    if (wartend.empty || nichtsNeues) {
      for (const d of wartend.docs) {
        tx.update(d.ref, { status: "fertig", buildId: build.id, logUrl: build.logUrl ?? null, gelesen,
          fertig: FieldValue.serverTimestamp(), hinweis: "keine neuen Änderungen, schon mit dem vorigen Build online" });
      }
      tx.delete(sperre);
      return [];
    }
    tx.set(sperre, { seit: Timestamp.now(), buildId: null });
    return wartend.docs.map(d => d.ref);
  });
  if (naechste.length) await starten(kuenstlerRef, naechste);
});
