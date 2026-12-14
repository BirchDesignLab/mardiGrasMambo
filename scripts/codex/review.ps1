<# Codex review of a branch against main, read-only. Usage: pwsh scripts/codex/review.ps1 [-Dir <worktree>] #>
param([string]$Dir = '.')
Push-Location $Dir
try { codex review -m gpt-6.2-sol --base main "Review for correctness bugs and breaks of the rules in AGENTS.md (public repo rules, units and spelling, offline budget). Report findings only; change nothing." }
finally { Pop-Location }
