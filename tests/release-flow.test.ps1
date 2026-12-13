# Run the real release.ps1 entry and flow against a local Git repository and
# in-process gh/curl doubles. No real GitHub writes, tags, or release are made.
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot '../scripts/release-contract.ps1')
function Reject([scriptblock]$Action) {
    $ok=$false
    try { & $Action | Out-Null } catch { $ok=$true }
    if(!$ok) { throw 'Expected CLI rejection.' }
}
$fixture=Join-Path ([IO.Path]::GetTempPath()) ('otm-flow-test-'+[guid]::NewGuid().ToString('N'))
$envNames=@('GITHUB_REPOSITORY_ID','GITHUB_REPOSITORY_OWNER_ID','GITHUB_SERVER_URL','GITHUB_REPOSITORY','GITHUB_EVENT_NAME','GITHUB_EVENT_PATH','GITHUB_REF','GITHUB_SHA','GITHUB_RUN_ID','GITHUB_RUN_ATTEMPT','GITHUB_OUTPUT','GH_TOKEN')
$oldEnv=@{}
foreach($k in $envNames){$oldEnv[$k]=[Environment]::GetEnvironmentVariable($k)}
$global:otmFixture_realGit=(Get-Command git -CommandType Application | Select-Object -First 1).Source
$global:otmFixture_stubRepo='rma-mylab/org-transition-maker'
try {
    $global:otmFixture_localRepo=Join-Path $fixture 'repo'
    New-Item -ItemType Directory -Path (Join-Path $global:otmFixture_localRepo 'docs/manual') -Force | Out-Null
    Invoke-ReleaseGit $global:otmFixture_localRepo @('init','-q') | Out-Null
    Invoke-ReleaseGit $global:otmFixture_localRepo @('config','user.name','fixture') | Out-Null
    Invoke-ReleaseGit $global:otmFixture_localRepo @('config','user.email','fixture@example.invalid') | Out-Null
    Set-Content -LiteralPath (Join-Path $global:otmFixture_localRepo 'org-transition-maker.html') -Value @('Version 2.0.2',"const APP_VERSION = '2.0.2';",'const SCHEMA_VERSION = 7;',"<meta content=""default-src 'none'; connect-src 'none'"">")
    $pdf=Join-Path $global:otmFixture_localRepo 'docs/manual/manual-v200.pdf'
    Set-Content -LiteralPath $pdf -Value '%PDF-fixture'
    $plan=@{version='2.0.2';schema=7;manualPath='docs/manual/manual-v200.pdf';manualVersion='2.0.0';manualSha256=(Get-FileHash -LiteralPath $pdf -Algorithm SHA256).Hash.ToLowerInvariant();flowContract=2;managementIssue=999;manualReason='unchanged';manualApproval='fixture'}
    Set-Content -LiteralPath (Join-Path $global:otmFixture_localRepo 'docs/release-plan.json') -Value ($plan | ConvertTo-Json -Compress)
    Set-Content -LiteralPath (Join-Path $global:otmFixture_localRepo 'CHANGELOG.md') -Value @('## v2.0.2','fixture change')
    Invoke-ReleaseGit $global:otmFixture_localRepo @('add','.') | Out-Null
    Invoke-ReleaseGit $global:otmFixture_localRepo @('commit','-qm','fixture') | Out-Null
    $global:otmFixture_sha=(Invoke-ReleaseGit $global:otmFixture_localRepo @('rev-parse','HEAD') | Out-String).Trim()
    $blob=(Invoke-ReleaseGit $global:otmFixture_localRepo @('rev-parse','HEAD:docs/release-plan.json') | Out-String).Trim()
    $now=[DateTimeOffset]::UtcNow
    function NewComment($Record,[long]$Id,$Time,[string]$Marker='OTM-RELEASE-APPROVAL'){
        $date=$Time.ToString('o')
        return @{id=$Id;user=@{id=235097729};created_at=$date;updated_at=$date;body=($Marker+[char]10+($Record | ConvertTo-Json -Depth 40 -Compress))}
    }
    $rec=@{type='PREPARE_APPROVED';repo=$global:otmFixture_stubRepo;issue=999;tag='v2.0.2';commit=$global:otmFixture_sha;planBlob=$blob;approvalText='fixture';approvalSource='ai-transcription';recordedBy='rma-mylab';approvalTime=$now.AddMinutes(-40).ToString('o');scope='prepare';immutableConfirmed=$true}
    $prepare=NewComment $rec 1 ($now.AddMinutes(-30))
    $global:otmFixture_state=@{comments=@($prepare);release=$null;writes=0;bytes=@{};tag=$false;failedRun=$false;badDownload=$false;artifact=$null;zip=$null;remoteMain=$global:otmFixture_sha;pagesRun='101';downloadStatus='200';downloadExit=0;downloadException=$false;badZip=$false;badPages=$false;changeBody=$false;downloadCalls=0;redirects=0}
    $global:otmFixture_runs=@{
        '100'=@{id=100;run_number=1;run_attempt=1;head_sha=$global:otmFixture_sha;head_branch='main';path='.github/workflows/verify.yml';event='push';status='completed';conclusion='success'};
        '101'=@{id=101;run_number=1;run_attempt=1;head_sha=$global:otmFixture_sha;head_branch='main';path='.github/workflows/pages.yml';event='push';status='completed';conclusion='success'};
        '500'=@{id=500;run_number=2;run_attempt=1;head_sha=$global:otmFixture_sha;head_branch='main';path='.github/workflows/release.yml';event='workflow_dispatch';status='completed';conclusion='success';created_at=$now.AddMinutes(-20).ToString('o');updated_at=$now.AddMinutes(-15).ToString('o')}
    }
    # Network doubles reject every unexpected route or method. Git fetch is local-only.
    function git {
        if($args -contains 'fetch'){
            if($args[-1] -cnotin @($global:otmFixture_sha,$global:otmFixture_state.remoteMain)) { throw 'Unexpected fixture fetch.' }
            $global:LASTEXITCODE=0
            return
        }
        # Only this fixture maps the fixed historical SHA to a local commit.
        if($global:otmFixture_state.legacyRealSha){
            $fixed=$global:otmFixture_sha
            if($args -contains 'rev-parse' -and $args[-1] -ceq "$fixed^{commit}"){$global:LASTEXITCODE=0;return $fixed}
            if($args -contains 'rev-parse' -and $args[-1] -ceq ($fixed+':docs/release-plan.json')){$global:LASTEXITCODE=0;return '8819fc53810dbcabe97236d7beabfa3559f11ff8'}
            for($i=0;$i -lt $args.Count;$i++){
                if($args[$i] -ceq $fixed -or ([string]$args[$i]).StartsWith($fixed+':')){
                    $args[$i]=([string]$args[$i]).Replace($fixed,$global:otmFixture_state.legacyRealSha)
                }
            }
        }
        & $global:otmFixture_realGit @args
        $global:LASTEXITCODE=$LASTEXITCODE
    }
    function gh {
        $global:LASTEXITCODE=0
        if($args[0] -cne 'api' -or $args[1] -cne '--hostname' -or $args[2] -cne 'github.com') { throw 'Unexpected gh command or host.' }
        $args=@($args[0])+@($args | Select-Object -Skip 3)
        if($args -contains '--method'){
            if($env:GH_TOKEN -cne 'fixture-draft-write'){throw 'Read token cannot mutate.'}
            if($args[2] -cne 'POST' -or $args[3] -cne "repos/$global:otmFixture_stubRepo/releases" -or $global:otmFixture_state.release) { throw 'Forbidden fixture mutation.' }
            $p=Get-Content -LiteralPath $args[-1] -Raw | ConvertFrom-Json -AsHashtable
            if($p.draft -ne $true -or $p.prerelease -ne $false -or $p.target_commitish -cne $global:otmFixture_sha) { throw 'Unsafe create body.' }
            $global:otmFixture_state.writes++
            $global:otmFixture_state.release=@{id=42;tag_name=$p.tag_name;target_commitish=$p.target_commitish;name=$p.name;body=$p.body;draft=$true;prerelease=$false;immutable=$false;assets=@()}
            return (ConvertTo-Json -InputObject $global:otmFixture_state.release -Depth 40 -Compress)
        }
        $path=[string]$args[-1]
        if($path -ceq "repos/$global:otmFixture_stubRepo"){
            if($global:otmFixture_state.badRepository){return (ConvertTo-Json -Compress -InputObject @{full_name=$global:otmFixture_stubRepo;id=1480648368;owner=@{id=235097729}})}
            return (ConvertTo-Json -Compress -InputObject @{full_name=$global:otmFixture_stubRepo;id=1480648367;owner=@{id=235097729}})
        }
        $prefix="repos/$global:otmFixture_stubRepo/"
        if(!$path.StartsWith($prefix)) { throw 'Unexpected fixture API.' }
        $path=$path.Substring($prefix.Length)
        # Read-only token must not call draft list at all before publication.
        if($env:GH_TOKEN -ceq 'fixture-read' -and (!$global:otmFixture_state.release -or $global:otmFixture_state.release.draft) -and $path -match '^releases(?:/|\?)'){throw 'Draft API unavailable to read token.'}
        $data=switch -Regex ($path) {
            '^branches/main$' { @{commit=@{sha=$global:otmFixture_state.remoteMain}};break }
            '^issues/999
            '^issues/999/comments\?' { ,(,@($global:otmFixture_state.comments));break }
            '^releases\?' { if($global:otmFixture_state.release){,(,@($global:otmFixture_state.release))}else{,(,@())};break }
            '^releases/42$' { if(!$global:otmFixture_state.release){throw 'Missing fixture release.'};$global:otmFixture_state.release;break }
            '^releases/42/assets\?' { ,(,@($global:otmFixture_state.release.assets));break }
            '^releases/474676212
            '^git/matching-refs/tags/v2\.0\.2$' { if($global:otmFixture_state.tag){,@(@{ref='refs/tags/v2.0.2';object=@{type='commit';sha=$global:otmFixture_sha}})}else{,@()};break }
            '^actions/workflows/(verify|pages)\.yml/runs\?' {
                $id=if($Matches[1] -ceq 'verify'){'100'}else{$global:otmFixture_state.pagesRun}
                $run=$global:otmFixture_runs[$id].Clone()
                if($global:otmFixture_state.failedRun){$run.conclusion='failure'}
                ,@(@{workflow_runs=@($run)})
                break
            }
            '^actions/runs/([0-9]+)(/attempts/1)?$' { $global:otmFixture_runs[$Matches[1]];break }
            '^actions/artifacts/600$' { $global:otmFixture_state.artifact;break }
            default { throw "Unexpected fixture API route: $path" }
        }
        ConvertTo-Json -InputObject $data -Depth 50 -Compress
    }
    function curl {
        $global:LASTEXITCODE=0
        $url=[string]$args[-1]
        if($args -contains '--request'){
            if($env:GH_TOKEN -cne 'fixture-draft-write'){throw 'Read token cannot upload.'}
            if($args[[Array]::IndexOf($args,'--request')+1] -cne 'POST' -or $url -cnotmatch '^https://uploads\.github\.com/repos/rma-mylab/org-transition-maker/releases/42/assets\?name=(org-transition-maker\.html|manual\.pdf)$' -or !$global:otmFixture_state.release.draft){throw 'Forbidden fixture upload.'}
            $name=$Matches[1]
            if($global:otmFixture_state.bytes.ContainsKey($name)){throw 'Duplicate fixture upload.'}
            $file=$args[[Array]::IndexOf($args,'--data-binary')+1].Substring(1)
            $bytes=[IO.File]::ReadAllBytes($file)
            $asset=@{id=(201+$global:otmFixture_state.bytes.Count);name=$name;state='uploaded';size=$bytes.Length;digest=('sha256:'+[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant())}
            $global:otmFixture_state.bytes[$name]=$bytes
            $global:otmFixture_state.release.assets+=@($asset)
            $global:otmFixture_state.writes++
            return (ConvertTo-Json -InputObject $asset -Compress)
        }
        $global:otmFixture_state.downloadCalls++
        $headers=@(for($i=0;$i -lt $args.Count;$i++){if($args[$i] -ceq '--header'){$args[$i+1]}})
        if($args[0] -cne '--disable' -or $args -ccontains '--location' -or $args -ccontains '--location-trusted' -or
            $args[[Array]::IndexOf($args,'--proto')+1] -cne '=https' -or
            $args[[Array]::IndexOf($args,'--proto-redir')+1] -cne '=https' -or
            $args[[Array]::IndexOf($args,'--write-out')+1] -cne '%{http_code}|%{url_effective}|%{redirect_url}') { throw 'Unsafe download arguments.' }
        $expectedAccept=if($url -cmatch '/actions/artifacts/[1-9][0-9]*/zip$'){'application/vnd.github+json'}elseif($url -cmatch '/releases/assets/[1-9][0-9]*$'){'application/octet-stream'}else{$null}
        if($expectedAccept) {
            if($headers.Count -ne 2 -or $headers -cnotcontains "Accept: $expectedAccept" -or $headers -cnotcontains "Authorization: Bearer $env:GH_TOKEN"){throw 'Incorrect download authentication or Accept.'}
        }elseif($headers.Count -ne 0){throw 'Unexpected public download authentication.'}
        $out=$args[[Array]::IndexOf($args,'--output')+1]
        if($url -cmatch '^https://rma-mylab\.github\.io/org-transition-maker/(org-transition-maker\.html)?$'){
            if($global:otmFixture_state.pagesRedirect){return "302|$url|https://example.invalid/pages"}
            if($global:otmFixture_state.badPages){[IO.File]::WriteAllText($out,'bad pages')}else{[IO.File]::Copy((Join-Path $global:otmFixture_localRepo 'org-transition-maker.html'),$out)}
        }elseif($url -cmatch '^https://api\.github\.com/repos/rma-mylab/org-transition-maker/releases/assets/([0-9]+)$'){
            $id=[long]$Matches[1]
            $a=@($global:otmFixture_state.release.assets | Where-Object {$_.id -eq $id})
            if($a.Count -ne 1){throw 'Missing fixture asset.'}
            if($global:otmFixture_state.badDownload){[IO.File]::WriteAllText($out,'bad')}else{[IO.File]::WriteAllBytes($out,$global:otmFixture_state.bytes[$a[0].name])}
        }elseif($url -ceq "https://api.github.com/repos/$global:otmFixture_stubRepo/actions/artifacts/600/zip"){
            if($global:otmFixture_state.downloadException){throw 'synthetic-secret https://example.invalid/?sig=synthetic-signature'}
            if($global:otmFixture_state.downloadStatus -cne '200' -or $global:otmFixture_state.downloadExit -ne 0){

                if($global:otmFixture_state.downloadStatus -ceq '415'){
                    # ネットワークなしの実native stderr/exit経路。
                    $child=(Get-Command pwsh -CommandType Application | Select-Object -First 1).Source
                    & $child -NoProfile -Command '[Console]::Error.WriteLine("synthetic-secret https://example.invalid/?sig=synthetic-signature"); [Console]::Write("415|https://api.github.com/repos/rma-mylab/org-transition-maker/actions/artifacts/600/zip|"); exit 22'
                    $global:LASTEXITCODE=$LASTEXITCODE
                    return
                }
                Write-Error 'synthetic-secret https://example.invalid/?sig=synthetic-signature' -ErrorAction Continue
                $global:LASTEXITCODE=$global:otmFixture_state.downloadExit
                return "$($global:otmFixture_state.downloadStatus)|$url|"
            }
            # Explicit redirect is inspected before the next request.
            $global:otmFixture_state.redirects++
            if($global:otmFixture_state.oldRedirect){return "302|$url|https://api.github.com/repos/rmatsuoka-jpn/org-transition-maker/actions/artifacts/600/zip"}
            return "302|$url|https://storage.example.invalid/fixture.zip?sig=synthetic"
        }elseif($url -ceq 'https://storage.example.invalid/fixture.zip?sig=synthetic'){
            if($global:otmFixture_state.badZip){[IO.File]::WriteAllText($out,'corrupt archive')}else{[IO.File]::Copy($global:otmFixture_state.zip,$out)}
        }else{throw 'Unexpected fixture download.'}
        if($global:otmFixture_state.changeBody -and $url -cmatch '/releases/assets/[1-9][0-9]*$'){
            $global:otmFixture_state.release.body=$global:otmFixture_state.release.body.Replace("`r`n","`n")
        }
        return "200|$url|"
    }
    $env:GITHUB_REPOSITORY_ID='1480648367'
    $env:GITHUB_REPOSITORY_OWNER_ID='235097729'
    $env:GITHUB_SERVER_URL='https://github.com'
    $env:GITHUB_REPOSITORY=$global:otmFixture_stubRepo
    $env:GITHUB_EVENT_NAME='workflow_dispatch'
    $env:GITHUB_EVENT_PATH=Join-Path $fixture 'event.json'
    $env:GITHUB_REF='refs/heads/main'
    $env:GITHUB_SHA=$global:otmFixture_sha
    $env:GITHUB_RUN_ID='500'
    $env:GITHUB_RUN_ATTEMPT='1'
    $env:GH_TOKEN='synthetic-token-no-network'
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value (@{repository=@{full_name=$global:otmFixture_stubRepo;id=1480648367;owner=@{id=235097729}}} | ConvertTo-Json -Depth 10)
    # ダウンロードの実関数だけを抽出。不正宛先はcurlに到達する前に拒否する。
    $tokens=$null;$parseErrors=$null
    $flowAst=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot '../scripts/release-flow.ps1'),[ref]$tokens,[ref]$parseErrors)
    if($parseErrors.Count){throw 'Flow parse failure.'}
    $downloadAst=$flowAst.Find({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq 'Download'},$true)
    if(!$downloadAst){throw 'Missing Download function.'}
    . ([scriptblock]::Create($downloadAst.Extent.Text))
    $target=Join-Path $fixture 'approved-artifact.zip'
    $apiBase="https://api.github.com/repos/$global:otmFixture_stubRepo"
    $beforeCalls=$global:otmFixture_state.downloadCalls
    Reject { Download ApprovedArtifact "http://api.github.com/repos/$global:otmFixture_stubRepo/actions/artifacts/600/zip" $target }
    Reject { Download ApprovedArtifact 'https://api.github.com/repos/other/repo/actions/artifacts/600/zip' $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/0/zip" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip?extra=1" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip`n" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip" (Join-Path $fixture 'unexpected.zip') }
    Reject { Download ReleaseAsset "$apiBase/actions/artifacts/600/zip" (Join-Path $fixture 'manual.pdf') }
    Reject { Download Pages "$apiBase/releases/assets/201" (Join-Path $fixture 'pages-index.html') }
    $env:GH_TOKEN=''
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip" $target }
    $env:GH_TOKEN='synthetic-token-no-network'
    if($global:otmFixture_state.downloadCalls -ne $beforeCalls){throw 'Invalid download reached curl.'}
    Write-Output 'DETAIL download purpose, URL, file and authentication rejection before curl'
    $entry=Join-Path $PSScriptRoot '../scripts/release.ps1'
    function Execute([string]$Stage,[string]$Mode,[long]$Id=0,[string]$Created='',[string]$Evidence=''){
        if($global:otmFixture_state.legacyRealSha){$global:otmFixture_state.commentReads=0}
        $env:GH_TOKEN=if($Stage -cne 'Entry' -and $Mode -cin @('Prepare','VerifyDraft')){'fixture-draft-write'}else{'fixture-read'}
        $env:GITHUB_OUTPUT=Join-Path $fixture ([guid]::NewGuid().ToString('N')+'.out')
        if(!$Evidence){$Evidence=Join-Path $fixture ([guid]::NewGuid().ToString('N')+'-evidence')}
        $inputSha=if($env:GITHUB_EVENT_NAME -ceq 'release'){''}else{$global:otmFixture_sha}
        & $entry -AssetContract TwoFiles -Stage $Stage -Mode $Mode -Commit $inputSha -ReleaseId $Id -CreatedSnapshot $Created -RepoDir $global:otmFixture_localRepo -EvidenceDir $Evidence | Out-Null
        Get-Content -LiteralPath $env:GITHUB_OUTPUT
    }
    Reject { & $entry -Mode Prepare -Version '2.0.2' }
    Reject { & $entry -AssetContract TwoFiles -Mode Prepare -Stage Entry -ExpectedZipSha256 ('a'*64) }
    foreach($k in @('GITHUB_REPOSITORY_ID','GITHUB_REPOSITORY_OWNER_ID','GITHUB_SERVER_URL','GITHUB_REPOSITORY')){
        $savedValue=[Environment]::GetEnvironmentVariable($k)
        [Environment]::SetEnvironmentVariable($k,'invalid')
        Reject { Execute Entry Prepare }
        Reject { Execute Create Prepare }
        [Environment]::SetEnvironmentVariable($k,$savedValue)
    }
    $global:otmFixture_state.badRepository=$true
    Reject { Execute Entry Prepare }
    Reject { Execute Create Prepare }
    $global:otmFixture_state.badRepository=$false
    $savedEvent=Get-Content -LiteralPath $env:GITHUB_EVENT_PATH -Raw
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value '{}'
    Reject { Execute Entry Prepare }
    Reject { Execute Create Prepare }
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value $savedEvent
    $env:GITHUB_REF='refs/heads/other'
    Reject { Execute Entry Prepare }
    Reject { Execute Create Prepare }
    $env:GITHUB_REF='refs/heads/main'
    $global:otmFixture_state.comments=@()
    Reject { Execute Create Prepare }
    $global:otmFixture_state.comments=@($prepare)
    $global:otmFixture_state.failedRun=$true
    Reject { Execute Create Prepare }
    $global:otmFixture_state.failedRun=$false
    if($global:otmFixture_state.writes -ne 0 -or 'state=APPLICABLE' -cnotin @(Execute Entry Prepare)){throw 'Entry performed mutation or failed.'}
    $createdLine=@(Execute Create Prepare | Where-Object { $_.StartsWith('created=') })
    if($createdLine.Count -ne 1 -or $global:otmFixture_state.writes -ne 3){throw 'New draft mutation count mismatch.'}
    $created=$createdLine[0].Substring(8)
    # Entry succeeds even when drafts are hidden from its token; duplicate creation
    # must still be blocked before any POST by the write-capable Create stage.
    if('state=APPLICABLE' -cnotin @(Execute Entry Prepare)){throw 'Read entry attempted draft list.'}
    Reject { Execute Create Prepare }
    if('state=APPLICABLE' -cnotin @(Execute Entry VerifyDraft 42)){throw 'Draft recovery entry attempted privileged read.'}
    if($global:otmFixture_state.writes -ne 3){throw 'Duplicate create mutated.'}
    $evidence=Join-Path $fixture 'evidence'
    if('state=VERIFIED_DRAFT' -cnotin @(Execute Verify Prepare 0 $created $evidence)){throw 'Prepare verification failed.'}
    if('state=VERIFIED_DRAFT' -cnotin @(Execute Verify VerifyDraft 42)){throw 'Read-only draft verification failed.'}
    $lfBody=$global:otmFixture_state.release.body
    $crlfBody=$lfBody.Replace("`n","`r`n")
    if($crlfBody -ceq $lfBody){throw 'Fixture requires LF body.'}
    $global:otmFixture_state.release.body=$crlfBody
    Reject { Execute Verify Prepare 0 $created }
    Reject { Execute Verify VerifyDraft 42 }
    $global:otmFixture_state.release.body=$lfBody
    $global:otmFixture_state.badDownload=$true
    Reject { Execute Verify VerifyDraft 42 }
    $global:otmFixture_state.badDownload=$false
    if($global:otmFixture_state.writes -ne 3){throw 'Read-only stage mutated.'}
    Write-Output 'PASS CLI new draft only, legacy and unsafe input rejection, read-only draft verification'
    # Publish is simulated by changing only the in-memory fixture, never by the code.
    $global:otmFixture_state.release.draft=$false
    $global:otmFixture_state.release.immutable=$true
    $global:otmFixture_state.release.published_at=$now.AddMinutes(-2).ToString('o')
    $global:otmFixture_state.tag=$true
    Reject { Execute Verify VerifyPublished 42 }
    $manifest=Get-Content -LiteralPath (Join-Path $evidence 'manifest.json') -Raw | ConvertFrom-Json -AsHashtable
    $global:otmFixture_state.zip=Join-Path $fixture 'approved.zip'
    Compress-Archive -Path (Join-Path $evidence '*') -DestinationPath $global:otmFixture_state.zip
    $digest='sha256:'+(Get-FileHash -LiteralPath $global:otmFixture_state.zip -Algorithm SHA256).Hash.ToLowerInvariant()
    $expiry=$now.AddDays(1).ToString('o')
    $global:otmFixture_state.artifact=@{id=600;digest=$digest;workflow_run=@{id=500;head_sha=$global:otmFixture_sha};expired=$false;expires_at=$expiry}
    $audit=NewComment @{result='A';commit=$global:otmFixture_sha;releaseId=42;runId=500;runAttempt=1;artifactId=600;artifactDigest=$digest} 2 ($now.AddMinutes(-10)) 'OTM-RELEASE-AUDIT'
    $publish=$rec.Clone();$publish.type='PUBLISH_APPROVED';$publish.scope='publish';$publish.approvalTime=$now.AddMinutes(-6).ToString('o')
    $publish.releaseId=42;$publish.prepareCommentId=1;$publish.runId=500;$publish.runAttempt=1;$publish.artifactId=600;$publish.artifactDigest=$digest;$publish.artifactExpiresAt=$expiry;$publish.auditCommentId=2;$publish.manifest=$manifest
    $pc=NewComment $publish 3 ($now.AddMinutes(-5))
    $global:otmFixture_state.comments=@($prepare,$audit,$pc)
    $env:GITHUB_RUN_ID='501'
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42)){throw 'Manual published LF verification failed.'}
    $global:otmFixture_state.release.body=$crlfBody
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42)){throw 'Manual published CRLF verification failed.'}
    if($global:otmFixture_state.redirects -lt 2){throw 'Approved artifact redirect fixture not reached.'}
    function RejectPublished([string]$Expected=''){
        $captured=[System.Collections.Generic.List[string]]::new()
        $failed=$false
        try { Execute Verify VerifyPublished 42 *>&1 | ForEach-Object { $captured.Add([string]$_) } }
        catch { $failed=$true;$captured.Add([string]$_) }
        if(!$failed -or ($Expected -and ($captured -join "`n") -notmatch $Expected)){throw 'Expected published rejection was not observed.'}
        if(($captured -join "`n") -match 'synthetic-secret|synthetic-signature'){throw 'Download diagnostic leaked synthetic credentials.'}
        if((Test-Path -LiteralPath $env:GITHUB_OUTPUT) -and (Get-Content -LiteralPath $env:GITHUB_OUTPUT -Raw) -match 'VERIFIED_PUBLISHED'){throw 'Rejected published path emitted success.'}
        if($global:otmFixture_state.writes -ne 3){throw 'Rejected published path mutated.'}
    }
    foreach($status in @('415','410','302','204')){
        $global:otmFixture_state.downloadStatus=$status
        $global:otmFixture_state.downloadExit=if($status -cin @('415','410')){22}else{0}
        RejectPublished 'Download failed'
    }
    $global:otmFixture_state.downloadStatus='200';$global:otmFixture_state.downloadExit=22
    RejectPublished 'Download failed'
    $global:otmFixture_state.downloadExit=0
    $global:otmFixture_state.downloadException=$true
    RejectPublished 'Download invocation failed'
    $global:otmFixture_state.downloadException=$false
    $global:otmFixture_state.badZip=$true
    RejectPublished 'Artifact archive hash mismatch'
    $global:otmFixture_state.badZip=$false
    # 実ZIPのdigestが承認値に一致しても内部manifestが不一致なら停止する。
    $badEvidence=Join-Path $fixture 'bad-manifest'
    Copy-Item -LiteralPath $evidence -Destination $badEvidence -Recurse
    $wrongManifest=$manifest.Clone()
    $wrongManifest.bodyHash=('f'*64)
    $wrongManifest | ConvertTo-Json -Depth 40 | Set-Content -LiteralPath (Join-Path $badEvidence 'manifest.json')
    $goodZip=$global:otmFixture_state.zip
    $global:otmFixture_state.zip=Join-Path $fixture 'wrong-manifest.zip'
    Compress-Archive -Path (Join-Path $badEvidence '*') -DestinationPath $global:otmFixture_state.zip
    $wrongDigest='sha256:'+(Get-FileHash -LiteralPath $global:otmFixture_state.zip -Algorithm SHA256).Hash.ToLowerInvariant()
    $wrongPublish=$publish.Clone();$wrongPublish.artifactDigest=$wrongDigest
    $wrongAudit=NewComment @{result='A';commit=$global:otmFixture_sha;releaseId=42;runId=500;runAttempt=1;artifactId=600;artifactDigest=$wrongDigest} 2 ($now.AddMinutes(-10)) 'OTM-RELEASE-AUDIT'
    $global:otmFixture_state.comments=@($prepare,$wrongAudit,(NewComment $wrongPublish 3 ($now.AddMinutes(-5))))
    $global:otmFixture_state.artifact.digest=$wrongDigest
    RejectPublished 'Approved candidate manifest mismatch'
    $global:otmFixture_state.zip=$goodZip
    $global:otmFixture_state.comments=@($prepare,$audit,$pc)
    $global:otmFixture_state.artifact.digest=$digest
    $global:otmFixture_state.badDownload=$true
    RejectPublished 'Downloaded asset mismatch'
    $global:otmFixture_state.badDownload=$false
    $global:otmFixture_state.changeBody=$true
    RejectPublished 'Raw release body changed'
    $global:otmFixture_state.changeBody=$false
    $global:otmFixture_state.release.body=$crlfBody
    $global:otmFixture_state.release.immutable=$false
    Reject { Execute Verify VerifyPublished 42 }
    $global:otmFixture_state.release.immutable=$true
    $global:otmFixture_state.artifact.digest='sha256:'+('f'*64)
    Reject { Execute Verify VerifyPublished 42 }
    $global:otmFixture_state.artifact.digest=$digest
    $env:GITHUB_EVENT_NAME='release';$env:GITHUB_REF='refs/tags/v2.0.2'
    $event=@{action='published';repository=@{full_name=$global:otmFixture_stubRepo;id=1480648367;owner=@{id=235097729}};release=@{id=42;tag_name='v2.0.2';draft=$false;prerelease=$false}}
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value ($event | ConvertTo-Json -Depth 10)
    if('state=APPLICABLE' -cnotin @(Execute Entry VerifyPublished) -or 'state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished)){throw 'Automatic published verification failed.'}
    Reject { Execute Create Prepare }
    # 手動復旧は現在mainのcheckout/Pagesと元承認のGit/CI証跡を区別する。
    $env:GITHUB_EVENT_NAME='workflow_dispatch';$env:GITHUB_REF='refs/heads/main'
    Add-Content -LiteralPath (Join-Path $global:otmFixture_localRepo 'org-transition-maker.html') -Value '<!-- newer main fixture -->'
    Invoke-ReleaseGit $global:otmFixture_localRepo @('add','org-transition-maker.html') | Out-Null
    Invoke-ReleaseGit $global:otmFixture_localRepo @('commit','-qm','new main fixture') | Out-Null
    $newMain=(Invoke-ReleaseGit $global:otmFixture_localRepo @('rev-parse','HEAD') | Out-String).Trim()
    if($newMain -ceq $global:otmFixture_sha){throw 'Fixture main must differ.'}
    $global:otmFixture_state.remoteMain=$newMain
    $global:otmFixture_state.pagesRun='102'
    $newRun=$global:otmFixture_runs['101'].Clone()
    $newRun.id=102;$newRun.run_number=2;$newRun.head_sha=$newMain
    $global:otmFixture_runs['102']=$newRun
    $env:GITHUB_SHA=$newMain
    $recovery=Join-Path $fixture 'recovery-evidence'
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42 '' $recovery)){throw 'Different-main recovery failed.'}
    $proof=Get-Content -LiteralPath (Join-Path $recovery 'manifest.json') -Raw | ConvertFrom-Json -AsHashtable
    if($proof.commit -cne $global:otmFixture_sha -or $proof.bodyHash -cne $manifest.bodyHash -or $proof.verify.id -ne 100 -or
        $proof.pages.sha -cne $newMain -or $proof.pages.runId -ne 102 -or $proof.pages.htmlHash -ceq $manifest.pages.htmlHash){throw 'Original/current evidence was not separated.'}
    $saved=Get-Content -LiteralPath (Join-Path $recovery 'release.json') -Raw | ConvertFrom-Json -AsHashtable
    if($saved.body -cne $crlfBody){throw 'Raw published body was not preserved.'}
    $global:otmFixture_runs['101'].head_sha=$newMain
    RejectPublished 'Original approved push evidence mismatch'
    $global:otmFixture_runs['101'].head_sha=$global:otmFixture_sha
    $global:otmFixture_state.badPages=$true
    RejectPublished 'Pages content mismatch'
    $global:otmFixture_state.badPages=$false
    $global:otmFixture_state.pagesRedirect=$true
    RejectPublished 'Download failed or redirect forbidden'
    $global:otmFixture_state.pagesRedirect=$false
    $global:otmFixture_state.oldRedirect=$true
    RejectPublished 'Download redirect destination forbidden'
    $global:otmFixture_state.oldRedirect=$false
    $global:otmFixture_state.failedRun=$true
    RejectPublished
    $global:otmFixture_state.failedRun=$false
    $env:GITHUB_EVENT_NAME='release';$env:GITHUB_REF='refs/tags/v2.0.2'
    $env:GITHUB_SHA=$global:otmFixture_sha
    $event.release.prerelease=$true;$global:otmFixture_state.release.prerelease=$true
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value ($event | ConvertTo-Json -Depth 10)
    if('state=NOT_APPLICABLE' -cnotin @(Execute Entry VerifyPublished)){throw 'Excluded release incorrectly classified.'}
    if($global:otmFixture_state.writes -ne 3){throw 'Published read-only path mutated.'}
    # Historical fixed-scope test: real local bytes and archive, fixed API identities,
    # no actual old Git objects, GitHub writes, or mutable production test switches.
    $env:GITHUB_EVENT_NAME='workflow_dispatch';$env:GITHUB_REF='refs/heads/main';$env:GITHUB_SHA=$newMain
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value (@{repository=$event.repository} | ConvertTo-Json -Depth 10)
    $oldPlan=$plan.Clone();$oldPlan.version='2.1.0';$oldPlan.managementIssue=155
    Set-Content -LiteralPath (Join-Path $global:otmFixture_localRepo 'docs/release-plan.json') -Value ($oldPlan | ConvertTo-Json -Compress)
    Set-Content -LiteralPath (Join-Path $global:otmFixture_localRepo 'org-transition-maker.html') -Value @('Version 2.1.0',"const APP_VERSION = '2.1.0';",'const SCHEMA_VERSION = 7;',"<meta content=""default-src 'none'; connect-src 'none'"">")
    Set-Content -LiteralPath (Join-Path $global:otmFixture_localRepo 'CHANGELOG.md') -Value @('## v2.1.0','historical fixture change')
    Invoke-ReleaseGit $global:otmFixture_localRepo @('add','.') | Out-Null
    Invoke-ReleaseGit $global:otmFixture_localRepo @('commit','-qm','historical fixture') | Out-Null
    $oldReal=(Invoke-ReleaseGit $global:otmFixture_localRepo @('rev-parse','HEAD') | Out-String).Trim()
    Invoke-ReleaseGit $global:otmFixture_localRepo @('checkout','--detach',$newMain) | Out-Null
    $global:otmFixture_state.legacyRealSha=$oldReal
    $global:otmFixture_sha='27ff6883b11c71789db69725fc090cfe52f59363'
    $oldBlob='8819fc53810dbcabe97236d7beabfa3559f11ff8'
    $oldCandidate=New-TwoAssetCandidate $global:otmFixture_localRepo $global:otmFixture_sha $oldPlan $oldBlob (Join-Path $fixture 'historical-candidate')
    $oldAssetList=@();$oldSnap=@{};$global:otmFixture_state.bytes=@{}
    foreach($name in @('org-transition-maker.html','manual.pdf')){
        $bytes=[IO.File]::ReadAllBytes((Join-Path $oldCandidate.directory $name))
        $asset=@{id=(201+$oldAssetList.Count);name=$name;state='uploaded';size=$bytes.Length;digest=('sha256:'+$oldCandidate.hashes[$name])}
        $oldAssetList+=@($asset);$oldSnap[$name]=@{id=$asset.id;size=$asset.size;digest=$asset.digest}
        $global:otmFixture_state.bytes[$name]=$bytes
    }
    $global:otmFixture_state.release=@{id=474676212;tag_name='v2.1.0';target_commitish=$global:otmFixture_sha;name='v2.1.0';body=$oldCandidate.body;draft=$false;prerelease=$false;immutable=$true;assets=$oldAssetList;published_at='2026-12-09T04:56:23Z'}
    foreach($id in @('100','101','500')){$global:otmFixture_runs[$id].head_sha=$global:otmFixture_sha}
    $global:otmFixture_runs['500'].created_at='2026-12-09T04:20:00Z'
    $global:otmFixture_runs['500'].updated_at='2026-12-09T04:30:00Z'
    $oldManifest=@{repo='rmatsuoka-jpn/org-transition-maker';tag='v2.1.0';releaseId=474676212;commit=$global:otmFixture_sha;planBlob=$oldBlob;bodyHash=$oldCandidate.bodyHash;title='v2.1.0';hashes=$oldCandidate.hashes;blobs=$oldCandidate.blobs;assets=$oldSnap;prepareCommentId=7540166231;runId=500;runAttempt=1;verify=@{id=100;attempt=1};pages=@{sha=$global:otmFixture_sha;runId=101;runAttempt=1;indexHash=$oldCandidate.hashes['org-transition-maker.html'];htmlHash=$oldCandidate.hashes['org-transition-maker.html']}}
    $oldManifest | ConvertTo-Json -Depth 40 | Set-Content -LiteralPath (Join-Path $oldCandidate.directory 'manifest.json')
    $global:otmFixture_state.zip=Join-Path $fixture 'historical-approved.zip'
    Compress-Archive -Path (Join-Path $oldCandidate.directory '*') -DestinationPath $global:otmFixture_state.zip
    $oldDigest='sha256:'+(Get-FileHash -LiteralPath $global:otmFixture_state.zip -Algorithm SHA256).Hash.ToLowerInvariant()
    $futureExpiry=([DateTimeOffset]::UtcNow.AddDays(2)).ToString('o')
    $global:otmFixture_state.artifact=@{id=600;digest=$oldDigest;workflow_run=@{id=500;head_sha=$global:otmFixture_sha};expired=$false;expires_at=$futureExpiry}
    $oldRec=@{type='PREPARE_APPROVED';repo='rmatsuoka-jpn/org-transition-maker';issue=155;tag='v2.1.0';commit=$global:otmFixture_sha;planBlob=$oldBlob;approvalText='historical fixture';approvalSource='ai-transcription';recordedBy='rmatsuoka-jpn';approvalTime='2026-12-09T04:17:00Z';scope='prepare';immutableConfirmed=$true}
    $oldPrepare=NewComment $oldRec 7540166231 ([DateTimeOffset]'2026-12-09T04:18:00Z')
    $oldAudit=NewComment @{result='A';commit=$global:otmFixture_sha;releaseId=474676212;runId=500;runAttempt=1;artifactId=600;artifactDigest=$oldDigest} 7540669987 ([DateTimeOffset]'2026-12-09T04:46:50Z') 'OTM-RELEASE-AUDIT'
    $oldPublish=$oldRec.Clone();$oldPublish.type='PUBLISH_APPROVED';$oldPublish.scope='publish';$oldPublish.approvalTime='2026-12-09T04:52:16Z'
    $oldPublish.releaseId=474676212;$oldPublish.prepareCommentId=7540166231;$oldPublish.runId=500;$oldPublish.runAttempt=1;$oldPublish.artifactId=600;$oldPublish.artifactDigest=$oldDigest;$oldPublish.artifactExpiresAt=$futureExpiry;$oldPublish.auditCommentId=7540669987;$oldPublish.manifest=$oldManifest
    $oldPublishedAt=[DateTimeOffset]'2026-12-09T04:52:42Z'
    $oldComments=@($oldPrepare,$oldAudit,(NewComment $oldPublish 7540770550 $oldPublishedAt))
    $global:otmFixture_state.comments=$oldComments
    $beforeWrites=$global:otmFixture_state.writes
    $beforeRedirects=$global:otmFixture_state.redirects
    $historicalEvidence=Join-Path $fixture 'historical-evidence'
    if('state=APPLICABLE' -cnotin @(Execute Entry VerifyPublished 474676212) -or 'state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 474676212 '' $historicalEvidence)){throw 'Historical read-only verification failed.'}
    if($global:otmFixture_state.redirects -ne ($beforeRedirects+1)){throw 'Historical unexpired ZIP was not downloaded.'}
    $oldProof=Get-Content -LiteralPath (Join-Path $historicalEvidence 'manifest.json') -Raw | ConvertFrom-Json -AsHashtable
    if($oldProof.repo -cne 'rma-mylab/org-transition-maker' -or $oldProof.commit -cne $global:otmFixture_sha -or $oldProof.pages.sha -cne $newMain){throw 'Historical/current proof mismatch.'}
    $badOldManifest=$oldManifest.Clone();$badOldManifest.repo='rma-mylab/org-transition-maker'
    $wrongOld=$oldPublish.Clone();$wrongOld.manifest=$badOldManifest
    $global:otmFixture_state.comments=@($oldPrepare,$oldAudit,(NewComment $wrongOld 7540770550 $oldPublishedAt))
    Reject { Execute Verify VerifyPublished 474676212 }
    $global:otmFixture_state.comments=$oldComments
    $global:otmFixture_state.release.immutable=$false
    Reject { Execute Entry VerifyPublished 474676212 }
    $global:otmFixture_state.release.immutable=$true
    Reject { Execute Entry VerifyDraft 474676212 }
    Reject { Execute Create Prepare }
    $cancelOld=$oldPublish.Clone();$cancelOld.repo='rma-mylab/org-transition-maker';$cancelOld.recordedBy='rma-mylab';$cancelOld.type='REVOKED';$cancelOld.targetCommentId=7540770550
    $global:otmFixture_state.freshComments=@($oldComments)+@((NewComment $cancelOld 7540770551 ([DateTimeOffset]'2026-12-10T00:00:00Z')))
    Reject { Execute Verify VerifyPublished 474676212 }
    $global:otmFixture_state.freshComments=$null
    $expired=$oldPublish.Clone();$expired.artifactExpiresAt='2026-12-10T00:00:00Z'
    $global:otmFixture_state.comments=@($oldPrepare,$oldAudit,(NewComment $expired 7540770550 $oldPublishedAt))
    $beforeRedirects=$global:otmFixture_state.redirects
    $global:otmFixture_state.artifact=$null
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 474676212)){throw 'Historical expired verification failed.'}
    if($global:otmFixture_state.redirects -ne $beforeRedirects -or $global:otmFixture_state.writes -ne $beforeWrites){throw 'Historical expired path retrieved ZIP or wrote remote data.'}
    Write-Output 'DETAIL fixed historical scope, Entry/Verify, real fixture ZIP, expired and fresh revocation, zero writes'
    Write-Output 'PASS CLI published event and manual verification, approved artifact, immutable and excluded release checks'
} catch {
    Write-Host $_.ScriptStackTrace
    throw
} finally {
    Remove-Variable -Scope Global -Name 'otmFixture_realGit','otmFixture_stubRepo','otmFixture_localRepo','otmFixture_sha','otmFixture_state','otmFixture_runs' -ErrorAction SilentlyContinue
    foreach($k in $envNames){[Environment]::SetEnvironmentVariable($k,$oldEnv[$k])}
    if(Test-Path -LiteralPath $fixture){Remove-Item -LiteralPath $fixture -Recurse -Force}
}
# Static workflow contract and PowerShell syntax, without dispatching a release workflow.
$root=Join-Path $PSScriptRoot '..'
foreach($file in @('scripts/release.ps1','scripts/release-contract.ps1','scripts/release-flow.ps1')){
    $tokens=$null;$errors=$null
    $null=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $root $file),[ref]$tokens,[ref]$errors)
    if($errors.Count){throw ($errors | Out-String)}
}
$wf=Get-Content -LiteralPath (Join-Path $root '.github/workflows/release.yml') -Raw
if([regex]::Matches($wf,'(?m)^\s+contents: write\s*$').Count -ne 1 -or
    $wf -cnotmatch '(?ms)^  draft:.*?permissions:\s+contents: write' -or
    $wf -cnotmatch '(?m)^  published:' -or
    $wf -cnotmatch '(?m)^  terminal:\r?\n    needs: \[entry, draft, published\]' -or
    $wf -cnotmatch '(?m)^  release:\r?\n    types: \[published\]' -or
    $wf -cnotmatch '(?m)^  workflow_dispatch:' -or
    $wf -cnotmatch '(?m)^    if: always\(\)' -or
    $wf -cnotmatch 'NOT_APPLICABLE' -or $wf -cnotmatch 'VERIFIED_PUBLISHED' -or
    $wf -cnotmatch 'cancel-in-progress: false' -or $wf -cnotmatch 'issues: read' -or
    (Test-Path -LiteralPath (Join-Path $root '.github/workflows/release-v201.yml'))){throw 'Release workflow contract mismatch.'}
foreach($match in [regex]::Matches($wf,'(?m)^\s+- (?:id: [^\r\n]+\r?\n\s+)?uses: ([^\r\n ]+)')){
    if($match.Groups[1].Value -cnotmatch '^[A-Za-z0-9_/-]+@[0-9a-f]{40}$'){throw 'Action is not SHA-pinned.'}
}
# Confirm the write permission cannot migrate to another job, and the Create
# step runs only for Prepare. The published branch has no write permissions.
$draftJob=[regex]::Match($wf,'(?ms)^  draft:\r?\n(.*?)(?=^  published:)').Groups[1].Value
$publishedJob=[regex]::Match($wf,'(?ms)^  published:\r?\n(.*?)(?=^  terminal:)').Groups[1].Value
$entryJob=[regex]::Match($wf,'(?ms)^  entry:\r?\n(.*?)(?=^  draft:)').Groups[1].Value
if(!$draftJob.Contains("github.event_name == 'workflow_dispatch'") -or !$draftJob.Contains("github.ref == 'refs/heads/main'") -or
    !$draftJob.Contains("needs.entry.outputs.mode == 'VerifyDraft'") -or
    $draftJob -cnotmatch "(?m)^      - id: create\r?\n        if: .*needs\.entry\.outputs\.mode == 'Prepare'" -or
    $draftJob -cnotmatch '(?m)^      - id: verify' -or
    !$publishedJob.Contains("needs.entry.outputs.mode == 'VerifyPublished'") -or
    $publishedJob -cmatch 'contents: write|Stage Create' -or $entryJob -cmatch 'contents: write|Stage Create'){throw 'Draft privilege boundary mismatch.'}
# Exercise the actual terminal run block with synthetic job outcomes.
# A child PowerShell isolates exit 0 in the explicit NOT_APPLICABLE branch.
$terminalBlock=[regex]::Match($wf,'(?ms)^  terminal:\r?\n.*?^        run: \|\r?\n(.*)\z').Groups[1].Value
if(!$terminalBlock.Trim()){throw 'Missing terminal block.'}
$terminalFile=Join-Path ([IO.Path]::GetTempPath()) ('otm-terminal-'+[guid]::NewGuid().ToString('N')+'.ps1')
$summaryFile=$terminalFile+'.summary'
$terminalVars=@('ENTRY_RESULT','ENTRY_STATE','MODE','DRAFT_RESULT','PUBLISHED_RESULT','DRAFT_STATE','PUBLISHED_STATE','DRAFT_RELEASE_ID','PUBLISHED_RELEASE_ID','DRAFT_ARTIFACT_ID','PUBLISHED_ARTIFACT_ID','DRAFT_ARTIFACT_DIGEST','PUBLISHED_ARTIFACT_DIGEST','GITHUB_STEP_SUMMARY')
$saved=@{}
foreach($key in $terminalVars){$saved[$key]=[Environment]::GetEnvironmentVariable($key)}
try {
    Set-Content -LiteralPath $terminalFile -Value ($terminalBlock -replace '(?m)^          ','')
    $env:GITHUB_STEP_SUMMARY=$summaryFile
    function Check-Terminal([hashtable]$Values,[string]$Expected,[bool]$Success){
        foreach($key in $terminalVars){if($key -cne 'GITHUB_STEP_SUMMARY'){[Environment]::SetEnvironmentVariable($key,$null)}}
        foreach($key in $Values.Keys){[Environment]::SetEnvironmentVariable($key,[string]$Values[$key])}
        if(Test-Path -LiteralPath $summaryFile){Remove-Item -LiteralPath $summaryFile -Force}
        # Capture a failed child as a result even when native command error
        # integration is enabled in the outer PowerShell.
        $PSNativeCommandUseErrorActionPreference=$false
        $output=& pwsh -NoProfile -NonInteractive -File $terminalFile 2>&1
        $code=$LASTEXITCODE
        if(($code -eq 0) -ne $Success -or !(Test-Path -LiteralPath $summaryFile) -or
            !((Get-Content -LiteralPath $summaryFile -Raw).StartsWith($Expected))){throw "Unexpected terminal result: $Expected / exit $code / $output"}
    }
    $draftOK=@{ENTRY_RESULT='success';ENTRY_STATE='APPLICABLE';MODE='Prepare';DRAFT_RESULT='success';PUBLISHED_RESULT='skipped';DRAFT_STATE='VERIFIED_DRAFT';DRAFT_RELEASE_ID='42';DRAFT_ARTIFACT_ID='600';DRAFT_ARTIFACT_DIGEST=('a'*64)}
    Check-Terminal $draftOK 'VERIFIED_DRAFT' $true
    $recovery=$draftOK.Clone();$recovery.MODE='VerifyDraft'
    Check-Terminal $recovery 'VERIFIED_DRAFT' $true
    $publishedOK=@{ENTRY_RESULT='success';ENTRY_STATE='APPLICABLE';MODE='VerifyPublished';DRAFT_RESULT='skipped';PUBLISHED_RESULT='success';PUBLISHED_STATE='VERIFIED_PUBLISHED';PUBLISHED_RELEASE_ID='42';PUBLISHED_ARTIFACT_ID='601';PUBLISHED_ARTIFACT_DIGEST=('b'*64)}
    Check-Terminal $publishedOK 'VERIFIED_PUBLISHED' $true
    Check-Terminal @{ENTRY_RESULT='success';ENTRY_STATE='NOT_APPLICABLE';DRAFT_RESULT='skipped';PUBLISHED_RESULT='skipped'} 'NOT_APPLICABLE' $true
    foreach($status in @('failure','cancelled','skipped','')){
        $bad=$draftOK.Clone();$bad.DRAFT_RESULT=$status
        Check-Terminal $bad 'FAIL:' $false
    }
    $bad=$draftOK.Clone();$bad.DRAFT_ARTIFACT_ID=''
    Check-Terminal $bad 'FAIL:' $false
    $bad=$publishedOK.Clone();$bad.DRAFT_RESULT='success'
    Check-Terminal $bad 'FAIL:' $false
    $bad=$publishedOK.Clone();$bad.PUBLISHED_STATE='VERIFIED_DRAFT'
    Check-Terminal $bad 'FAIL:' $false
    # Finish with a real successful child so the expected nonzero exit codes
    # from negative cases cannot leak into the enclosing CI step.
    Check-Terminal $draftOK 'VERIFIED_DRAFT' $true
} finally {
    foreach($key in $terminalVars){[Environment]::SetEnvironmentVariable($key,$saved[$key])}
    foreach($file in @($terminalFile,$summaryFile)){if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file -Force}}
}
Write-Output 'PASS release workflow trigger, permissions, legacy retirement and terminal contract'
 { @{number=999};break }
            '^issues/155
            '^issues/999/comments\?' { ,(,@($global:otmFixture_state.comments));break }
            '^releases\?' { if($global:otmFixture_state.release){,(,@($global:otmFixture_state.release))}else{,(,@())};break }
            '^releases/42$' { if(!$global:otmFixture_state.release){throw 'Missing fixture release.'};$global:otmFixture_state.release;break }
            '^releases/42/assets\?' { ,(,@($global:otmFixture_state.release.assets));break }
            '^git/matching-refs/tags/v2\.0\.2$' { if($global:otmFixture_state.tag){,@(@{ref='refs/tags/v2.0.2';object=@{type='commit';sha=$global:otmFixture_sha}})}else{,@()};break }
            '^actions/workflows/(verify|pages)\.yml/runs\?' {
                $id=if($Matches[1] -ceq 'verify'){'100'}else{$global:otmFixture_state.pagesRun}
                $run=$global:otmFixture_runs[$id].Clone()
                if($global:otmFixture_state.failedRun){$run.conclusion='failure'}
                ,@(@{workflow_runs=@($run)})
                break
            }
            '^actions/runs/([0-9]+)(/attempts/1)?$' { $global:otmFixture_runs[$Matches[1]];break }
            '^actions/artifacts/600$' { $global:otmFixture_state.artifact;break }
            default { throw "Unexpected fixture API route: $path" }
        }
        ConvertTo-Json -InputObject $data -Depth 50 -Compress
    }
    function curl {
        $global:LASTEXITCODE=0
        $url=[string]$args[-1]
        if($args -contains '--request'){
            if($env:GH_TOKEN -cne 'fixture-draft-write'){throw 'Read token cannot upload.'}
            if($args[[Array]::IndexOf($args,'--request')+1] -cne 'POST' -or $url -cnotmatch '^https://uploads\.github\.com/repos/rma-mylab/org-transition-maker/releases/42/assets\?name=(org-transition-maker\.html|manual\.pdf)$' -or !$global:otmFixture_state.release.draft){throw 'Forbidden fixture upload.'}
            $name=$Matches[1]
            if($global:otmFixture_state.bytes.ContainsKey($name)){throw 'Duplicate fixture upload.'}
            $file=$args[[Array]::IndexOf($args,'--data-binary')+1].Substring(1)
            $bytes=[IO.File]::ReadAllBytes($file)
            $asset=@{id=(201+$global:otmFixture_state.bytes.Count);name=$name;state='uploaded';size=$bytes.Length;digest=('sha256:'+[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant())}
            $global:otmFixture_state.bytes[$name]=$bytes
            $global:otmFixture_state.release.assets+=@($asset)
            $global:otmFixture_state.writes++
            return (ConvertTo-Json -InputObject $asset -Compress)
        }
        $global:otmFixture_state.downloadCalls++
        $headers=@(for($i=0;$i -lt $args.Count;$i++){if($args[$i] -ceq '--header'){$args[$i+1]}})
        if($args[0] -cne '--disable' -or $args -ccontains '--location' -or $args -ccontains '--location-trusted' -or
            $args[[Array]::IndexOf($args,'--proto')+1] -cne '=https' -or
            $args[[Array]::IndexOf($args,'--proto-redir')+1] -cne '=https' -or
            $args[[Array]::IndexOf($args,'--write-out')+1] -cne '%{http_code}|%{url_effective}|%{redirect_url}') { throw 'Unsafe download arguments.' }
        $expectedAccept=if($url -cmatch '/actions/artifacts/[1-9][0-9]*/zip$'){'application/vnd.github+json'}elseif($url -cmatch '/releases/assets/[1-9][0-9]*$'){'application/octet-stream'}else{$null}
        if($expectedAccept) {
            if($headers.Count -ne 2 -or $headers -cnotcontains "Accept: $expectedAccept" -or $headers -cnotcontains "Authorization: Bearer $env:GH_TOKEN"){throw 'Incorrect download authentication or Accept.'}
        }elseif($headers.Count -ne 0){throw 'Unexpected public download authentication.'}
        $out=$args[[Array]::IndexOf($args,'--output')+1]
        if($url -cmatch '^https://rma-mylab\.github\.io/org-transition-maker/(org-transition-maker\.html)?$'){
            if($global:otmFixture_state.pagesRedirect){return "302|$url|https://example.invalid/pages"}
            if($global:otmFixture_state.badPages){[IO.File]::WriteAllText($out,'bad pages')}else{[IO.File]::Copy((Join-Path $global:otmFixture_localRepo 'org-transition-maker.html'),$out)}
        }elseif($url -cmatch '^https://api\.github\.com/repos/rma-mylab/org-transition-maker/releases/assets/([0-9]+)$'){
            $id=[long]$Matches[1]
            $a=@($global:otmFixture_state.release.assets | Where-Object {$_.id -eq $id})
            if($a.Count -ne 1){throw 'Missing fixture asset.'}
            if($global:otmFixture_state.badDownload){[IO.File]::WriteAllText($out,'bad')}else{[IO.File]::WriteAllBytes($out,$global:otmFixture_state.bytes[$a[0].name])}
        }elseif($url -ceq "https://api.github.com/repos/$global:otmFixture_stubRepo/actions/artifacts/600/zip"){
            if($global:otmFixture_state.downloadException){throw 'synthetic-secret https://example.invalid/?sig=synthetic-signature'}
            if($global:otmFixture_state.downloadStatus -cne '200' -or $global:otmFixture_state.downloadExit -ne 0){

                if($global:otmFixture_state.downloadStatus -ceq '415'){
                    # ネットワークなしの実native stderr/exit経路。
                    $child=(Get-Command pwsh -CommandType Application | Select-Object -First 1).Source
                    & $child -NoProfile -Command '[Console]::Error.WriteLine("synthetic-secret https://example.invalid/?sig=synthetic-signature"); [Console]::Write("415|https://api.github.com/repos/rma-mylab/org-transition-maker/actions/artifacts/600/zip|"); exit 22'
                    $global:LASTEXITCODE=$LASTEXITCODE
                    return
                }
                Write-Error 'synthetic-secret https://example.invalid/?sig=synthetic-signature' -ErrorAction Continue
                $global:LASTEXITCODE=$global:otmFixture_state.downloadExit
                return "$($global:otmFixture_state.downloadStatus)|$url|"
            }
            # Explicit redirect is inspected before the next request.
            $global:otmFixture_state.redirects++
            if($global:otmFixture_state.oldRedirect){return "302|$url|https://api.github.com/repos/rmatsuoka-jpn/org-transition-maker/actions/artifacts/600/zip"}
            return "302|$url|https://storage.example.invalid/fixture.zip?sig=synthetic"
        }elseif($url -ceq 'https://storage.example.invalid/fixture.zip?sig=synthetic'){
            if($global:otmFixture_state.badZip){[IO.File]::WriteAllText($out,'corrupt archive')}else{[IO.File]::Copy($global:otmFixture_state.zip,$out)}
        }else{throw 'Unexpected fixture download.'}
        if($global:otmFixture_state.changeBody -and $url -cmatch '/releases/assets/[1-9][0-9]*$'){
            $global:otmFixture_state.release.body=$global:otmFixture_state.release.body.Replace("`r`n","`n")
        }
        return "200|$url|"
    }
    $env:GITHUB_REPOSITORY_ID='1480648367'
    $env:GITHUB_REPOSITORY_OWNER_ID='235097729'
    $env:GITHUB_SERVER_URL='https://github.com'
    $env:GITHUB_REPOSITORY=$global:otmFixture_stubRepo
    $env:GITHUB_EVENT_NAME='workflow_dispatch'
    $env:GITHUB_EVENT_PATH=Join-Path $fixture 'event.json'
    $env:GITHUB_REF='refs/heads/main'
    $env:GITHUB_SHA=$global:otmFixture_sha
    $env:GITHUB_RUN_ID='500'
    $env:GITHUB_RUN_ATTEMPT='1'
    $env:GH_TOKEN='synthetic-token-no-network'
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value (@{repository=@{full_name=$global:otmFixture_stubRepo;id=1480648367;owner=@{id=235097729}}} | ConvertTo-Json -Depth 10)
    # ダウンロードの実関数だけを抽出。不正宛先はcurlに到達する前に拒否する。
    $tokens=$null;$parseErrors=$null
    $flowAst=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot '../scripts/release-flow.ps1'),[ref]$tokens,[ref]$parseErrors)
    if($parseErrors.Count){throw 'Flow parse failure.'}
    $downloadAst=$flowAst.Find({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq 'Download'},$true)
    if(!$downloadAst){throw 'Missing Download function.'}
    . ([scriptblock]::Create($downloadAst.Extent.Text))
    $target=Join-Path $fixture 'approved-artifact.zip'
    $apiBase="https://api.github.com/repos/$global:otmFixture_stubRepo"
    $beforeCalls=$global:otmFixture_state.downloadCalls
    Reject { Download ApprovedArtifact "http://api.github.com/repos/$global:otmFixture_stubRepo/actions/artifacts/600/zip" $target }
    Reject { Download ApprovedArtifact 'https://api.github.com/repos/other/repo/actions/artifacts/600/zip' $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/0/zip" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip?extra=1" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip`n" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip" (Join-Path $fixture 'unexpected.zip') }
    Reject { Download ReleaseAsset "$apiBase/actions/artifacts/600/zip" (Join-Path $fixture 'manual.pdf') }
    Reject { Download Pages "$apiBase/releases/assets/201" (Join-Path $fixture 'pages-index.html') }
    $env:GH_TOKEN=''
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip" $target }
    $env:GH_TOKEN='synthetic-token-no-network'
    if($global:otmFixture_state.downloadCalls -ne $beforeCalls){throw 'Invalid download reached curl.'}
    Write-Output 'DETAIL download purpose, URL, file and authentication rejection before curl'
    $entry=Join-Path $PSScriptRoot '../scripts/release.ps1'
    function Execute([string]$Stage,[string]$Mode,[long]$Id=0,[string]$Created='',[string]$Evidence=''){
        $env:GH_TOKEN=if($Stage -cne 'Entry' -and $Mode -cin @('Prepare','VerifyDraft')){'fixture-draft-write'}else{'fixture-read'}
        $env:GITHUB_OUTPUT=Join-Path $fixture ([guid]::NewGuid().ToString('N')+'.out')
        if(!$Evidence){$Evidence=Join-Path $fixture ([guid]::NewGuid().ToString('N')+'-evidence')}
        $inputSha=if($env:GITHUB_EVENT_NAME -ceq 'release'){''}else{$global:otmFixture_sha}
        & $entry -AssetContract TwoFiles -Stage $Stage -Mode $Mode -Commit $inputSha -ReleaseId $Id -CreatedSnapshot $Created -RepoDir $global:otmFixture_localRepo -EvidenceDir $Evidence | Out-Null
        Get-Content -LiteralPath $env:GITHUB_OUTPUT
    }
    Reject { & $entry -Mode Prepare -Version '2.0.2' }
    Reject { & $entry -AssetContract TwoFiles -Mode Prepare -Stage Entry -ExpectedZipSha256 ('a'*64) }
    foreach($k in @('GITHUB_REPOSITORY_ID','GITHUB_REPOSITORY_OWNER_ID','GITHUB_SERVER_URL','GITHUB_REPOSITORY')){
        $savedValue=[Environment]::GetEnvironmentVariable($k)
        [Environment]::SetEnvironmentVariable($k,'invalid')
        Reject { Execute Entry Prepare }
        Reject { Execute Create Prepare }
        [Environment]::SetEnvironmentVariable($k,$savedValue)
    }
    $savedEvent=Get-Content -LiteralPath $env:GITHUB_EVENT_PATH -Raw
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value '{}'
    Reject { Execute Entry Prepare }
    Reject { Execute Create Prepare }
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value $savedEvent
    $env:GITHUB_REF='refs/heads/other'
    Reject { Execute Entry Prepare }
    Reject { Execute Create Prepare }
    $env:GITHUB_REF='refs/heads/main'
    $global:otmFixture_state.comments=@()
    Reject { Execute Create Prepare }
    $global:otmFixture_state.comments=@($prepare)
    $global:otmFixture_state.failedRun=$true
    Reject { Execute Create Prepare }
    $global:otmFixture_state.failedRun=$false
    if($global:otmFixture_state.writes -ne 0 -or 'state=APPLICABLE' -cnotin @(Execute Entry Prepare)){throw 'Entry performed mutation or failed.'}
    $createdLine=@(Execute Create Prepare | Where-Object { $_.StartsWith('created=') })
    if($createdLine.Count -ne 1 -or $global:otmFixture_state.writes -ne 3){throw 'New draft mutation count mismatch.'}
    $created=$createdLine[0].Substring(8)
    # Entry succeeds even when drafts are hidden from its token; duplicate creation
    # must still be blocked before any POST by the write-capable Create stage.
    if('state=APPLICABLE' -cnotin @(Execute Entry Prepare)){throw 'Read entry attempted draft list.'}
    Reject { Execute Create Prepare }
    if('state=APPLICABLE' -cnotin @(Execute Entry VerifyDraft 42)){throw 'Draft recovery entry attempted privileged read.'}
    if($global:otmFixture_state.writes -ne 3){throw 'Duplicate create mutated.'}
    $evidence=Join-Path $fixture 'evidence'
    if('state=VERIFIED_DRAFT' -cnotin @(Execute Verify Prepare 0 $created $evidence)){throw 'Prepare verification failed.'}
    if('state=VERIFIED_DRAFT' -cnotin @(Execute Verify VerifyDraft 42)){throw 'Read-only draft verification failed.'}
    $lfBody=$global:otmFixture_state.release.body
    $crlfBody=$lfBody.Replace("`n","`r`n")
    if($crlfBody -ceq $lfBody){throw 'Fixture requires LF body.'}
    $global:otmFixture_state.release.body=$crlfBody
    Reject { Execute Verify Prepare 0 $created }
    Reject { Execute Verify VerifyDraft 42 }
    $global:otmFixture_state.release.body=$lfBody
    $global:otmFixture_state.badDownload=$true
    Reject { Execute Verify VerifyDraft 42 }
    $global:otmFixture_state.badDownload=$false
    if($global:otmFixture_state.writes -ne 3){throw 'Read-only stage mutated.'}
    Write-Output 'PASS CLI new draft only, legacy and unsafe input rejection, read-only draft verification'
    # Publish is simulated by changing only the in-memory fixture, never by the code.
    $global:otmFixture_state.release.draft=$false
    $global:otmFixture_state.release.immutable=$true
    $global:otmFixture_state.release.published_at=$now.AddMinutes(-2).ToString('o')
    $global:otmFixture_state.tag=$true
    Reject { Execute Verify VerifyPublished 42 }
    $manifest=Get-Content -LiteralPath (Join-Path $evidence 'manifest.json') -Raw | ConvertFrom-Json -AsHashtable
    $global:otmFixture_state.zip=Join-Path $fixture 'approved.zip'
    Compress-Archive -Path (Join-Path $evidence '*') -DestinationPath $global:otmFixture_state.zip
    $digest='sha256:'+(Get-FileHash -LiteralPath $global:otmFixture_state.zip -Algorithm SHA256).Hash.ToLowerInvariant()
    $expiry=$now.AddDays(1).ToString('o')
    $global:otmFixture_state.artifact=@{id=600;digest=$digest;workflow_run=@{id=500;head_sha=$global:otmFixture_sha};expired=$false;expires_at=$expiry}
    $audit=NewComment @{result='A';commit=$global:otmFixture_sha;releaseId=42;runId=500;runAttempt=1;artifactId=600;artifactDigest=$digest} 2 ($now.AddMinutes(-10)) 'OTM-RELEASE-AUDIT'
    $publish=$rec.Clone();$publish.type='PUBLISH_APPROVED';$publish.scope='publish';$publish.approvalTime=$now.AddMinutes(-6).ToString('o')
    $publish.releaseId=42;$publish.prepareCommentId=1;$publish.runId=500;$publish.runAttempt=1;$publish.artifactId=600;$publish.artifactDigest=$digest;$publish.artifactExpiresAt=$expiry;$publish.auditCommentId=2;$publish.manifest=$manifest
    $pc=NewComment $publish 3 ($now.AddMinutes(-5))
    $global:otmFixture_state.comments=@($prepare,$audit,$pc)
    $env:GITHUB_RUN_ID='501'
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42)){throw 'Manual published LF verification failed.'}
    $global:otmFixture_state.release.body=$crlfBody
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42)){throw 'Manual published CRLF verification failed.'}
    if($global:otmFixture_state.redirects -lt 2){throw 'Approved artifact redirect fixture not reached.'}
    function RejectPublished([string]$Expected=''){
        $captured=[System.Collections.Generic.List[string]]::new()
        $failed=$false
        try { Execute Verify VerifyPublished 42 *>&1 | ForEach-Object { $captured.Add([string]$_) } }
        catch { $failed=$true;$captured.Add([string]$_) }
        if(!$failed -or ($Expected -and ($captured -join "`n") -notmatch $Expected)){throw 'Expected published rejection was not observed.'}
        if(($captured -join "`n") -match 'synthetic-secret|synthetic-signature'){throw 'Download diagnostic leaked synthetic credentials.'}
        if((Test-Path -LiteralPath $env:GITHUB_OUTPUT) -and (Get-Content -LiteralPath $env:GITHUB_OUTPUT -Raw) -match 'VERIFIED_PUBLISHED'){throw 'Rejected published path emitted success.'}
        if($global:otmFixture_state.writes -ne 3){throw 'Rejected published path mutated.'}
    }
    foreach($status in @('415','410','302','204')){
        $global:otmFixture_state.downloadStatus=$status
        $global:otmFixture_state.downloadExit=if($status -cin @('415','410')){22}else{0}
        RejectPublished 'Download failed'
    }
    $global:otmFixture_state.downloadStatus='200';$global:otmFixture_state.downloadExit=22
    RejectPublished 'Download failed'
    $global:otmFixture_state.downloadExit=0
    $global:otmFixture_state.downloadException=$true
    RejectPublished 'Download invocation failed'
    $global:otmFixture_state.downloadException=$false
    $global:otmFixture_state.badZip=$true
    RejectPublished 'Artifact archive hash mismatch'
    $global:otmFixture_state.badZip=$false
    # 実ZIPのdigestが承認値に一致しても内部manifestが不一致なら停止する。
    $badEvidence=Join-Path $fixture 'bad-manifest'
    Copy-Item -LiteralPath $evidence -Destination $badEvidence -Recurse
    $wrongManifest=$manifest.Clone()
    $wrongManifest.bodyHash=('f'*64)
    $wrongManifest | ConvertTo-Json -Depth 40 | Set-Content -LiteralPath (Join-Path $badEvidence 'manifest.json')
    $goodZip=$global:otmFixture_state.zip
    $global:otmFixture_state.zip=Join-Path $fixture 'wrong-manifest.zip'
    Compress-Archive -Path (Join-Path $badEvidence '*') -DestinationPath $global:otmFixture_state.zip
    $wrongDigest='sha256:'+(Get-FileHash -LiteralPath $global:otmFixture_state.zip -Algorithm SHA256).Hash.ToLowerInvariant()
    $wrongPublish=$publish.Clone();$wrongPublish.artifactDigest=$wrongDigest
    $wrongAudit=NewComment @{result='A';commit=$global:otmFixture_sha;releaseId=42;runId=500;runAttempt=1;artifactId=600;artifactDigest=$wrongDigest} 2 ($now.AddMinutes(-10)) 'OTM-RELEASE-AUDIT'
    $global:otmFixture_state.comments=@($prepare,$wrongAudit,(NewComment $wrongPublish 3 ($now.AddMinutes(-5))))
    $global:otmFixture_state.artifact.digest=$wrongDigest
    RejectPublished 'Approved candidate manifest mismatch'
    $global:otmFixture_state.zip=$goodZip
    $global:otmFixture_state.comments=@($prepare,$audit,$pc)
    $global:otmFixture_state.artifact.digest=$digest
    $global:otmFixture_state.badDownload=$true
    RejectPublished 'Downloaded asset mismatch'
    $global:otmFixture_state.badDownload=$false
    $global:otmFixture_state.changeBody=$true
    RejectPublished 'Raw release body changed'
    $global:otmFixture_state.changeBody=$false
    $global:otmFixture_state.release.body=$crlfBody
    $global:otmFixture_state.release.immutable=$false
    Reject { Execute Verify VerifyPublished 42 }
    $global:otmFixture_state.release.immutable=$true
    $global:otmFixture_state.artifact.digest='sha256:'+('f'*64)
    Reject { Execute Verify VerifyPublished 42 }
    $global:otmFixture_state.artifact.digest=$digest
    $env:GITHUB_EVENT_NAME='release';$env:GITHUB_REF='refs/tags/v2.0.2'
    $event=@{action='published';repository=@{full_name=$global:otmFixture_stubRepo;id=1480648367;owner=@{id=235097729}};release=@{id=42;tag_name='v2.0.2';draft=$false;prerelease=$false}}
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value ($event | ConvertTo-Json -Depth 10)
    if('state=APPLICABLE' -cnotin @(Execute Entry VerifyPublished) -or 'state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished)){throw 'Automatic published verification failed.'}
    Reject { Execute Create Prepare }
    # 手動復旧は現在mainのcheckout/Pagesと元承認のGit/CI証跡を区別する。
    $env:GITHUB_EVENT_NAME='workflow_dispatch';$env:GITHUB_REF='refs/heads/main'
    Add-Content -LiteralPath (Join-Path $global:otmFixture_localRepo 'org-transition-maker.html') -Value '<!-- newer main fixture -->'
    Invoke-ReleaseGit $global:otmFixture_localRepo @('add','org-transition-maker.html') | Out-Null
    Invoke-ReleaseGit $global:otmFixture_localRepo @('commit','-qm','new main fixture') | Out-Null
    $newMain=(Invoke-ReleaseGit $global:otmFixture_localRepo @('rev-parse','HEAD') | Out-String).Trim()
    if($newMain -ceq $global:otmFixture_sha){throw 'Fixture main must differ.'}
    $global:otmFixture_state.remoteMain=$newMain
    $global:otmFixture_state.pagesRun='102'
    $newRun=$global:otmFixture_runs['101'].Clone()
    $newRun.id=102;$newRun.run_number=2;$newRun.head_sha=$newMain
    $global:otmFixture_runs['102']=$newRun
    $env:GITHUB_SHA=$newMain
    $recovery=Join-Path $fixture 'recovery-evidence'
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42 '' $recovery)){throw 'Different-main recovery failed.'}
    $proof=Get-Content -LiteralPath (Join-Path $recovery 'manifest.json') -Raw | ConvertFrom-Json -AsHashtable
    if($proof.commit -cne $global:otmFixture_sha -or $proof.bodyHash -cne $manifest.bodyHash -or $proof.verify.id -ne 100 -or
        $proof.pages.sha -cne $newMain -or $proof.pages.runId -ne 102 -or $proof.pages.htmlHash -ceq $manifest.pages.htmlHash){throw 'Original/current evidence was not separated.'}
    $saved=Get-Content -LiteralPath (Join-Path $recovery 'release.json') -Raw | ConvertFrom-Json -AsHashtable
    if($saved.body -cne $crlfBody){throw 'Raw published body was not preserved.'}
    $global:otmFixture_runs['101'].head_sha=$newMain
    RejectPublished 'Original approved push evidence mismatch'
    $global:otmFixture_runs['101'].head_sha=$global:otmFixture_sha
    $global:otmFixture_state.badPages=$true
    RejectPublished 'Pages content mismatch'
    $global:otmFixture_state.badPages=$false
    $global:otmFixture_state.pagesRedirect=$true
    RejectPublished 'Download failed or redirect forbidden'
    $global:otmFixture_state.pagesRedirect=$false
    $global:otmFixture_state.oldRedirect=$true
    RejectPublished 'Download redirect destination forbidden'
    $global:otmFixture_state.oldRedirect=$false
    $global:otmFixture_state.failedRun=$true
    RejectPublished
    $global:otmFixture_state.failedRun=$false
    $env:GITHUB_EVENT_NAME='release';$env:GITHUB_REF='refs/tags/v2.0.2'
    $env:GITHUB_SHA=$global:otmFixture_sha
    $event.release.prerelease=$true;$global:otmFixture_state.release.prerelease=$true
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value ($event | ConvertTo-Json -Depth 10)
    if('state=NOT_APPLICABLE' -cnotin @(Execute Entry VerifyPublished)){throw 'Excluded release incorrectly classified.'}
    if($global:otmFixture_state.writes -ne 3){throw 'Published read-only path mutated.'}
    Write-Output 'PASS CLI published event and manual verification, approved artifact, immutable and excluded release checks'
} catch {
    Write-Host $_.ScriptStackTrace
    throw
} finally {
    Remove-Variable -Scope Global -Name 'otmFixture_realGit','otmFixture_stubRepo','otmFixture_localRepo','otmFixture_sha','otmFixture_state','otmFixture_runs' -ErrorAction SilentlyContinue
    foreach($k in $envNames){[Environment]::SetEnvironmentVariable($k,$oldEnv[$k])}
    if(Test-Path -LiteralPath $fixture){Remove-Item -LiteralPath $fixture -Recurse -Force}
}
# Static workflow contract and PowerShell syntax, without dispatching a release workflow.
$root=Join-Path $PSScriptRoot '..'
foreach($file in @('scripts/release.ps1','scripts/release-contract.ps1','scripts/release-flow.ps1')){
    $tokens=$null;$errors=$null
    $null=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $root $file),[ref]$tokens,[ref]$errors)
    if($errors.Count){throw ($errors | Out-String)}
}
$wf=Get-Content -LiteralPath (Join-Path $root '.github/workflows/release.yml') -Raw
if([regex]::Matches($wf,'(?m)^\s+contents: write\s*$').Count -ne 1 -or
    $wf -cnotmatch '(?ms)^  draft:.*?permissions:\s+contents: write' -or
    $wf -cnotmatch '(?m)^  published:' -or
    $wf -cnotmatch '(?m)^  terminal:\r?\n    needs: \[entry, draft, published\]' -or
    $wf -cnotmatch '(?m)^  release:\r?\n    types: \[published\]' -or
    $wf -cnotmatch '(?m)^  workflow_dispatch:' -or
    $wf -cnotmatch '(?m)^    if: always\(\)' -or
    $wf -cnotmatch 'NOT_APPLICABLE' -or $wf -cnotmatch 'VERIFIED_PUBLISHED' -or
    $wf -cnotmatch 'cancel-in-progress: false' -or $wf -cnotmatch 'issues: read' -or
    (Test-Path -LiteralPath (Join-Path $root '.github/workflows/release-v201.yml'))){throw 'Release workflow contract mismatch.'}
foreach($match in [regex]::Matches($wf,'(?m)^\s+- (?:id: [^\r\n]+\r?\n\s+)?uses: ([^\r\n ]+)')){
    if($match.Groups[1].Value -cnotmatch '^[A-Za-z0-9_/-]+@[0-9a-f]{40}$'){throw 'Action is not SHA-pinned.'}
}
# Confirm the write permission cannot migrate to another job, and the Create
# step runs only for Prepare. The published branch has no write permissions.
$draftJob=[regex]::Match($wf,'(?ms)^  draft:\r?\n(.*?)(?=^  published:)').Groups[1].Value
$publishedJob=[regex]::Match($wf,'(?ms)^  published:\r?\n(.*?)(?=^  terminal:)').Groups[1].Value
$entryJob=[regex]::Match($wf,'(?ms)^  entry:\r?\n(.*?)(?=^  draft:)').Groups[1].Value
if(!$draftJob.Contains("github.event_name == 'workflow_dispatch'") -or !$draftJob.Contains("github.ref == 'refs/heads/main'") -or
    !$draftJob.Contains("needs.entry.outputs.mode == 'VerifyDraft'") -or
    $draftJob -cnotmatch "(?m)^      - id: create\r?\n        if: .*needs\.entry\.outputs\.mode == 'Prepare'" -or
    $draftJob -cnotmatch '(?m)^      - id: verify' -or
    !$publishedJob.Contains("needs.entry.outputs.mode == 'VerifyPublished'") -or
    $publishedJob -cmatch 'contents: write|Stage Create' -or $entryJob -cmatch 'contents: write|Stage Create'){throw 'Draft privilege boundary mismatch.'}
# Exercise the actual terminal run block with synthetic job outcomes.
# A child PowerShell isolates exit 0 in the explicit NOT_APPLICABLE branch.
$terminalBlock=[regex]::Match($wf,'(?ms)^  terminal:\r?\n.*?^        run: \|\r?\n(.*)\z').Groups[1].Value
if(!$terminalBlock.Trim()){throw 'Missing terminal block.'}
$terminalFile=Join-Path ([IO.Path]::GetTempPath()) ('otm-terminal-'+[guid]::NewGuid().ToString('N')+'.ps1')
$summaryFile=$terminalFile+'.summary'
$terminalVars=@('ENTRY_RESULT','ENTRY_STATE','MODE','DRAFT_RESULT','PUBLISHED_RESULT','DRAFT_STATE','PUBLISHED_STATE','DRAFT_RELEASE_ID','PUBLISHED_RELEASE_ID','DRAFT_ARTIFACT_ID','PUBLISHED_ARTIFACT_ID','DRAFT_ARTIFACT_DIGEST','PUBLISHED_ARTIFACT_DIGEST','GITHUB_STEP_SUMMARY')
$saved=@{}
foreach($key in $terminalVars){$saved[$key]=[Environment]::GetEnvironmentVariable($key)}
try {
    Set-Content -LiteralPath $terminalFile -Value ($terminalBlock -replace '(?m)^          ','')
    $env:GITHUB_STEP_SUMMARY=$summaryFile
    function Check-Terminal([hashtable]$Values,[string]$Expected,[bool]$Success){
        foreach($key in $terminalVars){if($key -cne 'GITHUB_STEP_SUMMARY'){[Environment]::SetEnvironmentVariable($key,$null)}}
        foreach($key in $Values.Keys){[Environment]::SetEnvironmentVariable($key,[string]$Values[$key])}
        if(Test-Path -LiteralPath $summaryFile){Remove-Item -LiteralPath $summaryFile -Force}
        # Capture a failed child as a result even when native command error
        # integration is enabled in the outer PowerShell.
        $PSNativeCommandUseErrorActionPreference=$false
        $output=& pwsh -NoProfile -NonInteractive -File $terminalFile 2>&1
        $code=$LASTEXITCODE
        if(($code -eq 0) -ne $Success -or !(Test-Path -LiteralPath $summaryFile) -or
            !((Get-Content -LiteralPath $summaryFile -Raw).StartsWith($Expected))){throw "Unexpected terminal result: $Expected / exit $code / $output"}
    }
    $draftOK=@{ENTRY_RESULT='success';ENTRY_STATE='APPLICABLE';MODE='Prepare';DRAFT_RESULT='success';PUBLISHED_RESULT='skipped';DRAFT_STATE='VERIFIED_DRAFT';DRAFT_RELEASE_ID='42';DRAFT_ARTIFACT_ID='600';DRAFT_ARTIFACT_DIGEST=('a'*64)}
    Check-Terminal $draftOK 'VERIFIED_DRAFT' $true
    $recovery=$draftOK.Clone();$recovery.MODE='VerifyDraft'
    Check-Terminal $recovery 'VERIFIED_DRAFT' $true
    $publishedOK=@{ENTRY_RESULT='success';ENTRY_STATE='APPLICABLE';MODE='VerifyPublished';DRAFT_RESULT='skipped';PUBLISHED_RESULT='success';PUBLISHED_STATE='VERIFIED_PUBLISHED';PUBLISHED_RELEASE_ID='42';PUBLISHED_ARTIFACT_ID='601';PUBLISHED_ARTIFACT_DIGEST=('b'*64)}
    Check-Terminal $publishedOK 'VERIFIED_PUBLISHED' $true
    Check-Terminal @{ENTRY_RESULT='success';ENTRY_STATE='NOT_APPLICABLE';DRAFT_RESULT='skipped';PUBLISHED_RESULT='skipped'} 'NOT_APPLICABLE' $true
    foreach($status in @('failure','cancelled','skipped','')){
        $bad=$draftOK.Clone();$bad.DRAFT_RESULT=$status
        Check-Terminal $bad 'FAIL:' $false
    }
    $bad=$draftOK.Clone();$bad.DRAFT_ARTIFACT_ID=''
    Check-Terminal $bad 'FAIL:' $false
    $bad=$publishedOK.Clone();$bad.DRAFT_RESULT='success'
    Check-Terminal $bad 'FAIL:' $false
    $bad=$publishedOK.Clone();$bad.PUBLISHED_STATE='VERIFIED_DRAFT'
    Check-Terminal $bad 'FAIL:' $false
    # Finish with a real successful child so the expected nonzero exit codes
    # from negative cases cannot leak into the enclosing CI step.
    Check-Terminal $draftOK 'VERIFIED_DRAFT' $true
} finally {
    foreach($key in $terminalVars){[Environment]::SetEnvironmentVariable($key,$saved[$key])}
    foreach($file in @($terminalFile,$summaryFile)){if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file -Force}}
}
Write-Output 'PASS release workflow trigger, permissions, legacy retirement and terminal contract'
 { if(!$global:otmFixture_state.legacyRealSha){throw 'Unexpected historical issue.'};@{number=155};break }
            '^issues/155/comments\?' {
                if(!$global:otmFixture_state.legacyRealSha){throw 'Unexpected historical issue.'}
                $global:otmFixture_state.commentReads++
                $comments=if($global:otmFixture_state.commentReads -gt 1 -and $global:otmFixture_state.freshComments){$global:otmFixture_state.freshComments}else{$global:otmFixture_state.comments}
                ,(,@($comments));break
            }
            '^issues/999/comments\?' { ,(,@($global:otmFixture_state.comments));break }
            '^releases\?' { if($global:otmFixture_state.release){,(,@($global:otmFixture_state.release))}else{,(,@())};break }
            '^releases/42$' { if(!$global:otmFixture_state.release){throw 'Missing fixture release.'};$global:otmFixture_state.release;break }
            '^releases/42/assets\?' { ,(,@($global:otmFixture_state.release.assets));break }
            '^git/matching-refs/tags/v2\.0\.2$' { if($global:otmFixture_state.tag){,@(@{ref='refs/tags/v2.0.2';object=@{type='commit';sha=$global:otmFixture_sha}})}else{,@()};break }
            '^actions/workflows/(verify|pages)\.yml/runs\?' {
                $id=if($Matches[1] -ceq 'verify'){'100'}else{$global:otmFixture_state.pagesRun}
                $run=$global:otmFixture_runs[$id].Clone()
                if($global:otmFixture_state.failedRun){$run.conclusion='failure'}
                ,@(@{workflow_runs=@($run)})
                break
            }
            '^actions/runs/([0-9]+)(/attempts/1)?$' { $global:otmFixture_runs[$Matches[1]];break }
            '^actions/artifacts/600$' { $global:otmFixture_state.artifact;break }
            default { throw "Unexpected fixture API route: $path" }
        }
        ConvertTo-Json -InputObject $data -Depth 50 -Compress
    }
    function curl {
        $global:LASTEXITCODE=0
        $url=[string]$args[-1]
        if($args -contains '--request'){
            if($env:GH_TOKEN -cne 'fixture-draft-write'){throw 'Read token cannot upload.'}
            if($args[[Array]::IndexOf($args,'--request')+1] -cne 'POST' -or $url -cnotmatch '^https://uploads\.github\.com/repos/rma-mylab/org-transition-maker/releases/42/assets\?name=(org-transition-maker\.html|manual\.pdf)$' -or !$global:otmFixture_state.release.draft){throw 'Forbidden fixture upload.'}
            $name=$Matches[1]
            if($global:otmFixture_state.bytes.ContainsKey($name)){throw 'Duplicate fixture upload.'}
            $file=$args[[Array]::IndexOf($args,'--data-binary')+1].Substring(1)
            $bytes=[IO.File]::ReadAllBytes($file)
            $asset=@{id=(201+$global:otmFixture_state.bytes.Count);name=$name;state='uploaded';size=$bytes.Length;digest=('sha256:'+[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant())}
            $global:otmFixture_state.bytes[$name]=$bytes
            $global:otmFixture_state.release.assets+=@($asset)
            $global:otmFixture_state.writes++
            return (ConvertTo-Json -InputObject $asset -Compress)
        }
        $global:otmFixture_state.downloadCalls++
        $headers=@(for($i=0;$i -lt $args.Count;$i++){if($args[$i] -ceq '--header'){$args[$i+1]}})
        if($args[0] -cne '--disable' -or $args -ccontains '--location' -or $args -ccontains '--location-trusted' -or
            $args[[Array]::IndexOf($args,'--proto')+1] -cne '=https' -or
            $args[[Array]::IndexOf($args,'--proto-redir')+1] -cne '=https' -or
            $args[[Array]::IndexOf($args,'--write-out')+1] -cne '%{http_code}|%{url_effective}|%{redirect_url}') { throw 'Unsafe download arguments.' }
        $expectedAccept=if($url -cmatch '/actions/artifacts/[1-9][0-9]*/zip$'){'application/vnd.github+json'}elseif($url -cmatch '/releases/assets/[1-9][0-9]*$'){'application/octet-stream'}else{$null}
        if($expectedAccept) {
            if($headers.Count -ne 2 -or $headers -cnotcontains "Accept: $expectedAccept" -or $headers -cnotcontains "Authorization: Bearer $env:GH_TOKEN"){throw 'Incorrect download authentication or Accept.'}
        }elseif($headers.Count -ne 0){throw 'Unexpected public download authentication.'}
        $out=$args[[Array]::IndexOf($args,'--output')+1]
        if($url -cmatch '^https://rma-mylab\.github\.io/org-transition-maker/(org-transition-maker\.html)?$'){
            if($global:otmFixture_state.pagesRedirect){return "302|$url|https://example.invalid/pages"}
            if($global:otmFixture_state.badPages){[IO.File]::WriteAllText($out,'bad pages')}else{[IO.File]::Copy((Join-Path $global:otmFixture_localRepo 'org-transition-maker.html'),$out)}
        }elseif($url -cmatch '^https://api\.github\.com/repos/rma-mylab/org-transition-maker/releases/assets/([0-9]+)$'){
            $id=[long]$Matches[1]
            $a=@($global:otmFixture_state.release.assets | Where-Object {$_.id -eq $id})
            if($a.Count -ne 1){throw 'Missing fixture asset.'}
            if($global:otmFixture_state.badDownload){[IO.File]::WriteAllText($out,'bad')}else{[IO.File]::WriteAllBytes($out,$global:otmFixture_state.bytes[$a[0].name])}
        }elseif($url -ceq "https://api.github.com/repos/$global:otmFixture_stubRepo/actions/artifacts/600/zip"){
            if($global:otmFixture_state.downloadException){throw 'synthetic-secret https://example.invalid/?sig=synthetic-signature'}
            if($global:otmFixture_state.downloadStatus -cne '200' -or $global:otmFixture_state.downloadExit -ne 0){

                if($global:otmFixture_state.downloadStatus -ceq '415'){
                    # ネットワークなしの実native stderr/exit経路。
                    $child=(Get-Command pwsh -CommandType Application | Select-Object -First 1).Source
                    & $child -NoProfile -Command '[Console]::Error.WriteLine("synthetic-secret https://example.invalid/?sig=synthetic-signature"); [Console]::Write("415|https://api.github.com/repos/rma-mylab/org-transition-maker/actions/artifacts/600/zip|"); exit 22'
                    $global:LASTEXITCODE=$LASTEXITCODE
                    return
                }
                Write-Error 'synthetic-secret https://example.invalid/?sig=synthetic-signature' -ErrorAction Continue
                $global:LASTEXITCODE=$global:otmFixture_state.downloadExit
                return "$($global:otmFixture_state.downloadStatus)|$url|"
            }
            # Explicit redirect is inspected before the next request.
            $global:otmFixture_state.redirects++
            if($global:otmFixture_state.oldRedirect){return "302|$url|https://api.github.com/repos/rmatsuoka-jpn/org-transition-maker/actions/artifacts/600/zip"}
            return "302|$url|https://storage.example.invalid/fixture.zip?sig=synthetic"
        }elseif($url -ceq 'https://storage.example.invalid/fixture.zip?sig=synthetic'){
            if($global:otmFixture_state.badZip){[IO.File]::WriteAllText($out,'corrupt archive')}else{[IO.File]::Copy($global:otmFixture_state.zip,$out)}
        }else{throw 'Unexpected fixture download.'}
        if($global:otmFixture_state.changeBody -and $url -cmatch '/releases/assets/[1-9][0-9]*$'){
            $global:otmFixture_state.release.body=$global:otmFixture_state.release.body.Replace("`r`n","`n")
        }
        return "200|$url|"
    }
    $env:GITHUB_REPOSITORY_ID='1480648367'
    $env:GITHUB_REPOSITORY_OWNER_ID='235097729'
    $env:GITHUB_SERVER_URL='https://github.com'
    $env:GITHUB_REPOSITORY=$global:otmFixture_stubRepo
    $env:GITHUB_EVENT_NAME='workflow_dispatch'
    $env:GITHUB_EVENT_PATH=Join-Path $fixture 'event.json'
    $env:GITHUB_REF='refs/heads/main'
    $env:GITHUB_SHA=$global:otmFixture_sha
    $env:GITHUB_RUN_ID='500'
    $env:GITHUB_RUN_ATTEMPT='1'
    $env:GH_TOKEN='synthetic-token-no-network'
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value (@{repository=@{full_name=$global:otmFixture_stubRepo;id=1480648367;owner=@{id=235097729}}} | ConvertTo-Json -Depth 10)
    # ダウンロードの実関数だけを抽出。不正宛先はcurlに到達する前に拒否する。
    $tokens=$null;$parseErrors=$null
    $flowAst=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot '../scripts/release-flow.ps1'),[ref]$tokens,[ref]$parseErrors)
    if($parseErrors.Count){throw 'Flow parse failure.'}
    $downloadAst=$flowAst.Find({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq 'Download'},$true)
    if(!$downloadAst){throw 'Missing Download function.'}
    . ([scriptblock]::Create($downloadAst.Extent.Text))
    $target=Join-Path $fixture 'approved-artifact.zip'
    $apiBase="https://api.github.com/repos/$global:otmFixture_stubRepo"
    $beforeCalls=$global:otmFixture_state.downloadCalls
    Reject { Download ApprovedArtifact "http://api.github.com/repos/$global:otmFixture_stubRepo/actions/artifacts/600/zip" $target }
    Reject { Download ApprovedArtifact 'https://api.github.com/repos/other/repo/actions/artifacts/600/zip' $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/0/zip" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip?extra=1" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip`n" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip" (Join-Path $fixture 'unexpected.zip') }
    Reject { Download ReleaseAsset "$apiBase/actions/artifacts/600/zip" (Join-Path $fixture 'manual.pdf') }
    Reject { Download Pages "$apiBase/releases/assets/201" (Join-Path $fixture 'pages-index.html') }
    $env:GH_TOKEN=''
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip" $target }
    $env:GH_TOKEN='synthetic-token-no-network'
    if($global:otmFixture_state.downloadCalls -ne $beforeCalls){throw 'Invalid download reached curl.'}
    Write-Output 'DETAIL download purpose, URL, file and authentication rejection before curl'
    $entry=Join-Path $PSScriptRoot '../scripts/release.ps1'
    function Execute([string]$Stage,[string]$Mode,[long]$Id=0,[string]$Created='',[string]$Evidence=''){
        $env:GH_TOKEN=if($Stage -cne 'Entry' -and $Mode -cin @('Prepare','VerifyDraft')){'fixture-draft-write'}else{'fixture-read'}
        $env:GITHUB_OUTPUT=Join-Path $fixture ([guid]::NewGuid().ToString('N')+'.out')
        if(!$Evidence){$Evidence=Join-Path $fixture ([guid]::NewGuid().ToString('N')+'-evidence')}
        $inputSha=if($env:GITHUB_EVENT_NAME -ceq 'release'){''}else{$global:otmFixture_sha}
        & $entry -AssetContract TwoFiles -Stage $Stage -Mode $Mode -Commit $inputSha -ReleaseId $Id -CreatedSnapshot $Created -RepoDir $global:otmFixture_localRepo -EvidenceDir $Evidence | Out-Null
        Get-Content -LiteralPath $env:GITHUB_OUTPUT
    }
    Reject { & $entry -Mode Prepare -Version '2.0.2' }
    Reject { & $entry -AssetContract TwoFiles -Mode Prepare -Stage Entry -ExpectedZipSha256 ('a'*64) }
    foreach($k in @('GITHUB_REPOSITORY_ID','GITHUB_REPOSITORY_OWNER_ID','GITHUB_SERVER_URL','GITHUB_REPOSITORY')){
        $savedValue=[Environment]::GetEnvironmentVariable($k)
        [Environment]::SetEnvironmentVariable($k,'invalid')
        Reject { Execute Entry Prepare }
        Reject { Execute Create Prepare }
        [Environment]::SetEnvironmentVariable($k,$savedValue)
    }
    $savedEvent=Get-Content -LiteralPath $env:GITHUB_EVENT_PATH -Raw
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value '{}'
    Reject { Execute Entry Prepare }
    Reject { Execute Create Prepare }
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value $savedEvent
    $env:GITHUB_REF='refs/heads/other'
    Reject { Execute Entry Prepare }
    Reject { Execute Create Prepare }
    $env:GITHUB_REF='refs/heads/main'
    $global:otmFixture_state.comments=@()
    Reject { Execute Create Prepare }
    $global:otmFixture_state.comments=@($prepare)
    $global:otmFixture_state.failedRun=$true
    Reject { Execute Create Prepare }
    $global:otmFixture_state.failedRun=$false
    if($global:otmFixture_state.writes -ne 0 -or 'state=APPLICABLE' -cnotin @(Execute Entry Prepare)){throw 'Entry performed mutation or failed.'}
    $createdLine=@(Execute Create Prepare | Where-Object { $_.StartsWith('created=') })
    if($createdLine.Count -ne 1 -or $global:otmFixture_state.writes -ne 3){throw 'New draft mutation count mismatch.'}
    $created=$createdLine[0].Substring(8)
    # Entry succeeds even when drafts are hidden from its token; duplicate creation
    # must still be blocked before any POST by the write-capable Create stage.
    if('state=APPLICABLE' -cnotin @(Execute Entry Prepare)){throw 'Read entry attempted draft list.'}
    Reject { Execute Create Prepare }
    if('state=APPLICABLE' -cnotin @(Execute Entry VerifyDraft 42)){throw 'Draft recovery entry attempted privileged read.'}
    if($global:otmFixture_state.writes -ne 3){throw 'Duplicate create mutated.'}
    $evidence=Join-Path $fixture 'evidence'
    if('state=VERIFIED_DRAFT' -cnotin @(Execute Verify Prepare 0 $created $evidence)){throw 'Prepare verification failed.'}
    if('state=VERIFIED_DRAFT' -cnotin @(Execute Verify VerifyDraft 42)){throw 'Read-only draft verification failed.'}
    $lfBody=$global:otmFixture_state.release.body
    $crlfBody=$lfBody.Replace("`n","`r`n")
    if($crlfBody -ceq $lfBody){throw 'Fixture requires LF body.'}
    $global:otmFixture_state.release.body=$crlfBody
    Reject { Execute Verify Prepare 0 $created }
    Reject { Execute Verify VerifyDraft 42 }
    $global:otmFixture_state.release.body=$lfBody
    $global:otmFixture_state.badDownload=$true
    Reject { Execute Verify VerifyDraft 42 }
    $global:otmFixture_state.badDownload=$false
    if($global:otmFixture_state.writes -ne 3){throw 'Read-only stage mutated.'}
    Write-Output 'PASS CLI new draft only, legacy and unsafe input rejection, read-only draft verification'
    # Publish is simulated by changing only the in-memory fixture, never by the code.
    $global:otmFixture_state.release.draft=$false
    $global:otmFixture_state.release.immutable=$true
    $global:otmFixture_state.release.published_at=$now.AddMinutes(-2).ToString('o')
    $global:otmFixture_state.tag=$true
    Reject { Execute Verify VerifyPublished 42 }
    $manifest=Get-Content -LiteralPath (Join-Path $evidence 'manifest.json') -Raw | ConvertFrom-Json -AsHashtable
    $global:otmFixture_state.zip=Join-Path $fixture 'approved.zip'
    Compress-Archive -Path (Join-Path $evidence '*') -DestinationPath $global:otmFixture_state.zip
    $digest='sha256:'+(Get-FileHash -LiteralPath $global:otmFixture_state.zip -Algorithm SHA256).Hash.ToLowerInvariant()
    $expiry=$now.AddDays(1).ToString('o')
    $global:otmFixture_state.artifact=@{id=600;digest=$digest;workflow_run=@{id=500;head_sha=$global:otmFixture_sha};expired=$false;expires_at=$expiry}
    $audit=NewComment @{result='A';commit=$global:otmFixture_sha;releaseId=42;runId=500;runAttempt=1;artifactId=600;artifactDigest=$digest} 2 ($now.AddMinutes(-10)) 'OTM-RELEASE-AUDIT'
    $publish=$rec.Clone();$publish.type='PUBLISH_APPROVED';$publish.scope='publish';$publish.approvalTime=$now.AddMinutes(-6).ToString('o')
    $publish.releaseId=42;$publish.prepareCommentId=1;$publish.runId=500;$publish.runAttempt=1;$publish.artifactId=600;$publish.artifactDigest=$digest;$publish.artifactExpiresAt=$expiry;$publish.auditCommentId=2;$publish.manifest=$manifest
    $pc=NewComment $publish 3 ($now.AddMinutes(-5))
    $global:otmFixture_state.comments=@($prepare,$audit,$pc)
    $env:GITHUB_RUN_ID='501'
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42)){throw 'Manual published LF verification failed.'}
    $global:otmFixture_state.release.body=$crlfBody
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42)){throw 'Manual published CRLF verification failed.'}
    if($global:otmFixture_state.redirects -lt 2){throw 'Approved artifact redirect fixture not reached.'}
    function RejectPublished([string]$Expected=''){
        $captured=[System.Collections.Generic.List[string]]::new()
        $failed=$false
        try { Execute Verify VerifyPublished 42 *>&1 | ForEach-Object { $captured.Add([string]$_) } }
        catch { $failed=$true;$captured.Add([string]$_) }
        if(!$failed -or ($Expected -and ($captured -join "`n") -notmatch $Expected)){throw 'Expected published rejection was not observed.'}
        if(($captured -join "`n") -match 'synthetic-secret|synthetic-signature'){throw 'Download diagnostic leaked synthetic credentials.'}
        if((Test-Path -LiteralPath $env:GITHUB_OUTPUT) -and (Get-Content -LiteralPath $env:GITHUB_OUTPUT -Raw) -match 'VERIFIED_PUBLISHED'){throw 'Rejected published path emitted success.'}
        if($global:otmFixture_state.writes -ne 3){throw 'Rejected published path mutated.'}
    }
    foreach($status in @('415','410','302','204')){
        $global:otmFixture_state.downloadStatus=$status
        $global:otmFixture_state.downloadExit=if($status -cin @('415','410')){22}else{0}
        RejectPublished 'Download failed'
    }
    $global:otmFixture_state.downloadStatus='200';$global:otmFixture_state.downloadExit=22
    RejectPublished 'Download failed'
    $global:otmFixture_state.downloadExit=0
    $global:otmFixture_state.downloadException=$true
    RejectPublished 'Download invocation failed'
    $global:otmFixture_state.downloadException=$false
    $global:otmFixture_state.badZip=$true
    RejectPublished 'Artifact archive hash mismatch'
    $global:otmFixture_state.badZip=$false
    # 実ZIPのdigestが承認値に一致しても内部manifestが不一致なら停止する。
    $badEvidence=Join-Path $fixture 'bad-manifest'
    Copy-Item -LiteralPath $evidence -Destination $badEvidence -Recurse
    $wrongManifest=$manifest.Clone()
    $wrongManifest.bodyHash=('f'*64)
    $wrongManifest | ConvertTo-Json -Depth 40 | Set-Content -LiteralPath (Join-Path $badEvidence 'manifest.json')
    $goodZip=$global:otmFixture_state.zip
    $global:otmFixture_state.zip=Join-Path $fixture 'wrong-manifest.zip'
    Compress-Archive -Path (Join-Path $badEvidence '*') -DestinationPath $global:otmFixture_state.zip
    $wrongDigest='sha256:'+(Get-FileHash -LiteralPath $global:otmFixture_state.zip -Algorithm SHA256).Hash.ToLowerInvariant()
    $wrongPublish=$publish.Clone();$wrongPublish.artifactDigest=$wrongDigest
    $wrongAudit=NewComment @{result='A';commit=$global:otmFixture_sha;releaseId=42;runId=500;runAttempt=1;artifactId=600;artifactDigest=$wrongDigest} 2 ($now.AddMinutes(-10)) 'OTM-RELEASE-AUDIT'
    $global:otmFixture_state.comments=@($prepare,$wrongAudit,(NewComment $wrongPublish 3 ($now.AddMinutes(-5))))
    $global:otmFixture_state.artifact.digest=$wrongDigest
    RejectPublished 'Approved candidate manifest mismatch'
    $global:otmFixture_state.zip=$goodZip
    $global:otmFixture_state.comments=@($prepare,$audit,$pc)
    $global:otmFixture_state.artifact.digest=$digest
    $global:otmFixture_state.badDownload=$true
    RejectPublished 'Downloaded asset mismatch'
    $global:otmFixture_state.badDownload=$false
    $global:otmFixture_state.changeBody=$true
    RejectPublished 'Raw release body changed'
    $global:otmFixture_state.changeBody=$false
    $global:otmFixture_state.release.body=$crlfBody
    $global:otmFixture_state.release.immutable=$false
    Reject { Execute Verify VerifyPublished 42 }
    $global:otmFixture_state.release.immutable=$true
    $global:otmFixture_state.artifact.digest='sha256:'+('f'*64)
    Reject { Execute Verify VerifyPublished 42 }
    $global:otmFixture_state.artifact.digest=$digest
    $env:GITHUB_EVENT_NAME='release';$env:GITHUB_REF='refs/tags/v2.0.2'
    $event=@{action='published';repository=@{full_name=$global:otmFixture_stubRepo;id=1480648367;owner=@{id=235097729}};release=@{id=42;tag_name='v2.0.2';draft=$false;prerelease=$false}}
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value ($event | ConvertTo-Json -Depth 10)
    if('state=APPLICABLE' -cnotin @(Execute Entry VerifyPublished) -or 'state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished)){throw 'Automatic published verification failed.'}
    Reject { Execute Create Prepare }
    # 手動復旧は現在mainのcheckout/Pagesと元承認のGit/CI証跡を区別する。
    $env:GITHUB_EVENT_NAME='workflow_dispatch';$env:GITHUB_REF='refs/heads/main'
    Add-Content -LiteralPath (Join-Path $global:otmFixture_localRepo 'org-transition-maker.html') -Value '<!-- newer main fixture -->'
    Invoke-ReleaseGit $global:otmFixture_localRepo @('add','org-transition-maker.html') | Out-Null
    Invoke-ReleaseGit $global:otmFixture_localRepo @('commit','-qm','new main fixture') | Out-Null
    $newMain=(Invoke-ReleaseGit $global:otmFixture_localRepo @('rev-parse','HEAD') | Out-String).Trim()
    if($newMain -ceq $global:otmFixture_sha){throw 'Fixture main must differ.'}
    $global:otmFixture_state.remoteMain=$newMain
    $global:otmFixture_state.pagesRun='102'
    $newRun=$global:otmFixture_runs['101'].Clone()
    $newRun.id=102;$newRun.run_number=2;$newRun.head_sha=$newMain
    $global:otmFixture_runs['102']=$newRun
    $env:GITHUB_SHA=$newMain
    $recovery=Join-Path $fixture 'recovery-evidence'
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42 '' $recovery)){throw 'Different-main recovery failed.'}
    $proof=Get-Content -LiteralPath (Join-Path $recovery 'manifest.json') -Raw | ConvertFrom-Json -AsHashtable
    if($proof.commit -cne $global:otmFixture_sha -or $proof.bodyHash -cne $manifest.bodyHash -or $proof.verify.id -ne 100 -or
        $proof.pages.sha -cne $newMain -or $proof.pages.runId -ne 102 -or $proof.pages.htmlHash -ceq $manifest.pages.htmlHash){throw 'Original/current evidence was not separated.'}
    $saved=Get-Content -LiteralPath (Join-Path $recovery 'release.json') -Raw | ConvertFrom-Json -AsHashtable
    if($saved.body -cne $crlfBody){throw 'Raw published body was not preserved.'}
    $global:otmFixture_runs['101'].head_sha=$newMain
    RejectPublished 'Original approved push evidence mismatch'
    $global:otmFixture_runs['101'].head_sha=$global:otmFixture_sha
    $global:otmFixture_state.badPages=$true
    RejectPublished 'Pages content mismatch'
    $global:otmFixture_state.badPages=$false
    $global:otmFixture_state.pagesRedirect=$true
    RejectPublished 'Download failed or redirect forbidden'
    $global:otmFixture_state.pagesRedirect=$false
    $global:otmFixture_state.oldRedirect=$true
    RejectPublished 'Download redirect destination forbidden'
    $global:otmFixture_state.oldRedirect=$false
    $global:otmFixture_state.failedRun=$true
    RejectPublished
    $global:otmFixture_state.failedRun=$false
    $env:GITHUB_EVENT_NAME='release';$env:GITHUB_REF='refs/tags/v2.0.2'
    $env:GITHUB_SHA=$global:otmFixture_sha
    $event.release.prerelease=$true;$global:otmFixture_state.release.prerelease=$true
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value ($event | ConvertTo-Json -Depth 10)
    if('state=NOT_APPLICABLE' -cnotin @(Execute Entry VerifyPublished)){throw 'Excluded release incorrectly classified.'}
    if($global:otmFixture_state.writes -ne 3){throw 'Published read-only path mutated.'}
    Write-Output 'PASS CLI published event and manual verification, approved artifact, immutable and excluded release checks'
} catch {
    Write-Host $_.ScriptStackTrace
    throw
} finally {
    Remove-Variable -Scope Global -Name 'otmFixture_realGit','otmFixture_stubRepo','otmFixture_localRepo','otmFixture_sha','otmFixture_state','otmFixture_runs' -ErrorAction SilentlyContinue
    foreach($k in $envNames){[Environment]::SetEnvironmentVariable($k,$oldEnv[$k])}
    if(Test-Path -LiteralPath $fixture){Remove-Item -LiteralPath $fixture -Recurse -Force}
}
# Static workflow contract and PowerShell syntax, without dispatching a release workflow.
$root=Join-Path $PSScriptRoot '..'
foreach($file in @('scripts/release.ps1','scripts/release-contract.ps1','scripts/release-flow.ps1')){
    $tokens=$null;$errors=$null
    $null=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $root $file),[ref]$tokens,[ref]$errors)
    if($errors.Count){throw ($errors | Out-String)}
}
$wf=Get-Content -LiteralPath (Join-Path $root '.github/workflows/release.yml') -Raw
if([regex]::Matches($wf,'(?m)^\s+contents: write\s*$').Count -ne 1 -or
    $wf -cnotmatch '(?ms)^  draft:.*?permissions:\s+contents: write' -or
    $wf -cnotmatch '(?m)^  published:' -or
    $wf -cnotmatch '(?m)^  terminal:\r?\n    needs: \[entry, draft, published\]' -or
    $wf -cnotmatch '(?m)^  release:\r?\n    types: \[published\]' -or
    $wf -cnotmatch '(?m)^  workflow_dispatch:' -or
    $wf -cnotmatch '(?m)^    if: always\(\)' -or
    $wf -cnotmatch 'NOT_APPLICABLE' -or $wf -cnotmatch 'VERIFIED_PUBLISHED' -or
    $wf -cnotmatch 'cancel-in-progress: false' -or $wf -cnotmatch 'issues: read' -or
    (Test-Path -LiteralPath (Join-Path $root '.github/workflows/release-v201.yml'))){throw 'Release workflow contract mismatch.'}
foreach($match in [regex]::Matches($wf,'(?m)^\s+- (?:id: [^\r\n]+\r?\n\s+)?uses: ([^\r\n ]+)')){
    if($match.Groups[1].Value -cnotmatch '^[A-Za-z0-9_/-]+@[0-9a-f]{40}$'){throw 'Action is not SHA-pinned.'}
}
# Confirm the write permission cannot migrate to another job, and the Create
# step runs only for Prepare. The published branch has no write permissions.
$draftJob=[regex]::Match($wf,'(?ms)^  draft:\r?\n(.*?)(?=^  published:)').Groups[1].Value
$publishedJob=[regex]::Match($wf,'(?ms)^  published:\r?\n(.*?)(?=^  terminal:)').Groups[1].Value
$entryJob=[regex]::Match($wf,'(?ms)^  entry:\r?\n(.*?)(?=^  draft:)').Groups[1].Value
if(!$draftJob.Contains("github.event_name == 'workflow_dispatch'") -or !$draftJob.Contains("github.ref == 'refs/heads/main'") -or
    !$draftJob.Contains("needs.entry.outputs.mode == 'VerifyDraft'") -or
    $draftJob -cnotmatch "(?m)^      - id: create\r?\n        if: .*needs\.entry\.outputs\.mode == 'Prepare'" -or
    $draftJob -cnotmatch '(?m)^      - id: verify' -or
    !$publishedJob.Contains("needs.entry.outputs.mode == 'VerifyPublished'") -or
    $publishedJob -cmatch 'contents: write|Stage Create' -or $entryJob -cmatch 'contents: write|Stage Create'){throw 'Draft privilege boundary mismatch.'}
# Exercise the actual terminal run block with synthetic job outcomes.
# A child PowerShell isolates exit 0 in the explicit NOT_APPLICABLE branch.
$terminalBlock=[regex]::Match($wf,'(?ms)^  terminal:\r?\n.*?^        run: \|\r?\n(.*)\z').Groups[1].Value
if(!$terminalBlock.Trim()){throw 'Missing terminal block.'}
$terminalFile=Join-Path ([IO.Path]::GetTempPath()) ('otm-terminal-'+[guid]::NewGuid().ToString('N')+'.ps1')
$summaryFile=$terminalFile+'.summary'
$terminalVars=@('ENTRY_RESULT','ENTRY_STATE','MODE','DRAFT_RESULT','PUBLISHED_RESULT','DRAFT_STATE','PUBLISHED_STATE','DRAFT_RELEASE_ID','PUBLISHED_RELEASE_ID','DRAFT_ARTIFACT_ID','PUBLISHED_ARTIFACT_ID','DRAFT_ARTIFACT_DIGEST','PUBLISHED_ARTIFACT_DIGEST','GITHUB_STEP_SUMMARY')
$saved=@{}
foreach($key in $terminalVars){$saved[$key]=[Environment]::GetEnvironmentVariable($key)}
try {
    Set-Content -LiteralPath $terminalFile -Value ($terminalBlock -replace '(?m)^          ','')
    $env:GITHUB_STEP_SUMMARY=$summaryFile
    function Check-Terminal([hashtable]$Values,[string]$Expected,[bool]$Success){
        foreach($key in $terminalVars){if($key -cne 'GITHUB_STEP_SUMMARY'){[Environment]::SetEnvironmentVariable($key,$null)}}
        foreach($key in $Values.Keys){[Environment]::SetEnvironmentVariable($key,[string]$Values[$key])}
        if(Test-Path -LiteralPath $summaryFile){Remove-Item -LiteralPath $summaryFile -Force}
        # Capture a failed child as a result even when native command error
        # integration is enabled in the outer PowerShell.
        $PSNativeCommandUseErrorActionPreference=$false
        $output=& pwsh -NoProfile -NonInteractive -File $terminalFile 2>&1
        $code=$LASTEXITCODE
        if(($code -eq 0) -ne $Success -or !(Test-Path -LiteralPath $summaryFile) -or
            !((Get-Content -LiteralPath $summaryFile -Raw).StartsWith($Expected))){throw "Unexpected terminal result: $Expected / exit $code / $output"}
    }
    $draftOK=@{ENTRY_RESULT='success';ENTRY_STATE='APPLICABLE';MODE='Prepare';DRAFT_RESULT='success';PUBLISHED_RESULT='skipped';DRAFT_STATE='VERIFIED_DRAFT';DRAFT_RELEASE_ID='42';DRAFT_ARTIFACT_ID='600';DRAFT_ARTIFACT_DIGEST=('a'*64)}
    Check-Terminal $draftOK 'VERIFIED_DRAFT' $true
    $recovery=$draftOK.Clone();$recovery.MODE='VerifyDraft'
    Check-Terminal $recovery 'VERIFIED_DRAFT' $true
    $publishedOK=@{ENTRY_RESULT='success';ENTRY_STATE='APPLICABLE';MODE='VerifyPublished';DRAFT_RESULT='skipped';PUBLISHED_RESULT='success';PUBLISHED_STATE='VERIFIED_PUBLISHED';PUBLISHED_RELEASE_ID='42';PUBLISHED_ARTIFACT_ID='601';PUBLISHED_ARTIFACT_DIGEST=('b'*64)}
    Check-Terminal $publishedOK 'VERIFIED_PUBLISHED' $true
    Check-Terminal @{ENTRY_RESULT='success';ENTRY_STATE='NOT_APPLICABLE';DRAFT_RESULT='skipped';PUBLISHED_RESULT='skipped'} 'NOT_APPLICABLE' $true
    foreach($status in @('failure','cancelled','skipped','')){
        $bad=$draftOK.Clone();$bad.DRAFT_RESULT=$status
        Check-Terminal $bad 'FAIL:' $false
    }
    $bad=$draftOK.Clone();$bad.DRAFT_ARTIFACT_ID=''
    Check-Terminal $bad 'FAIL:' $false
    $bad=$publishedOK.Clone();$bad.DRAFT_RESULT='success'
    Check-Terminal $bad 'FAIL:' $false
    $bad=$publishedOK.Clone();$bad.PUBLISHED_STATE='VERIFIED_DRAFT'
    Check-Terminal $bad 'FAIL:' $false
    # Finish with a real successful child so the expected nonzero exit codes
    # from negative cases cannot leak into the enclosing CI step.
    Check-Terminal $draftOK 'VERIFIED_DRAFT' $true
} finally {
    foreach($key in $terminalVars){[Environment]::SetEnvironmentVariable($key,$saved[$key])}
    foreach($file in @($terminalFile,$summaryFile)){if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file -Force}}
}
Write-Output 'PASS release workflow trigger, permissions, legacy retirement and terminal contract'
 { if(!$global:otmFixture_state.legacyRealSha){throw 'Unexpected historical release.'};$global:otmFixture_state.release;break }
            '^releases/474676212/assets\?' { if(!$global:otmFixture_state.legacyRealSha){throw 'Unexpected historical release.'};,(,@($global:otmFixture_state.release.assets));break }
            '^git/matching-refs/tags/v2\.1\.0
            '^git/matching-refs/tags/v2\.0\.2$' { if($global:otmFixture_state.tag){,@(@{ref='refs/tags/v2.0.2';object=@{type='commit';sha=$global:otmFixture_sha}})}else{,@()};break }
            '^actions/workflows/(verify|pages)\.yml/runs\?' {
                $id=if($Matches[1] -ceq 'verify'){'100'}else{$global:otmFixture_state.pagesRun}
                $run=$global:otmFixture_runs[$id].Clone()
                if($global:otmFixture_state.failedRun){$run.conclusion='failure'}
                ,@(@{workflow_runs=@($run)})
                break
            }
            '^actions/runs/([0-9]+)(/attempts/1)?$' { $global:otmFixture_runs[$Matches[1]];break }
            '^actions/artifacts/600$' { $global:otmFixture_state.artifact;break }
            default { throw "Unexpected fixture API route: $path" }
        }
        ConvertTo-Json -InputObject $data -Depth 50 -Compress
    }
    function curl {
        $global:LASTEXITCODE=0
        $url=[string]$args[-1]
        if($args -contains '--request'){
            if($env:GH_TOKEN -cne 'fixture-draft-write'){throw 'Read token cannot upload.'}
            if($args[[Array]::IndexOf($args,'--request')+1] -cne 'POST' -or $url -cnotmatch '^https://uploads\.github\.com/repos/rma-mylab/org-transition-maker/releases/42/assets\?name=(org-transition-maker\.html|manual\.pdf)$' -or !$global:otmFixture_state.release.draft){throw 'Forbidden fixture upload.'}
            $name=$Matches[1]
            if($global:otmFixture_state.bytes.ContainsKey($name)){throw 'Duplicate fixture upload.'}
            $file=$args[[Array]::IndexOf($args,'--data-binary')+1].Substring(1)
            $bytes=[IO.File]::ReadAllBytes($file)
            $asset=@{id=(201+$global:otmFixture_state.bytes.Count);name=$name;state='uploaded';size=$bytes.Length;digest=('sha256:'+[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant())}
            $global:otmFixture_state.bytes[$name]=$bytes
            $global:otmFixture_state.release.assets+=@($asset)
            $global:otmFixture_state.writes++
            return (ConvertTo-Json -InputObject $asset -Compress)
        }
        $global:otmFixture_state.downloadCalls++
        $headers=@(for($i=0;$i -lt $args.Count;$i++){if($args[$i] -ceq '--header'){$args[$i+1]}})
        if($args[0] -cne '--disable' -or $args -ccontains '--location' -or $args -ccontains '--location-trusted' -or
            $args[[Array]::IndexOf($args,'--proto')+1] -cne '=https' -or
            $args[[Array]::IndexOf($args,'--proto-redir')+1] -cne '=https' -or
            $args[[Array]::IndexOf($args,'--write-out')+1] -cne '%{http_code}|%{url_effective}|%{redirect_url}') { throw 'Unsafe download arguments.' }
        $expectedAccept=if($url -cmatch '/actions/artifacts/[1-9][0-9]*/zip$'){'application/vnd.github+json'}elseif($url -cmatch '/releases/assets/[1-9][0-9]*$'){'application/octet-stream'}else{$null}
        if($expectedAccept) {
            if($headers.Count -ne 2 -or $headers -cnotcontains "Accept: $expectedAccept" -or $headers -cnotcontains "Authorization: Bearer $env:GH_TOKEN"){throw 'Incorrect download authentication or Accept.'}
        }elseif($headers.Count -ne 0){throw 'Unexpected public download authentication.'}
        $out=$args[[Array]::IndexOf($args,'--output')+1]
        if($url -cmatch '^https://rma-mylab\.github\.io/org-transition-maker/(org-transition-maker\.html)?$'){
            if($global:otmFixture_state.pagesRedirect){return "302|$url|https://example.invalid/pages"}
            if($global:otmFixture_state.badPages){[IO.File]::WriteAllText($out,'bad pages')}else{[IO.File]::Copy((Join-Path $global:otmFixture_localRepo 'org-transition-maker.html'),$out)}
        }elseif($url -cmatch '^https://api\.github\.com/repos/rma-mylab/org-transition-maker/releases/assets/([0-9]+)$'){
            $id=[long]$Matches[1]
            $a=@($global:otmFixture_state.release.assets | Where-Object {$_.id -eq $id})
            if($a.Count -ne 1){throw 'Missing fixture asset.'}
            if($global:otmFixture_state.badDownload){[IO.File]::WriteAllText($out,'bad')}else{[IO.File]::WriteAllBytes($out,$global:otmFixture_state.bytes[$a[0].name])}
        }elseif($url -ceq "https://api.github.com/repos/$global:otmFixture_stubRepo/actions/artifacts/600/zip"){
            if($global:otmFixture_state.downloadException){throw 'synthetic-secret https://example.invalid/?sig=synthetic-signature'}
            if($global:otmFixture_state.downloadStatus -cne '200' -or $global:otmFixture_state.downloadExit -ne 0){

                if($global:otmFixture_state.downloadStatus -ceq '415'){
                    # ネットワークなしの実native stderr/exit経路。
                    $child=(Get-Command pwsh -CommandType Application | Select-Object -First 1).Source
                    & $child -NoProfile -Command '[Console]::Error.WriteLine("synthetic-secret https://example.invalid/?sig=synthetic-signature"); [Console]::Write("415|https://api.github.com/repos/rma-mylab/org-transition-maker/actions/artifacts/600/zip|"); exit 22'
                    $global:LASTEXITCODE=$LASTEXITCODE
                    return
                }
                Write-Error 'synthetic-secret https://example.invalid/?sig=synthetic-signature' -ErrorAction Continue
                $global:LASTEXITCODE=$global:otmFixture_state.downloadExit
                return "$($global:otmFixture_state.downloadStatus)|$url|"
            }
            # Explicit redirect is inspected before the next request.
            $global:otmFixture_state.redirects++
            if($global:otmFixture_state.oldRedirect){return "302|$url|https://api.github.com/repos/rmatsuoka-jpn/org-transition-maker/actions/artifacts/600/zip"}
            return "302|$url|https://storage.example.invalid/fixture.zip?sig=synthetic"
        }elseif($url -ceq 'https://storage.example.invalid/fixture.zip?sig=synthetic'){
            if($global:otmFixture_state.badZip){[IO.File]::WriteAllText($out,'corrupt archive')}else{[IO.File]::Copy($global:otmFixture_state.zip,$out)}
        }else{throw 'Unexpected fixture download.'}
        if($global:otmFixture_state.changeBody -and $url -cmatch '/releases/assets/[1-9][0-9]*$'){
            $global:otmFixture_state.release.body=$global:otmFixture_state.release.body.Replace("`r`n","`n")
        }
        return "200|$url|"
    }
    $env:GITHUB_REPOSITORY_ID='1480648367'
    $env:GITHUB_REPOSITORY_OWNER_ID='235097729'
    $env:GITHUB_SERVER_URL='https://github.com'
    $env:GITHUB_REPOSITORY=$global:otmFixture_stubRepo
    $env:GITHUB_EVENT_NAME='workflow_dispatch'
    $env:GITHUB_EVENT_PATH=Join-Path $fixture 'event.json'
    $env:GITHUB_REF='refs/heads/main'
    $env:GITHUB_SHA=$global:otmFixture_sha
    $env:GITHUB_RUN_ID='500'
    $env:GITHUB_RUN_ATTEMPT='1'
    $env:GH_TOKEN='synthetic-token-no-network'
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value (@{repository=@{full_name=$global:otmFixture_stubRepo;id=1480648367;owner=@{id=235097729}}} | ConvertTo-Json -Depth 10)
    # ダウンロードの実関数だけを抽出。不正宛先はcurlに到達する前に拒否する。
    $tokens=$null;$parseErrors=$null
    $flowAst=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot '../scripts/release-flow.ps1'),[ref]$tokens,[ref]$parseErrors)
    if($parseErrors.Count){throw 'Flow parse failure.'}
    $downloadAst=$flowAst.Find({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq 'Download'},$true)
    if(!$downloadAst){throw 'Missing Download function.'}
    . ([scriptblock]::Create($downloadAst.Extent.Text))
    $target=Join-Path $fixture 'approved-artifact.zip'
    $apiBase="https://api.github.com/repos/$global:otmFixture_stubRepo"
    $beforeCalls=$global:otmFixture_state.downloadCalls
    Reject { Download ApprovedArtifact "http://api.github.com/repos/$global:otmFixture_stubRepo/actions/artifacts/600/zip" $target }
    Reject { Download ApprovedArtifact 'https://api.github.com/repos/other/repo/actions/artifacts/600/zip' $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/0/zip" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip?extra=1" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip`n" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip" (Join-Path $fixture 'unexpected.zip') }
    Reject { Download ReleaseAsset "$apiBase/actions/artifacts/600/zip" (Join-Path $fixture 'manual.pdf') }
    Reject { Download Pages "$apiBase/releases/assets/201" (Join-Path $fixture 'pages-index.html') }
    $env:GH_TOKEN=''
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip" $target }
    $env:GH_TOKEN='synthetic-token-no-network'
    if($global:otmFixture_state.downloadCalls -ne $beforeCalls){throw 'Invalid download reached curl.'}
    Write-Output 'DETAIL download purpose, URL, file and authentication rejection before curl'
    $entry=Join-Path $PSScriptRoot '../scripts/release.ps1'
    function Execute([string]$Stage,[string]$Mode,[long]$Id=0,[string]$Created='',[string]$Evidence=''){
        $env:GH_TOKEN=if($Stage -cne 'Entry' -and $Mode -cin @('Prepare','VerifyDraft')){'fixture-draft-write'}else{'fixture-read'}
        $env:GITHUB_OUTPUT=Join-Path $fixture ([guid]::NewGuid().ToString('N')+'.out')
        if(!$Evidence){$Evidence=Join-Path $fixture ([guid]::NewGuid().ToString('N')+'-evidence')}
        $inputSha=if($env:GITHUB_EVENT_NAME -ceq 'release'){''}else{$global:otmFixture_sha}
        & $entry -AssetContract TwoFiles -Stage $Stage -Mode $Mode -Commit $inputSha -ReleaseId $Id -CreatedSnapshot $Created -RepoDir $global:otmFixture_localRepo -EvidenceDir $Evidence | Out-Null
        Get-Content -LiteralPath $env:GITHUB_OUTPUT
    }
    Reject { & $entry -Mode Prepare -Version '2.0.2' }
    Reject { & $entry -AssetContract TwoFiles -Mode Prepare -Stage Entry -ExpectedZipSha256 ('a'*64) }
    foreach($k in @('GITHUB_REPOSITORY_ID','GITHUB_REPOSITORY_OWNER_ID','GITHUB_SERVER_URL','GITHUB_REPOSITORY')){
        $savedValue=[Environment]::GetEnvironmentVariable($k)
        [Environment]::SetEnvironmentVariable($k,'invalid')
        Reject { Execute Entry Prepare }
        Reject { Execute Create Prepare }
        [Environment]::SetEnvironmentVariable($k,$savedValue)
    }
    $savedEvent=Get-Content -LiteralPath $env:GITHUB_EVENT_PATH -Raw
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value '{}'
    Reject { Execute Entry Prepare }
    Reject { Execute Create Prepare }
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value $savedEvent
    $env:GITHUB_REF='refs/heads/other'
    Reject { Execute Entry Prepare }
    Reject { Execute Create Prepare }
    $env:GITHUB_REF='refs/heads/main'
    $global:otmFixture_state.comments=@()
    Reject { Execute Create Prepare }
    $global:otmFixture_state.comments=@($prepare)
    $global:otmFixture_state.failedRun=$true
    Reject { Execute Create Prepare }
    $global:otmFixture_state.failedRun=$false
    if($global:otmFixture_state.writes -ne 0 -or 'state=APPLICABLE' -cnotin @(Execute Entry Prepare)){throw 'Entry performed mutation or failed.'}
    $createdLine=@(Execute Create Prepare | Where-Object { $_.StartsWith('created=') })
    if($createdLine.Count -ne 1 -or $global:otmFixture_state.writes -ne 3){throw 'New draft mutation count mismatch.'}
    $created=$createdLine[0].Substring(8)
    # Entry succeeds even when drafts are hidden from its token; duplicate creation
    # must still be blocked before any POST by the write-capable Create stage.
    if('state=APPLICABLE' -cnotin @(Execute Entry Prepare)){throw 'Read entry attempted draft list.'}
    Reject { Execute Create Prepare }
    if('state=APPLICABLE' -cnotin @(Execute Entry VerifyDraft 42)){throw 'Draft recovery entry attempted privileged read.'}
    if($global:otmFixture_state.writes -ne 3){throw 'Duplicate create mutated.'}
    $evidence=Join-Path $fixture 'evidence'
    if('state=VERIFIED_DRAFT' -cnotin @(Execute Verify Prepare 0 $created $evidence)){throw 'Prepare verification failed.'}
    if('state=VERIFIED_DRAFT' -cnotin @(Execute Verify VerifyDraft 42)){throw 'Read-only draft verification failed.'}
    $lfBody=$global:otmFixture_state.release.body
    $crlfBody=$lfBody.Replace("`n","`r`n")
    if($crlfBody -ceq $lfBody){throw 'Fixture requires LF body.'}
    $global:otmFixture_state.release.body=$crlfBody
    Reject { Execute Verify Prepare 0 $created }
    Reject { Execute Verify VerifyDraft 42 }
    $global:otmFixture_state.release.body=$lfBody
    $global:otmFixture_state.badDownload=$true
    Reject { Execute Verify VerifyDraft 42 }
    $global:otmFixture_state.badDownload=$false
    if($global:otmFixture_state.writes -ne 3){throw 'Read-only stage mutated.'}
    Write-Output 'PASS CLI new draft only, legacy and unsafe input rejection, read-only draft verification'
    # Publish is simulated by changing only the in-memory fixture, never by the code.
    $global:otmFixture_state.release.draft=$false
    $global:otmFixture_state.release.immutable=$true
    $global:otmFixture_state.release.published_at=$now.AddMinutes(-2).ToString('o')
    $global:otmFixture_state.tag=$true
    Reject { Execute Verify VerifyPublished 42 }
    $manifest=Get-Content -LiteralPath (Join-Path $evidence 'manifest.json') -Raw | ConvertFrom-Json -AsHashtable
    $global:otmFixture_state.zip=Join-Path $fixture 'approved.zip'
    Compress-Archive -Path (Join-Path $evidence '*') -DestinationPath $global:otmFixture_state.zip
    $digest='sha256:'+(Get-FileHash -LiteralPath $global:otmFixture_state.zip -Algorithm SHA256).Hash.ToLowerInvariant()
    $expiry=$now.AddDays(1).ToString('o')
    $global:otmFixture_state.artifact=@{id=600;digest=$digest;workflow_run=@{id=500;head_sha=$global:otmFixture_sha};expired=$false;expires_at=$expiry}
    $audit=NewComment @{result='A';commit=$global:otmFixture_sha;releaseId=42;runId=500;runAttempt=1;artifactId=600;artifactDigest=$digest} 2 ($now.AddMinutes(-10)) 'OTM-RELEASE-AUDIT'
    $publish=$rec.Clone();$publish.type='PUBLISH_APPROVED';$publish.scope='publish';$publish.approvalTime=$now.AddMinutes(-6).ToString('o')
    $publish.releaseId=42;$publish.prepareCommentId=1;$publish.runId=500;$publish.runAttempt=1;$publish.artifactId=600;$publish.artifactDigest=$digest;$publish.artifactExpiresAt=$expiry;$publish.auditCommentId=2;$publish.manifest=$manifest
    $pc=NewComment $publish 3 ($now.AddMinutes(-5))
    $global:otmFixture_state.comments=@($prepare,$audit,$pc)
    $env:GITHUB_RUN_ID='501'
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42)){throw 'Manual published LF verification failed.'}
    $global:otmFixture_state.release.body=$crlfBody
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42)){throw 'Manual published CRLF verification failed.'}
    if($global:otmFixture_state.redirects -lt 2){throw 'Approved artifact redirect fixture not reached.'}
    function RejectPublished([string]$Expected=''){
        $captured=[System.Collections.Generic.List[string]]::new()
        $failed=$false
        try { Execute Verify VerifyPublished 42 *>&1 | ForEach-Object { $captured.Add([string]$_) } }
        catch { $failed=$true;$captured.Add([string]$_) }
        if(!$failed -or ($Expected -and ($captured -join "`n") -notmatch $Expected)){throw 'Expected published rejection was not observed.'}
        if(($captured -join "`n") -match 'synthetic-secret|synthetic-signature'){throw 'Download diagnostic leaked synthetic credentials.'}
        if((Test-Path -LiteralPath $env:GITHUB_OUTPUT) -and (Get-Content -LiteralPath $env:GITHUB_OUTPUT -Raw) -match 'VERIFIED_PUBLISHED'){throw 'Rejected published path emitted success.'}
        if($global:otmFixture_state.writes -ne 3){throw 'Rejected published path mutated.'}
    }
    foreach($status in @('415','410','302','204')){
        $global:otmFixture_state.downloadStatus=$status
        $global:otmFixture_state.downloadExit=if($status -cin @('415','410')){22}else{0}
        RejectPublished 'Download failed'
    }
    $global:otmFixture_state.downloadStatus='200';$global:otmFixture_state.downloadExit=22
    RejectPublished 'Download failed'
    $global:otmFixture_state.downloadExit=0
    $global:otmFixture_state.downloadException=$true
    RejectPublished 'Download invocation failed'
    $global:otmFixture_state.downloadException=$false
    $global:otmFixture_state.badZip=$true
    RejectPublished 'Artifact archive hash mismatch'
    $global:otmFixture_state.badZip=$false
    # 実ZIPのdigestが承認値に一致しても内部manifestが不一致なら停止する。
    $badEvidence=Join-Path $fixture 'bad-manifest'
    Copy-Item -LiteralPath $evidence -Destination $badEvidence -Recurse
    $wrongManifest=$manifest.Clone()
    $wrongManifest.bodyHash=('f'*64)
    $wrongManifest | ConvertTo-Json -Depth 40 | Set-Content -LiteralPath (Join-Path $badEvidence 'manifest.json')
    $goodZip=$global:otmFixture_state.zip
    $global:otmFixture_state.zip=Join-Path $fixture 'wrong-manifest.zip'
    Compress-Archive -Path (Join-Path $badEvidence '*') -DestinationPath $global:otmFixture_state.zip
    $wrongDigest='sha256:'+(Get-FileHash -LiteralPath $global:otmFixture_state.zip -Algorithm SHA256).Hash.ToLowerInvariant()
    $wrongPublish=$publish.Clone();$wrongPublish.artifactDigest=$wrongDigest
    $wrongAudit=NewComment @{result='A';commit=$global:otmFixture_sha;releaseId=42;runId=500;runAttempt=1;artifactId=600;artifactDigest=$wrongDigest} 2 ($now.AddMinutes(-10)) 'OTM-RELEASE-AUDIT'
    $global:otmFixture_state.comments=@($prepare,$wrongAudit,(NewComment $wrongPublish 3 ($now.AddMinutes(-5))))
    $global:otmFixture_state.artifact.digest=$wrongDigest
    RejectPublished 'Approved candidate manifest mismatch'
    $global:otmFixture_state.zip=$goodZip
    $global:otmFixture_state.comments=@($prepare,$audit,$pc)
    $global:otmFixture_state.artifact.digest=$digest
    $global:otmFixture_state.badDownload=$true
    RejectPublished 'Downloaded asset mismatch'
    $global:otmFixture_state.badDownload=$false
    $global:otmFixture_state.changeBody=$true
    RejectPublished 'Raw release body changed'
    $global:otmFixture_state.changeBody=$false
    $global:otmFixture_state.release.body=$crlfBody
    $global:otmFixture_state.release.immutable=$false
    Reject { Execute Verify VerifyPublished 42 }
    $global:otmFixture_state.release.immutable=$true
    $global:otmFixture_state.artifact.digest='sha256:'+('f'*64)
    Reject { Execute Verify VerifyPublished 42 }
    $global:otmFixture_state.artifact.digest=$digest
    $env:GITHUB_EVENT_NAME='release';$env:GITHUB_REF='refs/tags/v2.0.2'
    $event=@{action='published';repository=@{full_name=$global:otmFixture_stubRepo;id=1480648367;owner=@{id=235097729}};release=@{id=42;tag_name='v2.0.2';draft=$false;prerelease=$false}}
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value ($event | ConvertTo-Json -Depth 10)
    if('state=APPLICABLE' -cnotin @(Execute Entry VerifyPublished) -or 'state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished)){throw 'Automatic published verification failed.'}
    Reject { Execute Create Prepare }
    # 手動復旧は現在mainのcheckout/Pagesと元承認のGit/CI証跡を区別する。
    $env:GITHUB_EVENT_NAME='workflow_dispatch';$env:GITHUB_REF='refs/heads/main'
    Add-Content -LiteralPath (Join-Path $global:otmFixture_localRepo 'org-transition-maker.html') -Value '<!-- newer main fixture -->'
    Invoke-ReleaseGit $global:otmFixture_localRepo @('add','org-transition-maker.html') | Out-Null
    Invoke-ReleaseGit $global:otmFixture_localRepo @('commit','-qm','new main fixture') | Out-Null
    $newMain=(Invoke-ReleaseGit $global:otmFixture_localRepo @('rev-parse','HEAD') | Out-String).Trim()
    if($newMain -ceq $global:otmFixture_sha){throw 'Fixture main must differ.'}
    $global:otmFixture_state.remoteMain=$newMain
    $global:otmFixture_state.pagesRun='102'
    $newRun=$global:otmFixture_runs['101'].Clone()
    $newRun.id=102;$newRun.run_number=2;$newRun.head_sha=$newMain
    $global:otmFixture_runs['102']=$newRun
    $env:GITHUB_SHA=$newMain
    $recovery=Join-Path $fixture 'recovery-evidence'
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42 '' $recovery)){throw 'Different-main recovery failed.'}
    $proof=Get-Content -LiteralPath (Join-Path $recovery 'manifest.json') -Raw | ConvertFrom-Json -AsHashtable
    if($proof.commit -cne $global:otmFixture_sha -or $proof.bodyHash -cne $manifest.bodyHash -or $proof.verify.id -ne 100 -or
        $proof.pages.sha -cne $newMain -or $proof.pages.runId -ne 102 -or $proof.pages.htmlHash -ceq $manifest.pages.htmlHash){throw 'Original/current evidence was not separated.'}
    $saved=Get-Content -LiteralPath (Join-Path $recovery 'release.json') -Raw | ConvertFrom-Json -AsHashtable
    if($saved.body -cne $crlfBody){throw 'Raw published body was not preserved.'}
    $global:otmFixture_runs['101'].head_sha=$newMain
    RejectPublished 'Original approved push evidence mismatch'
    $global:otmFixture_runs['101'].head_sha=$global:otmFixture_sha
    $global:otmFixture_state.badPages=$true
    RejectPublished 'Pages content mismatch'
    $global:otmFixture_state.badPages=$false
    $global:otmFixture_state.pagesRedirect=$true
    RejectPublished 'Download failed or redirect forbidden'
    $global:otmFixture_state.pagesRedirect=$false
    $global:otmFixture_state.oldRedirect=$true
    RejectPublished 'Download redirect destination forbidden'
    $global:otmFixture_state.oldRedirect=$false
    $global:otmFixture_state.failedRun=$true
    RejectPublished
    $global:otmFixture_state.failedRun=$false
    $env:GITHUB_EVENT_NAME='release';$env:GITHUB_REF='refs/tags/v2.0.2'
    $env:GITHUB_SHA=$global:otmFixture_sha
    $event.release.prerelease=$true;$global:otmFixture_state.release.prerelease=$true
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value ($event | ConvertTo-Json -Depth 10)
    if('state=NOT_APPLICABLE' -cnotin @(Execute Entry VerifyPublished)){throw 'Excluded release incorrectly classified.'}
    if($global:otmFixture_state.writes -ne 3){throw 'Published read-only path mutated.'}
    Write-Output 'PASS CLI published event and manual verification, approved artifact, immutable and excluded release checks'
} catch {
    Write-Host $_.ScriptStackTrace
    throw
} finally {
    Remove-Variable -Scope Global -Name 'otmFixture_realGit','otmFixture_stubRepo','otmFixture_localRepo','otmFixture_sha','otmFixture_state','otmFixture_runs' -ErrorAction SilentlyContinue
    foreach($k in $envNames){[Environment]::SetEnvironmentVariable($k,$oldEnv[$k])}
    if(Test-Path -LiteralPath $fixture){Remove-Item -LiteralPath $fixture -Recurse -Force}
}
# Static workflow contract and PowerShell syntax, without dispatching a release workflow.
$root=Join-Path $PSScriptRoot '..'
foreach($file in @('scripts/release.ps1','scripts/release-contract.ps1','scripts/release-flow.ps1')){
    $tokens=$null;$errors=$null
    $null=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $root $file),[ref]$tokens,[ref]$errors)
    if($errors.Count){throw ($errors | Out-String)}
}
$wf=Get-Content -LiteralPath (Join-Path $root '.github/workflows/release.yml') -Raw
if([regex]::Matches($wf,'(?m)^\s+contents: write\s*$').Count -ne 1 -or
    $wf -cnotmatch '(?ms)^  draft:.*?permissions:\s+contents: write' -or
    $wf -cnotmatch '(?m)^  published:' -or
    $wf -cnotmatch '(?m)^  terminal:\r?\n    needs: \[entry, draft, published\]' -or
    $wf -cnotmatch '(?m)^  release:\r?\n    types: \[published\]' -or
    $wf -cnotmatch '(?m)^  workflow_dispatch:' -or
    $wf -cnotmatch '(?m)^    if: always\(\)' -or
    $wf -cnotmatch 'NOT_APPLICABLE' -or $wf -cnotmatch 'VERIFIED_PUBLISHED' -or
    $wf -cnotmatch 'cancel-in-progress: false' -or $wf -cnotmatch 'issues: read' -or
    (Test-Path -LiteralPath (Join-Path $root '.github/workflows/release-v201.yml'))){throw 'Release workflow contract mismatch.'}
foreach($match in [regex]::Matches($wf,'(?m)^\s+- (?:id: [^\r\n]+\r?\n\s+)?uses: ([^\r\n ]+)')){
    if($match.Groups[1].Value -cnotmatch '^[A-Za-z0-9_/-]+@[0-9a-f]{40}$'){throw 'Action is not SHA-pinned.'}
}
# Confirm the write permission cannot migrate to another job, and the Create
# step runs only for Prepare. The published branch has no write permissions.
$draftJob=[regex]::Match($wf,'(?ms)^  draft:\r?\n(.*?)(?=^  published:)').Groups[1].Value
$publishedJob=[regex]::Match($wf,'(?ms)^  published:\r?\n(.*?)(?=^  terminal:)').Groups[1].Value
$entryJob=[regex]::Match($wf,'(?ms)^  entry:\r?\n(.*?)(?=^  draft:)').Groups[1].Value
if(!$draftJob.Contains("github.event_name == 'workflow_dispatch'") -or !$draftJob.Contains("github.ref == 'refs/heads/main'") -or
    !$draftJob.Contains("needs.entry.outputs.mode == 'VerifyDraft'") -or
    $draftJob -cnotmatch "(?m)^      - id: create\r?\n        if: .*needs\.entry\.outputs\.mode == 'Prepare'" -or
    $draftJob -cnotmatch '(?m)^      - id: verify' -or
    !$publishedJob.Contains("needs.entry.outputs.mode == 'VerifyPublished'") -or
    $publishedJob -cmatch 'contents: write|Stage Create' -or $entryJob -cmatch 'contents: write|Stage Create'){throw 'Draft privilege boundary mismatch.'}
# Exercise the actual terminal run block with synthetic job outcomes.
# A child PowerShell isolates exit 0 in the explicit NOT_APPLICABLE branch.
$terminalBlock=[regex]::Match($wf,'(?ms)^  terminal:\r?\n.*?^        run: \|\r?\n(.*)\z').Groups[1].Value
if(!$terminalBlock.Trim()){throw 'Missing terminal block.'}
$terminalFile=Join-Path ([IO.Path]::GetTempPath()) ('otm-terminal-'+[guid]::NewGuid().ToString('N')+'.ps1')
$summaryFile=$terminalFile+'.summary'
$terminalVars=@('ENTRY_RESULT','ENTRY_STATE','MODE','DRAFT_RESULT','PUBLISHED_RESULT','DRAFT_STATE','PUBLISHED_STATE','DRAFT_RELEASE_ID','PUBLISHED_RELEASE_ID','DRAFT_ARTIFACT_ID','PUBLISHED_ARTIFACT_ID','DRAFT_ARTIFACT_DIGEST','PUBLISHED_ARTIFACT_DIGEST','GITHUB_STEP_SUMMARY')
$saved=@{}
foreach($key in $terminalVars){$saved[$key]=[Environment]::GetEnvironmentVariable($key)}
try {
    Set-Content -LiteralPath $terminalFile -Value ($terminalBlock -replace '(?m)^          ','')
    $env:GITHUB_STEP_SUMMARY=$summaryFile
    function Check-Terminal([hashtable]$Values,[string]$Expected,[bool]$Success){
        foreach($key in $terminalVars){if($key -cne 'GITHUB_STEP_SUMMARY'){[Environment]::SetEnvironmentVariable($key,$null)}}
        foreach($key in $Values.Keys){[Environment]::SetEnvironmentVariable($key,[string]$Values[$key])}
        if(Test-Path -LiteralPath $summaryFile){Remove-Item -LiteralPath $summaryFile -Force}
        # Capture a failed child as a result even when native command error
        # integration is enabled in the outer PowerShell.
        $PSNativeCommandUseErrorActionPreference=$false
        $output=& pwsh -NoProfile -NonInteractive -File $terminalFile 2>&1
        $code=$LASTEXITCODE
        if(($code -eq 0) -ne $Success -or !(Test-Path -LiteralPath $summaryFile) -or
            !((Get-Content -LiteralPath $summaryFile -Raw).StartsWith($Expected))){throw "Unexpected terminal result: $Expected / exit $code / $output"}
    }
    $draftOK=@{ENTRY_RESULT='success';ENTRY_STATE='APPLICABLE';MODE='Prepare';DRAFT_RESULT='success';PUBLISHED_RESULT='skipped';DRAFT_STATE='VERIFIED_DRAFT';DRAFT_RELEASE_ID='42';DRAFT_ARTIFACT_ID='600';DRAFT_ARTIFACT_DIGEST=('a'*64)}
    Check-Terminal $draftOK 'VERIFIED_DRAFT' $true
    $recovery=$draftOK.Clone();$recovery.MODE='VerifyDraft'
    Check-Terminal $recovery 'VERIFIED_DRAFT' $true
    $publishedOK=@{ENTRY_RESULT='success';ENTRY_STATE='APPLICABLE';MODE='VerifyPublished';DRAFT_RESULT='skipped';PUBLISHED_RESULT='success';PUBLISHED_STATE='VERIFIED_PUBLISHED';PUBLISHED_RELEASE_ID='42';PUBLISHED_ARTIFACT_ID='601';PUBLISHED_ARTIFACT_DIGEST=('b'*64)}
    Check-Terminal $publishedOK 'VERIFIED_PUBLISHED' $true
    Check-Terminal @{ENTRY_RESULT='success';ENTRY_STATE='NOT_APPLICABLE';DRAFT_RESULT='skipped';PUBLISHED_RESULT='skipped'} 'NOT_APPLICABLE' $true
    foreach($status in @('failure','cancelled','skipped','')){
        $bad=$draftOK.Clone();$bad.DRAFT_RESULT=$status
        Check-Terminal $bad 'FAIL:' $false
    }
    $bad=$draftOK.Clone();$bad.DRAFT_ARTIFACT_ID=''
    Check-Terminal $bad 'FAIL:' $false
    $bad=$publishedOK.Clone();$bad.DRAFT_RESULT='success'
    Check-Terminal $bad 'FAIL:' $false
    $bad=$publishedOK.Clone();$bad.PUBLISHED_STATE='VERIFIED_DRAFT'
    Check-Terminal $bad 'FAIL:' $false
    # Finish with a real successful child so the expected nonzero exit codes
    # from negative cases cannot leak into the enclosing CI step.
    Check-Terminal $draftOK 'VERIFIED_DRAFT' $true
} finally {
    foreach($key in $terminalVars){[Environment]::SetEnvironmentVariable($key,$saved[$key])}
    foreach($file in @($terminalFile,$summaryFile)){if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file -Force}}
}
Write-Output 'PASS release workflow trigger, permissions, legacy retirement and terminal contract'
 { @{number=999};break }
            '^issues/155
            '^issues/999/comments\?' { ,(,@($global:otmFixture_state.comments));break }
            '^releases\?' { if($global:otmFixture_state.release){,(,@($global:otmFixture_state.release))}else{,(,@())};break }
            '^releases/42$' { if(!$global:otmFixture_state.release){throw 'Missing fixture release.'};$global:otmFixture_state.release;break }
            '^releases/42/assets\?' { ,(,@($global:otmFixture_state.release.assets));break }
            '^git/matching-refs/tags/v2\.0\.2$' { if($global:otmFixture_state.tag){,@(@{ref='refs/tags/v2.0.2';object=@{type='commit';sha=$global:otmFixture_sha}})}else{,@()};break }
            '^actions/workflows/(verify|pages)\.yml/runs\?' {
                $id=if($Matches[1] -ceq 'verify'){'100'}else{$global:otmFixture_state.pagesRun}
                $run=$global:otmFixture_runs[$id].Clone()
                if($global:otmFixture_state.failedRun){$run.conclusion='failure'}
                ,@(@{workflow_runs=@($run)})
                break
            }
            '^actions/runs/([0-9]+)(/attempts/1)?$' { $global:otmFixture_runs[$Matches[1]];break }
            '^actions/artifacts/600$' { $global:otmFixture_state.artifact;break }
            default { throw "Unexpected fixture API route: $path" }
        }
        ConvertTo-Json -InputObject $data -Depth 50 -Compress
    }
    function curl {
        $global:LASTEXITCODE=0
        $url=[string]$args[-1]
        if($args -contains '--request'){
            if($env:GH_TOKEN -cne 'fixture-draft-write'){throw 'Read token cannot upload.'}
            if($args[[Array]::IndexOf($args,'--request')+1] -cne 'POST' -or $url -cnotmatch '^https://uploads\.github\.com/repos/rma-mylab/org-transition-maker/releases/42/assets\?name=(org-transition-maker\.html|manual\.pdf)$' -or !$global:otmFixture_state.release.draft){throw 'Forbidden fixture upload.'}
            $name=$Matches[1]
            if($global:otmFixture_state.bytes.ContainsKey($name)){throw 'Duplicate fixture upload.'}
            $file=$args[[Array]::IndexOf($args,'--data-binary')+1].Substring(1)
            $bytes=[IO.File]::ReadAllBytes($file)
            $asset=@{id=(201+$global:otmFixture_state.bytes.Count);name=$name;state='uploaded';size=$bytes.Length;digest=('sha256:'+[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant())}
            $global:otmFixture_state.bytes[$name]=$bytes
            $global:otmFixture_state.release.assets+=@($asset)
            $global:otmFixture_state.writes++
            return (ConvertTo-Json -InputObject $asset -Compress)
        }
        $global:otmFixture_state.downloadCalls++
        $headers=@(for($i=0;$i -lt $args.Count;$i++){if($args[$i] -ceq '--header'){$args[$i+1]}})
        if($args[0] -cne '--disable' -or $args -ccontains '--location' -or $args -ccontains '--location-trusted' -or
            $args[[Array]::IndexOf($args,'--proto')+1] -cne '=https' -or
            $args[[Array]::IndexOf($args,'--proto-redir')+1] -cne '=https' -or
            $args[[Array]::IndexOf($args,'--write-out')+1] -cne '%{http_code}|%{url_effective}|%{redirect_url}') { throw 'Unsafe download arguments.' }
        $expectedAccept=if($url -cmatch '/actions/artifacts/[1-9][0-9]*/zip$'){'application/vnd.github+json'}elseif($url -cmatch '/releases/assets/[1-9][0-9]*$'){'application/octet-stream'}else{$null}
        if($expectedAccept) {
            if($headers.Count -ne 2 -or $headers -cnotcontains "Accept: $expectedAccept" -or $headers -cnotcontains "Authorization: Bearer $env:GH_TOKEN"){throw 'Incorrect download authentication or Accept.'}
        }elseif($headers.Count -ne 0){throw 'Unexpected public download authentication.'}
        $out=$args[[Array]::IndexOf($args,'--output')+1]
        if($url -cmatch '^https://rma-mylab\.github\.io/org-transition-maker/(org-transition-maker\.html)?$'){
            if($global:otmFixture_state.pagesRedirect){return "302|$url|https://example.invalid/pages"}
            if($global:otmFixture_state.badPages){[IO.File]::WriteAllText($out,'bad pages')}else{[IO.File]::Copy((Join-Path $global:otmFixture_localRepo 'org-transition-maker.html'),$out)}
        }elseif($url -cmatch '^https://api\.github\.com/repos/rma-mylab/org-transition-maker/releases/assets/([0-9]+)$'){
            $id=[long]$Matches[1]
            $a=@($global:otmFixture_state.release.assets | Where-Object {$_.id -eq $id})
            if($a.Count -ne 1){throw 'Missing fixture asset.'}
            if($global:otmFixture_state.badDownload){[IO.File]::WriteAllText($out,'bad')}else{[IO.File]::WriteAllBytes($out,$global:otmFixture_state.bytes[$a[0].name])}
        }elseif($url -ceq "https://api.github.com/repos/$global:otmFixture_stubRepo/actions/artifacts/600/zip"){
            if($global:otmFixture_state.downloadException){throw 'synthetic-secret https://example.invalid/?sig=synthetic-signature'}
            if($global:otmFixture_state.downloadStatus -cne '200' -or $global:otmFixture_state.downloadExit -ne 0){

                if($global:otmFixture_state.downloadStatus -ceq '415'){
                    # ネットワークなしの実native stderr/exit経路。
                    $child=(Get-Command pwsh -CommandType Application | Select-Object -First 1).Source
                    & $child -NoProfile -Command '[Console]::Error.WriteLine("synthetic-secret https://example.invalid/?sig=synthetic-signature"); [Console]::Write("415|https://api.github.com/repos/rma-mylab/org-transition-maker/actions/artifacts/600/zip|"); exit 22'
                    $global:LASTEXITCODE=$LASTEXITCODE
                    return
                }
                Write-Error 'synthetic-secret https://example.invalid/?sig=synthetic-signature' -ErrorAction Continue
                $global:LASTEXITCODE=$global:otmFixture_state.downloadExit
                return "$($global:otmFixture_state.downloadStatus)|$url|"
            }
            # Explicit redirect is inspected before the next request.
            $global:otmFixture_state.redirects++
            if($global:otmFixture_state.oldRedirect){return "302|$url|https://api.github.com/repos/rmatsuoka-jpn/org-transition-maker/actions/artifacts/600/zip"}
            return "302|$url|https://storage.example.invalid/fixture.zip?sig=synthetic"
        }elseif($url -ceq 'https://storage.example.invalid/fixture.zip?sig=synthetic'){
            if($global:otmFixture_state.badZip){[IO.File]::WriteAllText($out,'corrupt archive')}else{[IO.File]::Copy($global:otmFixture_state.zip,$out)}
        }else{throw 'Unexpected fixture download.'}
        if($global:otmFixture_state.changeBody -and $url -cmatch '/releases/assets/[1-9][0-9]*$'){
            $global:otmFixture_state.release.body=$global:otmFixture_state.release.body.Replace("`r`n","`n")
        }
        return "200|$url|"
    }
    $env:GITHUB_REPOSITORY_ID='1480648367'
    $env:GITHUB_REPOSITORY_OWNER_ID='235097729'
    $env:GITHUB_SERVER_URL='https://github.com'
    $env:GITHUB_REPOSITORY=$global:otmFixture_stubRepo
    $env:GITHUB_EVENT_NAME='workflow_dispatch'
    $env:GITHUB_EVENT_PATH=Join-Path $fixture 'event.json'
    $env:GITHUB_REF='refs/heads/main'
    $env:GITHUB_SHA=$global:otmFixture_sha
    $env:GITHUB_RUN_ID='500'
    $env:GITHUB_RUN_ATTEMPT='1'
    $env:GH_TOKEN='synthetic-token-no-network'
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value (@{repository=@{full_name=$global:otmFixture_stubRepo;id=1480648367;owner=@{id=235097729}}} | ConvertTo-Json -Depth 10)
    # ダウンロードの実関数だけを抽出。不正宛先はcurlに到達する前に拒否する。
    $tokens=$null;$parseErrors=$null
    $flowAst=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot '../scripts/release-flow.ps1'),[ref]$tokens,[ref]$parseErrors)
    if($parseErrors.Count){throw 'Flow parse failure.'}
    $downloadAst=$flowAst.Find({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq 'Download'},$true)
    if(!$downloadAst){throw 'Missing Download function.'}
    . ([scriptblock]::Create($downloadAst.Extent.Text))
    $target=Join-Path $fixture 'approved-artifact.zip'
    $apiBase="https://api.github.com/repos/$global:otmFixture_stubRepo"
    $beforeCalls=$global:otmFixture_state.downloadCalls
    Reject { Download ApprovedArtifact "http://api.github.com/repos/$global:otmFixture_stubRepo/actions/artifacts/600/zip" $target }
    Reject { Download ApprovedArtifact 'https://api.github.com/repos/other/repo/actions/artifacts/600/zip' $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/0/zip" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip?extra=1" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip`n" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip" (Join-Path $fixture 'unexpected.zip') }
    Reject { Download ReleaseAsset "$apiBase/actions/artifacts/600/zip" (Join-Path $fixture 'manual.pdf') }
    Reject { Download Pages "$apiBase/releases/assets/201" (Join-Path $fixture 'pages-index.html') }
    $env:GH_TOKEN=''
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip" $target }
    $env:GH_TOKEN='synthetic-token-no-network'
    if($global:otmFixture_state.downloadCalls -ne $beforeCalls){throw 'Invalid download reached curl.'}
    Write-Output 'DETAIL download purpose, URL, file and authentication rejection before curl'
    $entry=Join-Path $PSScriptRoot '../scripts/release.ps1'
    function Execute([string]$Stage,[string]$Mode,[long]$Id=0,[string]$Created='',[string]$Evidence=''){
        $env:GH_TOKEN=if($Stage -cne 'Entry' -and $Mode -cin @('Prepare','VerifyDraft')){'fixture-draft-write'}else{'fixture-read'}
        $env:GITHUB_OUTPUT=Join-Path $fixture ([guid]::NewGuid().ToString('N')+'.out')
        if(!$Evidence){$Evidence=Join-Path $fixture ([guid]::NewGuid().ToString('N')+'-evidence')}
        $inputSha=if($env:GITHUB_EVENT_NAME -ceq 'release'){''}else{$global:otmFixture_sha}
        & $entry -AssetContract TwoFiles -Stage $Stage -Mode $Mode -Commit $inputSha -ReleaseId $Id -CreatedSnapshot $Created -RepoDir $global:otmFixture_localRepo -EvidenceDir $Evidence | Out-Null
        Get-Content -LiteralPath $env:GITHUB_OUTPUT
    }
    Reject { & $entry -Mode Prepare -Version '2.0.2' }
    Reject { & $entry -AssetContract TwoFiles -Mode Prepare -Stage Entry -ExpectedZipSha256 ('a'*64) }
    foreach($k in @('GITHUB_REPOSITORY_ID','GITHUB_REPOSITORY_OWNER_ID','GITHUB_SERVER_URL','GITHUB_REPOSITORY')){
        $savedValue=[Environment]::GetEnvironmentVariable($k)
        [Environment]::SetEnvironmentVariable($k,'invalid')
        Reject { Execute Entry Prepare }
        Reject { Execute Create Prepare }
        [Environment]::SetEnvironmentVariable($k,$savedValue)
    }
    $savedEvent=Get-Content -LiteralPath $env:GITHUB_EVENT_PATH -Raw
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value '{}'
    Reject { Execute Entry Prepare }
    Reject { Execute Create Prepare }
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value $savedEvent
    $env:GITHUB_REF='refs/heads/other'
    Reject { Execute Entry Prepare }
    Reject { Execute Create Prepare }
    $env:GITHUB_REF='refs/heads/main'
    $global:otmFixture_state.comments=@()
    Reject { Execute Create Prepare }
    $global:otmFixture_state.comments=@($prepare)
    $global:otmFixture_state.failedRun=$true
    Reject { Execute Create Prepare }
    $global:otmFixture_state.failedRun=$false
    if($global:otmFixture_state.writes -ne 0 -or 'state=APPLICABLE' -cnotin @(Execute Entry Prepare)){throw 'Entry performed mutation or failed.'}
    $createdLine=@(Execute Create Prepare | Where-Object { $_.StartsWith('created=') })
    if($createdLine.Count -ne 1 -or $global:otmFixture_state.writes -ne 3){throw 'New draft mutation count mismatch.'}
    $created=$createdLine[0].Substring(8)
    # Entry succeeds even when drafts are hidden from its token; duplicate creation
    # must still be blocked before any POST by the write-capable Create stage.
    if('state=APPLICABLE' -cnotin @(Execute Entry Prepare)){throw 'Read entry attempted draft list.'}
    Reject { Execute Create Prepare }
    if('state=APPLICABLE' -cnotin @(Execute Entry VerifyDraft 42)){throw 'Draft recovery entry attempted privileged read.'}
    if($global:otmFixture_state.writes -ne 3){throw 'Duplicate create mutated.'}
    $evidence=Join-Path $fixture 'evidence'
    if('state=VERIFIED_DRAFT' -cnotin @(Execute Verify Prepare 0 $created $evidence)){throw 'Prepare verification failed.'}
    if('state=VERIFIED_DRAFT' -cnotin @(Execute Verify VerifyDraft 42)){throw 'Read-only draft verification failed.'}
    $lfBody=$global:otmFixture_state.release.body
    $crlfBody=$lfBody.Replace("`n","`r`n")
    if($crlfBody -ceq $lfBody){throw 'Fixture requires LF body.'}
    $global:otmFixture_state.release.body=$crlfBody
    Reject { Execute Verify Prepare 0 $created }
    Reject { Execute Verify VerifyDraft 42 }
    $global:otmFixture_state.release.body=$lfBody
    $global:otmFixture_state.badDownload=$true
    Reject { Execute Verify VerifyDraft 42 }
    $global:otmFixture_state.badDownload=$false
    if($global:otmFixture_state.writes -ne 3){throw 'Read-only stage mutated.'}
    Write-Output 'PASS CLI new draft only, legacy and unsafe input rejection, read-only draft verification'
    # Publish is simulated by changing only the in-memory fixture, never by the code.
    $global:otmFixture_state.release.draft=$false
    $global:otmFixture_state.release.immutable=$true
    $global:otmFixture_state.release.published_at=$now.AddMinutes(-2).ToString('o')
    $global:otmFixture_state.tag=$true
    Reject { Execute Verify VerifyPublished 42 }
    $manifest=Get-Content -LiteralPath (Join-Path $evidence 'manifest.json') -Raw | ConvertFrom-Json -AsHashtable
    $global:otmFixture_state.zip=Join-Path $fixture 'approved.zip'
    Compress-Archive -Path (Join-Path $evidence '*') -DestinationPath $global:otmFixture_state.zip
    $digest='sha256:'+(Get-FileHash -LiteralPath $global:otmFixture_state.zip -Algorithm SHA256).Hash.ToLowerInvariant()
    $expiry=$now.AddDays(1).ToString('o')
    $global:otmFixture_state.artifact=@{id=600;digest=$digest;workflow_run=@{id=500;head_sha=$global:otmFixture_sha};expired=$false;expires_at=$expiry}
    $audit=NewComment @{result='A';commit=$global:otmFixture_sha;releaseId=42;runId=500;runAttempt=1;artifactId=600;artifactDigest=$digest} 2 ($now.AddMinutes(-10)) 'OTM-RELEASE-AUDIT'
    $publish=$rec.Clone();$publish.type='PUBLISH_APPROVED';$publish.scope='publish';$publish.approvalTime=$now.AddMinutes(-6).ToString('o')
    $publish.releaseId=42;$publish.prepareCommentId=1;$publish.runId=500;$publish.runAttempt=1;$publish.artifactId=600;$publish.artifactDigest=$digest;$publish.artifactExpiresAt=$expiry;$publish.auditCommentId=2;$publish.manifest=$manifest
    $pc=NewComment $publish 3 ($now.AddMinutes(-5))
    $global:otmFixture_state.comments=@($prepare,$audit,$pc)
    $env:GITHUB_RUN_ID='501'
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42)){throw 'Manual published LF verification failed.'}
    $global:otmFixture_state.release.body=$crlfBody
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42)){throw 'Manual published CRLF verification failed.'}
    if($global:otmFixture_state.redirects -lt 2){throw 'Approved artifact redirect fixture not reached.'}
    function RejectPublished([string]$Expected=''){
        $captured=[System.Collections.Generic.List[string]]::new()
        $failed=$false
        try { Execute Verify VerifyPublished 42 *>&1 | ForEach-Object { $captured.Add([string]$_) } }
        catch { $failed=$true;$captured.Add([string]$_) }
        if(!$failed -or ($Expected -and ($captured -join "`n") -notmatch $Expected)){throw 'Expected published rejection was not observed.'}
        if(($captured -join "`n") -match 'synthetic-secret|synthetic-signature'){throw 'Download diagnostic leaked synthetic credentials.'}
        if((Test-Path -LiteralPath $env:GITHUB_OUTPUT) -and (Get-Content -LiteralPath $env:GITHUB_OUTPUT -Raw) -match 'VERIFIED_PUBLISHED'){throw 'Rejected published path emitted success.'}
        if($global:otmFixture_state.writes -ne 3){throw 'Rejected published path mutated.'}
    }
    foreach($status in @('415','410','302','204')){
        $global:otmFixture_state.downloadStatus=$status
        $global:otmFixture_state.downloadExit=if($status -cin @('415','410')){22}else{0}
        RejectPublished 'Download failed'
    }
    $global:otmFixture_state.downloadStatus='200';$global:otmFixture_state.downloadExit=22
    RejectPublished 'Download failed'
    $global:otmFixture_state.downloadExit=0
    $global:otmFixture_state.downloadException=$true
    RejectPublished 'Download invocation failed'
    $global:otmFixture_state.downloadException=$false
    $global:otmFixture_state.badZip=$true
    RejectPublished 'Artifact archive hash mismatch'
    $global:otmFixture_state.badZip=$false
    # 実ZIPのdigestが承認値に一致しても内部manifestが不一致なら停止する。
    $badEvidence=Join-Path $fixture 'bad-manifest'
    Copy-Item -LiteralPath $evidence -Destination $badEvidence -Recurse
    $wrongManifest=$manifest.Clone()
    $wrongManifest.bodyHash=('f'*64)
    $wrongManifest | ConvertTo-Json -Depth 40 | Set-Content -LiteralPath (Join-Path $badEvidence 'manifest.json')
    $goodZip=$global:otmFixture_state.zip
    $global:otmFixture_state.zip=Join-Path $fixture 'wrong-manifest.zip'
    Compress-Archive -Path (Join-Path $badEvidence '*') -DestinationPath $global:otmFixture_state.zip
    $wrongDigest='sha256:'+(Get-FileHash -LiteralPath $global:otmFixture_state.zip -Algorithm SHA256).Hash.ToLowerInvariant()
    $wrongPublish=$publish.Clone();$wrongPublish.artifactDigest=$wrongDigest
    $wrongAudit=NewComment @{result='A';commit=$global:otmFixture_sha;releaseId=42;runId=500;runAttempt=1;artifactId=600;artifactDigest=$wrongDigest} 2 ($now.AddMinutes(-10)) 'OTM-RELEASE-AUDIT'
    $global:otmFixture_state.comments=@($prepare,$wrongAudit,(NewComment $wrongPublish 3 ($now.AddMinutes(-5))))
    $global:otmFixture_state.artifact.digest=$wrongDigest
    RejectPublished 'Approved candidate manifest mismatch'
    $global:otmFixture_state.zip=$goodZip
    $global:otmFixture_state.comments=@($prepare,$audit,$pc)
    $global:otmFixture_state.artifact.digest=$digest
    $global:otmFixture_state.badDownload=$true
    RejectPublished 'Downloaded asset mismatch'
    $global:otmFixture_state.badDownload=$false
    $global:otmFixture_state.changeBody=$true
    RejectPublished 'Raw release body changed'
    $global:otmFixture_state.changeBody=$false
    $global:otmFixture_state.release.body=$crlfBody
    $global:otmFixture_state.release.immutable=$false
    Reject { Execute Verify VerifyPublished 42 }
    $global:otmFixture_state.release.immutable=$true
    $global:otmFixture_state.artifact.digest='sha256:'+('f'*64)
    Reject { Execute Verify VerifyPublished 42 }
    $global:otmFixture_state.artifact.digest=$digest
    $env:GITHUB_EVENT_NAME='release';$env:GITHUB_REF='refs/tags/v2.0.2'
    $event=@{action='published';repository=@{full_name=$global:otmFixture_stubRepo;id=1480648367;owner=@{id=235097729}};release=@{id=42;tag_name='v2.0.2';draft=$false;prerelease=$false}}
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value ($event | ConvertTo-Json -Depth 10)
    if('state=APPLICABLE' -cnotin @(Execute Entry VerifyPublished) -or 'state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished)){throw 'Automatic published verification failed.'}
    Reject { Execute Create Prepare }
    # 手動復旧は現在mainのcheckout/Pagesと元承認のGit/CI証跡を区別する。
    $env:GITHUB_EVENT_NAME='workflow_dispatch';$env:GITHUB_REF='refs/heads/main'
    Add-Content -LiteralPath (Join-Path $global:otmFixture_localRepo 'org-transition-maker.html') -Value '<!-- newer main fixture -->'
    Invoke-ReleaseGit $global:otmFixture_localRepo @('add','org-transition-maker.html') | Out-Null
    Invoke-ReleaseGit $global:otmFixture_localRepo @('commit','-qm','new main fixture') | Out-Null
    $newMain=(Invoke-ReleaseGit $global:otmFixture_localRepo @('rev-parse','HEAD') | Out-String).Trim()
    if($newMain -ceq $global:otmFixture_sha){throw 'Fixture main must differ.'}
    $global:otmFixture_state.remoteMain=$newMain
    $global:otmFixture_state.pagesRun='102'
    $newRun=$global:otmFixture_runs['101'].Clone()
    $newRun.id=102;$newRun.run_number=2;$newRun.head_sha=$newMain
    $global:otmFixture_runs['102']=$newRun
    $env:GITHUB_SHA=$newMain
    $recovery=Join-Path $fixture 'recovery-evidence'
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42 '' $recovery)){throw 'Different-main recovery failed.'}
    $proof=Get-Content -LiteralPath (Join-Path $recovery 'manifest.json') -Raw | ConvertFrom-Json -AsHashtable
    if($proof.commit -cne $global:otmFixture_sha -or $proof.bodyHash -cne $manifest.bodyHash -or $proof.verify.id -ne 100 -or
        $proof.pages.sha -cne $newMain -or $proof.pages.runId -ne 102 -or $proof.pages.htmlHash -ceq $manifest.pages.htmlHash){throw 'Original/current evidence was not separated.'}
    $saved=Get-Content -LiteralPath (Join-Path $recovery 'release.json') -Raw | ConvertFrom-Json -AsHashtable
    if($saved.body -cne $crlfBody){throw 'Raw published body was not preserved.'}
    $global:otmFixture_runs['101'].head_sha=$newMain
    RejectPublished 'Original approved push evidence mismatch'
    $global:otmFixture_runs['101'].head_sha=$global:otmFixture_sha
    $global:otmFixture_state.badPages=$true
    RejectPublished 'Pages content mismatch'
    $global:otmFixture_state.badPages=$false
    $global:otmFixture_state.pagesRedirect=$true
    RejectPublished 'Download failed or redirect forbidden'
    $global:otmFixture_state.pagesRedirect=$false
    $global:otmFixture_state.oldRedirect=$true
    RejectPublished 'Download redirect destination forbidden'
    $global:otmFixture_state.oldRedirect=$false
    $global:otmFixture_state.failedRun=$true
    RejectPublished
    $global:otmFixture_state.failedRun=$false
    $env:GITHUB_EVENT_NAME='release';$env:GITHUB_REF='refs/tags/v2.0.2'
    $env:GITHUB_SHA=$global:otmFixture_sha
    $event.release.prerelease=$true;$global:otmFixture_state.release.prerelease=$true
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value ($event | ConvertTo-Json -Depth 10)
    if('state=NOT_APPLICABLE' -cnotin @(Execute Entry VerifyPublished)){throw 'Excluded release incorrectly classified.'}
    if($global:otmFixture_state.writes -ne 3){throw 'Published read-only path mutated.'}
    Write-Output 'PASS CLI published event and manual verification, approved artifact, immutable and excluded release checks'
} catch {
    Write-Host $_.ScriptStackTrace
    throw
} finally {
    Remove-Variable -Scope Global -Name 'otmFixture_realGit','otmFixture_stubRepo','otmFixture_localRepo','otmFixture_sha','otmFixture_state','otmFixture_runs' -ErrorAction SilentlyContinue
    foreach($k in $envNames){[Environment]::SetEnvironmentVariable($k,$oldEnv[$k])}
    if(Test-Path -LiteralPath $fixture){Remove-Item -LiteralPath $fixture -Recurse -Force}
}
# Static workflow contract and PowerShell syntax, without dispatching a release workflow.
$root=Join-Path $PSScriptRoot '..'
foreach($file in @('scripts/release.ps1','scripts/release-contract.ps1','scripts/release-flow.ps1')){
    $tokens=$null;$errors=$null
    $null=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $root $file),[ref]$tokens,[ref]$errors)
    if($errors.Count){throw ($errors | Out-String)}
}
$wf=Get-Content -LiteralPath (Join-Path $root '.github/workflows/release.yml') -Raw
if([regex]::Matches($wf,'(?m)^\s+contents: write\s*$').Count -ne 1 -or
    $wf -cnotmatch '(?ms)^  draft:.*?permissions:\s+contents: write' -or
    $wf -cnotmatch '(?m)^  published:' -or
    $wf -cnotmatch '(?m)^  terminal:\r?\n    needs: \[entry, draft, published\]' -or
    $wf -cnotmatch '(?m)^  release:\r?\n    types: \[published\]' -or
    $wf -cnotmatch '(?m)^  workflow_dispatch:' -or
    $wf -cnotmatch '(?m)^    if: always\(\)' -or
    $wf -cnotmatch 'NOT_APPLICABLE' -or $wf -cnotmatch 'VERIFIED_PUBLISHED' -or
    $wf -cnotmatch 'cancel-in-progress: false' -or $wf -cnotmatch 'issues: read' -or
    (Test-Path -LiteralPath (Join-Path $root '.github/workflows/release-v201.yml'))){throw 'Release workflow contract mismatch.'}
foreach($match in [regex]::Matches($wf,'(?m)^\s+- (?:id: [^\r\n]+\r?\n\s+)?uses: ([^\r\n ]+)')){
    if($match.Groups[1].Value -cnotmatch '^[A-Za-z0-9_/-]+@[0-9a-f]{40}$'){throw 'Action is not SHA-pinned.'}
}
# Confirm the write permission cannot migrate to another job, and the Create
# step runs only for Prepare. The published branch has no write permissions.
$draftJob=[regex]::Match($wf,'(?ms)^  draft:\r?\n(.*?)(?=^  published:)').Groups[1].Value
$publishedJob=[regex]::Match($wf,'(?ms)^  published:\r?\n(.*?)(?=^  terminal:)').Groups[1].Value
$entryJob=[regex]::Match($wf,'(?ms)^  entry:\r?\n(.*?)(?=^  draft:)').Groups[1].Value
if(!$draftJob.Contains("github.event_name == 'workflow_dispatch'") -or !$draftJob.Contains("github.ref == 'refs/heads/main'") -or
    !$draftJob.Contains("needs.entry.outputs.mode == 'VerifyDraft'") -or
    $draftJob -cnotmatch "(?m)^      - id: create\r?\n        if: .*needs\.entry\.outputs\.mode == 'Prepare'" -or
    $draftJob -cnotmatch '(?m)^      - id: verify' -or
    !$publishedJob.Contains("needs.entry.outputs.mode == 'VerifyPublished'") -or
    $publishedJob -cmatch 'contents: write|Stage Create' -or $entryJob -cmatch 'contents: write|Stage Create'){throw 'Draft privilege boundary mismatch.'}
# Exercise the actual terminal run block with synthetic job outcomes.
# A child PowerShell isolates exit 0 in the explicit NOT_APPLICABLE branch.
$terminalBlock=[regex]::Match($wf,'(?ms)^  terminal:\r?\n.*?^        run: \|\r?\n(.*)\z').Groups[1].Value
if(!$terminalBlock.Trim()){throw 'Missing terminal block.'}
$terminalFile=Join-Path ([IO.Path]::GetTempPath()) ('otm-terminal-'+[guid]::NewGuid().ToString('N')+'.ps1')
$summaryFile=$terminalFile+'.summary'
$terminalVars=@('ENTRY_RESULT','ENTRY_STATE','MODE','DRAFT_RESULT','PUBLISHED_RESULT','DRAFT_STATE','PUBLISHED_STATE','DRAFT_RELEASE_ID','PUBLISHED_RELEASE_ID','DRAFT_ARTIFACT_ID','PUBLISHED_ARTIFACT_ID','DRAFT_ARTIFACT_DIGEST','PUBLISHED_ARTIFACT_DIGEST','GITHUB_STEP_SUMMARY')
$saved=@{}
foreach($key in $terminalVars){$saved[$key]=[Environment]::GetEnvironmentVariable($key)}
try {
    Set-Content -LiteralPath $terminalFile -Value ($terminalBlock -replace '(?m)^          ','')
    $env:GITHUB_STEP_SUMMARY=$summaryFile
    function Check-Terminal([hashtable]$Values,[string]$Expected,[bool]$Success){
        foreach($key in $terminalVars){if($key -cne 'GITHUB_STEP_SUMMARY'){[Environment]::SetEnvironmentVariable($key,$null)}}
        foreach($key in $Values.Keys){[Environment]::SetEnvironmentVariable($key,[string]$Values[$key])}
        if(Test-Path -LiteralPath $summaryFile){Remove-Item -LiteralPath $summaryFile -Force}
        # Capture a failed child as a result even when native command error
        # integration is enabled in the outer PowerShell.
        $PSNativeCommandUseErrorActionPreference=$false
        $output=& pwsh -NoProfile -NonInteractive -File $terminalFile 2>&1
        $code=$LASTEXITCODE
        if(($code -eq 0) -ne $Success -or !(Test-Path -LiteralPath $summaryFile) -or
            !((Get-Content -LiteralPath $summaryFile -Raw).StartsWith($Expected))){throw "Unexpected terminal result: $Expected / exit $code / $output"}
    }
    $draftOK=@{ENTRY_RESULT='success';ENTRY_STATE='APPLICABLE';MODE='Prepare';DRAFT_RESULT='success';PUBLISHED_RESULT='skipped';DRAFT_STATE='VERIFIED_DRAFT';DRAFT_RELEASE_ID='42';DRAFT_ARTIFACT_ID='600';DRAFT_ARTIFACT_DIGEST=('a'*64)}
    Check-Terminal $draftOK 'VERIFIED_DRAFT' $true
    $recovery=$draftOK.Clone();$recovery.MODE='VerifyDraft'
    Check-Terminal $recovery 'VERIFIED_DRAFT' $true
    $publishedOK=@{ENTRY_RESULT='success';ENTRY_STATE='APPLICABLE';MODE='VerifyPublished';DRAFT_RESULT='skipped';PUBLISHED_RESULT='success';PUBLISHED_STATE='VERIFIED_PUBLISHED';PUBLISHED_RELEASE_ID='42';PUBLISHED_ARTIFACT_ID='601';PUBLISHED_ARTIFACT_DIGEST=('b'*64)}
    Check-Terminal $publishedOK 'VERIFIED_PUBLISHED' $true
    Check-Terminal @{ENTRY_RESULT='success';ENTRY_STATE='NOT_APPLICABLE';DRAFT_RESULT='skipped';PUBLISHED_RESULT='skipped'} 'NOT_APPLICABLE' $true
    foreach($status in @('failure','cancelled','skipped','')){
        $bad=$draftOK.Clone();$bad.DRAFT_RESULT=$status
        Check-Terminal $bad 'FAIL:' $false
    }
    $bad=$draftOK.Clone();$bad.DRAFT_ARTIFACT_ID=''
    Check-Terminal $bad 'FAIL:' $false
    $bad=$publishedOK.Clone();$bad.DRAFT_RESULT='success'
    Check-Terminal $bad 'FAIL:' $false
    $bad=$publishedOK.Clone();$bad.PUBLISHED_STATE='VERIFIED_DRAFT'
    Check-Terminal $bad 'FAIL:' $false
    # Finish with a real successful child so the expected nonzero exit codes
    # from negative cases cannot leak into the enclosing CI step.
    Check-Terminal $draftOK 'VERIFIED_DRAFT' $true
} finally {
    foreach($key in $terminalVars){[Environment]::SetEnvironmentVariable($key,$saved[$key])}
    foreach($file in @($terminalFile,$summaryFile)){if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file -Force}}
}
Write-Output 'PASS release workflow trigger, permissions, legacy retirement and terminal contract'
 { if(!$global:otmFixture_state.legacyRealSha){throw 'Unexpected historical issue.'};@{number=155};break }
            '^issues/155/comments\?' {
                if(!$global:otmFixture_state.legacyRealSha){throw 'Unexpected historical issue.'}
                $global:otmFixture_state.commentReads++
                $comments=if($global:otmFixture_state.commentReads -gt 1 -and $global:otmFixture_state.freshComments){$global:otmFixture_state.freshComments}else{$global:otmFixture_state.comments}
                ,(,@($comments));break
            }
            '^issues/999/comments\?' { ,(,@($global:otmFixture_state.comments));break }
            '^releases\?' { if($global:otmFixture_state.release){,(,@($global:otmFixture_state.release))}else{,(,@())};break }
            '^releases/42$' { if(!$global:otmFixture_state.release){throw 'Missing fixture release.'};$global:otmFixture_state.release;break }
            '^releases/42/assets\?' { ,(,@($global:otmFixture_state.release.assets));break }
            '^git/matching-refs/tags/v2\.0\.2$' { if($global:otmFixture_state.tag){,@(@{ref='refs/tags/v2.0.2';object=@{type='commit';sha=$global:otmFixture_sha}})}else{,@()};break }
            '^actions/workflows/(verify|pages)\.yml/runs\?' {
                $id=if($Matches[1] -ceq 'verify'){'100'}else{$global:otmFixture_state.pagesRun}
                $run=$global:otmFixture_runs[$id].Clone()
                if($global:otmFixture_state.failedRun){$run.conclusion='failure'}
                ,@(@{workflow_runs=@($run)})
                break
            }
            '^actions/runs/([0-9]+)(/attempts/1)?$' { $global:otmFixture_runs[$Matches[1]];break }
            '^actions/artifacts/600$' { $global:otmFixture_state.artifact;break }
            default { throw "Unexpected fixture API route: $path" }
        }
        ConvertTo-Json -InputObject $data -Depth 50 -Compress
    }
    function curl {
        $global:LASTEXITCODE=0
        $url=[string]$args[-1]
        if($args -contains '--request'){
            if($env:GH_TOKEN -cne 'fixture-draft-write'){throw 'Read token cannot upload.'}
            if($args[[Array]::IndexOf($args,'--request')+1] -cne 'POST' -or $url -cnotmatch '^https://uploads\.github\.com/repos/rma-mylab/org-transition-maker/releases/42/assets\?name=(org-transition-maker\.html|manual\.pdf)$' -or !$global:otmFixture_state.release.draft){throw 'Forbidden fixture upload.'}
            $name=$Matches[1]
            if($global:otmFixture_state.bytes.ContainsKey($name)){throw 'Duplicate fixture upload.'}
            $file=$args[[Array]::IndexOf($args,'--data-binary')+1].Substring(1)
            $bytes=[IO.File]::ReadAllBytes($file)
            $asset=@{id=(201+$global:otmFixture_state.bytes.Count);name=$name;state='uploaded';size=$bytes.Length;digest=('sha256:'+[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant())}
            $global:otmFixture_state.bytes[$name]=$bytes
            $global:otmFixture_state.release.assets+=@($asset)
            $global:otmFixture_state.writes++
            return (ConvertTo-Json -InputObject $asset -Compress)
        }
        $global:otmFixture_state.downloadCalls++
        $headers=@(for($i=0;$i -lt $args.Count;$i++){if($args[$i] -ceq '--header'){$args[$i+1]}})
        if($args[0] -cne '--disable' -or $args -ccontains '--location' -or $args -ccontains '--location-trusted' -or
            $args[[Array]::IndexOf($args,'--proto')+1] -cne '=https' -or
            $args[[Array]::IndexOf($args,'--proto-redir')+1] -cne '=https' -or
            $args[[Array]::IndexOf($args,'--write-out')+1] -cne '%{http_code}|%{url_effective}|%{redirect_url}') { throw 'Unsafe download arguments.' }
        $expectedAccept=if($url -cmatch '/actions/artifacts/[1-9][0-9]*/zip$'){'application/vnd.github+json'}elseif($url -cmatch '/releases/assets/[1-9][0-9]*$'){'application/octet-stream'}else{$null}
        if($expectedAccept) {
            if($headers.Count -ne 2 -or $headers -cnotcontains "Accept: $expectedAccept" -or $headers -cnotcontains "Authorization: Bearer $env:GH_TOKEN"){throw 'Incorrect download authentication or Accept.'}
        }elseif($headers.Count -ne 0){throw 'Unexpected public download authentication.'}
        $out=$args[[Array]::IndexOf($args,'--output')+1]
        if($url -cmatch '^https://rma-mylab\.github\.io/org-transition-maker/(org-transition-maker\.html)?$'){
            if($global:otmFixture_state.pagesRedirect){return "302|$url|https://example.invalid/pages"}
            if($global:otmFixture_state.badPages){[IO.File]::WriteAllText($out,'bad pages')}else{[IO.File]::Copy((Join-Path $global:otmFixture_localRepo 'org-transition-maker.html'),$out)}
        }elseif($url -cmatch '^https://api\.github\.com/repos/rma-mylab/org-transition-maker/releases/assets/([0-9]+)$'){
            $id=[long]$Matches[1]
            $a=@($global:otmFixture_state.release.assets | Where-Object {$_.id -eq $id})
            if($a.Count -ne 1){throw 'Missing fixture asset.'}
            if($global:otmFixture_state.badDownload){[IO.File]::WriteAllText($out,'bad')}else{[IO.File]::WriteAllBytes($out,$global:otmFixture_state.bytes[$a[0].name])}
        }elseif($url -ceq "https://api.github.com/repos/$global:otmFixture_stubRepo/actions/artifacts/600/zip"){
            if($global:otmFixture_state.downloadException){throw 'synthetic-secret https://example.invalid/?sig=synthetic-signature'}
            if($global:otmFixture_state.downloadStatus -cne '200' -or $global:otmFixture_state.downloadExit -ne 0){

                if($global:otmFixture_state.downloadStatus -ceq '415'){
                    # ネットワークなしの実native stderr/exit経路。
                    $child=(Get-Command pwsh -CommandType Application | Select-Object -First 1).Source
                    & $child -NoProfile -Command '[Console]::Error.WriteLine("synthetic-secret https://example.invalid/?sig=synthetic-signature"); [Console]::Write("415|https://api.github.com/repos/rma-mylab/org-transition-maker/actions/artifacts/600/zip|"); exit 22'
                    $global:LASTEXITCODE=$LASTEXITCODE
                    return
                }
                Write-Error 'synthetic-secret https://example.invalid/?sig=synthetic-signature' -ErrorAction Continue
                $global:LASTEXITCODE=$global:otmFixture_state.downloadExit
                return "$($global:otmFixture_state.downloadStatus)|$url|"
            }
            # Explicit redirect is inspected before the next request.
            $global:otmFixture_state.redirects++
            if($global:otmFixture_state.oldRedirect){return "302|$url|https://api.github.com/repos/rmatsuoka-jpn/org-transition-maker/actions/artifacts/600/zip"}
            return "302|$url|https://storage.example.invalid/fixture.zip?sig=synthetic"
        }elseif($url -ceq 'https://storage.example.invalid/fixture.zip?sig=synthetic'){
            if($global:otmFixture_state.badZip){[IO.File]::WriteAllText($out,'corrupt archive')}else{[IO.File]::Copy($global:otmFixture_state.zip,$out)}
        }else{throw 'Unexpected fixture download.'}
        if($global:otmFixture_state.changeBody -and $url -cmatch '/releases/assets/[1-9][0-9]*$'){
            $global:otmFixture_state.release.body=$global:otmFixture_state.release.body.Replace("`r`n","`n")
        }
        return "200|$url|"
    }
    $env:GITHUB_REPOSITORY_ID='1480648367'
    $env:GITHUB_REPOSITORY_OWNER_ID='235097729'
    $env:GITHUB_SERVER_URL='https://github.com'
    $env:GITHUB_REPOSITORY=$global:otmFixture_stubRepo
    $env:GITHUB_EVENT_NAME='workflow_dispatch'
    $env:GITHUB_EVENT_PATH=Join-Path $fixture 'event.json'
    $env:GITHUB_REF='refs/heads/main'
    $env:GITHUB_SHA=$global:otmFixture_sha
    $env:GITHUB_RUN_ID='500'
    $env:GITHUB_RUN_ATTEMPT='1'
    $env:GH_TOKEN='synthetic-token-no-network'
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value (@{repository=@{full_name=$global:otmFixture_stubRepo;id=1480648367;owner=@{id=235097729}}} | ConvertTo-Json -Depth 10)
    # ダウンロードの実関数だけを抽出。不正宛先はcurlに到達する前に拒否する。
    $tokens=$null;$parseErrors=$null
    $flowAst=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot '../scripts/release-flow.ps1'),[ref]$tokens,[ref]$parseErrors)
    if($parseErrors.Count){throw 'Flow parse failure.'}
    $downloadAst=$flowAst.Find({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq 'Download'},$true)
    if(!$downloadAst){throw 'Missing Download function.'}
    . ([scriptblock]::Create($downloadAst.Extent.Text))
    $target=Join-Path $fixture 'approved-artifact.zip'
    $apiBase="https://api.github.com/repos/$global:otmFixture_stubRepo"
    $beforeCalls=$global:otmFixture_state.downloadCalls
    Reject { Download ApprovedArtifact "http://api.github.com/repos/$global:otmFixture_stubRepo/actions/artifacts/600/zip" $target }
    Reject { Download ApprovedArtifact 'https://api.github.com/repos/other/repo/actions/artifacts/600/zip' $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/0/zip" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip?extra=1" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip`n" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip" (Join-Path $fixture 'unexpected.zip') }
    Reject { Download ReleaseAsset "$apiBase/actions/artifacts/600/zip" (Join-Path $fixture 'manual.pdf') }
    Reject { Download Pages "$apiBase/releases/assets/201" (Join-Path $fixture 'pages-index.html') }
    $env:GH_TOKEN=''
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip" $target }
    $env:GH_TOKEN='synthetic-token-no-network'
    if($global:otmFixture_state.downloadCalls -ne $beforeCalls){throw 'Invalid download reached curl.'}
    Write-Output 'DETAIL download purpose, URL, file and authentication rejection before curl'
    $entry=Join-Path $PSScriptRoot '../scripts/release.ps1'
    function Execute([string]$Stage,[string]$Mode,[long]$Id=0,[string]$Created='',[string]$Evidence=''){
        $env:GH_TOKEN=if($Stage -cne 'Entry' -and $Mode -cin @('Prepare','VerifyDraft')){'fixture-draft-write'}else{'fixture-read'}
        $env:GITHUB_OUTPUT=Join-Path $fixture ([guid]::NewGuid().ToString('N')+'.out')
        if(!$Evidence){$Evidence=Join-Path $fixture ([guid]::NewGuid().ToString('N')+'-evidence')}
        $inputSha=if($env:GITHUB_EVENT_NAME -ceq 'release'){''}else{$global:otmFixture_sha}
        & $entry -AssetContract TwoFiles -Stage $Stage -Mode $Mode -Commit $inputSha -ReleaseId $Id -CreatedSnapshot $Created -RepoDir $global:otmFixture_localRepo -EvidenceDir $Evidence | Out-Null
        Get-Content -LiteralPath $env:GITHUB_OUTPUT
    }
    Reject { & $entry -Mode Prepare -Version '2.0.2' }
    Reject { & $entry -AssetContract TwoFiles -Mode Prepare -Stage Entry -ExpectedZipSha256 ('a'*64) }
    foreach($k in @('GITHUB_REPOSITORY_ID','GITHUB_REPOSITORY_OWNER_ID','GITHUB_SERVER_URL','GITHUB_REPOSITORY')){
        $savedValue=[Environment]::GetEnvironmentVariable($k)
        [Environment]::SetEnvironmentVariable($k,'invalid')
        Reject { Execute Entry Prepare }
        Reject { Execute Create Prepare }
        [Environment]::SetEnvironmentVariable($k,$savedValue)
    }
    $savedEvent=Get-Content -LiteralPath $env:GITHUB_EVENT_PATH -Raw
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value '{}'
    Reject { Execute Entry Prepare }
    Reject { Execute Create Prepare }
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value $savedEvent
    $env:GITHUB_REF='refs/heads/other'
    Reject { Execute Entry Prepare }
    Reject { Execute Create Prepare }
    $env:GITHUB_REF='refs/heads/main'
    $global:otmFixture_state.comments=@()
    Reject { Execute Create Prepare }
    $global:otmFixture_state.comments=@($prepare)
    $global:otmFixture_state.failedRun=$true
    Reject { Execute Create Prepare }
    $global:otmFixture_state.failedRun=$false
    if($global:otmFixture_state.writes -ne 0 -or 'state=APPLICABLE' -cnotin @(Execute Entry Prepare)){throw 'Entry performed mutation or failed.'}
    $createdLine=@(Execute Create Prepare | Where-Object { $_.StartsWith('created=') })
    if($createdLine.Count -ne 1 -or $global:otmFixture_state.writes -ne 3){throw 'New draft mutation count mismatch.'}
    $created=$createdLine[0].Substring(8)
    # Entry succeeds even when drafts are hidden from its token; duplicate creation
    # must still be blocked before any POST by the write-capable Create stage.
    if('state=APPLICABLE' -cnotin @(Execute Entry Prepare)){throw 'Read entry attempted draft list.'}
    Reject { Execute Create Prepare }
    if('state=APPLICABLE' -cnotin @(Execute Entry VerifyDraft 42)){throw 'Draft recovery entry attempted privileged read.'}
    if($global:otmFixture_state.writes -ne 3){throw 'Duplicate create mutated.'}
    $evidence=Join-Path $fixture 'evidence'
    if('state=VERIFIED_DRAFT' -cnotin @(Execute Verify Prepare 0 $created $evidence)){throw 'Prepare verification failed.'}
    if('state=VERIFIED_DRAFT' -cnotin @(Execute Verify VerifyDraft 42)){throw 'Read-only draft verification failed.'}
    $lfBody=$global:otmFixture_state.release.body
    $crlfBody=$lfBody.Replace("`n","`r`n")
    if($crlfBody -ceq $lfBody){throw 'Fixture requires LF body.'}
    $global:otmFixture_state.release.body=$crlfBody
    Reject { Execute Verify Prepare 0 $created }
    Reject { Execute Verify VerifyDraft 42 }
    $global:otmFixture_state.release.body=$lfBody
    $global:otmFixture_state.badDownload=$true
    Reject { Execute Verify VerifyDraft 42 }
    $global:otmFixture_state.badDownload=$false
    if($global:otmFixture_state.writes -ne 3){throw 'Read-only stage mutated.'}
    Write-Output 'PASS CLI new draft only, legacy and unsafe input rejection, read-only draft verification'
    # Publish is simulated by changing only the in-memory fixture, never by the code.
    $global:otmFixture_state.release.draft=$false
    $global:otmFixture_state.release.immutable=$true
    $global:otmFixture_state.release.published_at=$now.AddMinutes(-2).ToString('o')
    $global:otmFixture_state.tag=$true
    Reject { Execute Verify VerifyPublished 42 }
    $manifest=Get-Content -LiteralPath (Join-Path $evidence 'manifest.json') -Raw | ConvertFrom-Json -AsHashtable
    $global:otmFixture_state.zip=Join-Path $fixture 'approved.zip'
    Compress-Archive -Path (Join-Path $evidence '*') -DestinationPath $global:otmFixture_state.zip
    $digest='sha256:'+(Get-FileHash -LiteralPath $global:otmFixture_state.zip -Algorithm SHA256).Hash.ToLowerInvariant()
    $expiry=$now.AddDays(1).ToString('o')
    $global:otmFixture_state.artifact=@{id=600;digest=$digest;workflow_run=@{id=500;head_sha=$global:otmFixture_sha};expired=$false;expires_at=$expiry}
    $audit=NewComment @{result='A';commit=$global:otmFixture_sha;releaseId=42;runId=500;runAttempt=1;artifactId=600;artifactDigest=$digest} 2 ($now.AddMinutes(-10)) 'OTM-RELEASE-AUDIT'
    $publish=$rec.Clone();$publish.type='PUBLISH_APPROVED';$publish.scope='publish';$publish.approvalTime=$now.AddMinutes(-6).ToString('o')
    $publish.releaseId=42;$publish.prepareCommentId=1;$publish.runId=500;$publish.runAttempt=1;$publish.artifactId=600;$publish.artifactDigest=$digest;$publish.artifactExpiresAt=$expiry;$publish.auditCommentId=2;$publish.manifest=$manifest
    $pc=NewComment $publish 3 ($now.AddMinutes(-5))
    $global:otmFixture_state.comments=@($prepare,$audit,$pc)
    $env:GITHUB_RUN_ID='501'
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42)){throw 'Manual published LF verification failed.'}
    $global:otmFixture_state.release.body=$crlfBody
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42)){throw 'Manual published CRLF verification failed.'}
    if($global:otmFixture_state.redirects -lt 2){throw 'Approved artifact redirect fixture not reached.'}
    function RejectPublished([string]$Expected=''){
        $captured=[System.Collections.Generic.List[string]]::new()
        $failed=$false
        try { Execute Verify VerifyPublished 42 *>&1 | ForEach-Object { $captured.Add([string]$_) } }
        catch { $failed=$true;$captured.Add([string]$_) }
        if(!$failed -or ($Expected -and ($captured -join "`n") -notmatch $Expected)){throw 'Expected published rejection was not observed.'}
        if(($captured -join "`n") -match 'synthetic-secret|synthetic-signature'){throw 'Download diagnostic leaked synthetic credentials.'}
        if((Test-Path -LiteralPath $env:GITHUB_OUTPUT) -and (Get-Content -LiteralPath $env:GITHUB_OUTPUT -Raw) -match 'VERIFIED_PUBLISHED'){throw 'Rejected published path emitted success.'}
        if($global:otmFixture_state.writes -ne 3){throw 'Rejected published path mutated.'}
    }
    foreach($status in @('415','410','302','204')){
        $global:otmFixture_state.downloadStatus=$status
        $global:otmFixture_state.downloadExit=if($status -cin @('415','410')){22}else{0}
        RejectPublished 'Download failed'
    }
    $global:otmFixture_state.downloadStatus='200';$global:otmFixture_state.downloadExit=22
    RejectPublished 'Download failed'
    $global:otmFixture_state.downloadExit=0
    $global:otmFixture_state.downloadException=$true
    RejectPublished 'Download invocation failed'
    $global:otmFixture_state.downloadException=$false
    $global:otmFixture_state.badZip=$true
    RejectPublished 'Artifact archive hash mismatch'
    $global:otmFixture_state.badZip=$false
    # 実ZIPのdigestが承認値に一致しても内部manifestが不一致なら停止する。
    $badEvidence=Join-Path $fixture 'bad-manifest'
    Copy-Item -LiteralPath $evidence -Destination $badEvidence -Recurse
    $wrongManifest=$manifest.Clone()
    $wrongManifest.bodyHash=('f'*64)
    $wrongManifest | ConvertTo-Json -Depth 40 | Set-Content -LiteralPath (Join-Path $badEvidence 'manifest.json')
    $goodZip=$global:otmFixture_state.zip
    $global:otmFixture_state.zip=Join-Path $fixture 'wrong-manifest.zip'
    Compress-Archive -Path (Join-Path $badEvidence '*') -DestinationPath $global:otmFixture_state.zip
    $wrongDigest='sha256:'+(Get-FileHash -LiteralPath $global:otmFixture_state.zip -Algorithm SHA256).Hash.ToLowerInvariant()
    $wrongPublish=$publish.Clone();$wrongPublish.artifactDigest=$wrongDigest
    $wrongAudit=NewComment @{result='A';commit=$global:otmFixture_sha;releaseId=42;runId=500;runAttempt=1;artifactId=600;artifactDigest=$wrongDigest} 2 ($now.AddMinutes(-10)) 'OTM-RELEASE-AUDIT'
    $global:otmFixture_state.comments=@($prepare,$wrongAudit,(NewComment $wrongPublish 3 ($now.AddMinutes(-5))))
    $global:otmFixture_state.artifact.digest=$wrongDigest
    RejectPublished 'Approved candidate manifest mismatch'
    $global:otmFixture_state.zip=$goodZip
    $global:otmFixture_state.comments=@($prepare,$audit,$pc)
    $global:otmFixture_state.artifact.digest=$digest
    $global:otmFixture_state.badDownload=$true
    RejectPublished 'Downloaded asset mismatch'
    $global:otmFixture_state.badDownload=$false
    $global:otmFixture_state.changeBody=$true
    RejectPublished 'Raw release body changed'
    $global:otmFixture_state.changeBody=$false
    $global:otmFixture_state.release.body=$crlfBody
    $global:otmFixture_state.release.immutable=$false
    Reject { Execute Verify VerifyPublished 42 }
    $global:otmFixture_state.release.immutable=$true
    $global:otmFixture_state.artifact.digest='sha256:'+('f'*64)
    Reject { Execute Verify VerifyPublished 42 }
    $global:otmFixture_state.artifact.digest=$digest
    $env:GITHUB_EVENT_NAME='release';$env:GITHUB_REF='refs/tags/v2.0.2'
    $event=@{action='published';repository=@{full_name=$global:otmFixture_stubRepo;id=1480648367;owner=@{id=235097729}};release=@{id=42;tag_name='v2.0.2';draft=$false;prerelease=$false}}
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value ($event | ConvertTo-Json -Depth 10)
    if('state=APPLICABLE' -cnotin @(Execute Entry VerifyPublished) -or 'state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished)){throw 'Automatic published verification failed.'}
    Reject { Execute Create Prepare }
    # 手動復旧は現在mainのcheckout/Pagesと元承認のGit/CI証跡を区別する。
    $env:GITHUB_EVENT_NAME='workflow_dispatch';$env:GITHUB_REF='refs/heads/main'
    Add-Content -LiteralPath (Join-Path $global:otmFixture_localRepo 'org-transition-maker.html') -Value '<!-- newer main fixture -->'
    Invoke-ReleaseGit $global:otmFixture_localRepo @('add','org-transition-maker.html') | Out-Null
    Invoke-ReleaseGit $global:otmFixture_localRepo @('commit','-qm','new main fixture') | Out-Null
    $newMain=(Invoke-ReleaseGit $global:otmFixture_localRepo @('rev-parse','HEAD') | Out-String).Trim()
    if($newMain -ceq $global:otmFixture_sha){throw 'Fixture main must differ.'}
    $global:otmFixture_state.remoteMain=$newMain
    $global:otmFixture_state.pagesRun='102'
    $newRun=$global:otmFixture_runs['101'].Clone()
    $newRun.id=102;$newRun.run_number=2;$newRun.head_sha=$newMain
    $global:otmFixture_runs['102']=$newRun
    $env:GITHUB_SHA=$newMain
    $recovery=Join-Path $fixture 'recovery-evidence'
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42 '' $recovery)){throw 'Different-main recovery failed.'}
    $proof=Get-Content -LiteralPath (Join-Path $recovery 'manifest.json') -Raw | ConvertFrom-Json -AsHashtable
    if($proof.commit -cne $global:otmFixture_sha -or $proof.bodyHash -cne $manifest.bodyHash -or $proof.verify.id -ne 100 -or
        $proof.pages.sha -cne $newMain -or $proof.pages.runId -ne 102 -or $proof.pages.htmlHash -ceq $manifest.pages.htmlHash){throw 'Original/current evidence was not separated.'}
    $saved=Get-Content -LiteralPath (Join-Path $recovery 'release.json') -Raw | ConvertFrom-Json -AsHashtable
    if($saved.body -cne $crlfBody){throw 'Raw published body was not preserved.'}
    $global:otmFixture_runs['101'].head_sha=$newMain
    RejectPublished 'Original approved push evidence mismatch'
    $global:otmFixture_runs['101'].head_sha=$global:otmFixture_sha
    $global:otmFixture_state.badPages=$true
    RejectPublished 'Pages content mismatch'
    $global:otmFixture_state.badPages=$false
    $global:otmFixture_state.pagesRedirect=$true
    RejectPublished 'Download failed or redirect forbidden'
    $global:otmFixture_state.pagesRedirect=$false
    $global:otmFixture_state.oldRedirect=$true
    RejectPublished 'Download redirect destination forbidden'
    $global:otmFixture_state.oldRedirect=$false
    $global:otmFixture_state.failedRun=$true
    RejectPublished
    $global:otmFixture_state.failedRun=$false
    $env:GITHUB_EVENT_NAME='release';$env:GITHUB_REF='refs/tags/v2.0.2'
    $env:GITHUB_SHA=$global:otmFixture_sha
    $event.release.prerelease=$true;$global:otmFixture_state.release.prerelease=$true
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value ($event | ConvertTo-Json -Depth 10)
    if('state=NOT_APPLICABLE' -cnotin @(Execute Entry VerifyPublished)){throw 'Excluded release incorrectly classified.'}
    if($global:otmFixture_state.writes -ne 3){throw 'Published read-only path mutated.'}
    Write-Output 'PASS CLI published event and manual verification, approved artifact, immutable and excluded release checks'
} catch {
    Write-Host $_.ScriptStackTrace
    throw
} finally {
    Remove-Variable -Scope Global -Name 'otmFixture_realGit','otmFixture_stubRepo','otmFixture_localRepo','otmFixture_sha','otmFixture_state','otmFixture_runs' -ErrorAction SilentlyContinue
    foreach($k in $envNames){[Environment]::SetEnvironmentVariable($k,$oldEnv[$k])}
    if(Test-Path -LiteralPath $fixture){Remove-Item -LiteralPath $fixture -Recurse -Force}
}
# Static workflow contract and PowerShell syntax, without dispatching a release workflow.
$root=Join-Path $PSScriptRoot '..'
foreach($file in @('scripts/release.ps1','scripts/release-contract.ps1','scripts/release-flow.ps1')){
    $tokens=$null;$errors=$null
    $null=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $root $file),[ref]$tokens,[ref]$errors)
    if($errors.Count){throw ($errors | Out-String)}
}
$wf=Get-Content -LiteralPath (Join-Path $root '.github/workflows/release.yml') -Raw
if([regex]::Matches($wf,'(?m)^\s+contents: write\s*$').Count -ne 1 -or
    $wf -cnotmatch '(?ms)^  draft:.*?permissions:\s+contents: write' -or
    $wf -cnotmatch '(?m)^  published:' -or
    $wf -cnotmatch '(?m)^  terminal:\r?\n    needs: \[entry, draft, published\]' -or
    $wf -cnotmatch '(?m)^  release:\r?\n    types: \[published\]' -or
    $wf -cnotmatch '(?m)^  workflow_dispatch:' -or
    $wf -cnotmatch '(?m)^    if: always\(\)' -or
    $wf -cnotmatch 'NOT_APPLICABLE' -or $wf -cnotmatch 'VERIFIED_PUBLISHED' -or
    $wf -cnotmatch 'cancel-in-progress: false' -or $wf -cnotmatch 'issues: read' -or
    (Test-Path -LiteralPath (Join-Path $root '.github/workflows/release-v201.yml'))){throw 'Release workflow contract mismatch.'}
foreach($match in [regex]::Matches($wf,'(?m)^\s+- (?:id: [^\r\n]+\r?\n\s+)?uses: ([^\r\n ]+)')){
    if($match.Groups[1].Value -cnotmatch '^[A-Za-z0-9_/-]+@[0-9a-f]{40}$'){throw 'Action is not SHA-pinned.'}
}
# Confirm the write permission cannot migrate to another job, and the Create
# step runs only for Prepare. The published branch has no write permissions.
$draftJob=[regex]::Match($wf,'(?ms)^  draft:\r?\n(.*?)(?=^  published:)').Groups[1].Value
$publishedJob=[regex]::Match($wf,'(?ms)^  published:\r?\n(.*?)(?=^  terminal:)').Groups[1].Value
$entryJob=[regex]::Match($wf,'(?ms)^  entry:\r?\n(.*?)(?=^  draft:)').Groups[1].Value
if(!$draftJob.Contains("github.event_name == 'workflow_dispatch'") -or !$draftJob.Contains("github.ref == 'refs/heads/main'") -or
    !$draftJob.Contains("needs.entry.outputs.mode == 'VerifyDraft'") -or
    $draftJob -cnotmatch "(?m)^      - id: create\r?\n        if: .*needs\.entry\.outputs\.mode == 'Prepare'" -or
    $draftJob -cnotmatch '(?m)^      - id: verify' -or
    !$publishedJob.Contains("needs.entry.outputs.mode == 'VerifyPublished'") -or
    $publishedJob -cmatch 'contents: write|Stage Create' -or $entryJob -cmatch 'contents: write|Stage Create'){throw 'Draft privilege boundary mismatch.'}
# Exercise the actual terminal run block with synthetic job outcomes.
# A child PowerShell isolates exit 0 in the explicit NOT_APPLICABLE branch.
$terminalBlock=[regex]::Match($wf,'(?ms)^  terminal:\r?\n.*?^        run: \|\r?\n(.*)\z').Groups[1].Value
if(!$terminalBlock.Trim()){throw 'Missing terminal block.'}
$terminalFile=Join-Path ([IO.Path]::GetTempPath()) ('otm-terminal-'+[guid]::NewGuid().ToString('N')+'.ps1')
$summaryFile=$terminalFile+'.summary'
$terminalVars=@('ENTRY_RESULT','ENTRY_STATE','MODE','DRAFT_RESULT','PUBLISHED_RESULT','DRAFT_STATE','PUBLISHED_STATE','DRAFT_RELEASE_ID','PUBLISHED_RELEASE_ID','DRAFT_ARTIFACT_ID','PUBLISHED_ARTIFACT_ID','DRAFT_ARTIFACT_DIGEST','PUBLISHED_ARTIFACT_DIGEST','GITHUB_STEP_SUMMARY')
$saved=@{}
foreach($key in $terminalVars){$saved[$key]=[Environment]::GetEnvironmentVariable($key)}
try {
    Set-Content -LiteralPath $terminalFile -Value ($terminalBlock -replace '(?m)^          ','')
    $env:GITHUB_STEP_SUMMARY=$summaryFile
    function Check-Terminal([hashtable]$Values,[string]$Expected,[bool]$Success){
        foreach($key in $terminalVars){if($key -cne 'GITHUB_STEP_SUMMARY'){[Environment]::SetEnvironmentVariable($key,$null)}}
        foreach($key in $Values.Keys){[Environment]::SetEnvironmentVariable($key,[string]$Values[$key])}
        if(Test-Path -LiteralPath $summaryFile){Remove-Item -LiteralPath $summaryFile -Force}
        # Capture a failed child as a result even when native command error
        # integration is enabled in the outer PowerShell.
        $PSNativeCommandUseErrorActionPreference=$false
        $output=& pwsh -NoProfile -NonInteractive -File $terminalFile 2>&1
        $code=$LASTEXITCODE
        if(($code -eq 0) -ne $Success -or !(Test-Path -LiteralPath $summaryFile) -or
            !((Get-Content -LiteralPath $summaryFile -Raw).StartsWith($Expected))){throw "Unexpected terminal result: $Expected / exit $code / $output"}
    }
    $draftOK=@{ENTRY_RESULT='success';ENTRY_STATE='APPLICABLE';MODE='Prepare';DRAFT_RESULT='success';PUBLISHED_RESULT='skipped';DRAFT_STATE='VERIFIED_DRAFT';DRAFT_RELEASE_ID='42';DRAFT_ARTIFACT_ID='600';DRAFT_ARTIFACT_DIGEST=('a'*64)}
    Check-Terminal $draftOK 'VERIFIED_DRAFT' $true
    $recovery=$draftOK.Clone();$recovery.MODE='VerifyDraft'
    Check-Terminal $recovery 'VERIFIED_DRAFT' $true
    $publishedOK=@{ENTRY_RESULT='success';ENTRY_STATE='APPLICABLE';MODE='VerifyPublished';DRAFT_RESULT='skipped';PUBLISHED_RESULT='success';PUBLISHED_STATE='VERIFIED_PUBLISHED';PUBLISHED_RELEASE_ID='42';PUBLISHED_ARTIFACT_ID='601';PUBLISHED_ARTIFACT_DIGEST=('b'*64)}
    Check-Terminal $publishedOK 'VERIFIED_PUBLISHED' $true
    Check-Terminal @{ENTRY_RESULT='success';ENTRY_STATE='NOT_APPLICABLE';DRAFT_RESULT='skipped';PUBLISHED_RESULT='skipped'} 'NOT_APPLICABLE' $true
    foreach($status in @('failure','cancelled','skipped','')){
        $bad=$draftOK.Clone();$bad.DRAFT_RESULT=$status
        Check-Terminal $bad 'FAIL:' $false
    }
    $bad=$draftOK.Clone();$bad.DRAFT_ARTIFACT_ID=''
    Check-Terminal $bad 'FAIL:' $false
    $bad=$publishedOK.Clone();$bad.DRAFT_RESULT='success'
    Check-Terminal $bad 'FAIL:' $false
    $bad=$publishedOK.Clone();$bad.PUBLISHED_STATE='VERIFIED_DRAFT'
    Check-Terminal $bad 'FAIL:' $false
    # Finish with a real successful child so the expected nonzero exit codes
    # from negative cases cannot leak into the enclosing CI step.
    Check-Terminal $draftOK 'VERIFIED_DRAFT' $true
} finally {
    foreach($key in $terminalVars){[Environment]::SetEnvironmentVariable($key,$saved[$key])}
    foreach($file in @($terminalFile,$summaryFile)){if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file -Force}}
}
Write-Output 'PASS release workflow trigger, permissions, legacy retirement and terminal contract'
 { if(!$global:otmFixture_state.legacyRealSha){throw 'Unexpected historical tag.'};,@(@{ref='refs/tags/v2.1.0';object=@{type='commit';sha=$global:otmFixture_sha}});break }
            '^git/matching-refs/tags/v2\.0\.2$' { if($global:otmFixture_state.tag){,@(@{ref='refs/tags/v2.0.2';object=@{type='commit';sha=$global:otmFixture_sha}})}else{,@()};break }
            '^actions/workflows/(verify|pages)\.yml/runs\?' {
                $id=if($Matches[1] -ceq 'verify'){'100'}else{$global:otmFixture_state.pagesRun}
                $run=$global:otmFixture_runs[$id].Clone()
                if($global:otmFixture_state.failedRun){$run.conclusion='failure'}
                ,@(@{workflow_runs=@($run)})
                break
            }
            '^actions/runs/([0-9]+)(/attempts/1)?$' { $global:otmFixture_runs[$Matches[1]];break }
            '^actions/artifacts/600$' { $global:otmFixture_state.artifact;break }
            default { throw "Unexpected fixture API route: $path" }
        }
        ConvertTo-Json -InputObject $data -Depth 50 -Compress
    }
    function curl {
        $global:LASTEXITCODE=0
        $url=[string]$args[-1]
        if($args -contains '--request'){
            if($env:GH_TOKEN -cne 'fixture-draft-write'){throw 'Read token cannot upload.'}
            if($args[[Array]::IndexOf($args,'--request')+1] -cne 'POST' -or $url -cnotmatch '^https://uploads\.github\.com/repos/rma-mylab/org-transition-maker/releases/42/assets\?name=(org-transition-maker\.html|manual\.pdf)$' -or !$global:otmFixture_state.release.draft){throw 'Forbidden fixture upload.'}
            $name=$Matches[1]
            if($global:otmFixture_state.bytes.ContainsKey($name)){throw 'Duplicate fixture upload.'}
            $file=$args[[Array]::IndexOf($args,'--data-binary')+1].Substring(1)
            $bytes=[IO.File]::ReadAllBytes($file)
            $asset=@{id=(201+$global:otmFixture_state.bytes.Count);name=$name;state='uploaded';size=$bytes.Length;digest=('sha256:'+[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant())}
            $global:otmFixture_state.bytes[$name]=$bytes
            $global:otmFixture_state.release.assets+=@($asset)
            $global:otmFixture_state.writes++
            return (ConvertTo-Json -InputObject $asset -Compress)
        }
        $global:otmFixture_state.downloadCalls++
        $headers=@(for($i=0;$i -lt $args.Count;$i++){if($args[$i] -ceq '--header'){$args[$i+1]}})
        if($args[0] -cne '--disable' -or $args -ccontains '--location' -or $args -ccontains '--location-trusted' -or
            $args[[Array]::IndexOf($args,'--proto')+1] -cne '=https' -or
            $args[[Array]::IndexOf($args,'--proto-redir')+1] -cne '=https' -or
            $args[[Array]::IndexOf($args,'--write-out')+1] -cne '%{http_code}|%{url_effective}|%{redirect_url}') { throw 'Unsafe download arguments.' }
        $expectedAccept=if($url -cmatch '/actions/artifacts/[1-9][0-9]*/zip$'){'application/vnd.github+json'}elseif($url -cmatch '/releases/assets/[1-9][0-9]*$'){'application/octet-stream'}else{$null}
        if($expectedAccept) {
            if($headers.Count -ne 2 -or $headers -cnotcontains "Accept: $expectedAccept" -or $headers -cnotcontains "Authorization: Bearer $env:GH_TOKEN"){throw 'Incorrect download authentication or Accept.'}
        }elseif($headers.Count -ne 0){throw 'Unexpected public download authentication.'}
        $out=$args[[Array]::IndexOf($args,'--output')+1]
        if($url -cmatch '^https://rma-mylab\.github\.io/org-transition-maker/(org-transition-maker\.html)?$'){
            if($global:otmFixture_state.pagesRedirect){return "302|$url|https://example.invalid/pages"}
            if($global:otmFixture_state.badPages){[IO.File]::WriteAllText($out,'bad pages')}else{[IO.File]::Copy((Join-Path $global:otmFixture_localRepo 'org-transition-maker.html'),$out)}
        }elseif($url -cmatch '^https://api\.github\.com/repos/rma-mylab/org-transition-maker/releases/assets/([0-9]+)$'){
            $id=[long]$Matches[1]
            $a=@($global:otmFixture_state.release.assets | Where-Object {$_.id -eq $id})
            if($a.Count -ne 1){throw 'Missing fixture asset.'}
            if($global:otmFixture_state.badDownload){[IO.File]::WriteAllText($out,'bad')}else{[IO.File]::WriteAllBytes($out,$global:otmFixture_state.bytes[$a[0].name])}
        }elseif($url -ceq "https://api.github.com/repos/$global:otmFixture_stubRepo/actions/artifacts/600/zip"){
            if($global:otmFixture_state.downloadException){throw 'synthetic-secret https://example.invalid/?sig=synthetic-signature'}
            if($global:otmFixture_state.downloadStatus -cne '200' -or $global:otmFixture_state.downloadExit -ne 0){

                if($global:otmFixture_state.downloadStatus -ceq '415'){
                    # ネットワークなしの実native stderr/exit経路。
                    $child=(Get-Command pwsh -CommandType Application | Select-Object -First 1).Source
                    & $child -NoProfile -Command '[Console]::Error.WriteLine("synthetic-secret https://example.invalid/?sig=synthetic-signature"); [Console]::Write("415|https://api.github.com/repos/rma-mylab/org-transition-maker/actions/artifacts/600/zip|"); exit 22'
                    $global:LASTEXITCODE=$LASTEXITCODE
                    return
                }
                Write-Error 'synthetic-secret https://example.invalid/?sig=synthetic-signature' -ErrorAction Continue
                $global:LASTEXITCODE=$global:otmFixture_state.downloadExit
                return "$($global:otmFixture_state.downloadStatus)|$url|"
            }
            # Explicit redirect is inspected before the next request.
            $global:otmFixture_state.redirects++
            if($global:otmFixture_state.oldRedirect){return "302|$url|https://api.github.com/repos/rmatsuoka-jpn/org-transition-maker/actions/artifacts/600/zip"}
            return "302|$url|https://storage.example.invalid/fixture.zip?sig=synthetic"
        }elseif($url -ceq 'https://storage.example.invalid/fixture.zip?sig=synthetic'){
            if($global:otmFixture_state.badZip){[IO.File]::WriteAllText($out,'corrupt archive')}else{[IO.File]::Copy($global:otmFixture_state.zip,$out)}
        }else{throw 'Unexpected fixture download.'}
        if($global:otmFixture_state.changeBody -and $url -cmatch '/releases/assets/[1-9][0-9]*$'){
            $global:otmFixture_state.release.body=$global:otmFixture_state.release.body.Replace("`r`n","`n")
        }
        return "200|$url|"
    }
    $env:GITHUB_REPOSITORY_ID='1480648367'
    $env:GITHUB_REPOSITORY_OWNER_ID='235097729'
    $env:GITHUB_SERVER_URL='https://github.com'
    $env:GITHUB_REPOSITORY=$global:otmFixture_stubRepo
    $env:GITHUB_EVENT_NAME='workflow_dispatch'
    $env:GITHUB_EVENT_PATH=Join-Path $fixture 'event.json'
    $env:GITHUB_REF='refs/heads/main'
    $env:GITHUB_SHA=$global:otmFixture_sha
    $env:GITHUB_RUN_ID='500'
    $env:GITHUB_RUN_ATTEMPT='1'
    $env:GH_TOKEN='synthetic-token-no-network'
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value (@{repository=@{full_name=$global:otmFixture_stubRepo;id=1480648367;owner=@{id=235097729}}} | ConvertTo-Json -Depth 10)
    # ダウンロードの実関数だけを抽出。不正宛先はcurlに到達する前に拒否する。
    $tokens=$null;$parseErrors=$null
    $flowAst=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot '../scripts/release-flow.ps1'),[ref]$tokens,[ref]$parseErrors)
    if($parseErrors.Count){throw 'Flow parse failure.'}
    $downloadAst=$flowAst.Find({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq 'Download'},$true)
    if(!$downloadAst){throw 'Missing Download function.'}
    . ([scriptblock]::Create($downloadAst.Extent.Text))
    $target=Join-Path $fixture 'approved-artifact.zip'
    $apiBase="https://api.github.com/repos/$global:otmFixture_stubRepo"
    $beforeCalls=$global:otmFixture_state.downloadCalls
    Reject { Download ApprovedArtifact "http://api.github.com/repos/$global:otmFixture_stubRepo/actions/artifacts/600/zip" $target }
    Reject { Download ApprovedArtifact 'https://api.github.com/repos/other/repo/actions/artifacts/600/zip' $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/0/zip" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip?extra=1" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip`n" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip" (Join-Path $fixture 'unexpected.zip') }
    Reject { Download ReleaseAsset "$apiBase/actions/artifacts/600/zip" (Join-Path $fixture 'manual.pdf') }
    Reject { Download Pages "$apiBase/releases/assets/201" (Join-Path $fixture 'pages-index.html') }
    $env:GH_TOKEN=''
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip" $target }
    $env:GH_TOKEN='synthetic-token-no-network'
    if($global:otmFixture_state.downloadCalls -ne $beforeCalls){throw 'Invalid download reached curl.'}
    Write-Output 'DETAIL download purpose, URL, file and authentication rejection before curl'
    $entry=Join-Path $PSScriptRoot '../scripts/release.ps1'
    function Execute([string]$Stage,[string]$Mode,[long]$Id=0,[string]$Created='',[string]$Evidence=''){
        $env:GH_TOKEN=if($Stage -cne 'Entry' -and $Mode -cin @('Prepare','VerifyDraft')){'fixture-draft-write'}else{'fixture-read'}
        $env:GITHUB_OUTPUT=Join-Path $fixture ([guid]::NewGuid().ToString('N')+'.out')
        if(!$Evidence){$Evidence=Join-Path $fixture ([guid]::NewGuid().ToString('N')+'-evidence')}
        $inputSha=if($env:GITHUB_EVENT_NAME -ceq 'release'){''}else{$global:otmFixture_sha}
        & $entry -AssetContract TwoFiles -Stage $Stage -Mode $Mode -Commit $inputSha -ReleaseId $Id -CreatedSnapshot $Created -RepoDir $global:otmFixture_localRepo -EvidenceDir $Evidence | Out-Null
        Get-Content -LiteralPath $env:GITHUB_OUTPUT
    }
    Reject { & $entry -Mode Prepare -Version '2.0.2' }
    Reject { & $entry -AssetContract TwoFiles -Mode Prepare -Stage Entry -ExpectedZipSha256 ('a'*64) }
    foreach($k in @('GITHUB_REPOSITORY_ID','GITHUB_REPOSITORY_OWNER_ID','GITHUB_SERVER_URL','GITHUB_REPOSITORY')){
        $savedValue=[Environment]::GetEnvironmentVariable($k)
        [Environment]::SetEnvironmentVariable($k,'invalid')
        Reject { Execute Entry Prepare }
        Reject { Execute Create Prepare }
        [Environment]::SetEnvironmentVariable($k,$savedValue)
    }
    $savedEvent=Get-Content -LiteralPath $env:GITHUB_EVENT_PATH -Raw
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value '{}'
    Reject { Execute Entry Prepare }
    Reject { Execute Create Prepare }
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value $savedEvent
    $env:GITHUB_REF='refs/heads/other'
    Reject { Execute Entry Prepare }
    Reject { Execute Create Prepare }
    $env:GITHUB_REF='refs/heads/main'
    $global:otmFixture_state.comments=@()
    Reject { Execute Create Prepare }
    $global:otmFixture_state.comments=@($prepare)
    $global:otmFixture_state.failedRun=$true
    Reject { Execute Create Prepare }
    $global:otmFixture_state.failedRun=$false
    if($global:otmFixture_state.writes -ne 0 -or 'state=APPLICABLE' -cnotin @(Execute Entry Prepare)){throw 'Entry performed mutation or failed.'}
    $createdLine=@(Execute Create Prepare | Where-Object { $_.StartsWith('created=') })
    if($createdLine.Count -ne 1 -or $global:otmFixture_state.writes -ne 3){throw 'New draft mutation count mismatch.'}
    $created=$createdLine[0].Substring(8)
    # Entry succeeds even when drafts are hidden from its token; duplicate creation
    # must still be blocked before any POST by the write-capable Create stage.
    if('state=APPLICABLE' -cnotin @(Execute Entry Prepare)){throw 'Read entry attempted draft list.'}
    Reject { Execute Create Prepare }
    if('state=APPLICABLE' -cnotin @(Execute Entry VerifyDraft 42)){throw 'Draft recovery entry attempted privileged read.'}
    if($global:otmFixture_state.writes -ne 3){throw 'Duplicate create mutated.'}
    $evidence=Join-Path $fixture 'evidence'
    if('state=VERIFIED_DRAFT' -cnotin @(Execute Verify Prepare 0 $created $evidence)){throw 'Prepare verification failed.'}
    if('state=VERIFIED_DRAFT' -cnotin @(Execute Verify VerifyDraft 42)){throw 'Read-only draft verification failed.'}
    $lfBody=$global:otmFixture_state.release.body
    $crlfBody=$lfBody.Replace("`n","`r`n")
    if($crlfBody -ceq $lfBody){throw 'Fixture requires LF body.'}
    $global:otmFixture_state.release.body=$crlfBody
    Reject { Execute Verify Prepare 0 $created }
    Reject { Execute Verify VerifyDraft 42 }
    $global:otmFixture_state.release.body=$lfBody
    $global:otmFixture_state.badDownload=$true
    Reject { Execute Verify VerifyDraft 42 }
    $global:otmFixture_state.badDownload=$false
    if($global:otmFixture_state.writes -ne 3){throw 'Read-only stage mutated.'}
    Write-Output 'PASS CLI new draft only, legacy and unsafe input rejection, read-only draft verification'
    # Publish is simulated by changing only the in-memory fixture, never by the code.
    $global:otmFixture_state.release.draft=$false
    $global:otmFixture_state.release.immutable=$true
    $global:otmFixture_state.release.published_at=$now.AddMinutes(-2).ToString('o')
    $global:otmFixture_state.tag=$true
    Reject { Execute Verify VerifyPublished 42 }
    $manifest=Get-Content -LiteralPath (Join-Path $evidence 'manifest.json') -Raw | ConvertFrom-Json -AsHashtable
    $global:otmFixture_state.zip=Join-Path $fixture 'approved.zip'
    Compress-Archive -Path (Join-Path $evidence '*') -DestinationPath $global:otmFixture_state.zip
    $digest='sha256:'+(Get-FileHash -LiteralPath $global:otmFixture_state.zip -Algorithm SHA256).Hash.ToLowerInvariant()
    $expiry=$now.AddDays(1).ToString('o')
    $global:otmFixture_state.artifact=@{id=600;digest=$digest;workflow_run=@{id=500;head_sha=$global:otmFixture_sha};expired=$false;expires_at=$expiry}
    $audit=NewComment @{result='A';commit=$global:otmFixture_sha;releaseId=42;runId=500;runAttempt=1;artifactId=600;artifactDigest=$digest} 2 ($now.AddMinutes(-10)) 'OTM-RELEASE-AUDIT'
    $publish=$rec.Clone();$publish.type='PUBLISH_APPROVED';$publish.scope='publish';$publish.approvalTime=$now.AddMinutes(-6).ToString('o')
    $publish.releaseId=42;$publish.prepareCommentId=1;$publish.runId=500;$publish.runAttempt=1;$publish.artifactId=600;$publish.artifactDigest=$digest;$publish.artifactExpiresAt=$expiry;$publish.auditCommentId=2;$publish.manifest=$manifest
    $pc=NewComment $publish 3 ($now.AddMinutes(-5))
    $global:otmFixture_state.comments=@($prepare,$audit,$pc)
    $env:GITHUB_RUN_ID='501'
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42)){throw 'Manual published LF verification failed.'}
    $global:otmFixture_state.release.body=$crlfBody
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42)){throw 'Manual published CRLF verification failed.'}
    if($global:otmFixture_state.redirects -lt 2){throw 'Approved artifact redirect fixture not reached.'}
    function RejectPublished([string]$Expected=''){
        $captured=[System.Collections.Generic.List[string]]::new()
        $failed=$false
        try { Execute Verify VerifyPublished 42 *>&1 | ForEach-Object { $captured.Add([string]$_) } }
        catch { $failed=$true;$captured.Add([string]$_) }
        if(!$failed -or ($Expected -and ($captured -join "`n") -notmatch $Expected)){throw 'Expected published rejection was not observed.'}
        if(($captured -join "`n") -match 'synthetic-secret|synthetic-signature'){throw 'Download diagnostic leaked synthetic credentials.'}
        if((Test-Path -LiteralPath $env:GITHUB_OUTPUT) -and (Get-Content -LiteralPath $env:GITHUB_OUTPUT -Raw) -match 'VERIFIED_PUBLISHED'){throw 'Rejected published path emitted success.'}
        if($global:otmFixture_state.writes -ne 3){throw 'Rejected published path mutated.'}
    }
    foreach($status in @('415','410','302','204')){
        $global:otmFixture_state.downloadStatus=$status
        $global:otmFixture_state.downloadExit=if($status -cin @('415','410')){22}else{0}
        RejectPublished 'Download failed'
    }
    $global:otmFixture_state.downloadStatus='200';$global:otmFixture_state.downloadExit=22
    RejectPublished 'Download failed'
    $global:otmFixture_state.downloadExit=0
    $global:otmFixture_state.downloadException=$true
    RejectPublished 'Download invocation failed'
    $global:otmFixture_state.downloadException=$false
    $global:otmFixture_state.badZip=$true
    RejectPublished 'Artifact archive hash mismatch'
    $global:otmFixture_state.badZip=$false
    # 実ZIPのdigestが承認値に一致しても内部manifestが不一致なら停止する。
    $badEvidence=Join-Path $fixture 'bad-manifest'
    Copy-Item -LiteralPath $evidence -Destination $badEvidence -Recurse
    $wrongManifest=$manifest.Clone()
    $wrongManifest.bodyHash=('f'*64)
    $wrongManifest | ConvertTo-Json -Depth 40 | Set-Content -LiteralPath (Join-Path $badEvidence 'manifest.json')
    $goodZip=$global:otmFixture_state.zip
    $global:otmFixture_state.zip=Join-Path $fixture 'wrong-manifest.zip'
    Compress-Archive -Path (Join-Path $badEvidence '*') -DestinationPath $global:otmFixture_state.zip
    $wrongDigest='sha256:'+(Get-FileHash -LiteralPath $global:otmFixture_state.zip -Algorithm SHA256).Hash.ToLowerInvariant()
    $wrongPublish=$publish.Clone();$wrongPublish.artifactDigest=$wrongDigest
    $wrongAudit=NewComment @{result='A';commit=$global:otmFixture_sha;releaseId=42;runId=500;runAttempt=1;artifactId=600;artifactDigest=$wrongDigest} 2 ($now.AddMinutes(-10)) 'OTM-RELEASE-AUDIT'
    $global:otmFixture_state.comments=@($prepare,$wrongAudit,(NewComment $wrongPublish 3 ($now.AddMinutes(-5))))
    $global:otmFixture_state.artifact.digest=$wrongDigest
    RejectPublished 'Approved candidate manifest mismatch'
    $global:otmFixture_state.zip=$goodZip
    $global:otmFixture_state.comments=@($prepare,$audit,$pc)
    $global:otmFixture_state.artifact.digest=$digest
    $global:otmFixture_state.badDownload=$true
    RejectPublished 'Downloaded asset mismatch'
    $global:otmFixture_state.badDownload=$false
    $global:otmFixture_state.changeBody=$true
    RejectPublished 'Raw release body changed'
    $global:otmFixture_state.changeBody=$false
    $global:otmFixture_state.release.body=$crlfBody
    $global:otmFixture_state.release.immutable=$false
    Reject { Execute Verify VerifyPublished 42 }
    $global:otmFixture_state.release.immutable=$true
    $global:otmFixture_state.artifact.digest='sha256:'+('f'*64)
    Reject { Execute Verify VerifyPublished 42 }
    $global:otmFixture_state.artifact.digest=$digest
    $env:GITHUB_EVENT_NAME='release';$env:GITHUB_REF='refs/tags/v2.0.2'
    $event=@{action='published';repository=@{full_name=$global:otmFixture_stubRepo;id=1480648367;owner=@{id=235097729}};release=@{id=42;tag_name='v2.0.2';draft=$false;prerelease=$false}}
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value ($event | ConvertTo-Json -Depth 10)
    if('state=APPLICABLE' -cnotin @(Execute Entry VerifyPublished) -or 'state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished)){throw 'Automatic published verification failed.'}
    Reject { Execute Create Prepare }
    # 手動復旧は現在mainのcheckout/Pagesと元承認のGit/CI証跡を区別する。
    $env:GITHUB_EVENT_NAME='workflow_dispatch';$env:GITHUB_REF='refs/heads/main'
    Add-Content -LiteralPath (Join-Path $global:otmFixture_localRepo 'org-transition-maker.html') -Value '<!-- newer main fixture -->'
    Invoke-ReleaseGit $global:otmFixture_localRepo @('add','org-transition-maker.html') | Out-Null
    Invoke-ReleaseGit $global:otmFixture_localRepo @('commit','-qm','new main fixture') | Out-Null
    $newMain=(Invoke-ReleaseGit $global:otmFixture_localRepo @('rev-parse','HEAD') | Out-String).Trim()
    if($newMain -ceq $global:otmFixture_sha){throw 'Fixture main must differ.'}
    $global:otmFixture_state.remoteMain=$newMain
    $global:otmFixture_state.pagesRun='102'
    $newRun=$global:otmFixture_runs['101'].Clone()
    $newRun.id=102;$newRun.run_number=2;$newRun.head_sha=$newMain
    $global:otmFixture_runs['102']=$newRun
    $env:GITHUB_SHA=$newMain
    $recovery=Join-Path $fixture 'recovery-evidence'
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42 '' $recovery)){throw 'Different-main recovery failed.'}
    $proof=Get-Content -LiteralPath (Join-Path $recovery 'manifest.json') -Raw | ConvertFrom-Json -AsHashtable
    if($proof.commit -cne $global:otmFixture_sha -or $proof.bodyHash -cne $manifest.bodyHash -or $proof.verify.id -ne 100 -or
        $proof.pages.sha -cne $newMain -or $proof.pages.runId -ne 102 -or $proof.pages.htmlHash -ceq $manifest.pages.htmlHash){throw 'Original/current evidence was not separated.'}
    $saved=Get-Content -LiteralPath (Join-Path $recovery 'release.json') -Raw | ConvertFrom-Json -AsHashtable
    if($saved.body -cne $crlfBody){throw 'Raw published body was not preserved.'}
    $global:otmFixture_runs['101'].head_sha=$newMain
    RejectPublished 'Original approved push evidence mismatch'
    $global:otmFixture_runs['101'].head_sha=$global:otmFixture_sha
    $global:otmFixture_state.badPages=$true
    RejectPublished 'Pages content mismatch'
    $global:otmFixture_state.badPages=$false
    $global:otmFixture_state.pagesRedirect=$true
    RejectPublished 'Download failed or redirect forbidden'
    $global:otmFixture_state.pagesRedirect=$false
    $global:otmFixture_state.oldRedirect=$true
    RejectPublished 'Download redirect destination forbidden'
    $global:otmFixture_state.oldRedirect=$false
    $global:otmFixture_state.failedRun=$true
    RejectPublished
    $global:otmFixture_state.failedRun=$false
    $env:GITHUB_EVENT_NAME='release';$env:GITHUB_REF='refs/tags/v2.0.2'
    $env:GITHUB_SHA=$global:otmFixture_sha
    $event.release.prerelease=$true;$global:otmFixture_state.release.prerelease=$true
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value ($event | ConvertTo-Json -Depth 10)
    if('state=NOT_APPLICABLE' -cnotin @(Execute Entry VerifyPublished)){throw 'Excluded release incorrectly classified.'}
    if($global:otmFixture_state.writes -ne 3){throw 'Published read-only path mutated.'}
    Write-Output 'PASS CLI published event and manual verification, approved artifact, immutable and excluded release checks'
} catch {
    Write-Host $_.ScriptStackTrace
    throw
} finally {
    Remove-Variable -Scope Global -Name 'otmFixture_realGit','otmFixture_stubRepo','otmFixture_localRepo','otmFixture_sha','otmFixture_state','otmFixture_runs' -ErrorAction SilentlyContinue
    foreach($k in $envNames){[Environment]::SetEnvironmentVariable($k,$oldEnv[$k])}
    if(Test-Path -LiteralPath $fixture){Remove-Item -LiteralPath $fixture -Recurse -Force}
}
# Static workflow contract and PowerShell syntax, without dispatching a release workflow.
$root=Join-Path $PSScriptRoot '..'
foreach($file in @('scripts/release.ps1','scripts/release-contract.ps1','scripts/release-flow.ps1')){
    $tokens=$null;$errors=$null
    $null=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $root $file),[ref]$tokens,[ref]$errors)
    if($errors.Count){throw ($errors | Out-String)}
}
$wf=Get-Content -LiteralPath (Join-Path $root '.github/workflows/release.yml') -Raw
if([regex]::Matches($wf,'(?m)^\s+contents: write\s*$').Count -ne 1 -or
    $wf -cnotmatch '(?ms)^  draft:.*?permissions:\s+contents: write' -or
    $wf -cnotmatch '(?m)^  published:' -or
    $wf -cnotmatch '(?m)^  terminal:\r?\n    needs: \[entry, draft, published\]' -or
    $wf -cnotmatch '(?m)^  release:\r?\n    types: \[published\]' -or
    $wf -cnotmatch '(?m)^  workflow_dispatch:' -or
    $wf -cnotmatch '(?m)^    if: always\(\)' -or
    $wf -cnotmatch 'NOT_APPLICABLE' -or $wf -cnotmatch 'VERIFIED_PUBLISHED' -or
    $wf -cnotmatch 'cancel-in-progress: false' -or $wf -cnotmatch 'issues: read' -or
    (Test-Path -LiteralPath (Join-Path $root '.github/workflows/release-v201.yml'))){throw 'Release workflow contract mismatch.'}
foreach($match in [regex]::Matches($wf,'(?m)^\s+- (?:id: [^\r\n]+\r?\n\s+)?uses: ([^\r\n ]+)')){
    if($match.Groups[1].Value -cnotmatch '^[A-Za-z0-9_/-]+@[0-9a-f]{40}$'){throw 'Action is not SHA-pinned.'}
}
# Confirm the write permission cannot migrate to another job, and the Create
# step runs only for Prepare. The published branch has no write permissions.
$draftJob=[regex]::Match($wf,'(?ms)^  draft:\r?\n(.*?)(?=^  published:)').Groups[1].Value
$publishedJob=[regex]::Match($wf,'(?ms)^  published:\r?\n(.*?)(?=^  terminal:)').Groups[1].Value
$entryJob=[regex]::Match($wf,'(?ms)^  entry:\r?\n(.*?)(?=^  draft:)').Groups[1].Value
if(!$draftJob.Contains("github.event_name == 'workflow_dispatch'") -or !$draftJob.Contains("github.ref == 'refs/heads/main'") -or
    !$draftJob.Contains("needs.entry.outputs.mode == 'VerifyDraft'") -or
    $draftJob -cnotmatch "(?m)^      - id: create\r?\n        if: .*needs\.entry\.outputs\.mode == 'Prepare'" -or
    $draftJob -cnotmatch '(?m)^      - id: verify' -or
    !$publishedJob.Contains("needs.entry.outputs.mode == 'VerifyPublished'") -or
    $publishedJob -cmatch 'contents: write|Stage Create' -or $entryJob -cmatch 'contents: write|Stage Create'){throw 'Draft privilege boundary mismatch.'}
# Exercise the actual terminal run block with synthetic job outcomes.
# A child PowerShell isolates exit 0 in the explicit NOT_APPLICABLE branch.
$terminalBlock=[regex]::Match($wf,'(?ms)^  terminal:\r?\n.*?^        run: \|\r?\n(.*)\z').Groups[1].Value
if(!$terminalBlock.Trim()){throw 'Missing terminal block.'}
$terminalFile=Join-Path ([IO.Path]::GetTempPath()) ('otm-terminal-'+[guid]::NewGuid().ToString('N')+'.ps1')
$summaryFile=$terminalFile+'.summary'
$terminalVars=@('ENTRY_RESULT','ENTRY_STATE','MODE','DRAFT_RESULT','PUBLISHED_RESULT','DRAFT_STATE','PUBLISHED_STATE','DRAFT_RELEASE_ID','PUBLISHED_RELEASE_ID','DRAFT_ARTIFACT_ID','PUBLISHED_ARTIFACT_ID','DRAFT_ARTIFACT_DIGEST','PUBLISHED_ARTIFACT_DIGEST','GITHUB_STEP_SUMMARY')
$saved=@{}
foreach($key in $terminalVars){$saved[$key]=[Environment]::GetEnvironmentVariable($key)}
try {
    Set-Content -LiteralPath $terminalFile -Value ($terminalBlock -replace '(?m)^          ','')
    $env:GITHUB_STEP_SUMMARY=$summaryFile
    function Check-Terminal([hashtable]$Values,[string]$Expected,[bool]$Success){
        foreach($key in $terminalVars){if($key -cne 'GITHUB_STEP_SUMMARY'){[Environment]::SetEnvironmentVariable($key,$null)}}
        foreach($key in $Values.Keys){[Environment]::SetEnvironmentVariable($key,[string]$Values[$key])}
        if(Test-Path -LiteralPath $summaryFile){Remove-Item -LiteralPath $summaryFile -Force}
        # Capture a failed child as a result even when native command error
        # integration is enabled in the outer PowerShell.
        $PSNativeCommandUseErrorActionPreference=$false
        $output=& pwsh -NoProfile -NonInteractive -File $terminalFile 2>&1
        $code=$LASTEXITCODE
        if(($code -eq 0) -ne $Success -or !(Test-Path -LiteralPath $summaryFile) -or
            !((Get-Content -LiteralPath $summaryFile -Raw).StartsWith($Expected))){throw "Unexpected terminal result: $Expected / exit $code / $output"}
    }
    $draftOK=@{ENTRY_RESULT='success';ENTRY_STATE='APPLICABLE';MODE='Prepare';DRAFT_RESULT='success';PUBLISHED_RESULT='skipped';DRAFT_STATE='VERIFIED_DRAFT';DRAFT_RELEASE_ID='42';DRAFT_ARTIFACT_ID='600';DRAFT_ARTIFACT_DIGEST=('a'*64)}
    Check-Terminal $draftOK 'VERIFIED_DRAFT' $true
    $recovery=$draftOK.Clone();$recovery.MODE='VerifyDraft'
    Check-Terminal $recovery 'VERIFIED_DRAFT' $true
    $publishedOK=@{ENTRY_RESULT='success';ENTRY_STATE='APPLICABLE';MODE='VerifyPublished';DRAFT_RESULT='skipped';PUBLISHED_RESULT='success';PUBLISHED_STATE='VERIFIED_PUBLISHED';PUBLISHED_RELEASE_ID='42';PUBLISHED_ARTIFACT_ID='601';PUBLISHED_ARTIFACT_DIGEST=('b'*64)}
    Check-Terminal $publishedOK 'VERIFIED_PUBLISHED' $true
    Check-Terminal @{ENTRY_RESULT='success';ENTRY_STATE='NOT_APPLICABLE';DRAFT_RESULT='skipped';PUBLISHED_RESULT='skipped'} 'NOT_APPLICABLE' $true
    foreach($status in @('failure','cancelled','skipped','')){
        $bad=$draftOK.Clone();$bad.DRAFT_RESULT=$status
        Check-Terminal $bad 'FAIL:' $false
    }
    $bad=$draftOK.Clone();$bad.DRAFT_ARTIFACT_ID=''
    Check-Terminal $bad 'FAIL:' $false
    $bad=$publishedOK.Clone();$bad.DRAFT_RESULT='success'
    Check-Terminal $bad 'FAIL:' $false
    $bad=$publishedOK.Clone();$bad.PUBLISHED_STATE='VERIFIED_DRAFT'
    Check-Terminal $bad 'FAIL:' $false
    # Finish with a real successful child so the expected nonzero exit codes
    # from negative cases cannot leak into the enclosing CI step.
    Check-Terminal $draftOK 'VERIFIED_DRAFT' $true
} finally {
    foreach($key in $terminalVars){[Environment]::SetEnvironmentVariable($key,$saved[$key])}
    foreach($file in @($terminalFile,$summaryFile)){if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file -Force}}
}
Write-Output 'PASS release workflow trigger, permissions, legacy retirement and terminal contract'
 { @{number=999};break }
            '^issues/155
            '^issues/999/comments\?' { ,(,@($global:otmFixture_state.comments));break }
            '^releases\?' { if($global:otmFixture_state.release){,(,@($global:otmFixture_state.release))}else{,(,@())};break }
            '^releases/42$' { if(!$global:otmFixture_state.release){throw 'Missing fixture release.'};$global:otmFixture_state.release;break }
            '^releases/42/assets\?' { ,(,@($global:otmFixture_state.release.assets));break }
            '^git/matching-refs/tags/v2\.0\.2$' { if($global:otmFixture_state.tag){,@(@{ref='refs/tags/v2.0.2';object=@{type='commit';sha=$global:otmFixture_sha}})}else{,@()};break }
            '^actions/workflows/(verify|pages)\.yml/runs\?' {
                $id=if($Matches[1] -ceq 'verify'){'100'}else{$global:otmFixture_state.pagesRun}
                $run=$global:otmFixture_runs[$id].Clone()
                if($global:otmFixture_state.failedRun){$run.conclusion='failure'}
                ,@(@{workflow_runs=@($run)})
                break
            }
            '^actions/runs/([0-9]+)(/attempts/1)?$' { $global:otmFixture_runs[$Matches[1]];break }
            '^actions/artifacts/600$' { $global:otmFixture_state.artifact;break }
            default { throw "Unexpected fixture API route: $path" }
        }
        ConvertTo-Json -InputObject $data -Depth 50 -Compress
    }
    function curl {
        $global:LASTEXITCODE=0
        $url=[string]$args[-1]
        if($args -contains '--request'){
            if($env:GH_TOKEN -cne 'fixture-draft-write'){throw 'Read token cannot upload.'}
            if($args[[Array]::IndexOf($args,'--request')+1] -cne 'POST' -or $url -cnotmatch '^https://uploads\.github\.com/repos/rma-mylab/org-transition-maker/releases/42/assets\?name=(org-transition-maker\.html|manual\.pdf)$' -or !$global:otmFixture_state.release.draft){throw 'Forbidden fixture upload.'}
            $name=$Matches[1]
            if($global:otmFixture_state.bytes.ContainsKey($name)){throw 'Duplicate fixture upload.'}
            $file=$args[[Array]::IndexOf($args,'--data-binary')+1].Substring(1)
            $bytes=[IO.File]::ReadAllBytes($file)
            $asset=@{id=(201+$global:otmFixture_state.bytes.Count);name=$name;state='uploaded';size=$bytes.Length;digest=('sha256:'+[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant())}
            $global:otmFixture_state.bytes[$name]=$bytes
            $global:otmFixture_state.release.assets+=@($asset)
            $global:otmFixture_state.writes++
            return (ConvertTo-Json -InputObject $asset -Compress)
        }
        $global:otmFixture_state.downloadCalls++
        $headers=@(for($i=0;$i -lt $args.Count;$i++){if($args[$i] -ceq '--header'){$args[$i+1]}})
        if($args[0] -cne '--disable' -or $args -ccontains '--location' -or $args -ccontains '--location-trusted' -or
            $args[[Array]::IndexOf($args,'--proto')+1] -cne '=https' -or
            $args[[Array]::IndexOf($args,'--proto-redir')+1] -cne '=https' -or
            $args[[Array]::IndexOf($args,'--write-out')+1] -cne '%{http_code}|%{url_effective}|%{redirect_url}') { throw 'Unsafe download arguments.' }
        $expectedAccept=if($url -cmatch '/actions/artifacts/[1-9][0-9]*/zip$'){'application/vnd.github+json'}elseif($url -cmatch '/releases/assets/[1-9][0-9]*$'){'application/octet-stream'}else{$null}
        if($expectedAccept) {
            if($headers.Count -ne 2 -or $headers -cnotcontains "Accept: $expectedAccept" -or $headers -cnotcontains "Authorization: Bearer $env:GH_TOKEN"){throw 'Incorrect download authentication or Accept.'}
        }elseif($headers.Count -ne 0){throw 'Unexpected public download authentication.'}
        $out=$args[[Array]::IndexOf($args,'--output')+1]
        if($url -cmatch '^https://rma-mylab\.github\.io/org-transition-maker/(org-transition-maker\.html)?$'){
            if($global:otmFixture_state.pagesRedirect){return "302|$url|https://example.invalid/pages"}
            if($global:otmFixture_state.badPages){[IO.File]::WriteAllText($out,'bad pages')}else{[IO.File]::Copy((Join-Path $global:otmFixture_localRepo 'org-transition-maker.html'),$out)}
        }elseif($url -cmatch '^https://api\.github\.com/repos/rma-mylab/org-transition-maker/releases/assets/([0-9]+)$'){
            $id=[long]$Matches[1]
            $a=@($global:otmFixture_state.release.assets | Where-Object {$_.id -eq $id})
            if($a.Count -ne 1){throw 'Missing fixture asset.'}
            if($global:otmFixture_state.badDownload){[IO.File]::WriteAllText($out,'bad')}else{[IO.File]::WriteAllBytes($out,$global:otmFixture_state.bytes[$a[0].name])}
        }elseif($url -ceq "https://api.github.com/repos/$global:otmFixture_stubRepo/actions/artifacts/600/zip"){
            if($global:otmFixture_state.downloadException){throw 'synthetic-secret https://example.invalid/?sig=synthetic-signature'}
            if($global:otmFixture_state.downloadStatus -cne '200' -or $global:otmFixture_state.downloadExit -ne 0){

                if($global:otmFixture_state.downloadStatus -ceq '415'){
                    # ネットワークなしの実native stderr/exit経路。
                    $child=(Get-Command pwsh -CommandType Application | Select-Object -First 1).Source
                    & $child -NoProfile -Command '[Console]::Error.WriteLine("synthetic-secret https://example.invalid/?sig=synthetic-signature"); [Console]::Write("415|https://api.github.com/repos/rma-mylab/org-transition-maker/actions/artifacts/600/zip|"); exit 22'
                    $global:LASTEXITCODE=$LASTEXITCODE
                    return
                }
                Write-Error 'synthetic-secret https://example.invalid/?sig=synthetic-signature' -ErrorAction Continue
                $global:LASTEXITCODE=$global:otmFixture_state.downloadExit
                return "$($global:otmFixture_state.downloadStatus)|$url|"
            }
            # Explicit redirect is inspected before the next request.
            $global:otmFixture_state.redirects++
            if($global:otmFixture_state.oldRedirect){return "302|$url|https://api.github.com/repos/rmatsuoka-jpn/org-transition-maker/actions/artifacts/600/zip"}
            return "302|$url|https://storage.example.invalid/fixture.zip?sig=synthetic"
        }elseif($url -ceq 'https://storage.example.invalid/fixture.zip?sig=synthetic'){
            if($global:otmFixture_state.badZip){[IO.File]::WriteAllText($out,'corrupt archive')}else{[IO.File]::Copy($global:otmFixture_state.zip,$out)}
        }else{throw 'Unexpected fixture download.'}
        if($global:otmFixture_state.changeBody -and $url -cmatch '/releases/assets/[1-9][0-9]*$'){
            $global:otmFixture_state.release.body=$global:otmFixture_state.release.body.Replace("`r`n","`n")
        }
        return "200|$url|"
    }
    $env:GITHUB_REPOSITORY_ID='1480648367'
    $env:GITHUB_REPOSITORY_OWNER_ID='235097729'
    $env:GITHUB_SERVER_URL='https://github.com'
    $env:GITHUB_REPOSITORY=$global:otmFixture_stubRepo
    $env:GITHUB_EVENT_NAME='workflow_dispatch'
    $env:GITHUB_EVENT_PATH=Join-Path $fixture 'event.json'
    $env:GITHUB_REF='refs/heads/main'
    $env:GITHUB_SHA=$global:otmFixture_sha
    $env:GITHUB_RUN_ID='500'
    $env:GITHUB_RUN_ATTEMPT='1'
    $env:GH_TOKEN='synthetic-token-no-network'
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value (@{repository=@{full_name=$global:otmFixture_stubRepo;id=1480648367;owner=@{id=235097729}}} | ConvertTo-Json -Depth 10)
    # ダウンロードの実関数だけを抽出。不正宛先はcurlに到達する前に拒否する。
    $tokens=$null;$parseErrors=$null
    $flowAst=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot '../scripts/release-flow.ps1'),[ref]$tokens,[ref]$parseErrors)
    if($parseErrors.Count){throw 'Flow parse failure.'}
    $downloadAst=$flowAst.Find({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq 'Download'},$true)
    if(!$downloadAst){throw 'Missing Download function.'}
    . ([scriptblock]::Create($downloadAst.Extent.Text))
    $target=Join-Path $fixture 'approved-artifact.zip'
    $apiBase="https://api.github.com/repos/$global:otmFixture_stubRepo"
    $beforeCalls=$global:otmFixture_state.downloadCalls
    Reject { Download ApprovedArtifact "http://api.github.com/repos/$global:otmFixture_stubRepo/actions/artifacts/600/zip" $target }
    Reject { Download ApprovedArtifact 'https://api.github.com/repos/other/repo/actions/artifacts/600/zip' $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/0/zip" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip?extra=1" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip`n" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip" (Join-Path $fixture 'unexpected.zip') }
    Reject { Download ReleaseAsset "$apiBase/actions/artifacts/600/zip" (Join-Path $fixture 'manual.pdf') }
    Reject { Download Pages "$apiBase/releases/assets/201" (Join-Path $fixture 'pages-index.html') }
    $env:GH_TOKEN=''
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip" $target }
    $env:GH_TOKEN='synthetic-token-no-network'
    if($global:otmFixture_state.downloadCalls -ne $beforeCalls){throw 'Invalid download reached curl.'}
    Write-Output 'DETAIL download purpose, URL, file and authentication rejection before curl'
    $entry=Join-Path $PSScriptRoot '../scripts/release.ps1'
    function Execute([string]$Stage,[string]$Mode,[long]$Id=0,[string]$Created='',[string]$Evidence=''){
        $env:GH_TOKEN=if($Stage -cne 'Entry' -and $Mode -cin @('Prepare','VerifyDraft')){'fixture-draft-write'}else{'fixture-read'}
        $env:GITHUB_OUTPUT=Join-Path $fixture ([guid]::NewGuid().ToString('N')+'.out')
        if(!$Evidence){$Evidence=Join-Path $fixture ([guid]::NewGuid().ToString('N')+'-evidence')}
        $inputSha=if($env:GITHUB_EVENT_NAME -ceq 'release'){''}else{$global:otmFixture_sha}
        & $entry -AssetContract TwoFiles -Stage $Stage -Mode $Mode -Commit $inputSha -ReleaseId $Id -CreatedSnapshot $Created -RepoDir $global:otmFixture_localRepo -EvidenceDir $Evidence | Out-Null
        Get-Content -LiteralPath $env:GITHUB_OUTPUT
    }
    Reject { & $entry -Mode Prepare -Version '2.0.2' }
    Reject { & $entry -AssetContract TwoFiles -Mode Prepare -Stage Entry -ExpectedZipSha256 ('a'*64) }
    foreach($k in @('GITHUB_REPOSITORY_ID','GITHUB_REPOSITORY_OWNER_ID','GITHUB_SERVER_URL','GITHUB_REPOSITORY')){
        $savedValue=[Environment]::GetEnvironmentVariable($k)
        [Environment]::SetEnvironmentVariable($k,'invalid')
        Reject { Execute Entry Prepare }
        Reject { Execute Create Prepare }
        [Environment]::SetEnvironmentVariable($k,$savedValue)
    }
    $savedEvent=Get-Content -LiteralPath $env:GITHUB_EVENT_PATH -Raw
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value '{}'
    Reject { Execute Entry Prepare }
    Reject { Execute Create Prepare }
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value $savedEvent
    $env:GITHUB_REF='refs/heads/other'
    Reject { Execute Entry Prepare }
    Reject { Execute Create Prepare }
    $env:GITHUB_REF='refs/heads/main'
    $global:otmFixture_state.comments=@()
    Reject { Execute Create Prepare }
    $global:otmFixture_state.comments=@($prepare)
    $global:otmFixture_state.failedRun=$true
    Reject { Execute Create Prepare }
    $global:otmFixture_state.failedRun=$false
    if($global:otmFixture_state.writes -ne 0 -or 'state=APPLICABLE' -cnotin @(Execute Entry Prepare)){throw 'Entry performed mutation or failed.'}
    $createdLine=@(Execute Create Prepare | Where-Object { $_.StartsWith('created=') })
    if($createdLine.Count -ne 1 -or $global:otmFixture_state.writes -ne 3){throw 'New draft mutation count mismatch.'}
    $created=$createdLine[0].Substring(8)
    # Entry succeeds even when drafts are hidden from its token; duplicate creation
    # must still be blocked before any POST by the write-capable Create stage.
    if('state=APPLICABLE' -cnotin @(Execute Entry Prepare)){throw 'Read entry attempted draft list.'}
    Reject { Execute Create Prepare }
    if('state=APPLICABLE' -cnotin @(Execute Entry VerifyDraft 42)){throw 'Draft recovery entry attempted privileged read.'}
    if($global:otmFixture_state.writes -ne 3){throw 'Duplicate create mutated.'}
    $evidence=Join-Path $fixture 'evidence'
    if('state=VERIFIED_DRAFT' -cnotin @(Execute Verify Prepare 0 $created $evidence)){throw 'Prepare verification failed.'}
    if('state=VERIFIED_DRAFT' -cnotin @(Execute Verify VerifyDraft 42)){throw 'Read-only draft verification failed.'}
    $lfBody=$global:otmFixture_state.release.body
    $crlfBody=$lfBody.Replace("`n","`r`n")
    if($crlfBody -ceq $lfBody){throw 'Fixture requires LF body.'}
    $global:otmFixture_state.release.body=$crlfBody
    Reject { Execute Verify Prepare 0 $created }
    Reject { Execute Verify VerifyDraft 42 }
    $global:otmFixture_state.release.body=$lfBody
    $global:otmFixture_state.badDownload=$true
    Reject { Execute Verify VerifyDraft 42 }
    $global:otmFixture_state.badDownload=$false
    if($global:otmFixture_state.writes -ne 3){throw 'Read-only stage mutated.'}
    Write-Output 'PASS CLI new draft only, legacy and unsafe input rejection, read-only draft verification'
    # Publish is simulated by changing only the in-memory fixture, never by the code.
    $global:otmFixture_state.release.draft=$false
    $global:otmFixture_state.release.immutable=$true
    $global:otmFixture_state.release.published_at=$now.AddMinutes(-2).ToString('o')
    $global:otmFixture_state.tag=$true
    Reject { Execute Verify VerifyPublished 42 }
    $manifest=Get-Content -LiteralPath (Join-Path $evidence 'manifest.json') -Raw | ConvertFrom-Json -AsHashtable
    $global:otmFixture_state.zip=Join-Path $fixture 'approved.zip'
    Compress-Archive -Path (Join-Path $evidence '*') -DestinationPath $global:otmFixture_state.zip
    $digest='sha256:'+(Get-FileHash -LiteralPath $global:otmFixture_state.zip -Algorithm SHA256).Hash.ToLowerInvariant()
    $expiry=$now.AddDays(1).ToString('o')
    $global:otmFixture_state.artifact=@{id=600;digest=$digest;workflow_run=@{id=500;head_sha=$global:otmFixture_sha};expired=$false;expires_at=$expiry}
    $audit=NewComment @{result='A';commit=$global:otmFixture_sha;releaseId=42;runId=500;runAttempt=1;artifactId=600;artifactDigest=$digest} 2 ($now.AddMinutes(-10)) 'OTM-RELEASE-AUDIT'
    $publish=$rec.Clone();$publish.type='PUBLISH_APPROVED';$publish.scope='publish';$publish.approvalTime=$now.AddMinutes(-6).ToString('o')
    $publish.releaseId=42;$publish.prepareCommentId=1;$publish.runId=500;$publish.runAttempt=1;$publish.artifactId=600;$publish.artifactDigest=$digest;$publish.artifactExpiresAt=$expiry;$publish.auditCommentId=2;$publish.manifest=$manifest
    $pc=NewComment $publish 3 ($now.AddMinutes(-5))
    $global:otmFixture_state.comments=@($prepare,$audit,$pc)
    $env:GITHUB_RUN_ID='501'
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42)){throw 'Manual published LF verification failed.'}
    $global:otmFixture_state.release.body=$crlfBody
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42)){throw 'Manual published CRLF verification failed.'}
    if($global:otmFixture_state.redirects -lt 2){throw 'Approved artifact redirect fixture not reached.'}
    function RejectPublished([string]$Expected=''){
        $captured=[System.Collections.Generic.List[string]]::new()
        $failed=$false
        try { Execute Verify VerifyPublished 42 *>&1 | ForEach-Object { $captured.Add([string]$_) } }
        catch { $failed=$true;$captured.Add([string]$_) }
        if(!$failed -or ($Expected -and ($captured -join "`n") -notmatch $Expected)){throw 'Expected published rejection was not observed.'}
        if(($captured -join "`n") -match 'synthetic-secret|synthetic-signature'){throw 'Download diagnostic leaked synthetic credentials.'}
        if((Test-Path -LiteralPath $env:GITHUB_OUTPUT) -and (Get-Content -LiteralPath $env:GITHUB_OUTPUT -Raw) -match 'VERIFIED_PUBLISHED'){throw 'Rejected published path emitted success.'}
        if($global:otmFixture_state.writes -ne 3){throw 'Rejected published path mutated.'}
    }
    foreach($status in @('415','410','302','204')){
        $global:otmFixture_state.downloadStatus=$status
        $global:otmFixture_state.downloadExit=if($status -cin @('415','410')){22}else{0}
        RejectPublished 'Download failed'
    }
    $global:otmFixture_state.downloadStatus='200';$global:otmFixture_state.downloadExit=22
    RejectPublished 'Download failed'
    $global:otmFixture_state.downloadExit=0
    $global:otmFixture_state.downloadException=$true
    RejectPublished 'Download invocation failed'
    $global:otmFixture_state.downloadException=$false
    $global:otmFixture_state.badZip=$true
    RejectPublished 'Artifact archive hash mismatch'
    $global:otmFixture_state.badZip=$false
    # 実ZIPのdigestが承認値に一致しても内部manifestが不一致なら停止する。
    $badEvidence=Join-Path $fixture 'bad-manifest'
    Copy-Item -LiteralPath $evidence -Destination $badEvidence -Recurse
    $wrongManifest=$manifest.Clone()
    $wrongManifest.bodyHash=('f'*64)
    $wrongManifest | ConvertTo-Json -Depth 40 | Set-Content -LiteralPath (Join-Path $badEvidence 'manifest.json')
    $goodZip=$global:otmFixture_state.zip
    $global:otmFixture_state.zip=Join-Path $fixture 'wrong-manifest.zip'
    Compress-Archive -Path (Join-Path $badEvidence '*') -DestinationPath $global:otmFixture_state.zip
    $wrongDigest='sha256:'+(Get-FileHash -LiteralPath $global:otmFixture_state.zip -Algorithm SHA256).Hash.ToLowerInvariant()
    $wrongPublish=$publish.Clone();$wrongPublish.artifactDigest=$wrongDigest
    $wrongAudit=NewComment @{result='A';commit=$global:otmFixture_sha;releaseId=42;runId=500;runAttempt=1;artifactId=600;artifactDigest=$wrongDigest} 2 ($now.AddMinutes(-10)) 'OTM-RELEASE-AUDIT'
    $global:otmFixture_state.comments=@($prepare,$wrongAudit,(NewComment $wrongPublish 3 ($now.AddMinutes(-5))))
    $global:otmFixture_state.artifact.digest=$wrongDigest
    RejectPublished 'Approved candidate manifest mismatch'
    $global:otmFixture_state.zip=$goodZip
    $global:otmFixture_state.comments=@($prepare,$audit,$pc)
    $global:otmFixture_state.artifact.digest=$digest
    $global:otmFixture_state.badDownload=$true
    RejectPublished 'Downloaded asset mismatch'
    $global:otmFixture_state.badDownload=$false
    $global:otmFixture_state.changeBody=$true
    RejectPublished 'Raw release body changed'
    $global:otmFixture_state.changeBody=$false
    $global:otmFixture_state.release.body=$crlfBody
    $global:otmFixture_state.release.immutable=$false
    Reject { Execute Verify VerifyPublished 42 }
    $global:otmFixture_state.release.immutable=$true
    $global:otmFixture_state.artifact.digest='sha256:'+('f'*64)
    Reject { Execute Verify VerifyPublished 42 }
    $global:otmFixture_state.artifact.digest=$digest
    $env:GITHUB_EVENT_NAME='release';$env:GITHUB_REF='refs/tags/v2.0.2'
    $event=@{action='published';repository=@{full_name=$global:otmFixture_stubRepo;id=1480648367;owner=@{id=235097729}};release=@{id=42;tag_name='v2.0.2';draft=$false;prerelease=$false}}
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value ($event | ConvertTo-Json -Depth 10)
    if('state=APPLICABLE' -cnotin @(Execute Entry VerifyPublished) -or 'state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished)){throw 'Automatic published verification failed.'}
    Reject { Execute Create Prepare }
    # 手動復旧は現在mainのcheckout/Pagesと元承認のGit/CI証跡を区別する。
    $env:GITHUB_EVENT_NAME='workflow_dispatch';$env:GITHUB_REF='refs/heads/main'
    Add-Content -LiteralPath (Join-Path $global:otmFixture_localRepo 'org-transition-maker.html') -Value '<!-- newer main fixture -->'
    Invoke-ReleaseGit $global:otmFixture_localRepo @('add','org-transition-maker.html') | Out-Null
    Invoke-ReleaseGit $global:otmFixture_localRepo @('commit','-qm','new main fixture') | Out-Null
    $newMain=(Invoke-ReleaseGit $global:otmFixture_localRepo @('rev-parse','HEAD') | Out-String).Trim()
    if($newMain -ceq $global:otmFixture_sha){throw 'Fixture main must differ.'}
    $global:otmFixture_state.remoteMain=$newMain
    $global:otmFixture_state.pagesRun='102'
    $newRun=$global:otmFixture_runs['101'].Clone()
    $newRun.id=102;$newRun.run_number=2;$newRun.head_sha=$newMain
    $global:otmFixture_runs['102']=$newRun
    $env:GITHUB_SHA=$newMain
    $recovery=Join-Path $fixture 'recovery-evidence'
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42 '' $recovery)){throw 'Different-main recovery failed.'}
    $proof=Get-Content -LiteralPath (Join-Path $recovery 'manifest.json') -Raw | ConvertFrom-Json -AsHashtable
    if($proof.commit -cne $global:otmFixture_sha -or $proof.bodyHash -cne $manifest.bodyHash -or $proof.verify.id -ne 100 -or
        $proof.pages.sha -cne $newMain -or $proof.pages.runId -ne 102 -or $proof.pages.htmlHash -ceq $manifest.pages.htmlHash){throw 'Original/current evidence was not separated.'}
    $saved=Get-Content -LiteralPath (Join-Path $recovery 'release.json') -Raw | ConvertFrom-Json -AsHashtable
    if($saved.body -cne $crlfBody){throw 'Raw published body was not preserved.'}
    $global:otmFixture_runs['101'].head_sha=$newMain
    RejectPublished 'Original approved push evidence mismatch'
    $global:otmFixture_runs['101'].head_sha=$global:otmFixture_sha
    $global:otmFixture_state.badPages=$true
    RejectPublished 'Pages content mismatch'
    $global:otmFixture_state.badPages=$false
    $global:otmFixture_state.pagesRedirect=$true
    RejectPublished 'Download failed or redirect forbidden'
    $global:otmFixture_state.pagesRedirect=$false
    $global:otmFixture_state.oldRedirect=$true
    RejectPublished 'Download redirect destination forbidden'
    $global:otmFixture_state.oldRedirect=$false
    $global:otmFixture_state.failedRun=$true
    RejectPublished
    $global:otmFixture_state.failedRun=$false
    $env:GITHUB_EVENT_NAME='release';$env:GITHUB_REF='refs/tags/v2.0.2'
    $env:GITHUB_SHA=$global:otmFixture_sha
    $event.release.prerelease=$true;$global:otmFixture_state.release.prerelease=$true
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value ($event | ConvertTo-Json -Depth 10)
    if('state=NOT_APPLICABLE' -cnotin @(Execute Entry VerifyPublished)){throw 'Excluded release incorrectly classified.'}
    if($global:otmFixture_state.writes -ne 3){throw 'Published read-only path mutated.'}
    Write-Output 'PASS CLI published event and manual verification, approved artifact, immutable and excluded release checks'
} catch {
    Write-Host $_.ScriptStackTrace
    throw
} finally {
    Remove-Variable -Scope Global -Name 'otmFixture_realGit','otmFixture_stubRepo','otmFixture_localRepo','otmFixture_sha','otmFixture_state','otmFixture_runs' -ErrorAction SilentlyContinue
    foreach($k in $envNames){[Environment]::SetEnvironmentVariable($k,$oldEnv[$k])}
    if(Test-Path -LiteralPath $fixture){Remove-Item -LiteralPath $fixture -Recurse -Force}
}
# Static workflow contract and PowerShell syntax, without dispatching a release workflow.
$root=Join-Path $PSScriptRoot '..'
foreach($file in @('scripts/release.ps1','scripts/release-contract.ps1','scripts/release-flow.ps1')){
    $tokens=$null;$errors=$null
    $null=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $root $file),[ref]$tokens,[ref]$errors)
    if($errors.Count){throw ($errors | Out-String)}
}
$wf=Get-Content -LiteralPath (Join-Path $root '.github/workflows/release.yml') -Raw
if([regex]::Matches($wf,'(?m)^\s+contents: write\s*$').Count -ne 1 -or
    $wf -cnotmatch '(?ms)^  draft:.*?permissions:\s+contents: write' -or
    $wf -cnotmatch '(?m)^  published:' -or
    $wf -cnotmatch '(?m)^  terminal:\r?\n    needs: \[entry, draft, published\]' -or
    $wf -cnotmatch '(?m)^  release:\r?\n    types: \[published\]' -or
    $wf -cnotmatch '(?m)^  workflow_dispatch:' -or
    $wf -cnotmatch '(?m)^    if: always\(\)' -or
    $wf -cnotmatch 'NOT_APPLICABLE' -or $wf -cnotmatch 'VERIFIED_PUBLISHED' -or
    $wf -cnotmatch 'cancel-in-progress: false' -or $wf -cnotmatch 'issues: read' -or
    (Test-Path -LiteralPath (Join-Path $root '.github/workflows/release-v201.yml'))){throw 'Release workflow contract mismatch.'}
foreach($match in [regex]::Matches($wf,'(?m)^\s+- (?:id: [^\r\n]+\r?\n\s+)?uses: ([^\r\n ]+)')){
    if($match.Groups[1].Value -cnotmatch '^[A-Za-z0-9_/-]+@[0-9a-f]{40}$'){throw 'Action is not SHA-pinned.'}
}
# Confirm the write permission cannot migrate to another job, and the Create
# step runs only for Prepare. The published branch has no write permissions.
$draftJob=[regex]::Match($wf,'(?ms)^  draft:\r?\n(.*?)(?=^  published:)').Groups[1].Value
$publishedJob=[regex]::Match($wf,'(?ms)^  published:\r?\n(.*?)(?=^  terminal:)').Groups[1].Value
$entryJob=[regex]::Match($wf,'(?ms)^  entry:\r?\n(.*?)(?=^  draft:)').Groups[1].Value
if(!$draftJob.Contains("github.event_name == 'workflow_dispatch'") -or !$draftJob.Contains("github.ref == 'refs/heads/main'") -or
    !$draftJob.Contains("needs.entry.outputs.mode == 'VerifyDraft'") -or
    $draftJob -cnotmatch "(?m)^      - id: create\r?\n        if: .*needs\.entry\.outputs\.mode == 'Prepare'" -or
    $draftJob -cnotmatch '(?m)^      - id: verify' -or
    !$publishedJob.Contains("needs.entry.outputs.mode == 'VerifyPublished'") -or
    $publishedJob -cmatch 'contents: write|Stage Create' -or $entryJob -cmatch 'contents: write|Stage Create'){throw 'Draft privilege boundary mismatch.'}
# Exercise the actual terminal run block with synthetic job outcomes.
# A child PowerShell isolates exit 0 in the explicit NOT_APPLICABLE branch.
$terminalBlock=[regex]::Match($wf,'(?ms)^  terminal:\r?\n.*?^        run: \|\r?\n(.*)\z').Groups[1].Value
if(!$terminalBlock.Trim()){throw 'Missing terminal block.'}
$terminalFile=Join-Path ([IO.Path]::GetTempPath()) ('otm-terminal-'+[guid]::NewGuid().ToString('N')+'.ps1')
$summaryFile=$terminalFile+'.summary'
$terminalVars=@('ENTRY_RESULT','ENTRY_STATE','MODE','DRAFT_RESULT','PUBLISHED_RESULT','DRAFT_STATE','PUBLISHED_STATE','DRAFT_RELEASE_ID','PUBLISHED_RELEASE_ID','DRAFT_ARTIFACT_ID','PUBLISHED_ARTIFACT_ID','DRAFT_ARTIFACT_DIGEST','PUBLISHED_ARTIFACT_DIGEST','GITHUB_STEP_SUMMARY')
$saved=@{}
foreach($key in $terminalVars){$saved[$key]=[Environment]::GetEnvironmentVariable($key)}
try {
    Set-Content -LiteralPath $terminalFile -Value ($terminalBlock -replace '(?m)^          ','')
    $env:GITHUB_STEP_SUMMARY=$summaryFile
    function Check-Terminal([hashtable]$Values,[string]$Expected,[bool]$Success){
        foreach($key in $terminalVars){if($key -cne 'GITHUB_STEP_SUMMARY'){[Environment]::SetEnvironmentVariable($key,$null)}}
        foreach($key in $Values.Keys){[Environment]::SetEnvironmentVariable($key,[string]$Values[$key])}
        if(Test-Path -LiteralPath $summaryFile){Remove-Item -LiteralPath $summaryFile -Force}
        # Capture a failed child as a result even when native command error
        # integration is enabled in the outer PowerShell.
        $PSNativeCommandUseErrorActionPreference=$false
        $output=& pwsh -NoProfile -NonInteractive -File $terminalFile 2>&1
        $code=$LASTEXITCODE
        if(($code -eq 0) -ne $Success -or !(Test-Path -LiteralPath $summaryFile) -or
            !((Get-Content -LiteralPath $summaryFile -Raw).StartsWith($Expected))){throw "Unexpected terminal result: $Expected / exit $code / $output"}
    }
    $draftOK=@{ENTRY_RESULT='success';ENTRY_STATE='APPLICABLE';MODE='Prepare';DRAFT_RESULT='success';PUBLISHED_RESULT='skipped';DRAFT_STATE='VERIFIED_DRAFT';DRAFT_RELEASE_ID='42';DRAFT_ARTIFACT_ID='600';DRAFT_ARTIFACT_DIGEST=('a'*64)}
    Check-Terminal $draftOK 'VERIFIED_DRAFT' $true
    $recovery=$draftOK.Clone();$recovery.MODE='VerifyDraft'
    Check-Terminal $recovery 'VERIFIED_DRAFT' $true
    $publishedOK=@{ENTRY_RESULT='success';ENTRY_STATE='APPLICABLE';MODE='VerifyPublished';DRAFT_RESULT='skipped';PUBLISHED_RESULT='success';PUBLISHED_STATE='VERIFIED_PUBLISHED';PUBLISHED_RELEASE_ID='42';PUBLISHED_ARTIFACT_ID='601';PUBLISHED_ARTIFACT_DIGEST=('b'*64)}
    Check-Terminal $publishedOK 'VERIFIED_PUBLISHED' $true
    Check-Terminal @{ENTRY_RESULT='success';ENTRY_STATE='NOT_APPLICABLE';DRAFT_RESULT='skipped';PUBLISHED_RESULT='skipped'} 'NOT_APPLICABLE' $true
    foreach($status in @('failure','cancelled','skipped','')){
        $bad=$draftOK.Clone();$bad.DRAFT_RESULT=$status
        Check-Terminal $bad 'FAIL:' $false
    }
    $bad=$draftOK.Clone();$bad.DRAFT_ARTIFACT_ID=''
    Check-Terminal $bad 'FAIL:' $false
    $bad=$publishedOK.Clone();$bad.DRAFT_RESULT='success'
    Check-Terminal $bad 'FAIL:' $false
    $bad=$publishedOK.Clone();$bad.PUBLISHED_STATE='VERIFIED_DRAFT'
    Check-Terminal $bad 'FAIL:' $false
    # Finish with a real successful child so the expected nonzero exit codes
    # from negative cases cannot leak into the enclosing CI step.
    Check-Terminal $draftOK 'VERIFIED_DRAFT' $true
} finally {
    foreach($key in $terminalVars){[Environment]::SetEnvironmentVariable($key,$saved[$key])}
    foreach($file in @($terminalFile,$summaryFile)){if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file -Force}}
}
Write-Output 'PASS release workflow trigger, permissions, legacy retirement and terminal contract'
 { if(!$global:otmFixture_state.legacyRealSha){throw 'Unexpected historical issue.'};@{number=155};break }
            '^issues/155/comments\?' {
                if(!$global:otmFixture_state.legacyRealSha){throw 'Unexpected historical issue.'}
                $global:otmFixture_state.commentReads++
                $comments=if($global:otmFixture_state.commentReads -gt 1 -and $global:otmFixture_state.freshComments){$global:otmFixture_state.freshComments}else{$global:otmFixture_state.comments}
                ,(,@($comments));break
            }
            '^issues/999/comments\?' { ,(,@($global:otmFixture_state.comments));break }
            '^releases\?' { if($global:otmFixture_state.release){,(,@($global:otmFixture_state.release))}else{,(,@())};break }
            '^releases/42$' { if(!$global:otmFixture_state.release){throw 'Missing fixture release.'};$global:otmFixture_state.release;break }
            '^releases/42/assets\?' { ,(,@($global:otmFixture_state.release.assets));break }
            '^git/matching-refs/tags/v2\.0\.2$' { if($global:otmFixture_state.tag){,@(@{ref='refs/tags/v2.0.2';object=@{type='commit';sha=$global:otmFixture_sha}})}else{,@()};break }
            '^actions/workflows/(verify|pages)\.yml/runs\?' {
                $id=if($Matches[1] -ceq 'verify'){'100'}else{$global:otmFixture_state.pagesRun}
                $run=$global:otmFixture_runs[$id].Clone()
                if($global:otmFixture_state.failedRun){$run.conclusion='failure'}
                ,@(@{workflow_runs=@($run)})
                break
            }
            '^actions/runs/([0-9]+)(/attempts/1)?$' { $global:otmFixture_runs[$Matches[1]];break }
            '^actions/artifacts/600$' { $global:otmFixture_state.artifact;break }
            default { throw "Unexpected fixture API route: $path" }
        }
        ConvertTo-Json -InputObject $data -Depth 50 -Compress
    }
    function curl {
        $global:LASTEXITCODE=0
        $url=[string]$args[-1]
        if($args -contains '--request'){
            if($env:GH_TOKEN -cne 'fixture-draft-write'){throw 'Read token cannot upload.'}
            if($args[[Array]::IndexOf($args,'--request')+1] -cne 'POST' -or $url -cnotmatch '^https://uploads\.github\.com/repos/rma-mylab/org-transition-maker/releases/42/assets\?name=(org-transition-maker\.html|manual\.pdf)$' -or !$global:otmFixture_state.release.draft){throw 'Forbidden fixture upload.'}
            $name=$Matches[1]
            if($global:otmFixture_state.bytes.ContainsKey($name)){throw 'Duplicate fixture upload.'}
            $file=$args[[Array]::IndexOf($args,'--data-binary')+1].Substring(1)
            $bytes=[IO.File]::ReadAllBytes($file)
            $asset=@{id=(201+$global:otmFixture_state.bytes.Count);name=$name;state='uploaded';size=$bytes.Length;digest=('sha256:'+[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant())}
            $global:otmFixture_state.bytes[$name]=$bytes
            $global:otmFixture_state.release.assets+=@($asset)
            $global:otmFixture_state.writes++
            return (ConvertTo-Json -InputObject $asset -Compress)
        }
        $global:otmFixture_state.downloadCalls++
        $headers=@(for($i=0;$i -lt $args.Count;$i++){if($args[$i] -ceq '--header'){$args[$i+1]}})
        if($args[0] -cne '--disable' -or $args -ccontains '--location' -or $args -ccontains '--location-trusted' -or
            $args[[Array]::IndexOf($args,'--proto')+1] -cne '=https' -or
            $args[[Array]::IndexOf($args,'--proto-redir')+1] -cne '=https' -or
            $args[[Array]::IndexOf($args,'--write-out')+1] -cne '%{http_code}|%{url_effective}|%{redirect_url}') { throw 'Unsafe download arguments.' }
        $expectedAccept=if($url -cmatch '/actions/artifacts/[1-9][0-9]*/zip$'){'application/vnd.github+json'}elseif($url -cmatch '/releases/assets/[1-9][0-9]*$'){'application/octet-stream'}else{$null}
        if($expectedAccept) {
            if($headers.Count -ne 2 -or $headers -cnotcontains "Accept: $expectedAccept" -or $headers -cnotcontains "Authorization: Bearer $env:GH_TOKEN"){throw 'Incorrect download authentication or Accept.'}
        }elseif($headers.Count -ne 0){throw 'Unexpected public download authentication.'}
        $out=$args[[Array]::IndexOf($args,'--output')+1]
        if($url -cmatch '^https://rma-mylab\.github\.io/org-transition-maker/(org-transition-maker\.html)?$'){
            if($global:otmFixture_state.pagesRedirect){return "302|$url|https://example.invalid/pages"}
            if($global:otmFixture_state.badPages){[IO.File]::WriteAllText($out,'bad pages')}else{[IO.File]::Copy((Join-Path $global:otmFixture_localRepo 'org-transition-maker.html'),$out)}
        }elseif($url -cmatch '^https://api\.github\.com/repos/rma-mylab/org-transition-maker/releases/assets/([0-9]+)$'){
            $id=[long]$Matches[1]
            $a=@($global:otmFixture_state.release.assets | Where-Object {$_.id -eq $id})
            if($a.Count -ne 1){throw 'Missing fixture asset.'}
            if($global:otmFixture_state.badDownload){[IO.File]::WriteAllText($out,'bad')}else{[IO.File]::WriteAllBytes($out,$global:otmFixture_state.bytes[$a[0].name])}
        }elseif($url -ceq "https://api.github.com/repos/$global:otmFixture_stubRepo/actions/artifacts/600/zip"){
            if($global:otmFixture_state.downloadException){throw 'synthetic-secret https://example.invalid/?sig=synthetic-signature'}
            if($global:otmFixture_state.downloadStatus -cne '200' -or $global:otmFixture_state.downloadExit -ne 0){

                if($global:otmFixture_state.downloadStatus -ceq '415'){
                    # ネットワークなしの実native stderr/exit経路。
                    $child=(Get-Command pwsh -CommandType Application | Select-Object -First 1).Source
                    & $child -NoProfile -Command '[Console]::Error.WriteLine("synthetic-secret https://example.invalid/?sig=synthetic-signature"); [Console]::Write("415|https://api.github.com/repos/rma-mylab/org-transition-maker/actions/artifacts/600/zip|"); exit 22'
                    $global:LASTEXITCODE=$LASTEXITCODE
                    return
                }
                Write-Error 'synthetic-secret https://example.invalid/?sig=synthetic-signature' -ErrorAction Continue
                $global:LASTEXITCODE=$global:otmFixture_state.downloadExit
                return "$($global:otmFixture_state.downloadStatus)|$url|"
            }
            # Explicit redirect is inspected before the next request.
            $global:otmFixture_state.redirects++
            if($global:otmFixture_state.oldRedirect){return "302|$url|https://api.github.com/repos/rmatsuoka-jpn/org-transition-maker/actions/artifacts/600/zip"}
            return "302|$url|https://storage.example.invalid/fixture.zip?sig=synthetic"
        }elseif($url -ceq 'https://storage.example.invalid/fixture.zip?sig=synthetic'){
            if($global:otmFixture_state.badZip){[IO.File]::WriteAllText($out,'corrupt archive')}else{[IO.File]::Copy($global:otmFixture_state.zip,$out)}
        }else{throw 'Unexpected fixture download.'}
        if($global:otmFixture_state.changeBody -and $url -cmatch '/releases/assets/[1-9][0-9]*$'){
            $global:otmFixture_state.release.body=$global:otmFixture_state.release.body.Replace("`r`n","`n")
        }
        return "200|$url|"
    }
    $env:GITHUB_REPOSITORY_ID='1480648367'
    $env:GITHUB_REPOSITORY_OWNER_ID='235097729'
    $env:GITHUB_SERVER_URL='https://github.com'
    $env:GITHUB_REPOSITORY=$global:otmFixture_stubRepo
    $env:GITHUB_EVENT_NAME='workflow_dispatch'
    $env:GITHUB_EVENT_PATH=Join-Path $fixture 'event.json'
    $env:GITHUB_REF='refs/heads/main'
    $env:GITHUB_SHA=$global:otmFixture_sha
    $env:GITHUB_RUN_ID='500'
    $env:GITHUB_RUN_ATTEMPT='1'
    $env:GH_TOKEN='synthetic-token-no-network'
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value (@{repository=@{full_name=$global:otmFixture_stubRepo;id=1480648367;owner=@{id=235097729}}} | ConvertTo-Json -Depth 10)
    # ダウンロードの実関数だけを抽出。不正宛先はcurlに到達する前に拒否する。
    $tokens=$null;$parseErrors=$null
    $flowAst=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot '../scripts/release-flow.ps1'),[ref]$tokens,[ref]$parseErrors)
    if($parseErrors.Count){throw 'Flow parse failure.'}
    $downloadAst=$flowAst.Find({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq 'Download'},$true)
    if(!$downloadAst){throw 'Missing Download function.'}
    . ([scriptblock]::Create($downloadAst.Extent.Text))
    $target=Join-Path $fixture 'approved-artifact.zip'
    $apiBase="https://api.github.com/repos/$global:otmFixture_stubRepo"
    $beforeCalls=$global:otmFixture_state.downloadCalls
    Reject { Download ApprovedArtifact "http://api.github.com/repos/$global:otmFixture_stubRepo/actions/artifacts/600/zip" $target }
    Reject { Download ApprovedArtifact 'https://api.github.com/repos/other/repo/actions/artifacts/600/zip' $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/0/zip" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip?extra=1" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip`n" $target }
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip" (Join-Path $fixture 'unexpected.zip') }
    Reject { Download ReleaseAsset "$apiBase/actions/artifacts/600/zip" (Join-Path $fixture 'manual.pdf') }
    Reject { Download Pages "$apiBase/releases/assets/201" (Join-Path $fixture 'pages-index.html') }
    $env:GH_TOKEN=''
    Reject { Download ApprovedArtifact "$apiBase/actions/artifacts/600/zip" $target }
    $env:GH_TOKEN='synthetic-token-no-network'
    if($global:otmFixture_state.downloadCalls -ne $beforeCalls){throw 'Invalid download reached curl.'}
    Write-Output 'DETAIL download purpose, URL, file and authentication rejection before curl'
    $entry=Join-Path $PSScriptRoot '../scripts/release.ps1'
    function Execute([string]$Stage,[string]$Mode,[long]$Id=0,[string]$Created='',[string]$Evidence=''){
        $env:GH_TOKEN=if($Stage -cne 'Entry' -and $Mode -cin @('Prepare','VerifyDraft')){'fixture-draft-write'}else{'fixture-read'}
        $env:GITHUB_OUTPUT=Join-Path $fixture ([guid]::NewGuid().ToString('N')+'.out')
        if(!$Evidence){$Evidence=Join-Path $fixture ([guid]::NewGuid().ToString('N')+'-evidence')}
        $inputSha=if($env:GITHUB_EVENT_NAME -ceq 'release'){''}else{$global:otmFixture_sha}
        & $entry -AssetContract TwoFiles -Stage $Stage -Mode $Mode -Commit $inputSha -ReleaseId $Id -CreatedSnapshot $Created -RepoDir $global:otmFixture_localRepo -EvidenceDir $Evidence | Out-Null
        Get-Content -LiteralPath $env:GITHUB_OUTPUT
    }
    Reject { & $entry -Mode Prepare -Version '2.0.2' }
    Reject { & $entry -AssetContract TwoFiles -Mode Prepare -Stage Entry -ExpectedZipSha256 ('a'*64) }
    foreach($k in @('GITHUB_REPOSITORY_ID','GITHUB_REPOSITORY_OWNER_ID','GITHUB_SERVER_URL','GITHUB_REPOSITORY')){
        $savedValue=[Environment]::GetEnvironmentVariable($k)
        [Environment]::SetEnvironmentVariable($k,'invalid')
        Reject { Execute Entry Prepare }
        Reject { Execute Create Prepare }
        [Environment]::SetEnvironmentVariable($k,$savedValue)
    }
    $savedEvent=Get-Content -LiteralPath $env:GITHUB_EVENT_PATH -Raw
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value '{}'
    Reject { Execute Entry Prepare }
    Reject { Execute Create Prepare }
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value $savedEvent
    $env:GITHUB_REF='refs/heads/other'
    Reject { Execute Entry Prepare }
    Reject { Execute Create Prepare }
    $env:GITHUB_REF='refs/heads/main'
    $global:otmFixture_state.comments=@()
    Reject { Execute Create Prepare }
    $global:otmFixture_state.comments=@($prepare)
    $global:otmFixture_state.failedRun=$true
    Reject { Execute Create Prepare }
    $global:otmFixture_state.failedRun=$false
    if($global:otmFixture_state.writes -ne 0 -or 'state=APPLICABLE' -cnotin @(Execute Entry Prepare)){throw 'Entry performed mutation or failed.'}
    $createdLine=@(Execute Create Prepare | Where-Object { $_.StartsWith('created=') })
    if($createdLine.Count -ne 1 -or $global:otmFixture_state.writes -ne 3){throw 'New draft mutation count mismatch.'}
    $created=$createdLine[0].Substring(8)
    # Entry succeeds even when drafts are hidden from its token; duplicate creation
    # must still be blocked before any POST by the write-capable Create stage.
    if('state=APPLICABLE' -cnotin @(Execute Entry Prepare)){throw 'Read entry attempted draft list.'}
    Reject { Execute Create Prepare }
    if('state=APPLICABLE' -cnotin @(Execute Entry VerifyDraft 42)){throw 'Draft recovery entry attempted privileged read.'}
    if($global:otmFixture_state.writes -ne 3){throw 'Duplicate create mutated.'}
    $evidence=Join-Path $fixture 'evidence'
    if('state=VERIFIED_DRAFT' -cnotin @(Execute Verify Prepare 0 $created $evidence)){throw 'Prepare verification failed.'}
    if('state=VERIFIED_DRAFT' -cnotin @(Execute Verify VerifyDraft 42)){throw 'Read-only draft verification failed.'}
    $lfBody=$global:otmFixture_state.release.body
    $crlfBody=$lfBody.Replace("`n","`r`n")
    if($crlfBody -ceq $lfBody){throw 'Fixture requires LF body.'}
    $global:otmFixture_state.release.body=$crlfBody
    Reject { Execute Verify Prepare 0 $created }
    Reject { Execute Verify VerifyDraft 42 }
    $global:otmFixture_state.release.body=$lfBody
    $global:otmFixture_state.badDownload=$true
    Reject { Execute Verify VerifyDraft 42 }
    $global:otmFixture_state.badDownload=$false
    if($global:otmFixture_state.writes -ne 3){throw 'Read-only stage mutated.'}
    Write-Output 'PASS CLI new draft only, legacy and unsafe input rejection, read-only draft verification'
    # Publish is simulated by changing only the in-memory fixture, never by the code.
    $global:otmFixture_state.release.draft=$false
    $global:otmFixture_state.release.immutable=$true
    $global:otmFixture_state.release.published_at=$now.AddMinutes(-2).ToString('o')
    $global:otmFixture_state.tag=$true
    Reject { Execute Verify VerifyPublished 42 }
    $manifest=Get-Content -LiteralPath (Join-Path $evidence 'manifest.json') -Raw | ConvertFrom-Json -AsHashtable
    $global:otmFixture_state.zip=Join-Path $fixture 'approved.zip'
    Compress-Archive -Path (Join-Path $evidence '*') -DestinationPath $global:otmFixture_state.zip
    $digest='sha256:'+(Get-FileHash -LiteralPath $global:otmFixture_state.zip -Algorithm SHA256).Hash.ToLowerInvariant()
    $expiry=$now.AddDays(1).ToString('o')
    $global:otmFixture_state.artifact=@{id=600;digest=$digest;workflow_run=@{id=500;head_sha=$global:otmFixture_sha};expired=$false;expires_at=$expiry}
    $audit=NewComment @{result='A';commit=$global:otmFixture_sha;releaseId=42;runId=500;runAttempt=1;artifactId=600;artifactDigest=$digest} 2 ($now.AddMinutes(-10)) 'OTM-RELEASE-AUDIT'
    $publish=$rec.Clone();$publish.type='PUBLISH_APPROVED';$publish.scope='publish';$publish.approvalTime=$now.AddMinutes(-6).ToString('o')
    $publish.releaseId=42;$publish.prepareCommentId=1;$publish.runId=500;$publish.runAttempt=1;$publish.artifactId=600;$publish.artifactDigest=$digest;$publish.artifactExpiresAt=$expiry;$publish.auditCommentId=2;$publish.manifest=$manifest
    $pc=NewComment $publish 3 ($now.AddMinutes(-5))
    $global:otmFixture_state.comments=@($prepare,$audit,$pc)
    $env:GITHUB_RUN_ID='501'
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42)){throw 'Manual published LF verification failed.'}
    $global:otmFixture_state.release.body=$crlfBody
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42)){throw 'Manual published CRLF verification failed.'}
    if($global:otmFixture_state.redirects -lt 2){throw 'Approved artifact redirect fixture not reached.'}
    function RejectPublished([string]$Expected=''){
        $captured=[System.Collections.Generic.List[string]]::new()
        $failed=$false
        try { Execute Verify VerifyPublished 42 *>&1 | ForEach-Object { $captured.Add([string]$_) } }
        catch { $failed=$true;$captured.Add([string]$_) }
        if(!$failed -or ($Expected -and ($captured -join "`n") -notmatch $Expected)){throw 'Expected published rejection was not observed.'}
        if(($captured -join "`n") -match 'synthetic-secret|synthetic-signature'){throw 'Download diagnostic leaked synthetic credentials.'}
        if((Test-Path -LiteralPath $env:GITHUB_OUTPUT) -and (Get-Content -LiteralPath $env:GITHUB_OUTPUT -Raw) -match 'VERIFIED_PUBLISHED'){throw 'Rejected published path emitted success.'}
        if($global:otmFixture_state.writes -ne 3){throw 'Rejected published path mutated.'}
    }
    foreach($status in @('415','410','302','204')){
        $global:otmFixture_state.downloadStatus=$status
        $global:otmFixture_state.downloadExit=if($status -cin @('415','410')){22}else{0}
        RejectPublished 'Download failed'
    }
    $global:otmFixture_state.downloadStatus='200';$global:otmFixture_state.downloadExit=22
    RejectPublished 'Download failed'
    $global:otmFixture_state.downloadExit=0
    $global:otmFixture_state.downloadException=$true
    RejectPublished 'Download invocation failed'
    $global:otmFixture_state.downloadException=$false
    $global:otmFixture_state.badZip=$true
    RejectPublished 'Artifact archive hash mismatch'
    $global:otmFixture_state.badZip=$false
    # 実ZIPのdigestが承認値に一致しても内部manifestが不一致なら停止する。
    $badEvidence=Join-Path $fixture 'bad-manifest'
    Copy-Item -LiteralPath $evidence -Destination $badEvidence -Recurse
    $wrongManifest=$manifest.Clone()
    $wrongManifest.bodyHash=('f'*64)
    $wrongManifest | ConvertTo-Json -Depth 40 | Set-Content -LiteralPath (Join-Path $badEvidence 'manifest.json')
    $goodZip=$global:otmFixture_state.zip
    $global:otmFixture_state.zip=Join-Path $fixture 'wrong-manifest.zip'
    Compress-Archive -Path (Join-Path $badEvidence '*') -DestinationPath $global:otmFixture_state.zip
    $wrongDigest='sha256:'+(Get-FileHash -LiteralPath $global:otmFixture_state.zip -Algorithm SHA256).Hash.ToLowerInvariant()
    $wrongPublish=$publish.Clone();$wrongPublish.artifactDigest=$wrongDigest
    $wrongAudit=NewComment @{result='A';commit=$global:otmFixture_sha;releaseId=42;runId=500;runAttempt=1;artifactId=600;artifactDigest=$wrongDigest} 2 ($now.AddMinutes(-10)) 'OTM-RELEASE-AUDIT'
    $global:otmFixture_state.comments=@($prepare,$wrongAudit,(NewComment $wrongPublish 3 ($now.AddMinutes(-5))))
    $global:otmFixture_state.artifact.digest=$wrongDigest
    RejectPublished 'Approved candidate manifest mismatch'
    $global:otmFixture_state.zip=$goodZip
    $global:otmFixture_state.comments=@($prepare,$audit,$pc)
    $global:otmFixture_state.artifact.digest=$digest
    $global:otmFixture_state.badDownload=$true
    RejectPublished 'Downloaded asset mismatch'
    $global:otmFixture_state.badDownload=$false
    $global:otmFixture_state.changeBody=$true
    RejectPublished 'Raw release body changed'
    $global:otmFixture_state.changeBody=$false
    $global:otmFixture_state.release.body=$crlfBody
    $global:otmFixture_state.release.immutable=$false
    Reject { Execute Verify VerifyPublished 42 }
    $global:otmFixture_state.release.immutable=$true
    $global:otmFixture_state.artifact.digest='sha256:'+('f'*64)
    Reject { Execute Verify VerifyPublished 42 }
    $global:otmFixture_state.artifact.digest=$digest
    $env:GITHUB_EVENT_NAME='release';$env:GITHUB_REF='refs/tags/v2.0.2'
    $event=@{action='published';repository=@{full_name=$global:otmFixture_stubRepo;id=1480648367;owner=@{id=235097729}};release=@{id=42;tag_name='v2.0.2';draft=$false;prerelease=$false}}
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value ($event | ConvertTo-Json -Depth 10)
    if('state=APPLICABLE' -cnotin @(Execute Entry VerifyPublished) -or 'state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished)){throw 'Automatic published verification failed.'}
    Reject { Execute Create Prepare }
    # 手動復旧は現在mainのcheckout/Pagesと元承認のGit/CI証跡を区別する。
    $env:GITHUB_EVENT_NAME='workflow_dispatch';$env:GITHUB_REF='refs/heads/main'
    Add-Content -LiteralPath (Join-Path $global:otmFixture_localRepo 'org-transition-maker.html') -Value '<!-- newer main fixture -->'
    Invoke-ReleaseGit $global:otmFixture_localRepo @('add','org-transition-maker.html') | Out-Null
    Invoke-ReleaseGit $global:otmFixture_localRepo @('commit','-qm','new main fixture') | Out-Null
    $newMain=(Invoke-ReleaseGit $global:otmFixture_localRepo @('rev-parse','HEAD') | Out-String).Trim()
    if($newMain -ceq $global:otmFixture_sha){throw 'Fixture main must differ.'}
    $global:otmFixture_state.remoteMain=$newMain
    $global:otmFixture_state.pagesRun='102'
    $newRun=$global:otmFixture_runs['101'].Clone()
    $newRun.id=102;$newRun.run_number=2;$newRun.head_sha=$newMain
    $global:otmFixture_runs['102']=$newRun
    $env:GITHUB_SHA=$newMain
    $recovery=Join-Path $fixture 'recovery-evidence'
    if('state=VERIFIED_PUBLISHED' -cnotin @(Execute Verify VerifyPublished 42 '' $recovery)){throw 'Different-main recovery failed.'}
    $proof=Get-Content -LiteralPath (Join-Path $recovery 'manifest.json') -Raw | ConvertFrom-Json -AsHashtable
    if($proof.commit -cne $global:otmFixture_sha -or $proof.bodyHash -cne $manifest.bodyHash -or $proof.verify.id -ne 100 -or
        $proof.pages.sha -cne $newMain -or $proof.pages.runId -ne 102 -or $proof.pages.htmlHash -ceq $manifest.pages.htmlHash){throw 'Original/current evidence was not separated.'}
    $saved=Get-Content -LiteralPath (Join-Path $recovery 'release.json') -Raw | ConvertFrom-Json -AsHashtable
    if($saved.body -cne $crlfBody){throw 'Raw published body was not preserved.'}
    $global:otmFixture_runs['101'].head_sha=$newMain
    RejectPublished 'Original approved push evidence mismatch'
    $global:otmFixture_runs['101'].head_sha=$global:otmFixture_sha
    $global:otmFixture_state.badPages=$true
    RejectPublished 'Pages content mismatch'
    $global:otmFixture_state.badPages=$false
    $global:otmFixture_state.pagesRedirect=$true
    RejectPublished 'Download failed or redirect forbidden'
    $global:otmFixture_state.pagesRedirect=$false
    $global:otmFixture_state.oldRedirect=$true
    RejectPublished 'Download redirect destination forbidden'
    $global:otmFixture_state.oldRedirect=$false
    $global:otmFixture_state.failedRun=$true
    RejectPublished
    $global:otmFixture_state.failedRun=$false
    $env:GITHUB_EVENT_NAME='release';$env:GITHUB_REF='refs/tags/v2.0.2'
    $env:GITHUB_SHA=$global:otmFixture_sha
    $event.release.prerelease=$true;$global:otmFixture_state.release.prerelease=$true
    Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Value ($event | ConvertTo-Json -Depth 10)
    if('state=NOT_APPLICABLE' -cnotin @(Execute Entry VerifyPublished)){throw 'Excluded release incorrectly classified.'}
    if($global:otmFixture_state.writes -ne 3){throw 'Published read-only path mutated.'}
    Write-Output 'PASS CLI published event and manual verification, approved artifact, immutable and excluded release checks'
} catch {
    Write-Host $_.ScriptStackTrace
    throw
} finally {
    Remove-Variable -Scope Global -Name 'otmFixture_realGit','otmFixture_stubRepo','otmFixture_localRepo','otmFixture_sha','otmFixture_state','otmFixture_runs' -ErrorAction SilentlyContinue
    foreach($k in $envNames){[Environment]::SetEnvironmentVariable($k,$oldEnv[$k])}
    if(Test-Path -LiteralPath $fixture){Remove-Item -LiteralPath $fixture -Recurse -Force}
}
# Static workflow contract and PowerShell syntax, without dispatching a release workflow.
$root=Join-Path $PSScriptRoot '..'
foreach($file in @('scripts/release.ps1','scripts/release-contract.ps1','scripts/release-flow.ps1')){
    $tokens=$null;$errors=$null
    $null=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $root $file),[ref]$tokens,[ref]$errors)
    if($errors.Count){throw ($errors | Out-String)}
}
$wf=Get-Content -LiteralPath (Join-Path $root '.github/workflows/release.yml') -Raw
if([regex]::Matches($wf,'(?m)^\s+contents: write\s*$').Count -ne 1 -or
    $wf -cnotmatch '(?ms)^  draft:.*?permissions:\s+contents: write' -or
    $wf -cnotmatch '(?m)^  published:' -or
    $wf -cnotmatch '(?m)^  terminal:\r?\n    needs: \[entry, draft, published\]' -or
    $wf -cnotmatch '(?m)^  release:\r?\n    types: \[published\]' -or
    $wf -cnotmatch '(?m)^  workflow_dispatch:' -or
    $wf -cnotmatch '(?m)^    if: always\(\)' -or
    $wf -cnotmatch 'NOT_APPLICABLE' -or $wf -cnotmatch 'VERIFIED_PUBLISHED' -or
    $wf -cnotmatch 'cancel-in-progress: false' -or $wf -cnotmatch 'issues: read' -or
    (Test-Path -LiteralPath (Join-Path $root '.github/workflows/release-v201.yml'))){throw 'Release workflow contract mismatch.'}
foreach($match in [regex]::Matches($wf,'(?m)^\s+- (?:id: [^\r\n]+\r?\n\s+)?uses: ([^\r\n ]+)')){
    if($match.Groups[1].Value -cnotmatch '^[A-Za-z0-9_/-]+@[0-9a-f]{40}$'){throw 'Action is not SHA-pinned.'}
}
# Confirm the write permission cannot migrate to another job, and the Create
# step runs only for Prepare. The published branch has no write permissions.
$draftJob=[regex]::Match($wf,'(?ms)^  draft:\r?\n(.*?)(?=^  published:)').Groups[1].Value
$publishedJob=[regex]::Match($wf,'(?ms)^  published:\r?\n(.*?)(?=^  terminal:)').Groups[1].Value
$entryJob=[regex]::Match($wf,'(?ms)^  entry:\r?\n(.*?)(?=^  draft:)').Groups[1].Value
if(!$draftJob.Contains("github.event_name == 'workflow_dispatch'") -or !$draftJob.Contains("github.ref == 'refs/heads/main'") -or
    !$draftJob.Contains("needs.entry.outputs.mode == 'VerifyDraft'") -or
    $draftJob -cnotmatch "(?m)^      - id: create\r?\n        if: .*needs\.entry\.outputs\.mode == 'Prepare'" -or
    $draftJob -cnotmatch '(?m)^      - id: verify' -or
    !$publishedJob.Contains("needs.entry.outputs.mode == 'VerifyPublished'") -or
    $publishedJob -cmatch 'contents: write|Stage Create' -or $entryJob -cmatch 'contents: write|Stage Create'){throw 'Draft privilege boundary mismatch.'}
# Exercise the actual terminal run block with synthetic job outcomes.
# A child PowerShell isolates exit 0 in the explicit NOT_APPLICABLE branch.
$terminalBlock=[regex]::Match($wf,'(?ms)^  terminal:\r?\n.*?^        run: \|\r?\n(.*)\z').Groups[1].Value
if(!$terminalBlock.Trim()){throw 'Missing terminal block.'}
$terminalFile=Join-Path ([IO.Path]::GetTempPath()) ('otm-terminal-'+[guid]::NewGuid().ToString('N')+'.ps1')
$summaryFile=$terminalFile+'.summary'
$terminalVars=@('ENTRY_RESULT','ENTRY_STATE','MODE','DRAFT_RESULT','PUBLISHED_RESULT','DRAFT_STATE','PUBLISHED_STATE','DRAFT_RELEASE_ID','PUBLISHED_RELEASE_ID','DRAFT_ARTIFACT_ID','PUBLISHED_ARTIFACT_ID','DRAFT_ARTIFACT_DIGEST','PUBLISHED_ARTIFACT_DIGEST','GITHUB_STEP_SUMMARY')
$saved=@{}
foreach($key in $terminalVars){$saved[$key]=[Environment]::GetEnvironmentVariable($key)}
try {
    Set-Content -LiteralPath $terminalFile -Value ($terminalBlock -replace '(?m)^          ','')
    $env:GITHUB_STEP_SUMMARY=$summaryFile
    function Check-Terminal([hashtable]$Values,[string]$Expected,[bool]$Success){
        foreach($key in $terminalVars){if($key -cne 'GITHUB_STEP_SUMMARY'){[Environment]::SetEnvironmentVariable($key,$null)}}
        foreach($key in $Values.Keys){[Environment]::SetEnvironmentVariable($key,[string]$Values[$key])}
        if(Test-Path -LiteralPath $summaryFile){Remove-Item -LiteralPath $summaryFile -Force}
        # Capture a failed child as a result even when native command error
        # integration is enabled in the outer PowerShell.
        $PSNativeCommandUseErrorActionPreference=$false
        $output=& pwsh -NoProfile -NonInteractive -File $terminalFile 2>&1
        $code=$LASTEXITCODE
        if(($code -eq 0) -ne $Success -or !(Test-Path -LiteralPath $summaryFile) -or
            !((Get-Content -LiteralPath $summaryFile -Raw).StartsWith($Expected))){throw "Unexpected terminal result: $Expected / exit $code / $output"}
    }
    $draftOK=@{ENTRY_RESULT='success';ENTRY_STATE='APPLICABLE';MODE='Prepare';DRAFT_RESULT='success';PUBLISHED_RESULT='skipped';DRAFT_STATE='VERIFIED_DRAFT';DRAFT_RELEASE_ID='42';DRAFT_ARTIFACT_ID='600';DRAFT_ARTIFACT_DIGEST=('a'*64)}
    Check-Terminal $draftOK 'VERIFIED_DRAFT' $true
    $recovery=$draftOK.Clone();$recovery.MODE='VerifyDraft'
    Check-Terminal $recovery 'VERIFIED_DRAFT' $true
    $publishedOK=@{ENTRY_RESULT='success';ENTRY_STATE='APPLICABLE';MODE='VerifyPublished';DRAFT_RESULT='skipped';PUBLISHED_RESULT='success';PUBLISHED_STATE='VERIFIED_PUBLISHED';PUBLISHED_RELEASE_ID='42';PUBLISHED_ARTIFACT_ID='601';PUBLISHED_ARTIFACT_DIGEST=('b'*64)}
    Check-Terminal $publishedOK 'VERIFIED_PUBLISHED' $true
    Check-Terminal @{ENTRY_RESULT='success';ENTRY_STATE='NOT_APPLICABLE';DRAFT_RESULT='skipped';PUBLISHED_RESULT='skipped'} 'NOT_APPLICABLE' $true
    foreach($status in @('failure','cancelled','skipped','')){
        $bad=$draftOK.Clone();$bad.DRAFT_RESULT=$status
        Check-Terminal $bad 'FAIL:' $false
    }
    $bad=$draftOK.Clone();$bad.DRAFT_ARTIFACT_ID=''
    Check-Terminal $bad 'FAIL:' $false
    $bad=$publishedOK.Clone();$bad.DRAFT_RESULT='success'
    Check-Terminal $bad 'FAIL:' $false
    $bad=$publishedOK.Clone();$bad.PUBLISHED_STATE='VERIFIED_DRAFT'
    Check-Terminal $bad 'FAIL:' $false
    # Finish with a real successful child so the expected nonzero exit codes
    # from negative cases cannot leak into the enclosing CI step.
    Check-Terminal $draftOK 'VERIFIED_DRAFT' $true
} finally {
    foreach($key in $terminalVars){[Environment]::SetEnvironmentVariable($key,$saved[$key])}
    foreach($file in @($terminalFile,$summaryFile)){if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file -Force}}
}
Write-Output 'PASS release workflow trigger, permissions, legacy retirement and terminal contract'
