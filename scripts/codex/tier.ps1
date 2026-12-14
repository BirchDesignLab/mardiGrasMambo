<# Shared: resolve a tier from tiers.json. Dot-source, then: $t = Get-Tier 'build' #>
function Get-Tier([string]$Name) {
  $cfg = Get-Content (Join-Path $PSScriptRoot 'tiers.json') -Raw | ConvertFrom-Json
  if (-not $Name) { $Name = $cfg.default }
  $t = $cfg.tiers.$Name
  if (-not $t) { throw "Unknown tier '$Name'. Tiers: $(($cfg.tiers.PSObject.Properties.Name) -join ', ')" }
  $t
}
