#requires -Version 7.0
# Local release preparation and verification; never automatically publish.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('PrepareManual','Prepare','VerifyDraft','VerifyPublished')][string]$Mode,
    [ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version,
    [ValidateSet('Legacy','TwoFiles')][string]$AssetContract='Legacy',
    [ValidateSet('Entry','Create','Verify')][string]$Stage,
    [long]$ReleaseId,
    [string]$CreatedSnapshot,
    [string]$EvidenceDir='evidence',
    [ValidatePattern('^\d+\.\d+\.\d+$')][string]$FromVersion,
    [string]$ChangeNotes,
    [string]$Commit,
    [int]$SchemaVersion,
    [long]$VerifyRunId,
    [long]$PagesRunId,
    [ValidatePattern('^[0-9a-fA-F]{64}$')][string]$ExpectedPdfSha256,
    [ValidatePattern('^[0-9a-fA-F]{64}$')][string]$ExpectedZipSha256,
    [ValidatePattern('^docs/manual/[A-Za-z0-9_-]+\.pdf$')][string]$ManualPath,
    [string]$RepoDir = '.',
    [switch]$IncludeJsonConverter,
    [switch]$AllowMutablePublishedRelease
)
$ErrorActionPreference = 'Stop'
if ($AssetContract -eq 'TwoFiles') {
    if (!$Stage -or $Mode -eq 'PrepareManual' -or $PSBoundParameters.ContainsKey('Version') -or
        $PSBoundParameters.ContainsKey('FromVersion') -or $PSBoundParameters.ContainsKey('ChangeNotes') -or
        $PSBoundParameters.ContainsKey('SchemaVersion') -or $PSBoundParameters.ContainsKey('VerifyRunId') -or
        $PSBoundParameters.ContainsKey('PagesRunId') -or $PSBoundParameters.ContainsKey('ExpectedPdfSha256') -or
        $PSBoundParameters.ContainsKey('ExpectedZipSha256') -or $PSBoundParameters.ContainsKey('ManualPath') -or
        $PSBoundParameters.ContainsKey('IncludeJsonConverter') -or $PSBoundParameters.ContainsKey('AllowMutablePublishedRelease')) {
        throw 'TwoFiles rejects legacy inputs.'
    }
    & (Join-Path $PSScriptRoot 'release-flow.ps1') -Stage $Stage -Mode $Mode -Commit $Commit -ReleaseId $ReleaseId -CreatedSnapshot $CreatedSnapshot -RepoDir $RepoDir -EvidenceDir $EvidenceDir
    return
}
if ($Mode -eq 'Prepare') { throw 'Legacy Prepare retired; use the approved TwoFiles workflow.' }
if (!$Version) { throw 'Specify legacy version.' }
if ($Stage -or $ReleaseId -or $CreatedSnapshot) { throw 'TwoFiles inputs are not allowed in legacy mode.' }
if ($Mode -eq 'PrepareManual') {
    if (!$FromVersion) { throw 'Specify -FromVersion for manual preparation.' }
    & (Join-Path $PSScriptRoot 'prepare-manual.ps1') -Version $Version -FromVersion $FromVersion -RepoDir $RepoDir -ChangeNotes $ChangeNotes
    return
}
if ($Commit -notmatch '^[0-9a-fA-F]{40}$' -or $SchemaVersion -lt 1 -or $VerifyRunId -le 0 -or $PagesRunId -le 0 -or !$ExpectedPdfSha256) {
    throw 'Specify approved commit, schema, CI and Pages run IDs, and PDF SHA-256.'
}
if ($Mode -eq 'VerifyPublished' -and !$ExpectedZipSha256) { throw 'Specify the approved draft ZIP SHA-256.' }
 . (Join-Path $PSScriptRoot 'release-contract.ps1')
$repo = (Get-ReleaseIdentity).repo
$tag = "v$Version"
$Commit = $Commit.ToLowerInvariant()
$RepoDir = (Resolve-Path -LiteralPath $RepoDir).Path
if (!$ManualPath) { $ManualPath = 'docs/manual/manual-v' + ($Version -replace '\.','') + '.pdf' }
function Run([string]$Exe,[string[]]$Arguments) {
    & $Exe @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Exe failed (exit $LASTEXITCODE)." }
}
function Api([string]$Path) {
    Run 'gh' @('api','--hostname','github.com',$Path) | Out-String | ConvertFrom-Json
}
function Hash([string]$Path) {
    (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}
function Releases {
    $pages = Run 'gh' @('api','--hostname','github.com','--paginate','--slurp',"repos/$repo/releases?per_page=100") | Out-String | ConvertFrom-Json -NoEnumerate
    foreach ($page in $pages) { foreach ($rel in $page) { if ($rel.tag_name -ceq $tag) { $rel } } }
}
function Tags {
    Api "repos/$repo/git/matching-refs/tags/$tag" | Where-Object { $_.ref -ceq "refs/tags/$tag" }
}
function Assert-Main {
    if ((Api "repos/$repo/branches/main").commit.sha -ne $Commit) { throw 'Remote main differs from approved commit.' }
}
function Assert-Run([long]$Id,[string]$Path) {
    $run = Api "repos/$repo/actions/runs/$Id"
    if ($run.head_sha -ne $Commit -or $run.head_branch -ne 'main' -or $run.event -ne 'push' -or
        $run.path -ne $Path -or $run.status -ne 'completed' -or $run.conclusion -ne 'success') {
        throw "Run $Id does not verify the approved main commit and workflow."
    }
}
function Assert-Blob([string]$Path,[string]$GitPath) {
    $actual = (Run 'git' @('-C',$RepoDir,'hash-object','--no-filters',$Path) | Out-String).Trim()
    $expected = (Run 'git' @('-C',$RepoDir,'rev-parse',($Commit + ':' + $GitPath)) | Out-String).Trim()
    if ($actual -ne $expected) { throw "File differs from Git blob: $GitPath" }
}
function Assert-Zip([string]$Path,[hashtable]$Expected) {
    $archive = [IO.Compression.ZipFile]::OpenRead($Path)
    try {
        if ($archive.Entries.Count -ne $Expected.Count) { throw 'Unexpected ZIP entry count.' }
        $seen = @{}
        foreach ($entry in $archive.Entries) {
            if (!$Expected.ContainsKey($entry.FullName) -or $seen.ContainsKey($entry.FullName)) { throw "Unexpected or duplicate ZIP entry: $($entry.FullName)" }
            $seen[$entry.FullName] = $true
            $stream = $entry.Open()
            try { $digest = (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash.ToLowerInvariant() }
            finally { $stream.Dispose() }
            if ($digest -ne $Expected[$entry.FullName]) { throw "ZIP content mismatch: $($entry.FullName)" }
        }
    } finally { $archive.Dispose() }
}
function Assert-ReleaseAssets($Release,[hashtable]$Expected,[string]$ZipName,[string]$ZipHash,[string]$ApprovedCommit,[switch]$LegacyNotes) {
    $names = @($Expected.Keys) + @($ZipName)
    $assets = @($Release.assets)
    if ($assets.Count -ne $names.Count) { throw 'Unexpected Release asset count.' }
    if (!$LegacyNotes -and $Release.body -notmatch ('(?m)^Commit: ' + [regex]::Escape($ApprovedCommit) + '\s*$')) { throw 'Missing approved commit in notes.' }
    $remoteHashes = @{}
    foreach ($asset in $assets) {
        if ($names -cnotcontains $asset.name -or $remoteHashes.ContainsKey($asset.name) -or $asset.state -ne 'uploaded') { throw "Unexpected asset: $($asset.name)" }
        if ($asset.digest -cnotmatch '^sha256:([0-9a-f]{64})$') { throw "Missing digest: $($asset.name)" }
        $digest = $Matches[1]
        $line = '(?m)^- ' + [regex]::Escape($asset.name) + '[ \t]+' + [regex]::Escape($digest) + '[ \t]*\r?$'
        if ($LegacyNotes) {
            # 旧3添付の本文はv1.0.0/1.0.1で表記が異なる。従来の照合条件を維持。
            if ($Release.body -notmatch [regex]::Escape($digest)) { throw "Missing digest in notes: $($asset.name)" }
        } elseif ($Release.body -cnotmatch $line) { throw "Missing file-specific digest in notes: $($asset.name)" }
        $remoteHashes[$asset.name] = $digest
    }
    foreach ($name in $Expected.Keys) {
        if ($remoteHashes[$name] -ne $Expected[$name]) { throw "Release digest differs from approved file: $name" }
    }
    if ($ZipHash -and $remoteHashes[$ZipName] -ne $ZipHash.ToLowerInvariant()) { throw 'Release ZIP differs from approved draft.' }
    return $remoteHashes
}

function Assert-DownloadedAssets([string]$Directory,[hashtable]$Hashes) {
    $entries = @(Get-ChildItem -LiteralPath $Directory -Force)
    if ($entries.Count -ne $Hashes.Count) { throw 'Unexpected downloaded asset count.' }
    foreach ($entry in $entries) {
        if ($entry.PSIsContainer -or @($Hashes.Keys) -cnotcontains $entry.Name) { throw "Unexpected downloaded asset: $($entry.Name)" }
        if ((Hash $entry.FullName) -ne $Hashes[$entry.Name]) { throw "Downloaded SHA-256 mismatch: $($entry.Name)" }
    }
}
Get-Command git,gh -ErrorAction Stop | Out-Null
Assert-ReleaseRepository (Api "repos/$repo")
Assert-Run $VerifyRunId '.github/workflows/verify.yml'
Assert-Run $PagesRunId '.github/workflows/pages.yml'
$existing = @(Releases)
$refs = @(Tags)
if ($Mode -ne 'Prepare' -and $existing.Count -ne 1) { throw 'Expected one existing Release.' }
if ($Mode -eq 'VerifyDraft' -and $refs.Count -ne 0) {
    if ($refs.Count -ne 1 -or $refs[0].object.type -ne 'commit' -or $refs[0].object.sha -ne $Commit) { throw 'Unexpected existing draft tag; inspect manually.' }
}
# Fetch only the approved commit; do not change the working tree.
Run 'git' @('-C',$RepoDir,'fetch',"https://github.com/$repo.git",$Commit) | Out-Host
$root = Join-Path ([IO.Path]::GetTempPath()) ("otm-$tag-" + [guid]::NewGuid().ToString('N'))
[void](New-Item -ItemType Directory -Path $root)
Write-Host "Candidate and verification files: $root"
$sourceZip = Join-Path $root 'source.zip'
$converterName = 'org-transition-json-converter.html'
$sourcePaths = @('org-transition-maker.html',$ManualPath,'CHANGELOG.md')
if ($IncludeJsonConverter) {
    if ($SchemaVersion -ne 7) { throw 'JSON converter is only for schema 7 releases.' }
    $sourcePaths += $converterName
}
# Keep the archived bytes identical to Git blobs, including on Windows with core.autocrlf enabled.
Run 'git' (@('-C',$RepoDir,'-c','core.autocrlf=false','archive','--format=zip',"--output=$sourceZip",$Commit) + $sourcePaths) | Out-Host
$src = Join-Path $root 'source'
Expand-Archive -LiteralPath $sourceZip -DestinationPath $src
$dist = Join-Path $root 'dist'
[void](New-Item -ItemType Directory -Path $dist)
$htmlName = 'org-transition-maker.html'
$pdfName = Split-Path -Leaf $ManualPath
$zipName = "org-transition-maker-$tag.zip"
$html = Join-Path $dist $htmlName
$pdf = Join-Path $dist $pdfName
$zip = Join-Path $dist $zipName
Copy-Item -LiteralPath (Join-Path $src $htmlName) -Destination $html
Copy-Item -LiteralPath (Join-Path $src $ManualPath) -Destination $pdf
Assert-Blob $html $htmlName
Assert-Blob $pdf $ManualPath
$markup = Get-Content -LiteralPath $html -Raw -Encoding UTF8
$v = [regex]::Escape($Version)
if ($markup -notmatch "(?m)^\s*Version $v\s*$" -or $markup -notmatch "(?m)^const APP_VERSION = '$v';" -or
    $markup -notmatch "(?m)^const SCHEMA_VERSION = $SchemaVersion;") { throw 'HTML version/schema mismatch.' }
if ((Hash $pdf) -ne $ExpectedPdfSha256) { throw 'PDF differs from approved PDF.' }
$signature = [byte[]]::new(5)
$stream = [IO.File]::OpenRead($pdf)
try { if ($stream.Read($signature,0,5) -ne 5 -or [Text.Encoding]::ASCII.GetString($signature) -ne '%PDF-') { throw 'Invalid PDF signature.' } }
finally { $stream.Dispose() }
$expected = @{}
$expected[$htmlName] = Hash $html
$expected[$pdfName] = Hash $pdf
# ZIPの期待集合は従来の2ファイル。Release添付だけを拡張する。
$releaseExpected = $expected.Clone()
$uploadPaths = @($html,$pdf,$zip)
if ($IncludeJsonConverter) {
    $converter = Join-Path $dist $converterName
    Copy-Item -LiteralPath (Join-Path $src $converterName) -Destination $converter
    Assert-Blob $converter $converterName
    $releaseExpected[$converterName] = Hash $converter
    $uploadPaths += $converter
}
if ($existing.Count -ne 1) { throw 'Expected one Release; inspect manually.' }
$release = $existing[0]
if ($release.tag_name -cne $tag -or $release.target_commitish -ne $Commit -or $release.prerelease -or
    ($Mode -eq 'VerifyPublished' -and $release.draft) -or ($Mode -ne 'VerifyPublished' -and !$release.draft)) {
    throw 'Release metadata mismatch. Do not publish or overwrite.'
}
if ($Mode -eq 'VerifyPublished') {
    $refs = @(Tags)
    if ($refs.Count -ne 1) { throw 'Published tag not found.' }
    $object = $refs[0].object
    if ($object.type -eq 'tag') { $object = (Api "repos/$repo/git/tags/$($object.sha)").object }
    if ($object.type -ne 'commit' -or $object.sha -ne $Commit) { throw 'Published tag target mismatch.' }
    if ($release.immutable -ne $true -and !$AllowMutablePublishedRelease) { throw 'Published Release not immutable; review policy.' }
}
$names = @($releaseExpected.Keys) + @($zipName)
$remoteHashes = Assert-ReleaseAssets $release $releaseExpected $zipName $ExpectedZipSha256 $Commit -LegacyNotes:($SchemaVersion -lt 7 -and !$IncludeJsonConverter)
$download = Join-Path $root 'download'
[void](New-Item -ItemType Directory -Path $download)
Run 'gh' @('release','download',$tag,'--repo',('github.com/'+$repo),'--dir',$download) | Out-Host
Assert-DownloadedAssets $download $remoteHashes
Assert-Zip (Join-Path $download $zipName) $expected
$remoteHashes.GetEnumerator() | Sort-Object Name | Format-Table -AutoSize
Write-Host "Verified: $($release.html_url) / target: $Commit / draft: $($release.draft) / immutable: $($release.immutable)"
Write-Host 'No publication, tag changes or asset overwrite performed by this script.'
if ($Mode -ne 'VerifyPublished') { Write-Host 'Check Release immutability setting and obtain administrator approval before publishing separately.' }
