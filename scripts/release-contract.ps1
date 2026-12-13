# Pure checks for the new two-asset release contract. No remote mutations.
# Dot-source from the release entry point and the non-destructive tests.
# #164: fixed current identity and a single historical read-only approval scope.
function Get-ReleaseIdentity {
    @{repo='rma-mylab/org-transition-maker';repositoryId='1480648367';ownerId='235097729';serverUrl='https://github.com';recordedBy='rma-mylab'}
}
function Assert-ReleaseRepository($Repository) {
    $i=Get-ReleaseIdentity
    if(!$Repository -or $Repository.full_name -cne $i.repo -or [string]$Repository.id -cne $i.repositoryId -or [string]$Repository.owner.id -cne $i.ownerId) { throw 'Repository identity mismatch.' }
}
function Test-LegacyApprovalScope([int]$Issue,[string]$Tag,[string]$Commit,[string]$PlanBlob,[long]$ReleaseId) {
    $Issue -eq 155 -and $Tag -ceq 'v2.1.0' -and $Commit -ceq '27ff6883b11c71789db69725fc090cfe52f59363' -and $PlanBlob -ceq '8819fc53810dbcabe97236d7beabfa3559f11ff8' -and $ReleaseId -eq 474676212
}
function Read-ReleasePlan([string]$Json) {
    $doc = [System.Text.Json.JsonDocument]::Parse($Json)
    try {
        if ($doc.RootElement.ValueKind -ne [System.Text.Json.JsonValueKind]::Object) { throw 'Release plan must be an object.' }
        $keys = @('version','schema','manualPath','manualVersion','manualSha256','flowContract','managementIssue','manualReason','manualApproval')
        $seen = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
        foreach ($p in $doc.RootElement.EnumerateObject()) {
            if ($keys -cnotcontains $p.Name -or !$seen.Add($p.Name)) { throw 'Unknown or duplicate release plan key.' }
            $numeric = $p.Name -cin @('schema','flowContract','managementIssue')
            if ($numeric) {
                if ($p.Value.ValueKind -ne [System.Text.Json.JsonValueKind]::Number) { throw 'Invalid numeric plan field.' }
                $n = 0
                if (!$p.Value.TryGetInt32([ref]$n) -or $n -lt 1) { throw 'Invalid numeric plan value.' }
            } elseif ($p.Value.ValueKind -ne [System.Text.Json.JsonValueKind]::String -or [string]::IsNullOrWhiteSpace($p.Value.GetString())) {
                throw 'Invalid string plan field.'
            }
        }
        if ($seen.Count -ne $keys.Count) { throw 'Incomplete release plan.' }
    } finally { $doc.Dispose() }
    $plan = ConvertFrom-Json -InputObject $Json -AsHashtable
    if ($plan.version -cnotmatch '^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$' -or
        $plan.manualVersion -cnotmatch '^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$' -or
        $plan.manualPath -cnotmatch '^docs/manual/[A-Za-z0-9_-]+\.pdf$' -or
        $plan.manualSha256 -cnotmatch '^[0-9a-f]{64}$' -or $plan.flowContract -ne 2) { throw 'Invalid release plan value.' }
    return $plan
}
function Get-TextSha256([string]$Value) {
    [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($Value))).ToLowerInvariant()
}
# 公開後の明示経路だけで全CRLFを元の承認LFと比較する。元hashは変更しない。
function Get-ReleaseBodyComparison($Release,[string]$BodyHash,[switch]$Published) {
    if($BodyHash -cnotmatch '^[0-9a-f]{64}$') { throw 'Invalid approved body hash.' }
    if($Published -and ($Release.draft -isnot [bool] -or $Release.draft -or
        $Release.prerelease -isnot [bool] -or $Release.prerelease -or
        $Release.immutable -isnot [bool] -or !$Release.immutable)) { throw 'Invalid published body comparison state.' }
    $body=[string]$Release.body
    $raw=Get-TextSha256 $body
    if($raw -ceq $BodyHash) { return @{rawHash=$raw;method='exact'} }
    if($Published -and $body.Contains("`r`n") -and $body -cnotmatch '(?<!\r)\n|\r(?!\n)' -and
        (Get-TextSha256 ($body.Replace("`r`n","`n"))) -ceq $BodyHash) {
        return @{rawHash=$raw;method='CRLF-only'}
    }
    throw 'Release body mismatch.'
}
function Assert-TwoAssets($Release,[hashtable]$Expected,[string]$BodyHash,[string]$Title,[switch]$Published) {
    $names = @('org-transition-maker.html','manual.pdf')
    if ($Expected.Count -ne 2 -or @($Expected.Keys | Where-Object { $_ -cnotin $names }).Count -ne 0) { throw 'Invalid expected asset set.' }
    if ($Release.name -cne $Title) { throw 'Release title mismatch.' }
    $null=Get-ReleaseBodyComparison $Release $BodyHash -Published:$Published
    $assets = @($Release.assets)
    if ($assets.Count -ne 2) { throw 'Expected exactly two assets.' }
    $seen = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    $ids = [System.Collections.Generic.HashSet[long]]::new()
    $snapshot = [ordered]@{}
    foreach ($asset in $assets) {
        $name = [string]$asset.name
        if ($name -cnotin $names -or !$seen.Add($name) -or $asset.state -cne 'uploaded' -or
            $asset.id -le 0 -or !$ids.Add([long]$asset.id) -or $asset.size -le 0 -or
            $asset.digest -cnotmatch '^sha256:[0-9a-f]{64}$') { throw 'Unexpected asset metadata.' }
        $digest = $asset.digest.Substring(7)
        if ($Expected[$name] -cnotmatch '^[0-9a-f]{64}$' -or $digest -cne $Expected[$name]) { throw 'Asset differs from approved bytes.' }
        $snapshot[$name] = [ordered]@{ id=[long]$asset.id; size=[long]$asset.size; digest=$asset.digest }
    }
    return $snapshot
}
function Assert-CandidateAssets($Actual,$Approved) {
    foreach ($name in @('org-transition-maker.html','manual.pdf')) {
        if (!$Actual[$name] -or !$Approved[$name] -or $Actual[$name].id -ne $Approved[$name].id -or
            $Actual[$name].size -ne $Approved[$name].size -or $Actual[$name].digest -cne $Approved[$name].digest) { throw 'Candidate asset changed.' }
    }
}
function Select-LatestSuccessfulRun($Runs,[string]$Commit,[string]$Path,[switch]$AllowManual) {
    $events = @('push')
    if ($AllowManual) { $events += 'workflow_dispatch' }
    $matching = @($Runs | Where-Object { $_.head_sha -ceq $Commit -and $_.head_branch -ceq 'main' -and $_.path -ceq $Path -and $_.event -cin $events })
    if (!$matching.Count) { throw 'Missing matching workflow run.' }
    # run_number is monotonic within a workflow; attempt is monotonic within a run.
    foreach ($run in $matching) {
        if ($run.id -le 0 -or $run.run_number -le 0 -or $run.run_attempt -le 0) { throw 'Incomplete run identity.' }
    }
    $ordered = @($matching | Sort-Object -Property @{Expression='run_number';Descending=$true},@{Expression='run_attempt';Descending=$true})
    $latest = $ordered[0]
    if (@($matching | Where-Object { $_.run_number -eq $latest.run_number -and $_.run_attempt -eq $latest.run_attempt }).Count -ne 1) { throw 'Ambiguous latest workflow run.' }
    if ($latest.status -cne 'completed' -or $latest.conclusion -cne 'success') { throw 'Latest matching run not successful.' }
    return $latest
}


function Invoke-ReleaseGit([string]$RepoDir,[string[]]$Arguments) {
    & git -C $RepoDir @Arguments
    if ($LASTEXITCODE -ne 0) { throw 'Git operation failed.' }
}
function New-TwoAssetCandidate([string]$RepoDir,[string]$Commit,$Plan,[string]$PlanBlob,[string]$Directory) {
    if ($Commit -cnotmatch '^[0-9a-f]{40}$' -or $PlanBlob -cnotmatch '^[0-9a-f]{40}$') { throw 'Invalid Git identity.' }
    # The caller supplies a strict parsed plan; validate again before using paths.
    $Plan = Read-ReleasePlan ($Plan | ConvertTo-Json -Depth 10 -Compress)
    $actualPlanBlob = (Invoke-ReleaseGit $RepoDir @('rev-parse',($Commit+':docs/release-plan.json')) | Out-String).Trim()
    if ($actualPlanBlob -cne $PlanBlob) { throw 'Plan blob mismatch.' }
    $planText = Invoke-ReleaseGit $RepoDir @('show',($Commit+':docs/release-plan.json')) | Out-String
    $actualPlan = Read-ReleasePlan $planText
    foreach ($k in $actualPlan.Keys) {
        if ($Plan[$k] -cne $actualPlan[$k]) { throw 'Plan differs from approved Git commit.' }
    }
    if (Test-Path -LiteralPath $Directory) { throw 'Candidate directory already exists.' }
    New-Item -ItemType Directory -Path $Directory | Out-Null
    $archive = Join-Path $Directory 'source.zip'
    Invoke-ReleaseGit $RepoDir @('-c','core.autocrlf=false','archive','--format=zip',"--output=$archive",$Commit,'org-transition-maker.html',$Plan.manualPath,'CHANGELOG.md') | Out-Null
    $src = Join-Path $Directory 'source'
    Expand-Archive -LiteralPath $archive -DestinationPath $src
    $dist = Join-Path $Directory 'dist'
    New-Item -ItemType Directory -Path $dist | Out-Null
    $html = Join-Path $dist 'org-transition-maker.html'
    $pdf = Join-Path $dist 'manual.pdf'
    Copy-Item -LiteralPath (Join-Path $src 'org-transition-maker.html') -Destination $html
    Copy-Item -LiteralPath (Join-Path $src $Plan.manualPath) -Destination $pdf
    $blobs = @{}
    foreach ($pair in @(@($html,'org-transition-maker.html'),@($pdf,$Plan.manualPath))) {
        $blob = (Invoke-ReleaseGit $RepoDir @('rev-parse',($Commit+':'+$pair[1])) | Out-String).Trim()
        if ((Invoke-ReleaseGit $RepoDir @('hash-object','--no-filters',$pair[0]) | Out-String).Trim() -cne $blob) { throw 'Candidate differs from approved Git blob.' }
        $blobs[$pair[1]] = $blob
    }
    $hashes = @{'org-transition-maker.html'=(Get-FileHash -LiteralPath $html -Algorithm SHA256).Hash.ToLowerInvariant();'manual.pdf'=(Get-FileHash -LiteralPath $pdf -Algorithm SHA256).Hash.ToLowerInvariant()}
    if ($hashes['manual.pdf'] -cne $Plan.manualSha256) { throw 'Manual hash mismatch.' }
    $signature = [byte[]]::new(5)
    $stream = [IO.File]::OpenRead($pdf)
    try {
        if ($stream.Read($signature,0,5) -ne 5 -or [Text.Encoding]::ASCII.GetString($signature) -cne '%PDF-') { throw 'Invalid PDF signature.' }
    } finally { $stream.Dispose() }
    $markup = Get-Content -LiteralPath $html -Raw -Encoding UTF8
    $v = [regex]::Escape($Plan.version)
    if ($markup -cnotmatch "(?m)^\s*Version $v\s*$" -or $markup -cnotmatch "(?m)^const APP_VERSION = '$v';" -or
        $markup -cnotmatch "(?m)^const SCHEMA_VERSION = $($Plan.schema);" -or
        $markup -cnotmatch "default-src 'none'" -or $markup -cnotmatch "connect-src 'none'") { throw 'HTML version, schema or CSP mismatch.' }
    $change = (Get-Content -LiteralPath (Join-Path $src 'CHANGELOG.md') -Raw -Encoding UTF8)
    # Normalize CRLF/LF and emit deterministic UTF-8 notes with no final newline.
    $change = $change.Replace([string][char]13+[char]10,[string][char]10).Replace([string][char]13,[string][char]10)
    $m = [regex]::Match($change,"(?ms)^## v$v(?=\s|$)[^\n]*\n(.*?)(?=^## |\z)")
    if (!$m.Success -or !$m.Groups[1].Value.Trim()) { throw 'Missing CHANGELOG section.' }
    $nl = [string][char]10
    $body = $m.Groups[1].Value.Trim()+$nl+$nl+"App: v$($Plan.version) / schema $($Plan.schema)"+$nl+"Manual: v$($Plan.manualVersion) (applies to v$($Plan.version))"+$nl+"Commit: $Commit"+$nl+"Plan: $PlanBlob"+$nl+$nl+'## SHA-256'+$nl
    $body += '- org-transition-maker.html  '+$hashes['org-transition-maker.html']+$nl+'- manual.pdf  '+$hashes['manual.pdf']
    $notes = Join-Path $Directory 'release-notes.md'
    [IO.File]::WriteAllText($notes,$body,[Text.UTF8Encoding]::new($false))
    return @{directory=$dist;html=$html;pdf=$pdf;notes=$notes;body=$body;bodyHash=(Get-TextSha256 $body);title="v$($Plan.version)";hashes=$hashes;blobs=$blobs;planBlob=$PlanBlob}
}
function Assert-JsonKeys($Element) {
    if ($Element.ValueKind -eq [System.Text.Json.JsonValueKind]::Object) {
        $seen=[System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
        foreach($p in $Element.EnumerateObject()) {
            if(!$seen.Add($p.Name)) { throw 'Duplicate JSON key.' }
            Assert-JsonKeys $p.Value
        }
    } elseif($Element.ValueKind -eq [System.Text.Json.JsonValueKind]::Array) {
        foreach($v in $Element.EnumerateArray()) { Assert-JsonKeys $v }
    }
}
function Read-StrictJson([string]$Json) {
    $doc=[System.Text.Json.JsonDocument]::Parse($Json)
    try {
        if($doc.RootElement.ValueKind -ne [System.Text.Json.JsonValueKind]::Object) { throw 'Expected JSON object.' }
        Assert-JsonKeys $doc.RootElement
    } finally { $doc.Dispose() }
    return (ConvertFrom-Json -InputObject $Json -AsHashtable)
}
function Get-ReleaseApproval($Comments,[int]$Issue,[string]$Tag,[string]$Commit,[string]$PlanBlob,[string]$Type,[long]$LegacyPublishedReleaseId=0) {
    $identity=Get-ReleaseIdentity
    $legacy=$LegacyPublishedReleaseId -ne 0
    if($legacy -and !(Test-LegacyApprovalScope $Issue $Tag $Commit $PlanBlob $LegacyPublishedReleaseId)) { throw 'Invalid historical approval scope.' }
    if ($Type -cnotin @('PREPARE_APPROVED','PUBLISH_APPROVED')) { throw 'Invalid approval type.' }
    $active = @{}
    foreach ($c in @($Comments | Sort-Object -Property created_at,id)) {
        $body = [string]$c.body
        if (!$body.StartsWith('OTM-RELEASE-APPROVAL'+[char]10) -and !$body.StartsWith('OTM-RELEASE-APPROVAL'+[char]13+[char]10)) { continue }
        $record = Read-StrictJson ($body.Substring($body.IndexOf([char]10)+1))
        if ($record.issue -ne $Issue) { throw 'Approval scope mismatch.' }
        $oldPair=$record.repo -ceq 'rmatsuoka-jpn/org-transition-maker' -and $record.recordedBy -ceq 'rmatsuoka-jpn'
        $newPair=$record.repo -ceq $identity.repo -and $record.recordedBy -ceq $identity.recordedBy
        if(!$newPair -and !($legacy -and $oldPair)) { throw 'Approval identity mismatch.' }
        if ($record.tag -cne $Tag -or $record.commit -cne $Commit -or $record.planBlob -cne $PlanBlob) {
            if($oldPair) { throw 'Historical approval scope mismatch.' }
            continue
        }
        if($legacy) {
            if($record.type -ceq 'REVOKED') {
                if(!$newPair -or $record.targetCommentId -notin @(7540166231L,7540770550L)) { throw 'Invalid historical approval revocation.' }
            } else {
                $expectedId=if($record.type -ceq 'PREPARE_APPROVED'){7540166231L}elseif($record.type -ceq 'PUBLISH_APPROVED'){7540770550L}else{0L}
                $expectedTime=if($record.type -ceq 'PREPARE_APPROVED'){'2026-12-09T04:18:00Z'}else{'2026-12-09T04:52:42Z'}
                if(!$oldPair -or !$expectedId -or $c.id -ne $expectedId -or ([DateTimeOffset]$c.created_at) -ne ([DateTimeOffset]$expectedTime) -or ($record.type -ceq 'PUBLISH_APPROVED' -and ($record.releaseId -ne $LegacyPublishedReleaseId -or $record.prepareCommentId -ne 7540166231L))) { throw 'Historical approval identity mismatch.' }
            }
        }
        if ($c.id -le 0 -or [string]$c.user.id -cne $identity.ownerId -or !$c.created_at -or !$c.updated_at -or
            ([DateTimeOffset]$c.created_at) -ne ([DateTimeOffset]$c.updated_at) -or
            $record.approvalSource -cnotin @('administrator','ai-transcription') -or
            [string]::IsNullOrWhiteSpace($record.approvalText) -or !$record.approvalTime -or
            ([DateTimeOffset]$record.approvalTime) -gt ([DateTimeOffset]$c.created_at)) { throw 'Invalid approval provenance.' }
        if ($record.type -ceq 'REVOKED') {
            $key = [string]$record.targetCommentId
            if (!$active.ContainsKey($key) -or ([DateTimeOffset]$active[$key].created) -ge ([DateTimeOffset]$c.created_at)) { throw 'Invalid approval revocation.' }
            $active.Remove($key)
        } elseif ($record.type -cin @('PREPARE_APPROVED','PUBLISH_APPROVED')) {
            if ($record.type -ceq 'PREPARE_APPROVED' -and ($record.scope -cne 'prepare' -or $record.immutableConfirmed -isnot [bool] -or !$record.immutableConfirmed)) { throw 'Invalid preparation approval.' }
            if ($record.type -ceq 'PUBLISH_APPROVED' -and ($record.scope -cne 'publish' -or $record.releaseId -le 0 -or $record.prepareCommentId -le 0 -or $record.runId -le 0 -or $record.runAttempt -le 0 -or $record.artifactId -le 0 -or $record.artifactDigest -cnotmatch '^sha256:[0-9a-f]{64}$' -or !$record.manifest -or !$record.auditCommentId)) { throw 'Invalid publication approval.' }
            $key = [string]$c.id
            if ($active.ContainsKey($key)) { throw 'Duplicate approval ID.' }
            $active[$key] = @{id=[long]$c.id;created=$c.created_at;record=$record}
        } else { throw 'Unknown approval record.' }
    }
    if($legacy -and (!$active.ContainsKey('7540166231') -or !$active.ContainsKey('7540770550'))) { throw 'Historical approvals missing or revoked.' }
    $matching = @($active.Values | Where-Object { $_.record.type -ceq $Type })
    if ($matching.Count -ne 1) { throw 'Missing or ambiguous active approval.' }
    return $matching[0]
}
