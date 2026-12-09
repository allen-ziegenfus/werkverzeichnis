import { QueryClient, useQuery } from "@tanstack/react-query";
import { collection, getCountFromServer, getDoc, getDocs, orderBy, query, where } from "firebase/firestore";
import { kuenstler } from "./firebaseClient.js";
import { zeit } from "./messen.js";
import { alsBaum } from "../werkverzeichnis/baum.js";

/**
 * Die Daten der Verwaltung, über die Bereiche hinweg behalten (#122): Wer
 * zwischen Werken und Werkgruppen wechselt, sieht sofort, was schon geladen
 * war; neu geladen wird im Hintergrund, wenn es älter als `staleTime` ist.
 * Nach dem Speichern aktualisiert der Bereich den Cache selbst
 * (`setQueryData`) oder lässt neu laden (`invalidateQueries`).
 */
export const client = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 30 * 60_000,
      // Was die Regeln ablehnen, wird beim zweiten Versuch nicht besser.
      retry: (n, e) => e?.code !== "permission-denied" && n < 2,
    },
  },
});

// Jede Abfrage mit ihrer Dauer in die Konsole (#141), auch die im Hintergrund.
// Bis sie fertig ist (idle) zählt auch die Zeit, in der sie offline wartet (paused).
const gestartet = new Map();
client.getQueryCache().subscribe(({ type, query: q }) => {
  if (type === "removed") { gestartet.delete(q.queryHash); return; }
  if (type !== "updated") return;
  const { fetchStatus, status } = q.state;
  if (fetchStatus === "fetching" && !gestartet.has(q.queryHash)) gestartet.set(q.queryHash, performance.now());
  else if (fetchStatus === "idle" && gestartet.has(q.queryHash)) {
    zeit(`Abfrage ${JSON.stringify(q.queryKey)}${status === "error" ? " gescheitert" : ""}`, gestartet.get(q.queryHash));
    gestartet.delete(q.queryHash);
  }
});

export const SCHLUESSEL = {
  kuenstler: ["kuenstler"],
  werkgruppen: ["werkgruppen"],
  werke: gruppe => ["werke", gruppe],
  seiten: ["seiten"],
};

const liste = s => s.docs.map(d => ({ id: d.id, ...d.data() }));
const nachInvNr = (a, b) => Number(a.data.InvNr.replace(/\D/g, "")) - Number(b.data.InvNr.replace(/\D/g, ""));

/** Das Dokument der Künstler:in (Einstellungen, Rollen) als Objekt. */
export const useKuenstler = () => useQuery({
  queryKey: SCHLUESSEL.kuenstler,
  queryFn: async () => (await getDoc(kuenstler)).data() ?? {},
});

/** Die Werkgruppen in der Reihenfolge des Baums (#233), mit ebene, pfad, untere und name (baum.js). */
export const useWerkgruppen = () => useQuery({
  queryKey: SCHLUESSEL.werkgruppen,
  queryFn: async () => alsBaum(liste(await getDocs(collection(kuenstler, "werkgruppen")))),
});

/** Zahl der Werke je Werkgruppe (#282), ausgeblendete eingeschlossen: { Kennung: Zahl }. */
export const useAnzahlJeGruppe = gruppen => useQuery({
  // Unter „werke“: Wer alle Werke neu laden lässt (Import), lädt auch die Zahlen neu.
  queryKey: ["werke", "anzahlJeGruppe", ...(gruppen ?? []).map(g => g.id)],
  enabled: !!gruppen,
  queryFn: async () => Object.fromEntries(await Promise.all(gruppen.map(async g =>
    [g.id, (await getCountFromServer(query(collection(kuenstler, "works"), where("werkgruppe", "==", g.id)))).data().count]))),
});

/** Die Werke einer Werkgruppe als { id, data }, nach Inv. Nr. */
export const useWerke = gruppe => useQuery({
  queryKey: SCHLUESSEL.werke(gruppe),
  queryFn: async () => (await getDocs(query(collection(kuenstler, "works"), where("werkgruppe", "==", gruppe))))
    .docs.map(d => ({ id: d.id, data: d.data() })).sort(nachInvNr),
  enabled: !!gruppe,
});

/**
 * Je Feld, an wie vielen Werken es steht (#326), ausgeblendete mitgezählt:
 * { Schlüssel: Anzahl }. Eine Zählabfrage je Feld. `orderBy` übergeht Werke
 * ohne das Feld und zählt jeden Typ, auch leere Texte und null; die löscht der
 * WerkEditor ohnehin. Lieber zu viel als zu wenig: Ein Feld mit Werten soll
 * sich nicht entfernen lassen (Einstellungen). Nicht `!= ""`: In Firestore
 * Enterprise trifft das auch Werke ohne das Feld (#343).
 */
export const werteZaehlen = async schluessel => Object.fromEntries(await Promise.all(schluessel.map(async s =>
  [s, (await getCountFromServer(query(collection(kuenstler, "works"), orderBy(s)))).data().count])));

export const useWerteJeFeld = schluessel => useQuery({
  queryKey: ["werteJeFeld", ...[...schluessel].sort()],
  queryFn: () => werteZaehlen(schluessel),
  enabled: schluessel.length > 0,
  // Bis zu 100 Abfragen; nicht bei jedem Fensterwechsel, Speichern zählt ohnehin neu.
  refetchOnWindowFocus: false,
});

/**
 * Die Werte eines Listenfelds (#410) über alle Werke, als Vorschläge: nach
 * Häufigkeit, dann Alphabet. Eine Abfrage über die Werke mit dem Feld, erst
 * wenn jemand das Feld benutzt (`aktiv`), und dann für die ganze Sitzung:
 * Was hier gespeichert wird, nimmt listenWerteMerken auf.
 */
export const useListenWerte = (schluessel, aktiv) => useQuery({
  queryKey: ["listenWerte", schluessel],
  enabled: !!schluessel && aktiv,
  staleTime: Infinity,
  refetchOnWindowFocus: false,
  queryFn: async () => {
    const zahl = new Map();
    for (const d of (await getDocs(query(collection(kuenstler, "works"), orderBy(schluessel)))).docs) {
      const v = d.get(schluessel);
      for (const w of Array.isArray(v) ? v : typeof v === "string" ? [v] : []) {
        if (typeof w === "string" && w.trim()) zahl.set(w.trim(), (zahl.get(w.trim()) ?? 0) + 1);
      }
    }
    return [...zahl].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "de")).map(([w]) => w);
  },
});

/** Gespeicherte Werte eines Listenfelds in die Vorschläge, ohne neu zu lesen. */
export function listenWerteMerken(schluessel, werte) {
  client.setQueryData(["listenWerte", schluessel], alt => alt &&
    [...alt, ...werte.filter(w => !alt.includes(w))]);
}

/**
 * Für Direktlinks (?werk=, ?seite=): findet `finden` in einer Liste aus dem
 * Cache nichts, kann das Ziel neu sein. Dann einmal neu laden, erst danach aufgeben.
 */
export function zielSuchen(ziel, abfrage, finden, oeffnen) {
  if (!ziel.current || !abfrage.data || abfrage.isFetching) return;
  const treffer = finden(abfrage.data);
  if (treffer) { ziel.current = null; oeffnen(treffer); return; }
  if (abfrage.isFetchedAfterMount) ziel.current = null;
  else abfrage.refetch();
}

/**
 * Was die Website gerade zeigt (#248), aus ihrer searchData.json: Map
 * Werk-ID → { gruppe, bild } (bild null ohne Bild); die Gruppe ist die
 * veröffentlichte, sie kann von der in Firestore abweichen. Fehlt die Datei,
 * ist das Ergebnis eine leere Map; die Verwaltung geht auch ohne. Nach jedem
 * fertigen Veröffentlichen liest Stand (Veroeffentlichen.jsx) sie neu.
 */
export const useVeroeffentlicht = () => useQuery({
  queryKey: ["veroeffentlicht"],
  queryFn: async () => {
    const antwort = await fetch("/searchData.json", { cache: "no-cache" });
    if (!antwort.ok) return new Map();
    return new Map((await antwort.json()).map(e => [e.Slug, {
      gruppe: e.WerkgruppeSlug,
      bild: e.Thumbnail && e.Thumbnail !== "/placeholder.png" ? e.Thumbnail : null,
    }]));
  },
  staleTime: 5 * 60_000,
  retry: false,
});
