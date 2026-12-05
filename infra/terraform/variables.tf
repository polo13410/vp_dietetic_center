variable "env" {
  description = "Environment: staging or prod"
  type        = string

  validation {
    condition     = contains(["staging", "prod"], var.env)
    error_message = "env must be staging or prod."
  }
}

variable "project_id" {
  type    = string
  default = "vp-dietetic-center"
}

variable "region" {
  type    = string
  default = "europe-west9" # Paris
}

variable "db_tier" {
  type    = string
  default = "db-f1-micro"
}

variable "db_password" {
  description = "Read from Secret Manager (<env>-db-password) by the person applying, never typed"
  type        = string
  sensitive   = true
}

variable "calendar_sync_enabled" {
  description = <<-EOT
    Appointments pushed to the practitioners' Google Calendar (docs/AGENDA_GOOGLE.md). Turn on
    once bootstrap has created the encryption key and <env>-google-oauth-client-secret has a value:
    the API refuses to start without them.
  EOT
  type        = bool
  default     = false
}
