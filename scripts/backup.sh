#!/usr/bin/env bash
# Backup do banco (pg_dump, formato custom). Uso: ./scripts/backup.sh
# Guarda em ./backups e apaga arquivos com mais de 30 dias.
# Em produção: agendar no cron (ex.: 0 3 * * * /opt/estoque/scripts/backup.sh) e copiar para fora da VM, criptografado.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p backups
ARQ="backups/estoque-$(date +%Y-%m-%d_%H%M).dump"
docker compose exec -T db pg_dump -U estoque -d estoque -Fc > "$ARQ.parcial"
mv "$ARQ.parcial" "$ARQ"
echo "Backup criado: $ARQ ($(du -h "$ARQ" | cut -f1))"
find backups -name 'estoque-*.dump' -mtime +30 -delete
