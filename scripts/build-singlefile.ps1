$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

$indexPath = Join-Path $root 'index.html'
$cssPath   = Join-Path $root 'styles.css'
$tailwindPath = Join-Path $root 'tailwind.css'
$outPath   = Join-Path $root 'Reader_1.3.html'

# Tek dosya surumunun tasinabilir kalmasi icin kutuphaneler CDN'den yuklenir (vendor/ kopyalari web surumu icindir)
$pdfJsCdn = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174'
$jsZipCdn = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js'

$moduleOrder = @(
  'src\core\turkish-text.js',
  'src\core\toc-detector.js',
  'src\core\pdf-extractor.js',
  'src\core\rsvp-engine.js',
  'src\storage\book-store.js',
  'src\ui\fulltext-virtual.js',
  'src\ui\quote-card.js',
  'src\ui\library-view.js',
  'src\ui\bookmarks-view.js',
  'src\ui\calibration-modal.js',
  'src\app.js'
)

$html = [System.IO.File]::ReadAllText($indexPath, [System.Text.Encoding]::UTF8)
$css  = [System.IO.File]::ReadAllText($cssPath, [System.Text.Encoding]::UTF8)
if (-not (Test-Path $tailwindPath)) {
  throw 'tailwind.css yok. Once scripts\build-tailwind.ps1 calistirin.'
}
$tailwindCss = [System.IO.File]::ReadAllText($tailwindPath, [System.Text.Encoding]::UTF8)

$jsBuilder = New-Object System.Text.StringBuilder
[void]$jsBuilder.AppendLine('(() => {')
[void]$jsBuilder.AppendLine("  'use strict';")

foreach ($relPath in $moduleOrder) {
  $fullPath = Join-Path $root $relPath
  $src = [System.IO.File]::ReadAllText($fullPath, [System.Text.Encoding]::UTF8)
  $src = $src.Replace("'./vendor/pdf.worker.min.js'", "'$pdfJsCdn/pdf.worker.min.js'")

  # Strip single- and multi-line ES import statements
  $src = [System.Text.RegularExpressions.Regex]::Replace(
    $src,
    "(?ms)^\s*import\s+[\s\S]*?from\s+['""][^'""]+['""];?\r?\n?",
    ''
  )

  # Strip export keywords on declarations
  $src = [System.Text.RegularExpressions.Regex]::Replace(
    $src,
    '(?m)^export\s+(async\s+function|function|const|let|var)\s+',
    '$1 '
  )

  [void]$jsBuilder.AppendLine("  // --- MODULE: $relPath ---")
  [void]$jsBuilder.AppendLine($src)
}

[void]$jsBuilder.AppendLine('})();')
$bundledJs = $jsBuilder.ToString()

# Strip external PWA links in single-file portable build to avoid file:// missing-asset errors
$html = [System.Text.RegularExpressions.Regex]::Replace($html, "(?m)^\s*<link rel=`"manifest`" href=`"\./manifest\.json`">\r?\n?", '')
$html = [System.Text.RegularExpressions.Regex]::Replace($html, "(?m)^\s*<link rel=`"icon`" type=`"image/svg\+xml`" href=`"\./icon\.svg`">\r?\n?", '')
$html = [System.Text.RegularExpressions.Regex]::Replace($html, "(?m)^\s*<link rel=`"apple-touch-icon`" sizes=`"192x192`" href=`"\./icons/icon-192\.png`">\r?\n?", '')

# Replace local library scripts with CDN copies (single file has no vendor/ folder next to it)
$html = $html.Replace('<script src="./vendor/pdf.min.js"></script>', "<script src=`"$pdfJsCdn/pdf.min.js`"></script>")
$html = $html.Replace('<script src="./vendor/jszip.min.js"></script>', "<script src=`"$jsZipCdn`"></script>")

# Replace external stylesheet links and module script tag with inline blocks
$html = $html.Replace('<link rel="stylesheet" href="./tailwind.css">', "<style>`r`n$tailwindCss`r`n  </style>")
$html = $html.Replace('<link rel="stylesheet" href="./styles.css">', "<style>`r`n$css`r`n  </style>")
$html = $html.Replace('<script type="module" src="./src/app.js"></script>', "<script>`r`n$bundledJs`r`n  </script>")

[System.IO.File]::WriteAllText($outPath, $html, $utf8NoBom)
Write-Output "Built standalone single-file app: $outPath ($((Get-Item $outPath).Length) bytes)"
