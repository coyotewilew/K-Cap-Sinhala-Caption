#!/bin/bash
# Installs K-Cap (Sinhala captions for Premiere Pro). Made by @kalanasw. Free to use and share.
set -e
SRC="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$HOME/Library/Application Support/Adobe/CEP/extensions/com.sinhalacaptions.premiere"
echo "K-Cap installer · made by @kalanasw"
echo "Allowing unsigned panels (PlayerDebugMode) ..."
for v in 9 10 11 12 13; do defaults write "com.adobe.CSXS.$v" PlayerDebugMode 1; done
echo "Copying panel to $DEST ..."
rm -rf "$DEST"
mkdir -p "$DEST"
rsync -a --exclude install --exclude tests --exclude .git "$SRC/" "$DEST/"
killall cfprefsd 2>/dev/null || true
echo "Done. Restart Premiere Pro, then open Window > Extensions > K-Cap."
