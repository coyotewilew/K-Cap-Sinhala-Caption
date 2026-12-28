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
const KH = require(path.join(__dirname, '..', 'js', 'hooks.js'));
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
const INSTALLER = process.platform === 'win32' ? 'install\\install-mcp-windows.bat' : 'bash ~/Downloads/K-Cap/install/install-mcp-mac.sh';
const KEY_HELP = [
  'How to get the keys (both have a free tier):',
  '• Gemini: aistudio.google.com → Get API key → Create API key.',
  '• ElevenLabs: elevenlabs.io → sign in → Developers (bottom left) → API Keys → Create key.',
  'Then run the K-Cap MCP installer again (' + INSTALLER + '), paste the keys, and restart Claude.',
  'A Gemini key alone is enough (quality "gemini"). With no keys at all, import_captions makes captions from an SRT file or your own text.'
].join('\n');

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
  const lines = caps.slice(0, max || 400).map((c, i) => (i + 1) + '. [' + fmtT(c.start) + ' - ' + fmtT(c.end) + '] ' + (c.hook ? '⚡ ' : '') + c.text);
  if (caps.length > lines.length) lines.push('… ' + (caps.length - lines.length) + ' more');
  return lines.join('\n');
}
/** Captions split for the style they will be drawn in (as the panel does when the style changes). */
function capsForStyle(data, style, keep) {
  // hook titles belong to their captions: never split those again by themselves
  if (keep || group(data.splitFor || 'P01') === group(style) || data.captions.some((c) => c.hook)) return data.captions;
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
  font_sinhala: z.string().optional().describe('Font for Sinhala: an FM font such as "FM Ganganee", or a Unicode Sinhala font such as "Noto Sans Sinhala" or "Iskoola Pota". Default: the style\'s own FM font, or Noto Sans Sinhala (comes with K-Cap) when that is not installed.'),
  font_english: z.string().optional().describe('Font for English words. Default Poppins.'),
  font_files: z.array(z.string()).optional().describe('Extra .ttf/.otf files to use without installing them.'),
  position: z.union([z.enum(['default', 'top', 'center', 'bottom']), z.number().min(5).max(95)]).default('default').describe('Vertical position: a preset, or 5-95 (% down the frame).'),
  size: z.number().min(50).max(200).default(100).describe('Caption size in %.'),
  line_spacing: z.number().min(60).max(180).default(100).describe('Line spacing in %.'),
  animation_speed: z.number().min(50).max(200).default(100).describe('Fade, pop and word-change speed in %. 200 = twice as fast.'),
  keep_split: z.boolean().default(false).describe('Keep the captions as they are split now, even if the style prefers shorter ones.'),
  english_italic: z.boolean().default(false).describe('Draw English words in italic with their own colour (english_color).'),
  english_color: colour.describe('Colour of English words when english_italic is on (default: the hook theme colour).'),
  alternate_position: z.boolean().default(false).describe('Put every other caption a little higher.'),
  hooks: z.boolean().default(true).describe('Draw hook titles for captions marked with set_hooks (their normal caption is hidden then).'),
  hook_side: z.enum(['auto', 'left', 'center', 'right']).default('auto').describe('Where hook titles go: beside the speaker. auto = right on wide videos, center on vertical ones.'),
  hook_theme: z.enum([...KH.THEME_ORDER, 'random']).default('gold').describe('Hook colour theme. random = a different theme for every hook.'),
  hook_look: z.enum(['auto', ...KH.ORDER]).default('auto').describe('Look for hooks that have none of their own (see set_hooks).'),
  hook_size: z.number().min(50).max(170).default(100).describe('Hook title size in %.'),
  hook_height: z.number().min(5).max(85).optional().describe('Hook title centre, % down the frame (default auto).'),
  hook_font_sinhala: z.string().optional().describe('Sinhala font for hook titles only (FM or Unicode, see list_fonts). Default: the caption font.'),
  hook_font_english: z.string().optional().describe('English font for hook titles only, e.g. a serif such as "Georgia". Default: the caption English font.'),
  hook_english_italic: z.boolean().default(true).describe('English words in hook titles in italic.'),
  hook_font_pairing: z.enum(['auto', 'off', 'script', 'marker', 'heavy', 'festive', 'casual', 'brush', 'bold', 'slab', 'poster', 'italic', 'calligraphy', 'soft']).default('auto')
    .describe('Font combination for hook titles: the big line in a stylised apex/FM display font, the other lines in a bold FM font. auto (default) picks a matching pair for each look; off uses hook_font_sinhala / hook_font_english. Fonts that are not installed fall back to the next on the list.')
};
const hex = (c) => (c ? (c[0] === '#' ? c : '#' + c).toUpperCase() : null);

function styleOptions(a) {
  const style = a.style || 'P01', st = ST.STYLES[style], dflt = STYLE_COLOURS[style] || ['#FFCC2E', '#3DDC84'];
  const fontList = safeFonts();
  for (const f of a.font_files || []) R.registerFontFile(absFile(f, 'Font file'), (api.fontFamilies(absFile(f))[0]) || undefined);
  const fonts = { latin: a.font_english || 'Poppins' };
  STYLE_IDS.forEach((id) => { fonts[id] = a.font_sinhala || ST.STYLES[id].font; });
  R.registerFonts(fontList, [fonts[style], fonts.latin, a.hook_font_sinhala, a.hook_font_english]);
  // hook fonts that are not here: Sinhala falls back to the free Unicode font, English to the caption font
  let hookSi = a.hook_font_sinhala || null, hookLatin = a.hook_font_english || null, hookMissing = [];
  if (hookSi && R.missingFonts([hookSi]).length) { hookMissing.push(hookSi); hookSi = R.BUNDLED_SI; }
  if (hookLatin && R.missingFonts([hookLatin]).length) { hookMissing.push(hookLatin); hookLatin = null; }
  // no such font here: draw Sinhala with the free Unicode font that comes with K-Cap
  let siFallback = null;
  if (R.missingFonts([fonts[style]]).length) { siFallback = fonts[style]; STYLE_IDS.forEach((id) => { fonts[id] = R.BUNDLED_SI; }); }
  const pos = a.position === undefined || a.position === 'default' ? null : typeof a.position === 'number' ? a.position / 100 : POSITIONS[a.position];
  let pairs = null;
  if (a.hooks !== false && a.hook_font_pairing !== 'off') {
    R.registerFonts(safeFonts(), [].concat(...KH.PAIRS.map((P) => [].concat(...P.si, ...P.en))));
    pairs = KH.resolvePairs((n) => !R.missingFonts([n]).length, []);
  }
  return {
    style, hlColor: hex(a.power_color) || dflt[0], spokenColor: hex(a.spoken_color) || dflt[1],
    spoken: !!st.karaoke || (a.color_spoken_word !== false && !st.special), speed: (a.animation_speed || 100) / 100,
    posY: pos, scale: (a.size || 100) / 100, lineSpacing: (a.line_spacing || 100) / 100, strongBig: a.strongest_bigger !== false, fonts,
    siFallback, latinMissing: R.missingFonts([fonts.latin]).length ? fonts.latin : null,
    latinItalic: !!a.english_italic, latinColor: hex(a.english_color) || KH.theme(a.hook_theme === 'random' ? 'gold' : a.hook_theme).accent, altPos: !!a.alternate_position,
    hookMissing,
    hook: { on: a.hooks !== false, fontSi: hookSi, fontLatin: hookLatin, italic: a.hook_english_italic !== false, side: a.hook_side || 'auto', theme: a.hook_theme || 'gold', look: a.hook_look || 'auto', scale: (a.hook_size || 100) / 100, posY: a.hook_height ? a.hook_height / 100 : null, pair: a.hook_font_pairing || 'auto', pairs }
  };
}
let fontCache = null;
function safeFonts() { if (!fontCache) { try { fontCache = api.listFonts(); } catch (e) { fontCache = []; } } return fontCache; }
/** Font notes for what is actually in the captions (no Sinhala note for English-only captions). */
function fontWarning(o, texts) {
  const all = (texts || []).map((t) => ST.plain(t)).join(' ');
  const notes = [];
  if (o.siFallback && ST.hasSinhala(all)) notes.push('ℹ ' + o.siFallback + ' is not on this computer, so Sinhala was drawn with Noto Sans Sinhala, the free Unicode font that comes with K-Cap. To use ' + o.siFallback + ', install it or pass font_files.');
  if (o.hookMissing && o.hookMissing.length) notes.push('ℹ Hook font ' + o.hookMissing.join(', ') + ' is not on this computer; the hooks used ' + (o.hook.fontSi === R.BUNDLED_SI ? 'Noto Sans Sinhala (comes with K-Cap)' : 'the caption font') + ' instead. Install it or pass font_files.');
  if (o.latinMissing && /[A-Za-z0-9]/.test(all.replace(/[\u0D80-\u0DFF\u200C\u200D]+/g, ''))) notes.push('ℹ ' + o.latinMissing + ' is not on this computer, so English words used a standard font. Install it or pass font_files.');
  return notes.length ? '\n' + notes.join('\n') : '';
}

// ------------------------------------------------------------------ server

const server = new McpServer({ name: 'k-cap', version: VERSION }, {
  instructions: [
    'K-Cap makes Sinhala captions for videos: transcribe a video (ElevenLabs + Gemini), edit the captions, then render them as a transparent caption video for any editor, or burn them into the video.',
    'Workflow: transcribe -> (get_captions / edit_captions / pick_power_words) -> preview_captions -> render_captions or burn_in. A captions file (.kcap.json) holds the captions between steps.',
    'Caption text markup: *word* = power word (coloured), **word** = the strongest word (bigger). Sinhala is typed in Unicode; K-Cap converts it to FM for the FM fonts.',
    'Hook titles: set_hooks marks the key lines (the opening hook, prices, questions, calls to action) as big animated titles beside the speaker; render_captions and burn_in draw them, and hide the normal caption meanwhile. Line markup in hooks: *word* = accent colour, **word** = the huge word.',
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
    'ElevenLabs key: ' + (k.eleven ? 'set' : 'not set'),
    'Gemini key: ' + (k.gemini ? 'set' : 'not set'),
    (!k.eleven || !k.gemini ? (k.gemini ? 'Transcribing works (quality "gemini"); add an ElevenLabs key for the best timing.' : k.eleven ? 'Transcribing works (quality "fast"); add a Gemini key for spelling fixes and power words.' : 'Transcribing needs a key. Everything else works (import_captions, rendering, burn-in, FM).') + '\n' + KEY_HELP : 'Transcribing: ready (quality "best").'),
    'ffmpeg: ' + (ff || 'MISSING (brew install ffmpeg). Needed for rendering and burn-in.'),
    'FM fonts found: ' + (fm.length ? [...new Set(fm)].slice(0, 30).join(', ') : 'none. Sinhala is drawn with the free Noto Sans Sinhala font that comes with K-Cap (install an FM font such as FM Ganganee for the classic look).'),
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
  inputSchema: { kind: z.enum(['sinhala', 'fm', 'other', 'all']).default('sinhala').describe('sinhala = every font that can draw Sinhala (FM and Unicode).') }
}, async (a) => {
  const all = safeFonts(), fm = (f) => api.isFMFont(f.family, f.file);
  const uni = (f) => !fm(f) && /sinhala|iskoola|abhaya|yaldevi|gemunu|kaputa|bhashitha|malithi|dinamina|nirmala|lohit/i.test(f.family);
  const pick = all.filter((f) => a.kind === 'all' || (a.kind === 'fm' ? fm(f) : a.kind === 'sinhala' ? fm(f) || uni(f) : !fm(f)));
  let names = [...new Set(pick.map((f) => f.family))].sort();
  if (a.kind === 'sinhala' || a.kind === 'all') names = [R.BUNDLED_SI + ' (comes with K-Cap, always available)'].concat(names.filter((n) => n !== R.BUNDLED_SI));
  return text(names.length ? names.join('\n') : 'No fonts of that kind found.');
});

tool('transcribe', {
  title: 'Transcribe a video to captions',
  description: 'Listen to the speech in a video or audio file and make timed captions (mainly Sinhala). Saves a .kcap.json captions file and returns the captions. Gemini marks power words: *word* and **strongest**.',
  inputSchema: {
    file: z.string().describe('Path of the video or audio file.'),
    language: z.enum(['si', 'en', 'ta', 'auto']).default('si'),
    quality: z.enum(['auto', 'best', 'fast', 'gemini']).default('auto').describe('auto = the best the saved keys allow; best = ElevenLabs timing + Gemini spelling fix (both keys); fast = ElevenLabs only (no power words); gemini = Gemini only.'),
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
  if (!k.eleven && !k.gemini) throw new Error('Transcribing needs an API key, and none is saved yet.\n' + KEY_HELP);
  const quality = a.quality === 'auto' ? (k.eleven && k.gemini ? 'best' : k.gemini ? 'gemini' : 'fast') : a.quality;
  const engine = quality === 'fast' ? 'eleven' : quality === 'gemini' ? 'gemini' : 'eleven+gemini';
  if (engine !== 'gemini' && !k.eleven) throw new Error('Quality "' + quality + '" needs an ElevenLabs key, which is not saved.' + (k.gemini ? ' You have a Gemini key, so use quality "gemini" (or "auto").' : '') + '\n' + KEY_HELP);
  if (engine !== 'eleven' && !k.gemini) throw new Error('Quality "' + quality + '" needs a Gemini key, which is not saved.' + (k.eleven ? ' You have an ElevenLabs key, so use quality "fast" (or "auto"; no power words without Gemini).' : '') + '\n' + KEY_HELP);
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
  return text('Captions file: ' + out + '\nQuality: ' + quality + (a.quality === 'auto' && quality !== 'best' ? ' (the best the saved keys allow)' : '') + '\n' + caps.length + ' captions:\n' + listCaps(caps) + note);
});

tool('import_captions', {
  title: 'Make captions from an SRT file or text (no API key)',
  description: 'Make a captions file without transcribing: from an SRT file, pasted SRT, or plain text (one caption per line, timed evenly over the video). Then use edit_captions, preview_captions, render_captions or burn_in as usual. Needs no API key.',
  inputSchema: {
    srt_file: z.string().optional().describe('An .srt subtitle file (Unicode Sinhala or English).'),
    srt_text: z.string().optional().describe('SRT content pasted as text.'),
    text: z.string().optional().describe('Plain text, one caption per line. *word* = power word, **word** = strongest.'),
    video_file: z.string().optional().describe('For plain text: spread the lines over this video\'s length.'),
    duration: z.number().min(0.5).optional().describe('For plain text: total seconds to spread the lines over (instead of video_file).'),
    start: z.number().min(0).default(0).describe('For plain text: when the first line starts (seconds).'),
    from_fm: z.boolean().default(false).describe('The text is in FM letters (e.g. "wdhqfndajka"): convert it to Unicode first.'),
    style: z.enum(STYLE_IDS).default('P01'),
    output: z.string().optional()
  }
}, async (a) => {
  const given = [a.srt_file, a.srt_text, a.text].filter((x) => x !== undefined && x !== '').length;
  if (given !== 1) throw new Error('Give exactly one of srt_file, srt_text or text.');
  const conv = (t) => ST.normalizeMarks((a.from_fm ? FM.toUnicode(t) : t).replace(/\s*\n\s*/g, ' ').trim());
  let caps, how, name = 'Imported', estimated = false;
  if (a.text === undefined || a.text === '') {
    const src = a.srt_file ? fs.readFileSync(absFile(a.srt_file, 'SRT file'), 'utf8') : a.srt_text;
    if (a.srt_file) name = path.basename(a.srt_file, path.extname(a.srt_file));
    caps = C.parseSRT(src).map((c) => ({ start: c.start, end: c.end, text: conv(c.text.replace(/<[^>]+>/g, '')) })).filter((c) => c.text && c.end > c.start);
    if (!caps.length) throw new Error('No captions found in that SRT. Each block needs a line like 00:00:01,000 --> 00:00:03,000.');
    how = 'from the SRT timing';
  } else {
    const lines = a.text.split(/\n/).map((l) => l.trim()).filter(Boolean).map(conv);
    if (!lines.length) throw new Error('The text is empty.');
    let total = a.duration;
    if (!total && a.video_file) {
      const v = R.probe(ffmpeg(), absFile(a.video_file, 'Video'));
      total = Math.max(0.5, v.duration - a.start);
      name = path.basename(a.video_file, path.extname(a.video_file));
    }
    const weights = lines.map((l) => Math.max(4, ST.plain(l).length));
    const sum = weights.reduce((x, y) => x + y, 0);
    if (!total) { total = weights.reduce((x, w) => x + Math.max(1.2, w / 14), 0); estimated = true; }
    let t = a.start;
    caps = lines.map((l, i) => { const d = total * weights[i] / sum, c = { start: t, end: t + d - 0.05, text: l }; t += d; return c; });
    how = estimated ? 'with estimated timing (about 14 letters a second; give video_file or duration to fit the video)' : 'spread over ' + total.toFixed(1) + ' s';
  }
  const out = outPath(a.output, name, '.kcap.json');
  const data = {
    kcap: 1, source: a.srt_file ? absFile(a.srt_file) : a.video_file ? absFile(a.video_file) : null,
    language: ST.hasSinhala(caps.map((c) => c.text).join(' ')) ? 'si' : 'en', created: new Date().toISOString(), imported: true,
    splitFor: 'P01', split: {}, captions: caps
  };
  // word-by-word styles want short captions: split again, sharing each caption's time out over its words
  if (group(a.style) !== 'normal') { data.captions = buildCaps(C.capsToWords(caps), a.style, {}); data.splitFor = a.style; }
  saveCaps(out, data);
  return text('Captions file: ' + out + '\n' + data.captions.length + ' captions ' + how + '. Word timing inside each caption is shared out evenly; fix times with edit_captions if needed.\n' + listCaps(data.captions));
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

tool('set_hooks', {
  title: 'Mark hook titles',
  description: 'Mark captions as hook titles: big stacked, animated text for the key lines (opening hook, price, question, call to action), shown beside the speaker instead of the normal caption. ' +
    'mode "auto" lets Gemini choose (or K-Cap\'s own rules without a Gemini key); "set" marks the given captions; "clear" removes all hooks. ' +
    'Looks: ' + KH.ORDER.map((id) => id + ' (' + KH.LOOKS[id].use + ')').join(', ') + '. Then use preview_captions with that caption number to see it.',
  inputSchema: {
    captions_file: z.string(),
    mode: z.enum(['auto', 'set', 'clear']).default('auto'),
    max_hooks: z.number().int().min(1).max(30).optional().describe('auto: at most this many hooks (default about one per 6 captions, up to 8).'),
    hooks: z.array(z.object({
      number: z.number().int().min(1).describe('Caption number from get_captions.'),
      lines: z.array(z.string()).optional().describe('The caption\'s own words broken into 2-4 display lines; *word* = accent, **word** = huge. Default: split automatically.'),
      look: z.enum(['auto', ...KH.ORDER]).optional(),
      remove: z.boolean().optional().describe('Make this caption a normal caption again.')
    })).default([]).describe('mode "set": the captions to mark.'),
    context: z.string().optional().describe('auto: what the video is about.')
  }
}, async (a) => {
  const { file, data } = loadCaps(a.captions_file), caps = data.captions, notes = [];
  let how = '';
  if (a.mode === 'clear') { caps.forEach((c) => { delete c.hook; }); how = 'removed'; }
  else if (a.mode === 'auto') {
    caps.forEach((c) => { delete c.hook; });
    const k = KEYS();
    let res = null;
    if (k.gemini) {
      try { res = await api.geminiHooks(caps.map((c) => ST.plain(c.text)), { apiKey: k.gemini, model: MODELS.gemini, context: a.context || '', maxHooks: a.max_hooks }); how = 'picked by Gemini'; }
      catch (e) { notes.push('Gemini could not pick hooks (' + e.message + '), so K-Cap picked them itself.'); }
    } else notes.push('No Gemini key: K-Cap picked the hooks with its own rules (first line, numbers, questions, calls to action).');
    if (!res) { res = KH.autoPick(caps, { max: a.max_hooks }).map((i) => ({ n: i + 1 })); how = how || 'picked by K-Cap'; }
    for (const h of res) { const c = caps[h.n - 1]; c.hook = { lines: h.lines || KH.autoLines(c.text), look: KH.LOOKS[h.look] ? h.look : 'auto' }; }
  } else {
    for (const h of a.hooks) {
      const c = caps[h.number - 1];
      if (!c) { notes.push('No caption ' + h.number + '.'); continue; }
      if (h.remove) { delete c.hook; continue; }
      let lines = h.lines && h.lines.length ? h.lines.map((l) => l.trim()).filter(Boolean) : KH.autoLines(c.text);
      if (!KH.sameWords(lines, c.text)) { notes.push('Hook ' + h.number + ': the lines have other words than the caption, so the caption was split automatically. Change the caption text with edit_captions first.'); lines = KH.autoLines(c.text); }
      c.hook = { lines, look: h.look || 'auto' };
    }
    how = 'set';
  }
  saveCaps(file, data);
  const list = caps.map((c, i) => (c.hook ? (i + 1) + '. [' + fmtT(c.start) + '] ' + KH.hookOf(c, i).lines.join(' / ') + (c.hook.look && c.hook.look !== 'auto' ? '  (' + c.hook.look + ')' : '') : null)).filter(Boolean);
  return text((notes.length ? 'ℹ ' + notes.join('\nℹ ') + '\n' : '') + (list.length ? list.length + ' hook title' + (list.length === 1 ? '' : 's') + ' (' + how + '):\n' + list.join('\n') : 'No hook titles now.'));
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
  if (!k.gemini) throw new Error('Picking power words needs a Gemini key, which is not saved. You can still mark them yourself with edit_captions (*word* and **word**).\n' + KEY_HELP);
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
  return { content: [{ type: 'image', data: png.toString('base64'), mimeType: 'image/png' }, { type: 'text', text: o.style + ' ' + ST.STYLES[o.style].name + ', ' + sz.W + '×' + sz.H + ': "' + ST.plain(cap.text) + '"' + fontWarning(o, [cap.text]) }] };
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
  return text('Saved ' + out + '\n' + caps.length + ' captions, ' + o.style + ' ' + ST.STYLES[o.style].name + ', ' + sz.W + '×' + sz.H + ' at ' + sz.fps + ' fps, ' + length.toFixed(1) + ' s, transparent background. Took ' + Math.round((Date.now() - t0) / 1000) + ' s.\nPut it on a track above the video at 0:00.' + fontWarning(o, caps.map((c) => c.text)));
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
  font_sinhala: z.string().optional().describe('FM font for Sinhala text (the top line, and every line unless font_sinhala_2 is set).'),
  font_pairing: z.enum(['cinema', 'royal', 'teledrama', 'poster', 'classic', 'modern']).optional().describe('Stylized FM font pairing: a display FM font for the top line and a second font for the line below and the badge, with matching English fonts, size, spacing and colour. Fonts you name yourself win over the pairing.'),
  font_2: z.string().optional().describe('English font for the line below the logo and the badge (default: same as font).'),
  font_sinhala_2: z.string().optional().describe('Sinhala FM font for the line below the logo and the badge (default: same as font_sinhala).'),
  top_size: z.number().min(60).max(200).optional().describe('Size of the top line, % (default 100).'),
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
  let pr = {};
  if (pick('font_pairing')) {
    const P = PR.PAIRS.find((x) => x.id === pick('font_pairing'));
    R.registerFonts(safeFonts(), [].concat(...P.si, ...P.en));
    pr = PR.pairing(P.id, (n) => !R.missingFonts([n]).length, []);
  }
  const o = {
    above: pick('above', tp.above !== undefined ? tp.above : 'Now streaming on'),
    below: pick('below', tp.below !== undefined ? tp.below : ''),
    badge: pick('badge', tp.badge !== undefined ? tp.badge : ''),
    font: pick('font', pr.font || 'Baskerville'), fontSi: pick('font_sinhala', pr.fontSi || 'FM Ganganee'),
    font2: pick('font_2', pr.font2 || ''), fontSi2: pick('font_sinhala_2', pr.fontSi2 || ''),
    sizeAbove: pick('top_size', pr.sizeAbove ? pr.sizeAbove * 100 : 100) / 100,
    smallCaps: pick('small_caps', pr.smallCaps !== undefined ? pr.smallCaps : true), shadow: pick('shadow', true),
    textSize: pick('text_size', 100) / 100, letterSpacing: pick('letter_spacing', pr.letterSpacing !== undefined ? pr.letterSpacing : 6), gap: pick('gap', 100) / 100,
    color: hex(pick('color')) || pr.color || '#EDE6D6', logoScale: pick('logo_size', 100) / 100, posY: pick('position', 50) / 100,
    textAnim: pick('text_animation', 'rise'), logoAnim: pick('logo_animation', 'shine'), bg: pick('background', 'dust'),
    speed: pick('speed', 100) / 100, dur: pick('seconds', 4), toFM: FM.fromUnicode,
    logoFile: merged.logo_file ? absFile(merged.logo_file, 'Logo') : null,
    bgFile: merged.background_image ? absFile(merged.background_image, 'Background image') : null
  };
  R.registerFonts(safeFonts(), [o.font, o.fontSi, o.font2, o.fontSi2].filter(Boolean));
  const sin = /[\u0D80-\u0DFF]/, hasSi = [o.above, o.below, o.badge].some((t) => t && sin.test(t)), hasEn = [o.above, o.below, o.badge].some((t) => t && !sin.test(t));
  const miss = [];
  if (hasSi) {
    miss.push(...R.missingFonts([o.fontSi]));
    if (R.missingFonts([o.fontSi]).length) o.fontSi = R.BUNDLED_SI;
    if (o.fontSi2) { miss.push(...R.missingFonts([o.fontSi2])); if (R.missingFonts([o.fontSi2]).length) o.fontSi2 = ''; }
  }
  if (hasEn) { miss.push(...R.missingFonts([o.font])); if (o.font2) { miss.push(...R.missingFonts([o.font2])); if (R.missingFonts([o.font2]).length) o.font2 = ''; } }
  o.missing = miss.concat(pr.missing || []).filter((x, i, a) => a.indexOf(x) === i);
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
  return text('Saved ' + out + '\nBurned in ' + what + '. ' + W + '×' + H + ' at ' + fps + ' fps. Took ' + Math.round((Date.now() - t0) / 1000) + ' s.' + (o ? fontWarning(o, caps.map((c) => c.text)) : '') + (po && po.missing.length ? '\nℹ ' + po.missing.join(', ') + ' is not on this computer; the promo used a standard font.' : ''));
});

// ------------------------------------------------------------------ start

if (require.main === module) {
  server.connect(new StdioServerTransport()).catch((e) => { console.error(e); process.exit(1); });
}
module.exports = { server, splitOpts, buildCaps };
