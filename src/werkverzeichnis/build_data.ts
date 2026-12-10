/**
 * Firestore -> Dateien für den Build (public/*.json).
 *
 *   FIRESTORE_PROJECT=... FIRESTORE_DATABASE=... ARTIST_ID=... yarn data
 *
 * Werke führen ihre Bilder als Pfade im Bucket der Originale. Die Bildfunktion
 * hat deren Webversionen schon erzeugt, ausgeliefert unter BILDER_URL, und je
 * Pfad die MD5 des Originals eingetragen (pfade/); der Build verlinkt sie nur,
 * ohne etwas herunterzuladen. Pfade, Werke und Webversionen kommen aus demselben
 * Lesezeitpunkt (#347).
 *
 *   TESTDATEN=tools/testdaten/katalog.json yarn data
 *
 * liest stattdessen einen Katalog aus einer Datei, ohne Zugangsdaten (Prüfung
 * bei jedem PR, #68).
 */
import * as fs from "fs";
import { marked } from "marked";
import { firestoreKatalog, werteVon, type Katalog, type Medium, type Werk } from "./catalog.js";
import { felderVon } from "./felder.js";
import { alsBaum } from "./baum.js";
import { alsListe, BELEGTE_KENNUNGEN, ergebnisAdresse, vergleichbar } from "./werte.js";

// AUSGABE: anderes Verzeichnis, für die Prüfung ohne Feldliste (tools/testdaten/pruefen.mjs, #322).
const PUBLIC = process.env.AUSGABE ?? "./public";

const env = process.env;

function pflicht(name: string): string {
  const v = env[name];
  if (!v) throw new Error(`${name} must be set`);
  return v;
}

const TESTDATEN = env.TESTDATEN;
const PROJEKT = TESTDATEN ? "test" : pflicht("FIRESTORE_PROJECT");
const DATENBANK = env.FIRESTORE_DATABASE ?? "werkverzeichnis";
const KUENSTLER = TESTDATEN ? "test" : pflicht("ARTIST_ID");
const BILDER_URL = env.BILDER_URL ?? "/bilder";

/**
 * Ein Bild, wie die Seiten es brauchen. `src` funktioniert immer allein; die
 * srcsets (avif, webp), Größe und Vorschau gibt es, wenn die Bildfunktion sie
 * erzeugt hat.
 */
interface Bild {
  src: string;
  /** ~400 px, für Vorschaubilder und Listen. */
  klein?: string;
  /** Die größte Version, für die Lightbox. */
  gross?: string;
  breite?: number;
  hoehe?: number;
  avif?: string;
  webp?: string;
  vorschau?: string;
  /** MIME-Typ, bei Videos. */
  video?: string;
}

const PLATZHALTER: Bild = { src: "/placeholder.png" };

function ausMedium(md5: string, m: Medium): Bild {
  const basis = `${BILDER_URL}/${KUENSTLER}/${md5}`;
  if (m.art === "video") return { src: `${basis}.${m.formate![0]}`, video: `video/${m.formate![0]}` };
  if (m.art !== "bild") return PLATZHALTER;              // nicht unterstützt, unlesbar
  const breiten = m.breiten!;
  const waehle = (ziel: number) => breiten.find(b => b >= ziel) ?? breiten.at(-1)!;
  const srcset = (format: string) => breiten.map(b => `${basis}-${b}.${format} ${b}w`).join(", ");
  return {
    src: `${basis}-${waehle(800)}.webp`, klein: `${basis}-${waehle(400)}.webp`,
    gross: `${basis}-${breiten.at(-1)}.webp`, breite: m.breite, hoehe: m.hoehe,
    avif: m.formate!.includes("avif") ? srcset("avif") : undefined, webp: srcset("webp"),
    vorschau: m.vorschau,
  };
}

function jahreAusloesen(jahr?: string): number[] {
  if (!jahr) return [];
  const jahre: number[] = [];
  for (const teil of String(jahr).split(",")) {
    const [von, bis] = teil.split("-").map(s => Number(s.trim()));
    if (!von) continue;
    if (!bis) { jahre.push(von); continue; }
    for (let j = von; j <= bis; j++) jahre.push(j);
  }
  return jahre;
}

/**
 * Der Katalog aus einer Datei, wie aus Firestore; `medien` und `pfade`
 * (Objektpfad -> MD5) als Objekte. Werke wie in Firestore, die Feldliste wie
 * dort im Künstler-Dokument.
 */
function testdaten(datei: string): Katalog {
  const d = JSON.parse(fs.readFileSync(datei, "utf8"));
  const felder = felderVon(d.kuenstler);
  const { felder: _, ...kuenstler } = d.kuenstler;
  return { ...d, kuenstler, felder, probleme: [],
    medien: new Map(Object.entries(d.medien)), pfade: new Map(Object.entries(d.pfade)),
    werke: d.werke.map((w: any): Werk => ({ slug: w.slug, werkgruppe: w.werkgruppe, InvNr: w.InvNr, Titel: w.Titel,
      images: w.images, ...(w.frueher && { frueher: w.frueher }), ...(w.ausgeblendet === true && { ausgeblendet: true }), werte: werteVon(w, felder) })) };
}

const UMLEITUNGEN_HOECHSTENS = 2000;
/** Ein Wert als Text; Listen (#410) durch Komma getrennt. */
const alsText = (v: string | string[] | undefined) => Array.isArray(v) ? v.join(", ") : v;

/** Validierung ist der Preis einer schemalosen Quelle. Laut scheitern, nie eine Lücke zeigen. */
const probleme: string[] = [];
// Was auffällt, aber den Build nicht aufhält (auch nicht mit STRICT, #182).
const hinweise: string[] = [];

/** Der Freitext „Werkgruppe“ als Art (#189), außer er wiederholt nur den Namen der Werkgruppe oder einer darüber. */
function art(text: string | undefined, pfad: { titel: string; kurztitel?: string }[]) {
  const t = text?.trim();
  const klein = (s?: string) => s?.trim().toLocaleLowerCase("de");
  return !t || pfad.flatMap(g => [g.titel, g.kurztitel]).some(n => klein(n) === klein(t)) ? undefined : t;
}

async function bauen() {
  const katalog = TESTDATEN ? testdaten(TESTDATEN) : await firestoreKatalog(PROJEKT, DATENBANK, KUENSTLER);
  probleme.push(...katalog.probleme);
  // Ausgeblendete Werke (#181) kommen nicht auf die Website.
  const ausgeblendet = katalog.werke.filter(w => w.ausgeblendet);
  const sichtbar = katalog.werke.filter(w => !w.ausgeblendet);
  // Nur öffentliche, nicht archivierte Felder kommen ins JSON der Seite (#258), in ihrer Reihenfolge.
  const oeffentlich = katalog.felder.filter(f => f.oeffentlich && !f.archiviert);

  /**
   * Ein gelistetes Bild als Bild. Hat die Bildfunktion es noch nicht verarbeitet
   * (kein Eintrag in pfade) oder fehlen die Webversionen, ist das ein
   * Datenproblem, keine Lücke zum Anzeigen.
   */
  function webBild(pfad: string, besitzer: string): Bild | null {
    const md5 = katalog.pfade.get(pfad);
    if (md5 === undefined) { probleme.push(`${besitzer}: image ${pfad} not processed yet (not in pfade)`); return null; }
    const m = katalog.medien.get(md5);
    if (!m) { probleme.push(`${besitzer}: web versions of ${pfad} not made yet`); return null; }
    if (m.art === "fehler") console.warn(`  ${besitzer}: ${pfad} unreadable: ${m.fehler}`);
    return ausMedium(md5, m);
  }

  // Gleichstand nach Slug entschieden, damit die Reihenfolge nie von der Lesereihenfolge abhängt.
  const nachSlug = (a: { slug: string }, b: { slug: string }) => a.slug.localeCompare(b.slug);
  // Jede Werkgruppe vor ihren Untergruppen (#233); in dieser Reihenfolge blättert man auch durch die Werke.
  // Ein Kreis hält das Veröffentlichen nicht auf: Es fehlt nichts, die Gruppe steht nur oben.
  const gruppen = alsBaum(katalog.werkgruppen.map(g => ({ ...g, id: g.slug })),
    (id: string, grund: string) => hinweise.push(`Werkgruppe ${id}: ${grund}, sie steht oben`));
  const vorschaubild = (b: Bild) => b.video ? "/placeholder.png" : b.klein ?? b.src;

  const werkgruppen: any[] = [];
  const eintraegeJe = new Map<string, any[]>();   // die eigenen Werke je Werkgruppe
  const suchMetadaten = {
    MinYear: Number.MAX_VALUE, MaxYear: Number.MIN_VALUE,
    Werkgruppen: [] as any[], InvNrs: [] as string[],
    // Verlinkte Werte (#410): vergleichbare Form → Text, wie er am häufigsten geschrieben ist.
    // Ohne Prototyp: Ein Wert wie „__proto__“ ist sonst kein eigener Schlüssel.
    Links: Object.create(null) as Record<string, string>,
  };

  for (const gruppe of gruppen) {
    const werke = sichtbar.filter(w => w.werkgruppe === gruppe.slug);
    if (!werke.length && !gruppe.untere.length && ausgeblendet.some(w => w.werkgruppe === gruppe.slug)) {
      hinweise.push(`Werkgruppe ${gruppe.slug}: alle Werke ausgeblendet, sie steht leer da`);
    }
    const eintraege: any[] = [];
    const pfad = gruppen.filter(g => gruppe.pfad.includes(g.slug));   // sie selbst und die Gruppen darüber

    for (const werk of werke) {
      // Die eigenen Bildpfade des Werks, in Reihenfolge; das erste ist das Vorschaubild.
      const bilder = (werk.images ?? []).map(p => webBild(p, werk.slug)).filter((b): b is Bild => b !== null);
      if (!bilder.length) bilder.push(PLATZHALTER);

      const werte = Object.fromEntries(oeffentlich.filter(f => f.schluessel in werk.werte)
        .map(f => [f.schluessel, werk.werte[f.schluessel]]));
      const jahr = Number(alsText(werte.Jahr));
      if (jahr) {
        suchMetadaten.MinYear = Math.min(suchMetadaten.MinYear, jahr);
        suchMetadaten.MaxYear = Math.max(suchMetadaten.MaxYear, jahr);
      }

      eintraege.push({
        InvNr: werk.InvNr,
        InventoryNumber: werk.InvNr.replaceAll(/[^0-9]/g, ""),
        Slug: werk.slug,
        WerkgruppeSlug: gruppe.slug,
        Titel: werk.Titel,
        // Einzeln für Suche und Beschreibung der Seite (Jahr, Beschreibung).
        ...werte,
        // Der Name der Werkgruppe, zu der das Werk gehört (#189). Der alte Freitext
        // „Werkgruppe“ ist oft eine Gattung (Luminogramm, Polaroid …); er steht als
        // „Art“ da, wenn er nicht nur den Namen wiederholt.
        Werkgruppe: gruppe.titel,
        Art: art(alsText(werte.Werkgruppe), pfad),
        // Was die Werkseite unter Eigenschaften zeigt, mit Namen aus der Feldliste.
        Eigenschaften: oeffentlich
          // Feld: der Schlüssel, für das Bearbeiten auf der Seite (#337); „Art“ ist abgeleitet, ohne.
          .map(f => f.schluessel === "Werkgruppe"
            ? { Name: f.name, Wert: art(alsText(werte.Werkgruppe), pfad), _f: f.schluessel }
            // Listenfelder (#410) als Text, ohne Bearbeiten auf der Seite.
            : Array.isArray(werte[f.schluessel]) ? { Name: f.name, Wert: (werte[f.schluessel] as string[]).join(", "), _f: f.schluessel }
            : { Name: f.name, Wert: werte[f.schluessel], Feld: f.schluessel, _f: f.schluessel })
          .filter(e => e.Wert !== undefined),
        Bilder: bilder,
        Thumbnail: vorschaubild(bilder[0]),
      });
    }

    eintraege.sort((a, b) =>
      Number(a.InventoryNumber) - Number(b.InventoryNumber) || a.Slug.localeCompare(b.Slug));
    suchMetadaten.InvNrs.push(...eintraege.map(e => e.InvNr));

    eintraegeJe.set(gruppe.slug, eintraege);
  }

  // --- Verlinkte Werte (#410) ---------------------------------------------------
  // Felder mit „als Link“: Ein Wert, den mindestens zwei sichtbare Werke haben
  // (gleich bis auf Schreibweise, werte.js), wird auf der Werkseite ein Link auf
  // die Ergebnisseite. Solche Felder lassen sich auf der Seite nicht bearbeiten.
  const linkFelder = new Set(oeffentlich.filter(f => f.link).map(f => f.schluessel));
  const alleEintraege = [...eintraegeJe.values()].flat();
  const vorkommen = new Map<string, { werke: Set<string>, texte: Map<string, number> }>();
  // Je Werk die vergleichbaren Werte, getrennt von seinen Feldern (ein Feld könnte „Werte“ heißen).
  const werteJe = new Map<string, string[]>();
  for (const e of alleEintraege) {
    const eigene: string[] = [];
    werteJe.set(e.Slug, eigene);
    for (const f of linkFelder) for (const text of alsListe(e[f === "Werkgruppe" ? "Art" : f])) {
      const k = vergleichbar(text);
      const v = vorkommen.get(k) ?? { werke: new Set(), texte: new Map() };
      v.werke.add(e.Slug); v.texte.set(text, (v.texte.get(text) ?? 0) + 1);
      vorkommen.set(k, v);
      if (!eigene.includes(k)) eigene.push(k);
    }
  }
  // Nur Werte mehrerer Werke: Die anderen werden nie ein Link, und die Suchdaten bleiben klein.
  for (const [k, v] of vorkommen) if (v.werke.size < 2) vorkommen.delete(k);
  for (const eigene of werteJe.values()) eigene.splice(0, eigene.length, ...eigene.filter(k => vorkommen.has(k)));
  for (const [k, v] of vorkommen) {
    suchMetadaten.Links[k] = [...v.texte].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "de"))[0][0];
  }
  for (const e of alleEintraege) {
    for (const eig of e.Eigenschaften) {
      if (linkFelder.has(eig._f)) {
        delete eig.Feld;
        eig.Links = alsListe(eig._f === "Werkgruppe" ? e.Art : e[eig._f]).map(text => {
          return vorkommen.has(vergleichbar(text)) ? { Text: text, Href: ergebnisAdresse(suchMetadaten.Links[vergleichbar(text)]) } : { Text: text };
        });
      }
      delete eig._f;
    }
  }
  const belegt = BELEGTE_KENNUNGEN.filter(s => gruppen.some(g => g.slug === s));
  for (const s of belegt) probleme.push(`Werkgruppe ${s}: diese Kennung hat schon eine Seite der Website`);

  for (const gruppe of gruppen) {
    const eintraege = eintraegeJe.get(gruppe.slug)!;
    // Sie selbst und alles darunter, in der Reihenfolge des Baums (#233).
    const mitUnteren = gruppen.filter(g => g.pfad.includes(gruppe.slug)).map(g => g.slug);
    const alle = mitUnteren.flatMap(s => eintraegeJe.get(s)!);

    // Ohne Titelbild das erste Bild der Werkgruppe oder ihrer Untergruppen, sonst der Platzhalter (#182):
    // Titelbilder lädt die Seite Werkgruppen hoch (#380); ältere stammen aus dem Import.
    const erstesBild = alle.map(e => e.Bilder[0]).find(b => b !== PLATZHALTER && !b.video);
    // Ein Titelbild aus einem ausgeblendeten Werk zeigt die Website nicht.
    const coverAusgeblendet = !!gruppe.cover && ausgeblendet.some(w => w.images?.includes(gruppe.cover!));
    if (coverAusgeblendet) hinweise.push(`Werkgruppe ${gruppe.slug}: Titelbild gehört zu einem ausgeblendeten Werk, nehme ${erstesBild ? "das erste Werk" : "den Platzhalter"}`);
    else if (!gruppe.cover) hinweise.push(`Werkgruppe ${gruppe.slug}: kein Titelbild, ${erstesBild ? "nehme das erste Werk" : "Platzhalter"}`);
    const titelbild = gruppe.cover && !coverAusgeblendet ? webBild(gruppe.cover, gruppe.slug) ?? PLATZHALTER : erstesBild ?? PLATZHALTER;

    werkgruppen.push({
      Titel: gruppe.titel,
      Slug: gruppe.slug,
      Thumbnail: vorschaubild(titelbild),
      Titelbild: titelbild,
      // Mit den Werken der Untergruppen; Records sind nur die eigenen.
      Count: alle.length,
      Ebene: gruppe.ebene,
      // Von oben bis zu ihr selbst, für die Brotkrumen.
      Pfad: gruppe.pfad.map((s: string) => ({ Slug: s, Titel: gruppen.find(g => g.slug === s)!.titel })),
      Untergruppen: gruppe.untere,
      Records: eintraege,
      Reihenfolge: gruppe.reihenfolge,
      Kurztitel: gruppe.kurztitel,
    });
    suchMetadaten.Werkgruppen.push({
      WerkgruppenSlug: gruppe.slug, WerkgruppenTitel: gruppe.name,
      // Der Filter der Suche schließt die Untergruppen ein.
      MitUntergruppen: mitUnteren,
    });
    console.log(`  ${gruppe.slug.padEnd(22)} ${eintraege.length} works`);
  }

  const verwaist = sichtbar.filter(w => !gruppen.some(g => g.slug === w.werkgruppe));
  if (verwaist.length) probleme.push(`${verwaist.length} work(s) in no Werkgruppe`);

  // Links in Seitentexten auf ausgeblendete Werke führen ins Leere.
  for (const s of katalog.seiten) {
    for (const w of ausgeblendet) {
      if (new RegExp(`/${w.werkgruppe}/${w.slug.replace(/[.]/g, "\\.")}(?=[/)#?"'\\s]|$)`).test(s.text)) {
        hinweise.push(`Seite ${s.slug}: Link auf das ausgeblendete Werk ${w.slug}`);
      }
    }
  }

  const seiten = [...katalog.seiten]
    .sort((a, b) => a.reihenfolge - b.reihenfolge || nachSlug(a, b))
    .map(s => ({
      Name: s.titel, Slug: s.slug, Html: marked.parse(s.text),
      Reihenfolge: s.reihenfolge, Kategorie: s.kategorie,
    }));

  const anzahlWerke = werkgruppen.reduce((n, w) => n + w.Records.length, 0);
  console.log(`\n${werkgruppen.length} Werkgruppen, ${anzahlWerke} works, ${seiten.length} pages`);

  // Verschobene Werke (#413): alte Adresse → neue, für Cloudflare Pages, mit und
  // ohne Schrägstrich am Ende. Pages liest höchstens 2000 Zeilen.
  // Nur Kennungen vorhandener Werkgruppen: Was sonst in frueher stünde (die Regeln
  // prüfen die Einträge nicht), käme ungeprüft in die Datei.
  const kennungen = new Set(gruppen.map(g => g.slug));
  for (const w of sichtbar) for (const alt of w.frueher ?? []) {
    if (!kennungen.has(alt)) hinweise.push(`Werk ${w.slug}: frühere Werkgruppe „${String(alt).slice(0, 60)}“ gibt es nicht, keine Weiterleitung`);
  }
  const umleitungen = sichtbar.flatMap(w => (w.frueher ?? [])
    .filter(alt => alt !== w.werkgruppe && kennungen.has(alt))
    .flatMap(alt => [`/${alt}/${w.slug}/ /${w.werkgruppe}/${w.slug}/ 301`, `/${alt}/${w.slug} /${w.werkgruppe}/${w.slug}/ 301`]));
  if (umleitungen.length > UMLEITUNGEN_HOECHSTENS) {
    // Welche wegfallen, hängt von der Reihenfolge der Werke ab.
    hinweise.push(`${umleitungen.length / 2} alte Adressen verschobener Werke, nur ${UMLEITUNGEN_HOECHSTENS / 2} leiten weiter (Grenze von Cloudflare Pages)`);
  }
  if (hinweise.length) {
    console.log(`\n${hinweise.length} Hinweis(e):`);
    for (const h of hinweise.slice(0, 40)) console.log(`  · ${h}`);
  }
  if (probleme.length) {
    console.error(`\n${probleme.length} problem(s) in the data:`);
    for (const p of probleme.slice(0, 40)) console.error(`  ! ${p}`);
    if (env.STRICT === "1") process.exit(1);
  }

  const suchDaten = werkgruppen.flatMap(w => w.Records.map((e: any) => ({
    InvNr: e.InvNr, Beschreibung: alsText(e.Beschreibung), Jahr: alsText(e.Jahr),
    Jahre: jahreAusloesen(e.Jahr), Slug: e.Slug, Titel: e.Titel,
    Werkgruppe: e.Werkgruppe, WerkgruppeSlug: e.WerkgruppeSlug, Thumbnail: e.Thumbnail,
    // Verlinkte Werte, vergleichbar (#410), für die Ergebnisseite.
    ...(werteJe.get(e.Slug)!.length && { Werte: werteJe.get(e.Slug) }),
  })));

  fs.writeFileSync(`${PUBLIC}/site.json`, JSON.stringify(katalog.kuenstler));
  fs.writeFileSync(`${PUBLIC}/werkgruppen.json`, JSON.stringify(werkgruppen));
  fs.writeFileSync(`${PUBLIC}/searchData.json`, JSON.stringify(suchDaten));
  // Ohne ein einziges Jahr bleiben sonst MAX_VALUE/MIN_VALUE stehen (#185).
  if (suchMetadaten.MinYear > suchMetadaten.MaxYear) Object.assign(suchMetadaten, { MinYear: null, MaxYear: null });
  fs.writeFileSync(`${PUBLIC}/searchMetadata.json`, JSON.stringify(suchMetadaten));
  fs.writeFileSync(`${PUBLIC}/pages.json`, JSON.stringify(seiten));
  fs.writeFileSync(`${PUBLIC}/_redirects`, umleitungen.slice(0, UMLEITUNGEN_HOECHSTENS).map(z => z + "\n").join(""));
  fs.writeFileSync(`${PUBLIC}/robots.txt`,
    `User-agent: *\nAllow: /\n\nSitemap: ${env.SITE}/sitemap-index.xml\n`);

  // In Cloud Build: der Lesezeitpunkt als Ergebnis des Schritts
  // (results.buildStepOutputs); buildStatus trägt ihn in die Veröffentlichung ein.
  if (env.BUILDER_OUTPUT && katalog.gelesen) {
    fs.writeFileSync(`${env.BUILDER_OUTPUT}/output`, JSON.stringify({ gelesen: katalog.gelesen }));
  }
}

await bauen();
