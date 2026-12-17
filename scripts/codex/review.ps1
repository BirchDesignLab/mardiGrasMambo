<# Codex review of a branch against main (rules come from AGENTS.md, which codex review reads; --base cannot take a custom prompt).
   Usage: powershell -File scripts/codex/review.ps1 [-Dir <worktree>] [-Tier review] #>
param([string]$Dir = '.', [string]$Tier = 'review')
. (Join-Path $PSScriptRoot 'tier.ps1')
$t = Get-Tier $Tier
$repo = (git rev-parse --show-toplevel).Trim()
if (-not (Test-Path (Join-Path $Dir 'AGENTS.md'))) { Copy-Item (Join-Path $repo 'AGENTS.md') $Dir }
Push-Location $Dir
try { codex review -c "model=$($t.model)" -c "model_reasoning_effort=$($t.effort)" -c 'approval_policy="never"' --base main }
finally { Pop-Location }
