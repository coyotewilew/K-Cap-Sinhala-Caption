/*
 * K-Cap MCP renderer: draws captions and promo end cards with the panel's own code
 * (js/styles.js, js/promo.js) on a Node canvas, and streams the frames to ffmpeg.
 */
'use strict';
const path = require('path');
const fs = require('fs');
const cp = require('child_process');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');

const ROOT = path.join(__dirname, '..');
const ST = require(path.join(ROOT, 'js/styles.js'));
const PR = require(path.join(ROOT, 'js/promo.js'));
const FM = require(path.join(ROOT, 'js/fmconvert.js'));
const KH = require(path.join(ROOT, 'js/hooks.js'));

// ------------------------------------------------------------------ fonts

const registered = new Set();
/** K-Cap's own free Unicode Sinhala font, used when no FM font is installed. */
const BUNDLED_SI_FILE = path.join(ROOT, 'fonts', 'NotoSansSinhala-Bold.ttf');
if (fs.existsSync(BUNDLED_SI_FILE)) { GlobalFonts.registerFromPath(BUNDLED_SI_FILE, ST.BUNDLED_SI); registered.add(BUNDLED_SI_FILE); }
/** Make fonts from the computer (and extra files) usable on the canvas. fontList: [{ family, file }]. */
function registerFonts(fontList, families) {
  const want = new Set(families.filter(Boolean));
  for (const f of fontList) {
    if ((want.has(f.family) || /^(fm|apex)/i.test(f.family)) && !registered.has(f.file)) {
      try { GlobalFonts.registerFromPath(f.file, f.family); } catch (e) { /* unreadable font file */ }
      registered.add(f.file);
    }
  }
}
function registerFontFile(file, family) {
  if (registered.has(file)) return;
  GlobalFonts.registerFromPath(file, family || undefined);
  registered.add(file);
}
function missingFonts(families) {
  const ctx = createCanvas(10, 10).getContext('2d');
  return [...new Set(families.filter(Boolean))].filter((f) => !ST.fontInstalled(ctx, f));
}

// ------------------------------------------------------------------ keyframes

/** Value of [[t, v], ...] keys at time t (linear, held at the ends). */
function keyAt(keys, t, dflt) {
  if (!keys || !keys.length) return dflt;
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const a = keys[i - 1], b = keys[i], f = b[0] === a[0] ? 1 : (t - a[0]) / (b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * f;
    }
  }
  return keys[keys.length - 1][1];
}

// ------------------------------------------------------------------ caption timeline

/**
 * Every caption image with its time and animation, as the panel would place them in Premiere.
 * o: { style, spoken, speed, posY, ...renderOpts }
 */
function captionItems(caps, o) {
  const st = ST.STYLES[o.style];
  const pop = ST.popKeys(o.style, { posY: o.posY, speed: o.speed });
  const items = [];
  caps.forEach((c, ci) => {
    if (hookOf(c, ci, o)) return; // drawn as a hook title instead
    ST.frames(c, o.style, { spoken: o.spoken, speed: o.speed }).forEach((f) => {
      items.push({
        cap: c, index: ci, start: f.start, end: f.end, active: f.active, tilt: ST.tilt(o.style, ci),
        opacity: ST.fadeKeys(f.end - f.start, f.fadeIn, f.fadeOut, f.xIn, o.speed),
        scale: pop && f.first ? pop.scale : null, anchor: pop && f.first ? pop.anchor : null, lane: f.lane || 0
      });
    });
  });
  items.sort((a, b) => a.start - b.start || a.lane - b.lane);
  return { items, lanes: st.crossfade ? 2 : 1 };
}

/** The hook of a caption when hooks are on, or null. */
function hookOf(c, ci, o) { return o.hook && o.hook.on ? KH.hookOf(c, ci, o.hook.look) : null; }
/** Drawing options of a hook title (index: caption number, for the random theme). */
function hookOpts(o, index) {
  const h = o.hook || {}, th = KH.theme(h.theme, index);
  return { pair: h.pair || 'auto', pairs: h.pairs || null, fontSi: h.fontSi || o.fonts[o.style], fontLatin: h.fontLatin || o.fonts.latin, italicLatin: h.italic !== false, toFM: FM.fromUnicode, accent: th.accent, accent2: th.accent2, red: th.red, text: th.text,
    side: h.side || 'auto', posY: h.posY, scale: h.scale || 1, lineSpacing: o.lineSpacing, speed: o.speed };
}
/** Hook titles with their times: [{ cap, hook, index, start, end }]. */
function hookItems(caps, o) {
  const out = [];
  caps.forEach((c, ci) => { const hk = hookOf(c, ci, o); if (hk) out.push({ cap: c, hook: hk, index: ci, start: c.start, end: c.end, opts: hookOpts(o, ci) }); });
  return out;
}

function renderOpts(o, W, H, it) {
  return {
    width: W, height: H, hlColor: o.hlColor, spokenColor: o.spokenColor, fonts: o.fonts, toFM: FM.fromUnicode,
    active: it ? it.active : -1, tilt: it ? it.tilt : 0, index: it ? it.index : 0,
    posY: o.posY, scale: o.scale, lineSpacing: o.lineSpacing, strongBig: o.strongBig,
    latinItalic: !!o.latinItalic, latinColor: o.latinItalic ? o.latinColor : null, altPos: !!o.altPos
  };
}

/** Draws video frames of the captions: frameAt(t) -> RGBA Buffer. */
function captionFramer(caps, o, W, H) {
  const { items } = captionItems(caps, o);
  const hooks = hookItems(caps, o), hookCv = createCanvas(W, H), hctx = hookCv.getContext('2d');
  const out = createCanvas(W, H), octx = out.getContext('2d');
  const cache = new Map(); // item -> canvas (only the few on screen are kept)
  function imageOf(it) {
    let c = cache.get(it);
    if (!c) {
      c = createCanvas(W, H);
      ST.render(c.getContext('2d'), it.cap.text, o.style, renderOpts(o, W, H, it));
      cache.set(it, c);
    }
    return c;
  }
  let from = 0, lastSig = null, lastBuf = null;
  return function frameAt(t) {
    while (from < items.length && items[from].end <= t) { cache.delete(items[from]); from++; }
    const live = [];
    for (let i = from; i < items.length && items[i].start <= t; i++) if (items[i].end > t) live.push(items[i]);
    const parts = live.map((it) => {
      const lt = t - it.start;
      return { it, a: keyAt(it.opacity, lt, 100) / 100, s: keyAt(it.scale, lt, 100) / 100 };
    });
    const hk = hooks.find((h) => t >= h.start && t < h.end);
    const sig = parts.map((p) => items.indexOf(p.it) + ':' + p.a.toFixed(3) + ':' + p.s.toFixed(3)).join('|') + (hk ? '|h' + t : '');
    if (sig === lastSig && lastBuf) return lastBuf; // nothing moved: same picture
    octx.clearRect(0, 0, W, H);
    for (const p of parts) {
      if (p.a <= 0) continue;
      octx.save();
      octx.globalAlpha = p.a;
      if (p.s !== 1 && p.it.anchor) {
        const ax = p.it.anchor[0] * W, ay = p.it.anchor[1] * H;
        octx.translate(ax, ay); octx.scale(p.s, p.s); octx.translate(-ax, -ay);
      }
      octx.drawImage(imageOf(p.it), 0, 0);
      octx.restore();
    }
    if (hk) { KH.draw(hctx, W, H, t - hk.start, hk.cap, hk.hook, hk.opts); octx.drawImage(hookCv, 0, 0); }
    lastSig = sig;
    lastBuf = Buffer.from(octx.getImageData(0, 0, W, H).data.buffer);
    return lastBuf;
  };
}

/** One finished caption as a PNG on a dark background (for Claude to look at). */
function captionPreview(cap, o, W, H, index) {
  const c = createCanvas(W, H), ctx = c.getContext('2d');
  const st = ST.STYLES[o.style];
  const hk = hookOf(cap, index || 0, o);
  if (hk) { // the hook once all its lines are in
    const T = KH.timeline(cap, hk, o.speed);
    KH.draw(ctx, W, H, Math.max(0, T.out - 0.05), cap, hk, hookOpts(o, index || 0));
    return onBackdrop(c, W, H);
  }
  const act = st.special === 'stack' ? -1 : (st.special || o.spoken) ? Math.min(1, ST.parse(cap.text).flat().length - 1) : -1;
  ST.render(ctx, cap.text, o.style, renderOpts(o, W, H, { active: act, tilt: ST.tilt(o.style, index || 0), index: index || 0 }));
  return onBackdrop(c, W, H);
}

function onBackdrop(c, W, H, maxW) {
  const scale = Math.min(1, (maxW || 540) / W), w = Math.round(W * scale), h = Math.round(H * scale);
  const p = createCanvas(w, h), x = p.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#5b5040'); g.addColorStop(1, '#141210');
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  x.drawImage(c, 0, 0, w, h);
  return p.toBuffer('image/png');
}

// ------------------------------------------------------------------ promo

async function promoAssets(o) {
  const a = { logo: null, bgImage: null, placeholder: false, makeCanvas: () => createCanvas(1, 1) };
  if (o.logoFile) a.logo = await loadImage(fs.readFileSync(o.logoFile));
  if (o.bg === 'image' && o.bgFile) a.bgImage = await loadImage(fs.readFileSync(o.bgFile));
  return a;
}
function promoFramer(o, assets, W, H) {
  const c = createCanvas(W, H), ctx = c.getContext('2d');
  return (t) => { PR.draw(ctx, W, H, t, o, assets); return Buffer.from(ctx.getImageData(0, 0, W, H).data.buffer); };
}
function promoPreview(o, assets, W, H) {
  const T = PR.timeline(o), c = createCanvas(W, H);
  PR.draw(c.getContext('2d'), W, H, Math.min(T.settled, T.out), o, Object.assign({}, assets, { placeholder: !assets.logo }));
  return onBackdrop(c, W, H);
}

// ------------------------------------------------------------------ ffmpeg

/** Size, frame rate and length of a video, from ffmpeg's own report. */
function probe(ffmpeg, file) {
  const r = cp.spawnSync(ffmpeg, ['-hide_banner', '-i', file], { encoding: 'utf8' });
  const txt = r.stderr || '';
  const v = /Stream #\S+.*?: Video: .*?(\d{2,5})x(\d{2,5})[^\n]*/.exec(txt);
  if (!v) throw new Error('No video found in ' + path.basename(file) + '.');
  let w = +v[1], h = +v[2];
  const fps = /([\d.]+) fps/.exec(v[0]) || /([\d.]+) tbr/.exec(v[0]);
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(txt);
  if (/rotation of -?90|rotate\s*:\s*-?(90|270)/.test(txt)) { const t = w; w = h; h = t; } // phone videos shot upright
  return { width: w, height: h, fps: fps ? +fps[1] : 30, duration: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0, hasAudio: /Stream #\S+.*?: Audio:/.test(txt) };
}

const FORMATS = {
  mov: { ext: '.mov', args: ['-c:v', 'prores_ks', '-profile:v', '4', '-pix_fmt', 'yuva444p10le', '-vendor', 'apl0'] },
  webm: { ext: '.webm', args: ['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '32', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '4', '-auto-alt-ref', '0'] }
};

/**
 * Stream frameAt(t) for every frame into ffmpeg.
 * job: { ffmpeg, W, H, fps, frames, frameAt, out, format } or with base: { video, startAt, hasAudio } to burn in.
 */
function encode(job, onProgress) {
  return new Promise((resolve, reject) => {
    const raw = ['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', job.W + 'x' + job.H, '-r', String(job.fps), '-i', 'pipe:0'];
    let args;
    if (job.base) {
      const off = job.base.startAt || 0;
      args = ['-y', '-hide_banner', '-loglevel', 'error', '-i', job.base.video].concat(raw, [
        '-filter_complex', '[1:v]setpts=PTS-STARTPTS+' + off.toFixed(3) + '/TB[o];[0:v][o]overlay=0:0:eof_action=pass:format=auto,format=yuv420p[v]',
        '-map', '[v]'], job.base.hasAudio ? ['-map', '0:a', '-c:a', 'copy'] : [],
        ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-movflags', '+faststart', job.out]);
    } else {
      args = ['-y', '-hide_banner', '-loglevel', 'error'].concat(raw, FORMATS[job.format].args, [job.out]);
    }
    const p = cp.spawn(job.ffmpeg, args, { stdio: ['pipe', 'ignore', 'pipe'] });
    let err = '', i = 0, failed = false;
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => { failed = true; reject(e); });
    p.on('close', (code) => { if (failed) return; code === 0 ? resolve(job.out) : reject(new Error('ffmpeg failed: ' + err.slice(-400))); });
    p.stdin.on('error', () => {}); // ffmpeg exited early: the close handler reports it
    const step = 1 / job.fps;
    function pump() {
      while (i < job.frames) {
        const ok = p.stdin.write(job.frameAt(i * step));
        i++;
        if (onProgress && i % 15 === 0) onProgress(i / job.frames);
        if (!ok) { p.stdin.once('drain', pump); return; }
      }
      p.stdin.end();
    }
    pump();
  });
}

module.exports = { BUNDLED_SI: ST.BUNDLED_SI, ST, PR, FM, KH, hookItems, registerFonts, registerFontFile, missingFonts, captionItems, captionFramer, captionPreview, promoAssets, promoFramer, promoPreview, probe, encode, FORMATS, keyAt };
