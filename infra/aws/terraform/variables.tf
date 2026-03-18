variable "aws_region" {
  description = "AWS region"
  type        = string
  default     = "us-east-1"
}

variable "app_name" {
  description = "Application name — used as resource name prefix and ECR repo name"
  type        = string
  default     = "fluency-checker"
}

variable "environment" {
  description = "Deployment environment (production | staging)"
  type        = string
  default     = "production"
}

variable "cpu" {
  description = "Fargate task CPU units (256 | 512 | 1024 | 2048 | 4096)"
  type        = number
  default     = 512
}

variable "memory" {
  description = "Fargate task memory in MB (must be compatible with cpu)"
  type        = number
  default     = 1024
}

variable "desired_count" {
  description = "Number of Fargate task replicas to keep running"
  type        = number
  default     = 1
}

variable "image_tag" {
  description = "Docker image tag to deploy. Set by deploy.sh to the git SHA."
  type        = string
  default     = "latest"
}

variable "domain" {
  description = "Optional: custom domain for the CloudFront distribution (must have ACM cert in us-east-1)"
  type        = string
  default     = ""
}
