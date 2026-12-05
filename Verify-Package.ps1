param([Parameter(Mandatory = $true)][string]$PackagePath)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead((Get-Item -LiteralPath $PackagePath).FullName)
try {
    $baseNames = @('manifest.json', 'DiscordAsistan.exe')
    $legacyNames = $baseNames + 'KULLANIM.md'
    $licenseNames = @('THIRD-PARTY-NOTICES.md', 'public/licenses/lamejs-LICENSE.txt', 'public/licenses/lamejs-1.2.7.js')
    $extraLicenseNames = @('LICENSE', 'public/licenses/Inter-OFL.txt', 'public/licenses/LGPL-3.0.txt')
    $allowedNames = switch ($zip.Entries.Count) {
        3 { $legacyNames }
        6 { $legacyNames + $licenseNames }
        8 { $baseNames + $licenseNames + $extraLicenseNames }
        9 { $legacyNames + $licenseNames + $extraLicenseNames }
        default { throw 'Paket dosya sayısı beklenen kapsamda değil.' }
    }
    $names = @{}
    foreach ($entry in $zip.Entries) {
        if ($entry.FullName -cnotin $allowedNames -or $names.ContainsKey($entry.FullName)) {
            throw 'Paket yinelenen veya kapsam dışı dosya içeriyor.'
        }
        $names[$entry.FullName] = $true
    }
    $meta = $zip.GetEntry('manifest.json')
    if ($meta.Length -gt 16384) { throw 'Paket bildirimi çok büyük.' }
    $reader = New-Object System.IO.StreamReader($meta.Open())
    try { $manifest = $reader.ReadToEnd() | ConvertFrom-Json } finally { $reader.Dispose() }
    if ($manifest.format -ne 1 -or $manifest.product -cne 'DiscordAsistan' -or
        $manifest.version -notmatch '^\d+\.\d+\.\d+$' -or $manifest.channel -notin @('release','development') -or
        @($manifest.files).Count -ne ($allowedNames.Count - 1)) { throw 'Paket bildirimi geçersiz.' }
    $checked = @{}
    foreach ($file in $manifest.files) {
        if ($file.name -ceq 'manifest.json' -or $file.name -cnotin $allowedNames -or $checked.ContainsKey($file.name)) { throw 'Dosya listesi geçersiz.' }
        $checked[$file.name] = $true
        $entry = $zip.GetEntry($file.name)
        if ($entry.Length -lt 1 -or $entry.Length -gt 128MB -or $entry.Length -ne $file.bytes -or $file.sha256 -notmatch '^[A-Fa-f0-9]{64}$') {
            throw 'Dosya boyutu veya özet alanı geçersiz.'
        }
        $stream = $entry.Open()
        try { $digest = (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash } finally { $stream.Dispose() }
        if ($digest -ne $file.sha256) { throw "Dosya bütünlüğü doğrulanamadı: $($file.name)" }
    }
    Write-Output "Paket bütünlüğü doğrulandı: $($manifest.version) / $($manifest.channel). Bu kontrol yayıncı kimliğini doğrulamaz."
} finally { $zip.Dispose() }
