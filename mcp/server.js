#!/usr/bin/env node
/*
 * K-Cap MCP server by @kalanasw: Sinhala captions, Unicode <-> FM conversion and
 * promo end cards, for Claude (Claude Desktop, Claude Code, any MCP client).
 * Keys come from the environment: ELEVENLABS_API_KEY and GEMINI_API_KEY.
 * Files are written to ~/Documents/K-Cap MCP unless a tool is given another path.
 */
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');
const R = require('./render.js');

const ROOT = path.join(__dirname, '..');
const C = require(path.join(ROOT, 'js/captions.js'));
const api = require(path.join(ROOT, 'js/api.js'))(require);
const { ST, PR, FM } = R;
const VERSION = require('./package.json').version;

const OUT_DIR = process.env.K_CAP_OUTPUT_DIR || path.join(os.homedir(), 'Documents', 'K-Cap MCP');
const KEYS = () => ({
  eleven: process.env.ELEVENLABS_API_KEY || process.env.K_CAP_ELEVENLABS_KEY || '',
  gemini: process.env.GEMINI_API_KEY || process.env.K_CAP_GEMINI_KEY || ''
});
const MODELS = { eleven: process.env.K_CAP_ELEVENLABS_MODEL || 'scribe_v2', gemini: process.env.K_CAP_GEMINI_MODEL || 'gemini-2.5-flash' };
const PRESETS = path.join(OUT_DIR, 'promo-presets.json');

// ------------------------------------------------------------------ helpers

const home = (p) => (p && p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);
function absFile(p, what) {
  const f = path.resolve(home(String(p || '')));
  if (!p || !fs.existsSync(f)) throw new Error((what || 'File') + ' not found: ' + p);
  return f;
}
function outPath(given, base, ext) {
  if (given) {
    const f = path.resolve(home(given));
    fs.mkdirSync(path.dirname(f), { recursive: true });
    return path.extname(f) ? f : f + ext;
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  return path.join(OUT_DIR, base.replace(/[^\w\u0D80-\u0DFF .-]+/g, '_').slice(0, 60) + ' ' + stamp + ext);
}
function ffmpeg() {
  const f = api.findFfmpeg(process.env.K_CAP_FFMPEG);
  if (!f) throw new Error('ffmpeg was not found. On a Mac install it with: brew install ffmpeg (or set K_CAP_FFMPEG to its path).');
  return f;
}
const text = (t) => ({ content: [{ type: 'text', text: t }] });
function fail(e) { return { isError: true, content: [{ type: 'text', text: (e && e.message) || String(e) }] }; }
const fmtT = (s) => { const m = Math.floor(s / 60), x = s - m * 60; return m + ':' + (x < 10 ? '0' : '') + x.toFixed(2); };

function progressFn(extra) {
  const token = extra && extra._meta && extra._meta.progressToken;
  let last = 0;
  return (f, message) => {
    if (token === undefined || Date.now() - last < 500) return;
    last = Date.now();
    extra.sendNotification({ method: 'notifications/progress', params: { progressToken: token, progress: Math.round(f * 1000) / 10, total: 100, message } }).catch(() => {});
  };
}
function tool(name, def, fn) {
  server.registerTool(name, def, async (args, extra) => { try { return await fn(args || {}, extra); } catch (e) { return fail(e); } });
}

// ------------------------------------------------------------------ captions files

function splitOpts(style, o) {
  const maxDur = o.max_seconds || 5;
  if (style === 'P10') return { wordsPerCaption: 3, maxChars: 22, maxDuration: Math.min(maxDur, 2.5) };
  if (style === 'P11') return { wordsPerCaption: 6, maxChars: 34, maxDuration: Math.min(maxDur, 3.5) };
  if (style === 'P12' || style === 'P13') return { wordsPerCaption: 4, maxChars: 26, maxDuration: Math.min(maxDur, 3) };
  return { wordsPerCaption: 0, maxChars: style === 'P04' ? 30 : (o.max_chars || 60), maxDuration: maxDur };
}
function buildCaps(words, style, o) {
  const caps = C.fixTiming(C.groupWords(words, splitOpts(style, o || {})), { minDuration: 0.7 });
  caps.forEach((c) => { c.text = ST.normalizeMarks(c.text).replace(/ \| /g, ' '); });
  return caps;
}
const group = (s) => (s === 'P04' || s === 'P10' || s === 'P11' ? s : s === 'P12' || s === 'P13' ? 'four' : 'normal');
function loadCaps(file) {
  const f = absFile(file, 'Captions file');
  const d = JSON.parse(fs.readFileSync(f, 'utf8'));
  if (!d || !Array.isArray(d.captions)) throw new Error('This is not a K-Cap captions file: ' + file);
  return { file: f, data: d };
}
function saveCaps(file, data) { data.updated = new Date().toISOString(); fs.writeFileSync(file, JSON.stringify(data, null, 1)); return file; }
function listCaps(caps, max) {
  const lines = caps.slice(0, max || 400).map((c, i) => (i + 1) + '. [' + fmtT(c.start) + ' - ' + fmtT(c.end) + '] ' + c.text);
  if (caps.length > lines.length) lines.push('… ' + (caps.length - lines.length) + ' more');
  return lines.join('\n');
}
/** Captions split for the style they will be drawn in (as the panel does when the style changes). */
function capsForStyle(data, style, keep) {
  if (keep || group(data.splitFor || 'P01') === group(style)) return data.captions;
  return buildCaps(C.capsToWords(data.captions), style, data.split || {});
}

// ------------------------------------------------------------------ style options

const STYLE_IDS = ST.ORDER;
const STYLE_COLOURS = { P11: ['#F2B92E', '#36B9CF'], P12: ['#FFB347', '#FFB347'], P13: ['#F5DC4C', '#EE8FB4'] };
const POSITIONS = { top: 0.2, center: 0.5, bottom: 0.75 };
const colour = z.string().regex(/^#?[0-9a-fA-F]{6}$/, 'a colour like #FFCC2E').optional();
const styleShape = {
  style: z.enum(STYLE_IDS).default('P01').describe('Caption style, see list_styles. P11-P13 animate word by word.'),
  power_color: colour.describe('Power-word colour (P11: big line colour, P12: light colour, P13: marker colour of line 1).'),
  spoken_color: colour.describe('Colour of the word being spoken (P11: second big-line colour, P13: marker colour of line 2, P05: the pill).'),
  color_spoken_word: z.boolean().default(true).describe('Colour each word as it is spoken (P01, P02, P04, P08, P10).'),
  strongest_bigger: z.boolean().default(true).describe('Draw the strongest word (**word**) 20% bigger.'),
  font_sinhala: z.string().optional().describe('FM font for Sinhala, e.g. "FM Ganganee". Default: the style\'s own.'),
  font_english: z.string().optional().describe('Font for English words. Default Poppins.'),
  font_files: z.array(z.string()).optional().describe('Extra .ttf/.otf files to use without installing them.'),
  position: z.union([z.enum(['default', 'top', 'center', 'bottom']), z.number().min(5).max(95)]).default('default').describe('Vertical position: a preset, or 5-95 (% down the frame).'),
  size: z.number().min(50).max(200).default(100).describe('Caption size in %.'),
  line_spacing: z.number().min(60).max(180).default(100).describe('Line spacing in %.'),
  animation_speed: z.number().min(50).max(200).default(100).describe('Fade, pop and word-change speed in %. 200 = twice as fast.'),
  keep_split: z.boolean().default(false).describe('Keep the captions as they are split now, even if the style prefers shorter ones.')
};
const hex = (c) => (c ? (c[0] === '#' ? c : '#' + c).toUpperCase() : null);

function styleOptions(a) {
  const style = a.style || 'P01', st = ST.STYLES[style], dflt = STYLE_COLOURS[style] || ['#FFCC2E', '#3DDC84'];
  const fontList = safeFonts();
  for (const f of a.font_files || []) R.registerFontFile(absFile(f, 'Font file'), (api.fontFamilies(absFile(f))[0]) || undefined);
  const fonts = { latin: a.font_english || 'Poppins' };
  STYLE_IDS.forEach((id) => { fonts[id] = a.font_sinhala || ST.STYLES[id].font; });
  R.registerFonts(fontList, [fonts[style], fonts.latin]);
  const pos = a.position === undefined || a.position === 'default' ? null : typeof a.position === 'number' ? a.position / 100 : POSITIONS[a.position];
  return {
    style, hlColor: hex(a.power_color) || dflt[0], spokenColor: hex(a.spoken_color) || dflt[1],
    spoken: !!st.karaoke || (a.color_spoken_word !== false && !st.special), speed: (a.animation_speed || 100) / 100,
    posY: pos, scale: (a.size || 100) / 100, lineSpacing: (a.line_spacing || 100) / 100, strongBig: a.strongest_bigger !== false, fonts,
    missing: R.missingFonts([fonts[style], fonts.latin])
  };
}
let fontCache = null;
function safeFonts() { if (!fontCache) { try { fontCache = api.listFonts(); } catch (e) { fontCache = []; } } return fontCache; }
function fontWarning(o) {
  return o.missing.length ? '\n⚠ Not on this computer: ' + o.missing.join(', ') + '. Sinhala will show as plain letters. Install the font, pass font_files, or choose another with list_fonts.' : '';
}

// ------------------------------------------------------------------ server

const server = new McpServer({ name: 'k-cap', version: VERSION }, {
  instructions: [
    'K-Cap makes Sinhala captions for videos: transcribe a video (ElevenLabs + Gemini), edit the captions, then render them as a transparent caption video for any editor, or burn them into the video.',
    'Workflow: transcribe -> (get_captions / edit_captions / pick_power_words) -> preview_captions -> render_captions or burn_in. A captions file (.kcap.json) holds the captions between steps.',
    'Caption text markup: *word* = power word (coloured), **word** = the strongest word (bigger). Sinhala is typed in Unicode; K-Cap converts it to FM for the FM fonts.',
    'render_promo makes "Now streaming on" end cards with a logo. Rendering takes time (about real time or a little more); tell the user where the file was saved.',
    'Always show the user preview images when you make them, and ask before long renders of long videos.'
  ].join('\n')
});

tool('kcap_status', {
  title: 'K-Cap status',
  description: 'Check what K-Cap can do on this computer: API keys, ffmpeg, FM fonts and where files are saved. Call this first if something fails.',
  inputSchema: {}
}, async () => {
  const k = KEYS(), ff = api.findFfmpeg(process.env.K_CAP_FFMPEG), fonts = safeFonts();
  const fm = fonts.filter((f) => api.isFMFont(f.family, f.file)).map((f) => f.family);
  return text([
    'K-Cap MCP ' + VERSION + ' by @kalanasw',
    'ElevenLabs key: ' + (k.eleven ? 'set' : 'MISSING (set ELEVENLABS_API_KEY)'),
    'Gemini key: ' + (k.gemini ? 'set' : 'MISSING (set GEMINI_API_KEY)'),
    'ffmpeg: ' + (ff || 'MISSING (brew install ffmpeg). Needed for rendering and burn-in.'),
    'FM fonts found: ' + (fm.length ? [...new Set(fm)].slice(0, 30).join(', ') : 'none (install FM fonts or pass font_files)'),
    'Output folder: ' + OUT_DIR
  ].join('\n'));
});

tool('to_fm', {
  title: 'Sinhala Unicode to FM',
  description: 'Convert Sinhala Unicode text to FM legacy-font text (FM Abhaya, FM Ganganee, FM Malithi … keyboard layout).',
  inputSchema: { text: z.string() }
}, async (a) => text(FM.fromUnicode(a.text)));

tool('to_unicode', {
  title: 'FM to Sinhala Unicode',
  description: 'Convert FM legacy-font text (e.g. "wdhqfndajka") back to Sinhala Unicode.',
  inputSchema: { text: z.string() }
}, async (a) => text(FM.toUnicode(a.text)));

tool('list_styles', {
  title: 'List caption styles',
  description: 'The caption styles K-Cap can draw, with what each one is for and what its two colours do.',
  inputSchema: {}
}, async () => text(STYLE_IDS.map((id) => {
  const s = ST.STYLES[id];
  const cols = s.special === 'stack' ? 'power_color/spoken_color = the two big-line colours' : s.special === 'spot' ? 'power_color = the light' : s.special === 'marker' ? 'power_color/spoken_color = marker colours of line 1/2'
    : s.karaoke ? 'spoken_color = the word pill' : 'power_color = power words, spoken_color = word being spoken';
  return id + ' ' + s.name + ': ' + s.use + '. Default font ' + s.font + '. ' + cols + '.';
}).join('\n')));

tool('list_fonts', {
  title: 'List fonts',
  description: 'Fonts installed on this computer: FM fonts for Sinhala and other fonts for English.',
  inputSchema: { kind: z.enum(['fm', 'other', 'all']).default('fm') }
}, async (a) => {
  const all = safeFonts(), fm = (f) => api.isFMFont(f.family, f.file);
  const pick = all.filter((f) => a.kind === 'all' || (a.kind === 'fm' ? fm(f) : !fm(f)));
  const names = [...new Set(pick.map((f) => f.family))].sort();
  return text(names.length ? names.join('\n') : 'No fonts of that kind found.');
});

tool('transcribe', {
  title: 'Transcribe a video to captions',
  description: 'Listen to the speech in a video or audio file and make timed captions (mainly Sinhala). Saves a .kcap.json captions file and returns the captions. Gemini marks power words: *word* and **strongest**.',
  inputSchema: {
    file: z.string().describe('Path of the video or audio file.'),
    language: z.enum(['si', 'en', 'ta', 'auto']).default('si'),
    quality: z.enum(['best', 'fast', 'gemini']).default('best').describe('best = ElevenLabs timing + Gemini spelling fix; fast = ElevenLabs only (no power words); gemini = Gemini only.'),
    power_words: z.enum(['none', 'fewer', 'normal', 'more']).default('normal'),
    important: z.enum(['facts', 'emotion', 'story', 'mix']).default('facts').describe('What counts as important for power words.'),
    context: z.string().optional().describe('Names, places or brands said in the video, to spell them right.'),
    english_words: z.enum(['english', 'sinhala']).default('english').describe('Write English words in English letters or in Sinhala letters.'),
    start: z.number().min(0).optional().describe('Only from this second.'),
    end: z.number().optional().describe('Only up to this second.'),
    style: z.enum(STYLE_IDS).default('P01').describe('Split the captions for this style (P10 and P11-P13 use short captions).'),
    max_chars: z.number().min(8).max(120).optional(), max_seconds: z.number().min(0.5).max(15).optional(),
    output: z.string().optional().describe('Where to save the captions file (default: K-Cap MCP folder).')
  }
}, async (a, extra) => {
  const prog = progressFn(extra), k = KEYS(), file = absFile(a.file, 'Video');
  const engine = a.quality === 'fast' ? 'eleven' : a.quality === 'gemini' ? 'gemini' : 'eleven+gemini';
  if (engine !== 'gemini' && !k.eleven) throw new Error('No ElevenLabs key: set ELEVENLABS_API_KEY in the MCP settings, or use quality "gemini".');
  if (engine !== 'eleven' && !k.gemini) throw new Error('No Gemini key: set GEMINI_API_KEY in the MCP settings, or use quality "fast".');
  const o = { language: a.language, englishWords: a.english_words, context: a.context || '', powerAmount: a.power_words, powerKind: a.important, markPowerWords: a.power_words !== 'none', maxChars: a.max_chars || 40 };
  const ff = api.findFfmpeg(process.env.K_CAP_FFMPEG);
  const start = a.start || 0;
  let end = a.end, src = file;
  if (ff) {
    if (end === undefined) { try { end = R.probe(ff, file).duration || undefined; } catch (e) { /* audio only */ } }
    prog(0.03, 'Preparing audio');
    src = await api.extractAudio(ff, file, start, (end || 36000) - start);
  }
  const key = api.cacheKey([api.fileStamp(file), start, end, engine, engine === 'gemini' ? MODELS.gemini : MODELS.eleven, o.language, o.englishWords, o.context, engine === 'gemini' && o.markPowerWords && o.powerAmount + '/' + o.powerKind]);
  let words = (api.cacheGet(key) || {}).words;
  const onProg = (f) => prog(0.05 + f * 0.6, f < 1 ? 'Uploading' : 'Listening to the speech');
  if (!words) {
    if (engine === 'gemini') {
      const segs = await api.geminiTranscribe(src, { apiKey: k.gemini, model: MODELS.gemini, language: o.language, englishWords: o.englishWords, context: o.context, maxChars: o.maxChars, markPowerWords: o.markPowerWords, powerAmount: o.powerAmount, powerKind: o.powerKind }, onProg);
      words = C.segmentsToWords(segs);
    } else {
      const keyterms = o.context.split(/[,،\n]/).map((s) => s.trim()).filter((s) => s && s.length < 50);
      words = (await api.elevenLabsTranscribe(src, { apiKey: k.eleven, model: MODELS.eleven, language: o.language, keyterms }, onProg)).words;
    }
    if (words.length) api.cachePut(key, { words });
  }
  // file times (the audio was cut from `start` with ffmpeg; without ffmpeg keep only the range)
  words = words.map((w) => Object.assign({}, w, { start: w.start + (ff ? start : 0), end: w.end + (ff ? start : 0) }))
    .filter((w) => w.end > start && (end === undefined || w.start < end));
  if (!words.length) throw new Error('No speech was heard. Check the file and the language.');
  let note = '';
  if (engine === 'eleven+gemini') {
    prog(0.75, 'Fixing Sinhala spelling with Gemini');
    const lines = C.groupWords(words, { maxChars: 80, maxDuration: 10, wordsPerCaption: 0 });
    for (let i = 0; i < lines.length; i += 120) {
      const chunk = lines.slice(i, i + 120);
      try {
        const fixed = await api.geminiProofread(chunk.map((l) => l.text), { apiKey: k.gemini, model: MODELS.gemini, englishWords: o.englishWords, context: o.context, markPowerWords: o.markPowerWords, powerAmount: o.powerAmount, powerKind: o.powerKind });
        chunk.forEach((l, j) => { l.text = fixed[j]; });
      } catch (e) { note = '\nNote: the Gemini spelling check was skipped for some lines: ' + e.message; }
    }
    words = C.capsToWords(lines);
  }
  const split = { max_chars: a.max_chars, max_seconds: a.max_seconds };
  const caps = buildCaps(words, a.style, split);
  const out = outPath(a.output, path.basename(file, path.extname(file)), '.kcap.json');
  saveCaps(out, { kcap: 1, source: file, language: a.language, created: new Date().toISOString(), splitFor: a.style, split, captions: caps });
  prog(1, 'Done');
  return text('Captions file: ' + out + '\n' + caps.length + ' captions:\n' + listCaps(caps) + note);
});

tool('get_captions', {
  title: 'Show captions',
  description: 'List the captions in a captions file, numbered, with times and power-word markup.',
  inputSchema: { captions_file: z.string() }
}, async (a) => { const { file, data } = loadCaps(a.captions_file); return text(file + '\n' + listCaps(data.captions, 2000)); });

tool('edit_captions', {
  title: 'Edit captions',
  description: 'Change caption text or times, delete captions, or split them again for a style. Numbers are from get_captions (1 = first) and refer to the list before this call. Text may use *power* and **strongest** markup.',
  inputSchema: {
    captions_file: z.string(),
    edits: z.array(z.object({
      number: z.number().int().min(1),
      text: z.string().optional(), start: z.number().optional(), end: z.number().optional(), delete: z.boolean().optional()
    })).default([]),
    resplit_for_style: z.enum(STYLE_IDS).optional().describe('Split all captions again for this style, keeping words and power words.')
  }
}, async (a) => {
  const { file, data } = loadCaps(a.captions_file), caps = data.captions, gone = new Set(), errs = [];
  for (const e of a.edits) {
    const c = caps[e.number - 1];
    if (!c) { errs.push('No caption ' + e.number); continue; }
    if (e.delete) { gone.add(c); continue; }
    if (e.text !== undefined) {
      const before = c.text.replace(/\*+/g, '').split(/\s+/).join(' '), after = e.text.replace(/\*+/g, '').split(/\s+/).join(' ');
      c.text = ST.normalizeMarks(e.text.trim());
      if (before !== after) delete c.words; // new words: their timing is shared out over the caption
    }
    if (e.start !== undefined) c.start = e.start;
    if (e.end !== undefined) c.end = e.end;
    if (c.end <= c.start) errs.push('Caption ' + e.number + ' ends before it starts');
  }
  data.captions = caps.filter((c) => !gone.has(c)).sort((x, y) => x.start - y.start);
  if (a.resplit_for_style) { data.captions = buildCaps(C.capsToWords(data.captions), a.resplit_for_style, data.split || {}); data.splitFor = a.resplit_for_style; }
  saveCaps(file, data);
  return text((errs.length ? '⚠ ' + errs.join('; ') + '\n' : '') + 'Saved ' + data.captions.length + ' captions:\n' + listCaps(data.captions));
});

tool('pick_power_words', {
  title: 'Pick power words again',
  description: 'Ask Gemini to mark the power words of all captions again (how many and what counts as important), without changing any word.',
  inputSchema: {
    captions_file: z.string(),
    power_words: z.enum(['none', 'fewer', 'normal', 'more']).default('normal'),
    important: z.enum(['facts', 'emotion', 'story', 'mix']).default('facts'),
    context: z.string().optional()
  }
}, async (a) => {
  const { file, data } = loadCaps(a.captions_file);
  const withLevels = (t, lv) => { let n = 0; return ST.parse(t).map((l) => l.map((w) => ST.mark(w.text, lv[n++] || 0)).join(' ')).join(' | '); };
  if (a.power_words === 'none') { data.captions.forEach((c) => { c.text = withLevels(c.text, []); }); saveCaps(file, data); return text('Removed all power words.\n' + listCaps(data.captions)); }
  const k = KEYS();
  if (!k.gemini) throw new Error('No Gemini key: set GEMINI_API_KEY in the MCP settings.');
  let changed = 0, kept = 0;
  for (let i = 0; i < data.captions.length; i += 120) {
    const chunk = data.captions.slice(i, i + 120);
    const res = await api.geminiPowerWords(chunk.map((c) => ST.plain(c.text)), { apiKey: k.gemini, model: MODELS.gemini, powerAmount: a.power_words, powerKind: a.important, context: a.context || '' });
    res.forEach((line, j) => {
      if (line === null) { kept++; return; }
      const next = withLevels(chunk[j].text, ST.parse(line).flat().map((w) => w.hl));
      if (next !== chunk[j].text) changed++;
      chunk[j].text = next;
    });
  }
  saveCaps(file, data);
  return text('New power words in ' + changed + ' captions' + (kept ? ' (' + kept + ' kept as they were)' : '') + '.\n' + listCaps(data.captions));
});

tool('export_srt', {
  title: 'Save captions as SRT',
  description: 'Save the captions as an .srt subtitle file, in Unicode or FM text.',
  inputSchema: { captions_file: z.string(), encoding: z.enum(['unicode', 'fm']).default('unicode'), output: z.string().optional() }
}, async (a) => {
  const { file, data } = loadCaps(a.captions_file);
  const out = outPath(a.output, path.basename(file).replace(/\.kcap\.json$/, ''), '.srt');
  fs.writeFileSync(out, C.toSRT(data.captions, (c) => { const t = ST.plain(c.text); return a.encoding === 'fm' ? FM.fromUnicode(t) : t; }));
  return text('Saved ' + data.captions.length + ' captions to ' + out);
});

function frameSize(a, video) {
  if (video) return { W: video.width, H: video.height, fps: video.fps };
  const W = a.width || 1080, H = a.height || 1920;
  return { W: W - (W % 2), H: H - (H % 2), fps: a.fps || 30 };
}
const sizeShape = {
  width: z.number().int().min(160).max(4096).optional().describe('Frame width (default 1080, or the video\'s size).'),
  height: z.number().int().min(160).max(4096).optional().describe('Frame height (default 1920).'),
  fps: z.number().min(10).max(120).optional().describe('Frames per second (default 30, or the video\'s rate).'),
  video_file: z.string().optional().describe('Take size, frame rate and length from this video.')
};

tool('preview_captions', {
  title: 'Preview a caption style',
  description: 'Draw one caption in a style and return the picture, to check the look before rendering. Returns an image.',
  inputSchema: Object.assign({ captions_file: z.string().optional(), text: z.string().optional().describe('Text to show instead of a caption from the file.'), number: z.number().int().min(1).optional().describe('Which caption (default: the first with a power word).') }, styleShape, sizeShape)
}, async (a) => {
  const o = styleOptions(a), video = a.video_file ? R.probe(ffmpeg(), absFile(a.video_file, 'Video')) : null, sz = frameSize(a, video);
  let cap, idx = 0;
  if (a.text) cap = { start: 0, end: 2, text: ST.normalizeMarks(a.text) };
  else {
    if (!a.captions_file) throw new Error('Give captions_file or text.');
    const caps = capsForStyle(loadCaps(a.captions_file).data, o.style, a.keep_split);
    idx = a.number ? a.number - 1 : Math.max(0, caps.findIndex((c) => /\*/.test(c.text)));
    cap = caps[idx];
    if (!cap) throw new Error('No caption ' + a.number + '.');
  }
  const png = R.captionPreview(cap, o, sz.W, sz.H, idx);
  return { content: [{ type: 'image', data: png.toString('base64'), mimeType: 'image/png' }, { type: 'text', text: o.style + ' ' + ST.STYLES[o.style].name + ', ' + sz.W + '×' + sz.H + ': "' + ST.plain(cap.text) + '"' + fontWarning(o) }] };
});

tool('render_captions', {
  title: 'Render a caption video',
  description: 'Render the captions as a video with a transparent background (ProRes 4444 .mov or WebM) to put on a track above the video in Premiere, Final Cut, DaVinci Resolve or After Effects. The video starts at 0:00 of the source video.',
  inputSchema: Object.assign({ captions_file: z.string(), format: z.enum(['mov', 'webm']).default('mov'), output: z.string().optional() }, styleShape, sizeShape)
}, async (a, extra) => {
  const ff = ffmpeg(), o = styleOptions(a), { data, file } = loadCaps(a.captions_file);
  const video = a.video_file ? R.probe(ff, absFile(a.video_file, 'Video')) : null, sz = frameSize(a, video);
  const caps = capsForStyle(data, o.style, a.keep_split);
  const length = Math.max(video ? video.duration : 0, caps.length ? caps[caps.length - 1].end + 0.2 : 1);
  const out = outPath(a.output, path.basename(file).replace(/\.kcap\.json$/, '') + ' ' + o.style, R.FORMATS[a.format].ext);
  const prog = progressFn(extra), t0 = Date.now();
  await R.encode({ ffmpeg: ff, W: sz.W, H: sz.H, fps: sz.fps, frames: Math.ceil(length * sz.fps), frameAt: R.captionFramer(caps, o, sz.W, sz.H), out, format: a.format }, (f) => prog(f, 'Rendering'));
  return text('Saved ' + out + '\n' + caps.length + ' captions, ' + o.style + ' ' + ST.STYLES[o.style].name + ', ' + sz.W + '×' + sz.H + ' at ' + sz.fps + ' fps, ' + length.toFixed(1) + ' s, transparent background. Took ' + Math.round((Date.now() - t0) / 1000) + ' s.\nPut it on a track above the video at 0:00.' + fontWarning(o));
});

// ------------------------------------------------------------------ promo

const promoShape = {
  preset: z.string().optional().describe('Start from a saved promo preset (see list_promo_presets).'),
  template: z.enum(['now', 'from', 'premieres']).optional().describe('Starter text: Now streaming on / Streaming from / Premieres on.'),
  above: z.string().optional().describe('Line above the logo, e.g. "Now streaming on". Empty string hides it.'),
  below: z.string().optional().describe('Line below the logo, e.g. "Saturday Jan 2nd  |  7:00PM".'),
  badge: z.string().optional().describe('Small outlined badge, e.g. "COUCH PASS".'),
  logo_file: z.string().optional().describe('Logo image (PNG with transparency works best).'),
  font: z.string().optional().describe('Font for English text (default Baskerville).'),
  font_sinhala: z.string().optional().describe('FM font for Sinhala text.'),
  small_caps: z.boolean().optional(), shadow: z.boolean().optional(),
  text_size: z.number().min(50).max(200).optional().describe('%'),
  letter_spacing: z.number().min(0).max(30).optional(),
  gap: z.number().min(0).max(300).optional().describe('Gap between text and logo, %'),
  color: colour.describe('Text colour (default #EDE6D6).'),
  logo_size: z.number().min(30).max(250).optional().describe('%'),
  position: z.number().min(15).max(85).optional().describe('Logo position, % down the frame (default 50).'),
  text_animation: z.enum(['rise', 'fade', 'wipe', 'type']).optional(),
  logo_animation: z.enum(['shine', 'fade', 'pop']).optional(),
  background: z.enum(['none', 'dark', 'dust', 'image']).optional().describe('none = transparent (your video shows behind), dark, dust (gold dust), image.'),
  background_image: z.string().optional(),
  speed: z.number().min(50).max(200).optional().describe('Animation speed %'),
  seconds: z.number().min(2).max(12).optional().describe('How long it stays on screen (default 4).'),
  font_files: z.array(z.string()).optional(),
  save_as_preset: z.string().optional().describe('Save these settings under this name.')
};
function readPresets() { try { return JSON.parse(fs.readFileSync(PRESETS, 'utf8')); } catch (e) { return {}; } }
function promoOptions(a) {
  const presets = readPresets();
  let p = {};
  if (a.preset) { p = presets[a.preset]; if (!p) throw new Error('No promo preset "' + a.preset + '". Saved: ' + (Object.keys(presets).join(', ') || 'none')); }
  const pick = (k, d) => (a[k] !== undefined ? a[k] : p[k] !== undefined ? p[k] : d);
  const tp = PR.TEMPLATES[pick('template')] || {};
  const merged = {};
  Object.keys(promoShape).forEach((k) => { if (k !== 'preset' && k !== 'save_as_preset') merged[k] = pick(k); });
  if (a.save_as_preset) { presets[a.save_as_preset] = JSON.parse(JSON.stringify(merged)); fs.mkdirSync(OUT_DIR, { recursive: true }); fs.writeFileSync(PRESETS, JSON.stringify(presets, null, 1)); }
  for (const f of merged.font_files || []) R.registerFontFile(absFile(f, 'Font file'), (api.fontFamilies(absFile(f))[0]) || undefined);
  const o = {
    above: pick('above', tp.above !== undefined ? tp.above : 'Now streaming on'),
    below: pick('below', tp.below !== undefined ? tp.below : ''),
    badge: pick('badge', tp.badge !== undefined ? tp.badge : ''),
    font: pick('font', 'Baskerville'), fontSi: pick('font_sinhala', 'FM Ganganee'),
    smallCaps: pick('small_caps', true), shadow: pick('shadow', true),
    textSize: pick('text_size', 100) / 100, letterSpacing: pick('letter_spacing', 6), gap: pick('gap', 100) / 100,
    color: hex(pick('color')) || '#EDE6D6', logoScale: pick('logo_size', 100) / 100, posY: pick('position', 50) / 100,
    textAnim: pick('text_animation', 'rise'), logoAnim: pick('logo_animation', 'shine'), bg: pick('background', 'dust'),
    speed: pick('speed', 100) / 100, dur: pick('seconds', 4), toFM: FM.fromUnicode,
    logoFile: merged.logo_file ? absFile(merged.logo_file, 'Logo') : null,
    bgFile: merged.background_image ? absFile(merged.background_image, 'Background image') : null
  };
  R.registerFonts(safeFonts(), [o.font, o.fontSi]);
  const sin = /[\u0D80-\u0DFF]/;
  o.missing = R.missingFonts([o.above, o.below, o.badge].some((t) => t && !sin.test(t)) ? [o.font] : []).concat(R.missingFonts([o.above, o.below, o.badge].some((t) => t && sin.test(t)) ? [o.fontSi] : []));
  return o;
}

tool('render_promo', {
  title: 'Render a promo end card',
  description: 'Make an animated "Now streaming on <logo> <date>" end card. Returns a preview image; with render=true also saves a transparent video (ProRes 4444 .mov or WebM).',
  inputSchema: Object.assign({}, promoShape, {
    render: z.boolean().default(true).describe('false = only return the preview picture.'),
    format: z.enum(['mov', 'webm']).default('mov'), output: z.string().optional()
  }, sizeShape)
}, async (a, extra) => {
  const o = promoOptions(a), assets = await R.promoAssets(o), T = PR.timeline(o);
  const video = a.video_file ? R.probe(ffmpeg(), absFile(a.video_file, 'Video')) : null, sz = frameSize(a, video);
  const png = R.promoPreview(o, assets, sz.W, sz.H);
  const notes = [];
  if (!assets.logo) notes.push('No logo given: the preview shows a placeholder, the video has text only.');
  if (T.dur > o.dur + 0.01) notes.push('The animation needs ' + T.dur.toFixed(1) + ' s, so the promo is that long.');
  if (o.missing.length) notes.push('⚠ Not on this computer: ' + o.missing.join(', ') + '.');
  if (a.save_as_preset) notes.push('Saved preset "' + a.save_as_preset + '".');
  let msg = 'Promo ' + T.dur.toFixed(1) + ' s, ' + sz.W + '×' + sz.H + '.';
  if (a.render) {
    const ff = ffmpeg(), out = outPath(a.output, 'Promo', R.FORMATS[a.format].ext), prog = progressFn(extra);
    await R.encode({ ffmpeg: ff, W: sz.W, H: sz.H, fps: sz.fps, frames: Math.round(T.dur * sz.fps), frameAt: R.promoFramer(o, assets, sz.W, sz.H), out, format: a.format }, (f) => prog(f, 'Rendering'));
    msg += '\nSaved ' + out + (o.bg === 'none' ? ' (transparent: put it on a track above your video).' : '.');
  }
  return { content: [{ type: 'image', data: png.toString('base64'), mimeType: 'image/png' }, { type: 'text', text: msg + (notes.length ? '\n' + notes.join('\n') : '') }] };
});

tool('list_promo_presets', {
  title: 'List promo presets',
  description: 'Saved promo end-card presets and their settings.',
  inputSchema: {}
}, async () => { const p = readPresets(); const n = Object.keys(p); return text(n.length ? n.map((k) => k + ': ' + JSON.stringify(p[k])).join('\n') : 'No presets yet. Use save_as_preset in render_promo.'); });

// ------------------------------------------------------------------ burn in

tool('burn_in', {
  title: 'Burn captions and/or a promo into a video',
  description: 'Put the captions (and optionally a promo end card) onto the video and save a finished MP4, with the original sound.',
  inputSchema: Object.assign({
    video_file: z.string(),
    captions_file: z.string().optional().describe('Captions to burn in (leave out for a promo only).'),
    promo: z.object(promoShape).optional().describe('Promo end card settings (same as render_promo).'),
    promo_at: z.union([z.literal('end'), z.number().min(0)]).default('end').describe('"end" = finishes when the video ends, or a start time in seconds.'),
    hide_captions_during_promo: z.boolean().default(true).describe('Hide the captions while the promo is on screen.'),
    output: z.string().optional()
  }, (() => { const s = Object.assign({}, styleShape); return s; })())
}, async (a, extra) => {
  if (!a.captions_file && !a.promo) throw new Error('Give captions_file, promo, or both.');
  const ff = ffmpeg(), vfile = absFile(a.video_file, 'Video'), v = R.probe(ff, vfile), W = v.width, H = v.height, fps = v.fps;
  const layers = [];
  let caps = null, o = null, po = null, promoStart = 0, T = null;
  if (a.promo) {
    po = promoOptions(a.promo); T = PR.timeline(po);
    promoStart = a.promo_at === 'end' ? Math.max(0, v.duration - T.dur) : a.promo_at;
  }
  if (a.captions_file) {
    o = styleOptions(a);
    caps = capsForStyle(loadCaps(a.captions_file).data, o.style, a.keep_split);
    const cf = R.captionFramer(caps, o, W, H), none = Buffer.alloc(W * H * 4);
    const hide = po && a.hide_captions_during_promo !== false;
    layers.push(hide ? (t) => (t >= promoStart && t < promoStart + T.dur ? none : cf(t)) : cf);
  }
  if (a.promo) {
    const assets = await R.promoAssets(po);
    const pf = R.promoFramer(po, assets, W, H), blank = Buffer.alloc(W * H * 4);
    layers.push((t) => (t >= promoStart && t < promoStart + T.dur ? pf(t - promoStart) : blank));
  }
  // combine the layers (captions below, promo on top) per frame
  const { createCanvas, ImageData } = require('@napi-rs/canvas');
  const mix = createCanvas(W, H), mctx = mix.getContext('2d'), tmp = createCanvas(W, H), tctx = tmp.getContext('2d');
  const frameAt = layers.length === 1 ? layers[0] : (t) => {
    mctx.clearRect(0, 0, W, H);
    for (const L of layers) { tctx.putImageData(new ImageData(new Uint8ClampedArray(L(t)), W, H), 0, 0); mctx.drawImage(tmp, 0, 0); }
    return Buffer.from(mctx.getImageData(0, 0, W, H).data.buffer);
  };
  const out = outPath(a.output, path.basename(vfile, path.extname(vfile)) + ' K-Cap', '.mp4');
  const prog = progressFn(extra), t0 = Date.now();
  await R.encode({ ffmpeg: ff, W, H, fps, frames: Math.ceil(v.duration * fps), frameAt, out, base: { video: vfile, startAt: 0, hasAudio: v.hasAudio } }, (f) => prog(f, 'Rendering'));
  const what = [caps ? caps.length + ' captions (' + o.style + ')' : null, po ? 'a ' + T.dur.toFixed(1) + ' s promo from ' + fmtT(promoStart) : null].filter(Boolean).join(' and ');
  return text('Saved ' + out + '\nBurned in ' + what + '. ' + W + '×' + H + ' at ' + fps + ' fps. Took ' + Math.round((Date.now() - t0) / 1000) + ' s.' + (o ? fontWarning(o) : ''));
});

// ------------------------------------------------------------------ start

if (require.main === module) {
  server.connect(new StdioServerTransport()).catch((e) => { console.error(e); process.exit(1); });
}
module.exports = { server, splitOpts, buildCaps };
