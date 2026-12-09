#!/usr/bin/env bash
# Apaga o banco e recria os dados fictícios (volta a demonstração ao estado inicial, com datas atualizadas).
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose down -v
docker compose up -d --build
echo "Demonstração recriada. Aguarde ~20 s e abra http://localhost:8080"
