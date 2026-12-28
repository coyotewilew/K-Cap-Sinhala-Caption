/*
 * Caption styles P01, P02, P04, P05, P08 (from "Sinhala caption styles P01-P10" spec),
 * drawn on a canvas as transparent full-frame images.
 * Spec canvas is 1080x1920; other frame sizes are scaled (sizes by width, heights by height).
 * Markup in caption text: *word* = power word, "|" = line break.
 */
(function (root, factory) {
  var api = factory();
  root.CaptionStyles = api;
  if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var STYLES = {
    P01: { name: 'Clean Shadow', use: 'Default for podcasts & interviews', font: 'FM Ganganee', size: 78, maxLines: 2, shadow: 'soft', highlight: true },
    P02: { name: 'Soft Box', use: 'Bright or busy backgrounds', font: 'FM Ganganee', size: 72, maxLines: 2, lineBox: { fill: 'rgba(0,0,0,0.62)', r: 14, padY: 6, padX: 22 }, highlight: true },
    P04: { name: 'Bold One-Liner', use: 'Short punchy talking-head reels', font: 'FM Sandhyanee', size: 92, maxLines: 1, shadow: 'soft', highlight: true },
    P05: { name: 'Word Pill Karaoke', use: 'Follow speech word by word', font: 'FM Ganganee', size: 76, maxLines: 2, shadow: 'soft', karaoke: { r: 12, padY: 0, padX: 14, text: '#111111' } },
    P08: { name: 'Cinema Bar', use: 'Film / documentary feel', font: 'FM Ganganee', size: 70, maxLines: 2, bar: { top: 1270, bottom: 1520, fill: 'rgba(0,0,0,0.72)' }, highlight: true },
    // big bold YouTube style: 1-3 words, thick black outline, hard shadow, slight tilt, pops in (no fades)
    P10: { name: 'Big Pop', use: 'Bold YouTube style: 1–3 words that pop in', font: 'FM Sandhyanee', size: 105, maxLines: 1, highlight: true,
      centerY: 1340, pop: { outline: 18, shadow: 24, shadowX: 7, shadowY: 8 }, noFade: true },
    // P11-P13: one image per spoken word, cross-faded on two tracks (lanes) so only the new part appears
    P11: { name: 'Story Stack', use: 'Editorial: words appear as spoken, big slanted or bold key line', font: 'FM Sandhyanee', size: 82, bigSize: 150,
      centerY: 1390, special: 'stack', perWord: true, crossfade: 0.15 },
    P12: { name: 'Spotlight', use: 'The live word stands in the light', font: 'FM Sandhyanee', size: 118, centerY: 1380, special: 'spot', perWord: true, crossfade: 0.1 },
    P13: { name: 'Highlighter', use: 'A marker goes behind every word as it is spoken', font: 'FM Sandhyanee', size: 104, centerY: 1380, special: 'marker', perWord: true, crossfade: 0.15 }
  };
  var ORDER = ['P01', 'P02', 'P04', 'P05', 'P08', 'P10', 'P11', 'P12', 'P13'];
  var TILTS = [-3, 2, -2, 3]; // degrees, by caption number (P10)
  var POP_KEYS = [[0, 70], [0.06, 112], [0.12, 100]]; // scale %, seconds from the clip start (P10)
  var SPEC_W = 1080, SPEC_H = 1920, SAFE_W = 940, BOTTOM = 1490;
  var FADE_IN = 0.15, FADE_OUT = 0.12;
  var LATIN_SCALE = 0.72;

  var STRONG_SCALE = 1.2;
  function hasSinhala(s) { return /[\u0D80-\u0DFF]/.test(s); }

  /**
   * Caption text -> lines of { text, hl } tokens. Handles "|" breaks and two levels of power words:
   * *word* = power word (hl 1), **word** = the strongest word (hl 2). hl 0 = a normal word.
   */
  function parse(text) {
    var lines = [[]], open = 0;
    String(text).replace(/\n/g, ' | ').split(/\s+/).forEach(function (w) {
      if (!w) return;
      if (w === '|') { if (lines[lines.length - 1].length) lines.push([]); return; }
      // marks may sit inside punctuation: **ලංකාව**, or *word*.
      var lead = /^\*+/.exec(w), trail = /\*+[.,!?;:'"\u201D\u2019)\]]*$/.exec(w);
      var clean = w.replace(/\*+/g, '');
      if (lead && clean) open = lead[0].length >= 2 ? 2 : 1;
      if (clean) lines[lines.length - 1].push({ text: clean, hl: open });
      if (trail && (clean || !lead)) open = 0;
      else if (!clean && lead) open = open ? 0 : lead[0].length >= 2 ? 2 : 1; // a lone "*" opens or closes
    });
    if (!lines[lines.length - 1].length && lines.length > 1) lines.pop();
    return lines;
  }
  function plain(text) {
    return parse(text).map(function (l) { return l.map(function (t) { return t.text; }).join(' '); }).join(' ');
  }
  /** Text with *marks* on single words: "*a b*" -> "*a* *b*" (so splitting never breaks a mark). */
  function mark(t, hl) { return hl === 2 ? '**' + t + '**' : hl ? '*' + t + '*' : t; }
  function normalizeMarks(text) {
    return parse(text).map(function (l) { return l.map(function (t) { return mark(t.text, t.hl); }).join(' '); }).join(' | ');
  }
  /** Click on a word: normal -> power word -> strongest -> normal. */
  function toggleWord(text, index) {
    var n = 0;
    return parse(text).map(function (l) {
      return l.map(function (t) { var hl = n++ === index ? (t.hl + 1) % 3 : t.hl; return mark(t.text, hl); }).join(' ');
    }).join(' | ');
  }

  /**
   * Move the caption so its centre sits at opts.posY (0-1 of the frame height) and scale it by opts.scale,
   * around that centre. Returns true when a transform was pushed (the caller restores it).
   */
  function place(ctx, W, H, natural, opts) {
    var sc = opts.scale || 1, target = (opts.posY == null ? natural : opts.posY * H) + (opts.altPos && opts.index % 2 ? -0.075 * H : 0);
    if (sc === 1 && Math.abs(target - natural) < 0.5) return false;
    ctx.save(); ctx.translate(W / 2, target); ctx.scale(sc, sc); ctx.translate(-W / 2, -natural);
    return true;
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, h / 2, w / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /**
   * opts: { width, height, hlColor, fonts: { P01: 'FM Ganganee', ... , latin: 'Poppins' },
   *         toFM: function(unicode) -> FM text, active: index of the spoken word (P05) }
   */
  function layout(ctx, text, styleId, opts) {
    var st = STYLES[styleId];
    var s = opts.width / SPEC_W;
    var font = (opts.fonts && opts.fonts[styleId]) || st.font;
    var latin = (opts.fonts && opts.fonts.latin) || 'Poppins';
    var maxW = SAFE_W * s / (opts.scale || 1);
    var lines = parse(text);
    var words = [].concat.apply([], lines);
    // P04 is one line: ignore | breaks there
    if (st.maxLines === 1) lines = [words];
    var forced = lines.length > 1;
    var maxLines = st.maxLines;
    var size = st.size * s;

    var conv = convFor(font, opts);
    function measureAll(sz) {
      words.forEach(function (t) {
        t.sinhala = hasSinhala(t.text);
        t.draw = t.sinhala ? conv(t.text) : t.text;
        // the strongest word is drawn bigger (opts.strongBig)
        var z = t.hl === 2 && opts.strongBig && st.highlight ? sz * STRONG_SCALE : sz;
        t.font = t.sinhala ? Math.round(z) + 'px "' + font + '"' : (opts.latinItalic ? 'italic 700 ' : '600 ') + Math.round(z * LATIN_SCALE) + 'px "' + latin + '", "Helvetica Neue", Arial, sans-serif';
        ctx.font = t.font;
        t.w = ctx.measureText(t.draw).width;
      });
      ctx.font = sz + 'px "' + font + '"';
      var sp = ctx.measureText(' ').width || sz * 0.28;
      // P05: leave room for the pill so it never covers the gap between words
      return st.karaoke ? sp + 2 * st.karaoke.padX * s : sp;
    }
    function width(line, sp) { return line.reduce(function (a, t, i) { return a + t.w + (i ? sp : 0); }, 0); }
    function wrap(sp) {
      if (forced) return lines;
      var total = width(words, sp);
      if (maxLines === 1 || total <= maxW) return [words];
      // two lines: the most even split
      var best = null;
      for (var i = 1; i < words.length; i++) {
        var a = words.slice(0, i), b = words.slice(i), m = Math.max(width(a, sp), width(b, sp));
        if (!best || m < best.m) best = { m: m, lines: [a, b] };
      }
      return best ? best.lines : [words];
    }
    var sp, out;
    for (var tries = 0; tries < 12; tries++) {
      sp = measureAll(size);
      out = wrap(sp);
      var widest = Math.max.apply(null, out.map(function (l) { return width(l, sp); }));
      if (out.length <= maxLines && widest <= maxW) break;
      if (maxLines === 1 && size < st.size * s * 0.75) { maxLines = 2; size = st.size * s * 0.8; continue; } // too long for one line: use two rather than tiny text
      size *= 0.92; // shrink to fit the safe frame
    }
    return { lines: out, space: sp, size: size, s: s, words: words };
  }

  function render(ctx, text, styleId, opts) {
    var st = STYLES[styleId];
    if (st.special) return renderSpecial(ctx, text, styleId, opts);
    var W = opts.width, H = opts.height;
    var L = layout(ctx, text, styleId, opts);
    var s = L.s, lh = L.size * 1.3 * (opts.lineSpacing || 1), hl = opts.hlColor || '#FFCC2E', say = opts.spokenColor || hl;
    ctx.clearRect(0, 0, W, H);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    var n = L.lines.length, cy0;
    // where this style puts the caption's centre, then the user's position and size on top
    var natural = st.bar ? (st.bar.top + st.bar.bottom) / 2 / SPEC_H * H : st.centerY ? st.centerY / SPEC_H * H : BOTTOM / SPEC_H * H - n * lh / 2;
    var moved = place(ctx, W, H, natural, opts);
    L.center = natural / H;
    if (st.bar) {
      var top = st.bar.top / SPEC_H * H, bottom = st.bar.bottom / SPEC_H * H;
      ctx.fillStyle = st.bar.fill;
      ctx.fillRect(-W, top, 3 * W, bottom - top);
      cy0 = (top + bottom) / 2 - (n - 1) * lh / 2;
    } else if (st.centerY) {
      cy0 = st.centerY / SPEC_H * H - (n - 1) * lh / 2;
    } else {
      cy0 = BOTTOM / SPEC_H * H - n * lh + lh / 2;
    }
    if (st.pop && opts.tilt) {
      // tilt the whole caption around its centre
      var cyMid = cy0 + (n - 1) * lh / 2;
      ctx.save(); ctx.translate(W / 2, cyMid); ctx.rotate(opts.tilt * Math.PI / 180); ctx.translate(-W / 2, -cyMid);
    }
    var wordIndex = 0;
    L.lines.forEach(function (line, li) {
      var cy = cy0 + li * lh;
      var lw = line.reduce(function (a, t, i) { return a + t.w + (i ? L.space : 0); }, 0);
      var x = (W - lw) / 2;
      if (st.lineBox) {
        ctx.fillStyle = st.lineBox.fill;
        var bh = L.size * 1.12 + 2 * st.lineBox.padY * s;
        roundRect(ctx, x - st.lineBox.padX * s, cy - bh / 2, lw + 2 * st.lineBox.padX * s, bh, st.lineBox.r * s);
        ctx.fill();
      }
      line.forEach(function (t) {
        var active = st.karaoke && wordIndex === opts.active;
        if (active) {
          ctx.shadowColor = 'transparent';
          ctx.fillStyle = say;
          var ph = L.size * 1.12 + 2 * st.karaoke.padY * s;
          roundRect(ctx, x - st.karaoke.padX * s, cy - ph / 2, t.w + 2 * st.karaoke.padX * s, ph, st.karaoke.r * s);
          ctx.fill();
        }
        ctx.font = t.font;
        // the word being spoken (opts.active) gets the colour in every style; P05 puts it on a pill
        var spoken = !st.karaoke && wordIndex === opts.active;
        var colour = active ? st.karaoke.text : spoken ? say : (st.highlight && t.hl) ? hl : (!t.sinhala && opts.latinColor) ? opts.latinColor : '#FFFFFF';
        if (st.pop) {
          // hard black shadow, thick black outline, then the fill
          ctx.shadowColor = 'transparent'; ctx.lineJoin = 'round'; ctx.miterLimit = 2;
          ctx.fillStyle = '#000'; ctx.strokeStyle = '#000';
          ctx.lineWidth = st.pop.shadow * s;
          ctx.strokeText(t.draw, x + st.pop.shadowX * s, cy + st.pop.shadowY * s); ctx.fillText(t.draw, x + st.pop.shadowX * s, cy + st.pop.shadowY * s);
          ctx.lineWidth = st.pop.outline * s; ctx.strokeText(t.draw, x, cy);
          ctx.fillStyle = colour; ctx.fillText(t.draw, x, cy);
        } else if (st.shadow && !active) {
          // soft shadow: black 70 %, two layers (4 px + 14 px)
          ctx.fillStyle = colour;
          ctx.shadowColor = 'rgba(0,0,0,0.7)';
          ctx.shadowOffsetX = 0;
          ctx.shadowBlur = 14 * s; ctx.shadowOffsetY = 2 * s; ctx.fillText(t.draw, x, cy);
          ctx.shadowBlur = 4 * s; ctx.shadowOffsetY = 1 * s; ctx.fillText(t.draw, x, cy);
          ctx.shadowColor = 'transparent';
        } else {
          ctx.shadowColor = 'transparent';
          ctx.fillStyle = colour;
          ctx.fillText(t.draw, x, cy);
        }
        x += t.w + L.space;
        wordIndex++;
      });
    });
    if (st.pop && opts.tilt) ctx.restore();
    if (moved) ctx.restore();
    return L;
  }

  /**
   * The images one caption needs: one for most styles, one per spoken word for P05.
   * cap: { start, end, text, words? }. Returns [{ start, end, active, fadeIn, fadeOut }].
   */
  function frames(cap, styleId, opts) {
    var fade = !STYLES[styleId].noFade;
    var st = STYLES[styleId], perWord = st.karaoke || st.perWord || (opts && opts.spoken), speed = (opts && opts.speed) || 1;
    if (!perWord) return [{ start: cap.start, end: cap.end, active: -1, fadeIn: fade, fadeOut: fade, first: true }];
    var tokens = [].concat.apply([], parse(cap.text));
    var n = tokens.length;
    if (!n) return [];
    var times;
    if (cap.words && cap.words.length === n) times = cap.words.map(function (w) { return Math.max(cap.start, w.start); });
    else {
      var total = tokens.reduce(function (a, t) { return a + t.text.length + 1; }, 0), t0 = cap.start, d = cap.end - cap.start;
      times = tokens.map(function (t) { var st = t0; t0 += d * (t.text.length + 1) / total; return st; });
    }
    var out = [];
    for (var i = 0; i < n; i++) {
      var s = i === 0 ? cap.start : times[i], e = i === n - 1 ? cap.end : times[i + 1];
      if (e - s < 0.04) continue;
      out.push({ start: s, end: e, active: i, fadeIn: false, fadeOut: false, first: false });
    }
    if (out.length) {
      out[0].start = cap.start; out[0].first = true; out[out.length - 1].end = cap.end;
      out[0].fadeIn = fade; out[out.length - 1].fadeOut = fade;
    }
    if (st.crossfade) {
      // each image stays a little into the next one, on the other lane, while the next fades in over it
      out.forEach(function (f, k) {
        f.lane = k % 2;
        var next = out[k + 1], after = out[k + 2];
        if (next) {
          var limit = Math.min(after ? after.start : cap.end, cap.end);
          var extra = Math.min(st.crossfade / speed, Math.max(0, limit - f.end));
          f.end += extra;
          next.xIn = Math.round(extra * 1000) / 1000;
        }
      });
    }
    return out;
  }

  /** Opacity keyframes for one image clip (seconds from the clip start). */
  /** speed: 1 = normal, 2 = twice as fast (half the time). */
  function fadeKeys(dur, fadeIn, fadeOut, xIn, speed) {
    speed = speed || 1;
    var k = [], fi = Math.min(FADE_IN / speed, dur * 0.4), fo = Math.min(FADE_OUT / speed, dur * 0.4);
    if (fadeIn) { k.push([0, 0]); k.push([Math.round(fi * 1000) / 1000, 100]); }
    else if (xIn) { k.push([0, 0]); k.push([Math.round(Math.min(xIn, dur * 0.6) * 1000) / 1000, 100]); }
    if (fadeOut) { k.push([Math.round((dur - fo) * 1000) / 1000, 100]); k.push([Math.round(dur * 1000) / 1000, 0]); }
    return k;
  }

  // ------------------------------------------------------------------ P11-P13

  function shade(hex, amt) { // amt -1..1: darker..lighter
    var n = parseInt(String(hex).replace('#', ''), 16); if (isNaN(n)) n = 0xFFCC2E;
    var c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(function (v) { return Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt); });
    return 'rgb(' + c.join(',') + ')';
  }
  function alpha(hex, a) {
    var n = parseInt(String(hex).replace('#', ''), 16); if (isNaN(n)) n = 0xFFCC2E;
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  /** Measure tokens at a size; heavy = extra weight for Latin words. */
  function measure(ctx, toks, sz, font, latin, opts) {
    var conv = convFor(font, opts);
    toks.forEach(function (t) {
      t.sinhala = hasSinhala(t.text);
      t.draw = t.sinhala ? conv(t.text) : t.text;
      t.font = t.sinhala ? sz + 'px "' + font + '"' : (opts && opts.latinItalic ? 'italic 700 ' : '700 ') + Math.round(sz * LATIN_SCALE) + 'px "' + latin + '", "Helvetica Neue", Arial, sans-serif';
      ctx.font = t.font; t.w = ctx.measureText(t.draw).width; t.size = sz;
    });
  }
  function lineWidth(line, gap) { return line.reduce(function (a, t, i) { return a + t.w + (i ? gap : 0); }, 0); }
  /** Greedy wrap: at most maxWords per line and within maxW. */
  function wrapWords(toks, gap, maxW, maxWords) {
    var lines = [[]];
    toks.forEach(function (t) {
      var cur = lines[lines.length - 1];
      if (cur.length && (cur.length >= maxWords || lineWidth(cur.concat([t]), gap) > maxW)) lines.push([t]); else cur.push(t);
    });
    return lines.filter(function (l) { return l.length; });
  }
  function evenTwo(toks, gap) {
    var best = null;
    for (var i = 1; i < toks.length; i++) {
      var m = Math.max(lineWidth(toks.slice(0, i), gap), lineWidth(toks.slice(i), gap));
      if (!best || m < best.m) best = { m: m, lines: [toks.slice(0, i), toks.slice(i)] };
    }
    return best ? best.lines : [toks];
  }
  function drawText(ctx, t, x, y, fill, o) {
    ctx.save();
    if (o && o.skew) { ctx.translate(x, y); ctx.transform(1, 0, -0.22, 1, 0, 0); ctx.translate(-x, -y); }
    ctx.font = t.font; ctx.fillStyle = fill;
    if (o && o.shadow) { ctx.shadowColor = o.shadow[0]; ctx.shadowBlur = o.shadow[1]; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = o.shadow[2] || 0; }
    ctx.fillText(t.draw, x, y);
    if (o && o.glow) { ctx.shadowColor = o.glow[0]; ctx.shadowBlur = o.glow[1]; ctx.shadowOffsetY = 0; ctx.fillText(t.draw, x, y); }
    if (o && o.bold) { ctx.shadowColor = 'transparent'; ctx.lineJoin = 'round'; ctx.lineWidth = o.bold; ctx.strokeStyle = fill; ctx.strokeText(t.draw, x, y); }
    ctx.restore();
  }

  /**
   * P11 Story Stack, P12 Spotlight, P13 Highlighter.
   * opts.active: the word being spoken (-1 = show the whole caption as finished).
   * opts.index: the caption's number (P11 alternates slanted / bold and the two colours).
   * Colours: P11 opts.hlColor / opts.spokenColor (alternate); P12 opts.hlColor (the light);
   *          P13 opts.hlColor (line 1) / opts.spokenColor (line 2).
   */
  function renderSpecial(ctx, text, styleId, opts) {
    var st = STYLES[styleId], W = opts.width, H = opts.height, s = W / SPEC_W;
    var font = (opts.fonts && opts.fonts[styleId]) || st.font, latin = (opts.fonts && opts.fonts.latin) || 'Poppins';
    var toks = [].concat.apply([], parse(text)), n = toks.length, maxW = SAFE_W * s / (opts.scale || 1);
    var act = opts.active === undefined || opts.active < 0 ? n : opts.active;
    var c1 = opts.hlColor || '#FFCC2E', c2 = opts.spokenColor || c1;
    var cy = st.centerY / SPEC_H * H, idx = opts.index || 0;
    ctx.clearRect(0, 0, W, H);
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    toks.forEach(function (t, i) { t.i = i; });
    var ls = opts.lineSpacing || 1, moved = place(ctx, W, H, cy, opts);
    function done(r) { if (moved) ctx.restore(); r.center = cy / H; return r; }
    var lines = [], size = st.size * s, gap, k;

    if (st.special === 'stack') {
      // lines: words before the power words (small), the power words (big), the rest (small)
      var first = -1, last = -1;
      toks.forEach(function (t, i) { if (t.hl) { if (first < 0) first = i; last = i; } });
      if (first < 0) { first = last = n - 1; }
      var before = toks.slice(0, first), big = toks.slice(first, last + 1), after = toks.slice(last + 1);
      var bigSize = st.bigSize * s;
      for (k = 0; k < 10; k++) { measure(ctx, big, bigSize, font, latin, opts); if (lineWidth(big, bigSize * 0.22) <= maxW) break; bigSize *= 0.92; }
      measure(ctx, before.concat(after), size, font, latin, opts);
      gap = size * 0.22;
      wrapWords(before, gap, maxW, 4).forEach(function (l) { lines.push({ toks: l, big: false }); });
      lines.push({ toks: big, big: true });
      wrapWords(after, gap, maxW, 4).forEach(function (l) { lines.push({ toks: l, big: false }); });
      // stack tightly, leaving room for Sinhala vowel signs
      var y = 0;
      lines.forEach(function (l, li) {
        var sz = l.big ? bigSize : size, prevBig = li > 0 && lines[li - 1].big;
        y += li === 0 ? sz * 0.5 : ls * (prevBig ? bigSize * 0.42 + sz * 0.5 : l.big ? sz * 0.62 + size * 0.12 : sz * 0.8);
        l.y = y; l.size = sz;
        y += l.big ? sz * 0.12 : sz * 0.22;
      });
      var off = cy - y / 2;
      var slanted = idx % 2 === 0, col = Math.floor(idx / 2) % 2 === 0 ? c1 : c2;
      lines.forEach(function (l) {
        var g2 = l.size * 0.22, x = (W - lineWidth(l.toks, g2)) / 2, ly = l.y + off;
        l.toks.forEach(function (t) {
          if (t.i <= act) {
            var top = ly - l.size * 0.55, grad = ctx.createLinearGradient(0, top, 0, top + l.size * 1.05);
            if (l.big) {
              grad.addColorStop(0, shade(col, 0.45)); grad.addColorStop(0.5, col); grad.addColorStop(1, shade(col, -0.35));
              drawText(ctx, t, x, ly, grad, { skew: slanted, shadow: ['rgba(0,0,0,0.55)', 18 * s, 6 * s], glow: [alpha(col, 0.6), 30 * s], bold: slanted ? 0 : 3 * s });
            } else {
              grad.addColorStop(0, '#FFFFFF'); grad.addColorStop(1, '#B9B9B9');
              drawText(ctx, t, x, ly, grad, { shadow: ['rgba(0,0,0,0.55)', 18 * s, 6 * s], bold: 1.5 * s });
            }
          }
          x += t.w + g2;
        });
      });
      return done({ lines: lines, words: toks, size: size });
    }

    // P12 / P13: one size; shrink until it fits
    for (k = 0; k < 10; k++) {
      measure(ctx, toks, size, font, latin, opts);
      gap = size * (st.special === 'marker' ? 0.38 : 0.26);
      var cand = st.special === 'spot' ? wrapWords(toks, gap, maxW, 2) : (n >= 3 ? evenTwo(toks, gap) : [toks]);
      if (cand.length <= 3 && Math.max.apply(null, cand.map(function (l) { return lineWidth(l, gap); })) <= maxW) { lines = cand; break; }
      lines = cand; size *= 0.92;
    }
    var lh = size * (st.special === 'marker' ? 1.12 : 1.02) * ls, y0 = cy - (lines.length - 1) * lh / 2;

    if (st.special === 'spot') {
      // a pool of light behind the live word, every other word dim grey (solid, so cross-fades stay even)
      var live = null;
      lines.forEach(function (l, li) {
        var x = (W - lineWidth(l, gap)) / 2;
        l.forEach(function (t) { t.x = x; t.y = y0 + li * lh; x += t.w + gap; if (t.i === act) live = t; });
      });
      if (live) {
        var cx = live.x + live.w / 2, r = ctx.createRadialGradient(cx, live.y, 10 * s, cx, live.y, live.w * 0.9 + 120 * s);
        r.addColorStop(0, alpha(c1, 0.62)); r.addColorStop(0.45, alpha(c1, 0.18)); r.addColorStop(1, alpha(c1, 0));
        ctx.fillStyle = r; ctx.fillRect(0, 0, W, H);
      }
      toks.forEach(function (t) {
        if (t === live) drawText(ctx, t, t.x, t.y, '#FFFFFF', { glow: [c1, 40 * s], shadow: ['rgba(255,243,214,0.9)', 12 * s, 0], bold: 2 * s });
        else drawText(ctx, t, t.x, t.y, '#8E8E8E', { shadow: ['rgba(0,0,0,0.5)', 10 * s, 4 * s], bold: 2 * s });
      });
      return done({ lines: lines, words: toks, size: size });
    }

    // marker: words spoken so far sit on a coloured box (line 1 / line 2 colours), the rest are white
    lines.forEach(function (l, li) {
      var x = (W - lineWidth(l, gap)) / 2, y = y0 + li * lh, padX = 12 * s, h = size * 1.12;
      l.forEach(function (t) {
        if (t.i <= act) {
          ctx.fillStyle = li % 2 === 0 ? c1 : c2;
          roundRect(ctx, x - padX, y - size * 0.58, t.w + 2 * padX, h, 8 * s); ctx.fill();
          drawText(ctx, t, x, y, '#16151A', { bold: 2 * s });
        } else drawText(ctx, t, x, y, '#FFFFFF', { shadow: ['rgba(0,0,0,0.6)', 12 * s, 4 * s], bold: 2 * s });
        x += t.w + gap;
      });
    });
    return done({ lines: lines, words: toks, size: size });
  }

  /** Pop-in scale keys and the point to scale around ([x, y] as 0-1 of the frame), or null. */
  function popKeys(styleId, opts) {
    var st = STYLES[styleId], speed = (opts && opts.speed) || 1, y = opts && opts.posY != null ? opts.posY : st.centerY / SPEC_H;
    if (!st.pop) return null;
    return { scale: POP_KEYS.map(function (k) { return [Math.round(k[0] / speed * 1000) / 1000, k[1]]; }), anchor: [0.5, y] };
  }
  function tilt(styleId, index) { return STYLES[styleId].pop ? TILTS[index % TILTS.length] : 0; }

  /** True when a font family seems installed (its text width differs from both fallbacks). */
  /** FM fonts need FM text; Unicode Sinhala fonts (Noto Sans Sinhala, Iskoola Pota…) take Unicode as it is. */
  function isFM(family) { return /^(fm\s?[a-z]|apex)/i.test(family || ''); } // FM-layout fonts (FM… and the apex series)
  function convFor(font, opts) { return isFM(font) && opts.toFM ? opts.toFM : function (x) { return x; }; }
  /** The free Unicode Sinhala font that comes with K-Cap (fonts/NotoSansSinhala-Bold.ttf). */
  var BUNDLED_SI = 'Noto Sans Sinhala';
  function fontInstalled(ctx, family, sample) {
    sample = sample || 'wdhqfndajka ABCxyz 123 \u0D85\u0DBA\u0DD4\u0DB6\u0DDD';
    var r = ['monospace', 'serif'].map(function (fb) {
      ctx.font = '40px ' + fb; var a = ctx.measureText(sample).width;
      ctx.font = '40px "' + family + '", ' + fb; return Math.abs(ctx.measureText(sample).width - a) > 0.5;
    });
    return r[0] || r[1];
  }

  return {
    STYLES: STYLES, ORDER: ORDER, FADE_IN: FADE_IN, FADE_OUT: FADE_OUT,
    parse: parse, plain: plain, normalizeMarks: normalizeMarks, toggleWord: toggleWord, mark: mark,
    layout: layout, render: render, frames: frames, fadeKeys: fadeKeys, fontInstalled: fontInstalled, popKeys: popKeys, tilt: tilt, isFM: isFM, hasSinhala: hasSinhala, BUNDLED_SI: BUNDLED_SI
  };
});
