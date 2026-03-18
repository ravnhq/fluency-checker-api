terraform {
  required_version = ">= 1.6"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 5.0"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.0"
    }
  }

  # Uncomment to store state in GCS (recommended for teams)
  # backend "gcs" {
  #   bucket = "my-terraform-state"
  #   prefix = "fluency-checker"
  # }
}

provider "google" {
  project = var.project_id
  region  = var.region
  zone    = var.zone
}

# ─── Locals ───────────────────────────────────────────────────────────────────

locals {
  name_prefix = "${var.app_name}-${var.environment}"
  cors_origin = var.domain != "" ? "https://${var.domain}" : "http://${google_compute_address.app.address}"
}

# ─── GCP APIs ─────────────────────────────────────────────────────────────────

resource "google_project_service" "secretmanager" {
  project            = var.project_id
  service            = "secretmanager.googleapis.com"
  disable_on_destroy = false
}

resource "google_project_service" "artifactregistry" {
  project            = var.project_id
  service            = "artifactregistry.googleapis.com"
  disable_on_destroy = false
}

resource "google_project_service" "sqladmin" {
  project            = var.project_id
  service            = "sqladmin.googleapis.com"
  disable_on_destroy = false
}

# ─── Artifact Registry ────────────────────────────────────────────────────────

resource "google_artifact_registry_repository" "app" {
  location      = var.region
  repository_id = var.app_name
  description   = "Docker images for ${var.app_name}"
  format        = "DOCKER"

  depends_on = [google_project_service.artifactregistry]
}

# ─── Secret Manager ───────────────────────────────────────────────────────────
# AI key shells — values pushed by: ./infra/gcp/deploy.sh --set-secrets
# DATABASE_URL is managed entirely by Terraform (contains the Cloud SQL password).

resource "google_secret_manager_secret" "openai_key" {
  secret_id  = "${var.app_name}-openai-key"
  replication { auto {} }
  depends_on = [google_project_service.secretmanager]
}

resource "google_secret_manager_secret" "google_key" {
  secret_id  = "${var.app_name}-google-key"
  replication { auto {} }
  depends_on = [google_project_service.secretmanager]
}

resource "google_secret_manager_secret" "database_url" {
  secret_id  = "${var.app_name}-database-url"
  replication { auto {} }
  depends_on = [google_project_service.secretmanager]
}

resource "google_secret_manager_secret_version" "database_url" {
  secret      = google_secret_manager_secret.database_url.id
  secret_data = "postgresql://appuser:${random_password.db.result}@127.0.0.1:5432/fluency"
}

# ─── Service Account ──────────────────────────────────────────────────────────

resource "google_service_account" "app" {
  account_id   = "${local.name_prefix}-sa"
  display_name = "${var.app_name} (${var.environment}) service account"
}

resource "google_project_iam_member" "logging" {
  project = var.project_id
  role    = "roles/logging.logWriter"
  member  = "serviceAccount:${google_service_account.app.email}"
}

# Pull Docker images from Artifact Registry
resource "google_artifact_registry_repository_iam_member" "app_reader" {
  location   = google_artifact_registry_repository.app.location
  repository = google_artifact_registry_repository.app.name
  role       = "roles/artifactregistry.reader"
  member     = "serviceAccount:${google_service_account.app.email}"
}

# Read secrets at container startup (docker-entrypoint.sh)
resource "google_secret_manager_secret_iam_member" "openai_key_accessor" {
  secret_id = google_secret_manager_secret.openai_key.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.app.email}"
}

resource "google_secret_manager_secret_iam_member" "google_key_accessor" {
  secret_id = google_secret_manager_secret.google_key.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.app.email}"
}

resource "google_secret_manager_secret_iam_member" "database_url_accessor" {
  secret_id = google_secret_manager_secret.database_url.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.app.email}"
}

# Connect to Cloud SQL via Cloud SQL Auth Proxy
resource "google_project_iam_member" "cloudsql_client" {
  project = var.project_id
  role    = "roles/cloudsql.client"
  member  = "serviceAccount:${google_service_account.app.email}"
}

# ─── Cloud SQL PostgreSQL ──────────────────────────────────────────────────────
# The Cloud SQL Auth Proxy runs on the VM and listens on 127.0.0.1:5432.
# The container connects via --network host so 127.0.0.1 resolves to the host.

resource "random_password" "db" {
  length  = 32
  special = false
}

resource "google_sql_database_instance" "postgres" {
  name             = "${local.name_prefix}-pg"
  database_version = "POSTGRES_16"
  region           = var.region

  deletion_protection = false

  settings {
    tier = var.db_tier

    ip_configuration {
      # Public IP enabled — Cloud SQL Auth Proxy authenticates via service account,
      # not IP allowlisting. No authorized_networks needed.
      ipv4_enabled = true
    }

    backup_configuration {
      enabled = true
    }
  }

  depends_on = [google_project_service.sqladmin]
}

resource "google_sql_database" "app" {
  name     = "fluency"
  instance = google_sql_database_instance.postgres.name
}

resource "google_sql_user" "app" {
  name     = "appuser"
  instance = google_sql_database_instance.postgres.name
  password = random_password.db.result
}

# ─── Static external IP ───────────────────────────────────────────────────────

resource "google_compute_address" "app" {
  name   = "${local.name_prefix}-ip"
  region = var.region
}

# ─── Firewall rules ───────────────────────────────────────────────────────────

resource "google_compute_firewall" "allow_http_https" {
  name    = "${local.name_prefix}-allow-web"
  network = "default"

  allow {
    protocol = "tcp"
    ports    = ["80", "443"]
  }

  source_ranges = ["0.0.0.0/0"]
  target_tags   = [local.name_prefix]
}

resource "google_compute_firewall" "allow_ssh" {
  name    = "${local.name_prefix}-allow-ssh"
  network = "default"

  allow {
    protocol = "tcp"
    ports    = ["22"]
  }

  source_ranges = [var.allowed_ssh_cidr]
  target_tags   = [local.name_prefix]
}

# ─── Compute Instance ─────────────────────────────────────────────────────────

resource "google_compute_instance" "app" {
  name         = local.name_prefix
  machine_type = var.machine_type
  zone         = var.zone
  tags         = [local.name_prefix]

  boot_disk {
    initialize_params {
      image = "ubuntu-os-cloud/ubuntu-2204-lts"
      size  = var.disk_size_gb
      type  = "pd-ssd"
    }
  }

  network_interface {
    network = "default"
    access_config {
      nat_ip = google_compute_address.app.address
    }
  }

  service_account {
    email  = google_service_account.app.email
    scopes = ["cloud-platform"]
  }

  metadata = {
    ssh-keys = "${var.ssh_user}:${var.ssh_public_key}"
  }

  metadata_startup_script = templatefile("${path.module}/user_data.sh.tpl", {
    app_name                    = var.app_name
    ssh_user                    = var.ssh_user
    cors_origin                 = local.cors_origin
    registry                    = "${var.region}-docker.pkg.dev"
    sql_instance_connection_name = google_sql_database_instance.postgres.connection_name
  })

  labels = {
    app         = var.app_name
    environment = var.environment
  }

  lifecycle {
    ignore_changes = [metadata_startup_script]
  }
}
