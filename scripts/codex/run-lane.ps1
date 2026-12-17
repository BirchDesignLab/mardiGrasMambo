<#
Run one lane on Codex in its own git worktree, through the lane engine's `brief` command.
Usage: powershell -File scripts/codex/run-lane.ps1 -Name wave5-x -Brief path\to\brief.md -Engine <engine checkout> [-Tier <name in tiers.json>] [-Cap <n>]
-Engine defaults to the LANE_ENGINE environment variable.
Tiers (model, effort, sandbox) live in tiers.json. A read-only tier runs with --read-only.
The engine checks the usage window first and commits a writable lane's work. Nothing is pushed or merged.
#>
param(
  [Parameter(Mandatory)][string]$Name,
  [Parameter(Mandatory)][string]$Brief,
  [string]$Tier,
  [string]$Engine = $env:LANE_ENGINE,
  [int]$Cap = 1
)
$ErrorActionPreference = 'Stop'
if (-not $Engine) { throw "Give -Engine or set LANE_ENGINE to the engine's checkout." }
. (Join-Path $PSScriptRoot 'tier.ps1')
$t = Get-Tier $Tier
$repo = (git rev-parse --show-toplevel).Trim()
$briefText = Get-Content $Brief -Raw
$tree = Join-Path (Split-Path $repo -Parent) "mardiGras-codex-$Name"
if (-not (Test-Path $tree)) { git -C $repo worktree add -b "codex/$Name" $tree main }
# AGENTS.md is untracked and ignored, so carrying it in leaves the tree clean (the engine refuses a dirty one).
Copy-Item (Join-Path $repo 'AGENTS.md') $tree -Force
# CLAUDE.md is gitignored, so the worktree has none: point at the main checkout's copy.
$claude = Join-Path $repo 'CLAUDE.md'
$prompt = "Read AGENTS.md first, then CLAUDE.md at $claude (the worktree has no copy). Then do the lane brief below. Stay on branch codex/$Name. Do not push.`n`n" + $briefText
$eargs = @('run', '-s', 'engine', '--', 'brief', '-', '--on', 'codex', '--repo', $tree, '--cap', $Cap, '--model', $t.model, '--effort', $t.effort, '--name', "mambo $Name")
if ($t.sandbox -eq 'read-only') { $eargs += '--read-only' }
Write-Host "Lane $Name on $($t.model), effort $($t.effort), sandbox $($t.sandbox), cap $Cap"
if ($t.sandbox -eq 'read-only') { Write-Host "Read-only tier: the lane can read and report but cannot change a file." }
Push-Location $Engine
try { $prompt | npm @eargs } finally { Pop-Location }
if ($LASTEXITCODE) { Write-Host "The engine stopped with exit $LASTEXITCODE; its message above says why." }
Write-Host "Review: git -C $tree log main..HEAD; git -C $tree diff main"
