# Backup no Windows (PowerShell). Uso: .\scripts\backup.ps1
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
New-Item -ItemType Directory -Force -Path backups | Out-Null
$arq = "backups/estoque-$(Get-Date -Format yyyy-MM-dd_HHmm).dump"
docker compose exec -T db pg_dump -U estoque -d estoque -Fc -f /tmp/backup.dump
docker compose cp db:/tmp/backup.dump $arq
docker compose exec -T db rm -f /tmp/backup.dump
Write-Host "Backup criado: $arq"
Get-ChildItem backups -Filter "estoque-*.dump" | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-30) } | Remove-Item
