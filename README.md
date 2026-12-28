# K-Cap: Sinhala captions for Premiere Pro

Made by **@kalanasw** ([YouTube](https://www.youtube.com/@kalanasw) · [Instagram](https://www.instagram.com/kalanasw)). K-Cap is freeware: free to use and share, not for sale ([CC BY-NC 4.0](LICENSE)).

A Premiere Pro panel that:

1. **Reads the clips on your Timeline** (a whole track or the selected clips, optionally only between In/Out).
2. **Transcribes the speech** (mainly Sinhala) with **ElevenLabs Scribe** and/or **Google Gemini**, then places each caption at the right time in the sequence. Trims, speed changes and the same file used several times are all handled.
3. **Converts Sinhala Unicode ⇄ FM legacy font text** (FM Abhaya, FM Malithi, FM Bindumathi, FM Ganganee, FM Emanee, FM Derana… every font on the FM layout).
4. **Puts the captions on the Timeline** as:
   - a normal **caption track** (from SRT), or
   - **styled caption images** in one of nine looks (P01 Clean Shadow, P02 Soft Box, P04 Bold One-Liner, P05 Word Pill Karaoke, P08 Cinema Bar, P10 Big Pop, P11 Story Stack, P12 Spotlight, P13 Highlighter), in FM fonts or a Unicode Sinhala font, with **power words** in a colour you choose and a soft 0.15 s fade in / 0.12 s fade out.

**Fonts:** K-Cap comes with **Noto Sans Sinhala**, a free Unicode Sinhala font, so Sinhala captions work straight away with no font to install. For the classic look install the FM fonts the styles were designed for: FM Ganganee (P01, P02, P05, P08), FM Sandhyanee (P04, P10–P13) and Poppins (English words), then restart Premiere. When they are installed, K-Cap uses them; when they are not, it uses Noto Sans Sinhala.

Works with Premiere Pro 2022 (22.0) and later on Windows and macOS.

---

## Install

1. Download K-Cap: on this GitHub page press **Code › Download ZIP**, unzip it in your **Downloads** folder and rename the folder `K-Cap-Sinhala-Caption-main` to **`K-Cap`**. Or, in Terminal:

   ```bash
   git clone https://github.com/coyotewilew/K-Cap-Sinhala-Caption.git ~/Downloads/K-Cap
   ```

2. Run the installer:
   - **Windows:** double-click `install\install-windows.bat`
   - **macOS:** in Terminal run `bash install/install-mac.sh`
3. Restart Premiere Pro, then open **Window › Extensions › K-Cap**.

The installers copy the panel to the CEP extensions folder and turn on `PlayerDebugMode`, which lets Premiere load panels that are not signed. To share the panel with others as a signed `.zxp`, sign it with Adobe's `ZXPSignCmd`.

**Optional, recommended: ffmpeg.** If ffmpeg is installed (Windows: `winget install ffmpeg`, macOS: `brew install ffmpeg`), the panel uploads only the part of each clip you actually used, as small mono audio. That is much faster and cheaper than uploading whole video files, and it lets Gemini read formats it can't take directly (MXF, MTS…). Use **Settings › Test** to check it.

## Use: four steps

The panel opens on **1 Setup** the first time.

**1 · Setup**
Paste your **ElevenLabs** key and your **Gemini** key and press **Test** on each. Keys are saved automatically, only on this computer. The checklist shows whether everything is ready: sequence open, keys, ffmpeg.

**2 · Transcribe**
- Choose **A whole track** (the panel picks the audio track with the most clips; change it if your speech is on another one) or **Clips I selected**.
- Language **Sinhala**. Quality **Best** (ElevenLabs timing + Gemini spelling fix), **Fast** or **Gemini only**.
- *More options*: names/places to spell correctly, English words in English or Sinhala letters, only between In/Out.
- Press **Transcribe**. When it finishes, the panel moves to step 3 by itself. A new transcription always replaces the old captions of that sequence.

**3 · Edit**
- Fix any word or time in the box.
- **Power words**: click a word under the box once to make it a power word (power-word colour), twice to make it the **strongest word ★** (drawn 20% bigger in P01–P10), and three times to turn it off.
- In step 2, **Power words** sets how many Gemini marks (*None*, *Fewer*, *Normal*, *More*), and **What counts as important** sets what it looks for: *Facts* (names, numbers, dates, places), *Emotion* (feeling, drama, funny words), *Story* (the twist, reveal or punchline) or *Mix*. Gemini reads the meaning of each line and gives the single strongest word, when one stands out, the ★ level.
- **Pick power words again** (step 3) asks Gemini to mark all the captions again with those settings, without changing any word, for example after you edit the text, change the settings, or used *Fast* (which has no Gemini step). **Undo** puts the previous marks back.
- **⚡ Hook titles**: big, stacked, animated text for the key lines of a video, such as the opening hook, a price, a question to the viewer or a call to action. Press **⚡** on a caption to make it one, or **Pick hook titles** to let Gemini choose them (without a Gemini key K-Cap picks them itself: the first line, numbers, questions, calls to action). Each hook opens a small editor: one line per line, `*word*` for the accent colour, `**word**` for the huge word, and a **look**:

  | Look | What it is |
  |---|---|
  | **Stack** | a small line, an accent line, one huge word, and a brush underline |
  | **Tag** | lines with the last one on a tilted colour tag |
  | **Banner** | the whole title tilted, the middle line on a colour band |
  | **Label** | a small white pill on top, a huge line, a small box below |
  | **Steps** | one or two words a line, colours taking turns |
  | **Big number** | a price or number in its own colour, then a line |

  The lines wipe in one by one as they are spoken (from the word timings), the box labels slide in, the underline draws itself, and the title fades out at the end. The normal caption is hidden while a hook is on screen. If you change the caption's words, the hook is split again by itself.
- *More options*: caption length limits, Split again, Open / Save SRT.

**4 · Style**
- Pick a style. The preview shows your first caption.

  | Style | Look | Best for |
  |---|---|---|
  | **P01 Clean Shadow** | white FM Ganganee 78 px, soft shadow | podcasts, interviews |
  | **P02 Soft Box** | each line on a rounded dark box | bright or busy backgrounds |
  | **P04 Bold One-Liner** | FM Sandhyanee 92 px, one line only | short, punchy reels |
  | **P05 Word Pill Karaoke** | a coloured pill jumps to each spoken word | word-by-word reels |
  | **P08 Cinema Bar** | text centred in a full-width dark bar | film / documentary |
  | **P10 Big Pop** | 1–3 big words, thick black outline, hard shadow, slight tilt; pops in (70% → 112% → 100% in 0.12 s), no fades | bold YouTube-style videos |
  | **P11 Story Stack** | small lead-in words, power words as a big slanted or bold gradient line; words appear as spoken | editorial, storytelling |
  | **P12 Spotlight** | all words dim, the live word white in a pool of light | dramatic, motivational |
  | **P13 Highlighter** | a marker box goes behind each word as it is spoken (two line colours) | tutorials, explainers |

  P11, P12 and P13 use **two video tracks** (for example V2 and V3): each word is its own image and fades in over the one before, so only the new word appears.

- **Colours**: one colour for **power words** (default yellow #FFCC2E) and one for the **word being spoken** (default green #3DDC84), each from the swatches or any colour with the last swatch. Untick **Colour each word as it is spoken** to colour only the power words. When a power word is being spoken it shows the spoken-word colour. In P05 the spoken-word colour is the pill. With the spoken word on, each word becomes its own image, so the colour moves with the speech; the fade (or P10's pop) happens once per caption.
- **English words in italic with their own colour**: English words in Sinhala captions (Subtitle, Premiere Pro…) are drawn in italic in a colour of their own.
- **🎲 Random colours**: a new colour theme (Gold, Lime, Fire, Ice, Pink, Red) for the hook titles, with matching power-word, spoken-word and English-word colours.
- **Hook titles** card: turn hooks on or off, **Side** (Auto, Left, Center, Right: put the hook beside the speaker; Auto is right on wide videos and center on vertical ones), **Colour theme** (or *Random*: a new theme for every hook), the look for hooks without their own, **Hook size** and **Hook height**, **Font combination** (new in 1.8.0, default *Auto*): the big line of a hook gets a stylised apex or FM display font and the other lines a bold FM font (FM Samantha, Basuru, Sandhyanee, Ganganee or Gemunu), with matching English fonts. *Auto* gives each look one of its matching pairs, so different hooks get different styles and the same hook always looks the same; you can also pick one pair (Script, Marker, Heavy, Festive, Casual, Brush, Bold, Slab, Poster, Italic, Calligraphy, Soft) or *Off*. K-Cap uses the fonts installed on your computer and does not include them: a font that is missing is shown in the menu, and the next font on the pair's list is used. Fonts whose names start with `apex` use the FM key layout and are converted like FM fonts. And **Hook fonts**: a Sinhala font (FM or Unicode) and an English font just for hooks, for example a heavier Sinhala font or a serif English font, with English words in italic or upright (default: the caption fonts, italic). Tick **Show a hook in the preview** to see it. Hooks work on vertical (9:16) and wide videos: on vertical ones *Auto* puts them in the center, about a third of the way down, inside the safe area.
- Press **Add captions to the video**. Each caption becomes a transparent PNG (saved in *Documents › K-Cap Renders*) placed on an empty video track with the fades already keyed. Each hook title is drawn frame by frame and placed as one image-sequence clip on the same track, where its caption would have been.
- **Position**: *Style default*, *Top*, *Center* or *Bottom*, or the **Vertical position** slider. You can also drag the caption up or down on the preview.
- **Size & spacing**: **Size** (50–200%), **Line spacing** (60–180%) and **Animation speed** (50–200%: how fast captions fade, pop and change words; hooks too). **Every other caption a little higher** moves every second caption up, so the lines don't sit in the same place all the time. The preview updates as you drag, and stays at the top of the panel while you scroll.
- **Guides** (preview only, never added to the video): the safe area as a dashed line, and roughly where **TikTok**, **Reels** or **Shorts** put their buttons and text on a 9:16 video. K-Cap warns you when the caption sits under them.
- **Fonts**: pick any FM font found on your computer for Sinhala, or a Unicode Sinhala font (Noto Sans Sinhala comes with K-Cap; Iskoola Pota and others are listed when installed), and any font for English words (default Poppins). If FM Ganganee isn't installed, the panel picks the first FM font it finds, or Noto Sans Sinhala when there is none. **Add a font file…** loads a .ttf/.otf straight from a folder, without installing it, and remembers it. To change the font later, pick a new one and press **Add captions to the video** again: the old captions on that track are replaced.
- *Advanced*: which track and whether to remove old captions there.

**Tools**: Unicode ⇄ FM converter and adding a plain Premiere caption track (SRT).

---

## Promo end card (Promo tab)

For "Now streaming on…" end cards on your Shorts: text above your logo, the logo, a date/time line and an optional badge, all animated.

- **Template**: *Now streaming*, *Streaming from*, *Premieres* or *Custom* fills in starter text. **Presets** save your whole look (logo, fonts, colours, animation) under a name.
- **Logo**: *Choose logo…* (a transparent PNG works best), **Logo size**, and **Logo position**. You can also drag on the preview; the text moves with the logo.
- **Text**: three lines (leave one empty to hide it). Sinhala in Unicode is converted for an FM font, or drawn as it is with a Unicode font such as Noto Sans Sinhala. Lines too long for the frame shrink to fit.
- **Font pairing**: ready-made FM font combinations, each with a display font for the top line and a second font for the line below and the badge, plus matching English fonts, a bigger top line, spacing and colour:
  *Cinema* (FM Derana + FM Malithi), *Royal* (FM Samantha + FM Ganganee), *Teledrama* (FM Gemunu + FM Abhaya), *Poster* (FM Arjunn + FM Emanee), *Classic print* (FM Ganganee + FM Malithi) and *Modern* (FM Bindumathi + FM Basuru). The menu says when an FM font is not installed; install it, or pick another font by hand (that switches the pairing to *Custom*).
- **Font & look**: Sinhala and English fonts for the top line and for the line below & badge, **Top line size**, small capitals, shadow, text size, letter spacing, gap between text and logo, and text colour.
- **Animation**: text in (*Letters rise*, *Fade*, *Wipe*, *Typewriter*), logo in (*Scale + shine*, *Fade*, *Pop*), and background (*None* shows your video behind, *Dark fade*, *Gold dust*, or your own *Image*). **Animation speed**, and **Stays on screen** for the length. Everything fades out in the last 0.4 s.
- **Add promo to the video**: *At the end* (the promo ends where the sequence ends) or *At the playhead*, on an empty video track. K-Cap draws every frame as a PNG (Documents › K-Cap Renders › Promo …), and Premiere imports them as **one image-sequence clip** at the sequence frame rate.

## Use it inside Claude (K-Cap MCP)

K-Cap also works without Premiere, from Claude Desktop or Claude Code: transcribe, edit, preview, render transparent caption videos, burn captions and promos into MP4s, and convert Unicode ⇄ FM, all by asking in plain words. Install it on a Mac with `bash ~/Downloads/K-Cap/install/install-mcp-mac.sh`, or on Windows by double-clicking `install\install-mcp-windows.bat`. No API key? It can still make captions from an SRT file or your own text. See [mcp/README.md](mcp/README.md).

## How it works

| Part | File |
|---|---|
| Panel UI and flow | `index.html`, `css/style.css`, `js/main.js` |
| ElevenLabs / Gemini / ffmpeg (runs in the panel's Node.js) | `js/api.js` |
| Timeline mapping, caption splitting, SRT | `js/captions.js` |
| P01–P08 caption styles (drawing the images) | `js/styles.js` |
| Unicode ⇄ FM converter | `js/fmconvert.js` |
| Premiere scripting (ExtendScript) | `jsx/host.jsx` |
| Panel manifest | `CSXS/manifest.xml` |

- ElevenLabs: `POST /v1/speech-to-text` with word timestamps; audio events and spacing are dropped.
- Gemini: the file goes through the resumable File API, then `generateContent` returns timed segments as JSON (response schema). The uploaded file is deleted afterwards.
- Source time → sequence time: `sequenceTime = clip.start + (sourceTime − clip.inPoint) / speed`, keeping only words inside the clip's trim.
- Captions are drawn on a canvas at the sequence's frame size (layout from a 1080×1920 spec, scaled to fit), imported and placed with `overwriteClip`, then given opacity keyframes.

## Tests

```bash
npm test
```

These cover the FM converter (round trips and known spellings), timeline mapping, caption splitting, SRT, caption styles and power words, and the ElevenLabs/Gemini request format (with a fake network). They also run `host.jsx` against a mock of Premiere's scripting objects.

## Limitations and tips

- **Reversed clips** are skipped. **Time-remapped** clips use their basic speed only.
- **Gemini only** timings are less precise than ElevenLabs. For tight reel captions use an ElevenLabs engine.
- If **"Add as caption track"** fails on an older Premiere, the SRT is still imported into the *K-Cap* bin, so drag it onto the timeline.
- If the preview shows Latin letters like `wdhqfndajka`, the chosen FM font isn't installed: pick another FM font under **Fonts**, add the font file, or choose **Noto Sans Sinhala (comes with K-Cap)**.
- If the panel shows **"Premiere returned: EvalScript error"**, open `http://localhost:8088` in Chrome while the panel is open to see the panel's console (enabled by the `.debug` file).
- Adobe is moving Premiere panels to UXP. CEP panels like this one still load in current versions.

## Credits

Noto Sans Sinhala (`fonts/NotoSansSinhala-Bold.ttf`) is © The Noto Project Authors, under the SIL Open Font License 1.1 (`fonts/OFL.txt`).

The FM glyph table is from Pandukabhaya (akuruAI, MIT) and the UCSC LTRL converter (MIT), through `legacy-fonts-to-unicode` (MIT). Notices are in `js/fmconvert.js`. `js/lib/CSInterface.js` is © Adobe, from Adobe-CEP/CEP-Resources.

## Licence

K-Cap © 2026 @kalanasw is licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/): you may use, share and change it for free with credit to @kalanasw, but not sell it or use it commercially. The MIT-licensed FM converter parts and Adobe's `CSInterface.js` keep their own licences. See [LICENSE](LICENSE).
