#!/usr/bin/env bash
# GCP startup script for ${app_name}
# Runs once on first boot. Sets up Docker, Nginx, Cloud SQL Auth Proxy, and Artifact Registry auth.
# The actual app container is started/updated by deploy.sh on each deployment.
set -euo pipefail
exec >> /var/log/startup-script.log 2>&1
echo "=== Bootstrap started at $(date) ==="

export DEBIAN_FRONTEND=noninteractive

# ─── System packages ──────────────────────────────────────────────────────────
apt-get update -y
apt-get install -y \
  curl \
  nginx \
  ca-certificates \
  gnupg \
  lsb-release

# ─── Docker Engine ────────────────────────────────────────────────────────────
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg \
  | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
chmod a+r /etc/apt/keyrings/docker.gpg

echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] \
  https://download.docker.com/linux/ubuntu $(lsb_release -cs) stable" \
  > /etc/apt/sources.list.d/docker.list

apt-get update -y
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin

systemctl enable --now docker

# ─── Artifact Registry credential helper ──────────────────────────────────────
curl -fsSL "https://dl.google.com/dl/cloudsdk/channels/rapid/downloads/google-cloud-cli-linux-x86_64.tar.gz" \
  | tar -xz -C /usr/local
/usr/local/google-cloud-sdk/install.sh --quiet --usage-reporting=false
ln -sf /usr/local/google-cloud-sdk/bin/gcloud /usr/local/bin/gcloud

gcloud auth configure-docker ${registry} --quiet

# ─── Cloud SQL Auth Proxy ──────────────────────────────────────────────────────
# Listens on 127.0.0.1:5432 and forwards to Cloud SQL using the instance's
# service account. The app container uses --network host so it can reach this.
curl -fsSL \
  "https://storage.googleapis.com/cloud-sql-connectors/cloud-sql-proxy/v2.14.3/cloud-sql-proxy.linux.amd64" \
  -o /usr/local/bin/cloud-sql-proxy
chmod +x /usr/local/bin/cloud-sql-proxy

cat > /etc/systemd/system/cloud-sql-proxy.service <<EOF
[Unit]
Description=Cloud SQL Auth Proxy
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=/usr/local/bin/cloud-sql-proxy --port=5432 ${sql_instance_connection_name}
Restart=always
RestartSec=3
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable cloud-sql-proxy
systemctl start cloud-sql-proxy

# ─── App directories ──────────────────────────────────────────────────────────
APP_DIR="/opt/${app_name}"
mkdir -p "$APP_DIR/dist"

APP_USER="${ssh_user}"
usermod -aG docker "$APP_USER" 2>/dev/null || true
chown -R "$APP_USER":"$APP_USER" "$APP_DIR" 2>/dev/null || \
  chown -R ubuntu:ubuntu "$APP_DIR"

# ─── Nginx ────────────────────────────────────────────────────────────────────
cat > /etc/nginx/sites-available/${app_name} <<'NGINXEOF'
server {
    listen 80;
    server_name _;

    # Frontend — served from the host-side dist/ directory.
    # deploy.sh rsyncs the Vite build here on every deployment.
    root /opt/${app_name}/dist;
    index index.html;

    # API — proxied to the Docker container on port 8082.
    location /api/ {
        proxy_pass         http://127.0.0.1:8082;
        proxy_http_version 1.1;
        proxy_set_header   Host              $host;
        proxy_set_header   X-Real-IP         $remote_addr;
        proxy_set_header   X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header   X-Forwarded-Proto $scheme;
        # Keep SSE (Server-Sent Events) streams alive
        proxy_buffering    off;
        proxy_cache        off;
        proxy_read_timeout 3600s;
        chunked_transfer_encoding on;
    }

    # SPA fallback
    location / {
        try_files $uri $uri/ /index.html;
    }

    # Match Hono body limit (250 MB for audio/video uploads)
    client_max_body_size 250M;
}
NGINXEOF

ln -sf /etc/nginx/sites-available/${app_name} /etc/nginx/sites-enabled/${app_name}
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx
systemctl enable nginx

echo "=== Bootstrap finished at $(date) ==="
