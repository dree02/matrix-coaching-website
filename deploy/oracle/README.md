# Matrix Academy — Oracle Cloud Always Free Setup (24×7, ₹0/mo)

Runs Next.js portal, SQLite DB (`data/matrix.sqlite`), ReBAC tuples, WhatsApp Baileys bot (`data/whatsapp-auth.sqlite`), Python AI grader, and Caddy auto-HTTPS on one Always Free VPS. **Your Mac does not need to stay on.**

---

## 1. Create Oracle Cloud Account
1. Go to https://www.oracle.com/cloud/free/ and sign up.
2. **Home region:** pick **India West (Mumbai)** or **India South (Hyderabad)** — cannot be changed later.
3. **Card verification:** Visa/Mastercard with international payments ON. Oracle puts a temporary ~$1 refundable auth hold to stop spam. Always Free resources cost **₹0**.

## 2. Create Always Free ARM VPS
In Oracle Console -> **Compute** -> **Instances** -> **Create instance**:
- **Image:** Ubuntu 24.04 (or 22.04) — `aarch64`
- **Shape:** `VM.Standard.A1.Flex` -> **2 OCPUs, 12 GB RAM** (current Always Free max: 1,500 OCPU-hr & 9,000 GB-hr/mo)
- **Networking:** Public IPv4 assigned
- **SSH keys:** Download the private key (`.key`) and save it safely (e.g. `~/.ssh/oracle_matrix.key`, `chmod 600`)
- **Boot volume:** 50–100 GB (Always Free includes 200 GB total)

> **Tip — "Out of capacity"?** ARM A1 is popular. Try another Availability Domain in your home region, retry later in the day, or temporarily use `VM.Standard.E2.1.Micro` (1 OCPU / 1 GB RAM; our setup script adds a 2 GB swapfile).

## 3. Open HTTP/HTTPS Ports in Oracle Firewall
Go to **Instance -> Subnet -> Security List -> Add Ingress Rules**:
| Source CIDR | Protocol | Dest Port | Purpose |
| --- | --- | --- | --- |
| `0.0.0.0/0` | TCP | `80` | Caddy HTTPS verification |
| `0.0.0.0/0` | TCP | `443` | HTTPS traffic |
| `0.0.0.0/0` | UDP | `443` | HTTP/3 (optional) |

(TCP `22` for SSH is open by default. Do **not** open port `3000` — Caddy proxies it internally.)

## 4. SSH In & Run Bootstrap Script
From your Mac terminal:
```bash
chmod 600 ~/.ssh/oracle_matrix.key
ssh -i ~/.ssh/oracle_matrix.key ubuntu@<PUBLIC_IP>
```

On the VPS:
```bash
git clone https://github.com/dree02/matrix-coaching-website.git
cd matrix-coaching-website
chmod +x deploy/oracle/setup-vps.sh
./deploy/oracle/setup-vps.sh
newgrp docker
```

*(If repo is private, clone with a GitHub fine-grained read-only token or SSH deploy key.)*

`setup-vps.sh` automatically:
- Installs Docker + Docker Compose v2 + `iptables-persistent`
- Adds a 2 GB swapfile (if none exists)
- Opens ports `80`/`443` in Oracle Ubuntu's `iptables` (before default `REJECT`)
- Creates `data/tests/`, `public/tests/`, empty `scripts/api_keys.txt`, and `.env` with a random `TEACHER_SESSION_SECRET`
- Schedules a daily `03:00 UTC` WAL-safe SQLite backup cron in `~/matrix-backups/` (keeps 14 days)

## 5. Fill `.env` & Gemini API Keys
```bash
nano .env
```
Set:
```env
ADMIN_PHONE=98XXXXXXXX
ADMIN_NAME=Dhruv
ADMIN_INITIAL_PASSWORD=YourStrongPasswordHere
DOMAIN_NAME=<PUBLIC_IP>.sslip.io
```
- **Zero-cost HTTPS with no domain:** `<PUBLIC_IP>.sslip.io` automatically resolves to your IP, and Caddy grabs a free Let's Encrypt cert.
- **Custom domain later:** Point an `A` record to `<PUBLIC_IP>`, update `DOMAIN_NAME`, and restart `caddy`.

Paste Gemini API key(s), one per line:
```bash
nano scripts/api_keys.txt
chmod 600 scripts/api_keys.txt
```

## 6. Build & Launch
```bash
docker compose -f docker-compose.oracle.yml up -d --build
```
Check status & logs:
```bash
docker compose -f docker-compose.oracle.yml ps
docker compose -f docker-compose.oracle.yml logs -f caddy matrix-portal
```

## 7. First Login & Setup
1. Visit `https://<DOMAIN_NAME>/teacher/login`
2. Sign in with `ADMIN_PHONE` + `ADMIN_INITIAL_PASSWORD`
3. Open **WhatsApp Bot** -> scan QR once from the coaching WhatsApp number (auto-persists in `data/whatsapp-auth.sqlite`)
4. Open **Admin Console** (`/teacher/admin`) -> create teacher accounts & assign branch/test ReBAC tuples

*(Optional — copy existing local test data from your Mac; do **not** copy `whatsapp-auth.sqlite`, just scan QR fresh on VPS):*
```bash
scp -i ~/.ssh/oracle_matrix.key -r "/Users/dhruvrawat/Desktop/My Work/matrix-coaching-website/data/tests" ubuntu@<PUBLIC_IP>:~/matrix-coaching-website/data/
scp -i ~/.ssh/oracle_matrix.key -r "/Users/dhruvrawat/Desktop/My Work/matrix-coaching-website/public/tests" ubuntu@<PUBLIC_IP>:~/matrix-coaching-website/public/
```

## 8. Updating Later
```bash
cd ~/matrix-coaching-website
git pull origin main
docker compose -f docker-compose.oracle.yml up -d --build
```
All data (`data/matrix.sqlite`, `data/whatsapp-auth.sqlite`, `data/tests/`, `public/tests/`, Caddy certs) stays intact across rebuilds.

## 9. Backups & Idle Policy Notes
- **Manual backup anytime:** `./deploy/oracle/backup.sh`
- **Backup folder:** `~/matrix-backups/<timestamp>/` (contains `matrix.sqlite`, `whatsapp-auth.sqlite`, `tests.tar.gz`, `.env`)
- **Idle instance reclaim:** Oracle may warn/reclaim Always Free VMs that stay under 20% CPU, RAM, and network for 7 straight days. Keep backups off-box occasionally (`scp -r ubuntu@<PUBLIC_IP>:~/matrix-backups ./`) or upgrade to **Pay-As-You-Go** (still ₹0 inside Always Free limits, avoids idle reclaim) only if you want zero reclaim risk.
