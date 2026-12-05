$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new()
function Refresh-ToolsPath {
    $paths = @($env:Path, [Environment]::GetEnvironmentVariable('Path', 'Machine'), [Environment]::GetEnvironmentVariable('Path', 'User'),
        "$env:ProgramFiles\Git\cmd", "$env:ProgramFiles\nodejs", "$env:LOCALAPPDATA\Programs\Git\cmd",
        "$env:LOCALAPPDATA\Programs\nodejs", "$env:LOCALAPPDATA\pnpm", "$env:APPDATA\npm",
        "$env:LOCALAPPDATA\Microsoft\WindowsApps", [Environment]::GetEnvironmentVariable('PNPM_HOME', 'User'))
    $env:Path = ($paths | Where-Object { $_ }) -join ';'
}
function Ensure-Winget {
    if (Get-Command winget.exe -ErrorAction SilentlyContinue) { return }
    $bundle = Join-Path $env:TEMP ('DiscordAsistan-AppInstaller-' + [guid]::NewGuid() + '.msixbundle')
    try {
        Invoke-WebRequest 'https://aka.ms/getwinget' -UseBasicParsing -OutFile $bundle
        Add-AppxPackage -Path $bundle
    } finally { if (Test-Path -LiteralPath $bundle) { Remove-Item -LiteralPath $bundle } }
    Refresh-ToolsPath
    if (-not (Get-Command winget.exe -ErrorAction SilentlyContinue)) { throw 'Windows App Installer kurulamadı. Microsoft Store üzerinden App Installer kurup yeniden dene.' }
}
function Ensure-Package($command, $id) {
    if (Get-Command $command -ErrorAction SilentlyContinue) { return }
    Ensure-Winget
    Write-Output "$id kuruluyor..."
    & winget.exe install --id $id --exact --source winget --accept-package-agreements --accept-source-agreements --silent --disable-interactivity
    Refresh-ToolsPath
    if (-not (Get-Command $command -ErrorAction SilentlyContinue)) { throw "$id kurulamadı (kod: $LASTEXITCODE). Kurulum günlüğünü kontrol edip yeniden dene." }
}
try {
    Refresh-ToolsPath
    if ($env:STUDIO_NEED_GIT -eq '1') { Ensure-Package 'git.exe' 'Git.Git' }
    Ensure-Package 'node.exe' 'OpenJS.NodeJS.LTS'
    $nodeVersion = & node.exe --version
    if ([int]($nodeVersion -replace '^v(\d+).*', '$1') -lt 22) {
        Ensure-Winget
        & winget.exe upgrade --id OpenJS.NodeJS.LTS --exact --source winget --accept-package-agreements --accept-source-agreements --silent --disable-interactivity
        Refresh-ToolsPath
        $nodeVersion = & node.exe --version
        if ([int]($nodeVersion -replace '^v(\d+).*', '$1') -lt 22) { throw 'Node.js 22 veya üzeri gerekli. Node.js LTS güncellemesini tamamlayıp yeniden dene.' }
    }
    if ($env:STUDIO_PNPM_VERSION) {
        $version = $env:STUDIO_PNPM_VERSION
        if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'pnpm sürümü geçersiz.' }
        $prefix = Join-Path $env:APPDATA 'npm'
        $installed = Join-Path $prefix 'node_modules\pnpm\package.json'
        if ((Test-Path -LiteralPath $installed) -and ((Get-Content -LiteralPath $installed -Raw | ConvertFrom-Json).version -eq $version)) { exit 0 }
        $node = (Get-Command node.exe).Source
        $npm = Join-Path (Split-Path $node) 'node_modules\npm\bin\npm-cli.js'
        if (-not (Test-Path -LiteralPath $npm)) { throw 'Node.js npm bileşeni bulunamadı. Node.js LTS kurulumunu onar.' }
        Write-Output "pnpm $version kuruluyor..."
        & $node $npm install --global --prefix $prefix "pnpm@$version" --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) { throw "pnpm kurulamadı (kod: $LASTEXITCODE)." }
    }
    exit 0
} catch { Write-Output $_.Exception.Message; exit 1 }
