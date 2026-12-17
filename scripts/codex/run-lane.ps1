<#
Run one lane on Codex, non-interactive, in its own git worktree.
Usage: pwsh scripts/codex/run-lane.ps1 -Name wave5-x -Brief path\to\brief.md [-Tier <name in tiers.json, e.g. astra-high or luna-medium>]
Tiers (model, effort, sandbox) live in tiers.json. Nothing is pushed or merged.
#>
param(
  [Parameter(Mandatory)][string]$Name,
  [Parameter(Mandatory)][string]$Brief,
  [string]$Tier
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'tier.ps1')
$t = Get-Tier $Tier
$repo = (git rev-parse --show-toplevel).Trim()
$tree = Join-Path (Split-Path $repo -Parent) "mardiGras-codex-$Name"
if (-not (Test-Path $tree)) { git -C $repo worktree add -b "codex/$Name" $tree main }
# AGENTS.md is untracked; carry it into the worktree.
Copy-Item (Join-Path $repo 'AGENTS.md') $tree -Force
# CLAUDE.md is gitignored, so the worktree has none: point at the main checkout's copy.
$claude = Join-Path $repo 'CLAUDE.md'
$prompt = "Read AGENTS.md first, then CLAUDE.md at $claude (the worktree has no copy). Then do the lane brief below. Stay on branch codex/$Name. Do not push.`n`n" + (Get-Content $Brief -Raw)
# exec cannot show an approval prompt: with the default policy it refuses each request without a word.
# "never" makes the refusal plain, so the lane stops and says what it could not do.
$cargs = @('exec', '-C', $tree, '--add-dir', (Join-Path $repo '.git'), '-m', $t.model, '-s', $t.sandbox, '-c', "model_reasoning_effort=`"$($t.effort)`"", '-c', 'approval_policy="never"')
Write-Host "Lane $Name on $($t.model), effort $($t.effort), sandbox $($t.sandbox)"
if ($t.sandbox -eq 'read-only') { Write-Host "Read-only tier: the lane can read and report but cannot change a file." }
$prompt | codex @cargs -
Write-Host "Done. Review: git -C $tree log main..HEAD; git -C $tree diff main"
