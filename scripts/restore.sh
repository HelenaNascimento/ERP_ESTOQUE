#!/usr/bin/env bash
# Restaura um backup. ATENÇÃO: substitui os dados atuais. Uso: ./scripts/restore.sh backups/estoque-AAAA-MM-DD_HHMM.dump
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f "${1:-}" ] || { echo "Informe o arquivo .dump"; exit 1; }
read -r -p "Isso apaga os dados atuais e restaura $1. Continuar? (digite SIM) " ok
[ "$ok" = "SIM" ] || exit 1
docker compose exec -T db pg_restore -U estoque -d estoque --clean --if-exists --no-owner < "$1"
docker compose restart api
echo "Restaurado."
