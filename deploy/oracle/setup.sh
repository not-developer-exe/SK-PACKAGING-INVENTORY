#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_FILE="$ROOT/Server/.env"
ROOT_ENV="$ROOT/.env"
COMPOSE_FILE="$ROOT/docker-compose.oracle.yml"
if [[ $EUID -ne 0 ]]; then echo "Run with sudo: sudo bash deploy/oracle/setup.sh"; exit 1; fi
if [[ ! -f "$COMPOSE_FILE" ]]; then echo "Run from the checked-out ERP repository."; exit 1; fi
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y docker.io docker-compose-v2 openssl ca-certificates
systemctl enable --now docker
if [[ -e "$ENV_FILE" || -e "$ROOT_ENV" ]]; then echo "Existing env file found; refusing to overwrite."; exit 1; fi
echo "Enter the Atlas SRV URI for the existing ERP database test (read hidden):"
read -r -s -p "MONGODB_URI: " MONGODB_URI; echo
if [[ "$MONGODB_URI" != mongodb://* && "$MONGODB_URI" != mongodb+srv://* ]]; then echo "Invalid MongoDB URI."; exit 1; fi
read -r -p "ERP domain (e.g. erp.example.com or your free DuckDNS hostname): " ERP_DOMAIN
if [[ -z "$ERP_DOMAIN" || "$ERP_DOMAIN" == *://* || "$ERP_DOMAIN" == */* ]]; then echo "Enter a hostname only, without https:// or paths."; exit 1; fi
JWT_SECRET="$(openssl rand -hex 48)"
cat > "$ENV_FILE" <<EOF
MONGODB_URI=$MONGODB_URI
JWT_SECRET=$JWT_SECRET
PORT=5001
NODE_ENV=production
GST_STATE_CODE=23
SK_INVOICE_PREFIX=SK
NSB_INVOICE_PREFIX=NSB
CLIENT_ORIGINS=https://$ERP_DOMAIN
ADMIN_NAME=Aditya
ACCOUNTANT_NAME=Lakhan
ADMIN_EMAIL=official.additya.singh@gmail.com
ACCOUNTANT_EMAIL=admin@skpackaging.com
EOF
cat > "$ROOT_ENV" <<EOF
ERP_DOMAIN=$ERP_DOMAIN
EOF
chmod 600 "$ENV_FILE" "$ROOT_ENV"; chown root:root "$ENV_FILE" "$ROOT_ENV"
cd "$ROOT"
docker compose -f "$COMPOSE_FILE" up -d --build
docker compose -f "$COMPOSE_FILE" ps
echo "HTTPS URL: https://$ERP_DOMAIN"
echo "Health check: curl -fsS https://$ERP_DOMAIN/api/health"
