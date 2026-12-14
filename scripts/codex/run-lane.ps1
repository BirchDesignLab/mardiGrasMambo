<#
Run one lane on Codex, non-interactive, in its own git worktree.
Usage: pwsh scripts/codex/run-lane.ps1 -Name wave5-x -Brief path\to\brief.md [-Model <m>] [-Effort high]
Nothing is pushed or merged; review the branch, then push by hand.
#>
param(
  [Parameter(Mandatory)][string]$Name,
  [Parameter(Mandatory)][string]$Brief,
  [string]$Model = 'gpt-6.2-sol',
  [string]$Effort = 'high'
)
$ErrorActionPreference = 'Stop'
$repo = (git rev-parse --show-toplevel).Trim()
$tree = Join-Path (Split-Path $repo -Parent) "mardiGras-codex-$Name"
if (-not (Test-Path $tree)) { git -C $repo worktree add -b "codex/$Name" $tree main }
# AGENTS.md is untracked; carry it into the worktree.
Copy-Item (Join-Path $repo 'AGENTS.md') $tree -Force
$prompt = "Read AGENTS.md and CLAUDE.md first. Then do the lane brief below. Stay on branch codex/$Name. Do not push.`n`n" + (Get-Content $Brief -Raw)
$args = @('exec', '-C', $tree, '-s', 'workspace-write', '-c', "model_reasoning_effort=`"$Effort`"")
if ($Model) { $args += @('-m', $Model) }
$prompt | codex @args -
Write-Host "Done. Review: git -C $tree log main..HEAD; git -C $tree diff main"
