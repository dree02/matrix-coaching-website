#!/usr/bin/env bash
set -euo pipefail

# WAL-safe online backup for SQLite DBs + test metadata/PDFs.
# Keeps last 14 daily backups in ~/matrix-backups/.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="${1:-$(cd "$SCRIPT_DIR/../.." && pwd)}"
BACKUP_ROOT="${BACKUP_ROOT:-$HOME/matrix-backups}"
STAMP="$(date -u +%Y%m%d_%H%M%S)"
DEST="$BACKUP_ROOT/$STAMP"

mkdir -p "$DEST"

python3 - "$APP_DIR" "$DEST" <<'PY'
import os
import sqlite3
import sys

app_dir, dest = sys.argv[1], sys.argv[2]

for rel in ("data/matrix.sqlite", "data/whatsapp-auth.sqlite"):
    src_path = os.path.join(app_dir, rel)
    if not os.path.isfile(src_path):
        continue
    out_path = os.path.join(dest, os.path.basename(rel))
    src = sqlite3.connect(src_path)
    dst = sqlite3.connect(out_path)
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()
    print(f"Backed up {rel} -> {out_path}")
PY

if [ -d "$APP_DIR/data/tests" ] || [ -d "$APP_DIR/public/tests" ]; then
  TAR_ITEMS=()
  [ -d "$APP_DIR/data/tests" ] && TAR_ITEMS+=("data/tests")
  [ -d "$APP_DIR/public/tests" ] && TAR_ITEMS+=("public/tests")
  tar -czf "$DEST/tests.tar.gz" -C "$APP_DIR" "${TAR_ITEMS[@]}"
  echo "Backed up tests -> $DEST/tests.tar.gz"
fi

if [ -f "$APP_DIR/.env" ]; then
  cp "$APP_DIR/.env" "$DEST/.env"
  chmod 600 "$DEST/.env"
fi

# Retain last 14 days
find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -mtime +14 -exec rm -rf {} +
echo "Backup complete: $DEST"
