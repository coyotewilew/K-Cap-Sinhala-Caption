/*
 * K-Cap promo end card: "Now streaming on" + your logo + date/time + an optional badge.
 * draw() paints one frame at time t (seconds) on a canvas; the panel renders every frame
 * to PNGs and Premiere imports them as one image-sequence clip.
 * Sizes are for a 1080-wide frame and scale with the frame's shorter side.
 */
(function (root, factory) {
  var api = factory();
  root.KPromo = api;
  if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var TEMPLATES = {
    now: { above: 'Now streaming on', below: '', badge: '' },
    from: { above: 'Streaming from', below: 'Saturday Jan 2nd  |  7:00PM', badge: '' },
    premieres: { above: 'Premieres on', below: 'Saturday Jan 2nd  |  7:00PM', badge: 'COUCH PASS' }
  };

  var DEFAULTS = {
    above: 'Now streaming on', below: 'Saturday Jan 2nd  |  7:00PM', badge: 'COUCH PASS',
    font: 'Baskerville', fontSi: 'FM Ganganee', font2: '', fontSi2: '', sizeAbove: 1, smallCaps: true, textSize: 1, letterSpacing: 6, gap: 1,
    color: '#EDE6D6', shadow: true, logoScale: 1, posY: 0.5,
    textAnim: 'rise', logoAnim: 'shine', bg: 'dust', speed: 1, dur: 4
  };

  /**
   * Font pairings: a display FM font for the top line, a second FM font for the line below and the badge,
   * and English fonts to match. Each list is tried in order; the first installed font is used.
   */
  var PAIRS = [
    { id: 'cinema', name: 'Cinema', desc: 'Heavy headline on top, clean text below',
      si: [['FM Derana', 'FMDerana'], ['FM Malithi', 'FMMalithi', 'FM Abhaya']], en: [['Copperplate', 'Trajan Pro', 'Optima'], ['Optima', 'Avenir Next', 'Georgia']],
      sizeAbove: 1.3, smallCaps: true, spacing: 8, color: '#F2C46B' },
    { id: 'royal', name: 'Royal', desc: 'Ornate top line, classic serif below',
      si: [['FM Samantha', 'FMSamantha'], ['FM Ganganee', 'FMGanganee']], en: [['Didot', 'Bodoni 72', 'Baskerville'], ['Baskerville', 'Georgia']],
      sizeAbove: 1.25, smallCaps: true, spacing: 10, color: '#D9B26A' },
    { id: 'teledrama', name: 'Teledrama', desc: 'Bold title like a TV drama card, soft text below',
      si: [['FM Gemunu', 'FMGemunu', 'FM Gemunu x'], ['FM Abhaya', 'FMAbhaya', 'FM Malithi']], en: [['Optima', 'Avenir Next'], ['Georgia', 'Times New Roman']],
      sizeAbove: 1.4, smallCaps: false, spacing: 4, color: '#FFFFFF' },
    { id: 'poster', name: 'Poster', desc: 'Chunky display font, condensed details below',
      si: [['FM Arjunn', 'FMArjunn', 'FM Arjunnx'], ['FM Emanee', 'FMEmanee', 'FM Bindumathi']], en: [['Copperplate', 'Impact', 'Futura'], ['Futura', 'Avenir Next Condensed', 'Arial Narrow']],
      sizeAbove: 1.45, smallCaps: true, spacing: 6, color: '#FFCC2E' },
    { id: 'classic', name: 'Classic print', desc: 'Newspaper headline over book text',
      si: [['FM Ganganee', 'FMGanganee'], ['FM Malithi', 'FMMalithi', 'FM Abhaya']], en: [['Baskerville', 'Georgia'], ['Georgia', 'Times New Roman']],
      sizeAbove: 1.15, smallCaps: true, spacing: 6, color: '#EDE6D6' },
    { id: 'modern', name: 'Modern', desc: 'Rounded bold top, light modern text below',
      si: [['FM Bindumathi', 'FMBindumathi'], ['FM Basuru', 'FMBasuru', 'FM Sandhyanee', 'FMSandhyanee']], en: [['Avenir Next', 'Futura', 'Optima'], ['Avenir Next', 'Helvetica Neue', 'Arial']],
      sizeAbove: 1.2, smallCaps: false, spacing: 3, color: '#FFFFFF' }
  ];
  /** Pick the first installed font of a list. has(name) says whether a family is installed; families lists them (for loose name matches). */
  function pickFont(list, has, families) {
    var norm = function (x) { return String(x).toLowerCase().replace(/[^a-z]/g, ''); }, i, j;
    for (i = 0; i < list.length; i++) if (has(list[i])) return list[i];
    for (i = 0; i < list.length; i++) for (j = 0; j < (families || []).length; j++) if (norm(families[j]).indexOf(norm(list[i])) === 0) return families[j];
    return null;
  }
  /** Settings for a pairing: { fontSi, fontSi2, font, font2, sizeAbove, smallCaps, letterSpacing, color, missing: [names] }. */
  function pairing(id, has, families) {
    var P = null, i; for (i = 0; i < PAIRS.length; i++) if (PAIRS[i].id === id) P = PAIRS[i];
    if (!P) return null;
    var r = { sizeAbove: P.sizeAbove, smallCaps: P.smallCaps, letterSpacing: P.spacing, color: P.color, missing: [] };
    [['fontSi', P.si[0]], ['fontSi2', P.si[1]], ['font', P.en[0]], ['font2', P.en[1]]].forEach(function (q) {
      var f = pickFont(q[1], has, families);
      if (f) r[q[0]] = f; else if (q[0].indexOf('Si') > 0) r.missing.push(q[1][0]);
    });
    return r;
  }

  var SINHALA = /[\u0D80-\u0DFF]/;
  var FADE_OUT = 0.4;

  function clamp01(x) { return Math.max(0, Math.min(1, x)); }
  function ease(x) { x = clamp01(x); return 1 - Math.pow(1 - x, 3); }
  function back(x) { x = clamp01(x); var c = 1.9; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); }
  function rgba(hex, a) {
    var h = String(hex || '#ffffff').replace('#', '');
    if (h.length === 3) h = h.replace(/(.)/g, '$1$1');
    var n = parseInt(h, 16) || 0;
    return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  function merge(o) { var r = {}, k; for (k in DEFAULTS) r[k] = DEFAULTS[k]; for (k in o || {}) if (o[k] !== undefined && o[k] !== null) r[k] = o[k]; return r; }

  /** When each part starts (seconds), after the speed setting. Parts without text are skipped. */
  function timeline(o) {
    o = merge(o);
    var k = o.speed || 1, t = 0.2 / k, T = { bg: 0, bgIn: 0.4 / k, charStep: 0.03 / k, partIn: 0.5 / k };
    if (o.above) { T.above = t; t += 0.6 / k; }
    T.logo = t; T.logoIn = 0.6 / k; T.sweep = t + 0.5 / k; T.sweepDur = 0.7 / k; t += 0.9 / k;
    if (o.below) { T.below = t; t += 0.6 / k; }
    if (o.badge) { T.badge = t; t += 0.5 / k; }
    T.settled = t + 0.5 / k;
    T.dur = Math.max(o.dur || 4, Math.min(T.settled + FADE_OUT, 12));
    T.out = T.dur - FADE_OUT;
    return T;
  }

  /** second: the line below the logo and the badge, which can use the second font of a pairing. */
  function lineFont(text, size, o, second) {
    var fSi = (second && o.fontSi2) || o.fontSi, fEn = (second && o.font2) || o.font;
    var si = SINHALA.test(text), fm = si && !!o.toFM && /^(fm\s?[a-z]|apex)/i.test(fSi || '');
    return {
      si: si, fm: fm,
      // Unicode Sinhala letters join (ශ්‍රී, ක්‍ය…): animate it word by word, never letter by letter
      split: si && !fm ? function (t) { return t.split(/(\s+)/).filter(Boolean); } : function (t) { return t.split(''); },
      css: (o.smallCaps && !si ? 'small-caps ' : '') + '400 ' + Math.round(size) + 'px "' + (si ? fSi : fEn) + '", "Times New Roman", serif',
      text: fm ? o.toFM(text) : text,
      spacing: si ? 0 : (o.letterSpacing || 0)
    };
  }

  /** x positions of each piece (prefix widths keep the font's kerning and shaping) plus letter spacing. */
  function charXs(ctx, parts, spacing) {
    var xs = [], i, acc = '';
    xs.push(0);
    for (i = 0; i < parts.length; i++) { acc += parts[i]; xs.push(ctx.measureText(acc).width + (i + 1) * spacing); }
    return xs;
  }

  /** One line of text centred at (W/2, y), animated by p (0-1). */
  function drawLine(ctx, W, y, text, size, o, p, A, s, second) {
    if (!text || p <= 0) return 0;
    var f = lineFont(text, size, o, second), sp = f.spacing * s;
    ctx.font = f.css;
    var str = f.split(f.text), xs = charXs(ctx, str, sp), w = xs[str.length] - sp, i, maxW = W - 140 * s;
    if (w > maxW) { // too long for the frame: make this line smaller so it fits
      var k = maxW / w;
      size *= k; sp *= k; f = lineFont(text, size, o, second); ctx.font = f.css;
      xs = charXs(ctx, str, sp); w = xs[str.length] - sp;
    }
    var x0 = (W - w) / 2;
    ctx.fillStyle = o.color;
    ctx.shadowColor = o.shadow ? 'rgba(0,0,0,0.65)' : 'transparent';
    ctx.shadowBlur = o.shadow ? 12 * s : 0;
    var anim = o.textAnim;
    if (anim === 'fade') {
      ctx.globalAlpha = A * ease(p);
      for (i = 0; i < str.length; i++) ctx.fillText(str[i], x0 + xs[i], y + (1 - ease(p)) * 10 * s);
    } else if (anim === 'wipe') {
      var q = ease(p);
      ctx.save(); ctx.beginPath(); ctx.rect(W / 2 - (w / 2 + 30 * s) * q, y - size, (w + 60 * s) * q, size * 2); ctx.clip();
      ctx.globalAlpha = A;
      for (i = 0; i < str.length; i++) ctx.fillText(str[i], x0 + xs[i], y);
      ctx.restore();
    } else if (anim === 'type') {
      var nChars = Math.floor(clamp01(p) * str.length + 0.0001);
      ctx.globalAlpha = A;
      for (i = 0; i < nChars; i++) ctx.fillText(str[i], x0 + xs[i], y);
    } else { // rise: letters fade up one by one (p runs over the whole line)
      var n = str.length;
      for (i = 0; i < n; i++) {
        var pi = ease((p * (n * 0.06 + 1) - i * 0.06) / 1);
        if (pi <= 0) continue;
        ctx.globalAlpha = A * pi;
        ctx.fillText(str[i], x0 + xs[i], y + (1 - pi) * 26 * s);
      }
    }
    ctx.globalAlpha = 1; ctx.shadowBlur = 0; ctx.shadowColor = 'transparent';
    return w;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  /** Logo size on the frame: 420 px wide at 100%, never taller than 300 px. */
  function logoBox(logo, o, s) {
    var aspect = logo && logo.width ? logo.height / logo.width : 0.42;
    var w = 420 * s * o.logoScale, h = w * aspect, maxH = 300 * s * o.logoScale;
    if (h > maxH) { w *= maxH / h; h = maxH; }
    return { w: w, h: h };
  }

  /** Where everything goes (used by draw, and by the panel to find what was clicked). */
  function layout(W, H, o, logo) {
    o = merge(o);
    var s = Math.min(W, H) / 1080, ts = o.textSize, g = 70 * s * o.gap, cy = o.posY * H;
    var lb = logoBox(logo, o, s), L = { s: s, cy: cy, logo: lb };
    L.aboveSize = 62 * s * ts * (o.sizeAbove || 1); L.belowSize = 70 * s * ts; L.badgeSize = 30 * s * ts;
    L.aboveY = cy - lb.h / 2 - g - L.aboveSize * 0.3;
    L.belowY = cy + lb.h / 2 + g + L.belowSize * 0.3;
    var badgeTop = o.below ? L.belowY + L.belowSize * 0.5 + 40 * s * o.gap : cy + lb.h / 2 + g * 0.8;
    L.badgeH = L.badgeSize * 2.1; L.badgeY = badgeTop + L.badgeH / 2;
    return L;
  }

  function particles(ctx, W, H, t, s, A) {
    for (var i = 0; i < 46; i++) {
      var px = (Math.sin(i * 91.7) * 0.5 + 0.5) * W;
      var py = (((Math.cos(i * 37.1) * 0.5 + 0.5) * H - t * 28 * s * (1 + i % 3)) % H + H) % H;
      var r = (2 + (i % 4) * 2.5) * s, a = A * (0.22 + 0.35 * Math.abs(Math.sin(t * 1.4 + i)));
      var g = ctx.createRadialGradient(px, py, 0, px, py, r * 3);
      g.addColorStop(0, 'rgba(255,214,140,' + a.toFixed(3) + ')'); g.addColorStop(1, 'rgba(255,214,140,0)');
      ctx.fillStyle = g; ctx.fillRect(px - r * 3, py - r * 3, r * 6, r * 6);
    }
  }

  function background(ctx, W, H, t, o, T, A, assets) {
    if (o.bg === 'none') return;
    var a = A * ease((t - T.bg) / T.bgIn), s = Math.min(W, H) / 1080;
    if (a <= 0) return;
    ctx.globalAlpha = a;
    if (o.bg === 'image' && assets && assets.bgImage && assets.bgImage.width) {
      var im = assets.bgImage, sc = Math.max(W / im.width, H / im.height);
      ctx.drawImage(im, (W - im.width * sc) / 2, (H - im.height * sc) / 2, im.width * sc, im.height * sc);
    } else {
      ctx.fillStyle = 'rgba(4,6,10,0.62)'; ctx.fillRect(0, 0, W, H);
    }
    var v = ctx.createRadialGradient(W / 2, o.posY * H, 60 * s, W / 2, o.posY * H, Math.max(W, H) * 0.7);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.7)');
    ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
    if (o.bg === 'dust') particles(ctx, W, H, t, s, a);
  }

  var scratch = null;
  function scratchCanvas(w, h, make) {
    if (!scratch) scratch = make ? make() : (typeof document !== 'undefined' ? document.createElement('canvas') : null);
    if (!scratch) return null;
    scratch.width = Math.max(1, Math.ceil(w)); scratch.height = Math.max(1, Math.ceil(h));
    return scratch;
  }

  function drawLogo(ctx, W, t, o, T, A, L, assets) {
    var p = (t - T.logo) / T.logoIn;
    if (p <= 0) return;
    var lb = L.logo, s = L.s, a, sc;
    if (o.logoAnim === 'pop') { a = ease(p * 2); sc = 0.6 + 0.4 * back(p); }
    else if (o.logoAnim === 'fade') { a = ease(p); sc = 1; }
    else { a = ease(p); sc = 0.85 + 0.15 * ease(p); }
    ctx.save(); ctx.globalAlpha = A * a; ctx.translate(W / 2, L.cy); ctx.scale(sc, sc);
    var logo = assets && assets.logo;
    if (logo && logo.width) {
      var sw = (t - T.sweep) / T.sweepDur, cv = o.logoAnim === 'shine' && sw > 0 && sw < 1 ? scratchCanvas(lb.w, lb.h, assets.makeCanvas) : null;
      if (cv) {
        // light sweep only over the logo's own pixels
        var c2 = cv.getContext('2d');
        c2.clearRect(0, 0, cv.width, cv.height);
        c2.drawImage(logo, 0, 0, cv.width, cv.height);
        c2.globalCompositeOperation = 'source-atop';
        var x = -0.2 * cv.width + sw * cv.width * 1.4, gr = c2.createLinearGradient(x - 70 * s, 0, x + 70 * s, 0);
        gr.addColorStop(0, 'rgba(255,245,215,0)'); gr.addColorStop(0.5, 'rgba(255,245,215,0.55)'); gr.addColorStop(1, 'rgba(255,245,215,0)');
        c2.fillStyle = gr; c2.fillRect(0, 0, cv.width, cv.height);
        c2.globalCompositeOperation = 'source-over';
        ctx.drawImage(cv, -lb.w / 2, -lb.h / 2, lb.w, lb.h);
      } else {
        ctx.drawImage(logo, -lb.w / 2, -lb.h / 2, lb.w, lb.h);
      }
    } else if (assets && assets.placeholder) {
      ctx.fillStyle = 'rgba(255,255,255,0.07)'; ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 3 * s;
      if (ctx.setLineDash) ctx.setLineDash([10 * s, 8 * s]);
      roundRect(ctx, -lb.w / 2, -lb.h / 2, lb.w, lb.h, 18 * s); ctx.fill(); ctx.stroke();
      if (ctx.setLineDash) ctx.setLineDash([]);
      ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.font = '700 ' + Math.round(40 * s) + 'px sans-serif'; ctx.fillText('YOUR LOGO', 0, -8 * s);
      ctx.font = '500 ' + Math.round(22 * s) + 'px sans-serif'; ctx.fillText('press "Choose logo…"', 0, 34 * s);
      ctx.textAlign = 'left';
    }
    ctx.restore();
  }

  function drawBadge(ctx, W, t, o, T, A, L) {
    if (!o.badge || T.badge === undefined) return;
    var p = ease((t - T.badge) / T.partIn);
    if (p <= 0) return;
    var s = L.s, f = lineFont(o.badge, L.badgeSize, o, true);
    ctx.font = f.css;
    var sp = (f.si ? 0 : 8) * s, str = f.split(f.text), xs = charXs(ctx, str, sp), w = xs[str.length] - sp;
    var bw = w + 72 * s, bh = L.badgeH, y = L.badgeY;
    ctx.globalAlpha = A * p;
    ctx.strokeStyle = o.color; ctx.lineWidth = 2.5 * s;
    roundRect(ctx, (W - bw) / 2, y - bh / 2, bw, bh, bh / 2); ctx.stroke();
    ctx.fillStyle = o.color;
    for (var i = 0; i < str.length; i++) ctx.fillText(str[i], (W - w) / 2 + xs[i], y);
    ctx.globalAlpha = 1;
  }

  /**
   * Paint the frame at time t. assets: { logo: Image, bgImage: Image, placeholder: bool, makeCanvas() }.
   * o.toFM converts Sinhala Unicode lines for the FM font.
   */
  function draw(ctx, W, H, t, opts, assets) {
    var o = merge(opts), T = timeline(o), L = layout(W, H, o, assets && assets.logo);
    var A = 1 - ease((t - T.out) / FADE_OUT);
    ctx.clearRect(0, 0, W, H);
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    if (A <= 0) return { T: T, L: L };
    background(ctx, W, H, t, o, T, A, assets);
    var lineP = function (start, len) { return start === undefined ? 0 : (t - start) / (o.textAnim === 'rise' || o.textAnim === 'type' ? Math.max(T.partIn, len * T.charStep) : T.partIn); };
    drawLine(ctx, W, L.aboveY, o.above, L.aboveSize, o, lineP(T.above, o.above.length), A, L.s);
    drawLogo(ctx, W, t, o, T, A, L, assets);
    drawLine(ctx, W, L.belowY, o.below, L.belowSize, o, lineP(T.below, o.below.length), A, L.s, true);
    drawBadge(ctx, W, t, o, T, A, L);
    return { T: T, L: L };
  }

  return { PAIRS: PAIRS, pairing: pairing, pickFont: pickFont, TEMPLATES: TEMPLATES, DEFAULTS: DEFAULTS, timeline: timeline, layout: layout, draw: draw, merge: merge, rgba: rgba };
});
