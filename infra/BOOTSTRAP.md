# Werkverzeichnis: Infrastruktur einrichten

Alles, was eine Seite in Google Cloud und Cloudflare braucht, ist Terraform in
`infra/`, ausgeführt von Infrastructure Manager (das den State hält):

- `infra/gcp`: das Google-Cloud-Projekt einer Seite (Firestore, Bucket der
  Originale, Servicekonten und Rollen, Secrets, Cloud-Build-Trigger)
- `infra/cloudflare`: ihr Pages-Projekt und ihr R2-Bucket
- `infra/sites/<seite>/`: die Eingaben der Seite (`gcp.tfvars`, `cloudflare.tfvars`)
  und einmalige Importe dessen, was es vor Terraform schon gab

Ein **Infra-Projekt** hält die Deployments, das Terraform-Servicekonto und das
Cloudflare-Token für Terraform; jede Seite hat ihr eigenes Projekt. Diese Anleitung
erledigt die wenigen Schritte, die Terraform nicht kann. In der Cloud Shell öffnen:

[![In Cloud Shell öffnen](https://www.gstatic.com/cloudssh/images/open-btn.svg)](https://shell.cloud.google.com/cloudshell/editor?cloudshell_git_repo=https://github.com/allen-ziegenfus/werkverzeichnis&cloudshell_git_branch=main&cloudshell_tutorial=infra/BOOTSTRAP.md)

## 1. Das Cloudflare-Token für Terraform

Cloudflare-Dashboard → My Profile → API Tokens → Create Token → Custom token:

- Account · Cloudflare Pages · Edit
- Account · Workers R2 Storage · Edit
- Account resources: das Konto, in dem die Seiten liegen

Den Wert bereithalten; Schritt 2 fragt danach. Ohne Token dort einfach Enter
drücken; nötig ist es erst für `apply.sh … cloudflare`. Nachträglich speichern:

```sh
read -rs T && printf %s "$T" | gcloud secrets versions add cloudflare-terraform-token \
  --project=$INFRA_PROJECT --data-file=- && unset T
```

Das ist ein anderes Token als `cloudflare-pages-token` des Builds (nur Pages
deployen), das im Projekt der Seite liegt.

## 2. Das Infra-Projekt

Eine Projekt-ID wählen (weltweit eindeutig), das Rechnungskonto heraussuchen und
das Bootstrap starten. Es legt das Projekt an, falls nötig, schaltet
Infrastructure Manager ein, legt das Servicekonto `infra-manager@` und das Secret
`cloudflare-terraform-token` an und fragt nach dessen Wert (Schritt 1;
leer überspringt).

```sh
gcloud billing accounts list
export INFRA_PROJECT=werkverzeichnis-infra
infra/bootstrap.sh infra $INFRA_PROJECT <rechnungskonto-id>
```

## 3. Ein Seiten-Projekt

In einem **neuen** Infra-Projekt zuerst die Zentrale einrichten (§6): Der Build
jeder Seite zieht sein Image aus einem Repository, das die Zentrale anlegt
(#129); ohne es scheitert das Anwenden der Seite, ohne das Image ihr Build.

Kurz und mit Anleitung neben dem Terminal:
[![In Cloud Shell öffnen](https://www.gstatic.com/cloudssh/images/open-btn.svg)](https://shell.cloud.google.com/cloudshell/editor?cloudshell_git_repo=https://github.com/allen-ziegenfus/werkverzeichnis&cloudshell_git_branch=main&cloudshell_tutorial=infra/NEUE-SEITE.md)

Eine **neue** Seite: Projekt-ID wählen (weltweit eindeutig), dann mit dem
eigenen Login (ein Servicekonto darf ohne Organisation keine Projekte anlegen):

```sh
infra/bootstrap.sh neue-seite $INFRA_PROJECT <seiten-projekt> <rechnungskonto-id> <seite>
```

Das legt das Projekt an, verknüpft das Rechnungskonto, erlaubt Terraform, es zu
verwalten, und zeigt die übrigen Schritte mit Links:

1. Cloud Build → Repositories (2nd gen) → Create host connection: GitHub, Region
   europe-west3, die App nur für das Repository installieren. Das Repository nicht
   verknüpfen; das macht Terraform.
2. `infra/sites/kutscher` nach `infra/sites/<seite>` kopieren, beide `.tfvars`
   anpassen (alles, was die kopierte Seite nennt: `seiten_url`, `pages_projekt`,
   `web_adressen`, `bilder_bucket`), die `*-imports.tf` löschen; `web_schluessel = "web"`, Terraform legt
   den Web-Schlüssel an und schränkt ihn ein (#43, #110). Als PR; der Merge
   wendet an und fügt dem Projekt auch Firebase hinzu.
3. Firebase-Console → Authentication → Get started, Sign-in method → Google
   aktivieren, unter Settings → Authorized domains die Adresse der Seite.

Ein **vorhandenes** Projekt (vollrad-werkverzeichnis) braucht nur die Rechte:

```sh
infra/bootstrap.sh add-site $INFRA_PROJECT <seiten-projekt>
```

## 4. Anwenden

Ist die Zentrale eingerichtet (§6), läuft das von selbst: Jeder PR, der `infra/`
ändert, bekommt die Vorschau aller Deployments als Check (Trigger
`terraform-vorschau`, `cloudbuild-terraform.yaml`, `infra/alle.sh`); nach dem
Merge wendet `terraform-anwenden` sie an. Ein Plan, der etwas löscht oder
ersetzt, macht den Check rot und wird nicht automatisch angewendet; das bleibt
Handarbeit. Bei PRs von außen startet die Vorschau erst nach einem Kommentar
`/gcbrun` der Repo-Eigentümer:in.

Ohne Skript geht es in der Zentrale (§6): je Deployment *Vorschau* (Code von
`main`), dann den Plan ansehen und *Anwenden*; Löschungen sind rot und brauchen
eine eigene Bestätigung. Das startet denselben Trigger `terraform-anwenden` für
nur dieses Deployment; er wendet nur an, wenn der Plan noch der bestätigte ist.

Von Hand, erst die Vorschau; sie zeigt, was angelegt, geändert und gelöscht
würde, der ganze Plan steht im Cloud-Build-Log der Vorschau:

```sh
infra/apply.sh preview gcp kutscher
infra/apply.sh apply gcp kutscher
```

Falls Infrastructure Manager in europe-west3 nicht angeboten wird,
`INFRA_LOCATION=europe-west1` davorsetzen (betrifft nur, wo der State liegt; die
Ressourcen bleiben, wo die tfvars sagen).

**Ohne Konsole und ohne Secrets von Hand (#112):** In `cloudflare.tfvars`
`seiten_projekt = "<seiten-projekt>"` setzen, dann legt Terraform die
Cloudflare-Tokens an und schreibt sie in die Secrets (das Cloudflare-Token für
Terraform braucht dafür zusätzlich *Account API Tokens: Edit*; erst nach `gcp`
anwenden, das die Secrets anlegt). In `gcp.tfvars`
`github_app_installation = <id>` (steht bei jeder bestehenden Verbindung) statt
der Verbindung aus der Konsole; das Token dafür legt `bootstrap.sh infra` als
`github-token` ab. Beide Tokens stehen dann im Terraform-State.

Sonst die Werte der Secrets von Hand, im Projekt der Seite (nach einem neuen Apply leer).
Dafür zwei Tokens in Cloudflare (#166):

- `cloudflare-pages-token`: Account API Token, eine Policy *Entire account* →
  *Pages Write* (alte Oberfläche: *Account · Cloudflare Pages · Edit*);
- `r2-access-key-id`, `r2-secret-access-key`: R2-Token (*Manage API tokens*),
  *Object Read & Write*, nur der Bucket der Seite; davon Access Key ID und Secret
  Access Key.

```sh
P=<seiten-projekt>
for s in r2-access-key-id r2-secret-access-key cloudflare-pages-token; do
  read -rsp "$s: " T; echo; printf %s "$T" | gcloud secrets versions add $s --project=$P --data-file=-
done; unset T
```

Und Cloudflare, sobald sein Token gespeichert ist:

```sh
infra/apply.sh preview cloudflare kutscher
infra/apply.sh apply cloudflare kutscher
```

## 5. Die Anwendung deployen

Regeln und Funktionen deployt danach der Trigger `werkverzeichnis-backend-<branch>`
(`cloudbuild-backend.yaml`), sobald sich auf dem Branch etwas daran ändert. Beim
ersten Mal den Trigger von Hand starten:

```sh
gcloud builds triggers run werkverzeichnis-backend-<branch> --region=europe-west3 --branch=<branch> --project <seiten-projekt>
```

Von Hand, mit den eigenen Zugangsdaten, geht es weiterhin:

```sh
export FIRESTORE_PROJECT=<seiten-projekt>
node tools/rules_deploy.mjs                     # Firestore-Regeln (vorher die Tests)
# welche Seite, welche Buckets (wie in infra/sites/<seite>/)
printf 'KUENSTLER=<kuenstler>\nBRANCH=<branch>\nBUCKET=<bucket>\nR2_BUCKET=<r2-bucket>\n' > gcf/.env
(cd gcf && npm ci) && firebase deploy --only functions --project $FIRESTORE_PROJECT
node tools/super_admin.mjs grant <deine-email>  # Notschlüssel; sonst in der Zentrale (§6)
```

Ein Push auf den Branch der Seite baut und deployt sie; Veröffentlichen ebenso.

## 6. Die Zentrale

Eine Web-App im Infra-Projekt für alles, was mehrere Seiten betrifft (#27). Nur
erreichbar für die Google-Konten im Secret `zentrale-zugang`; das prüft IAP,
bevor eine Anfrage die App erreicht. Einmal je Infra-Projekt:

```sh
export INFRA_PROJECT=werkverzeichnis-infra
infra/bootstrap.sh zentrale $INFRA_PROJECT     # fragt nach den Google-Adressen
```

Das Infra-Projekt gehört zu keiner Organisation; dann braucht IAP einen eigenen
OAuth-Client, den man nur in der Console anlegen kann:

1. [Google Auth Platform → Branding](https://console.cloud.google.com/auth/branding?project=werkverzeichnis-infra):
   *Get started*, App-Name „Werkverzeichnis Zentrale“, Support-Adresse, Zielgruppe
   **External** (*Internal* gibt es nur mit Organisation; wer hinein darf,
   entscheidet ohnehin IAP), anlegen. Unter *Zielgruppe* den Status auf **In
   production** setzen (nur Anmeldung, keine Prüfung nötig), sonst dürfen nur
   eingetragene Testnutzer:innen hinein.
2. [Clients](https://console.cloud.google.com/auth/clients?project=werkverzeichnis-infra):
   *Create client*, Typ **Web application**, Name „IAP Zentrale“, als
   autorisierte Weiterleitungs-URI
   `https://iap.googleapis.com/v1/oauth/clientIds/<CLIENT_ID>:handleRedirect`
   (die ID steht erst nach dem Anlegen fest: anlegen, dann bearbeiten).
   Client-ID und Secret kopieren; das Secret zeigt die Console nur dieses eine
   Mal (sonst beim Client *Add secret*).

Den Code deployt nach jedem Merge, der `zentrale/` ändert, der Trigger
`zentrale-main` (`cloudbuild-zentrale.yaml`). Er braucht eine eigene
GitHub-Verbindung im Infra-Projekt:

3. [Cloud Build → Repositories (2nd gen)](https://console.cloud.google.com/cloud-build/repositories/2nd-gen?project=werkverzeichnis-infra)
   → *Create host connection*: GitHub, Region europe-west3, Name
   **werkverzeichnis**, die App nur für das Repository installieren. Das
   Repository nicht verknüpfen; das macht Terraform.

Dann Terraform und die App:

```sh
infra/apply.sh preview zentrale
infra/apply.sh apply zentrale                  # gibt die Adresse aus
gcloud builds triggers run zentrale-main --region=europe-west3 --branch=main --project=$INFRA_PROJECT
# Das Build-Image der Seiten (#129) einmal bauen; danach baut es der Trigger,
# wenn sich die Abhängigkeiten ändern. Ohne es scheitert jeder Build einer Seite.
gcloud builds triggers run seite-image-main --region=europe-west3 --branch=main --project=$INFRA_PROJECT
```

Von Hand geht es weiterhin mit `infra/zentrale/deploy.sh`.

Die Zentrale zeigt je Website (Deployment `<seite>-gcp`) Stand, letzten Build
und Veröffentlichungen, kann veröffentlichen und trägt Personen und Super-Admins
ein. Die Rechte dafür im Projekt der Website gibt ihr `infra/gcp` (Konto
`zentrale@`: Firestore, Builds, Firebase Auth).

Zuletzt den Client bei IAP eintragen, in der Console und **beim Dienst**, nicht
beim Projekt: IAP hat Einstellungen auf beiden Ebenen, und der Dienst bringt beim
Anlegen eigene mit (Google-verwalteter Client), die die des Projekts überdecken.

4. [Security → Identity-Aware Proxy](https://console.cloud.google.com/security/iap?project=werkverzeichnis-infra),
   beim Dienst `zentrale` die Einstellungen öffnen, unter OAuth **Custom OAuth**
   wählen, Client-ID und Secret einfügen, speichern.

Prüfen (die `clientId` muss die neue sein):

```sh
gcloud iap settings get --project=$INFRA_PROJECT --resource-type=cloud-run \
  --region=europe-west3 --service=zentrale
```

Fehler beim Öffnen ([IAP-FAQ](https://cloud.google.com/iap/docs/faq#error_codes)),
jeweils in einem neuen privaten Fenster prüfen:

- **11**: Client-ID oder Secret falsch, oder noch der Google-verwaltete Client →
  beim Dienst noch einmal eintragen, Secret einfügen statt tippen.
- **9**: Weiterleitung gescheitert → Weiterleitungs-URI am Client prüfen; Projekt
  und Dienst nicht mit verschiedenen Clients oder Secrets einrichten.

Wer hinein darf, ändert eine neue Version des Secrets, dann wieder
`infra/apply.sh apply zentrale`:

```sh
printf 'name@gmail.com\nandere@gmail.com\n' | gcloud secrets versions add zentrale-zugang \
  --project=$INFRA_PROJECT --data-file=-
```
