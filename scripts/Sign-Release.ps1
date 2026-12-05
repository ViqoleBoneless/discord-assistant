param([Parameter(Mandatory = $true)][string]$ExecutablePath)

$ErrorActionPreference = 'Stop'
$exe = Get-Item -LiteralPath $ExecutablePath
if ($exe.Extension -ne '.exe' -or $exe.VersionInfo.ProductName -ne 'DiscordAsistan' -or
    (Get-AuthenticodeSignature -LiteralPath $exe.FullName).Status -ne 'NotSigned') {
    throw 'İmzalama için temiz bir DiscordAsistan derlemesi gerekli.'
}
$sdk = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits/10/bin'
$signTool = Get-ChildItem -LiteralPath $sdk -Filter signtool.exe -Recurse -File |
    Where-Object { $_.Directory.Name -eq 'x64' } |
    Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
if (-not $signTool) { throw 'Windows SDK SignTool bulunamadı.' }

$scratch = [IO.Directory]::CreateTempSubdirectory('discordasistan-sign-').FullName
$stagedExe = Join-Path $scratch 'DiscordAsistan.exe'
$pfx = Join-Path $scratch 'release.pfx'
$key = [Security.Cryptography.RSA]::Create(3072)
$cert = $null
try {
    $request = [Security.Cryptography.X509Certificates.CertificateRequest]::new(
        'CN=DiscordAsistan Self-Signed Release', $key,
        [Security.Cryptography.HashAlgorithmName]::SHA256,
        [Security.Cryptography.RSASignaturePadding]::Pkcs1
    )
    $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new(
        [Security.Cryptography.X509Certificates.X509KeyUsageFlags]::DigitalSignature, $true
    ))
    $usage = [Security.Cryptography.OidCollection]::new()
    [void]$usage.Add([Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.3'))
    $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($usage, $true))
    $now = [DateTimeOffset]::UtcNow
    $cert = $request.CreateSelfSigned($now.AddMinutes(-5), $now.AddYears(1))
    $password = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24))
    [IO.File]::WriteAllBytes($pfx, $cert.Export([Security.Cryptography.X509Certificates.X509ContentType]::Pfx, $password))

    Copy-Item -LiteralPath $exe.FullName -Destination $stagedExe
    & $signTool sign /fd SHA256 /f $pfx /p $password $stagedExe | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'SignTool imza oluşturamadı.' }
    $signature = Get-AuthenticodeSignature -LiteralPath $stagedExe
    if ($signature.SignerCertificate.Thumbprint -ne $cert.Thumbprint -or
        $signature.Status -notin @('Valid','NotTrusted','UnknownError')) {
        throw 'Oluşturulan imza doğrulanamadı.'
    }

    # Check the embedded signature without adding the certificate to Windows trust stores.
    Add-Type -AssemblyName System.Reflection.Metadata
    Add-Type -AssemblyName System.Security.Cryptography.Pkcs
    $image = [Reflection.PortableExecutable.PEReader]::new([IO.File]::OpenRead($stagedExe))
    try {
        $directory = $image.PEHeaders.PEHeader.CertificateTableDirectory
        $content = $image.GetEntireImage().GetContent($directory.RelativeVirtualAddress, $directory.Size)
        $bytes = [Linq.Enumerable]::ToArray[byte]($content)
        $length = [BitConverter]::ToInt32($bytes, 0)
        if ($length -le 8 -or $length -gt $bytes.Length -or [BitConverter]::ToUInt16($bytes, 6) -ne 2) {
            throw 'EXE imza bloğu geçersiz.'
        }
        $cms = [Security.Cryptography.Pkcs.SignedCms]::new()
        $cms.Decode([byte[]]$bytes[8..($length - 1)])
        $cms.CheckSignature($true)
        if ($cms.SignerInfos.Count -ne 1 -or $cms.SignerInfos[0].Certificate.Thumbprint -ne $cert.Thumbprint) {
            throw 'İmza sertifikası eşleşmiyor.'
        }
    } finally {
        $image.Dispose()
    }

    Copy-Item -LiteralPath $stagedExe -Destination $exe.FullName -Force
    Write-Output $cert.Thumbprint
} finally {
    if ($null -ne $cert) { $cert.Dispose() }
    $key.Dispose()
    foreach ($path in @($stagedExe, $pfx)) {
        if (Test-Path -LiteralPath $path -PathType Leaf) { Remove-Item -LiteralPath $path -Force }
    }
    Remove-Item -LiteralPath $scratch -Force
}
