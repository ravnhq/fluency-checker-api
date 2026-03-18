variable "project_id" {
  description = "GCP project ID"
  type        = string
}

variable "region" {
  description = "GCP region"
  type        = string
  default     = "us-central1"
}

variable "zone" {
  description = "GCP zone (must be within region)"
  type        = string
  default     = "us-central1-a"
}

variable "app_name" {
  description = "Application name — used as resource name prefix and Docker image name"
  type        = string
  default     = "fluency-checker"
}

variable "environment" {
  description = "Deployment environment (production | staging)"
  type        = string
  default     = "production"
}

variable "machine_type" {
  description = "Compute Engine machine type"
  type        = string
  default     = "e2-small"
}

variable "disk_size_gb" {
  description = "Boot disk size in GB"
  type        = number
  default     = 20
}

variable "db_tier" {
  description = "Cloud SQL machine tier (e.g. db-f1-micro, db-g1-small, db-n1-standard-1)"
  type        = string
  default     = "db-f1-micro"
}

variable "ssh_public_key" {
  description = "SSH public key injected into instance metadata"
  type        = string
}

variable "ssh_user" {
  description = "SSH username (must match the public key)"
  type        = string
  default     = "deploy"
}

variable "allowed_ssh_cidr" {
  description = "Source CIDR for the SSH firewall rule — restrict to your IP in production"
  type        = string
  default     = "0.0.0.0/0"
}

variable "domain" {
  description = "Optional: public domain (CORS_ORIGIN + Nginx server_name). Leave empty to use static IP."
  type        = string
  default     = ""
}
