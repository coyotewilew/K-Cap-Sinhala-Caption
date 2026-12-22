#!/bin/bash
# K-Cap MCP installer for Claude Desktop (macOS) · made by @kalanasw
set -e
SRC="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$HOME/Library/Application Support/K-Cap MCP"
echo "K-Cap MCP installer · made by @kalanasw"
echo

# Claude Desktop does not see Homebrew's PATH, so find node and ffmpeg here
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is needed. Install it with:  brew install node   (or from nodejs.org), then run this again."
  exit 1
fi
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 18 ]; then echo "Node.js 18 or newer is needed (you have $(node -v)). Update it: brew upgrade node"; exit 1; fi
FFMPEG="$(command -v ffmpeg || true)"
if [ -z "$FFMPEG" ]; then echo "⚠ ffmpeg not found. Rendering needs it: brew install ffmpeg  (you can install it later and run this again)."; fi

echo "Copying K-Cap MCP to: $DEST"
mkdir -p "$DEST"
rm -rf "$DEST/js" "$DEST/fonts" "$DEST/mcp.new"
cp -R "$SRC/js" "$DEST/js"
cp -R "$SRC/fonts" "$DEST/fonts"
mkdir -p "$DEST/mcp.new"
for f in package.json package-lock.json server.js render.js setup-claude.js README.md; do
  [ -f "$SRC/mcp/$f" ] && cp "$SRC/mcp/$f" "$DEST/mcp.new/"
done
rm -rf "$DEST/mcp" && mv "$DEST/mcp.new" "$DEST/mcp"
echo "Installing its packages (needs the internet, about a minute)…"
(cd "$DEST/mcp" && npm install --omit=dev --no-audit --no-fund --loglevel=error)

echo
echo "Your keys are saved only in Claude Desktop's settings file on this Mac."
echo "Press Enter to keep a key you saved before, or to skip one."
echo "Get keys (free tier): Gemini at aistudio.google.com -> Get API key; ElevenLabs at elevenlabs.io -> Developers -> API Keys."
echo "No keys? K-Cap still makes captions from an SRT file or your own text."
read -r -s -p "ElevenLabs API key: " EK; echo
read -r -s -p "Gemini API key: " GK; echo
K_CAP_SET_ELEVEN="$EK" K_CAP_SET_GEMINI="$GK" K_CAP_SET_FFMPEG="$FFMPEG" node "$DEST/mcp/setup-claude.js"
unset EK GK

echo
echo "Done. Quit Claude Desktop completely (Cmd+Q) and open it again."
echo "Then ask Claude: \"Check K-Cap status\"."
echo
echo "For Claude Code, run this once (add your keys after -e):"
echo "  claude mcp add k-cap -e ELEVENLABS_API_KEY=... -e GEMINI_API_KEY=... -- \"$(command -v node)\" \"$DEST/mcp/server.js\""
