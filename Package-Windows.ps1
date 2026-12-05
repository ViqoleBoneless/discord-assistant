[CmdletBinding(DefaultParameterSetName = 'Development')]
param(
    [string]$ExecutablePath = '',
    [string]$OutputDirectory = '',
    [Parameter(ParameterSetName = 'Trusted')][switch]$PublicRelease,
    [Parameter(ParameterSetName = 'SelfSigned')][switch]$SelfSignedRelease,
    [Parameter(ParameterSetName = 'SelfSigned', Mandatory)][ValidatePattern('^[A-Fa-f0-9]{40}$')]
    [string]$ExpectedSignerThumbprint
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$version = (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'package.json') -Raw | ConvertFrom-Json).version
if (-not $ExecutablePath) {
    $ExecutablePath = Join-Path $PSScriptRoot 'DiscordAsistan.exe'
}
$executable = Get-Item -LiteralPath $ExecutablePath
if ($executable.Extension -ne '.exe') { throw 'Paketlenecek EXE bulunamadı.' }
if ($executable.VersionInfo.ProductVersion -ne $version) { throw 'EXE sürümü package.json ile eşleşmiyor. Önce güncel kaynaktan yeniden derle.' }
$signature = Get-AuthenticodeSignature -LiteralPath $executable.FullName
$publisherVerified = $signature.Status -eq 'Valid' -and $null -ne $signature.SignerCertificate -and
    $signature.SignerCertificate.Subject -ne $signature.SignerCertificate.Issuer -and $null -ne $signature.TimeStamperCertificate
if ($PublicRelease -and -not $publisherVerified) {
    throw 'Genel yayın için güvenilir yayıncı imzası ve zaman damgası gerekli. Geliştirici sertifikasıyla genel yayın paketi oluşturulmadı.'
}
if ($SelfSignedRelease -and (
    $signature.SignerCertificate.Thumbprint -ne $ExpectedSignerThumbprint -or
    $signature.SignerCertificate.Subject -ne $signature.SignerCertificate.Issuer -or
    $signature.Status -notin @('Valid','NotTrusted','UnknownError')
)) {
    throw 'Beklenen kendinden imzalı yayın sertifikası bulunamadı.'
}
if (-not $OutputDirectory) { $OutputDirectory = Join-Path $PSScriptRoot 'releases' }
New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
$channel = if ($PublicRelease -or $SelfSignedRelease) { 'release' } else { 'development' }
$destination = Join-Path $OutputDirectory "DiscordAsistan-Windows-$channel.zip"
$files = @(
    @{ name = 'DiscordAsistan.exe'; path = $executable.FullName },
    @{ name = 'KULLANIM.md'; path = (Join-Path $PSScriptRoot 'KULLANIM.md') },
    @{ name = 'LICENSE'; path = (Join-Path $PSScriptRoot 'LICENSE') },
    @{ name = 'THIRD-PARTY-NOTICES.md'; path = (Join-Path $PSScriptRoot 'THIRD-PARTY-NOTICES.md') },
    @{ name = 'public/licenses/Inter-OFL.txt'; path = (Join-Path $PSScriptRoot 'public/licenses/Inter-OFL.txt') },
    @{ name = 'public/licenses/LGPL-3.0.txt'; path = (Join-Path $PSScriptRoot 'public/licenses/LGPL-3.0.txt') },
    @{ name = 'public/licenses/lamejs-LICENSE.txt'; path = (Join-Path $PSScriptRoot 'public/licenses/lamejs-LICENSE.txt') },
    @{ name = 'public/licenses/lamejs-1.2.7.js'; path = (Join-Path $PSScriptRoot 'public/licenses/lamejs-1.2.7.js') }
)
$manifest = [ordered]@{
    format = 1; product = 'DiscordAsistan'; version = $version; channel = $channel
    publisherVerified = [bool]$publisherVerified
    files = @($files | ForEach-Object {
        $file = Get-Item -LiteralPath $_.path
        @{ name = $_.name; bytes = $file.Length; sha256 = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash }
    })
}
$zip = [System.IO.Compression.ZipFile]::Open($destination, [System.IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($file in $files) {
        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $file.path, $file.name, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
    }
    $entry = $zip.CreateEntry('manifest.json')
    $writer = New-Object System.IO.StreamWriter($entry.Open(), (New-Object System.Text.UTF8Encoding($false)))
    try { $writer.Write(($manifest | ConvertTo-Json -Depth 5)) } finally { $writer.Dispose() }
} finally { $zip.Dispose() }
& (Join-Path $PSScriptRoot 'Verify-Package.ps1') -PackagePath $destination
if (-not $?) { throw 'Paket doğrulanamadı.' }
$digest = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash
[System.IO.File]::WriteAllText(($destination + '.sha256'), "$digest  $([System.IO.Path]::GetFileName($destination))`n")
# GitHub's updater downloads the raw portable executable, not the distribution ZIP.
$updateExecutable = Join-Path $OutputDirectory 'DiscordAsistan.exe'
if ([System.IO.Path]::GetFullPath($updateExecutable) -ne $executable.FullName) {
    Copy-Item -LiteralPath $executable.FullName -Destination $updateExecutable -Force
}
$updateDigest = (Get-FileHash -LiteralPath $updateExecutable -Algorithm SHA256).Hash
[System.IO.File]::WriteAllText(($updateExecutable + '.sha256'), "$updateDigest  DiscordAsistan.exe`n")
Write-Output $destination
Write-Output $updateExecutable
