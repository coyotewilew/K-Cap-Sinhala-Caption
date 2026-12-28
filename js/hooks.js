/*
 * K-Cap hook titles: big stacked text for the key lines of a video (the hook, a price, a call to action),
 * drawn on a canvas as transparent full-frame images. The lines appear one by one as they are spoken,
 * then the whole title fades out. Normal captions are not shown while a hook is on screen.
 *
 * A hook lives on a caption: cap.hook = { lines: ['…', '…'], look: 'stack' }.
 * Line markup: *word* = accent colour, **word** = the big word (looks that have one).
 * Sizes are for a 1080-pixel short side and scale with the frame.
 */
(function (root, factory) {
  var api = factory();
  root.KHooks = api;
  if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var LOOKS = {
    stack: { name: 'Stack', use: 'Small line, accent line, one huge word, underline' },
    tag: { name: 'Tag', use: 'Lines with the last one on a tilted colour tag' },
    banner: { name: 'Banner', use: 'Tilted, the middle line on a colour band' },
    label: { name: 'Label', use: 'Small pill on top, huge line, small red box below' },
    steps: { name: 'Steps', use: 'One or two words a line, colours taking turns' },
    price: { name: 'Big number', use: 'A price or number in green, then a line' }
  };
  var ORDER = ['stack', 'tag', 'banner', 'label', 'steps', 'price'];
  var SINHALA = /[\u0D80-\u0DFF]/;
  var REVEAL = 0.28, BOX_IN = 0.18, SWOOSH = 0.35, OUT = 0.25;

  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function ease(x) { x = clamp01(x); return 1 - Math.pow(1 - x, 3); }
  /**
   * Font pairings for hooks: a display font for the big line (the huge word, the band, the tag, the number)
   * and a body font for the other lines. Each list is tried in order; Unicode open fonts come last.
   */
  var PAIRS = [
    { id: 'script', name: 'Script', desc: 'Bold hand-lettered headline', si: [['apex-a.pura-023', 'apex-a.pura-030', 'FM Derana', 'FMDerana', 'Noto Sans Sinhala'], ['FM Samantha', 'FMSamantha', 'FM Basuru', 'FMBasuru', 'FM Sandhyanee', 'FMSandhyanee', 'FM Ganganee', 'FMGanganee', 'FM Gemunu', 'FMGemunu', 'Noto Sans Sinhala']], en: [['Playfair Display', 'Georgia'], ['Poppins', 'Arial']] },
    { id: 'marker', name: 'Marker', desc: 'Fast marker-pen headline', si: [['apex-a.pura-032', 'apex-a.pura-033', 'FM Derana', 'FMDerana', 'Noto Sans Sinhala'], ['FM Basuru', 'FMBasuru', 'FM Samantha', 'FMSamantha', 'FM Sandhyanee', 'FMSandhyanee', 'FM Ganganee', 'FMGanganee', 'FM Gemunu', 'FMGemunu', 'Noto Sans Sinhala']], en: [['Anton', 'Impact', 'Arial Black'], ['Montserrat', 'Poppins', 'Arial']] },
    { id: 'heavy', name: 'Heavy', desc: 'Extra-black headline', si: [['apex-a.pura-045', 'apex-a.pura-046', 'FM Derana', 'FMDerana', 'Noto Sans Sinhala'], ['FM Gemunu', 'FMGemunu', 'FM Samantha', 'FMSamantha', 'FM Basuru', 'FMBasuru', 'FM Sandhyanee', 'FMSandhyanee', 'FM Ganganee', 'FMGanganee', 'Noto Sans Sinhala']], en: [['Anton', 'Impact', 'Arial Black'], ['Oswald', 'Arial']] },
    { id: 'festive', name: 'Festive', desc: 'Decorative headline for events and offers', si: [['apex-a.pura-039', 'apex-a.pura-045', 'FM Derana', 'FMDerana', 'Noto Sans Sinhala'], ['FM Sandhyanee', 'FMSandhyanee', 'FM Samantha', 'FMSamantha', 'FM Basuru', 'FMBasuru', 'FM Ganganee', 'FMGanganee', 'FM Gemunu', 'FMGemunu', 'Noto Sans Sinhala']], en: [['Bebas Neue', 'Oswald', 'Impact'], ['Poppins', 'Arial']] },
    { id: 'casual', name: 'Casual', desc: 'Rounded brush headline', si: [['apex-a.pura-030', 'apex-a.pura-023', 'FM Derana', 'FMDerana', 'Noto Sans Sinhala'], ['FM Ganganee', 'FMGanganee', 'FM Samantha', 'FMSamantha', 'FM Basuru', 'FMBasuru', 'FM Sandhyanee', 'FMSandhyanee', 'FM Gemunu', 'FMGemunu', 'Noto Sans Sinhala']], en: [['Montserrat', 'Poppins', 'Arial'], ['Poppins', 'Arial']] },
    { id: 'brush', name: 'Brush', desc: 'Italic brush headline', si: [['apex-a.pura-033', 'apex-a.pura-032', 'FM Derana', 'FMDerana', 'Noto Sans Sinhala'], ['FM Sandhyanee', 'FMSandhyanee', 'FM Samantha', 'FMSamantha', 'FM Basuru', 'FMBasuru', 'FM Ganganee', 'FMGanganee', 'FM Gemunu', 'FMGemunu', 'Noto Sans Sinhala']], en: [['Anton', 'Impact', 'Arial Black'], ['Poppins', 'Arial']] },
    { id: 'bold', name: 'Bold', desc: 'Strong upright headline', si: [['apex-a.pura-038', 'apex-a.pura-045', 'FM Derana', 'FMDerana', 'Noto Sans Sinhala'], ['FM Ganganee', 'FMGanganee', 'FM Samantha', 'FMSamantha', 'FM Basuru', 'FMBasuru', 'FM Sandhyanee', 'FMSandhyanee', 'FM Gemunu', 'FMGemunu', 'Noto Sans Sinhala']], en: [['Anton', 'Impact', 'Arial Black'], ['Poppins', 'Arial']] },
    { id: 'slab', name: 'Slab', desc: 'Thick slab headline', si: [['apex-a.pura-046', 'apex-a.pura-045', 'FM Derana', 'FMDerana', 'Noto Sans Sinhala'], ['FM Basuru', 'FMBasuru', 'FM Samantha', 'FMSamantha', 'FM Sandhyanee', 'FMSandhyanee', 'FM Ganganee', 'FMGanganee', 'FM Gemunu', 'FMGemunu', 'Noto Sans Sinhala']], en: [['Bebas Neue', 'Impact'], ['Montserrat', 'Arial']] },
    { id: 'poster', name: 'Poster', desc: 'Tall condensed headline', si: [['apex-a.pura-047', 'apex-a.pura-038', 'FM Derana', 'FMDerana', 'Noto Sans Sinhala'], ['FM Gemunu', 'FMGemunu', 'FM Samantha', 'FMSamantha', 'FM Basuru', 'FMBasuru', 'FM Sandhyanee', 'FMSandhyanee', 'FM Ganganee', 'FMGanganee', 'Noto Sans Sinhala']], en: [['Bebas Neue', 'Oswald', 'Impact'], ['Oswald', 'Arial Narrow', 'Arial']] },
    { id: 'italic', name: 'Italic', desc: 'Leaning calligraphic headline', si: [['apex-a.pura-037', 'apex-a.pura-031', 'FM Derana', 'FMDerana', 'Noto Sans Sinhala'], ['FM Basuru', 'FMBasuru', 'FM Samantha', 'FMSamantha', 'FM Sandhyanee', 'FMSandhyanee', 'FM Ganganee', 'FMGanganee', 'FM Gemunu', 'FMGemunu', 'Noto Sans Sinhala']], en: [['Playfair Display', 'Georgia'], ['Poppins', 'Arial']] },
    { id: 'calligraphy', name: 'Calligraphy', desc: 'Pen calligraphy headline', si: [['apex-a.pura-031', 'apex-a.pura-037', 'FM Derana', 'FMDerana', 'Noto Sans Sinhala'], ['FM Samantha', 'FMSamantha', 'FM Basuru', 'FMBasuru', 'FM Sandhyanee', 'FMSandhyanee', 'FM Ganganee', 'FMGanganee', 'FM Gemunu', 'FMGemunu', 'Noto Sans Sinhala']], en: [['Playfair Display', 'Didot', 'Georgia'], ['Georgia', 'Times New Roman']] },
    { id: 'soft', name: 'Soft', desc: 'Gentle slanted headline', si: [['apex-a.pura-042', 'apex-a.pura-043', 'FM Derana', 'FMDerana', 'Noto Sans Sinhala'], ['FM Samantha', 'FMSamantha', 'FM Basuru', 'FMBasuru', 'FM Sandhyanee', 'FMSandhyanee', 'FM Ganganee', 'FMGanganee', 'FM Gemunu', 'FMGemunu', 'Noto Sans Sinhala']], en: [['Playfair Display', 'Georgia'], ['Poppins', 'Arial']] }
  ];
  /** Auto: pairings that suit each look; a hook gets one of them (always the same one for the same text). */
  var AUTO_PAIR = { stack: ['script', 'heavy', 'brush'], tag: ['marker', 'italic'], banner: ['casual', 'bold'], label: ['festive', 'slab'], steps: ['bold', 'soft'], price: ['poster', 'heavy'] };
  function pickFont(list, has, families) {
    var norm = function (x) { return String(x).toLowerCase().replace(/[^a-z]/g, ''); }, i, j;
    for (i = 0; i < list.length; i++) if (has(list[i])) return list[i];
    for (i = 0; i < list.length; i++) if (/^fm/i.test(list[i])) for (j = 0; j < (families || []).length; j++) if (norm(families[j]) === norm(list[i])) return families[j];
    return null;
  }
  /** Find installed fonts for every pairing: { id: { si, si2, en, en2, missing: [] } }. has(name) says whether a family is installed. */
  function resolvePairs(has, families) {
    var out = {};
    PAIRS.forEach(function (P) {
      var r = { missing: [] };
      [['si', P.si[0]], ['si2', P.si[1]], ['en', P.en[0]], ['en2', P.en[1]]].forEach(function (q) {
        var f = pickFont(q[1], has, families);
        var norm = function (x) { return String(x).toLowerCase().replace(/[^a-z0-9]/g, ''); };
        if (f) r[q[0]] = f;
        if (q[0].charAt(0) === 's' && (!f || norm(f) !== norm(q[1][0]))) r.missing.push(q[1][0]); // its first choice is not installed
        if (f && q[0].charAt(0) === 's' && f !== q[1][0] && /^fm/i.test(q[1][0]) && !/^fm/i.test(f)) r[q[0] + 'Sub'] = q[1][0]; // a stand-in for the FM font
      });
      out[P.id] = r;
    });
    return out;
  }
  /** The pairing used for a look: o.pair = 'auto' (default), a pairing id or 'off'; o.pairs from resolvePairs. */
  /** The pairing for a hook: o.pair = 'auto' (default), a pairing id or 'off'; o.pairs from resolvePairs. key: the hook's text. */
  function pairIdFor(look, o, key) {
    if (!o.pairs || o.pair === 'off') return null;
    if (o.pair && o.pair !== 'auto') return o.pairs[o.pair] ? o.pair : null;
    var list = (AUTO_PAIR[look] || ['impact']).filter(function (id) { return o.pairs[id] && !o.pairs[id].missing.length; });
    if (!list.length) list = AUTO_PAIR[look] || ['impact'];
    var h = 0, k = String(key || ''); for (var i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) >>> 0;
    return list[h % list.length];
  }
  function pairFor(look, o, key) { var id = pairIdFor(look, o, key); return id ? o.pairs[id] : null; }
  /** Fonts for one line: the display font for big lines, the body font for the others. */
  function fontsFor(look, display, o, key) {
    var p = pairFor(look, o, key);
    if (!p) return { si: o.fontSi, en: o.fontLatin };
    return display ? { si: p.si || o.fontSi, en: p.en || o.fontLatin, paired: true, display: true } : { si: p.si2 || o.fontSi, en: p.en2 || o.fontLatin, paired: true };
  }

  function isFM(f) { return /^(fm\s?[a-z]|apex)/i.test(f || ''); }
  function plain(t) { return String(t || '').replace(/\*+/g, ''); }
  function words(t) { return plain(t).replace(/\|/g, ' ').split(/\s+/).filter(Boolean); }

  /** Split a caption's text into 2-4 short lines of even length (keeps *marks*). */
  function autoLines(text) {
    var ws = String(text || '').replace(/\s*\|\s*/g, ' ').split(/\s+/).filter(Boolean);
    if (ws.length <= 3) return ws;
    // the **big word** gets a line of its own, with the words before and after it around it
    var big = -1;
    ws.forEach(function (w, i) { if (big < 0 && /^\*\*/.test(w)) big = i; });
    if (big >= 0 && ws.length <= 9) {
      var part = function (a) { // one line, or two even lines
        if (a.length <= 3) return a.length ? [a.join(' ')] : [];
        var total = a.join(' ').length, at = 1, acc = 0;
        for (var i = 0; i < a.length - 1; i++) { acc += a[i].length + 1; if (acc >= total / 2) { at = i + 1; break; } }
        return [a.slice(0, at).join(' '), a.slice(at).join(' ')];
      };
      return part(ws.slice(0, big)).concat([ws[big]], part(ws.slice(big + 1)));
    }
    var n = ws.length <= 6 ? 3 : 4, len = ws.map(function (w) { return plain(w).length + 1; }), best = null;
    // every way to cut the words into n lines; keep the one with the shortest longest line
    (function cut(from, k, acc, worst) {
      // a line never starts with a one-letter word such as "ට" (it belongs to the word before it)
      if (from > 0 && plain(ws[from]).replace(/[.,!?]/g, '').length <= 1) worst += 6;
      if (best && worst >= best.worst) return;
      if (k === 1) {
        var last = len.slice(from).reduce(function (x, y) { return x + y; }, 0), w = Math.max(worst, last);
        if (!best || w < best.worst) best = { worst: w, cuts: acc.concat([from]) };
        return;
      }
      var sum = 0;
      for (var i = from; i < ws.length - k + 1; i++) { sum += len[i]; cut(i + 1, k - 1, acc.concat([from]), Math.max(worst, sum)); }
    })(0, n, [], 0);
    var cuts = best.cuts.concat([ws.length]);
    return cuts.slice(0, -1).map(function (c, i) { return ws.slice(c, cuts[i + 1]).join(' '); });
  }

  /** A look that suits the lines (index varies it between hooks). */
  function autoLook(lines, index) {
    var all = lines.join(' ');
    if (/\d/.test(plain(lines[0] || ''))) return 'price';
    if (lines.length >= 4 && lines.every(function (l) { return words(l).length <= 2; })) return 'steps';
    var cycle = lines.length === 2 ? ['tag', 'price', 'tag'] : lines.length === 3 ? ['banner', 'tag', 'stack', 'label'] : ['stack', 'label', 'banner', 'stack'];
    if (/\*\*/.test(all) && lines.length >= 3 && index % 2 === 0) return 'stack';
    return cycle[(index || 0) % cycle.length];
  }

  /** The hook of a caption with defaults filled in, or null. */
  function hookOf(cap, index, dfltLook) {
    if (!cap || !cap.hook) return null;
    // lines from an older text (the caption was edited since): split the new text again
    var own = cap.hook.lines && cap.hook.lines.length && sameWords(cap.hook.lines, cap.text);
    var lines = (own ? cap.hook.lines : autoLines(cap.text)).filter(function (l) { return plain(l).trim(); });
    if (!lines.length) return null;
    var look = LOOKS[cap.hook.look] ? cap.hook.look : LOOKS[dfltLook] ? dfltLook : autoLook(lines, index || 0);
    return { lines: lines, look: look };
  }

  /** When each line appears (seconds from the caption start), from the word times when there are any. */
  function timeline(cap, hook, speed) {
    speed = speed || 1;
    var dur = Math.max(0.5, cap.end - cap.start), counts = hook.lines.map(function (l) { return words(l).length; });
    var n = counts.reduce(function (a, b) { return a + b; }, 0), lineT = [], i, k = 0;
    var times = cap.words && cap.words.length === n ? cap.words.map(function (w) { return Math.max(0, w.start - cap.start); }) : null;
    var span = Math.min(dur * 0.7, dur - 0.4);
    for (i = 0; i < counts.length; i++) {
      lineT.push(times ? times[k] || 0 : Math.max(0, span) * k / Math.max(1, n));
      k += counts[i];
    }
    lineT[0] = 0;
    // never two lines in the same moment
    for (i = 1; i < lineT.length; i++) if (lineT[i] < lineT[i - 1] + 0.12 / speed) lineT[i] = lineT[i - 1] + 0.12 / speed;
    var last = lineT[lineT.length - 1];
    return { dur: dur, lineT: lineT, swoosh: Math.min(dur - OUT / speed - 0.05, last + 0.15 / speed), out: dur - OUT / speed };
  }

  // ------------------------------------------------------------------ layout

  /** What each line looks like, for a look: { size (× unit), fill, box, boxText, italic, rotate }. */
  function roles(look, n, lines, o) {
    var A = o.accent || '#FFD21F', A2 = o.accent2 || '#7CF03C', RED = o.red || '#E5252A', W = o.text || '#FFFFFF';
    var big = -1, i, out = [];
    lines.forEach(function (l, j) { if (big < 0 && /\*\*/.test(l)) big = j; });
    if (look === 'stack') {
      if (big < 0) { // the line with the longest word
        var best = -1; lines.forEach(function (l, j) { var m = Math.max.apply(null, words(l).map(function (w) { return w.length; })); if (m > best) { best = m; big = j; } });
        if (n >= 3 && big === 0) big = 1;
      }
      for (i = 0; i < n; i++) {
        if (i === big) out.push({ size: 1.3, fill: A, italicLatin: true });
        else if (i === 0 && n >= 3) out.push({ size: 0.5, fill: W });
        else if (i === big - 1) out.push({ size: 0.72, fill: A, italicLatin: true });
        else out.push({ size: 0.62, fill: W });
      }
      out.swoosh = true;
    } else if (look === 'tag') {
      for (i = 0; i < n; i++) out.push(i === n - 1 ? { size: 0.66, fill: '#111111', box: A, rotate: -4 } : { size: i === n - 2 ? 0.72 : 0.6, fill: W });
    } else if (look === 'banner') {
      var band = n >= 3 ? 1 : 0;
      for (i = 0; i < n; i++) out.push(i === band ? { size: 0.68, fill: '#111111', box: A, band: true } : i === 0 ? { size: 0.6, fill: W, box: 'rgba(10,10,14,0.78)' } : { size: 0.72, fill: W, italicLatin: true });
      out.rotate = -7;
    } else if (look === 'label') {
      for (i = 0; i < n; i++) {
        if (i === 0 && n >= 2) out.push({ size: 0.38, fill: '#111111', box: '#FFFFFF', pill: true, rotate: -3 });
        else if (i === (n >= 2 ? 1 : 0)) out.push({ size: 1.1, fill: W });
        else if (i === 2) out.push({ size: 0.46, fill: '#FFFFFF', box: RED, italicLatin: true });
        else out.push({ size: 0.4, fill: W });
      }
    } else if (look === 'steps') {
      for (i = 0; i < n; i++) out.push({ size: 0.78, fill: i % 2 ? A : W, display: i % 2 === 1 });
    } else { // price
      for (i = 0; i < n; i++) out.push(i === 0 ? { size: 1.05, fill: A2, italicLatin: true } : { size: 0.72, fill: W });
    }
    return out;
  }

  function lineFont(sz, latin, o, italic, F) {
    F = F || { si: o.fontSi, en: o.fontLatin };
    // with a pairing the big line is heavy and the other lines lighter; FM fonts have one weight
    var wEn = F.paired ? (F.display ? '800 ' : '600 ') : '700 ', wSi = isFM(F.si) ? '' : F.paired ? (F.display ? '800 ' : '500 ') : '';
    return latin ? (italic ? 'italic ' : '') + wEn + Math.round(sz) + 'px "' + (F.en || 'Georgia') + '", Georgia, "Times New Roman", serif'
      : wSi + Math.round(sz) + 'px "' + (F.si || 'FM Sandhyanee') + '", sans-serif';
  }

  /** Measure every line; shrink lines that are wider than maxW. */
  function layout(ctx, W, H, hook, o) {
    var short = Math.min(W, H), unit = (H > W * 1.2 ? 120 : 150) * short / 1080 * (o.scale || 1);
    var vertical = H > W * 1.2, side = o.side || 'auto';
    if (side === 'auto') side = vertical ? 'center' : 'right';
    var maxW = (side === 'center' ? 0.84 : 0.46) * W;
    var R = roles(hook.look, hook.lines.length, hook.lines, o);
    var L = hook.lines.map(function (text, i) {
      var r = R[i], sz = unit * r.size, toks;
      var display = r.display !== undefined ? r.display : r.size >= 0.9 || !!r.band || (!!r.box && !r.pill && !!r.rotate);
      var F = fontsFor(hook.look, display, o, hook.lines.join(' '));
      var conv = isFM(F.si) && o.toFM ? o.toFM : function (x) { return x; };
      function measure(size) {
        toks = [];
        var open = 0;
        String(text).split(/\s+/).filter(Boolean).forEach(function (w) {
          var lead = /^\*+/.exec(w), trail = /\*+[.,!?;:'"\u201D\u2019)\]]*$/.exec(w), clean = w.replace(/\*+/g, '');
          if (lead && clean) open = lead[0].length >= 2 ? 2 : 1;
          if (clean) {
            var si = SINHALA.test(clean), latinSz = size * (si ? 1 : 0.92);
            var t = { text: clean, si: si, draw: si ? conv(clean) : clean, accent: open === 1, font: lineFont(si ? size : latinSz, !si, o, o.italicLatin !== false, F) };
            ctx.font = t.font; t.w = ctx.measureText(t.draw).width; toks.push(t);
          }
          if (trail && (clean || !lead)) open = 0;
        });
        ctx.font = lineFont(size, false, o, false, F);
        var space = ctx.measureText(' ').width || size * 0.28;
        return { toks: toks, space: space, w: toks.reduce(function (a, t, k) { return a + t.w + (k ? space : 0); }, 0) };
      }
      var m = measure(sz), pad = r.box ? sz * (r.pill ? 0.7 : 0.45) * 2 : 0;
      for (var tries = 0; tries < 10 && m.w + pad > maxW; tries++) { sz *= Math.max(0.6, (maxW - pad) / (m.w || 1)) * 0.98; m = measure(sz); pad = r.box ? sz * (r.pill ? 0.7 : 0.45) * 2 : 0; }
      return { text: text, role: r, display: display, fonts: F, size: sz, toks: m.toks, space: m.space, w: m.w, h: sz * (r.box ? 1.32 : 1.12) };
    });
    var gap = unit * 0.05 * (o.lineSpacing || 1), total = L.reduce(function (a, l) { return a + l.h; }, 0) + gap * (L.length - 1) + (R.swoosh ? unit * 0.35 : 0);
    var cx = side === 'left' ? W * 0.28 : side === 'right' ? W * 0.72 : W / 2;
    var cy = (o.posY !== null && o.posY !== undefined ? o.posY : vertical ? 0.36 : 0.42) * H;
    return { lines: L, unit: unit, gap: gap, total: total, cx: cx, cy: cy, rotate: R.rotate || 0, swoosh: !!R.swoosh, side: side };
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, h / 2, w / 2);
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  /** Two quick brush strokes under the title. p: 0-1 (draws from left to right). */
  function swoosh(ctx, cx, y, w, colour, unit, p) {
    if (p <= 0) return;
    ctx.save();
    ctx.strokeStyle = colour; ctx.lineCap = 'round';
    var x0 = cx - w / 2, strokes = [[0, 0.06, 1, -0.02, 0.09], [0.12, 0.2, 0.85, 0.15, 0.06]];
    strokes.forEach(function (s, k) {
      var q = clamp01(p * 1.6 - k * 0.6);
      if (q <= 0) return;
      ctx.lineWidth = unit * s[4];
      ctx.beginPath();
      var ax = x0 + w * s[0], ay = y + unit * s[1], bx = x0 + w * s[2], by = y + unit * s[3];
      ctx.moveTo(ax, ay);
      ctx.quadraticCurveTo((ax + bx) / 2, (ay + by) / 2 + unit * 0.05, ax + (bx - ax) * q, ay + (by - ay) * q);
      ctx.stroke();
    });
    ctx.restore();
  }

  /**
   * Draw the hook of a caption at time t (seconds from the caption start).
   * o: { fontSi, fontLatin, toFM, accent, accent2, red, text, side, posY, scale, lineSpacing, speed, shadow, italicLatin }
   */
  function draw(ctx, W, H, t, cap, hook, o) {
    o = o || {};
    var speed = o.speed || 1, T = timeline(cap, hook, speed), L = layout(ctx, W, H, hook, o);
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    var outP = t > T.out ? clamp01((t - T.out) / (OUT / speed)) : 0;
    ctx.globalAlpha = 1 - outP;
    ctx.translate(L.cx, L.cy);
    if (L.rotate) ctx.rotate(L.rotate * Math.PI / 180);
    var k = 1 + outP * 0.04; ctx.scale(k, k);
    var y = -L.total / 2, widest = 0;
    L.lines.forEach(function (ln, i) {
      var r = ln.role, cy = y + ln.h / 2, p = (t - T.lineT[i]) * speed;
      y += ln.h + L.gap;
      widest = Math.max(widest, ln.w);
      if (p <= 0) return;
      ctx.save();
      if (r.rotate) { ctx.translate(0, cy); ctx.rotate(r.rotate * Math.PI / 180); ctx.translate(0, -cy); }
      var x0 = -ln.w / 2;
      if (r.box) {
        var padX = ln.size * (r.pill ? 0.7 : r.band ? 0.6 : 0.45), bh = ln.size * (r.pill ? 1.5 : 1.25), bw = ln.w + padX * 2;
        var q = ease(p / BOX_IN);
        ctx.fillStyle = r.box;
        if (r.band) { // a band a little wider than the text, drawn from the left
          ctx.fillRect(-bw / 2, cy - bh / 2, bw * q, bh);
        } else {
          roundRect(ctx, -bw / 2, cy - bh / 2, bw * q, bh, r.pill ? bh / 2 : ln.size * 0.12); ctx.fill();
        }
        p = (p - BOX_IN * 0.6) / REVEAL;
        ctx.globalAlpha *= ease(p);
        drawTokens(ctx, ln, x0, cy, r, o, false);
      } else {
        // the line wipes in from the left while it rises a little
        var w = ease(p / REVEAL);
        ctx.beginPath(); ctx.rect(x0 - ln.size, cy - ln.h, (ln.w + ln.size * 2) * w, ln.h * 2); ctx.clip();
        ctx.globalAlpha *= clamp01(p / REVEAL * 1.5);
        drawTokens(ctx, ln, x0, cy + (1 - w) * ln.size * 0.12, r, o, o.shadow !== false);
      }
      ctx.restore();
    });
    if (L.swoosh) swoosh(ctx, 0, L.total / 2 - L.unit * 0.28, Math.min(widest * 0.55, L.unit * 3.2), o.accent || '#FFD21F', L.unit, (t - T.swoosh) * speed / SWOOSH);
    ctx.restore();
    return L;
  }

  function drawTokens(ctx, ln, x, cy, r, o, shadow) {
    ln.toks.forEach(function (tok) {
      ctx.font = tok.font;
      ctx.fillStyle = tok.accent && !r.box ? (r.fill === (o.accent || '#FFD21F') ? (o.text || '#FFFFFF') : (o.accent || '#FFD21F')) : r.fill;
      if (shadow) { ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = ln.size * 0.12; ctx.shadowOffsetY = ln.size * 0.03; }
      ctx.fillText(tok.draw, x, cy);
      ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      x += tok.w + ln.space;
    });
  }

  // ------------------------------------------------------------------ colour themes

  /** accent: the main colour, accent2: numbers and prices, red: small box labels. Also used for captions. */
  var THEMES = {
    gold: { name: 'Gold', accent: '#FFD21F', accent2: '#7CF03C', red: '#E5252A', text: '#FFFFFF' },
    lime: { name: 'Lime', accent: '#7CF03C', accent2: '#FFD21F', red: '#E5252A', text: '#FFFFFF' },
    fire: { name: 'Fire', accent: '#FF8A1F', accent2: '#FFE14D', red: '#E5252A', text: '#FFFFFF' },
    ice: { name: 'Ice', accent: '#38C6F4', accent2: '#B6FF5C', red: '#FF3D7F', text: '#FFFFFF' },
    pink: { name: 'Pink', accent: '#FF5FCB', accent2: '#FFE14D', red: '#7B4DFF', text: '#FFFFFF' },
    red: { name: 'Red', accent: '#FF3B30', accent2: '#FFD21F', red: '#111111', text: '#FFFFFF' }
  };
  var THEME_ORDER = ['gold', 'lime', 'fire', 'ice', 'pink', 'red'];
  /** A theme by id; 'random' gives a different one for every hook (seeded by index, so it repeats the same way). */
  function theme(id, index) {
    if (id === 'random') return THEMES[THEME_ORDER[((index || 0) * 7 + 3) % THEME_ORDER.length]];
    return THEMES[id] || THEMES.gold;
  }
  /** A random theme id (for the dice button), never the same as now. */
  function randomTheme(now) {
    var ids = THEME_ORDER.filter(function (t) { return t !== now; });
    return ids[Math.floor(Math.random() * ids.length)];
  }

  /**
   * Pick hooks without Gemini: the first caption, then lines with numbers, questions or the strongest word,
   * at least gap seconds apart, at most max. Returns caption indexes.
   */
  function autoPick(caps, o) {
    o = o || {};
    var gap = o.gap || 8, max = o.max || Math.max(1, Math.min(8, Math.round(caps.length / 6))), out = [], last = -1e9;
    function score(c, i) {
      var t = plain(c.text), n = words(t).length, sc = 0;
      if (n < 2 || n > 10) return -1;
      if (i === 0) sc += 5;
      if (/\d/.test(t)) sc += 4;
      if (/\?|ද\s*$|ඇයි|කොහොමද|මොකද/.test(t)) sc += 3;
      if (/\*\*/.test(c.text)) sc += 2;
      if (/\*[^*]/.test(c.text)) sc += 1;
      if (/subscribe|comment|like|share|follow|link|offer/i.test(t)) sc += 3;
      return sc;
    }
    var ranked = caps.map(function (c, i) { return { i: i, s: score(c, i) }; }).filter(function (r) { return r.s >= 3; })
      .sort(function (a, b) { return b.s - a.s || a.i - b.i; });
    ranked.forEach(function (r) {
      if (out.length >= max) return;
      var c = caps[r.i];
      if (out.some(function (j) { return Math.abs(caps[j].start - c.start) < gap; })) return;
      out.push(r.i);
    });
    void last;
    return out.sort(function (a, b) { return a - b; });
  }

  /** The images a hook needs at a frame rate: [{ t }] times from the caption start, plus how long it lasts. */
  function frameTimes(cap, hook, fps, speed) {
    var T = timeline(cap, hook, speed), n = Math.max(1, Math.round(T.dur * fps)), out = [];
    for (var i = 0; i < n; i++) out.push(i / fps);
    return { times: out, dur: n / fps };
  }

  /** Check a hook made by Gemini: same words as the caption, 1-5 lines. */
  function sameWords(lines, text) {
    return words(lines.join(' ')).join(' ') === words(text).join(' ');
  }

  return { PAIRS: PAIRS, AUTO_PAIR: AUTO_PAIR, resolvePairs: resolvePairs, pairFor: pairFor, pairIdFor: pairIdFor, LOOKS: LOOKS, ORDER: ORDER, autoLines: autoLines, autoLook: autoLook, hookOf: hookOf, timeline: timeline, layout: layout, draw: draw, frameTimes: frameTimes, sameWords: sameWords,
    THEMES: THEMES, THEME_ORDER: THEME_ORDER, theme: theme, randomTheme: randomTheme, autoPick: autoPick };
});
