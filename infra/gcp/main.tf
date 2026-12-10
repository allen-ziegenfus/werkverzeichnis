# Das Google-Cloud-Projekt einer Seite: Firestore, der Bucket der Originale, die
# Servicekonten und was jedes darf, die Secrets (Werte kommen von Hand) und der
# Cloud-Build-Trigger. Firestore-Regeln, die Funktionen und die Seite selbst
# werden aus dem Repo deployt: die Seite mit cloudbuild.yaml, Regeln und Funktionen
# mit cloudbuild-backend.yaml (#3), jeweils über einen eigenen Trigger.

locals {
  bucket = coalesce(var.bucket, "${var.projekt_id}-originale")
  konten = { for k, v in google_service_account.konto : k => "serviceAccount:${v.email}" }
}

resource "google_project_service" "api" {
  for_each = toset([
    "apikeys", "artifactregistry", "cloudbilling", "cloudbuild", "cloudfunctions", "cloudresourcemanager", "eventarc", "firebase", "firebaserules",
    "firestore", "iam", "iamcredentials", "identitytoolkit", "logging", "pubsub", "run",
    "secretmanager", "storage", "sts",
  ])
  service            = "${each.key}.googleapis.com"
  disable_on_destroy = false
}

# Den Web-Schlüssel von Firebase auf die Adressen der Seite und die Dienste
# einschränken, die der Client braucht (#43). Dafür braucht Terraform selbst
# (infra-manager@, bootstrap.sh add-site) das Recht auf API-Schlüssel.
resource "google_project_iam_member" "infra_manager_schluessel" {
  project = var.projekt_id
  role    = "roles/serviceusage.apiKeysAdmin"
  member  = "serviceAccount:infra-manager@${var.infra_projekt}.iam.gserviceaccount.com"
}

# Der Client (firebaseClient.js) braucht nur Anmeldung und Firestore; die
# Anmeldung läuft über die Seite <projekt>.firebaseapp.com.
resource "google_apikeys_key" "web" {
  count        = var.web_schluessel == null ? 0 : 1
  name         = var.web_schluessel
  display_name = "Browser key (auto created by Firebase)"

  restrictions {
    browser_key_restrictions {
      # Auch die Adressen weiterer Websites im Projekt (#409).
      allowed_referrers = distinct(concat(var.web_adressen, flatten([for s in values(var.weitere_seiten) : s.web_adressen]), [
        "https://${var.projekt_id}.firebaseapp.com/*",
        "https://${var.projekt_id}.web.app/*",
        "http://localhost/*",
        "http://localhost:4321/*", # astro dev
        "http://localhost:4322/*", # astro preview
      ]))
    }
    dynamic "api_targets" {
      for_each = ["identitytoolkit.googleapis.com", "securetoken.googleapis.com", "firestore.googleapis.com"]
      content {
        service = api_targets.value
      }
    }
  }

  # Ohne ihn kann sich niemand mehr anmelden; zum Aufheben der Einschränkung
  # die Einschränkungen ändern, nicht den Schlüssel löschen.
  lifecycle {
    prevent_destroy = true
  }

  depends_on = [google_project_service.api, google_project_iam_member.infra_manager_schluessel]
}

resource "google_firebase_project" "projekt" {
  provider   = google-beta
  depends_on = [google_project_service.api]
}

resource "google_firestore_database" "datenbank" {
  name             = var.firestore_datenbank
  location_id      = var.region
  type             = "FIRESTORE_NATIVE"
  database_edition = "ENTERPRISE"
  # Neue Enterprise-Datenbanken kommen mit MongoDB-Zugriff und ohne Firestore-API
  # und Echtzeit-Updates; die Seite braucht beides (#148). Wie bei Kutscher.
  firestore_data_access_mode          = "DATA_ACCESS_MODE_ENABLED"
  mongodb_compatible_data_access_mode = "DATA_ACCESS_MODE_DISABLED"
  realtime_updates_mode               = "REALTIME_UPDATES_MODE_ENABLED"
  delete_protection_state             = "DELETE_PROTECTION_ENABLED"
  deletion_policy                     = "ABANDON"
  depends_on                          = [google_project_service.api]
}

# Originale. Die Bildfunktion erzeugt daraus die Webversionen in R2.
resource "google_storage_bucket" "originale" {
  name                        = local.bucket
  location                    = upper(var.region)
  storage_class               = "REGIONAL"
  uniform_bucket_level_access = false
  lifecycle { prevent_destroy = true }

  # Die Verwaltung lädt Originale mit signierten URLs direkt hoch (#180). Die
  # Unterschrift entscheidet, wer darf, und begrenzt mit
  # x-goog-content-length-range die Größe; CORS lässt den Browser nur den PUT zu.
  cors {
    origin          = ["*"]
    method          = ["PUT"]
    response_header = ["Content-Type", "x-goog-content-length-range"]
    max_age_seconds = 3600
  }
}

# --- Servicekonten -----------------------------------------------------------

resource "google_service_account" "konto" {
  for_each = {
    werkverzeichnis-build  = "Werkverzeichnis build"
    bilder-function        = "Bild-Funktion: Webversionen nach R2"
    publish-function       = "Veröffentlichen: Build starten, Status eintragen"
    upload-function        = "Bilder hochladen: signierte Upload-URLs (#180)"
    werkverzeichnis-deploy = "Regeln und Funktionen deployen (#3)"
    regeln-test            = "Regeltests im PR (#320)"
  }
  account_id   = each.key
  display_name = each.value
}

resource "google_project_iam_member" "rolle" {
  for_each = {
    "build-datastore"   = ["werkverzeichnis-build", "roles/datastore.viewer"]
    "build-logs"        = ["werkverzeichnis-build", "roles/logging.logWriter"]
    "bilder-datastore"  = ["bilder-function", "roles/datastore.user"]
    "bilder-events"     = ["bilder-function", "roles/eventarc.eventReceiver"]
    "bilder-invoker"    = ["bilder-function", "roles/run.invoker"]
    "publish-builds"    = ["publish-function", "roles/cloudbuild.builds.editor"]
    "publish-datastore" = ["publish-function", "roles/datastore.user"]
    "publish-events"    = ["publish-function", "roles/eventarc.eventReceiver"]
    "publish-invoker"   = ["publish-function", "roles/run.invoker"]
    "upload-datastore"  = ["upload-function", "roles/datastore.user"]
    "upload-events"     = ["upload-function", "roles/eventarc.eventReceiver"]
    "upload-invoker"    = ["upload-function", "roles/run.invoker"]
    # Regeln und Funktionen (cloudbuild-backend.yaml). Die Firebase CLI liest
    # außerdem Projekt, APIs und IAM-Richtlinie, bevor sie deployt.
    "deploy-logs"      = ["werkverzeichnis-deploy", "roles/logging.logWriter"]
    "deploy-regeln"    = ["werkverzeichnis-deploy", "roles/firebaserules.admin"]
    "deploy-funktion"  = ["werkverzeichnis-deploy", "roles/cloudfunctions.admin"]
    "deploy-registry"  = ["werkverzeichnis-deploy", "roles/artifactregistry.admin"]
    "deploy-firebase"  = ["werkverzeichnis-deploy", "roles/firebase.viewer"]
    "deploy-dienste"   = ["werkverzeichnis-deploy", "roles/serviceusage.serviceUsageConsumer"]
    "deploy-iam-lesen" = ["werkverzeichnis-deploy", "roles/iam.securityReviewer"]
    # Datenmigrationen nach dem Deploy (tools/migrieren.mjs, #261).
    "deploy-datastore" = ["werkverzeichnis-deploy", "roles/datastore.user"]
    # Regeltests im PR (#320): nur der Test-Endpunkt der Rules API, der keine
    # Daten liest. Die kleinste vordefinierte Rolle mit rulesets.test: Sie legt
    # Rulesets an und löscht nicht freigegebene, ändert aber keine Releases
    # (welche Regeln gelten). Eine eigene Rolle darf infra-manager@ nicht
    # anlegen (kein iam.roleAdmin). serviceUsageConsumer für den Header
    # x-goog-user-project in rules_test.mjs.
    "regeln-test"         = ["regeln-test", "roles/firebaserules.developer"]
    "regeln-test-logs"    = ["regeln-test", "roles/logging.logWriter"]
    "regeln-test-dienste" = ["regeln-test", "roles/serviceusage.serviceUsageConsumer"]
  }
  project = var.projekt_id
  member  = local.konten[each.value[0]]
  role    = each.value[1]
}

resource "google_storage_bucket_iam_member" "originale_lesen" {
  # werkverzeichnis-deploy: Datenmigrationen lesen die Liste der Originale (#261).
  for_each = toset(["werkverzeichnis-build", "bilder-function", "werkverzeichnis-deploy"])
  bucket   = google_storage_bucket.originale.name
  role     = "roles/storage.objectViewer"
  member   = local.konten[each.key]
}

# Die Upload-Funktion (#180) unterschreibt URLs, mit denen der Browser neue
# Originale anlegt; die URL darf nur, was das Konto darf: anlegen, nicht
# überschreiben oder löschen. Unterschreiben ohne Schlüssel geht über die
# IAM-API (signBlob) mit dem eigenen Konto.
resource "google_storage_bucket_iam_member" "originale_hochladen" {
  bucket = google_storage_bucket.originale.name
  role   = "roles/storage.objectCreator"
  member = local.konten["upload-function"]
}

resource "google_service_account_iam_member" "upload_unterschreiben" {
  service_account_id = google_service_account.konto["upload-function"].name
  role               = "roles/iam.serviceAccountTokenCreator"
  member             = local.konten["upload-function"]
}

# Die Veröffentlichen-Funktion startet den Trigger, dessen Builds als Build-Konto laufen.
resource "google_service_account_iam_member" "veroeffentlichen_als_build" {
  service_account_id = google_service_account.konto["werkverzeichnis-build"].name
  role               = "roles/iam.serviceAccountUser"
  member             = local.konten["publish-function"]
}

# Die Zentrale (#27) im Infra-Projekt: liest Stand und Builds der Seite, legt
# Veröffentlichungen an (#76), trägt Personen und Super-Admins ein (#78); mit IAM
# statt über die Firestore-Regeln.
resource "google_project_iam_member" "zentrale" {
  for_each = toset([
    "roles/datastore.user",
    "roles/cloudbuild.builds.viewer",
    "roles/firebaseauth.admin",                # Super-Admins (Custom Claim), wer sich angemeldet hat
    "roles/serviceusage.serviceUsageConsumer", # Firebase Auth rechnet auf das Projekt der Seite ab
    # Die Schritte der Einrichtung nachsehen (#111): Projekt und Rechnungskonto,
    # Firebase, ob die Secrets einen Wert haben (nicht welchen).
    "roles/browser",
    "roles/firebase.viewer",
    "roles/secretmanager.viewer",
  ])
  project = var.projekt_id
  role    = each.key
  member  = "serviceAccount:zentrale@${var.infra_projekt}.iam.gserviceaccount.com"
}

# Storage-Ereignisse erreichen die Bildfunktion über Pub/Sub.
data "google_storage_project_service_account" "gcs" {}

resource "google_project_iam_member" "gcs_ereignisse" {
  project = var.projekt_id
  role    = "roles/pubsub.publisher"
  member  = "serviceAccount:${data.google_storage_project_service_account.gcs.email_address}"
}

# Was Firebase beim Deployen der Funktionen sonst selbst setzen will und
# ohne Owner-Rechte daran scheitert (#157); bei Kutscher von Hand gesetzt.
resource "google_project_service_identity" "pubsub" {
  provider = google-beta
  service  = "pubsub.googleapis.com"
}

# Sonst legt ihn erst der erste Deploy an, und seine Rechte wirken dann noch
# nicht (#169). Die Rolle eventarc.serviceAgent vergibt Google selbst.
resource "google_project_service_identity" "eventarc" {
  provider = google-beta
  service  = "eventarc.googleapis.com"
}

resource "google_project_iam_member" "pubsub_token" {
  project = var.projekt_id
  role    = "roles/iam.serviceAccountTokenCreator"
  member  = google_project_service_identity.pubsub.member
}

resource "google_project_iam_member" "compute_ereignisse" {
  for_each = toset(["roles/run.invoker", "roles/eventarc.eventReceiver"])
  project  = var.projekt_id
  role     = each.key
  member   = "serviceAccount:${data.google_project.projekt.number}-compute@developer.gserviceaccount.com"
}

# --- Secrets (Werte: gcloud secrets versions add, siehe BOOTSTRAP.md) --------

resource "google_secret_manager_secret" "geheimnis" {
  for_each  = toset(["r2-access-key-id", "r2-secret-access-key", "cloudflare-pages-token"])
  secret_id = each.key
  replication {
    auto {}
  }
  depends_on = [google_project_service.api]
}

resource "google_secret_manager_secret_iam_member" "leser" {
  for_each = {
    "r2-access-key-id"       = "bilder-function"
    "r2-secret-access-key"   = "bilder-function"
    "cloudflare-pages-token" = "werkverzeichnis-build"
  }
  secret_id = google_secret_manager_secret.geheimnis[each.key].id
  role      = "roles/secretmanager.secretAccessor"
  member    = local.konten[each.value]
}

# --- Bauen und veröffentlichen ------------------------------------------------

# Das Build-Image (#129) liegt im Infra-Projekt (infra/zentrale/seite-image.tf);
# der Build der Seite zieht es von dort. Das Repository muss es schon geben
# (BOOTSTRAP.md §6). location ist seine Region, die der Zentrale; sie stimmt
# mit var.region überein, solange keine Seite eine andere setzt.
resource "google_artifact_registry_repository_iam_member" "build_image" {
  project    = var.infra_projekt
  location   = var.region
  repository = "werkverzeichnis"
  role       = "roles/artifactregistry.reader"
  member     = local.konten["werkverzeichnis-build"]
  depends_on = [google_project_service.api]
}

# Die GitHub-Verbindung ohne Konsole (#112): Cloud Build liest das GitHub-Token
# aus einer Kopie im Projekt der Seite; das Original liegt im Infra-Projekt.
data "google_secret_manager_secret_version_access" "github" {
  count   = var.github_app_installation == null ? 0 : 1
  project = var.infra_projekt
  secret  = "github-token"
}

resource "google_secret_manager_secret" "github" {
  count     = var.github_app_installation == null ? 0 : 1
  secret_id = "github-token"
  replication {
    auto {}
  }
  depends_on = [google_project_service.api]
}

resource "google_secret_manager_secret_version" "github" {
  count       = var.github_app_installation == null ? 0 : 1
  secret      = google_secret_manager_secret.github[0].id
  secret_data = data.google_secret_manager_secret_version_access.github[0].secret_data
}

resource "google_project_service_identity" "cloudbuild" {
  count    = var.github_app_installation == null ? 0 : 1
  provider = google-beta
  service  = "cloudbuild.googleapis.com"
}

resource "google_secret_manager_secret_iam_member" "github" {
  count     = var.github_app_installation == null ? 0 : 1
  secret_id = google_secret_manager_secret.github[0].id
  role      = "roles/secretmanager.secretAccessor"
  member    = google_project_service_identity.cloudbuild[0].member
}

resource "google_cloudbuildv2_connection" "github" {
  count    = var.github_app_installation == null ? 0 : 1
  name     = var.github_verbindung
  location = var.region
  github_config {
    app_installation_id = var.github_app_installation
    authorizer_credential {
      oauth_token_secret_version = google_secret_manager_secret_version.github[0].id
    }
  }
  depends_on = [google_secret_manager_secret_iam_member.github]
}

resource "google_cloudbuildv2_repository" "repo" {
  name              = replace(var.github_repo, "/", "-")
  location          = var.region
  parent_connection = var.github_app_installation == null ? var.github_verbindung : google_cloudbuildv2_connection.github[0].name
  remote_uri        = "https://github.com/${var.github_repo}.git"
}

# Die Websites des Projekts (#409): die erste aus den bisherigen Variablen, mit
# ihrem bisherigen Trigger; weitere aus weitere_seiten.
locals {
  seiten = merge(
    { haupt = { kuenstler = var.kuenstler, seiten_url = var.seiten_url, pages_projekt = var.pages_projekt, trigger = "werkverzeichnis-${var.branch}" } },
    { for k, s in var.weitere_seiten : k => {
      kuenstler = k, seiten_url = s.seiten_url, pages_projekt = s.pages_projekt, trigger = "werkverzeichnis-seite-${k}-${var.branch}"
    } },
  )
}

# Vor #409 gab es nur diesen einen Trigger; er ist jetzt der der ersten Website.
# Nicht entfernen: Ein Plan ohne andere Änderungen wendet den Umzug nicht an
# (alle.sh: „nichts zu tun“), der State kann also noch die alte Adresse haben.
moved {
  from = google_cloudbuild_trigger.seite
  to   = google_cloudbuild_trigger.seite["haupt"]
}

resource "google_cloudbuild_trigger" "seite" {
  for_each = local.seiten
  name     = each.value.trigger
  lifecycle {
    precondition {
      condition     = !contains(keys(var.weitere_seiten), var.kuenstler)
      error_message = "weitere_seiten enthält „${var.kuenstler}“; das ist schon die erste Website des Projekts (kuenstler)."
    }
  }
  # Für die erste Website unverändert wie vor #409.
  description     = each.key == "haupt" ? "Seite aus Firestore nach Cloudflare Pages (Push auf ${var.branch} oder Veröffentlichen)" : "Seite ${each.value.kuenstler} aus Firestore nach Cloudflare Pages (Push auf ${var.branch} oder Veröffentlichen)"
  location        = var.region
  filename        = "cloudbuild.yaml"
  service_account = google_service_account.konto["werkverzeichnis-build"].id
  # Ein Push baut nur, wenn sich etwas für die Seite ändert (#194). Veröffentlichen
  # startet den Trigger direkt und ist davon nicht betroffen.
  ignored_files = [
    "infra/**", "zentrale/**", "gcf/**", "firestore.rules", "docs/**", "**/*.md",
    ".github/**", ".macroscope/**",
    "cloudbuild-terraform.yaml", "cloudbuild-zentrale.yaml", "cloudbuild-backend.yaml", "cloudbuild-regeln.yaml",
  ]

  repository_event_config {
    repository = google_cloudbuildv2_repository.repo.id
    push {
      branch = "^${var.branch}$"
    }
  }

  substitutions = merge({
    _SITE                  = each.value.seiten_url
    _ARTIST                = each.value.kuenstler
    _FIRESTORE_DATABASE    = var.firestore_datenbank
    _PAGES_PROJECT         = each.value.pages_projekt
    _CLOUDFLARE_ACCOUNT_ID = var.cloudflare_konto_id

    # Für firebaseClient.js; öffentlich, eingeschränkt auf die Adressen der Seite (#43, #109).
    _FIREBASE_API_KEY = var.web_schluessel == null ? "" : google_apikeys_key.web[0].key_string
    _BUCKET           = local.bucket # für den Build (#137)
    # Node mit vorinstallierten node_modules (#129, infra/zentrale/seite-image.tf).
    _BUILD_IMAGE = "${var.region}-docker.pkg.dev/${var.infra_projekt}/werkverzeichnis/seite:main"
    },
    # Nur gesetzt, sonst unverändert wie vorher (cloudbuild.yaml nimmt dann den Git-Branch).
    var.pages_branch == null ? {} : { _PAGES_BRANCH = var.pages_branch },
  )
}

# Regeln und Funktionen: nur wenn sich daran etwas ändert (cloudbuild-backend.yaml).
resource "google_cloudbuild_trigger" "backend" {
  name            = "werkverzeichnis-backend-${var.branch}"
  description     = "Firestore-Regeln und Funktionen (Push auf ${var.branch})"
  location        = var.region
  filename        = "cloudbuild-backend.yaml"
  service_account = google_service_account.konto["werkverzeichnis-deploy"].id
  included_files = [
    "firestore.rules", "src/werkverzeichnis/permissions.js", "tools/rules_*.mjs",
    "gcf/**", "firebase.json", "cloudbuild-backend.yaml",
  ]

  repository_event_config {
    repository = google_cloudbuildv2_repository.repo.id
    push {
      branch = "^${var.branch}$"
    }
  }

  substitutions = merge({
    _FIRESTORE_DATABASE = var.firestore_datenbank
    _ARTIST             = var.kuenstler # für gcf/.env (#109)
    _BUCKET             = local.bucket  # für gcf/.env (#137)
    _R2_BUCKET          = var.bilder_bucket
    },
    # Mehrere Websites (#409): Künstler:in → Trigger, für publish.js und die
    # Migrationen (gcf/seiten.js). Mit nur einer bleibt es wie vorher.
    length(var.weitere_seiten) == 0 ? {} : {
      _SEITEN = jsonencode({ for s in values(local.seiten) : s.kuenstler => s.trigger })
  })
}

# Regeltests in jedem PR, der Regeln oder Berechtigungen ändert (#320), als
# Check am PR. Führt Code aus dem PR aus, aber nur mit dem Konto regeln-test@;
# bei PRs von außen erst nach einem Kommentar /gcbrun der Repo-Eigentümer:in.
resource "google_cloudbuild_trigger" "regeln_pr" {
  name            = "werkverzeichnis-regeln-pr-${var.branch}"
  description     = "Regeltests (PR auf ${var.branch})"
  location        = var.region
  filename        = "cloudbuild-regeln.yaml"
  service_account = google_service_account.konto["regeln-test"].id
  included_files = [
    "firestore.rules", "src/werkverzeichnis/permissions.js", "tools/rules_test.mjs", "cloudbuild-regeln.yaml",
    "package.json", "yarn.lock", # google-auth-library
  ]

  repository_event_config {
    repository = google_cloudbuildv2_repository.repo.id
    pull_request {
      branch          = "^${var.branch}$"
      comment_control = "COMMENTS_ENABLED_FOR_EXTERNAL_CONTRIBUTORS_ONLY"
    }
  }

  substitutions = {
    _FIRESTORE_DATABASE = var.firestore_datenbank
  }

  depends_on = [google_project_iam_member.rolle]
}

# Die Funktionen laufen unter eigenen Konten; wer sie deployt, muss diese verwenden dürfen.
resource "google_service_account_iam_member" "deploy_als_funktion" {
  for_each           = toset(["bilder-function", "publish-function", "upload-function"])
  service_account_id = google_service_account.konto[each.key].name
  role               = "roles/iam.serviceAccountUser"
  member             = local.konten["werkverzeichnis-deploy"]
}

# Die Firebase CLI prüft vor jedem Deploy außerdem, ob sie das App-Engine-
# Standardkonto verwenden darf, auch wenn keine Funktion darunter läuft.
resource "google_service_account_iam_member" "deploy_als_appspot" {
  service_account_id = "projects/${var.projekt_id}/serviceAccounts/${var.projekt_id}@appspot.gserviceaccount.com"
  role               = "roles/iam.serviceAccountUser"
  member             = local.konten["werkverzeichnis-deploy"]
}

# Die Ereignis-Trigger der Funktionen laufen unter dem Compute-Standardkonto;
# neuere firebase-tools setzen sie beim Deploy mit, also braucht das Deploy auch dieses
# Konto (#97; firebase-tools ohne feste Version, seit dem 26.10.).
data "google_project" "projekt" {
  project_id = var.projekt_id
}

resource "google_service_account_iam_member" "deploy_als_compute" {
  service_account_id = "projects/${var.projekt_id}/serviceAccounts/${data.google_project.projekt.number}-compute@developer.gserviceaccount.com"
  role               = "roles/iam.serviceAccountUser"
  member             = local.konten["werkverzeichnis-deploy"]
}

# Cloud Build meldet hier jeden Build; gcf/publish.js (buildStatus) hört zu.
resource "google_pubsub_topic" "cloud_builds" {
  name       = "cloud-builds"
  depends_on = [google_project_service.api]
}

# firebase-tools legt das Topic eines Pub/Sub-Triggers beim ersten Deploy immer
# an und nimmt nur „gibt es schon“ hin, nicht „keine Berechtigung“ (#172).
# pubsub.topics.create gibt es nur projektweit; eine eigene Rolle dafür darf
# infra-manager@ nicht anlegen (kein iam.roleAdmin), also die vordefinierte.
resource "google_project_iam_member" "deploy_topics" {
  project = var.projekt_id
  role    = "roles/pubsub.editor"
  member  = local.konten["werkverzeichnis-deploy"]
}
