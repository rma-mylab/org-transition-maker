#requires -Version 7.0
# New release contract. Only Create on the explicitly approved main SHA can mutate GitHub.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Entry','Create','Verify')][string]$Stage,
    [ValidateSet('Prepare','VerifyDraft','VerifyPublished')][string]$Mode,
    [string]$Commit,
    [long]$ReleaseId,
    [string]$CreatedSnapshot,
    [string]$RepoDir='.',
    [string]$EvidenceDir='evidence'
)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'release-contract.ps1')
$identity=Get-ReleaseIdentity
$repo=$identity.repo
$RepoDir=(Resolve-Path -LiteralPath $RepoDir).Path
function Run([string]$Exe,[string[]]$Arguments) {
    & $Exe @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Exe failed (exit $LASTEXITCODE)." }
}
function Api([string]$Path) {
    Run 'gh' @('api','--hostname','github.com',$Path) | Out-String | ConvertFrom-Json -AsHashtable
}
function ApiPages([string]$Path) {
    $pages=Run 'gh' @('api','--hostname','github.com','--paginate','--slurp',$Path) | Out-String | ConvertFrom-Json -AsHashtable -NoEnumerate
    return ,$pages
}
function Releases([string]$Tag) {
    foreach ($page in (ApiPages "repos/$repo/releases?per_page=100")) {
        foreach($release in $page) { if($release.tag_name -ceq $Tag) { $release } }
    }
}
function Tags([string]$Tag) {
    if($Tag -cnotmatch '^v\d+\.\d+\.\d+$') { throw 'Invalid formal tag.' }
    Api "repos/$repo/git/matching-refs/tags/$Tag" | Where-Object { $_.ref -ceq "refs/tags/$Tag" }
}
function PeelTag($Object) {
    for($i=0;$i -lt 8;$i++) {
        if($Object.sha -cnotmatch '^[0-9a-f]{40}$') { throw 'Invalid tag object.' }
        if($Object.type -ceq 'commit') { return $Object.sha }
        if($Object.type -cne 'tag') { throw 'Unexpected tag type.' }
        $Object=(Api "repos/$repo/git/tags/$($Object.sha)").object
    }
    throw 'Tag chain too deep.'
}
function RemoteMain {
    $sha=(Api "repos/$repo/branches/main").commit.sha
    if($sha -cnotmatch '^[0-9a-f]{40}$') { throw 'Invalid remote main.' }
    return $sha
}
function AssertMain([string]$Sha) {
    if((RemoteMain) -cne $Sha) { throw 'Main changed; stop.' }
}
function GetRelease([long]$Id,[string]$Tag) {
    if($Id -le 0) { throw 'Missing Release ID.' }
    $rel=Api "repos/$repo/releases/$Id"
    $matching=@(Releases $Tag)
    if($rel.id -ne $Id -or $rel.tag_name -cne $Tag -or $matching.Count -ne 1 -or $matching[0].id -ne $Id) { throw 'Release ID/tag mismatch.' }
    $assets=@(foreach($page in (ApiPages "repos/$repo/releases/$Id/assets?per_page=100")) { foreach($asset in $page) { $asset } })
    $rel.assets=$assets
    return $rel
}
function GetRun([string]$Sha,[string]$Name,[switch]$AllowManual) {
    $runs=@(foreach($page in (ApiPages "repos/$repo/actions/workflows/$Name/runs?head_sha=$Sha&per_page=100")) { foreach($run in $page.workflow_runs) { $run } })
    $r=Select-LatestSuccessfulRun $runs $Sha ".github/workflows/$Name" -AllowManual:$AllowManual
    $actual=Api "repos/$repo/actions/runs/$($r.id)"
    if($actual.run_attempt -ne $r.run_attempt -or $actual.status -cne 'completed' -or $actual.conclusion -cne 'success' -or $actual.head_sha -cne $Sha -or $actual.head_branch -cne 'main' -or $actual.path -cne ".github/workflows/$Name" -or $actual.event -cne $r.event) { throw 'Run changed during retrieval.' }
    return @{id=[long]$r.id;attempt=[int]$r.run_attempt}
}
function HashFile([string]$Path) {
    (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}
# 用途別の固定宛先と認証境界。curlの生出力はログに流さない。
function Download([ValidateSet('Pages','ReleaseAsset','ApprovedArtifact')][string]$Purpose,[string]$Url,[string]$Path) {
    if(Test-Path -LiteralPath $Path) { throw 'Download target exists.' }
    $leaf=Split-Path -Leaf $Path
    $id='public'
    $accept=$null
    switch -CaseSensitive ($Purpose) {
        'Pages' {
            $base='https://rma-mylab.github.io/org-transition-maker/'
            if(!(($Url -ceq $base -and $leaf -ceq 'pages-index.html') -or
                ($Url -ceq ($base+'org-transition-maker.html') -and $leaf -ceq 'pages-org-transition-maker.html'))) { throw 'Invalid Pages download.' }
        }
        'ReleaseAsset' {
            if($Url -cnotmatch '^https://api\.github\.com/repos/rma-mylab/org-transition-maker/releases/assets/([1-9][0-9]*)\z' -or
                $leaf -cnotin @('org-transition-maker.html','manual.pdf')) { throw 'Invalid release asset download.' }
            $id=$Matches[1];$accept='application/octet-stream'
        }
        'ApprovedArtifact' {
            if($Url -cnotmatch '^https://api\.github\.com/repos/rma-mylab/org-transition-maker/actions/artifacts/([1-9][0-9]*)/zip\z' -or
                $leaf -cne 'approved-artifact.zip') { throw 'Invalid approved artifact download.' }
            $id=$Matches[1];$accept='application/vnd.github+json'
        }
        default { throw 'Invalid download purpose.' }
    }
    if($accept -and !$env:GH_TOKEN) { throw 'Missing download authentication.' }
    # Pages must be direct; assets may use HTTPS signed storage redirects.
    # Validate each Location before access. Never forward credentials beyond the initial API URL.
    $current=$Url
    $timer=[Diagnostics.Stopwatch]::StartNew()
    Write-Host "Download purpose=$Purpose id=$id stage=start"
    for($hop=0;$hop -le 5;$hop++) {
        $remaining=[int][Math]::Ceiling(90-$timer.Elapsed.TotalSeconds)
        if($remaining -le 0) { throw 'Download time limit exceeded.' }
        $arguments=@('--disable','--fail','--silent','--show-error','--max-time',[string]$remaining,'--proto','=https','--proto-redir','=https','--output',$Path,'--write-out','%{http_code}|%{url_effective}|%{redirect_url}')
        if($accept -and $hop -eq 0) {
            $arguments+=@('--header',"Authorization: Bearer $env:GH_TOKEN",'--header',"Accept: $accept")
        }
        $status='unknown';$exitCode=-1
        $PSNativeCommandUseErrorActionPreference=$false
        try {
            $result=@(& curl @arguments $current 2>&1)
            $exitCode=[int]$LASTEXITCODE
            $codes=@($result | Where-Object { $_ -is [string] -and $_ -cmatch '^[0-9]{3}\|[^|\r\n]*\|[^|\r\n]*$' })
            $effective='';$next=''
            if($codes.Count -eq 1) {
                $parts=$codes[0].Split('|')
                $status=$parts[0];$effective=$parts[1];$next=$parts[2]
            }
        } catch {
            Write-Host "Download purpose=$Purpose id=$id stage=failed status=unknown exit=-1"
            throw 'Download invocation failed.'
        }
        Write-Host "Download purpose=$Purpose id=$id stage=end status=$status exit=$exitCode"
        if($exitCode -ne 0 -or $effective -cne $current) { throw 'Download failed or effective URL mismatch.' }
        if($status -ceq '200') {
            if($next -or !(Test-Path -LiteralPath $Path -PathType Leaf)) { throw 'Download failed or final HTTP status is not 200.' }
            return
        }
        if(!$accept -or $status -cnotin @('301','302','303','307','308') -or !$next -or $hop -eq 5) { throw 'Download failed or redirect forbidden.' }
        $uri=$null
        if(![Uri]::TryCreate($next,[UriKind]::Absolute,[ref]$uri) -or $uri.Scheme -cne 'https' -or !$uri.Host -or $uri.UserInfo -or $uri.Fragment -or !$uri.IsDefaultPort -or
            $uri.Host -ieq 'rmatsuoka-jpn.github.io' -or [Uri]::UnescapeDataString($uri.AbsolutePath) -match '(?:^|/)rmatsuoka-jpn/org-transition-maker(?:/|$|\.git$)') { throw 'Download redirect destination forbidden.' }
        if(Test-Path -LiteralPath $Path) { Remove-Item -LiteralPath $Path -Force }
        $current=$next
    }
    throw 'Download redirect limit exceeded.'
}
function FetchCommit([string]$Sha) {
    if($Sha -cnotmatch '^[0-9a-f]{40}$') { throw 'Invalid commit.' }
    Invoke-ReleaseGit $RepoDir @('fetch','--no-tags',"https://github.com/$repo.git",$Sha) | Out-Null
    if((Invoke-ReleaseGit $RepoDir @('rev-parse',"$Sha^{commit}") | Out-String).Trim() -cne $Sha) { throw 'Commit mismatch.' }
}
function VerifyPages([string]$Sha,[string]$Directory,[switch]$AllowManual) {
    AssertMain $Sha
    $run=GetRun $Sha 'pages.yml' -AllowManual:$AllowManual
    FetchCommit $Sha
    New-Item -ItemType Directory -Path $Directory | Out-Null
    $archive=Join-Path $Directory 'git.zip'
    Invoke-ReleaseGit $RepoDir @('-c','core.autocrlf=false','archive','--format=zip',"--output=$archive",$Sha,'org-transition-maker.html') | Out-Null
    $git=Join-Path $Directory 'git'
    Expand-Archive -LiteralPath $archive -DestinationPath $git
    $expected=HashFile (Join-Path $git 'org-transition-maker.html')
    $base='https://rma-mylab.github.io/org-transition-maker/'
    $index=Join-Path $Directory 'pages-index.html'
    $html=Join-Path $Directory 'pages-org-transition-maker.html'
    Download Pages $base $index
    Download Pages ($base+'org-transition-maker.html') $html
    if((HashFile $index) -cne $expected -or (HashFile $html) -cne $expected) { throw 'Pages content mismatch.' }
    AssertMain $Sha
    $after=GetRun $Sha 'pages.yml' -AllowManual:$AllowManual
    if($run.id -ne $after.id -or $run.attempt -ne $after.attempt) { throw 'Pages run changed during verification.' }
    return @{sha=$Sha;runId=$run.id;runAttempt=$run.attempt;indexHash=$expected;htmlHash=$expected}
}
function OutputValue([string]$Name,[string]$Value) {
    if(!$env:GITHUB_OUTPUT -or $Value -match '[\r\n]') { throw 'Invalid workflow output.' }
    Add-Content -LiteralPath $env:GITHUB_OUTPUT -Value ($Name+'='+$Value) -Encoding utf8
}
function GetComments([int]$Issue) {
    $item=Api "repos/$repo/issues/$Issue"
    if($item.number -ne $Issue -or $item.pull_request) { throw 'Invalid release management issue.' }
    foreach($page in (ApiPages "repos/$repo/issues/$Issue/comments?per_page=100")) { foreach($comment in $page) { $comment } }
}
function AssertSameRun($A,$B) {
    if($A.id -ne $B.id -or $A.attempt -ne $B.attempt) { throw 'Verification run changed.' }
}
function AssertSamePages($A,$B) {
    foreach($k in @('sha','runId','runAttempt','indexHash','htmlHash')) {
        if($A[$k] -cne $B[$k]) { throw 'Pages verification changed.' }
    }
}
function AssertManifest($Manifest,$Candidate,[long]$Id,$Prepare) {
    $manifestRepo=if($legacyId){'rmatsuoka-jpn/org-transition-maker'}else{$repo}
    if(!$Manifest -or $Manifest.repo -cne $manifestRepo -or $Manifest.tag -cne $Candidate.title -or
        $Manifest.releaseId -ne $Id -or $Manifest.commit -cne $Commit -or $Manifest.planBlob -cne $Candidate.planBlob -or
        $Manifest.bodyHash -cne $Candidate.bodyHash -or $Manifest.title -cne $Candidate.title -or
        $Manifest.prepareCommentId -ne $Prepare.id -or $Manifest.runId -le 0 -or $Manifest.runAttempt -le 0 -or
        !$Manifest.verify -or !$Manifest.pages -or !$Manifest.assets) { throw 'Approved candidate manifest mismatch.' }
    foreach($name in @('org-transition-maker.html','manual.pdf')) {
        if($Manifest.hashes[$name] -cne $Candidate.hashes[$name]) { throw 'Approved file hash mismatch.' }
    }
    foreach($name in $Candidate.blobs.Keys) {
        if($Manifest.blobs[$name] -cne $Candidate.blobs[$name]) { throw 'Approved Git blob mismatch.' }
    }
    if($Manifest.pages.sha -cne $Commit -or $Manifest.pages.indexHash -cne $Candidate.hashes['org-transition-maker.html'] -or
       $Manifest.pages.htmlHash -cne $Candidate.hashes['org-transition-maker.html'] -or
       $Manifest.pages.runId -le 0 -or $Manifest.pages.runAttempt -le 0 -or $Manifest.verify.id -le 0 -or $Manifest.verify.attempt -le 0) { throw 'Approved CI/Pages evidence mismatch.' }
}
function AssertPublishedApproval($Approval,$Prepare,$Candidate,$Comments,$Release,$WorkDir) {
    $rec=$Approval.record
    $m=$rec.manifest
    AssertManifest $m $Candidate $Release.id $Prepare
    if($rec.releaseId -ne $Release.id -or $rec.prepareCommentId -ne $Prepare.id -or $rec.runId -ne $m.runId -or $rec.runAttempt -ne $m.runAttempt -or
        !$Release.published_at -or ([DateTimeOffset]$Prepare.created) -ge ([DateTimeOffset]$Approval.created) -or
        ([DateTimeOffset]$Approval.created) -ge ([DateTimeOffset]$Release.published_at)) { throw 'Approval chronology or candidate mismatch.' }
    $run=Api "repos/$repo/actions/runs/$($rec.runId)"
    if($run.head_sha -cne $Commit -or $run.head_branch -cne 'main' -or $run.event -cne 'workflow_dispatch' -or $run.path -cne '.github/workflows/release.yml' -or
        $run.run_attempt -ne $rec.runAttempt -or $run.status -cne 'completed' -or $run.conclusion -cne 'success' -or
        ([DateTimeOffset]$run.created_at) -le ([DateTimeOffset]$Prepare.created) -or ([DateTimeOffset]$run.updated_at) -ge ([DateTimeOffset]$Approval.created)) { throw 'Approved release verification run mismatch.' }
    $audit=@($Comments | Where-Object { $_.id -eq $rec.auditCommentId })
    if($audit.Count -ne 1 -or $audit[0].user.id -ne 235097729 -or
        ([DateTimeOffset]$audit[0].created_at) -ne ([DateTimeOffset]$audit[0].updated_at) -or
        ([DateTimeOffset]$audit[0].created_at) -le ([DateTimeOffset]$run.updated_at) -or ([DateTimeOffset]$audit[0].created_at) -ge ([DateTimeOffset]$Approval.created)) { throw 'Independent audit missing or out of order.' }
    foreach($proof in @(@{id=$m.verify.id;attempt=$m.verify.attempt;path='.github/workflows/verify.yml'},@{id=$m.pages.runId;attempt=$m.pages.runAttempt;path='.github/workflows/pages.yml'})) {
        $verified=Api "repos/$repo/actions/runs/$($proof.id)/attempts/$($proof.attempt)"
        if($verified.head_sha -cne $Commit -or $verified.head_branch -cne 'main' -or $verified.path -cne $proof.path -or $verified.event -cne 'push' -or $verified.run_attempt -ne $proof.attempt -or $verified.status -cne 'completed' -or $verified.conclusion -cne 'success') { throw 'Original approved push evidence mismatch.' }
    }
    $auditBody=[string]$audit[0].body
    if(!$auditBody.StartsWith('OTM-RELEASE-AUDIT'+[char]10)) { throw 'Missing independent audit record.' }
    $ar=Read-StrictJson ($auditBody.Substring($auditBody.IndexOf([char]10)+1))
    if($ar.result -cne 'A' -or $ar.commit -cne $Commit -or $ar.releaseId -ne $Release.id -or $ar.runId -ne $rec.runId -or $ar.runAttempt -ne $rec.runAttempt -or $ar.artifactId -ne $rec.artifactId -or $ar.artifactDigest -cne $rec.artifactDigest) { throw 'Independent audit does not bind candidate.' }
    if(!$rec.artifactExpiresAt -or ([DateTimeOffset]$rec.artifactExpiresAt) -le ([DateTimeOffset]$Approval.created)) { throw 'Invalid artifact expiry record.' }
    # Expired artifact: use the manifest retained before publication, not current release hashes.
    # Before expiry, retrieval and exact digest/manifest comparison are mandatory.
    if([DateTimeOffset]::UtcNow -lt ([DateTimeOffset]$rec.artifactExpiresAt)) {
        $artifact=Api "repos/$repo/actions/artifacts/$($rec.artifactId)"
        if($artifact.id -ne $rec.artifactId -or $artifact.digest -cne $rec.artifactDigest -or $artifact.workflow_run.id -ne $rec.runId -or
            $artifact.workflow_run.head_sha -cne $Commit -or $artifact.expired -or ([DateTimeOffset]$artifact.expires_at) -ne ([DateTimeOffset]$rec.artifactExpiresAt)) { throw 'Artifact metadata mismatch.' }
        $zip=Join-Path $WorkDir 'approved-artifact.zip'
        Download ApprovedArtifact "https://api.github.com/repos/$repo/actions/artifacts/$($rec.artifactId)/zip" $zip
        if(('sha256:'+(HashFile $zip)) -cne $rec.artifactDigest) { throw 'Artifact archive hash mismatch.' }
        $z=[IO.Compression.ZipFile]::OpenRead($zip)
        try {
            $entries=@($z.Entries | Where-Object { $_.FullName -ceq 'manifest.json' })
            if($entries.Count -ne 1) { throw 'Manifest missing in approved artifact.' }
            $reader=[IO.StreamReader]::new($entries[0].Open())
            try { $actual=Read-StrictJson ($reader.ReadToEnd()) } finally { $reader.Dispose() }
            AssertManifest $actual $Candidate $Release.id $Prepare
            Assert-CandidateAssets $actual.assets $m.assets
            AssertSameRun $actual.verify $m.verify
            AssertSamePages $actual.pages $m.pages
            if($actual.runId -ne $m.runId -or $actual.runAttempt -ne $m.runAttempt) { throw 'Artifact run mismatch.' }
            foreach($name in @('org-transition-maker.html','manual.pdf')) {
                $file=@($z.Entries | Where-Object { $_.FullName -ceq $name })
                if($file.Count -ne 1) { throw 'Approved artifact asset missing.' }
                $stream=$file[0].Open()
                try { $digest=(Get-FileHash -InputStream $stream -Algorithm SHA256).Hash.ToLowerInvariant() } finally { $stream.Dispose() }
                if($digest -cne $Candidate.hashes[$name]) { throw 'Approved artifact asset hash mismatch.' }
            }
        } finally { $z.Dispose() }
    } else {
        Write-Host 'Approved artifact retention expired; using pre-publication recorded manifest and successful run evidence.'
    }
    return $m
}
# Resolve the trigger before any write-capable stage.
if($env:GITHUB_REPOSITORY -cne $repo -or $env:GITHUB_REPOSITORY_ID -cne $identity.repositoryId -or $env:GITHUB_REPOSITORY_OWNER_ID -cne $identity.ownerId -or $env:GITHUB_SERVER_URL -cne $identity.serverUrl -or !$env:GH_TOKEN -or !$env:GITHUB_EVENT_PATH) { throw 'Untrusted workflow context.' }
$event=Get-Content -LiteralPath $env:GITHUB_EVENT_PATH -Raw | ConvertFrom-Json -AsHashtable
Assert-ReleaseRepository $event.repository
Assert-ReleaseRepository (Api "repos/$repo")
if($env:GITHUB_EVENT_NAME -ceq 'release') {
    if($Stage -ceq 'Create' -or $event.action -cne 'published' -or $event.repository.full_name -cne $repo -or
        $event.release.id -le 0 -or $event.release.draft -or $env:GITHUB_REF -cne ('refs/tags/'+$event.release.tag_name)) { throw 'Invalid release event.' }
    $ReleaseId=[long]$event.release.id
    $eventRelease=Api "repos/$repo/releases/$ReleaseId"
    if($eventRelease.id -ne $ReleaseId -or $eventRelease.tag_name -cne $event.release.tag_name -or $eventRelease.draft -or $eventRelease.prerelease -ne $event.release.prerelease) { throw 'Event/API release mismatch.' }
    if($eventRelease.prerelease) {
        if($Stage -cne 'Entry') { throw 'Unexpected excluded release stage.' }
        OutputValue 'state' 'NOT_APPLICABLE'
        return
    }
    $refs=@(Tags $eventRelease.tag_name)
    if($refs.Count -ne 1) { throw 'Missing event tag.' }
    $actualCommit=PeelTag $refs[0].object
    if($env:GITHUB_SHA -cne $actualCommit) { throw 'Event tag commit mismatch.' }
    $old=@{ '468733673'=@('v1.0.0','a55b65901f5c585ed39eb8bc84e0f5730b8ac084'); '469913573'=@('v1.0.1','e76b458b7f0dfb85d29935c0b6d38ccb85e707ee'); '472441808'=@('v2.0.0','df82980973732052b366dbfa947fc0b235b5b920'); '473124525'=@('v2.0.1','53c569fba6deeb25a71e41324c74c817c8016111') }
    if($old.ContainsKey([string]$ReleaseId)) {
        $known=$old[[string]$ReleaseId]
        if($eventRelease.tag_name -cne $known[0] -or $actualCommit -cne $known[1] -or $Stage -cne 'Entry') { throw 'Legacy release identity mismatch.' }
        OutputValue 'state' 'NOT_APPLICABLE'
        return
    }
    $Mode='VerifyPublished';$Commit=$actualCommit
} elseif($env:GITHUB_EVENT_NAME -ceq 'workflow_dispatch') {
    if($env:GITHUB_REF -cne 'refs/heads/main' -or $Mode -cnotin @('Prepare','VerifyDraft','VerifyPublished')) { throw 'Only explicit main dispatch is accepted.' }
    if($Commit -cnotmatch '^[0-9a-f]{40}$' -or ($Mode -cne 'VerifyPublished' -and $env:GITHUB_SHA -cne $Commit) -or
        ($Mode -ceq 'Prepare' -and $ReleaseId -ne 0) -or ($Mode -cne 'Prepare' -and $ReleaseId -le 0)) { throw 'Invalid dispatch input.' }
} else { throw 'Unexpected release trigger.' }
if($Stage -ceq 'Create' -and ($Mode -cne 'Prepare' -or $env:GITHUB_EVENT_NAME -cne 'workflow_dispatch' -or $env:GITHUB_REF -cne 'refs/heads/main')) { throw 'Write stage forbidden.' }
if((Invoke-ReleaseGit $RepoDir @('rev-parse','HEAD') | Out-String).Trim() -cne $env:GITHUB_SHA) { throw 'Workflow checkout mismatch.' }
FetchCommit $Commit
$planText=Invoke-ReleaseGit $RepoDir @('show',($Commit+':docs/release-plan.json')) | Out-String
$plan=Read-ReleasePlan $planText
$planBlob=(Invoke-ReleaseGit $RepoDir @('rev-parse',($Commit+':docs/release-plan.json')) | Out-String).Trim()
$tag='v'+$plan.version
if($env:GITHUB_EVENT_NAME -ceq 'release' -and $event.release.tag_name -cne $tag) { throw 'Plan/tag mismatch.' }
# Only the verified existing published release may use the historical record pair.
$legacyId=0L
if($Mode -ceq 'VerifyPublished' -and (Test-LegacyApprovalScope $plan.managementIssue $tag $Commit $planBlob $ReleaseId)) {
    if($env:GITHUB_EVENT_NAME -cne 'workflow_dispatch') { throw 'Historical approval requires current-main manual verification.' }
    $bound=GetRelease $ReleaseId $tag
    $boundRefs=@(Tags $tag)
    if($bound.target_commitish -cne $Commit -or $bound.draft -isnot [bool] -or $bound.draft -or $bound.prerelease -isnot [bool] -or $bound.prerelease -or $bound.immutable -isnot [bool] -or !$bound.immutable -or !$bound.published_at -or $boundRefs.Count -ne 1 -or (PeelTag $boundRefs[0].object) -cne $Commit) { throw 'Historical published release identity mismatch.' }
    $legacyId=$ReleaseId
}
$comments=@(GetComments $plan.managementIssue)
$prepare=Get-ReleaseApproval $comments $plan.managementIssue $tag $Commit $planBlob 'PREPARE_APPROVED' $legacyId
$work=Join-Path ([IO.Path]::GetTempPath()) ('otm-release-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
try {
    $candidate=New-TwoAssetCandidate $RepoDir $Commit $plan $planBlob (Join-Path $work 'candidate')
    if($Mode -cne 'VerifyPublished') {
        AssertMain $Commit
        $verify=GetRun $Commit 'verify.yml'
        $pages=VerifyPages $Commit (Join-Path $work 'pages')
    }
    if($Stage -ceq 'Entry') {
        # The read-only entry cannot reliably list draft releases. Check the tag here;
        # the privileged draft job MUST check all releases before creation or recovery.
        if($Mode -ceq 'Prepare' -and @(Tags $tag).Count -ne 0) { throw 'Existing tag; no overwrite.' }
        if($Mode -ceq 'VerifyPublished') { $null=GetRelease $ReleaseId $tag }
        OutputValue 'state' 'APPLICABLE'
        OutputValue 'mode' $Mode
        OutputValue 'commit' $Commit
        return
    }
    if($Stage -ceq 'Create') {
        Assert-ReleaseRepository (Api "repos/$repo")
        AssertMain $Commit
        $fresh=Get-ReleaseApproval @(GetComments $plan.managementIssue) $plan.managementIssue $tag $Commit $planBlob 'PREPARE_APPROVED' $legacyId
        if($fresh.id -ne $prepare.id) { throw 'Preparation approval changed.' }
        if(@(Releases $tag).Count -ne 0 -or @(Tags $tag).Count -ne 0) { throw 'Release/tag appeared; no overwrite.' }
        $payload=Join-Path $work 'create.json'
        @{tag_name=$tag;target_commitish=$Commit;name=$tag;body=$candidate.body;draft=$true;prerelease=$false} | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $payload -Encoding utf8NoBOM
        # Only new draft creation; never edit, publish or delete an existing release.
        $rel=Run 'gh' @('api','--hostname','github.com','--method','POST',"repos/$repo/releases",'--input',$payload) | Out-String | ConvertFrom-Json -AsHashtable
        if($rel.id -le 0 -or !$rel.draft -or $rel.prerelease -or $rel.tag_name -cne $tag -or $rel.target_commitish -cne $Commit -or @($rel.assets).Count -ne 0) { throw 'New draft response mismatch; inspect manually.' }
        $ReleaseId=[long]$rel.id
        $uploaded=@{}
        foreach($name in @('org-transition-maker.html','manual.pdf')) {
            $file=Join-Path $candidate.directory $name
            $url="https://uploads.github.com/repos/$repo/releases/$ReleaseId/assets?name="+[Uri]::EscapeDataString($name)
            $a=Run 'curl' @('--disable','--fail','--silent','--show-error','--max-time','90','--proto','=https','--request','POST','--header',"Authorization: Bearer $env:GH_TOKEN",'--header','Content-Type: application/octet-stream','--data-binary',('@'+$file),$url) | Out-String | ConvertFrom-Json -AsHashtable
            if($a.id -le 0 -or $a.name -cne $name -or $a.state -cne 'uploaded' -or $a.digest -cne ('sha256:'+$candidate.hashes[$name]) -or $a.size -ne (Get-Item -LiteralPath $file).Length) { throw 'Upload response mismatch; inspect new draft manually.' }
            $uploaded[$name]=@{id=$a.id;size=$a.size;digest=$a.digest}
        }
        $rel=GetRelease $ReleaseId $tag
        if(!$rel.draft -or $rel.prerelease -or $rel.target_commitish -cne $Commit -or @(Tags $tag).Count -ne 0) { throw 'Draft state changed.' }
        $snap=Assert-TwoAssets $rel $candidate.hashes $candidate.bodyHash $candidate.title
        Assert-CandidateAssets $snap $uploaded
        AssertMain $Commit
        AssertSameRun $verify (GetRun $Commit 'verify.yml')
        OutputValue 'created' (@{releaseId=$ReleaseId;assets=$snap;verify=$verify;pages=$pages;prepareCommentId=$prepare.id} | ConvertTo-Json -Depth 10 -Compress)
        return
    }
    # Read-only verification; recovery does not repair or overwrite a draft.
    if($Mode -ceq 'Prepare') {
        $created=Read-StrictJson $CreatedSnapshot
        $ReleaseId=[long]$created.releaseId
        if($created.prepareCommentId -ne $prepare.id) { throw 'Prepare approval changed.' }
        AssertSameRun $verify $created.verify
        AssertSamePages $pages $created.pages
    }
    $rel=GetRelease $ReleaseId $tag
    if($rel.target_commitish -cne $Commit -or $rel.prerelease -or ($Mode -ceq 'VerifyPublished' -and $rel.draft) -or ($Mode -cne 'VerifyPublished' -and !$rel.draft)) { throw 'Release state mismatch.' }
    $refs=@(Tags $tag)
    if($Mode -ceq 'VerifyPublished') {
        if(!$rel.immutable -or $refs.Count -ne 1 -or (PeelTag $refs[0].object) -cne $Commit) { throw 'Published tag or immutability mismatch.' }
        $approval=Get-ReleaseApproval $comments $plan.managementIssue $tag $Commit $planBlob 'PUBLISH_APPROVED' $legacyId
        $manifest=AssertPublishedApproval $approval $prepare $candidate $comments $rel $work
        $verify=$manifest.verify
        $pages=VerifyPages (RemoteMain) (Join-Path $work 'pages') -AllowManual
    } elseif($refs.Count -ne 0) { throw 'Unexpected draft tag.' }
    $published=($Mode -ceq 'VerifyPublished')
    $snap=Assert-TwoAssets $rel $candidate.hashes $candidate.bodyHash $candidate.title -Published:$published
    $bodyBefore=Get-ReleaseBodyComparison $rel $candidate.bodyHash -Published:$published
    if($published) { Write-Host "Release body stage=before rawSha256=$($bodyBefore.rawHash) approvedSha256=$($candidate.bodyHash) comparison=$($bodyBefore.method)" }
    if($Mode -ceq 'Prepare') { Assert-CandidateAssets $snap $created.assets }
    if($Mode -ceq 'VerifyPublished') { Assert-CandidateAssets $snap $manifest.assets }
    if(Test-Path -LiteralPath $EvidenceDir) { throw 'Evidence directory already exists.' }
    New-Item -ItemType Directory -Path $EvidenceDir | Out-Null
    foreach($name in @('org-transition-maker.html','manual.pdf')) {
        $out=Join-Path $EvidenceDir $name
        Download ReleaseAsset "https://api.github.com/repos/$repo/releases/assets/$($snap[$name].id)" $out
        if((HashFile $out) -cne $candidate.hashes[$name] -or (Get-Item -LiteralPath $out).Length -ne $snap[$name].size) { throw 'Downloaded asset mismatch.' }
    }
    $after=GetRelease $ReleaseId $tag
    if($after.draft -ne $rel.draft -or $after.prerelease -ne $rel.prerelease -or $after.target_commitish -cne $Commit -or $after.immutable -ne $rel.immutable) { throw 'Release state changed.' }
    Assert-CandidateAssets (Assert-TwoAssets $after $candidate.hashes $candidate.bodyHash $candidate.title -Published:$published) $snap
    $bodyAfter=Get-ReleaseBodyComparison $after $candidate.bodyHash -Published:$published
    if($published) {
        Write-Host "Release body stage=after rawSha256=$($bodyAfter.rawHash) approvedSha256=$($candidate.bodyHash) comparison=$($bodyAfter.method)"
        if($bodyBefore.rawHash -cne $bodyAfter.rawHash) { throw 'Raw release body changed during verification.' }
    }
    $afterRefs=@(Tags $tag)
    if($afterRefs.Count -ne $refs.Count -or ($refs.Count -eq 1 -and (PeelTag $afterRefs[0].object) -cne (PeelTag $refs[0].object))) { throw 'Tag state changed.' }
    AssertMain $pages.sha
    $afterPages=GetRun $pages.sha 'pages.yml' -AllowManual:($Mode -ceq 'VerifyPublished')
    if($afterPages.id -ne $pages.runId -or $afterPages.attempt -ne $pages.runAttempt) { throw 'Pages run changed.' }
    if($Mode -cne 'VerifyPublished') { AssertSameRun $verify (GetRun $Commit 'verify.yml') }
    $freshComments=@(GetComments $plan.managementIssue)
    $freshPrepare=Get-ReleaseApproval $freshComments $plan.managementIssue $tag $Commit $planBlob 'PREPARE_APPROVED' $legacyId
    if($freshPrepare.id -ne $prepare.id) { throw 'Approval changed.' }
    if($Mode -ceq 'VerifyPublished') {
        $freshApproval=Get-ReleaseApproval $freshComments $plan.managementIssue $tag $Commit $planBlob 'PUBLISH_APPROVED' $legacyId
        if($freshApproval.id -ne $approval.id) { throw 'Publication approval changed.' }
    }
    Copy-Item -LiteralPath (Join-Path $work 'pages/pages-index.html'),(Join-Path $work 'pages/pages-org-transition-maker.html') -Destination $EvidenceDir
    $after | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath (Join-Path $EvidenceDir 'release.json') -Encoding utf8NoBOM
    $record=@{repo=$repo;tag=$tag;releaseId=$ReleaseId;commit=$Commit;planBlob=$planBlob;bodyHash=$candidate.bodyHash;title=$candidate.title;hashes=$candidate.hashes;blobs=$candidate.blobs;assets=$snap;prepareCommentId=$prepare.id;runId=[long]$env:GITHUB_RUN_ID;runAttempt=[int]$env:GITHUB_RUN_ATTEMPT;verify=$verify;pages=$pages}
    $record | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath (Join-Path $EvidenceDir 'manifest.json') -Encoding utf8NoBOM
    OutputValue 'state' $(if($Mode -ceq 'VerifyPublished'){'VERIFIED_PUBLISHED'}else{'VERIFIED_DRAFT'})
    OutputValue 'release_id' ([string]$ReleaseId)
} finally {
    if(Test-Path -LiteralPath $work) { Remove-Item -LiteralPath $work -Recurse -Force }
}
