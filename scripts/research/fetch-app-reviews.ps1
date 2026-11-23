# Pulls public App Store customer reviews (Apple's RSS JSON feed, no key) for the parade apps
# studied on 11-23-26, so complaint themes rest on more than the few reviews a store page shows.
# Run: powershell -File scripts\research\fetch-app-reviews.ps1
# Output: private\reviews\<name>.json (one array of {date, rating, version, title, body}).
# That folder is gitignored: other people's review text is not republished in this repo.

$apps = @{
  'wdsu-parade-tracker' = '420840487'
  'wwl-parade-tracker'  = '6560116918'
  'parade-pal'          = '6477649023'   # the brief's id 1604642199 is dead (404)
  'wala-fox10-tracker'  = '1069096457'
}
$outDir = Join-Path $PSScriptRoot '..\..\private\reviews'
New-Item -ItemType Directory -Force $outDir | Out-Null

foreach ($name in $apps.Keys) {
  $id = $apps[$name]
  $all = @()
  foreach ($page in 1..10) {
    $url = "https://itunes.apple.com/us/rss/customerreviews/page=$page/id=$id/sortby=mostrecent/json"
    try { $r = Invoke-RestMethod -Uri $url -TimeoutSec 30 } catch { break }
    $entries = @($r.feed.entry)
    if (-not $r.feed.entry -or $entries.Count -eq 0) { break }
    foreach ($e in $entries) {
      if (-not $e.'im:rating') { continue }
      $all += [pscustomobject]@{
        date    = $e.updated.label
        rating  = [int]$e.'im:rating'.label
        version = $e.'im:version'.label
        title   = $e.title.label
        body    = $e.content.label
      }
    }
    Start-Sleep -Milliseconds 500
  }
  $all | ConvertTo-Json -Depth 4 | Out-File -Encoding utf8 (Join-Path $outDir "$name.json")
  $avg = if ($all.Count) { [math]::Round(($all | Measure-Object rating -Average).Average, 2) } else { 'n/a' }
  "{0}: {1} reviews, average {2}" -f $name, $all.Count, $avg
}
