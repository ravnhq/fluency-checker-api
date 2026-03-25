terraform {
  required_version = ">= 1.6"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.0"
    }
  }

  # Uncomment to store state remotely (recommended for teams)
  # backend "s3" {
  #   bucket = "my-terraform-state"
  #   key    = "fluency-checker/terraform.tfstate"
  #   region = "us-east-1"
  # }
}

provider "aws" {
  region = var.aws_region
}

# ─── Locals ───────────────────────────────────────────────────────────────────

locals {
  name_prefix = "${var.app_name}-${var.environment}"

  # CORS_ORIGIN resolves to CloudFront after first apply.
  cors_origin = var.domain != "" ? "https://${var.domain}" : "https://${aws_cloudfront_distribution.app.domain_name}"
}

# ─── Account / VPC ────────────────────────────────────────────────────────────

data "aws_caller_identity" "current" {}

data "aws_vpc" "default" {
  default = true
}

data "aws_subnets" "default" {
  filter {
    name   = "vpc-id"
    values = [data.aws_vpc.default.id]
  }
}

# ─── ECR ──────────────────────────────────────────────────────────────────────

resource "aws_ecr_repository" "app" {
  name                 = var.app_name
  image_tag_mutability = "MUTABLE"
  force_delete         = true

  image_scanning_configuration {
    scan_on_push = true
  }

  tags = { Name = local.name_prefix, Environment = var.environment }
}

resource "aws_ecr_lifecycle_policy" "app" {
  repository = aws_ecr_repository.app.name

  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep last 10 images"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 10 }
      action       = { type = "expire" }
    }]
  })
}

# ─── Secrets Manager ──────────────────────────────────────────────────────────
# AI key shells — values pushed by: ./infra/aws/deploy.sh --set-secrets
# DATABASE_URL is managed entirely by Terraform (contains the RDS password).

resource "aws_secretsmanager_secret" "openrouter_key" {
  name                    = "${var.app_name}-openrouter-key"
  description             = "OpenRouter API key for ${var.app_name}"
  recovery_window_in_days = 0
  tags                    = { App = var.app_name, Environment = var.environment }
}

resource "aws_secretsmanager_secret" "database_url" {
  name                    = "${var.app_name}-database-url"
  description             = "PostgreSQL connection URL for ${var.app_name}"
  recovery_window_in_days = 0
  tags                    = { App = var.app_name, Environment = var.environment }
}

resource "aws_secretsmanager_secret" "google_client_id" {
  name                    = "${var.app_name}-google-client-id"
  description             = "Google OAuth client ID for ${var.app_name}"
  recovery_window_in_days = 0
  tags                    = { App = var.app_name, Environment = var.environment }
}

resource "aws_secretsmanager_secret" "google_client_secret" {
  name                    = "${var.app_name}-google-client-secret"
  description             = "Google OAuth client secret for ${var.app_name}"
  recovery_window_in_days = 0
  tags                    = { App = var.app_name, Environment = var.environment }
}

resource "aws_secretsmanager_secret" "r2_account_id" {
  name                    = "${var.app_name}-r2-account-id"
  description             = "Cloudflare R2 account ID for ${var.app_name}"
  recovery_window_in_days = 0
  tags                    = { App = var.app_name, Environment = var.environment }
}

resource "aws_secretsmanager_secret" "r2_access_key_id" {
  name                    = "${var.app_name}-r2-access-key-id"
  description             = "Cloudflare R2 access key ID for ${var.app_name}"
  recovery_window_in_days = 0
  tags                    = { App = var.app_name, Environment = var.environment }
}

resource "aws_secretsmanager_secret" "r2_secret_access_key" {
  name                    = "${var.app_name}-r2-secret-access-key"
  description             = "Cloudflare R2 secret access key for ${var.app_name}"
  recovery_window_in_days = 0
  tags                    = { App = var.app_name, Environment = var.environment }
}

resource "aws_secretsmanager_secret" "r2_bucket" {
  name                    = "${var.app_name}-r2-bucket"
  description             = "Cloudflare R2 bucket name for ${var.app_name}"
  recovery_window_in_days = 0
  tags                    = { App = var.app_name, Environment = var.environment }
}

resource "aws_secretsmanager_secret_version" "database_url" {
  secret_id     = aws_secretsmanager_secret.database_url.id
  secret_string = "postgresql://appuser:${random_password.db.result}@${aws_db_instance.postgres.address}:5432/fluency"
}

# ─── IAM: ECS task execution role ─────────────────────────────────────────────

resource "aws_iam_role" "ecs_execution" {
  name = "${local.name_prefix}-exec-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action    = "sts:AssumeRole"
      Effect    = "Allow"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
    }]
  })

  tags = { Name = local.name_prefix, Environment = var.environment }
}

resource "aws_iam_role_policy_attachment" "ecs_execution_managed" {
  role       = aws_iam_role.ecs_execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_iam_role_policy" "ecs_execution_secrets" {
  name = "${local.name_prefix}-exec-secrets"
  role = aws_iam_role.ecs_execution.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      Action = ["secretsmanager:GetSecretValue"]
      Resource = [
        aws_secretsmanager_secret.openrouter_key.arn,
        aws_secretsmanager_secret.database_url.arn,
        aws_secretsmanager_secret.google_client_id.arn,
        aws_secretsmanager_secret.google_client_secret.arn,
        aws_secretsmanager_secret.r2_account_id.arn,
        aws_secretsmanager_secret.r2_access_key_id.arn,
        aws_secretsmanager_secret.r2_secret_access_key.arn,
        aws_secretsmanager_secret.r2_bucket.arn,
      ]
    }]
  })
}

# ─── IAM: ECS task role ───────────────────────────────────────────────────────

resource "aws_iam_role" "ecs_task" {
  name = "${local.name_prefix}-task-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action    = "sts:AssumeRole"
      Effect    = "Allow"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
    }]
  })

  tags = { Name = local.name_prefix, Environment = var.environment }
}

resource "aws_iam_role_policy" "ecs_task_logs" {
  name = "${local.name_prefix}-task-logs"
  role = aws_iam_role.ecs_task.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"]
      Resource = "*"
    }]
  })
}

# ─── Security Groups ──────────────────────────────────────────────────────────

resource "aws_security_group" "alb" {
  name        = "${local.name_prefix}-alb-sg"
  description = "ALB - public HTTP/HTTPS"
  vpc_id      = data.aws_vpc.default.id

  ingress {
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = { Name = "${local.name_prefix}-alb-sg", Environment = var.environment }
}

resource "aws_security_group" "ecs" {
  name        = "${local.name_prefix}-ecs-sg"
  description = "ECS tasks - accept traffic from ALB only"
  vpc_id      = data.aws_vpc.default.id

  ingress {
    description     = "From ALB"
    from_port       = 8082
    to_port         = 8082
    protocol        = "tcp"
    security_groups = [aws_security_group.alb.id]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = { Name = "${local.name_prefix}-ecs-sg", Environment = var.environment }
}

resource "aws_security_group" "rds" {
  name        = "${local.name_prefix}-rds-sg"
  description = "RDS PostgreSQL - accept connections from ECS tasks only"
  vpc_id      = data.aws_vpc.default.id

  ingress {
    description     = "PostgreSQL from ECS"
    from_port       = 5432
    to_port         = 5432
    protocol        = "tcp"
    security_groups = [aws_security_group.ecs.id]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = { Name = "${local.name_prefix}-rds-sg", Environment = var.environment }
}

# ─── RDS PostgreSQL ───────────────────────────────────────────────────────────

resource "random_password" "db" {
  length  = 32
  special = false
}

resource "aws_db_subnet_group" "postgres" {
  name       = local.name_prefix
  subnet_ids = data.aws_subnets.default.ids
  tags       = { Name = local.name_prefix, Environment = var.environment }
}

resource "aws_db_instance" "postgres" {
  identifier     = local.name_prefix
  engine         = "postgres"
  engine_version = "16"
  instance_class = "db.t3.micro"

  allocated_storage = 20
  storage_encrypted = true

  db_name  = "fluency"
  username = "appuser"
  password = random_password.db.result

  db_subnet_group_name   = aws_db_subnet_group.postgres.name
  vpc_security_group_ids = [aws_security_group.rds.id]

  skip_final_snapshot = true
  deletion_protection = false

  tags = { Name = local.name_prefix, Environment = var.environment }
}

# ─── ALB ──────────────────────────────────────────────────────────────────────

resource "aws_lb" "app" {
  name               = local.name_prefix
  internal           = false
  load_balancer_type = "application"
  security_groups    = [aws_security_group.alb.id]
  subnets            = data.aws_subnets.default.ids

  tags = { Name = local.name_prefix, Environment = var.environment }
}

resource "aws_lb_target_group" "app" {
  name        = local.name_prefix
  port        = 8082
  protocol    = "HTTP"
  vpc_id      = data.aws_vpc.default.id
  target_type = "ip"

  health_check {
    path                = "/api/health"
    protocol            = "HTTP"
    healthy_threshold   = 2
    unhealthy_threshold = 10
    interval            = 30
    timeout             = 10
    matcher             = "200"
  }

  tags = { Name = local.name_prefix, Environment = var.environment }
}

resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.app.arn
  port              = 80
  protocol          = "HTTP"

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.app.arn
  }
}

# ─── ECS Cluster ──────────────────────────────────────────────────────────────

resource "aws_ecs_cluster" "app" {
  name = local.name_prefix

  setting {
    name  = "containerInsights"
    value = "enabled"
  }

  tags = { Name = local.name_prefix, Environment = var.environment }
}

resource "aws_cloudwatch_log_group" "ecs" {
  name              = "/ecs/${local.name_prefix}"
  retention_in_days = 30
  tags              = { Environment = var.environment }
}

# ─── ECS Task Definition ──────────────────────────────────────────────────────

resource "aws_ecs_task_definition" "app" {
  family                   = local.name_prefix
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.cpu
  memory                   = var.memory
  execution_role_arn       = aws_iam_role.ecs_execution.arn
  task_role_arn            = aws_iam_role.ecs_task.arn

  container_definitions = jsonencode([{
    name      = var.app_name
    image     = "${aws_ecr_repository.app.repository_url}:${var.image_tag}"
    essential = true

    portMappings = [{
      containerPort = 8082
      protocol      = "tcp"
    }]

    environment = [
      { name = "NODE_ENV",       value = "production" },
      { name = "CLOUD_PROVIDER", value = "aws" },
      { name = "APP_NAME",       value = var.app_name },
      { name = "CORS_ORIGIN",    value = local.cors_origin },
      { name = "AWS_REGION",     value = var.aws_region },
    ]

    # ECS injects these as plain env vars before the container starts.
    secrets = [
      { name = "OPENROUTER_API_KEY",           valueFrom = aws_secretsmanager_secret.openrouter_key.arn },
      { name = "DATABASE_URL",                 valueFrom = aws_secretsmanager_secret.database_url.arn },
      { name = "GOOGLE_CLIENT_ID",             valueFrom = aws_secretsmanager_secret.google_client_id.arn },
      { name = "GOOGLE_CLIENT_SECRET",         valueFrom = aws_secretsmanager_secret.google_client_secret.arn },
      { name = "R2_ACCOUNT_ID",               valueFrom = aws_secretsmanager_secret.r2_account_id.arn },
      { name = "R2_ACCESS_KEY_ID",            valueFrom = aws_secretsmanager_secret.r2_access_key_id.arn },
      { name = "R2_SECRET_ACCESS_KEY",        valueFrom = aws_secretsmanager_secret.r2_secret_access_key.arn },
      { name = "R2_BUCKET",                   valueFrom = aws_secretsmanager_secret.r2_bucket.arn },
    ]

    logConfiguration = {
      logDriver = "awslogs"
      options = {
        "awslogs-group"         = aws_cloudwatch_log_group.ecs.name
        "awslogs-region"        = var.aws_region
        "awslogs-stream-prefix" = "ecs"
      }
    }
  }])

  tags = { Name = local.name_prefix, Environment = var.environment }
}

# ─── ECS Service ──────────────────────────────────────────────────────────────

resource "aws_ecs_service" "app" {
  name            = local.name_prefix
  cluster         = aws_ecs_cluster.app.id
  task_definition = aws_ecs_task_definition.app.arn
  desired_count   = var.desired_count
  launch_type     = "FARGATE"

  force_new_deployment = true

  network_configuration {
    subnets          = data.aws_subnets.default.ids
    security_groups  = [aws_security_group.ecs.id]
    assign_public_ip = true
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.app.arn
    container_name   = var.app_name
    container_port   = 8082
  }

  depends_on = [
    aws_lb_listener.http,
    aws_iam_role_policy_attachment.ecs_execution_managed,
    aws_db_instance.postgres,
  ]

  tags = { Name = local.name_prefix, Environment = var.environment }
}

# ─── S3 (frontend static files) ───────────────────────────────────────────────

resource "aws_s3_bucket" "frontend" {
  bucket        = "${local.name_prefix}-frontend-${data.aws_caller_identity.current.account_id}"
  force_destroy = true
  tags          = { Name = local.name_prefix, Environment = var.environment }
}

resource "aws_s3_bucket_public_access_block" "frontend" {
  bucket                  = aws_s3_bucket.frontend.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_policy" "frontend" {
  bucket = aws_s3_bucket.frontend.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "cloudfront.amazonaws.com" }
      Action    = "s3:GetObject"
      Resource  = "${aws_s3_bucket.frontend.arn}/*"
      Condition = {
        StringEquals = {
          "AWS:SourceArn" = aws_cloudfront_distribution.app.arn
        }
      }
    }]
  })

  depends_on = [aws_cloudfront_distribution.app]
}

# ─── CloudFront ───────────────────────────────────────────────────────────────

resource "aws_cloudfront_origin_access_control" "s3" {
  name                              = "${local.name_prefix}-s3-oac"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_distribution" "app" {
  enabled             = true
  is_ipv6_enabled     = true
  default_root_object = "index.html"
  price_class         = "PriceClass_100"

  aliases = var.domain != "" ? [var.domain] : []

  origin {
    origin_id                = "s3-frontend"
    domain_name              = aws_s3_bucket.frontend.bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.s3.id
  }

  origin {
    origin_id   = "alb-api"
    domain_name = aws_lb.app.dns_name

    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = "http-only"
      origin_ssl_protocols   = ["TLSv1.2"]
    }
  }

  ordered_cache_behavior {
    path_pattern           = "/api/*"
    target_origin_id       = "alb-api"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["DELETE", "GET", "HEAD", "OPTIONS", "PATCH", "POST", "PUT"]
    cached_methods         = ["GET", "HEAD"]

    forwarded_values {
      query_string = true
      headers      = ["*"]
      cookies { forward = "all" }
    }

    min_ttl     = 0
    default_ttl = 0
    max_ttl     = 0
    compress    = false
  }

  default_cache_behavior {
    target_origin_id       = "s3-frontend"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD", "OPTIONS"]
    cached_methods         = ["GET", "HEAD"]
    compress               = true

    forwarded_values {
      query_string = false
      cookies { forward = "none" }
    }

    min_ttl     = 0
    default_ttl = 86400
    max_ttl     = 31536000
  }

  custom_error_response {
    error_code            = 403
    response_code         = 200
    response_page_path    = "/index.html"
    error_caching_min_ttl = 0
  }

  custom_error_response {
    error_code            = 404
    response_code         = 200
    response_page_path    = "/index.html"
    error_caching_min_ttl = 0
  }

  restrictions {
    geo_restriction { restriction_type = "none" }
  }

  viewer_certificate {
    cloudfront_default_certificate = var.domain == ""
  }

  tags = { Name = local.name_prefix, Environment = var.environment }
}
