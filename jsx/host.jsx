/*
 * K-Cap by @kalanasw - Premiere Pro ExtendScript host (ES3: no JSON, no Array#forEach/indexOf).
 * Every SC_* function takes a JSON string and returns a JSON string {ok:true,...} or {ok:false,error}.
 */

var TICKS = 254016000000;

// ------------------------------------------------------------------ JSON helpers

function sc_quote(s) {
    var out = '"', c, code;
    for (var i = 0; i < s.length; i++) {
        c = s.charAt(i); code = s.charCodeAt(i);
        if (c === '"') out += '\\"';
        else if (c === '\\') out += '\\\\';
        else if (c === '\n') out += '\\n';
        else if (c === '\r') out += '\\r';
        else if (c === '\t') out += '\\t';
        else if (code < 32 || code > 126) out += '\\u' + ('0000' + code.toString(16)).slice(-4);
        else out += c;
    }
    return out + '"';
}

function sc_stringify(v) {
    var t = typeof v, parts, k, i;
    if (v === null || v === undefined) return 'null';
    if (t === 'number') return isFinite(v) ? String(v) : 'null';
    if (t === 'boolean') return v ? 'true' : 'false';
    if (t === 'string') return sc_quote(v);
    if (v instanceof Array) {
        parts = [];
        for (i = 0; i < v.length; i++) parts.push(sc_stringify(v[i]));
        return '[' + parts.join(',') + ']';
    }
    if (t === 'object') {
        parts = [];
        for (k in v) if (v.hasOwnProperty(k) && typeof v[k] !== 'function') parts.push(sc_quote(k) + ':' + sc_stringify(v[k]));
        return '{' + parts.join(',') + '}';
    }
    return 'null';
}

function sc_parse(s) {
    if (s === undefined || s === null || s === '') return {};
    if (typeof s !== 'string') return s;
    return eval('(' + s + ')');
}

function sc_ok(data) { data = data || {}; data.ok = true; return sc_stringify(data); }
function sc_fail(e) { return sc_stringify({ ok: false, error: (e && e.message) ? e.message + (e.line ? ' (line ' + e.line + ')' : '') : String(e) }); }

function sc_time(sec) { var t = new Time(); t.seconds = sec; return t; }
function sc_ticks(sec) { return String(Math.round(sec * TICKS)); }

function sc_seq() {
    var seq = app.project.activeSequence;
    if (!seq) throw new Error('Open a sequence in the Timeline first.');
    return seq;
}

function sc_frameDur(seq) {
    try { return parseFloat(seq.timebase) / TICKS; } catch (e) { return 1 / 25; }
}

function sc_range(seq) {
    var inP = 0, outP = 0, endS = 0;
    try { endS = parseFloat(seq.end) / TICKS; } catch (e) {}
    try { inP = parseFloat(seq.getInPoint()); } catch (e1) {}
    try { outP = parseFloat(seq.getOutPoint()); } catch (e2) {}
    if (!(outP > inP)) { inP = 0; outP = endS; }
    return { start: inP, end: outP, seqEnd: endS };
}

// ------------------------------------------------------------------ info

function SC_ping() { return sc_ok({ version: app.version, platform: $.os, appPath: String(app.path) }); }

function SC_getInfo() {
    try {
        var seq = app.project.activeSequence;
        if (!seq) return sc_ok({ sequence: null });
        var fd = sc_frameDur(seq), i, v = [], a = [];
        for (i = 0; i < seq.videoTracks.numTracks; i++) v.push({ index: i, name: seq.videoTracks[i].name, clips: seq.videoTracks[i].clips.numItems });
        for (i = 0; i < seq.audioTracks.numTracks; i++) a.push({ index: i, name: seq.audioTracks[i].name, clips: seq.audioTracks[i].clips.numItems });
        var r = sc_range(seq);
        return sc_ok({
            sequence: {
                name: seq.name, fps: Math.round(100 / fd) / 100, frameDuration: fd,
                width: seq.frameSizeHorizontal, height: seq.frameSizeVertical,
                inPoint: r.start, outPoint: r.end, end: r.seqEnd,
                videoTracks: v, audioTracks: a
            }
        });
    } catch (e) { return sc_fail(e); }
}

function sc_clipInfo(ti, kind, trackIndex) {
    var media = '';
    try { if (ti.projectItem) media = ti.projectItem.getMediaPath(); } catch (e) {}
    var speed = 1;
    try { speed = ti.getSpeed(); } catch (e2) {}
    var reversed = false;
    try { reversed = ti.isSpeedReversed(); } catch (e3) {}
    var disabled = false;
    try { disabled = ti.disabled; } catch (e4) {}
    var isSeq = false;
    try { isSeq = !media && ti.projectItem && ti.projectItem.isSequence(); } catch (e5) {}
    return {
        name: ti.name, kind: kind, track: trackIndex, mediaPath: media, isSequence: !!isSeq,
        start: ti.start.seconds, end: ti.end.seconds,
        inPoint: ti.inPoint.seconds, outPoint: ti.outPoint.seconds,
        speed: speed || 1, reversed: reversed, disabled: disabled, nodeId: ti.nodeId
    };
}

function sc_findSequence(pi) {
    var seqs = app.project.sequences;
    for (var i = 0; i < seqs.numSequences; i++) {
        try { if (seqs[i].projectItem.nodeId === pi.nodeId) return seqs[i]; } catch (e) {}
    }
    return null;
}

/**
 * A nested sequence on the timeline has no media file: look inside it and return its
 * audio clips as if they sat on the outer timeline (times, trims and speeds combined).
 */
function sc_expandNested(info, ti, depth, skipped) {
    var nested = sc_findSequence(ti.projectItem), out = [];
    if (!nested) { skipped.push(info.name + ' (nested sequence not found in the project)'); return out; }
    var oin = info.inPoint, oout = info.outPoint, ospd = info.speed || 1;
    for (var t = 0; t < nested.audioTracks.numTracks; t++) {
        var tr = nested.audioTracks[t];
        try { if (tr.isMuted()) continue; } catch (eM) {}
        for (var i = 0; i < tr.clips.numItems; i++) {
            var inner = tr.clips[i];
            var c = sc_clipInfo(inner, 'audio', info.track);
            var s = Math.max(c.start, oin), e = Math.min(c.end, oout);
            if (e <= s) continue;
            var ispd = c.speed || 1;
            var f = {
                name: info.name + ' > ' + c.name, kind: info.kind, track: info.track,
                mediaPath: c.mediaPath, isSequence: c.isSequence,
                start: info.start + (s - oin) / ospd, end: info.start + (e - oin) / ospd,
                inPoint: c.inPoint + (s - c.start) * ispd, outPoint: c.inPoint + (e - c.start) * ispd,
                speed: ispd * ospd, reversed: c.reversed || info.reversed, disabled: c.disabled || info.disabled
            };
            if (f.isSequence && depth < 4) out = out.concat(sc_expandNested(f, inner, depth + 1, skipped));
            else out.push(f);
        }
    }
    if (!out.length) skipped.push(info.name + ' (nested sequence has no audio clips in the used range)');
    return out;
}

/**
 * args: { mode: 'selection' | 'track', kind: 'audio'|'video', track: index, inOutOnly: bool }
 * Returns clips that have a media file on disk.
 */
function SC_getClips(json) {
    try {
        var args = sc_parse(json), seq = sc_seq(), out = [], i, ti, info;
        var r = sc_range(seq);
        if (args.mode === 'selection') {
            var sel = seq.getSelection(), hasAudio = false;
            for (i = 0; i < sel.length; i++) if (sel[i].mediaType === 'Audio') hasAudio = true;
            for (i = 0; i < sel.length; i++) {
                ti = sel[i];
                var k = ti.mediaType === 'Audio' ? 'audio' : 'video';
                if (hasAudio && k !== 'audio') continue; // linked A/V: use the audio half only
                info = sc_clipInfo(ti, k, -1); info._ti = ti; out.push(info);
            }
        } else {
            var tracks = args.kind === 'video' ? seq.videoTracks : seq.audioTracks;
            if (args.track >= tracks.numTracks) throw new Error('Track ' + (args.track + 1) + ' does not exist.');
            var tr = tracks[args.track];
            for (i = 0; i < tr.clips.numItems; i++) {
                ti = tr.clips[i];
                info = sc_clipInfo(ti, args.kind, args.track);
                if (args.inOutOnly && (info.end <= r.start || info.start >= r.end)) continue;
                info._ti = ti; out.push(info);
            }
        }
        var usable = [], skipped = [], flat = [];
        for (i = 0; i < out.length; i++) {
            var src = out[i]._ti;
            delete out[i]._ti;
            if (out[i].isSequence && !out[i].disabled) flat = flat.concat(sc_expandNested(out[i], src, 1, skipped));
            else flat.push(out[i]);
        }
        out = flat;
        for (i = 0; i < out.length; i++) {
            if (out[i].disabled) { skipped.push(out[i].name + ' (disabled)'); continue; }
            if (!out[i].mediaPath) { skipped.push(out[i].name + ' (no media file: graphic, merged or multicam clip?)'); continue; }
            if (out[i].reversed) { skipped.push(out[i].name + ' (reversed speed)'); continue; }
            if (args.inOutOnly) {
                // trim to the In/Out range
                var c = out[i], spd = c.speed || 1;
                if (c.start < r.start) { c.inPoint += (r.start - c.start) * spd; c.start = r.start; }
                if (c.end > r.end) { c.outPoint -= (c.end - r.end) * spd; c.end = r.end; }
            }
            usable.push(out[i]);
        }
        return sc_ok({ clips: usable, skipped: skipped, range: r });
    } catch (e) { return sc_fail(e); }
}

// ------------------------------------------------------------------ caption track from SRT

function sc_findItemByPath(bin, p) {
    for (var i = 0; i < bin.children.numItems; i++) {
        var it = bin.children[i];
        try { if (it.type === ProjectItemType.BIN) { var f = sc_findItemByPath(it, p); if (f) return f; continue; } } catch (e) {}
        try { if (it.getMediaPath() === p) return it; } catch (e2) {}
    }
    return null;
}

function sc_getBin(name) {
    var root = app.project.rootItem;
    for (var i = 0; i < root.children.numItems; i++) {
        var it = root.children[i];
        if (it.name === name && it.type === ProjectItemType.BIN) return it;
    }
    return root.createBin(name);
}

/** args: { path, start } - imports an .srt and makes a caption track from it. */
function SC_importSRT(json) {
    try {
        var args = sc_parse(json), seq = sc_seq();
        var bin = sc_getBin('K-Cap');
        if (!app.project.importFiles([args.path], true, bin, false)) throw new Error('Premiere could not import ' + args.path);
        var item = sc_findItemByPath(bin, args.path) || sc_findItemByPath(app.project.rootItem, args.path);
        if (!item) throw new Error('Imported the SRT but could not find it in the project.');
        var fmt;
        try { fmt = Sequence.CAPTION_FORMAT_SUBTITLE; } catch (e) {}
        if (typeof seq.createCaptionTrack !== 'function') throw new Error('This Premiere version cannot create caption tracks from scripts. Drag the SRT from the "K-Cap" bin onto the timeline.');
        var res = fmt !== undefined ? seq.createCaptionTrack(item, args.start || 0, fmt) : seq.createCaptionTrack(item, args.start || 0);
        return sc_ok({ created: !!res });
    } catch (e) { return sc_fail(e); }
}

// ------------------------------------------------------------------ MOGRT captions

function sc_trackFree(track, start, end) {
    for (var i = 0; i < track.clips.numItems; i++) {
        var c = track.clips[i];
        if (c.start.seconds < end && c.end.seconds > start) return false;
    }
    return true;
}

/** args: { track: -1 for auto, start, end } -> { track } */
function SC_pickTrack(json) {
    try {
        var args = sc_parse(json), seq = sc_seq(), i, lanes = args.lanes || 1;
        // free: lanes tracks in a row, starting at t, are all empty in the range
        function free(t) {
            for (var k = 0; k < lanes; k++) {
                if (t + k >= seq.videoTracks.numTracks || !sc_trackFree(seq.videoTracks[t + k], args.start, args.end)) return false;
            }
            return true;
        }
        function addTracks(count) {
            try { app.enableQE(); qe.project.getActiveSequence().addTracks(count, seq.videoTracks.numTracks, 0); } catch (e) {}
            seq = sc_seq();
        }
        if (args.track >= 0) {
            if (args.track >= seq.videoTracks.numTracks) throw new Error('Video track V' + (args.track + 1) + ' does not exist. Add it in the Timeline first.');
            if (args.track + lanes > seq.videoTracks.numTracks) addTracks(args.track + lanes - seq.videoTracks.numTracks);
            if (args.track + lanes > seq.videoTracks.numTracks) throw new Error('This style needs Video ' + (args.track + 1) + ' and Video ' + (args.track + 2) + '. Add a video track and try again.');
            return sc_ok({ track: args.track, free: free(args.track) });
        }
        for (i = 1; i < seq.videoTracks.numTracks; i++) {
            if (free(i)) return sc_ok({ track: i, free: true });
        }
        // no free tracks: try to add them above the others
        var top = seq.videoTracks.numTracks;
        addTracks(lanes);
        if (top > 0 && free(top)) return sc_ok({ track: top, free: true, added: true });
        throw new Error('No empty video track' + (lanes > 1 ? 's' : '') + ' for the captions. Add ' + (lanes > 1 ? lanes + ' video tracks' : 'a video track') + ' (Sequence > Add Tracks) and try again.');
    } catch (e2) { return sc_fail(e2); }
}

function sc_findComponent(ti, matchName, displayName) {
    for (var i = 0; i < ti.components.numItems; i++) {
        var c = ti.components[i];
        if (c.matchName === matchName || c.displayName === displayName) return c;
    }
    return null;
}

function sc_findParam(comp, names, fallbackIndex) {
    if (!comp) return null;
    for (var i = 0; i < comp.properties.numItems; i++) {
        var p = comp.properties[i];
        for (var j = 0; j < names.length; j++) if (p.displayName === names[j]) return p;
    }
    return fallbackIndex !== undefined && fallbackIndex < comp.properties.numItems ? comp.properties[fallbackIndex] : null;
}

/*
 * Text in a MOGRT is stored differently by Premiere version and by where the template was
 * made (Premiere or After Effects): a plain string, or JSON with the text under
 * "textEditValue" (or "mText" in some versions). Premiere can silently ignore a change,
 * so every method is tried and the result is read back.
 */
var SC_TEXT_KEYS = { textEditValue: 1, mText: 1, text: 1, mTextString: 1 };

function sc_isJSON(v) { return typeof v === 'string' && v.charAt(0) === '{'; }
function sc_isTextJSON(v) { return sc_isJSON(v) && (v.indexOf('textEditValue') >= 0 || v.indexOf('"mText"') >= 0); }

/** First text string found in a parsed text-JSON object (depth-first). */
function sc_findText(o, depth) {
    if (!o || typeof o !== 'object' || depth > 6) return null;
    var k, r;
    for (k in o) if (o.hasOwnProperty(k) && SC_TEXT_KEYS[k] && typeof o[k] === 'string') return o[k];
    for (k in o) if (o.hasOwnProperty(k) && typeof o[k] === 'object') { r = sc_findText(o[k], depth + 1); if (r !== null) return r; }
    return null;
}

/** Put new text (and font / size) into a parsed text-JSON object. Returns true if a text key was found. */
function sc_replaceText(o, style, depth) {
    if (!o || typeof o !== 'object' || depth > 6) return false;
    var k, found = false, len = style.text.length;
    for (k in o) {
        if (!o.hasOwnProperty(k)) continue;
        if (SC_TEXT_KEYS[k] && typeof o[k] === 'string') { o[k] = style.text; found = true; }
        else if (o[k] instanceof Array && /RunLength/i.test(k)) o[k] = [len];
        else if (o[k] instanceof Array && o[k].length > 1 && /^font/.test(k)) o[k] = [o[k][0]];
    }
    if (found && o.hasOwnProperty('textEditValue')) {
        o.fontTextRunLength = [len];
        if (style.font) { o.fontEditValue = [style.font]; o.capPropFontEdit = true; }
        if (style.fontSize) { o.fontSizeEditValue = [style.fontSize]; o.capPropFontSizeEdit = true; }
    }
    for (k in o) if (o.hasOwnProperty(k) && typeof o[k] === 'object' && !(o[k] instanceof Array)) found = sc_replaceText(o[k], style, depth + 1) || found;
    return found;
}

function sc_readParamText(p) {
    var v;
    try { v = p.getValue(); } catch (e) { return null; }
    if (typeof v !== 'string') return null;
    if (sc_isJSON(v)) { try { return sc_findText(sc_parse(v), 0); } catch (e2) { return null; } }
    return v;
}

function sc_sameText(a, b) {
    if (a === null || b === null || a === undefined || b === undefined) return false;
    var n = function (x) { return String(x).replace(/\r\n?/g, '\n').replace(/^\s+|\s+$/g, ''); };
    return n(a) === n(b);
}

/** Text-like parameters: the preferred name first, then JSON text, then other strings. */
function sc_textCandidates(comp, preferredName) {
    var first = [], json = [], plain = [], i, p, v;
    for (i = 0; i < comp.properties.numItems; i++) {
        p = comp.properties[i];
        try { v = p.getValue(); } catch (e) { continue; }
        if (typeof v !== 'string') continue;
        if (preferredName && p.displayName === preferredName) first.push(p);
        else if (sc_isTextJSON(v)) json.push(p);
        else plain.push(p);
    }
    return first.concat(json, plain);
}

function sc_describeParams(comp) {
    var out = [], i, p, v;
    for (i = 0; i < comp.properties.numItems; i++) {
        p = comp.properties[i];
        try { v = p.getValue(); } catch (e) { v = '(unreadable)'; }
        out.push('"' + p.displayName + '" = ' + (typeof v === 'string' ? v.slice(0, 160) : typeof v));
    }
    return out.join(' | ');
}

/** style: { text, font, fontSize }. Throws with a diagnosis when Premiere keeps the old text. */
function sc_setText(comp, style, textParamName) {
    if (style.text === undefined || style.text === null) {
        // font / size change only: keep each text, rewrite its JSON
        var c0 = sc_textCandidates(comp, textParamName), j;
        for (j = 0; j < c0.length; j++) {
            var cur = sc_readParamText(c0[j]);
            if (cur !== null && sc_isJSON(c0[j].getValue())) { var o0 = sc_parse(c0[j].getValue()); sc_replaceText(o0, { text: cur, font: style.font, fontSize: style.fontSize }, 0); c0[j].setValue(sc_stringify(o0), true); return 'json'; }
        }
        return 'none';
    }
    var cands = sc_textCandidates(comp, textParamName), i, p, v;
    if (!cands.length) throw new Error('This design has no text field Premiere lets scripts change. Params: ' + sc_describeParams(comp));
    for (i = 0; i < cands.length; i++) {
        p = cands[i];
        v = p.getValue();
        if (sc_isJSON(v)) {
            try {
                var o = sc_parse(v);
                if (sc_replaceText(o, style, 0)) {
                    p.setValue(sc_stringify(o), true);
                    if (sc_sameText(sc_readParamText(p), style.text)) return 'json';
                }
            } catch (eJ) {}
        }
        // plain string: only fields that look like text (never a font menu or other setting)
        var textLike = sc_isJSON(v) || cands.length === 1 || p.displayName === textParamName ||
            /text|title|caption|line|word|name|පෙළ|source/i.test(p.displayName);
        if (!textLike) continue;
        try { p.setValue(style.text, true); } catch (eP) {}
        if (sc_sameText(sc_readParamText(p), style.text)) return 'plain';
    }
    throw new Error('Premiere kept the design\'s own text. Params: ' + sc_describeParams(comp));
}

function sc_getText(comp, textParamName) {
    var c = sc_textCandidates(comp, textParamName);
    for (var i = 0; i < c.length; i++) { var t = sc_readParamText(c[i]); if (t !== null) return t; }
    return null;
}

function sc_hexToRgb(h) {
    h = h.replace('#', '');
    return [parseInt(h.substr(0, 2), 16), parseInt(h.substr(2, 2), 16), parseInt(h.substr(4, 2), 16)];
}

/** overrides: [{ name, value }] - numbers, booleans, strings or "#RRGGBB" colours. */
function sc_applyOverrides(comp, overrides) {
    if (!overrides) return;
    for (var i = 0; i < overrides.length; i++) {
        var p = sc_findParam(comp, [overrides[i].name]);
        if (!p) continue;
        var v = overrides[i].value;
        try {
            if (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) {
                var rgb = sc_hexToRgb(v);
                p.setColorValue(255, rgb[0], rgb[1], rgb[2], true);
            } else p.setValue(v, true);
        } catch (e) {}
    }
}

function sc_key(param, sec, value) {
    try { param.addKey(sec); param.setValueAtKey(sec, value, true); }
    catch (e) { var t = sc_time(sec); param.addKey(t); param.setValueAtKey(t, value, true); }
    try { param.setInterpolationTypeAtKey(sec, 5, true); } catch (e2) {} // 5 = Bezier (eased)
}

function sc_resetParam(param, value) {
    try { if (param.isTimeVarying()) param.setTimeVarying(false); } catch (e) {}
    if (value !== undefined) { try { param.setValue(value, true); } catch (e2) {} }
}

/**
 * keys: { opacity:[[t,v]], scale:[[t,v]], rotation:[[t,v]], position:[[t,[x,y]]],
 *         basePosition:[x,y], baseScale } with t in seconds from the clip start.
 */
function sc_animate(ti, keys) {
    var motion = sc_findComponent(ti, 'AE.ADBE Motion', 'Motion');
    var opac = sc_findComponent(ti, 'AE.ADBE Opacity', 'Opacity');
    var pos = sc_findParam(motion, ['Position'], 0);
    var scale = sc_findParam(motion, ['Scale'], 1);
    var rot = sc_findParam(motion, ['Rotation'], 4);
    var op = sc_findParam(opac, ['Opacity'], 0);
    var t0 = ti.inPoint.seconds, i;

    if (keys.anchor && motion) {
        // scale around a point (P10 pop): put both the anchor point and the position there
        var anch = sc_findParam(motion, ['Anchor Point', 'Ankerpunkt', "Point d'ancrage", 'Punto de anclaje', 'Ponto de ancoragem', 'Punto di ancoraggio'], -1);
        if (!anch) { try { var p5 = motion.properties[5]; if (p5 && p5.getValue().length === 2) anch = p5; } catch (eA) {} }
        if (anch && pos) { sc_resetParam(anch, keys.anchor); sc_resetParam(pos, keys.anchor); }
    }
    if (pos && keys.basePosition) sc_resetParam(pos, keys.basePosition);
    if (scale && keys.baseScale !== undefined) sc_resetParam(scale, keys.baseScale);
    if (rot && keys.rotation && keys.rotation.length) sc_resetParam(rot, 0);
    if (op) sc_resetParam(op, 100);

    var list = [[pos, keys.position], [scale, keys.scale], [rot, keys.rotation], [op, keys.opacity]];
    for (i = 0; i < list.length; i++) {
        var p = list[i][0], ks = list[i][1];
        if (!p || !ks || !ks.length) continue;
        try { if (!p.areKeyframesSupported()) continue; } catch (e) {}
        p.setTimeVarying(true);
        for (var j = 0; j < ks.length; j++) sc_key(p, t0 + ks[j][0], ks[j][1]);
    }
}

/**
 * args: { mogrt, track, textParam, clearRange: {start,end}|null, overrides,
 *         items: [{ start, end, text, font, fontSize, keys }] }
 */
function SC_insertMogrts(json) {
    try {
        var args = sc_parse(json), seq = sc_seq();
        var fd = sc_frameDur(seq);
        if (!new File(args.mogrt).exists) throw new Error('MOGRT file not found: ' + args.mogrt);
        var track = seq.videoTracks[args.track];
        if (!track) throw new Error('Video track V' + (args.track + 1) + ' does not exist.');
        var done = 0, errors = [];
        if (args.clearRange) {
            // remove what is already on the target track in the caption range (first batch only)
            for (var c = track.clips.numItems - 1; c >= 0; c--) {
                var cl = track.clips[c];
                if (cl.start.seconds < args.clearRange.end && cl.end.seconds > args.clearRange.start) { try { cl.remove(false, false); } catch (er) {} }
            }
        }
        for (var i = 0; i < args.items.length; i++) {
            var it = args.items[i];
            var s = Math.round(it.start / fd) * fd, e = Math.round(it.end / fd) * fd;
            if (e - s < fd) e = s + fd;
            var ti = seq.importMGT(args.mogrt, sc_ticks(s), args.track, 0);
            if (!ti) { errors.push('#' + (it.index + 1) + ': Premiere did not insert the MOGRT'); continue; }
            try { ti.end = sc_time(e); } catch (eEnd) { try { ti.outPoint = sc_time(ti.inPoint.seconds + (e - s)); } catch (eOut) {} }
            try {
                var comp = ti.getMGTComponent();
                if (!comp) throw new Error('The chosen file is not a text design (no Graphic Parameters).');
                try { sc_setText(comp, it, args.textParam); }
                catch (eText) {
                    if (args.stopOnTextError) { try { ti.remove(false, false); } catch (eRm) {} throw eText; }
                    throw eText;
                }
                sc_applyOverrides(comp, args.overrides);
                try { ti.name = it.plain || it.text; } catch (eName) {}
                if (it.keys) sc_animate(ti, it.keys);
            } catch (eStyle) {
                if (args.stopOnTextError) return sc_stringify({ ok: false, error: 'TEXT_NOT_SET: ' + eStyle.message });
                errors.push('#' + (it.index + 1) + ': ' + eStyle.message); continue;
            }
            done++;
        }
        return sc_ok({ inserted: done, errors: errors });
    } catch (e) { return sc_fail(e); }
}

/** args: { track, inOutOnly } -> MOGRT clips on a video track with their text */
function SC_readGraphics(json) {
    try {
        var args = sc_parse(json), seq = sc_seq(), out = [], r = sc_range(seq);
        var track = seq.videoTracks[args.track];
        if (!track) throw new Error('Video track V' + (args.track + 1) + ' does not exist.');
        for (var i = 0; i < track.clips.numItems; i++) {
            var ti = track.clips[i];
            if (args.inOutOnly && (ti.end.seconds <= r.start || ti.start.seconds >= r.end)) continue;
            var comp = null;
            try { comp = ti.getMGTComponent(); } catch (e) {}
            if (!comp) continue;
            out.push({ index: i, start: ti.start.seconds, end: ti.end.seconds, text: sc_getText(comp, args.textParam) });
        }
        return sc_ok({ items: out });
    } catch (e) { return sc_fail(e); }
}

/**
 * Re-style MOGRT clips already on a track.
 * args: { track, textParam, overrides, items: [{ index, text?, font?, fontSize?, keys? }] }
 */
function SC_updateGraphics(json) {
    try {
        var args = sc_parse(json), seq = sc_seq(), done = 0, errors = [];
        var track = seq.videoTracks[args.track];
        for (var i = 0; i < args.items.length; i++) {
            var it = args.items[i];
            var ti = track.clips[it.index];
            try {
                var comp = ti.getMGTComponent();
                if (it.text !== undefined || it.font || it.fontSize) {
                    if (it.text === undefined) it.text = null;
                    sc_setText(comp, it, args.textParam);
                }
                sc_applyOverrides(comp, args.overrides);
                if (it.keys) sc_animate(ti, it.keys);
                done++;
            } catch (e) { errors.push('clip ' + (it.index + 1) + ': ' + e.message); }
        }
        return sc_ok({ updated: done, errors: errors });
    } catch (e2) { return sc_fail(e2); }
}

/** args: { track, textParam } -> parameters of the first MOGRT clip on the track */
function SC_inspectGraphic(json) {
    try {
        var args = sc_parse(json), seq = sc_seq();
        var track = seq.videoTracks[args.track];
        if (!track) throw new Error('Video track V' + (args.track + 1) + ' does not exist.');
        for (var i = 0; i < track.clips.numItems; i++) {
            var comp = null;
            try { comp = track.clips[i].getMGTComponent(); } catch (e) {}
            if (!comp) continue;
            var params = [];
            for (var j = 0; j < comp.properties.numItems; j++) {
                var p = comp.properties[j], v = null, kind = 'value';
                try { v = p.getValue(); } catch (e1) {}
                if (sc_isTextJSON(v)) {
                    var o = sc_parse(v);
                    params.push({ name: p.displayName, kind: 'text', value: sc_findText(o, 0), font: o.fontEditValue ? o.fontEditValue[0] : '', fontSize: o.fontSizeEditValue ? o.fontSizeEditValue[0] : '' });
                    continue;
                }
                try { var col = p.getColorValue(); if (col && col.length === 4) { kind = 'color'; v = '#' + sc_hex(col[1]) + sc_hex(col[2]) + sc_hex(col[3]); } } catch (e2) {}
                params.push({ name: p.displayName, kind: kind, value: (typeof v === 'object' && v !== null) ? String(v) : v });
            }
            return sc_ok({ clip: track.clips[i].name, params: params });
        }
        throw new Error('No Motion Graphics Template clips on V' + (args.track + 1) + '. Insert captions first.');
    } catch (e3) { return sc_fail(e3); }
}


/** Highest video track that has Motion Graphics Template clips (the caption track). */
function SC_findCaptionTrack() {
    try {
        var seq = sc_seq();
        for (var t = seq.videoTracks.numTracks - 1; t >= 0; t--) {
            var tr = seq.videoTracks[t];
            for (var i = 0; i < tr.clips.numItems; i++) {
                var comp = null;
                try { comp = tr.clips[i].getMGTComponent(); } catch (e) {}
                if (comp) return sc_ok({ track: t });
            }
        }
        return sc_ok({ track: -1 });
    } catch (e2) { return sc_fail(e2); }
}

function sc_hex(n) { return ('0' + Math.round(n).toString(16)).slice(-2); }

// ------------------------------------------------------------------ rendered caption images

function sc_findBinPath(names) {
    var bin = app.project.rootItem;
    for (var n = 0; n < names.length; n++) {
        var found = null;
        for (var i = 0; i < bin.children.numItems; i++) {
            var it = bin.children[i];
            if (it.name === names[n] && it.type === ProjectItemType.BIN) { found = it; break; }
        }
        bin = found || bin.createBin(names[n]);
    }
    return bin;
}

/**
 * args: { track, bin, clearRange:{start,end}|null,
 *         items: [{ path, start, end, opacity: [[t,v]...] }] }
 * Imports the PNGs into the bin and places each one on the video track.
 */
function SC_placeImages(json) {
    try {
        var args = sc_parse(json), seq = sc_seq(), fd = sc_frameDur(seq), i, c;
        var lanes = args.lanes || 1, ln;
        for (ln = 0; ln < lanes; ln++) if (!seq.videoTracks[args.track + ln]) throw new Error('Video track V' + (args.track + ln + 1) + ' does not exist.');
        if (args.clearRange) {
            for (ln = 0; ln < lanes; ln++) {
                var tr = seq.videoTracks[args.track + ln];
                for (c = tr.clips.numItems - 1; c >= 0; c--) {
                    var cl = tr.clips[c];
                    if (cl.start.seconds < args.clearRange.end && cl.end.seconds > args.clearRange.start) { try { cl.remove(false, false); } catch (er) {} }
                }
            }
        }
        var bin = sc_findBinPath(['K-Cap', args.bin || 'Captions']);
        var paths = [];
        for (i = 0; i < args.items.length; i++) paths.push(args.items[i].path);
        if (!app.project.importFiles(paths, true, bin, false)) throw new Error('Premiere could not import the caption images.');
        var byPath = {};
        for (i = 0; i < bin.children.numItems; i++) { try { byPath[bin.children[i].getMediaPath()] = bin.children[i]; } catch (e0) {} }
        var done = 0, errors = [];
        for (i = 0; i < args.items.length; i++) {
            var it = args.items[i];
            var track = seq.videoTracks[args.track + (it.lane || 0)];
            var pi = byPath[it.path] || sc_findItemByPath(bin, it.path);
            if (!pi) { errors.push('image ' + (i + 1) + ' was not imported'); continue; }
            var s = Math.round(it.start / fd) * fd, e = Math.round(it.end / fd) * fd;
            if (e - s < fd) e = s + fd;
            try { track.overwriteClip(pi, s); } catch (eO) { track.overwriteClip(pi, sc_time(s)); }
            var ti = null;
            for (c = 0; c < track.clips.numItems; c++) {
                var x = track.clips[c];
                if (Math.abs(x.start.seconds - s) < fd / 2) { ti = x; break; }
            }
            if (!ti) { errors.push('image ' + (i + 1) + ' was not placed'); continue; }
            try { ti.end = sc_time(e); } catch (eE) { errors.push('image ' + (i + 1) + ': could not set its length'); }
            if ((it.opacity && it.opacity.length) || (it.scale && it.scale.length)) {
                try {
                    sc_animate(ti, { opacity: it.opacity || [], scale: it.scale || [], rotation: [], position: [],
                        anchor: it.anchor || null, baseScale: it.scale && it.scale.length ? 100 : undefined });
                } catch (eA) { errors.push('image ' + (i + 1) + ': animation not set'); }
            }
            done++;
        }
        return sc_ok({ placed: done, errors: errors });
    } catch (e) { return sc_fail(e); }
}

// ------------------------------------------------------------------ promo end card

/** -> { playhead, end } in seconds */
function SC_seqTimes() {
    try {
        var seq = sc_seq(), r = sc_range(seq), ph = 0;
        try { ph = seq.getPlayerPosition().seconds; } catch (e) {}
        return sc_ok({ playhead: ph, end: r.seqEnd });
    } catch (e2) { return sc_fail(e2); }
}

/**
 * args: { track, first, start, dur, bin, clear }
 * Imports the numbered PNG frames (first = frame 0) as one image-sequence clip and places it.
 */
function SC_placeSequence(json) {
    try {
        var a = sc_parse(json), seq = sc_seq(), fd = sc_frameDur(seq), i, c, warning = '';
        var track = seq.videoTracks[a.track];
        if (!track) throw new Error('Video track V' + (a.track + 1) + ' does not exist.');
        var s = Math.round(a.start / fd) * fd, e = s + Math.max(1, Math.round(a.dur / fd)) * fd;
        if (a.clear) {
            for (c = track.clips.numItems - 1; c >= 0; c--) {
                var cl = track.clips[c];
                if (cl.start.seconds < e && cl.end.seconds > s) { try { cl.remove(false, false); } catch (er) {} }
            }
        }
        var bin = sc_findBinPath(['K-Cap', a.bin || 'Promo']);
        if (!app.project.importFiles([a.first], true, bin, true)) throw new Error('Premiere could not import the promo frames.');
        var pi = null;
        for (i = 0; i < bin.children.numItems; i++) if (bin.children[i].type !== ProjectItemType.BIN) pi = bin.children[i];
        if (!pi) throw new Error('The promo frames were not imported.');
        // play the frames at the sequence frame rate, whatever the image-sequence preference says
        try { if (pi.setOverrideFrameRate) pi.setOverrideFrameRate(Math.round(100000 / fd) / 100000); }
        catch (eF) { warning = 'Could not set the frame rate of the promo clip: if it plays too fast or slow, right-click it in the K-Cap bin > Modify > Interpret Footage.'; }
        try { track.overwriteClip(pi, s); } catch (eO) { track.overwriteClip(pi, sc_time(s)); }
        var ti = null;
        for (c = 0; c < track.clips.numItems; c++) {
            if (Math.abs(track.clips[c].start.seconds - s) < fd / 2) { ti = track.clips[c]; break; }
        }
        if (!ti) throw new Error('The promo was imported but could not be placed on the track.');
        try { if (Math.abs(ti.end.seconds - e) > fd / 2) ti.end = sc_time(e); } catch (eE) {}
        return sc_ok({ start: s, end: ti.end.seconds, warning: warning });
    } catch (e2) { return sc_fail(e2); }
}
