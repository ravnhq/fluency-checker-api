output "static_ip" {
  description = "Reserved static external IP of the server"
  value       = google_compute_address.app.address
}

output "instance_name" {
  description = "Compute Engine instance name"
  value       = google_compute_instance.app.name
}

output "app_url" {
  description = "Public URL of the application"
  value       = var.domain != "" ? "https://${var.domain}" : "http://${google_compute_address.app.address}"
}

output "registry_url" {
  description = "Artifact Registry base URL for Docker images"
  value       = "${var.region}-docker.pkg.dev/${var.project_id}/${var.app_name}"
}

output "sql_instance_connection_name" {
  description = "Cloud SQL instance connection name (used by Cloud SQL Auth Proxy)"
  value       = google_sql_database_instance.postgres.connection_name
}

output "secret_openai_key" {
  description = "Resource name of the OpenAI secret in Secret Manager"
  value       = google_secret_manager_secret.openai_key.name
}

output "secret_google_key" {
  description = "Resource name of the Google API secret in Secret Manager"
  value       = google_secret_manager_secret.google_key.name
}

output "ssh_command" {
  description = "SSH command to connect to the server"
  value       = "ssh ${var.ssh_user}@${google_compute_address.app.address}"
}

output "gcloud_ssh_command" {
  description = "Connect via gcloud (no local key needed)"
  value       = "gcloud compute ssh ${google_compute_instance.app.name} --zone=${var.zone} --project=${var.project_id}"
}
