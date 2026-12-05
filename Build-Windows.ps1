param(
    [string]$CertificateThumbprint = '',
    [string]$SignToolPath = '',
    [string]$TimestampUrl = '',
    [switch]$PublicRelease
)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$updateConfig = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'update-config.json') -Raw | ConvertFrom-Json
if ($updateConfig.repository -and $updateConfig.repository -notmatch '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$') {
    throw 'update-config.json içindeki repository kullanıcı/depo biçiminde olmalı.'
}
if ($updateConfig.assetName -ne 'DiscordAsistan.exe') { throw 'Güncelleme dosya adı DiscordAsistan.exe olmalı.' }
if ($PublicRelease -and -not $updateConfig.repository) {
    throw 'Genel yayından önce update-config.json içine GitHub deposunu ekle ve yeniden derle.'
}
if ($PublicRelease -and (-not $CertificateThumbprint -or -not $TimestampUrl)) {
    throw 'Genel yayın için güvenilir sertifika parmak izi ve RFC 3161 zaman damgası adresi gerekli.'
}
if ($TimestampUrl) {
    $timestampUri = [uri]$TimestampUrl
    if (-not $timestampUri.IsAbsoluteUri -or $timestampUri.Scheme -notin @('http','https') -or $timestampUri.UserInfo -or $timestampUri.Fragment) {
        throw 'Zaman damgası adresi geçersiz.'
    }
}
foreach ($tool in @('node','npm.cmd','cargo')) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "$tool bulunamadı. Node.js, Rust MSVC ve Visual Studio C++ araçlarını kurup yeniden dene."
    }
}
if ($CertificateThumbprint) {
    $cert = Get-Item -LiteralPath "Cert:/CurrentUser/My/$CertificateThumbprint"
    if (-not $cert.HasPrivateKey -or $cert.NotAfter -le (Get-Date)) {
        throw 'Geçerli bir geliştirici sertifikası ve özel anahtar gerekli.'
    }
    if ($PublicRelease -and ($cert.Subject -eq $cert.Issuer -or $cert.NotBefore -gt (Get-Date))) {
        throw 'Geliştirici veya geçersiz sertifikayla genel yayın derlemesi başlatılmadı.'
    }
    if (-not $SignToolPath) {
        $sdk = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits/10/bin'
        $SignToolPath = Get-ChildItem -LiteralPath $sdk -Filter signtool.exe -Recurse -File |
            Where-Object { $_.Directory.Name -eq 'x64' } |
            Sort-Object FullName | Select-Object -Last 1 -ExpandProperty FullName
    }
    if (-not $SignToolPath) { throw 'Windows SDK signtool.exe bulunamadı.' }
}
& npm.cmd ci
if ($LASTEXITCODE -ne 0) { throw 'npm bağımlılık kurulumu başarısız.' }
& npm.cmd test
if ($LASTEXITCODE -ne 0) { throw 'Birim testleri başarısız.' }

function Sign-ProjectBinary([string]$Path) {
    $signature = Get-AuthenticodeSignature -LiteralPath $Path
    if ($signature.SignerCertificate.Thumbprint -eq $CertificateThumbprint -and $signature.Status -ne 'HashMismatch' -and
        (-not $TimestampUrl -or $null -ne $signature.TimeStamperCertificate) -and
        (-not $PublicRelease -or $signature.Status -eq 'Valid')) { return }
    $signArguments = @('sign','/sha1',$CertificateThumbprint,'/fd','SHA256')
    if ($TimestampUrl) { $signArguments += @('/tr',$TimestampUrl,'/td','SHA256') }
    & $SignToolPath @signArguments $Path
    if ($LASTEXITCODE -ne 0) { throw "İmzalama başarısız: $Path" }
    if ($TimestampUrl -and $null -eq (Get-AuthenticodeSignature -LiteralPath $Path).TimeStamperCertificate) {
        throw "İmzaya zaman damgası eklenemedi: $Path"
    }
    if ($PublicRelease) {
        & $SignToolPath verify /pa /all /tw $Path
        if ($LASTEXITCODE -ne 0) { throw "Yayın imzası doğrulanamadı: $Path" }
    }
}

& npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw 'Arayüz derlemesi başarısız.' }
$releaseDirectory = Join-Path $PSScriptRoot 'src-tauri/target/release'
$logPath = Join-Path $PSScriptRoot 'windows-build.log'
$built = $false
for ($attempt = 1; $attempt -le 6; $attempt++) {
    & cargo build --locked --release --manifest-path src-tauri/Cargo.toml --features tauri/custom-protocol *> $logPath
    $buildExit = $LASTEXITCODE
    Get-Content -LiteralPath $logPath -Tail 20
    if ($buildExit -eq 0) { $built = $true; break }
    if (-not $CertificateThumbprint -or $attempt -eq 6) { break }
    if ((Get-Content -LiteralPath $logPath -Raw) -notmatch '4551|E0463') { break }
    # Only sign binaries generated inside this project's target directory.
    $files = @()
    $helpers = Join-Path $releaseDirectory 'build'
    $libraries = Join-Path $releaseDirectory 'deps'
    if (Test-Path -LiteralPath $helpers) {
        $files += @(Get-ChildItem -LiteralPath $helpers -Filter build-script-build.exe -Recurse -File)
    }
    if (Test-Path -LiteralPath $libraries) {
        $files += @(Get-ChildItem -LiteralPath $libraries -Filter '*.dll' -File)
    }
    foreach ($file in $files) { Sign-ProjectBinary $file.FullName }
}
if (-not $built) { throw "Windows derlemesi tamamlanamadı. Günlük: $logPath" }
$executable = Join-Path $releaseDirectory 'discord-asistan-studio.exe'
if (-not (Test-Path -LiteralPath $executable)) { throw 'Beklenen EXE bulunamadı.' }
if ($CertificateThumbprint) { Sign-ProjectBinary $executable }
$outputExecutable = Join-Path $PSScriptRoot 'DiscordAsistan.exe'
Copy-Item -LiteralPath $executable -Destination $outputExecutable -Force
Write-Output $outputExecutable
