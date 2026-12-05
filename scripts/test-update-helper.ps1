# Integration test: changes only disposable fixture files under the system temp directory.
$ErrorActionPreference = 'Stop'
$root = Join-Path ([System.IO.Path]::GetTempPath()) ('da-update-test-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $root | Out-Null
$root = [System.IO.Path]::GetFullPath($root)
$windowsPowerShell = Join-Path $env:SystemRoot 'System32/WindowsPowerShell/v1.0/powershell.exe'
$helperSource = Get-Content -LiteralPath (Join-Path $PSScriptRoot '../src-tauri/src/apply-update.ps1') -Raw
$variables = @('DA_UPDATE_STAGE','DA_UPDATE_TARGET','DA_UPDATE_HASH','DA_UPDATE_VERSION','DA_UPDATE_RESULT','DA_UPDATE_PARENT','DA_TEST_MARKER','DA_PARENT_READY','DA_TEST_LAUNCH_FAILURE')
$previous = @{}
foreach ($name in $variables) { $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
$children = @()
function Assert([bool]$Condition, [string]$Message) { if (-not $Condition) { throw $Message } }
try {
    foreach ($kind in @('old','new')) {
        $code = 'using System; using System.IO; public class UpdateFixture' + $kind + ' { public static void Main() { File.WriteAllText(Environment.GetEnvironmentVariable("DA_TEST_MARKER"), "' + $kind + '"); } }'
        Add-Type -TypeDefinition $code -OutputAssembly (Join-Path $root ($kind + '.exe')) -OutputType WindowsApplication
    }
    $parentScript = Join-Path $root 'parent.ps1'
    [IO.File]::WriteAllText($parentScript, 'for ($i=0; $i -lt 200; $i++) { if (Test-Path -LiteralPath $env:DA_PARENT_READY) { exit 0 }; Start-Sleep -Milliseconds 100 }; exit 1')
    foreach ($scenario in @('success','existing-backup','bad-hash','launch-failure')) {
        $case = Join-Path $root $scenario
        New-Item -ItemType Directory -Path $case | Out-Null
        $stage = Join-Path $case '.discordasistan-update-123-456'
        New-Item -ItemType Directory -Path $stage | Out-Null
        $target = Join-Path $case "App with spaces ' test.exe"
        Copy-Item -LiteralPath (Join-Path $root 'old.exe') -Destination $target
        if ($scenario -eq 'existing-backup') { Copy-Item -LiteralPath (Join-Path $root 'new.exe') -Destination ($target + '.previous.exe') }
        Copy-Item -LiteralPath (Join-Path $root 'new.exe') -Destination (Join-Path $stage 'new.exe')
        $oldHash = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash
        $newHash = (Get-FileHash -LiteralPath (Join-Path $stage 'new.exe') -Algorithm SHA256).Hash
        $script = $helperSource
        $script = $script.Replace('catch { if ($attempt', 'catch { [Console]::Error.WriteLine($_.Exception.Message); if ($attempt')
        if ($scenario -eq 'launch-failure') {
            # Inject one launch failure into a test copy; production helper remains unchanged.
            $script = $script.Replace('function Start-App {', 'function Start-App { if (-not (Test-Path -LiteralPath $env:DA_TEST_LAUNCH_FAILURE)) { [IO.File]::WriteAllText($env:DA_TEST_LAUNCH_FAILURE, "failed-once"); throw "Simulated launch failure" }')
        }
        $helper = Join-Path $stage 'apply.ps1'
        [IO.File]::WriteAllText($helper, $script)
        $env:DA_UPDATE_STAGE = $stage
        $env:DA_UPDATE_TARGET = $target
        $env:DA_UPDATE_HASH = if ($scenario -eq 'bad-hash') { 'a' * 64 } else { $newHash.ToLowerInvariant() }
        $env:DA_UPDATE_VERSION = '2.32.0'
        $env:DA_UPDATE_RESULT = Join-Path $case 'result.json'
        $env:DA_TEST_MARKER = Join-Path $case 'launched.txt'
        $env:DA_TEST_LAUNCH_FAILURE = Join-Path $case 'launch-failure.txt'
        $env:DA_PARENT_READY = Join-Path $stage 'ready'
        $parent = Start-Process -FilePath $windowsPowerShell -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',('"' + $parentScript + '"')) -WindowStyle Hidden -PassThru
        $children += $parent
        $env:DA_UPDATE_PARENT = [string]$parent.Id
        $stderr = Join-Path $case 'stderr.txt'
        $worker = Start-Process -FilePath $windowsPowerShell -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',('"' + $helper + '"')) -WindowStyle Hidden -PassThru -RedirectStandardError $stderr
        $children += $worker
        if (-not $worker.WaitForExit(20000)) {
            throw "Helper timed out: $scenario; ready=$(Test-Path -LiteralPath $env:DA_PARENT_READY); parentExited=$($parent.HasExited); stderr=$(Get-Content -LiteralPath $stderr -Raw)"
        }
        Assert (Test-Path -LiteralPath $env:DA_UPDATE_RESULT) "No update result: $scenario"
        $result = Get-Content -LiteralPath $env:DA_UPDATE_RESULT -Raw | ConvertFrom-Json
        for ($i=0; $i -lt 50 -and -not (Test-Path -LiteralPath $env:DA_TEST_MARKER); $i++) { Start-Sleep -Milliseconds 100 }
        $marker = Get-Content -LiteralPath $env:DA_TEST_MARKER -Raw
        $actual = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash
        if ($scenario -in @('success','existing-backup')) {
            Assert ($result.ok -eq $true -and $actual -eq $newHash -and $marker -eq 'new') 'New EXE was not committed and launched.'
            Assert ((Get-FileHash -LiteralPath ($target + '.previous.exe') -Algorithm SHA256).Hash -eq $oldHash) 'Old EXE backup does not match.'
        } else {
            Assert ($result.ok -eq $false -and $actual -eq $oldHash -and $marker -eq 'old') "Old EXE was not preserved/restarted: $scenario; ok=$($result.ok); oldHashMatches=$($actual -eq $oldHash); marker=$marker; stderr=$(Get-Content -LiteralPath $stderr -Raw)"
        }
        Assert (-not (Test-Path -LiteralPath $stage)) "Staging was not cleaned: $scenario"
        Write-Output "PASS $scenario (replacement, result, restart, staging cleanup)"
    }
} finally {
    foreach ($child in $children) { if (-not $child.HasExited) { $child.Kill(); $child.WaitForExit() }; $child.Dispose() }
    foreach ($name in $variables) { [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process') }
    $tempRoot = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath()).TrimEnd('\') + '\'
    if ($root.StartsWith($tempRoot, [StringComparison]::OrdinalIgnoreCase) -and [IO.Path]::GetFileName($root) -match '^da-update-test-[a-f0-9]{32}$') {
        Remove-Item -LiteralPath $root -Recurse -Force
    } else { throw 'Refused to clean an unexpected test directory.' }
}
