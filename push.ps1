# push.ps1 — One command to commit and deploy everything
# Usage: .\push.ps1 "your commit message"
# If no message given, uses "update" as default

param([string]$msg = "update")

Set-Location $PSScriptRoot

Write-Host "`n🔍 Running checks first..." -ForegroundColor Cyan
node checks/all.mjs
if ($LASTEXITCODE -ne 0) {
  Write-Host "`n❌ Checks failed — fix them before pushing!" -ForegroundColor Red
  exit 1
}

Write-Host "`n✅ Checks passed! Pushing to GitHub..." -ForegroundColor Green
git add .
git commit -m $msg
git push

if ($LASTEXITCODE -eq 0) {
  Write-Host "`n🚀 Deployed! Live in ~30 seconds at:" -ForegroundColor Green
  Write-Host "   https://dax-dhameliya.github.io/anti-slop-starter/" -ForegroundColor Yellow
} else {
  Write-Host "`n❌ Push failed. Check your internet connection." -ForegroundColor Red
}
