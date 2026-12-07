$ErrorActionPreference = "Stop"

$repo = "alexander071234/focusloop-pomodoro"
$targetDir = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "[FocusLoop] 최신 클라우드 빌드 APK 확인 중 ($repo)..."
$release = Invoke-RestMethod -Uri "https://api.github.com/repos/$repo/releases/latest" -Headers @{ "Accept" = "application/vnd.github+json" }
$asset = $release.assets | Where-Object { $_.name -like "*.apk" } | Select-Object -First 1

if (-not $asset) {
    Write-Error "릴리스에서 APK 파일을 찾지 못했습니다."
}

$outPath = Join-Path $targetDir $asset.name
Write-Host "[FocusLoop] 다운로드 중: $($asset.name) -> $outPath"
Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $outPath

$sizeMb = [math]::Round((Get-Item $outPath).Length / 1MB, 2)
Write-Host "[FocusLoop] 다운로드 완료! ($sizeMb MB) -> $outPath"
