# Release/タグを作成せず、実際の配布照合関数だけをASTから読み出して検証する。
$ErrorActionPreference = 'Stop'
$path = Join-Path $PSScriptRoot '../scripts/release.ps1'
$tokens = $null; $errors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($path,[ref]$tokens,[ref]$errors)
if ($errors.Count) { throw (($errors | ForEach-Object { "$($_.Extent.StartLineNumber):$($_.Extent.StartColumnNumber) $($_.Message)" }) -join [Environment]::NewLine) }
foreach ($name in @('Run','Hash','Assert-Blob','Assert-Zip','Assert-ReleaseAssets','Assert-DownloadedAssets')) {
    $fn = $ast.Find({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $name},$true)
    if (!$fn) { throw "Missing function: $name" }
    . ([scriptblock]::Create($fn.Extent.Text))
}
function Must-Reject([scriptblock]$Action) {
    $rejected = $false
    try { & $Action | Out-Null } catch { $rejected = $true }
    if (!$rejected) { throw 'Expected rejection.' }
}
$commit = 'a' * 40
$zip = 'sample.zip'
$zipHash = 'b' * 64
foreach ($count in @(3,4)) {
    $expected = @{'org-transition-maker.html'=('c'*64);'manual.pdf'=('d'*64)}
    if ($count -eq 4) { $expected['org-transition-json-converter.html'] = 'e'*64 }
    $all = $expected.Clone(); $all[$zip] = $zipHash
    $release = [pscustomobject]@{assets=@($all.Keys | ForEach-Object { [pscustomobject]@{name=$_;state='uploaded';digest=('sha256:'+$all[$_])} });body=(($all.Keys | ForEach-Object { '- '+$_+'  '+$all[$_] }) -join "`n") + "`nCommit: $commit"}
    $result = Assert-ReleaseAssets $release $expected $zip $zipHash $commit
    if ($result.Count -ne $count) { throw 'Incorrect asset count.' }
    Must-Reject { Assert-ReleaseAssets $release $expected $zip ('f'*64) $commit }
    Must-Reject { Assert-ReleaseAssets $release $expected $zip $zipHash ('f'*40) }
    $original = $release.body; $release.body = $release.body.Replace('manual.pdf','other.pdf')
    Must-Reject { Assert-ReleaseAssets $release $expected $zip $zipHash $commit }; $release.body=$original
    $originalAssets=$release.assets; $release.assets=@($release.assets | Select-Object -Skip 1)
    Must-Reject { Assert-ReleaseAssets $release $expected $zip $zipHash $commit };$release.assets=$originalAssets
    $release.assets[0].digest='sha256:'+('f'*64)
    Must-Reject { Assert-ReleaseAssets $release $expected $zip $zipHash $commit }
    Write-Output "PASS $count assets / missing, notes, commit, digest and ZIP mismatch rejected"
}

# 旧版本文の2表記は新規の厳格本文チェックを適用せず、旧経路を維持。
$legacyExpected = @{'org-transition-maker.html'=('c'*64);'manual.pdf'=('d'*64)}
$legacyAll = $legacyExpected.Clone(); $legacyAll[$zip] = $zipHash
$legacyAssets = @($legacyAll.Keys | ForEach-Object { [pscustomobject]@{name=$_;state='uploaded';digest=('sha256:'+$legacyAll[$_])} })
foreach ($style in @(0,1)) {
    $body = ($legacyAll.Keys | ForEach-Object { if ($style -eq 0) {$legacyAll[$_]+'  '+$_} else {'- '+[char]96+$_+[char]96+'  '+[char]96+$legacyAll[$_]+[char]96} }) -join [Environment]::NewLine
    $legacy = [pscustomobject]@{assets=$legacyAssets;body=$body}
    if ((Assert-ReleaseAssets $legacy $legacyExpected $zip $zipHash $commit -LegacyNotes).Count -ne 3) { throw 'Legacy mismatch.' }
}
$RepoDir = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Commit = (Run 'git' @('-C',$RepoDir,'rev-parse','HEAD') | Out-String).Trim()
$tmp = Join-Path ([IO.Path]::GetTempPath()) ('otm-release-test-'+[guid]::NewGuid().ToString('N'))
try {
    New-Item -ItemType Directory -Path $tmp | Out-Null
    $archive = Join-Path $tmp 'source.zip'
    Run 'git' @('-C',$RepoDir,'-c','core.autocrlf=false','archive','--format=zip',"--output=$archive",$Commit,'org-transition-maker.html','org-transition-json-converter.html')
    $src = Join-Path $tmp 'src'; Expand-Archive -LiteralPath $archive -DestinationPath $src
    $html = Join-Path $src 'org-transition-maker.html'; $converter = Join-Path $src 'org-transition-json-converter.html'
    Assert-Blob $html 'org-transition-maker.html'; Assert-Blob $converter 'org-transition-json-converter.html'
    $pdf = Join-Path $src 'manual.pdf'; Set-Content -LiteralPath $pdf -Value 'test PDF bytes'
    $zipPath = Join-Path $src 'release.zip'
    Compress-Archive -LiteralPath $html,$pdf -DestinationPath $zipPath
    $zipExpected = @{'org-transition-maker.html'=(Hash $html);'manual.pdf'=(Hash $pdf)}
    Assert-Zip $zipPath $zipExpected
    $badZip = Join-Path $tmp 'bad.zip'; Compress-Archive -LiteralPath $html,$pdf,$converter -DestinationPath $badZip
    Must-Reject { Assert-Zip $badZip $zipExpected }
    $downloadExpected = $zipExpected.Clone();$downloadExpected['release.zip']=Hash $zipPath;$downloadExpected['org-transition-json-converter.html']=Hash $converter
    Assert-DownloadedAssets $src $downloadExpected
    Add-Content -LiteralPath $converter -Value 'modified'
    Must-Reject { Assert-Blob $converter 'org-transition-json-converter.html' }
    Must-Reject { Assert-DownloadedAssets $src $downloadExpected }
    Remove-Item -LiteralPath $converter
    $downloadExpected.Remove('org-transition-json-converter.html')
    Assert-DownloadedAssets $src $downloadExpected
    Set-Content -LiteralPath (Join-Path $src 'extra.txt') -Value 'extra'
    Must-Reject { Assert-DownloadedAssets $src $downloadExpected }
    Write-Output 'PASS legacy note formats; real Git blob, two-entry ZIP, downloaded hashes, 3/4 file sets and mismatch rejection'
} finally { if (Test-Path $tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force } }

# New contract tests: synthetic metadata only, no release/tag API calls.
. (Join-Path $PSScriptRoot '../scripts/release-contract.ps1')
$plan = [ordered]@{version='2.0.2';schema=7;manualPath='docs/manual/manual-v200.pdf';manualVersion='2.0.0';manualSha256=('d'*64);flowContract=2;managementIssue=999;manualReason='unchanged';manualApproval='approved fixture'}
$json = $plan | ConvertTo-Json -Compress
if ((Read-ReleasePlan $json).manualVersion -cne '2.0.0') { throw 'Plan parse mismatch.' }
Must-Reject { Read-ReleasePlan ($json.Replace('manual-v200.pdf','../bad.pdf')) }
Must-Reject { Read-ReleasePlan ($json.Replace('"schema":7','"schema":"7"')) }
Must-Reject { Read-ReleasePlan ($json.Replace('"schema":7','"schema":7,"schema":7')) }
Must-Reject { Read-ReleasePlan ($json.Replace('"schema":7','"unknown":7')) }
Write-Output 'PASS two-file plan schema and invalid input rejection'
$hashes = @{'org-transition-maker.html'=('c'*64);'manual.pdf'=('d'*64)}
$body = 'approved notes'
$bodyHash = Get-TextSha256 $body
$release = [pscustomobject]@{name='v2.0.2';body=$body;assets=@(
    [pscustomobject]@{name='org-transition-maker.html';id=1;size=123;state='uploaded';digest=('sha256:'+('c'*64))},
    [pscustomobject]@{name='manual.pdf';id=2;size=456;state='uploaded';digest=('sha256:'+('d'*64))}
)}
$approved = Assert-TwoAssets $release $hashes $bodyHash 'v2.0.2'
Assert-CandidateAssets (Assert-TwoAssets $release $hashes $bodyHash 'v2.0.2') $approved
$release.assets[1].name='Manual.pdf'
Must-Reject { Assert-TwoAssets $release $hashes $bodyHash 'v2.0.2' }
$release.assets[1].name='manual.pdf'
$release.assets[1].id=3
Must-Reject { Assert-CandidateAssets (Assert-TwoAssets $release $hashes $bodyHash 'v2.0.2') $approved }
$release.assets[1].id=2
$release.body='changed'
Must-Reject { Assert-TwoAssets $release $hashes $bodyHash 'v2.0.2' }
$release.body=$body
$assets=$release.assets; $release.assets=@($assets[0])
Must-Reject { Assert-TwoAssets $release $hashes $bodyHash 'v2.0.2' }
$release.assets=@($assets)+@($assets[0])
Must-Reject { Assert-TwoAssets $release $hashes $bodyHash 'v2.0.2' }
$release.assets=$assets
$lf="approved`nnotes`n"
$crlf=$lf.Replace("`n","`r`n")
$approvedBodyHash=Get-TextSha256 $lf
$pub=@{draft=$false;prerelease=$false;immutable=$true;body=$lf;name='v2.0.2';assets=$assets}
if((Get-ReleaseBodyComparison $pub $approvedBodyHash -Published).method -cne 'exact'){throw 'Published LF rejected.'}
$pub.body=$crlf
Must-Reject { Assert-TwoAssets $pub $hashes $approvedBodyHash 'v2.0.2' }
$null=Assert-TwoAssets $pub $hashes $approvedBodyHash 'v2.0.2' -Published
if((Get-ReleaseBodyComparison $pub $approvedBodyHash -Published).method -cne 'CRLF-only'){throw 'CRLF comparison missing.'}
foreach($bad in @("approved`r`nnotes`n","approved`rnotes`r`n",($crlf+"`r`n"),($crlf.Replace('notes','notes ')),($crlf.Replace('notes','nótes')),($crlf.Replace('notes','https://example.invalid')),($crlf.Replace('notes',('a'*64))))){
    $pub.body=$bad
    Must-Reject { Assert-TwoAssets $pub $hashes $approvedBodyHash 'v2.0.2' -Published }
}
$pub.body=$crlf
foreach($key in @('draft','prerelease','immutable')){
    $pub[$key]=!$pub[$key]
    Must-Reject { Assert-TwoAssets $pub $hashes $approvedBodyHash 'v2.0.2' -Published }
    $pub[$key]=!$pub[$key]
}
$pub.name='wrong title'
Must-Reject { Assert-TwoAssets $pub $hashes $approvedBodyHash 'v2.0.2' -Published }
Write-Output 'DETAIL published-only CRLF comparison and strict raw/state/title rejection'
Write-Output 'PASS strict two assets and approved candidate identity'
$path='.github/workflows/verify.yml'
$run1=[pscustomobject]@{id=1;run_number=1;run_attempt=1;head_sha=$commit;head_branch='main';path=$path;event='push';status='completed';conclusion='success'}
$run2=$run1.PSObject.Copy();$run2.id=2;$run2.run_number=2;$run2.conclusion='failure'
Must-Reject { Select-LatestSuccessfulRun @($run1,$run2) $commit $path }
$run2.status='in_progress'
Must-Reject { Select-LatestSuccessfulRun @($run1,$run2) $commit $path }
$run2.status='completed';$run2.conclusion='success'
if ((Select-LatestSuccessfulRun @($run1,$run2) $commit $path).id -ne 2) { throw 'Selected old run.' }
Must-Reject { Select-LatestSuccessfulRun @($run1,$run2) ('f'*40) $path }
Write-Output 'PASS latest matching run and failed or missing run rejection'


# Real Git blob fixture for fixed-name PDF and deterministic notes.
$fixture = Join-Path ([IO.Path]::GetTempPath()) ('otm-two-'+[guid]::NewGuid().ToString('N'))
try {
    New-Item -ItemType Directory -Path (Join-Path $fixture 'repo/docs/manual') -Force | Out-Null
    $repoDirFixture = Join-Path $fixture 'repo'
    Invoke-ReleaseGit $repoDirFixture @('init','-q') | Out-Null
    Invoke-ReleaseGit $repoDirFixture @('config','user.name','fixture') | Out-Null
    Invoke-ReleaseGit $repoDirFixture @('config','user.email','fixture@example.invalid') | Out-Null
    Set-Content -LiteralPath (Join-Path $repoDirFixture 'org-transition-maker.html') -Value @('Version 2.0.2',"const APP_VERSION = '2.0.2';",'const SCHEMA_VERSION = 7;',"<meta content=""default-src 'none'; connect-src 'none'"">")
    $fixturePdf = Join-Path $repoDirFixture 'docs/manual/manual-v200.pdf'
    Set-Content -LiteralPath $fixturePdf -Value '%PDF-fixture'
    $plan.manualSha256=(Get-FileHash -LiteralPath $fixturePdf -Algorithm SHA256).Hash.ToLowerInvariant()
    Set-Content -LiteralPath (Join-Path $repoDirFixture 'docs/release-plan.json') -Value ($plan | ConvertTo-Json -Compress)
    Set-Content -LiteralPath (Join-Path $repoDirFixture 'CHANGELOG.md') -Value @('## v2.0.2','fixture change')
    Invoke-ReleaseGit $repoDirFixture @('add','.') | Out-Null
    Invoke-ReleaseGit $repoDirFixture @('commit','-qm','fixture') | Out-Null
    $fixtureCommit=(Invoke-ReleaseGit $repoDirFixture @('rev-parse','HEAD') | Out-String).Trim()
    $fixtureBlob=(Invoke-ReleaseGit $repoDirFixture @('rev-parse','HEAD:docs/release-plan.json') | Out-String).Trim()
    $a=New-TwoAssetCandidate $repoDirFixture $fixtureCommit $plan $fixtureBlob (Join-Path $fixture 'one')
    $b=New-TwoAssetCandidate $repoDirFixture $fixtureCommit $plan $fixtureBlob (Join-Path $fixture 'two')
    if ($a.bodyHash -cne $b.bodyHash -or (Split-Path -Leaf $a.pdf) -cne 'manual.pdf' -or $a.hashes['manual.pdf'] -cne $plan.manualSha256 -or @(Get-ChildItem -LiteralPath $a.directory).Count -ne 2) { throw 'Candidate fixture mismatch.' }
    $badPlan=Read-ReleasePlan ($plan | ConvertTo-Json -Compress);$badPlan.manualSha256='e'*64
    Must-Reject { New-TwoAssetCandidate $repoDirFixture $fixtureCommit $badPlan $fixtureBlob (Join-Path $fixture 'bad') }
    Write-Output 'PASS real Git two-file candidate and manual byte reuse'
} finally { if(Test-Path -LiteralPath $fixture){Remove-Item -LiteralPath $fixture -Recurse -Force} }

$rec = @{type='PREPARE_APPROVED';repo='rma-mylab/org-transition-maker';issue=999;tag='v2.0.2';commit=$commit;planBlob=$fixtureBlob;approvalText='fixture approval';approvalSource='ai-transcription';recordedBy='rma-mylab';approvalTime='2026-01-01T00:00:00Z';scope='prepare';immutableConfirmed=$true}
function Approval-Comment($Record,[long]$Id,[string]$Date) {
    [pscustomobject]@{id=$Id;body=('OTM-RELEASE-APPROVAL'+[char]10+($Record | ConvertTo-Json -Compress -Depth 20));user=@{id=235097729};created_at=$Date;updated_at=$Date}
}
$c=Approval-Comment $rec 1 '2026-01-01T00:01:00Z'
if ((Get-ReleaseApproval @($c) 999 'v2.0.2' $commit $fixtureBlob 'PREPARE_APPROVED').id -ne 1) { throw 'Approval mismatch.' }
Must-Reject { Get-ReleaseApproval @() 999 'v2.0.2' $commit $fixtureBlob 'PREPARE_APPROVED' }
$c.updated_at='2026-01-01T00:02:00Z'
Must-Reject { Get-ReleaseApproval @($c) 999 'v2.0.2' $commit $fixtureBlob 'PREPARE_APPROVED' }
$c.updated_at=$c.created_at
$c2=Approval-Comment $rec 2 '2026-01-01T00:02:00Z'
Must-Reject { Get-ReleaseApproval @($c,$c2) 999 'v2.0.2' $commit $fixtureBlob 'PREPARE_APPROVED' }
$rev=$rec.Clone();$rev.type='REVOKED';$rev.targetCommentId=1
$c3=Approval-Comment $rev 3 '2026-01-01T00:03:00Z'
Must-Reject { Get-ReleaseApproval @($c,$c3) 999 'v2.0.2' $commit $fixtureBlob 'PREPARE_APPROVED' }
if ((Get-ReleaseApproval @($c,$c2,$c3) 999 'v2.0.2' $commit $fixtureBlob 'PREPARE_APPROVED').id -ne 2) { throw 'Revocation mismatch.' }
# Fixed historical scope and immutable comment pair, not fixture-generated IDs.
$old=$rec.Clone();$old.repo='rmatsuoka-jpn/org-transition-maker';$old.recordedBy='rmatsuoka-jpn';$old.issue=155;$old.tag='v2.1.0';$old.commit='27ff6883b11c71789db69725fc090cfe52f59363';$old.planBlob='8819fc53810dbcabe97236d7beabfa3559f11ff8'
$old.approvalTime='2026-12-09T04:17:00Z'
$op=Approval-Comment $old 7540166231 '2026-12-09T04:18:00Z'
$oldPub=$old.Clone();$oldPub.type='PUBLISH_APPROVED';$oldPub.scope='publish';$oldPub.releaseId=474676212;$oldPub.prepareCommentId=7540166231;$oldPub.runId=1;$oldPub.runAttempt=1;$oldPub.artifactId=2;$oldPub.artifactDigest='sha256:'+('a'*64);$oldPub.manifest=@{repo=$old.repo};$oldPub.auditCommentId=3;$oldPub.approvalTime='2026-12-09T04:52:00Z'
$ou=Approval-Comment $oldPub 7540770550 '2026-12-09T04:52:42Z'
$argsOld=@(155,'v2.1.0',$old.commit,$old.planBlob,'PREPARE_APPROVED',474676212)
if((Get-ReleaseApproval @($op,$ou) @argsOld).id -ne 7540166231){throw 'Historical prepare mismatch.'}
$argsOld[4]='PUBLISH_APPROVED'
if((Get-ReleaseApproval @($op,$ou) @argsOld).id -ne 7540770550){throw 'Historical publish mismatch.'}
Must-Reject { Get-ReleaseApproval @($op,$ou) 155 'v2.1.0' $old.commit $old.planBlob 'PREPARE_APPROVED' }
Must-Reject { Get-ReleaseApproval @($op,$ou) 155 'v2.1.0' $old.commit $old.planBlob 'PREPARE_APPROVED' 474676213 }
Must-Reject { Get-ReleaseApproval @($op) @argsOld }
$bad=Approval-Comment $oldPub 7540166231 '2026-12-09T04:52:42Z'
Must-Reject { Get-ReleaseApproval @($op,$bad) @argsOld }
$new=$oldPub.Clone();$new.repo='rma-mylab/org-transition-maker';$new.recordedBy='rma-mylab'
$replacement=Approval-Comment $new 9 '2026-12-09T04:53:00Z'
Must-Reject { Get-ReleaseApproval @($op,$replacement) @argsOld }
$cancel=$new.Clone();$cancel.type='REVOKED';$cancel.targetCommentId=7540770550
$cancelComment=Approval-Comment $cancel 10 '2026-12-10T00:00:00Z'
Must-Reject { Get-ReleaseApproval @($op,$ou,$cancelComment) @argsOld }
Must-Reject { Get-ReleaseApproval @($op,$ou,$cancelComment,$replacement) @argsOld }
Write-Output 'PASS approval provenance and missing edited ambiguous revoked rejection'

& (Join-Path $PSScriptRoot 'release-flow.test.ps1')
