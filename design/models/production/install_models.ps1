param([switch]$RecordApproval)
$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..\..')).Path
$expectedRepo = 'C:\Users\Ido\Documents\GitHub\Games\HackNSlash'
if ($repoRoot -ne $expectedRepo) { throw "Unexpected repository root: $repoRoot" }
$target = [System.IO.Path]::GetFullPath((Join-Path $repoRoot 'public\models'))
if ($target -ne (Join-Path $expectedRepo 'public\models')) { throw 'Target safety check failed.' }
$contract = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot '..\contract.json') | ConvertFrom-Json
$audit = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'validation.json') | ConvertFrom-Json
if ($audit.summary.models -ne 14 -or $audit.summary.passed -ne 14 -or $audit.summary.failed -ne 0) {
    throw 'Installation requires a current 14/14 passing binary audit.'
}
# Verification is run separately immediately before installation; preserve any existing, different file.
foreach ($model in $contract.models) {
    if ($model.file -notmatch '^[a-z]+\.glb$') { throw "Invalid filename: $($model.file)" }
    $source = Join-Path $PSScriptRoot ('glb\' + $model.file)
    if (-not (Test-Path -LiteralPath $source -PathType Leaf)) { throw "Missing source: $source" }
    $checked = @($audit.models | Where-Object { $_.id -eq $model.id })
    if ($checked.Count -ne 1 -or $checked[0].status -ne 'pass' -or (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash.ToLowerInvariant() -ne $checked[0].sha256) {
        throw "Missing or stale validation: $source"
    }
    $dest = Join-Path $target $model.file
    if ((Test-Path -LiteralPath $dest) -and ((Get-FileHash -LiteralPath $source).Hash -ne (Get-FileHash -LiteralPath $dest).Hash)) {
        throw "Existing different model would be overwritten: $dest"
    }
}
New-Item -ItemType Directory -Force -Path $target | Out-Null
foreach ($model in $contract.models) {
    $source = Join-Path $PSScriptRoot ('glb\' + $model.file)
    $dest = Join-Path $target $model.file
    Copy-Item -LiteralPath $source -Destination $dest -Force
    if ((Get-FileHash -LiteralPath $source).Hash -ne (Get-FileHash -LiteralPath $dest).Hash) { throw "Hash mismatch: $dest" }
}
if ($RecordApproval) {
    $decisions = Join-Path $repoRoot 'design\decisions.md'
    $marker = '## 2026-09-26 - Original model concept approval'
    if (-not (Select-String -LiteralPath $decisions -SimpleMatch $marker -Quiet)) {
        $entry = @'

## 2026-09-26 - Original model concept approval

The user approved all 14 newly generated model concept sheets and explicitly authorized creating the full 3D models from them. Build original meshes; do not reuse the low-quality reference GLBs. Keep the existing contract's rigid joints, anchors, palette, dimensions and budgets. The sheets and approval are recorded in `design/models/production/`. Deliver GLBs in `public/models/`; game-side loading remains separate work.
'@
        Add-Content -LiteralPath $decisions -Value $entry -Encoding utf8
    }
}
Write-Output "Installed $($contract.models.Count) models into $target; all copied hashes match."
