/*
 * Caption logic with no Premiere or network dependency (unit-tested in tests/).
 *  - map transcript words from source-media time to sequence time
 *  - group words into captions (sentence mode or 1/2/3-word "reel" mode)
 *  - SRT read/write
 *  - animation presets -> per-caption keyframes for Premiere's Motion/Opacity
 */
(function (root, factory) {
  var api = factory();
  // always set the page global: CEP's Node context also defines `module`
  root.Captions = api;
  if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var PUNCT_END = /[.!?।॥…]$|[.!?]["”’)]$/;
  var PUNCT_SOFT = /[,;:–—]$/;

  function round3(x) { return Math.round(x * 1000) / 1000; }

  /**
   * Words from a transcript are in seconds of the uploaded file. The uploaded file
   * starts at `sourceOffset` seconds of the clip's source media (0 when the whole
   * file was sent, clip.inPoint when ffmpeg cut the used range out first).
   * Returns the words that fall inside the clip, in sequence seconds.
   */
  function mapWordsToTimeline(words, clip, sourceOffset) {
    var speed = clip.speed && clip.speed > 0 ? clip.speed : 1;
    var out = [];
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      var s = w.start + (sourceOffset || 0);
      var e = w.end + (sourceOffset || 0);
      var mid = (s + e) / 2;
      if (mid < clip.inPoint || mid > clip.outPoint) continue;
      s = Math.max(s, clip.inPoint);
      e = Math.min(e, clip.outPoint);
      var ts = clip.start + (s - clip.inPoint) / speed;
      var te = clip.start + (e - clip.inPoint) / speed;
      var mw = { text: w.text, start: round3(ts), end: round3(Math.max(te, ts + 0.05)) };
      if (w.segEnd) mw.segEnd = true;
      out.push(mw);
    }
    return out;
  }

  /** Spread each segment's time across its words by character count. */
  function segmentsToWords(segments) {
    var out = [];
    segments.forEach(function (seg) {
      var parts = String(seg.text).trim().split(/\s+/).filter(Boolean);
      if (!parts.length) return;
      var total = parts.reduce(function (n, p) { return n + p.length + 1; }, 0);
      var dur = Math.max(0.05, seg.end - seg.start);
      var t = seg.start;
      parts.forEach(function (p, i) {
        var d = dur * (p.length + 1) / total;
        var w = { text: p, start: round3(t), end: round3(t + d) };
        if (i === parts.length - 1 && seg.segEnd !== false) w.segEnd = true;
        out.push(w);
        t += d;
      });
    });
    return out;
  }

  /**
   * Group words into captions.
   * opts.wordsPerCaption: 0 = sentence mode (limits below), 1..5 = fixed word count.
   * opts.maxChars, opts.maxDuration, opts.maxGap (seconds of silence that forces a break).
   */
  function groupWords(words, opts) {
    opts = opts || {};
    var maxChars = opts.maxChars || 42;
    var maxDur = opts.maxDuration || 5;
    var maxGap = opts.maxGap == null ? 0.7 : opts.maxGap;
    var fixed = opts.wordsPerCaption || 0;
    var caps = [];
    var cur = null;

    function flush() {
      if (cur && cur.words.length) {
        cur.text = cur.words.map(function (w) { return w.text; }).join(' ');
        caps.push(cur);
      }
      cur = null;
    }
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      if (!w.text || !String(w.text).trim()) continue;
      w = { text: String(w.text).trim(), start: w.start, end: w.end, segEnd: !!w.segEnd };
      if (cur) {
        var last = cur.words[cur.words.length - 1];
        var gap = w.start - last.end;
        var len = cur.words.reduce(function (n, x) { return n + x.text.length + 1; }, 0) + w.text.length;
        var breakIt;
        if (fixed) breakIt = cur.words.length >= fixed || gap > maxGap || PUNCT_END.test(last.text) || (opts.maxChars && len > maxChars);
        else breakIt = gap > maxGap || last.segEnd || len > maxChars || (w.end - cur.start) > maxDur ||
          PUNCT_END.test(last.text) || (PUNCT_SOFT.test(last.text) && len > maxChars * 0.6);
        if (breakIt) flush();
      }
      if (!cur) cur = { start: w.start, end: w.end, words: [] };
      cur.words.push(w);
      cur.end = w.end;
    }
    flush();
    return caps;
  }

  /**
   * Turn (possibly edited) captions back into timed words, so they can be split again
   * without losing edits. A caption whose word count did not change keeps its word
   * timings; otherwise its time is spread over the new words.
   */
  function capsToWords(caps) {
    var out = [];
    caps.forEach(function (c) {
      var parts = String(c.text).replace(/\n/g, ' ').trim().split(/\s+/).filter(function (p) { return p && p !== '|'; });
      if (!parts.length) return;
      var old = c.words || [];
      var lastEnd = old.length ? !!old[old.length - 1].segEnd : false;
      var ws;
      if (old.length === parts.length) {
        ws = old.map(function (w, i) { return { text: parts[i], start: w.start, end: w.end, segEnd: !!w.segEnd }; });
        ws[0].start = Math.max(ws[0].start, c.start);
      } else {
        ws = segmentsToWords([{ start: c.start, end: c.end, text: parts.join(' '), segEnd: lastEnd }]);
      }
      out = out.concat(ws);
    });
    return out;
  }

  /**
   * Tidy timing: no overlaps, a small gap between captions, a minimum on-screen
   * time (taken from the following silence when there is room), and short gaps closed.
   */
  function fixTiming(caps, opts) {
    opts = opts || {};
    var minDur = opts.minDuration == null ? 0.7 : opts.minDuration;
    var gap = opts.gap == null ? 0.04 : opts.gap;
    var closeGap = opts.closeGapsUnder == null ? 0.35 : opts.closeGapsUnder;
    caps.sort(function (a, b) { return a.start - b.start; });
    for (var i = 0; i < caps.length; i++) {
      var c = caps[i], next = caps[i + 1];
      var limit = next ? next.start - gap : Infinity;
      if (c.end - c.start < minDur) c.end = Math.min(c.start + minDur, limit);
      if (next && next.start - c.end < closeGap) c.end = limit;
      if (c.end > limit) c.end = limit;
      if (c.end <= c.start) c.end = c.start + 0.1;
      c.start = round3(c.start); c.end = round3(c.end);
    }
    return caps;
  }

  /** Break a caption into at most `maxLines` lines near equal length. */
  function lineBreak(text, maxLineChars, maxLines) {
    maxLines = maxLines || 2;
    if (!maxLineChars || text.length <= maxLineChars || maxLines < 2) return text;
    var words = text.split(' ');
    var best = text, bestScore = Infinity;
    for (var i = 1; i < words.length; i++) {
      var a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
      var score = Math.max(a.length, b.length);
      if (score < bestScore) { bestScore = score; best = a + '\n' + b; }
    }
    return best;
  }

  function pad(n, w) { n = String(n); while (n.length < w) n = '0' + n; return n; }
  function srtTime(sec) {
    var ms = Math.max(0, Math.round(sec * 1000));
    var h = Math.floor(ms / 3600000); ms -= h * 3600000;
    var m = Math.floor(ms / 60000); ms -= m * 60000;
    var s = Math.floor(ms / 1000); ms -= s * 1000;
    return pad(h, 2) + ':' + pad(m, 2) + ':' + pad(s, 2) + ',' + pad(ms, 3);
  }
  function parseTime(str) {
    var m = String(str).trim().match(/^(?:(\d+):)?(\d+):(\d+)(?:[.,](\d+))?$/);
    if (!m) return NaN;
    var frac = m[4] ? parseInt(m[4], 10) / Math.pow(10, m[4].length) : 0;
    return (parseInt(m[1] || '0', 10) * 3600) + parseInt(m[2], 10) * 60 + parseInt(m[3], 10) + frac;
  }

  function toSRT(caps, textOf) {
    textOf = textOf || function (c) { return c.text; };
    return caps.map(function (c, i) {
      return (i + 1) + '\n' + srtTime(c.start) + ' --> ' + srtTime(c.end) + '\n' + textOf(c) + '\n';
    }).join('\n');
  }

  function parseSRT(src) {
    var out = [];
    String(src).replace(/^﻿/, '').replace(/\r/g, '').split(/\n\s*\n/).forEach(function (block) {
      var lines = block.split('\n').filter(function (l) { return l.trim() !== ''; });
      var ti = lines.findIndex(function (l) { return l.indexOf('-->') >= 0; });
      if (ti < 0) return;
      var parts = lines[ti].split('-->');
      out.push({ start: parseTime(parts[0]), end: parseTime(parts[1].trim().split(' ')[0]), text: lines.slice(ti + 1).join('\n') });
    });
    return out;
  }

  // ------------------------------------------------------------------ animation

  /*
   * A preset has an "in" and an "out" list of keys and optional "during" (loop).
   * Each key: { t: 0..1 (fraction of the in/out duration), opacity: 0-100,
   *             scale: % of the base scale, x / y: offset in % of frame size,
   *             rotation: degrees }.
   * Properties missing from a key are not keyed at that moment.
   */
  var PRESETS = {
    none: { label: 'None', in: [], out: [] },
    fade: { label: 'Fade', in: [{ t: 0, opacity: 0 }, { t: 1, opacity: 100 }], out: [{ t: 0, opacity: 100 }, { t: 1, opacity: 0 }] },
    pop: {
      label: 'Pop',
      in: [{ t: 0, opacity: 0, scale: 40 }, { t: 0.65, opacity: 100, scale: 112 }, { t: 1, scale: 100 }],
      out: [{ t: 0, opacity: 100, scale: 100 }, { t: 1, opacity: 0, scale: 60 }]
    },
    bounce: {
      label: 'Bounce',
      in: [{ t: 0, opacity: 0, scale: 0 }, { t: 0.4, opacity: 100, scale: 125 }, { t: 0.65, scale: 90 }, { t: 0.85, scale: 105 }, { t: 1, scale: 100 }],
      out: [{ t: 0, scale: 100, opacity: 100 }, { t: 0.4, scale: 110 }, { t: 1, scale: 0, opacity: 0 }]
    },
    slideUp: { label: 'Slide up', in: [{ t: 0, opacity: 0, y: 6 }, { t: 1, opacity: 100, y: 0 }], out: [{ t: 0, opacity: 100, y: 0 }, { t: 1, opacity: 0, y: -6 }] },
    slideDown: { label: 'Slide down', in: [{ t: 0, opacity: 0, y: -6 }, { t: 1, opacity: 100, y: 0 }], out: [{ t: 0, opacity: 100, y: 0 }, { t: 1, opacity: 0, y: 6 }] },
    slideLeft: { label: 'Slide from right', in: [{ t: 0, opacity: 0, x: 10 }, { t: 1, opacity: 100, x: 0 }], out: [{ t: 0, opacity: 100, x: 0 }, { t: 1, opacity: 0, x: -10 }] },
    slideRight: { label: 'Slide from left', in: [{ t: 0, opacity: 0, x: -10 }, { t: 1, opacity: 100, x: 0 }], out: [{ t: 0, opacity: 100, x: 0 }, { t: 1, opacity: 0, x: 10 }] },
    zoom: { label: 'Zoom in', in: [{ t: 0, opacity: 0, scale: 170 }, { t: 1, opacity: 100, scale: 100 }], out: [{ t: 0, opacity: 100, scale: 100 }, { t: 1, opacity: 0, scale: 70 }] },
    drop: {
      label: 'Drop',
      in: [{ t: 0, opacity: 0, y: -12 }, { t: 0.6, opacity: 100, y: 1.5 }, { t: 0.8, y: -0.6 }, { t: 1, y: 0 }],
      out: [{ t: 0, opacity: 100, y: 0 }, { t: 1, opacity: 0, y: 8 }]
    },
    spin: {
      label: 'Spin pop',
      in: [{ t: 0, opacity: 0, scale: 0, rotation: -90 }, { t: 0.7, opacity: 100, scale: 110, rotation: 6 }, { t: 1, scale: 100, rotation: 0 }],
      out: [{ t: 0, opacity: 100, scale: 100, rotation: 0 }, { t: 1, opacity: 0, scale: 0, rotation: 90 }]
    },
    swing: {
      label: 'Swing',
      in: [{ t: 0, opacity: 0, rotation: -14 }, { t: 0.4, opacity: 100, rotation: 9 }, { t: 0.7, rotation: -4 }, { t: 1, rotation: 0 }],
      out: [{ t: 0, opacity: 100 }, { t: 1, opacity: 0 }]
    }
  };

  var DURING = {
    none: { label: 'None' },
    pulse: { label: 'Pulse', period: 0.6, keys: [{ t: 0, scale: 100 }, { t: 0.5, scale: 106 }, { t: 1, scale: 100 }] },
    float: { label: 'Float', period: 1.6, keys: [{ t: 0, y: 0 }, { t: 0.5, y: -0.8 }, { t: 1, y: 0 }] },
    shake: { label: 'Shake', period: 0.24, keys: [{ t: 0, rotation: 0 }, { t: 0.25, rotation: 2 }, { t: 0.75, rotation: -2 }, { t: 1, rotation: 0 }] },
    grow: { label: 'Slow grow', period: 0, keys: [{ t: 0, scale: 100 }, { t: 1, scale: 108 }] }
  };

  var PROPS = ['opacity', 'scale', 'x', 'y', 'rotation'];

  /**
   * Build keyframes for one caption.
   *  anim: { inPreset, outPreset, inDur, outDur, during, custom: {name: preset} }
   *  base: { scale: 100, x: 50, y: 85 } (x, y in % of frame)
   * Returns { opacity:[[t,v]], scale:[[t,v]], position:[[t,[nx,ny]]], rotation:[[t,v]] }
   * with t in seconds from the caption start.
   */
  function buildKeyframes(anim, duration, base) {
    anim = anim || {};
    base = base || {};
    var baseScale = base.scale == null ? 100 : base.scale;
    var bx = base.x == null ? 50 : base.x, by = base.y == null ? 50 : base.y;
    var lib = Object.assign({}, PRESETS, anim.custom || {});
    var pin = lib[anim.inPreset] || PRESETS.none;
    var pout = lib[anim.outPreset] || PRESETS.none;
    var inDur = pin.in && pin.in.length ? (anim.inDur == null ? 0.3 : anim.inDur) : 0;
    var outDur = pout.out && pout.out.length ? (anim.outDur == null ? 0.25 : anim.outDur) : 0;
    if (inDur + outDur > duration * 0.9 && inDur + outDur > 0) {
      var k = duration * 0.9 / (inDur + outDur);
      inDur *= k; outDur *= k;
    }
    var tracks = {};
    PROPS.forEach(function (p) { tracks[p] = []; });
    function push(keys, t0, len) {
      (keys || []).forEach(function (key) {
        PROPS.forEach(function (p) {
          if (key[p] != null) tracks[p].push([round3(t0 + key.t * len), key[p]]);
        });
      });
    }
    push(pin.in, 0, inDur);
    var d = DURING[anim.during] || (anim.custom && anim.custom[anim.during]);
    if (d && d.keys) {
      var start = inDur, end = duration - outDur;
      if (end - start > 0.1) {
        if (d.period > 0) {
          for (var t = start; t + d.period <= end + 1e-6; t += d.period) push(d.keys, t, d.period);
        } else push(d.keys, start, end - start);
      }
    }
    if (outDur > 0) push(pout.out, duration - outDur, outDur);

    // de-duplicate times (keep the later value) and sort
    PROPS.forEach(function (p) {
      var m = {};
      tracks[p].forEach(function (kv) { m[kv[0].toFixed(3)] = kv; });
      tracks[p] = Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return a[0] - b[0]; });
    });

    // merge x/y into position (needs a value for both axes at every key)
    var times = {};
    tracks.x.concat(tracks.y).forEach(function (kv) { times[kv[0].toFixed(3)] = kv[0]; });
    function valueAt(track, t, dflt) {
      if (!track.length) return dflt;
      if (t <= track[0][0]) return track[0][1];
      for (var i = 1; i < track.length; i++) {
        if (t <= track[i][0]) {
          var a = track[i - 1], b = track[i];
          return a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0]);
        }
      }
      return track[track.length - 1][1];
    }
    var position = Object.keys(times).map(function (k) { return times[k]; }).sort(function (a, b) { return a - b; })
      .map(function (t) {
        return [t, [round3((bx + valueAt(tracks.x, t, 0)) / 100), round3((by + valueAt(tracks.y, t, 0)) / 100)]];
      });

    return {
      opacity: tracks.opacity,
      scale: tracks.scale.map(function (kv) { return [kv[0], round3(kv[1] * baseScale / 100)]; }),
      rotation: tracks.rotation,
      position: position,
      basePosition: [round3(bx / 100), round3(by / 100)],
      baseScale: baseScale
    };
  }

  /** Validate a user-written custom preset; returns an error message or null. */
  function validatePreset(p) {
    if (!p || typeof p !== 'object') return 'Preset must be an object';
    var lists = ['in', 'out', 'keys'];
    for (var i = 0; i < lists.length; i++) {
      var l = p[lists[i]];
      if (l == null) continue;
      if (!Array.isArray(l)) return '"' + lists[i] + '" must be a list';
      for (var j = 0; j < l.length; j++) {
        var k = l[j];
        if (typeof k.t !== 'number' || k.t < 0 || k.t > 1) return lists[i] + '[' + j + '].t must be a number from 0 to 1';
        for (var key in k) if (key !== 't' && PROPS.indexOf(key) < 0) return 'Unknown property "' + key + '" (use ' + PROPS.join(', ') + ')';
      }
    }
    if (!p.in && !p.out && !p.keys) return 'Preset needs "in", "out" or "keys"';
    return null;
  }

  return {
    mapWordsToTimeline: mapWordsToTimeline,
    segmentsToWords: segmentsToWords,
    capsToWords: capsToWords,
    groupWords: groupWords,
    fixTiming: fixTiming,
    lineBreak: lineBreak,
    toSRT: toSRT,
    parseSRT: parseSRT,
    srtTime: srtTime,
    parseTime: parseTime,
    buildKeyframes: buildKeyframes,
    validatePreset: validatePreset,
    PRESETS: PRESETS,
    DURING: DURING
  };
});
