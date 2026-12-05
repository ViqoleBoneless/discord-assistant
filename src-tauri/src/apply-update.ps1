# Launched hidden by the app. All values are process environment data, never shell code.
$ErrorActionPreference = 'Stop'
$stage = [System.IO.Path]::GetFullPath($env:DA_UPDATE_STAGE)
$target = [System.IO.Path]::GetFullPath($env:DA_UPDATE_TARGET)
$source = Join-Path $stage 'new.exe'
$backup = $target + '.previous.exe'
$replaced = $false
$parentExited = $false
function Write-Result([bool]$Success) {
    $json = @{ok=$Success;version=$env:DA_UPDATE_VERSION} | ConvertTo-Json -Compress
    [System.IO.File]::WriteAllText($env:DA_UPDATE_RESULT, $json, (New-Object System.Text.UTF8Encoding($false)))
}
function Start-App {
    Start-Process -FilePath $target -WorkingDirectory ([System.IO.Path]::GetDirectoryName($target)) -WindowStyle Normal
}
try {
    # Resolve paths and constrain every move/delete to the app's own staging directory.
    $parentDirectory = [System.IO.Path]::GetDirectoryName($target)
    if ([System.IO.Path]::GetDirectoryName($stage) -ne $parentDirectory -or
        [System.IO.Path]::GetFileName($stage) -notmatch '^\.discordasistan-update-\d+-\d+$' -or
        $env:DA_UPDATE_HASH -notmatch '^[a-f0-9]{64}$') { throw 'Invalid update paths or digest.' }
    $parent = [System.Diagnostics.Process]::GetProcessById([int]$env:DA_UPDATE_PARENT)
    # Acquire the process handle before signalling readiness (avoids PID reuse).
    $null = $parent.Handle
    [System.IO.File]::WriteAllText((Join-Path $stage 'ready'), 'ready')
    if (-not $parent.WaitForExit(120000)) { throw 'Application did not exit.' }
    $parentExited = $true
    $parent.Dispose()
    if ((Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash.ToLowerInvariant() -ne $env:DA_UPDATE_HASH) { throw 'Update digest mismatch.' }
    # Same-volume File.Replace keeps the old EXE as a backup and commits atomically.
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        try { [System.IO.File]::Replace($source, $target, $backup, $true); $replaced = $true; break }
        catch { if ($attempt -eq 59) { throw }; Start-Sleep -Milliseconds 500 }
    }
    Write-Result $true
    Start-App
} catch {
    if ($replaced -and [System.IO.File]::Exists($backup)) {
        try { [System.IO.File]::Replace($backup, $target, (Join-Path $stage 'failed.exe'), $true) } catch { }
    }
    try { Write-Result $false } catch { }
    if ($parentExited) { try { Start-App } catch { } }
} finally {
    # Revalidate the resolved deletion target; no paths are enumerated into a shell.
    if ([System.IO.Path]::GetDirectoryName($stage) -eq [System.IO.Path]::GetDirectoryName($target) -and
        [System.IO.Path]::GetFileName($stage) -match '^\.discordasistan-update-\d+-\d+$') {
        Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
    }
}
