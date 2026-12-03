#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_FILE="$ROOT/Server/.env"
COMPOSE_FILE="$ROOT/docker-compose.oracle.yml"
if [[ $EUID -ne 0 ]]; then echo "Run with sudo: sudo bash deploy/oracle/setup.sh"; exit 1; fi
if [[ ! -f "$COMPOSE_FILE" ]]; then echo "Run from the checked-out ERP repository."; exit 1; fi
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y docker.io docker-compose-v2 openssl ca-certificates
systemctl enable --now docker
if [[ -e "$ENV_FILE" ]]; then echo "Existing Server/.env found; refusing to overwrite."; exit 1; fi
echo "Enter the Atlas SRV URI for the existing ERP database test (read hidden):"
read -r -s -p "MONGODB_URI: " MONGODB_URI; echo
if [[ "$MONGODB_URI" != mongodb://* && "$MONGODB_URI" != mongodb+srv://* ]]; then echo "Invalid MongoDB URI."; exit 1; fi
read -r -p "Public origin (e.g. http://PUBLIC_IP or https://erp.example.com): " PUBLIC_ORIGIN
if [[ -z "$PUBLIC_ORIGIN" ]]; then echo "Public origin required."; exit 1; fi
JWT_SECRET="$(openssl rand -hex 48)"
cat > "$ENV_FILE" <<EOF
MONGODB_URI=$MONGODB_URI
JWT_SECRET=$JWT_SECRET
PORT=5001
NODE_ENV=production
GST_STATE_CODE=23
SK_INVOICE_PREFIX=SK
NSB_INVOICE_PREFIX=NSB
CLIENT_ORIGINS=$PUBLIC_ORIGIN
ADMIN_NAME=Aditya
ACCOUNTANT_NAME=Lakhan
ADMIN_EMAIL=official.additya.singh@gmail.com
ACCOUNTANT_EMAIL=admin@skpackaging.com
EOF
chmod 600 "$ENV_FILE"; chown root:root "$ENV_FILE"
cd "$ROOT"
docker compose -f "$COMPOSE_FILE" up -d --build
docker compose -f "$COMPOSE_FILE" ps
echo "Health check: curl -fsS http://127.0.0.1/api/health"
