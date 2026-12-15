# Regeln des Werkverzeichnisses

Ein statisches Werkverzeichnis (Astro) mit einer Verwaltung für angemeldete
Bearbeiter:innen. Die Daten liegen in Firestore; Veröffentlichen baut die Seite
in Cloud Build neu und deployt sie zu Cloudflare Pages.

## Rechte

- `firestore.rules` setzt alle Rechte durch. Die Oberfläche (`darf()` aus
  `src/werkverzeichnis/permissions.js`) blendet nur aus, was man ohnehin nicht
  dürfte. Eine fehlende Prüfung in der Oberfläche ist kein Sicherheitsfehler,
  eine fehlende Prüfung in den Regeln schon.
- Die Rollentabelle steht doppelt: in `permissions.js` und oben in
  `firestore.rules`. Beide müssen übereinstimmen; `tools/rules_test.mjs` prüft
  jede Rolle gegen die Regeln. Eine Änderung an einer Stelle ohne die andere ist
  ein Fehler.

## Schreibvorgänge

- Werkgruppen, Seiten und das Künstler:in-Dokument (`artists/{a}`) setzen bei
  jedem Schreiben `updatedAt: serverTimestamp()`. Die Regeln verlangen es, und
  Veröffentlichen zählt daran die offenen Änderungen.
- Ein Werk wird nur in einer Transaktion geändert, die zugleich einen
  Verlaufseintrag (`history`) schreibt und `lastChange` setzt.
- Ebenso Seiten: Anlegen, Speichern und Löschen schreiben in derselben
  Transaktion einen Eintrag in `seitenverlauf` mit der ganzen Fassung davor und
  danach; beim Löschen mit der Kennung `geloescht-<lastChange>`. Veröffentlichen
  zählt geänderte Seiten an diesen Einträgen, nicht an `updatedAt`.
- Einstellungen und Rollen sind getrennte Berechtigungen; ein Schreibvorgang auf
  `artists/{a}` soll nur die Felder ändern, die zu seiner Seite gehören
  (`updateDoc`, nicht das ganze Dokument überschreiben).

## Reihenfolge beim Ausrollen

- Nach dem Merge deployt `cloudbuild-backend.yaml` Regeln und Funktionen,
  gleichzeitig mit dem Bau der Seite, in beliebiger Reihenfolge; kein Deploy
  von Hand vorher. Ein PR, der `firestore.rules` und Code zugleich ändert, muss
  darum mit alten und neuen Regeln gehen: neue Pflichten (z. B. ein
  Verlaufseintrag) verlangen die Regeln erst in einem späteren Merge nach
  `main`, wenn der Code, der sie erfüllt, live ist. Neue Schreibvorgänge kommen
  mit ihrer Erlaubnis; bis die Regeln live sind (wenige Minuten), kann neuer
  Code abgelehnt werden. Das sagt der PR.

## Website und Verwaltung

- Besucher, die nie angemeldet waren, dürfen kein Firebase laden. Alles für
  Angemeldete (Werkzeugleiste, Anmelden) wird mit `import()` nachgeladen; ein
  statischer Import von Firebase in `Layout.astro` oder in Komponenten der
  öffentlichen Seiten ist ein Fehler.
- Jede Website gehört zu genau einer Künstler:in (`KUENSTLER` in
  `firebaseClient.js`). Neue legen nur Super-Admins an, über
  eine Anfrage in `neueWebsites`, die `gcf/websites.js` prüft und ausführt (#443);
  der Browser schreibt nie selbst ein neues `artists/{id}`.
- Die Verwaltung (`src/pages/verwaltung/`, `VerwaltungLayout.astro`) ist immer
  hell; die öffentliche Website hat einen dunklen Modus (`dark:`-Klassen).

## Sprache

- Texte der Oberfläche, Bezeichner, Kommentare, Commits und PRs sind deutsch.
  Englische Bezeichner nur, wo eine Bibliothek sie vorgibt.
- Schreibe deine Review-Kommentare, Zusammenfassungen und Vorschläge bitte auf
  Deutsch.
