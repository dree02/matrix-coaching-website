#!/usr/bin/env bash
set -euo pipefail

# Idempotent Ubuntu 22.04/24.04 (ARM64/AMD64) setup script for Oracle Cloud Always Free VPS.
# Run from anywhere inside the cloned repo: ./deploy/oracle/setup-vps.sh

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"

echo "==> Setting up Oracle Cloud VPS for Matrix Academy ($APP_DIR)"

# 1. Install Docker Engine + Compose v2 + basic utilities
sudo apt-get update -y
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y \
  ca-certificates \
  curl \
  git \
  python3 \
  iptables-persistent \
  docker.io \
  docker-compose-v2

sudo systemctl enable --now docker
if id -nG "$USER" | grep -qw docker; then
  echo "==> $USER already in docker group"
else
  sudo usermod -aG docker "$USER"
  echo "==> Added $USER to docker group (re-login or run 'newgrp docker' if docker asks for sudo)"
fi

# 2. Add 2 GB swapfile if no swap exists (helps during Docker image builds)
if [ -z "$(swapon --show --noheadings)" ]; then
  echo "==> Creating 2 GB swapfile"
  sudo fallocate -l 2G /swapfile || sudo dd if=/dev/zero of=/swapfile bs=1M count=2048
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  if ! grep -q '^/swapfile ' /etc/fstab; then
    echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
  fi
else
  echo "==> Swap already enabled"
fi

# 3. Open HTTP/HTTPS ports in Oracle Ubuntu iptables (before default REJECT rule)
open_iptables_port() {
  local proto="$1"
  local port="$2"
  if sudo iptables -C INPUT -p "$proto" --dport "$port" -j ACCEPT 2>/dev/null; then
    return
  fi
  local reject_line
  reject_line="$(sudo iptables -L INPUT --line-numbers -n | awk '/REJECT/ {print $1; exit}')"
  if [ -n "$reject_line" ]; then
    sudo iptables -I INPUT "$reject_line" -m state --state NEW -p "$proto" --dport "$port" -j ACCEPT
  else
    sudo iptables -A INPUT -m state --state NEW -p "$proto" --dport "$port" -j ACCEPT
  fi
  echo "==> Opened $proto/$port in iptables"
}

open_iptables_port tcp 80
open_iptables_port tcp 443
open_iptables_port udp 443
sudo netfilter-persistent save >/dev/null

if command -v ufw >/dev/null 2>&1 && sudo ufw status | grep -q "Status: active"; then
  sudo ufw allow 80/tcp
  sudo ufw allow 443/tcp
  sudo ufw allow 443/udp
fi

# 4. Prepare persistent directories & files so Docker bind mounts stay valid
mkdir -p "$APP_DIR/data/tests" "$APP_DIR/public/tests" "$HOME/matrix-backups"

if [ -d "$APP_DIR/scripts/api_keys.txt" ]; then
  echo "ERROR: $APP_DIR/scripts/api_keys.txt is a directory (remove it and rerun)." >&2
  exit 1
fi
if [ ! -f "$APP_DIR/scripts/api_keys.txt" ]; then
  touch "$APP_DIR/scripts/api_keys.txt"
  chmod 600 "$APP_DIR/scripts/api_keys.txt"
  echo "==> Created empty scripts/api_keys.txt (add 1 Gemini API key per line)"
fi

if [ ! -f "$APP_DIR/.env" ]; then
  cp "$APP_DIR/.env.example" "$APP_DIR/.env"
  SECRET="$(python3 -c 'import secrets; print(secrets.token_hex(32))')"
  sed -i "s|^TEACHER_SESSION_SECRET=.*|TEACHER_SESSION_SECRET=$SECRET|" "$APP_DIR/.env"
  chmod 600 "$APP_DIR/.env"
  echo "==> Created .env from .env.example with random TEACHER_SESSION_SECRET"
fi

chmod +x "$APP_DIR/deploy/oracle/backup.sh"

# 5. Install daily 03:00 UTC SQLite backup cron job
CRON_CMD="0 3 * * * $APP_DIR/deploy/oracle/backup.sh $APP_DIR >> $HOME/matrix-backups/backup.log 2>&1"
EXISTING_CRON="$(crontab -l 2>/dev/null || true)"
if ! echo "$EXISTING_CRON" | grep -Fq "$APP_DIR/deploy/oracle/backup.sh"; then
  (echo "$EXISTING_CRON"; echo "$CRON_CMD") | sed '/^$/d' | crontab -
  echo "==> Installed daily backup cron job (03:00 UTC)"
else
  echo "==> Backup cron job already installed"
fi

PUBLIC_IP="$(curl -fsS --max-time 5 https://ifconfig.me || echo '<YOUR_PUBLIC_IP>')"

cat <<EOF

==> Setup complete!

Next steps:
1. Edit $APP_DIR/.env and set:
   - ADMIN_PHONE=98XXXXXXXX
   - ADMIN_NAME=Dhruv
   - ADMIN_INITIAL_PASSWORD=<strong-password>
   - DOMAIN_NAME=${PUBLIC_IP}.sslip.io   (or your own domain pointing to ${PUBLIC_IP})

2. Add your Gemini API key(s) (one per line) to:
   $APP_DIR/scripts/api_keys.txt

3. Make sure Oracle Cloud VCN Security List allows Ingress:
   - TCP 80  from 0.0.0.0/0
   - TCP 443 from 0.0.0.0/0
   - UDP 443 from 0.0.0.0/0

4. Start the site (run 'newgrp docker' first if docker asks for permission):
   cd "$APP_DIR"
   docker compose -f docker-compose.oracle.yml up -d --build

5. Open https://${PUBLIC_IP}.sslip.io/teacher/login
   Login with ADMIN_PHONE + ADMIN_INITIAL_PASSWORD, connect WhatsApp QR once,
   and manage teachers/ReBAC permissions at /teacher/admin.
EOF
