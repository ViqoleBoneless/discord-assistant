param([Parameter(Mandatory = $true)][string]$PackagePath)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$project = Split-Path $PSScriptRoot -Parent
$verify = Join-Path $project 'Verify-Package.ps1'
$original = (Get-Item -LiteralPath $PackagePath).FullName
& $verify -PackagePath $original
$temporary = Join-Path ([System.IO.Path]::GetTempPath()) ('studio-package-test-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temporary | Out-Null
try {
    foreach ($case in @('changed-content','duplicate-file','unexpected-path','duplicate-manifest')) {
        $copy = Join-Path $temporary ($case + '.zip')
        Copy-Item -LiteralPath $original -Destination $copy
        $zip = [System.IO.Compression.ZipFile]::Open($copy, [System.IO.Compression.ZipArchiveMode]::Update)
        try {
            if ($case -eq 'changed-content') {
                $entry = $zip.GetEntry('DiscordAsistan.exe')
                $buffer = New-Object System.IO.MemoryStream
                $stream = $entry.Open()
                try { $stream.CopyTo($buffer) } finally { $stream.Dispose() }
                $bytes = $buffer.ToArray(); $buffer.Dispose()
                $bytes[0] = $bytes[0] -bxor 1
                $entry.Delete()
                $stream = $zip.CreateEntry('DiscordAsistan.exe').Open()
                try { $stream.Write($bytes,0,$bytes.Length) } finally { $stream.Dispose() }
            } elseif ($case -eq 'duplicate-manifest') {
                $entry = $zip.GetEntry('manifest.json')
                $reader = New-Object System.IO.StreamReader($entry.Open())
                try { $manifest = $reader.ReadToEnd() | ConvertFrom-Json } finally { $reader.Dispose() }
                $manifest.files = @($manifest.files[0],$manifest.files[0])
                $entry.Delete()
                $writer = New-Object System.IO.StreamWriter($zip.CreateEntry('manifest.json').Open())
                try { $writer.Write(($manifest | ConvertTo-Json -Depth 5)) } finally { $writer.Dispose() }
            } else {
                $name = if ($case -eq 'duplicate-file') { 'DiscordAsistan.exe' } else { '../fixture.txt' }
                $writer = New-Object System.IO.StreamWriter($zip.CreateEntry($name).Open())
                try { $writer.Write('fixture') } finally { $writer.Dispose() }
            }
        } finally { $zip.Dispose() }
        $rejected = $false
        try { & $verify -PackagePath $copy } catch { $rejected = $true }
        if (-not $rejected) { throw "Bozuk paket reddedilmedi: $case" }
    }
    Write-Output 'PASS package integrity, same-length content tampering, duplicate entry, unexpected path and duplicate manifest item rejection.'
} finally {
    $resolved = (Resolve-Path -LiteralPath $temporary).Path
    if ($resolved -ne $temporary -or -not ([System.IO.Path]::GetFileName($resolved)).StartsWith('studio-package-test-')) { throw 'Test temizleme yolu doğrulanamadı.' }
    Remove-Item -LiteralPath $resolved -Recurse -Force
}
