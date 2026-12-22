# K-Cap MCP installer for Claude Desktop (Windows) - made by @kalanasw
$ErrorActionPreference = 'Stop'
$src = Split-Path -Parent $PSScriptRoot
$dest = Join-Path $env:LOCALAPPDATA 'K-Cap MCP'
Write-Host 'K-Cap MCP installer - made by @kalanasw'
Write-Host ''

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Write-Host 'Node.js is needed. Install it with:  winget install OpenJS.NodeJS.LTS   (or from nodejs.org), then run this again.'
  exit 1
}
$major = [int]((& node -p "process.versions.node.split('.')[0]") | Out-String).Trim()
if ($major -lt 18) { Write-Host "Node.js 18 or newer is needed (you have $(& node -v))."; exit 1 }
$ffmpeg = (Get-Command ffmpeg -ErrorAction SilentlyContinue)
$ffmpegPath = if ($ffmpeg) { $ffmpeg.Source } else { '' }
if (-not $ffmpeg) { Write-Host 'Warning: ffmpeg not found. Rendering needs it: winget install Gyan.FFmpeg  (then run this again).' }

Write-Host "Copying K-Cap MCP to: $dest"
New-Item -ItemType Directory -Force -Path $dest | Out-Null
foreach ($d in 'js', 'fonts', 'mcp') { if (Test-Path (Join-Path $dest $d)) { Remove-Item -Recurse -Force (Join-Path $dest $d) } }
Copy-Item -Recurse (Join-Path $src 'js') (Join-Path $dest 'js')
Copy-Item -Recurse (Join-Path $src 'fonts') (Join-Path $dest 'fonts')
New-Item -ItemType Directory -Force -Path (Join-Path $dest 'mcp') | Out-Null
foreach ($f in 'package.json', 'package-lock.json', 'server.js', 'render.js', 'setup-claude.js', 'README.md') {
  $p = Join-Path (Join-Path $src 'mcp') $f
  if (Test-Path $p) { Copy-Item $p (Join-Path $dest 'mcp') }
}
Write-Host 'Installing its packages (needs the internet, about a minute)...'
Push-Location (Join-Path $dest 'mcp')
& npm.cmd install --omit=dev --no-audit --no-fund --loglevel=error
$ok = $LASTEXITCODE
Pop-Location
if ($ok -ne 0) { Write-Host 'npm install failed. Check your internet connection and run this again.'; exit 1 }

function Read-Key($label) {
  $s = Read-Host -AsSecureString $label
  $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }
}
Write-Host ''
Write-Host "Your keys are saved only in Claude Desktop's settings file on this computer."
Write-Host 'Press Enter to keep a key you saved before, or to skip one.'
Write-Host 'Get keys (free tier): Gemini at aistudio.google.com -> Get API key; ElevenLabs at elevenlabs.io -> Developers -> API Keys.'
Write-Host 'No keys? K-Cap still makes captions from an SRT file or your own text.'
$env:K_CAP_SET_ELEVEN = Read-Key 'ElevenLabs API key'
$env:K_CAP_SET_GEMINI = Read-Key 'Gemini API key'
$env:K_CAP_SET_FFMPEG = $ffmpegPath
& node (Join-Path $dest 'mcp\setup-claude.js')
$ok = $LASTEXITCODE
Remove-Item Env:K_CAP_SET_ELEVEN, Env:K_CAP_SET_GEMINI -ErrorAction SilentlyContinue
if ($ok -ne 0) { exit 1 }

Write-Host ''
Write-Host 'Done. Quit Claude Desktop completely (right-click its icon in the taskbar tray > Quit) and open it again.'
Write-Host 'Then ask Claude: "Check K-Cap status".'
Write-Host ''
Write-Host 'For Claude Code, run this once (add your keys after -e):'
Write-Host "  claude mcp add k-cap -e ELEVENLABS_API_KEY=... -e GEMINI_API_KEY=... -- `"$($node.Source)`" `"$dest\mcp\server.js`""
