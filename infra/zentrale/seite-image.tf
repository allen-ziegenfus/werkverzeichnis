# Image für den Build der Seiten (#129): Node mit den node_modules aus
# package.json/yarn.lock (docker/seite/Dockerfile), damit cloudbuild.yaml nicht
# bei jedem Veröffentlichen installiert. Ein Repository für alle Seiten, in
# derselben Region wie ihre Builds; lesen dürfen es die Build-Konten der Seiten
# (infra/gcp). Privat: Zugriff nur über IAM.

resource "google_artifact_registry_repository" "seite" {
  repository_id = "werkverzeichnis"
  location      = var.region
  format        = "DOCKER"
  description   = "Build-Image der Seiten (docker/seite, #129)"

  # Nur die letzten Images behalten; main ist immer darunter.
  cleanup_policy_dry_run = false
  cleanup_policies {
    id     = "alte-loeschen"
    action = "DELETE"
    condition {
      tag_state  = "ANY"
      older_than = "2592000s" # 30 Tage
    }
  }
  cleanup_policies {
    id     = "letzte-behalten"
    action = "KEEP"
    most_recent_versions {
      keep_count = 5
    }
  }

  depends_on = [google_project_service.api]
}

# Unter diesem Konto baut der Trigger das Image und lädt es hoch.
resource "google_service_account" "seite_image" {
  account_id   = "seite-image"
  display_name = "Build-Image der Seiten"
  depends_on   = [google_project_service.api]
}

resource "google_project_iam_member" "seite_image" {
  project = var.infra_projekt
  role    = "roles/logging.logWriter"
  member  = "serviceAccount:${google_service_account.seite_image.email}"
}

resource "google_artifact_registry_repository_iam_member" "seite_image" {
  location   = google_artifact_registry_repository.seite.location
  repository = google_artifact_registry_repository.seite.name
  role       = "roles/artifactregistry.writer"
  member     = "serviceAccount:${google_service_account.seite_image.email}"
}

resource "google_cloudbuild_trigger" "seite_image" {
  name            = "seite-image-${var.branch}"
  description     = "Build-Image der Seiten (Push auf ${var.branch}, wenn sich die Abhängigkeiten ändern)"
  location        = var.region
  filename        = "cloudbuild-image.yaml"
  service_account = google_service_account.seite_image.id
  included_files  = ["docker/seite/**", "package.json", "yarn.lock", "cloudbuild-image.yaml"]

  repository_event_config {
    repository = google_cloudbuildv2_repository.repo.id
    push {
      branch = "^${var.branch}$"
    }
  }

  depends_on = [google_project_iam_member.seite_image, google_artifact_registry_repository_iam_member.seite_image]
}

output "seite_image" {
  value = "${var.region}-docker.pkg.dev/${var.infra_projekt}/${google_artifact_registry_repository.seite.repository_id}/seite"
}
