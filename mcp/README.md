# K-Cap MCP: Sinhala captions inside Claude

Made by **@kalanasw** ([YouTube](https://www.youtube.com/@kalanasw) · [Instagram](https://www.instagram.com/kalanasw)). Free to use and share, not for sale ([CC BY-NC 4.0](../LICENSE)).

K-Cap MCP gives Claude (Claude Desktop or Claude Code) the K-Cap tools, without Premiere. You ask in plain words, and Claude transcribes the video, edits the captions, shows you previews, and saves finished files:

- a **transparent caption video** (ProRes 4444 `.mov` or `.webm`) to put above your video in Premiere, Final Cut, DaVinci Resolve or After Effects;
- or the captions (and a promo end card) **burned into an MP4**, ready to post;
- plus SRT files and Unicode ⇄ FM text.

It uses the same caption styles (P01–P13), power words, fonts and promo end cards as the K-Cap panel.

## Before you start

- **Keys (for transcribing).** Both have a free tier:
  - **Gemini:** [aistudio.google.com](https://aistudio.google.com) → **Get API key** → **Create API key**. A Gemini key alone is enough.
  - **ElevenLabs** (better timing): [elevenlabs.io](https://elevenlabs.io) → sign in → **Developers** (bottom left) → **API Keys** → **Create key**.
  - **No keys?** Everything except transcribing still works: K-Cap makes captions from an SRT file or text you type (`import_captions`), then previews, renders and burns them in.
- **Fonts:** nothing to install. K-Cap comes with Noto Sans Sinhala, a free Unicode Sinhala font. If FM Ganganee or another FM font is installed, K-Cap uses it for the classic look.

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

## Install (Windows)

1. Install Node.js and ffmpeg (once), in PowerShell or Command Prompt:

   ```bash
   winget install OpenJS.NodeJS.LTS
   ```

   ```bash
   winget install Gyan.FFmpeg
   ```

   Then close that window, so the next one finds them.

2. Download K-Cap and unzip it, then double-click **`install\install-mcp-windows.bat`**. It copies K-Cap MCP to `%LOCALAPPDATA%\K-Cap MCP`, installs its packages, asks for your keys (they don't show as you type) and adds K-Cap to Claude Desktop's settings, including the Microsoft Store version of Claude.

3. Quit Claude Desktop completely (right-click its icon by the clock → **Quit**) and open it again. Ask Claude: **"Check K-Cap status"**.

## Your keys

Your keys are stored only in Claude Desktop's settings file on your computer (readable only by you), and are sent only to ElevenLabs and Google. To change a key, run the installer again. Press Enter at a key prompt to keep the saved one.

**Claude Code:** the installer prints a `claude mcp add k-cap …` command. Run it once with your keys.

## What to ask

- "Transcribe ~/Desktop/episode12.mp4 in Sinhala, power words about the story."
- "Show me caption 3 in P10 and P13 for this video."
- "Change caption 4 to … and make කොළඹ the strongest word."
- "Pick the power words again, more of them, emotion."
- "Render the captions in P11, gold and teal, for this video."
- "Burn the P10 captions into short3.mp4 with the SLVLOG promo at the end."
- "Make a Premieres promo for Friday Jan 8th 8PM with ~/Pictures/logo.png and save it as the SLVLOG preset."
- "Pick the hook titles for this video and show me the first one."
- "Make caption 5 a hook: 'RS 750 ට' / 'ගන්න පුළුවන්', big number look, then burn it in with hooks on the right in the lime theme."
- "Burn in with English words in italic, random colours."
- "Convert this to FM: …"
- No keys: "Make captions for ~/Desktop/short3.mp4 from this text: … and burn them in with P13."

Files are saved in **Documents › K-Cap MCP** unless you name another place.

## Tools

| Tool | What it does |
|---|---|
| `kcap_status` | Keys (and where to get them), ffmpeg, fonts and the output folder. |
| `transcribe` | Video or audio file → a `.kcap.json` captions file (ElevenLabs + Gemini, power words: how many and what counts). Quality `auto` uses the best your keys allow. |
| `import_captions` | No key needed: captions from an SRT file, pasted SRT, or plain text (one line per caption, spread over the video). |
| `get_captions`, `edit_captions` | List and change captions: text, times, delete, split again for a style. `*word*` = power word, `**word**` = strongest. |
| `pick_power_words` | Gemini marks the power words again without changing any word. |
| `set_hooks` | Mark hook titles: big animated text for key lines, beside the speaker. `auto` (Gemini, or K-Cap's own rules without a key), `set` (your captions, lines and look: stack, tag, banner, label, steps, price) or `clear`. |
| `export_srt` | SRT in Unicode or FM text. |
| `list_styles`, `list_fonts` | The 9 styles, and the fonts that can draw Sinhala (FM and Unicode) or English. |
| `preview_captions` | A picture of one caption in a style, for you and Claude to check. |
| `render_captions` | Transparent caption video (`.mov` ProRes 4444 or `.webm`), same timing as the source video. |
| `render_promo`, `list_promo_presets` | Animated "Now streaming on" end card with your logo; FM font pairings (`font_pairing`: cinema, royal, teledrama, poster, classic, modern); saved presets. |
| `burn_in` | Captions and/or a promo onto the video → MP4 with the original sound. The captions hide while the promo plays. |
| `to_fm`, `to_unicode` | Sinhala Unicode ⇄ FM text. |

Every style option from the panel is there: colours, spoken-word colour, the bigger strongest word, fonts (or `font_files` for fonts that are not installed), position, size, line spacing and animation speed; English words in italic with their own colour (`english_italic`, `english_color`), `alternate_position`, and the hook options (`hooks`, `hook_side`, `hook_theme` with `random`, `hook_look`, `hook_size`, `hook_height`, and hook fonts: `hook_font_sinhala`, `hook_font_english`, `hook_english_italic`, and `hook_font_pairing`: `auto` (default), `off` or one pair such as `script`, `heavy` or `brush`, which puts an apex/FM display font on the big line and a bold FM font on the others).

## Good to know

- Rendering takes about as long as the video, or less. A 60-second 1080×1920 video is usually done within a minute or two.
- The transparent `.mov` is big (ProRes 4444): that keeps the edges clean in your editor. `.webm` is smaller, but not every editor reads its transparency. CapCut may not keep it, so use `burn_in` there.
- Sinhala is drawn with FM Ganganee / FM Sandhyanee when they are installed, and otherwise with Noto Sans Sinhala, which comes with K-Cap. K-Cap says which one it used. Ask for another with `font_sinhala` (FM or Unicode), or `font_files` for a font file that isn't installed.
- K-Cap MCP runs on your computer (Mac or Windows), so it works in Claude Desktop and Claude Code there, not in claude.ai in a browser or on your phone.

## Test

```bash
cd mcp && npm install && npm test
```

The test runs every tool over MCP with a local stand-in for ElevenLabs and Gemini (no keys, no network) and a generated video.
