# Tailwind CSS standalone CLI (Node.js gerektirmez) ile yerel tailwind.css uretir.
# Kullanim: powershell -ExecutionPolicy Bypass -File .\scripts\build-tailwind.ps1 [-Cli C:\yol\tailwindcss.exe]
# CLI: https://github.com/tailwindlabs/tailwindcss/releases/tag/v3.4.17 (tailwindcss-windows-x64.exe)
param(
  [string]$Cli = ''
)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
if (-not $Cli) {
  $candidate = Join-Path $root 'tailwindcss.exe'
  if (Test-Path $candidate) { $Cli = $candidate }
}
if (-not $Cli -or -not (Test-Path $Cli)) {
  throw 'tailwindcss.exe bulunamadi. -Cli parametresiyle yolunu verin (v3.4.17 onerilir).'
}

Push-Location $root
try {
  # CLI, ilerleme mesajlarini stderr'e yazar; bunlar hata sayilmasin
  $ErrorActionPreference = 'Continue'
  & $Cli -c tailwind.config.js -i tailwind.input.css -o tailwind.css --minify 2>&1 | Out-Null
  $cliExit = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'
  if ($cliExit -ne 0) { throw "Tailwind derlemesi basarisiz (cikis kodu $cliExit)" }
  Write-Output "Uretildi: $(Join-Path $root 'tailwind.css') ($((Get-Item (Join-Path $root 'tailwind.css')).Length) bayt)"
} finally {
  Pop-Location
}
