<# Codex review of a branch against main. Usage: pwsh scripts/codex/review.ps1 [-Dir <worktree>] [-Tier review] #>
param([string]$Dir = '.', [string]$Tier = 'review')
. (Join-Path $PSScriptRoot 'tier.ps1')
$t = Get-Tier $Tier
Push-Location $Dir
try { codex review -m $t.model -c "model_reasoning_effort=`"$($t.effort)`"" --base main "Review for correctness bugs and breaks of the rules in AGENTS.md (public repo rules, units and spelling, offline budget). Report findings only; change nothing." }
finally { Pop-Location }
