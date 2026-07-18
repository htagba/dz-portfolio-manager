# ============================================================
# vps-sync-github.ps1 — à exécuter SUR LE VPS (Windows)
# ------------------------------------------------------------
# Pousse le fichier JSON exporté par l'EA vers un dépôt GitHub
# toutes les X minutes. L'app web lit ensuite le fichier via
# l'URL "raw.githubusercontent.com" (CORS autorisé par GitHub).
#
# PRÉREQUIS (une seule fois, sur le VPS) :
#   1. Installer Git : winget install Git.Git
#   2. Cloner ton dépôt :  git clone https://github.com/TONCOMPTE/dz-portfolio-data.git C:\dz-data
#      (dépôt séparé conseillé pour les données, ou le même dépôt que l'app)
#   3. Configurer l'authentification (token) :
#      git config --global credential.helper store
#      puis faire un premier "git push" manuel pour saisir le token.
#   4. Adapter les 2 chemins ci-dessous.
#   5. Planifier ce script (Planificateur de tâches Windows, toutes les 5 min) :
#      powershell -ExecutionPolicy Bypass -File C:\dz-data\vps-sync-github.ps1
# ============================================================

# --- À ADAPTER ---------------------------------------------------
# Chemin du JSON écrit par l'EA (dossier commun MetaTrader) :
$SourceJson = "$env:APPDATA\MetaQuotes\Terminal\Common\Files\darwinex_report.json"
# Dossier du dépôt Git cloné sur le VPS :
$RepoDir    = "C:\dz-data"
# -----------------------------------------------------------------

if (-not (Test-Path $SourceJson)) {
    Write-Host "JSON introuvable : $SourceJson"
    exit 1
}

Copy-Item $SourceJson (Join-Path $RepoDir "darwinex_report.json") -Force

Set-Location $RepoDir
git add darwinex_report.json
$changes = git status --porcelain
if ($changes) {
    git commit -m ("report " + (Get-Date -Format "yyyy-MM-dd HH:mm")) --quiet
    git push --quiet
    Write-Host "Rapport publié."
} else {
    Write-Host "Aucun changement."
}
