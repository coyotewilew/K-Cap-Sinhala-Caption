# K-Cap MCP: Sinhala captions inside Claude

Made by **@kalanasw** ([YouTube](https://www.youtube.com/@kalanasw) · [Instagram](https://www.instagram.com/kalanasw)). Free to use and share, not for sale ([CC BY-NC 4.0](../LICENSE)).

K-Cap MCP gives Claude (Claude Desktop or Claude Code) the K-Cap tools, without Premiere. You ask in plain words, and Claude transcribes the video, edits the captions, shows you previews, and saves finished files:

- a **transparent caption video** (ProRes 4444 `.mov` or `.webm`) to put above your video in Premiere, Final Cut, DaVinci Resolve or After Effects;
- or the captions (and a promo end card) **burned into an MP4**, ready to post;
- plus SRT files and Unicode ⇄ FM text.

It uses the same caption styles (P01–P13), power words, fonts and promo end cards as the K-Cap panel.

## Install (Mac)

1. Install Node.js and ffmpeg (once):

   ```bash
   brew install node ffmpeg
   ```

2. Download K-Cap from [GitHub](https://github.com/coyotewilew/K-Cap-Sinhala-Caption) (**Code › Download ZIP**, unzip it in Downloads and rename the folder to `K-Cap`), then run the installer:

   ```bash
   bash ~/Downloads/K-Cap/install/install-mcp-mac.sh
   ```

   It copies K-Cap MCP to `~/Library/Application Support/K-Cap MCP`, installs its packages, asks for your **ElevenLabs** and **Gemini** keys, and adds K-Cap to Claude Desktop's settings. Your other connectors are kept, and the old settings file is saved next to it as `claude_desktop_config.json.before-k-cap`.

3. Quit Claude Desktop completely (**Cmd+Q**) and open it again. Ask Claude: **"Check K-Cap status"**.

Your keys are stored only in Claude Desktop's settings file on your Mac (readable only by you), and are sent only to ElevenLabs and Google. To change a key, run the installer again. Press Enter at a key prompt to keep the saved one.

**Claude Code:** the installer prints a `claude mcp add k-cap …` command. Run it once with your keys.

## What to ask

- "Transcribe ~/Desktop/episode12.mp4 in Sinhala, power words about the story."
- "Show me caption 3 in P10 and P13 for this video."
- "Change caption 4 to … and make කොළඹ the strongest word."
- "Pick the power words again, more of them, emotion."
- "Render the captions in P11, gold and teal, for this video."
- "Burn the P10 captions into short3.mp4 with the SLVLOG promo at the end."
- "Make a Premieres promo for Friday Jan 8th 8PM with ~/Pictures/logo.png and save it as the SLVLOG preset."
- "Convert this to FM: …"

Files are saved in **Documents › K-Cap MCP** unless you name another place.

## Tools

| Tool | What it does |
|---|---|
| `kcap_status` | Keys, ffmpeg, FM fonts and the output folder. |
| `transcribe` | Video or audio file → a `.kcap.json` captions file (ElevenLabs + Gemini, power words: how many and what counts). |
| `get_captions`, `edit_captions` | List and change captions: text, times, delete, split again for a style. `*word*` = power word, `**word**` = strongest. |
| `pick_power_words` | Gemini marks the power words again without changing any word. |
| `export_srt` | SRT in Unicode or FM text. |
| `list_styles`, `list_fonts` | The 9 styles and the fonts on your Mac. |
| `preview_captions` | A picture of one caption in a style, for you and Claude to check. |
| `render_captions` | Transparent caption video (`.mov` ProRes 4444 or `.webm`), same timing as the source video. |
| `render_promo`, `list_promo_presets` | Animated "Now streaming on" end card with your logo; saved presets. |
| `burn_in` | Captions and/or a promo onto the video → MP4 with the original sound. The captions hide while the promo plays. |
| `to_fm`, `to_unicode` | Sinhala Unicode ⇄ FM text. |

Every style option from the panel is there: colours, spoken-word colour, the bigger strongest word, fonts (or `font_files` for fonts that are not installed), position, size, line spacing and animation speed.

## Good to know

- Rendering takes about as long as the video, or less. A 60-second 1080×1920 video is usually done within a minute or two.
- The transparent `.mov` is big (ProRes 4444): that keeps the edges clean in your editor. `.webm` is smaller, but not every editor reads its transparency. CapCut may not keep it, so use `burn_in` there.
- Sinhala needs the FM font on your Mac. If it is missing, Sinhala shows as plain letters and K-Cap says which font is missing.
- K-Cap MCP runs on your Mac, so it works in Claude Desktop and Claude Code there, not in claude.ai in a browser or on your phone.

## Test

```bash
cd mcp && npm install && npm test
```

The test runs every tool over MCP with a local stand-in for ElevenLabs and Gemini (no keys, no network) and a generated video.
