/* K-Cap (Sinhala captions for Premiere Pro) by @kalanasw - panel controller */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var inCEP = typeof window.__adobe_cep__ !== 'undefined';
  var cs = inCEP ? new CSInterface() : null;
  var nodeRequire = window.require || (window.cep_node && window.cep_node.require) || null;
  var api = null, apiError = null;
  try { if (nodeRequire) api = window.createApi(nodeRequire); } catch (e) { apiError = e; }
  var C = window.Captions, FM = window.FMConvert, ST = window.CaptionStyles, KH = window.KHooks;

  var state = { seq: null, seqKey: '', clips: [], caps: [], ffmpeg: undefined, keyOk: {} };

  // ------------------------------------------------------------------ storage

  var SETTINGS_FIELDS = ['elevenKey', 'elevenModel', 'geminiKey', 'geminiModel', 'ffmpegPath', 'useCache'];
  var UI_FIELDS = ['srcMode', 'inOutOnly', 'engine', 'language', 'englishWords', 'context', 'powerAmount', 'powerKind', 'strongBig', 'maxChars', 'maxDur',
    'srtEncoding', 'captionStyle', 'hlColor', 'spokenColor', 'spokenWord', 'posPreset', 'posY', 'capScale', 'lineSpacing', 'animSpeed', 'showGuides', 'platform', 'replaceExisting', 'fontSinhala', 'fontLatin', 'convFont',
    'latinAccent', 'latinColor', 'altPos', 'hookOn', 'hookPreview', 'hookSide', 'hookTheme', 'hookLook', 'hookScale', 'hookY', 'hookPair', 'hookFontSi', 'hookFontLatin', 'hookItalic'];

  function load(key, dflt) { try { var v = localStorage.getItem('sc.' + key); return v ? JSON.parse(v) : dflt; } catch (e) { return dflt; } }
  function save(key, v) { try { localStorage.setItem('sc.' + key, JSON.stringify(v)); } catch (e) { /* quota */ } }
  function getVal(id) { var el = $(id); return el.type === 'checkbox' ? el.checked : el.value; }
  /** Sets a field; a select only takes a value it offers (an unknown value would show an empty box). */
  function setVal(id, v) {
    var el = $(id);
    if (!el || v === undefined || v === null) return;
    if (el.type === 'checkbox') { el.checked = !!v; return; }
    if (el.tagName === 'SELECT' && !Array.prototype.some.call(el.options, function (o) { return o.value === String(v); })) return;
    el.value = v;
    if (el.type === 'hidden') syncSeg(id);
    if (pickers[id]) pickers[id].sync();
  }

  // ------------------------------------------------------------------ font picker
  // The font menus are drawn by K-Cap itself (a list with a search box), not by the system:
  // Premiere's panels can fail to open long native menus, and a font list can have hundreds of names.
  // The <select> stays (hidden) and keeps the value, so the rest of the panel reads it as before.

  var pickers = {};
  function fontPicker(id, kind) {
    var sel = $(id), open = false;
    var box = document.createElement('div'), btn = document.createElement('button'), pop = document.createElement('div');
    box.className = 'fpick'; btn.type = 'button'; btn.className = 'fpbtn'; pop.className = 'fppop';
    pop.innerHTML = '<input class="fpsearch" type="text" placeholder="Search fonts…" spellcheck="false"><div class="fplist"></div>';
    sel.style.display = 'none';
    sel.parentNode.insertBefore(box, sel.nextSibling);
    box.appendChild(btn); box.appendChild(pop);
    var search = pop.querySelector('.fpsearch'), list = pop.querySelector('.fplist');
    function sample(family) {
      // Sinhala menus show Sinhala letters in the font (converted to FM for FM fonts), English menus show Latin
      if (kind !== 'si' || !family) return 'Abc 123';
      return /^(fm|apex)/i.test(family) || (api && api.isFMFont(family)) ? FM.fromUnicode('සිංහල අකුරු') : 'සිංහල අකුරු';
    }
    function label() {
      var o = sel.options[sel.selectedIndex];
      btn.textContent = o ? o.textContent : '—';
      btn.style.fontFamily = o && o.value ? '"' + o.value + '", inherit' : '';
    }
    function build() {
      var q = search.value.trim().toLowerCase(), frag = document.createDocumentFragment(), shown = 0;
      function item(o) {
        if (o.disabled && !o.value) return;
        if (q && o.textContent.toLowerCase().indexOf(q) < 0) return;
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'fpitem' + (o.value === sel.value ? ' on' : '') + (o.disabled ? ' off' : '');
        b.innerHTML = '<span class="fpname"></span><span class="fpsample"></span>';
        b.querySelector('.fpname').textContent = o.textContent;
        if (o.value && o.value !== '__none') { var sp = b.querySelector('.fpsample'); sp.textContent = sample(o.value); sp.style.fontFamily = '"' + o.value + '"'; }
        if (!o.disabled) b.onclick = function () { choose(o.value); };
        frag.appendChild(b); shown++;
      }
      Array.prototype.forEach.call(sel.children, function (node) {
        if (node.tagName === 'OPTGROUP') {
          var opts = Array.prototype.filter.call(node.children, function (o) { return !q || o.textContent.toLowerCase().indexOf(q) >= 0; });
          if (!opts.length) return;
          var h = document.createElement('div'); h.className = 'fpgroup'; h.textContent = node.label; frag.appendChild(h);
          opts.forEach(item);
        } else item(node);
      });
      list.innerHTML = '';
      if (!shown) { var e = document.createElement('div'); e.className = 'fpempty'; e.textContent = 'No font called "' + search.value + '". Use "Add a font file…" for fonts that are not installed.'; list.appendChild(e); }
      list.appendChild(frag);
      var on = list.querySelector('.on'); if (on && !q) list.scrollTop = Math.max(0, on.offsetTop - 60);
    }
    function choose(v) {
      sel.value = v; label(); close();
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    function show() {
      Object.keys(pickers).forEach(function (k) { if (pickers[k] !== api_) pickers[k].close(); });
      open = true; box.classList.add('open'); search.value = ''; build();
      setTimeout(function () { search.focus(); }, 0);
    }
    function close() { if (!open) return; open = false; box.classList.remove('open'); }
    btn.onclick = function () { if (open) close(); else show(); };
    search.oninput = build;
    search.onkeydown = function (e) {
      if (e.key === 'Escape') { close(); btn.focus(); }
      if (e.key === 'Enter') { var first = list.querySelector('.fpitem:not(.off)'); if (first) first.click(); }
    };
    document.addEventListener('mousedown', function (e) { if (open && !box.contains(e.target)) close(); });
    sel.addEventListener('change', label);
    var api_ = { sync: function () { label(); if (open) build(); }, close: close, open: show };
    pickers[id] = api_;
    label();
    return api_;
  }
  function syncPickers() { Object.keys(pickers).forEach(function (k) { pickers[k].sync(); }); }
  function readFields(ids) { var o = {}; ids.forEach(function (id) { o[id] = getVal(id); }); return o; }
  function writeFields(o) { Object.keys(o || {}).forEach(function (id) { setVal(id, o[id]); }); }
  function num(id, dflt) { var v = parseFloat(getVal(id)); return isFinite(v) ? v : dflt; }
  function persistUI() { save('ui', readFields(UI_FIELDS)); }
  function persistSettings() { save('settings', readFields(SETTINGS_FIELDS)); }

  // ------------------------------------------------------------------ segmented buttons

  function syncSeg(id) {
    document.querySelectorAll('.seg[data-for="' + id + '"] button').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-v') === $(id).value);
    });
  }
  document.querySelectorAll('.seg').forEach(function (seg) {
    var id = seg.getAttribute('data-for');
    seg.querySelectorAll('button').forEach(function (b) {
      b.addEventListener('click', function () {
        $(id).value = b.getAttribute('data-v');
        syncSeg(id);
        $(id).dispatchEvent(new Event('change'));
      });
    });
  });

  // ------------------------------------------------------------------ messages

  var toastTimer;
  function toast(msg, kind) {
    var t = $('toast');
    t.textContent = msg;
    t.className = 'toast show ' + (kind || '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast'; }, kind === 'err' ? 7000 : 3500);
  }
  function logger(id) {
    return function (msg, cls) {
      var el = $(id), line = document.createElement('div');
      line.textContent = msg;
      if (cls) line.className = cls;
      el.appendChild(line);
      el.scrollTop = el.scrollHeight;
    };
  }
  var log = logger('log'), log2 = logger('log2'), log3 = logger('log3');
  function progress(n, f, text, kind) {
    var suffix = n === 2 ? '2' : n === 3 ? '3' : '';
    $('progWrap' + suffix).classList.add('show');
    if (f !== null && f !== undefined) $('progBar' + suffix).style.width = Math.round(Math.max(0, Math.min(1, f)) * 100) + '%';
    if (text !== undefined) { $('progText' + suffix).textContent = text; $('progText' + suffix).className = 'progtext ' + (kind || ''); }
  }
  function busy(btn, on, label) {
    var b = $(btn);
    if (!b.dataset.label) b.dataset.label = b.textContent;
    b.disabled = on;
    b.textContent = on ? (label || 'Working…') : b.dataset.label;
  }

  // ------------------------------------------------------------------ host bridge

  function evalHost(fn, args) {
    return new Promise(function (resolve, reject) {
      var lit = JSON.stringify(JSON.stringify(args || {})).replace(/[\u007f-\uffff]/g, function (c) {
        return '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4);
      });
      var script = fn + '(' + lit + ')';
      var run = inCEP ? function (cb) { cs.evalScript(script, cb); } : function (cb) { cb(MockHost.call(fn, args)); };
      run(function (res) {
        var data;
        try { data = JSON.parse(res); } catch (e) {
          reject(new Error(res === 'EvalScript error.' ? 'Premiere could not run the panel script. Restart Premiere and try again.' : 'Premiere returned: ' + String(res).slice(0, 200)));
          return;
        }
        if (!data.ok) reject(new Error(data.error || 'Premiere error')); else resolve(data);
      });
    });
  }

  // ------------------------------------------------------------------ tabs

  document.querySelectorAll('.steps button').forEach(function (b) {
    b.addEventListener('click', function () { showTab(b.getAttribute('data-tab')); });
  });
  function showTab(name) {
    document.querySelectorAll('.steps button').forEach(function (x) { x.classList.toggle('active', x.getAttribute('data-tab') === name); });
    document.querySelectorAll('.tab').forEach(function (x) { x.classList.toggle('active', x.id === 'tab-' + name); });
    if (name === 'setup') renderChecklist();
    if (name === 'style') { renderStyleCards(); if (!fontState.scanned) fillFonts(false); drawPreview(); }
    if (name === 'promo') { if (!fontState.scanned) fillFonts(false); drawPromo(); }
    window.scrollTo(0, 0);
  }
  function markDone() {
    var hasKeys = !!(getVal('elevenKey') || getVal('geminiKey'));
    document.querySelector('[data-tab=setup]').classList.toggle('done', hasKeys);
    document.querySelector('[data-tab=transcribe]').classList.toggle('done', state.caps.length > 0);
    document.querySelector('[data-tab=captions]').classList.toggle('done', state.caps.length > 0);
  }

  // ------------------------------------------------------------------ sequence

  function fmtTime(s) {
    if (!isFinite(s)) return '';
    var m = Math.floor(s / 60), sec = s - m * 60;
    return m + ':' + (sec < 10 ? '0' : '') + sec.toFixed(2);
  }

  function refreshSequence() {
    return evalHost('SC_getInfo').then(function (d) {
      var s = d.sequence;
      state.seq = s;
      $('seqInfo').textContent = s ? s.name : 'No sequence open';
      $('seqInfo').title = s ? s.name + ' · ' + s.width + '×' + s.height + ' · ' + s.fps + ' fps' : 'Open a sequence in the Timeline';
      $('seqInfo').classList.toggle('ok', !!s);
      // captions belong to a sequence: switching sequence shows that sequence's captions
      var key = s ? s.name + '|' + s.width + 'x' + s.height : '';
      if (key !== state.seqKey) {
        state.seqKey = key;
        state.caps = key ? load('caps:' + key, []) : [];
        renderCaps();
      }
      fillTracks(s);
      markDone();
    }).catch(function (e) { $('seqInfo').textContent = 'Premiere not answering'; $('seqInfo').title = e.message; });
  }

  function fillTracks(s) {
    var src = $('srcTrack'), dst = $('dstTrack'), pt = $('promoTrack');
    var prev = { src: src.value || load('srcTrack:' + state.seqKey, ''), dst: dst.value || '-1', pt: pt.value || '-1' };
    src.innerHTML = ''; dst.innerHTML = '<option value="-1">Automatic (an empty track above the video)</option>';
    pt.innerHTML = '<option value="-1">Automatic (an empty video track)</option>';
    if (s) s.videoTracks.forEach(function (t) { pt.add(new Option('Video ' + (t.index + 1) + (t.clips ? ' (' + t.clips + ' clips)' : ' (empty)'), String(t.index))); });
    setVal('promoTrack', prev.pt);
    if (!s) return;
    var best = null;
    s.audioTracks.forEach(function (t) {
      src.add(new Option('Audio ' + (t.index + 1) + (t.name && t.name !== 'Audio ' + (t.index + 1) ? ' · ' + t.name : '') + ' — ' + (t.clips ? t.clips + ' clip' + (t.clips > 1 ? 's' : '') : 'empty'), 'a' + t.index));
      if (t.clips && (!best || t.clips > best.clips)) best = { v: 'a' + t.index, clips: t.clips };
    });
    s.videoTracks.forEach(function (t) {
      dst.add(new Option('Video ' + (t.index + 1) + (t.clips ? ' (' + t.clips + ' clips)' : ' (empty)'), String(t.index)));
    });
    var pick = prev.src && Array.prototype.some.call(src.options, function (o) { return o.value === prev.src; }) ? prev.src : (best ? best.v : 'a0');
    setVal('srcTrack', pick); setVal('dstTrack', prev.dst);
  }

  function readClips() {
    var t = getVal('srcTrack') || 'a0';
    return evalHost('SC_getClips', {
      mode: getVal('srcMode'), kind: t.charAt(0) === 'v' ? 'video' : 'audio', track: parseInt(t.slice(1), 10), inOutOnly: getVal('inOutOnly')
    }).then(function (d) {
      state.clips = d.clips;
      var el = $('clipList');
      el.innerHTML = '';
      d.clips.forEach(function (c) {
        var div = document.createElement('div');
        div.textContent = '✓ ' + c.name + '  (' + fmtTime(c.start) + ' – ' + fmtTime(c.end) + ')';
        div.title = c.mediaPath;
        el.appendChild(div);
      });
      if (!d.clips.length) {
        var none = document.createElement('div');
        none.className = 'skip';
        none.textContent = getVal('srcMode') === 'selection' ? 'No clips selected. Click a clip in the Timeline first (hold ⌘/Ctrl for more).' : 'This track has no clips I can read.';
        el.appendChild(none);
      }
      d.skipped.forEach(function (n) { var div = document.createElement('div'); div.className = 'skip'; div.textContent = '⚠ skipped ' + n; el.appendChild(div); });
      return d.clips;
    });
  }

  // ------------------------------------------------------------------ setup checklist

  function renderChecklist() {
    var items = [];
    items.push(state.seq ? ['ok', 'Sequence open', state.seq.name] : ['bad', 'Open a sequence', 'Double-click your sequence so it shows in the Timeline.']);
    if (!api) items.push(['bad', 'Panel cannot reach the internet', apiError ? apiError.message : 'Node.js is off for this panel. Reinstall it.']);
    var ek = getVal('elevenKey'), gk = getVal('geminiKey');
    items.push(ek ? [state.keyOk.eleven === false ? 'bad' : 'ok', 'ElevenLabs key', state.keyOk.eleven === false ? 'Key was not accepted. Paste it again.' : (state.keyOk.eleven ? 'Tested and working.' : 'Saved. Press Test to check it.')]
      : ['warn', 'ElevenLabs key missing', 'Needed for "Best" and "Fast". Without it you can still use "Gemini only".']);
    items.push(gk ? [state.keyOk.gemini === false ? 'bad' : 'ok', 'Gemini key', state.keyOk.gemini === false ? 'Key was not accepted. Paste it again.' : (state.keyOk.gemini ? 'Tested and working.' : 'Saved. Press Test to check it.')]
      : ['warn', 'Gemini key missing', 'Recommended: it fixes Sinhala spelling. Free from Google AI Studio.']);
    if (api) {
      if (state.ffmpeg === undefined) state.ffmpeg = api.findFfmpeg(getVal('ffmpegPath'));
      items.push(state.ffmpeg ? ['ok', 'ffmpeg found', 'Only the parts of clips you use are uploaded (fast).']
        : ['warn', 'ffmpeg not found (optional)', 'Whole video files will be uploaded, which is slower. Mac: run "brew install ffmpeg" in Terminal.']);
    }
    var ul = $('checklist');
    ul.innerHTML = '';
    items.forEach(function (it) {
      var li = document.createElement('li');
      li.className = it[0];
      li.innerHTML = '<span class="ic"></span><div><b></b><small></small></div>';
      li.querySelector('.ic').textContent = it[0] === 'ok' ? '✓' : it[0] === 'warn' ? '!' : '✕';
      li.querySelector('b').textContent = it[1];
      li.querySelector('small').textContent = it[2];
      ul.appendChild(li);
    });
    updateEngineAvailability();
  }

  function updateEngineAvailability() {
    var ek = !!getVal('elevenKey'), gk = !!getVal('geminiKey');
    var ok = { 'eleven+gemini': ek && gk, eleven: ek, gemini: gk };
    document.querySelectorAll('.seg[data-for=engine] button').forEach(function (b) { b.classList.toggle('unavailable', !ok[b.getAttribute('data-v')]); });
    if (!ok[getVal('engine')]) {
      var first = ['eleven+gemini', 'eleven', 'gemini'].filter(function (k) { return ok[k]; })[0];
      if (first) { setVal('engine', first); persistUI(); }
    }
  }

  function testKey(which) {
    var statusEl = $(which + 'Status');
    var key = getVal(which + 'Key').trim();
    setVal(which + 'Key', key); persistSettings();
    if (!api) { statusEl.textContent = 'The panel cannot reach the internet.'; statusEl.className = 'status err'; return; }
    statusEl.textContent = 'Checking…'; statusEl.className = 'status';
    (which === 'eleven' ? api.testElevenKey(key) : api.testGeminiKey(key)).then(function (r) {
      state.keyOk[which] = true;
      statusEl.textContent = '✓ Key works.'; statusEl.className = 'status ok';
      if (which === 'gemini' && Array.isArray(r)) {
        var dl = $('geminiModels'); dl.innerHTML = '';
        r.forEach(function (m) { dl.appendChild(new Option(m, m)); });
      }
    }).catch(function (e) {
      state.keyOk[which] = false;
      statusEl.textContent = '✕ ' + e.message; statusEl.className = 'status err';
    }).then(renderChecklist);
  }

  // ------------------------------------------------------------------ transcription

  function planJobs(clips, withFfmpeg) {
    var byFile = {};
    clips.forEach(function (c) { (byFile[c.mediaPath] = byFile[c.mediaPath] || []).push(c); });
    var jobs = [];
    Object.keys(byFile).forEach(function (file) {
      var list = byFile[file];
      if (!withFfmpeg) { jobs.push({ file: file, start: 0, end: null, clips: list }); return; }
      var ranges = list.map(function (c) { return { start: Math.max(0, c.inPoint - 0.3), end: c.outPoint + 0.3, clips: [c] }; })
        .sort(function (a, b) { return a.start - b.start; });
      var merged = [];
      ranges.forEach(function (r) {
        var last = merged[merged.length - 1];
        if (last && r.start <= last.end + 2) { last.end = Math.max(last.end, r.end); last.clips = last.clips.concat(r.clips); }
        else merged.push(r);
      });
      merged.forEach(function (r) { jobs.push({ file: file, start: r.start, end: r.end, clips: r.clips }); });
    });
    return jobs;
  }

  function transcribeJob(job, o, ffmpeg, step) {
    var engine = o.engine === 'gemini' ? 'gemini' : 'eleven';
    var key = null;
    if (o.useCache) {
      key = api.cacheKey([api.fileStamp(job.file), job.start, job.end, engine, engine === 'gemini' ? o.geminiModel : o.elevenModel, o.language, o.englishWords, o.context, engine === 'gemini' && o.markPowerWords && o.powerAmount + '/' + o.powerKind]);
      var hit = api.cacheGet(key);
      if (hit) { log('  reused the saved transcript of this clip'); return Promise.resolve(hit); }
    }
    var fileP = ffmpeg && job.end !== null
      ? (step('Preparing audio…', 0.05), log('  cutting audio ' + fmtTime(job.start) + '–' + fmtTime(job.end) + ' with ffmpeg'), api.extractAudio(ffmpeg, job.file, job.start, job.end - job.start))
      : Promise.resolve(job.file);
    return fileP.then(function (file) {
      var mb = (api.stat(file).size / 1048576).toFixed(1);
      log('  uploading ' + api.basename(file) + ' (' + mb + ' MB) to ' + (engine === 'gemini' ? 'Gemini' : 'ElevenLabs'));
      var onProg = function (f) { step(f < 1 ? 'Uploading… ' + Math.round(f * 100) + '%' : 'Listening to the speech… (can take a minute)', 0.1 + f * 0.5); };
      if (engine === 'gemini') {
        return api.geminiTranscribe(file, {
          apiKey: o.geminiKey, model: o.geminiModel, language: o.language, englishWords: o.englishWords, context: o.context, maxChars: o.maxChars, markPowerWords: o.markPowerWords, powerAmount: o.powerAmount, powerKind: o.powerKind
        }, onProg).then(function (segs) { return { words: C.segmentsToWords(segs) }; });
      }
      var keyterms = (o.context || '').split(/[,،\n]/).map(function (s) { return s.trim(); }).filter(function (s) { return s && s.length < 50; });
      return api.elevenLabsTranscribe(file, { apiKey: o.elevenKey, model: o.elevenModel, language: o.language, keyterms: keyterms }, onProg)
        .then(function (r) { return { words: r.words, language: r.language }; });
    }).then(function (res) {
      if (key && res.words.length) api.cachePut(key, res);
      return res;
    });
  }

  function proofread(words, o) {
    var lines = C.groupWords(words, { maxChars: 80, maxDuration: 10, wordsPerCaption: 0 });
    var all = [], chunks = [];
    for (var i = 0; i < lines.length; i += 120) chunks.push(lines.slice(i, i + 120));
    return chunks.reduce(function (p, chunk, n) {
      return p.then(function () {
        log('  Gemini spelling check ' + (n + 1) + '/' + chunks.length);
        return api.geminiProofread(chunk.map(function (l) { return l.text; }), {
          apiKey: o.geminiKey, model: o.geminiModel, englishWords: o.englishWords, context: o.context, markPowerWords: o.markPowerWords, powerAmount: o.powerAmount, powerKind: o.powerKind
        }).then(function (fixed) {
          chunk.forEach(function (l, j) { l.text = fixed[j]; });
        }).catch(function (e) { log('  spelling check skipped: ' + e.message, 'err'); });
      }).then(function () { all = all.concat(chunk); });
    }, Promise.resolve()).then(function () { return C.capsToWords(all); });
  }

  function friendlyError(msg) {
    if (/HTTP 401|invalid_api_key|not accepted/i.test(msg)) return 'Your API key was not accepted. Check it in step 1 Setup.';
    if (/quota|HTTP 429|rate/i.test(msg)) return 'The service says you are out of credits or sending too fast. Wait a minute or check your plan. (' + msg.slice(0, 120) + ')';
    if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|socket hang up/i.test(msg)) return 'No internet connection to the service. Check your network and try again.';
    if (/ENOENT/.test(msg)) return 'A media file could not be found on disk. Is the clip offline in Premiere?';
    return msg;
  }

  function transcribe() {
    if (!api) { toast('The panel cannot reach the internet (Node.js is off). Reinstall the panel.', 'err'); return; }
    var o = Object.assign(readFields(SETTINGS_FIELDS), readFields(['engine', 'language', 'englishWords', 'context', 'powerAmount', 'powerKind']));
    o.markPowerWords = o.powerAmount !== 'none';
    o.maxChars = num('maxChars', 40);
    if (o.engine !== 'gemini' && !o.elevenKey) { toast('Add your ElevenLabs key first (step 1), or choose "Gemini only".', 'err'); showTab('setup'); return; }
    if (o.engine !== 'eleven' && !o.geminiKey) { toast('Add your Gemini key first (step 1), or choose "Fast".', 'err'); showTab('setup'); return; }
    $('log').innerHTML = '';
    busy('btnTranscribe', true, 'Transcribing…');
    progress(1, 0.02, 'Reading the timeline…');
    state.ffmpeg = api.findFfmpeg(o.ffmpegPath);
    log(state.ffmpeg ? 'ffmpeg found: only the used parts are uploaded.' : 'ffmpeg not found: whole source files are uploaded (slower).');
    var allWords = [];
    readClips().then(function (clips) {
      if (!clips.length) throw new Error('No clips to transcribe on this track. Pick the track with the speech, or select clips.');
      var jobs = planJobs(clips, !!state.ffmpeg);
      log(clips.length + ' clip(s) from ' + jobs.length + ' file(s).');
      return jobs.reduce(function (p, job, i) {
        return p.then(function () {
          log('[' + (i + 1) + '/' + jobs.length + '] ' + api.basename(job.file));
          var step = function (text, f) { progress(1, (i + f) / jobs.length * 0.9, (jobs.length > 1 ? 'Clip ' + (i + 1) + ' of ' + jobs.length + ': ' : '') + text); };
          return transcribeJob(job, o, state.ffmpeg, step).then(function (res) {
            job.clips.forEach(function (clip) {
              allWords = allWords.concat(C.mapWordsToTimeline(res.words, clip, job.end === null ? 0 : job.start));
            });
            log('  heard ' + res.words.length + ' words' + (res.language ? ' (' + res.language + ')' : ''), 'ok');
          });
        });
      }, Promise.resolve());
    }).then(function () {
      allWords.sort(function (a, b) { return a.start - b.start; });
      if (!allWords.length) throw new Error('No speech was heard in these clips. Check the track and the language.');
      if (o.engine === 'eleven+gemini') {
        progress(1, 0.92, 'Fixing Sinhala spelling with Gemini…');
        return proofread(allWords, o).then(function (w) { allWords = w; });
      }
    }).then(function () {
      // a new transcript replaces the old captions (never re-split the previous list)
      state.caps = buildCaps(allWords);
      saveCaps(); renderCaps(); markDone();
      progress(1, 1, '✓ Done! ' + state.caps.length + ' captions. Check them in step 3.', 'ok');
      log('Done: ' + state.caps.length + ' captions.', 'ok');
      setTimeout(function () { showTab('captions'); }, 700);
    }).catch(function (e) {
      var m = friendlyError(e.message);
      progress(1, null, '✕ ' + m, 'err');
      log(e.message, 'err');
    }).then(function () { busy('btnTranscribe', false); });
  }

  // ------------------------------------------------------------------ captions

  function splitOpts() {
    // P04 is one line only, the others up to two lines of ~32 letters
    var st = getVal('captionStyle');
    if (st === 'P10') return { wordsPerCaption: 3, maxChars: 22, maxDuration: Math.min(num('maxDur', 5), 2.5) };
    if (st === 'P11') return { wordsPerCaption: 6, maxChars: 34, maxDuration: Math.min(num('maxDur', 5), 3.5) };
    if (st === 'P12' || st === 'P13') return { wordsPerCaption: 4, maxChars: 26, maxDuration: Math.min(num('maxDur', 5), 3) };
    return { wordsPerCaption: 0, maxChars: st === 'P04' ? 30 : num('maxChars', 60), maxDuration: num('maxDur', 5) };
  }
  function buildCaps(words) {
    var caps = C.fixTiming(C.groupWords(words, splitOpts()), { minDuration: 0.7 });
    caps.forEach(function (c) { c.text = ST.normalizeMarks(c.text).replace(/ \| /g, ' '); });
    return caps;
  }
  /** Split again (keeps text edits and power words). */
  function resplit() {
    if (!state.caps.length) return;
    // hook titles stay as they are; only the captions between them are split again
    var out = [], run = [];
    function flush() { if (run.length) out = out.concat(buildCaps(C.capsToWords(run))); run = []; }
    state.caps.forEach(function (c) { if (c.hook) { flush(); out.push(c); } else run.push(c); });
    flush();
    state.caps = out;
    saveCaps(); renderCaps();
  }
  function saveCaps() { if (state.seqKey) save('caps:' + state.seqKey, state.caps); }
  function displayText(text, enc) { return enc === 'fm' ? FM.fromUnicode(text) : text; }

  /** Hook lines (one per line, *accent*, **huge**) and look, under a caption. */
  function hookEditor(c, i) {
    var box = document.createElement('div');
    box.className = 'hookedit';
    box.innerHTML = '<textarea title="One line per line. *word* = accent colour, **word** = the big word"></textarea><select title="Look"></select>' +
      '<small>⚡ Hook title: one line per line. <b>*word*</b> = accent colour, <b>**word**</b> = the big word. Keep the same words as the caption.</small>';
    var ta = box.querySelector('textarea'), sel = box.querySelector('select'), h = KH.hookOf(c, i, getVal('hookLook'));
    ta.value = (h ? h.lines : KH.autoLines(c.text)).join('\n');
    ta.rows = Math.max(2, ta.value.split('\n').length);
    sel.innerHTML = '<option value="auto">Auto look</option>' + KH.ORDER.map(function (id) { return '<option value="' + id + '">' + KH.LOOKS[id].name + '</option>'; }).join('');
    sel.value = KH.LOOKS[c.hook.look] ? c.hook.look : 'auto';
    ta.oninput = function () { c.hook.lines = ta.value.split('\n').map(function (l) { return l.trim(); }).filter(Boolean); saveCaps(); };
    ta.onchange = function () {
      if (!KH.sameWords(c.hook.lines, c.text)) toast('The hook has different words than the caption, so K-Cap splits the caption itself. Change the words in the caption box above.', 'err');
      drawPreview();
    };
    sel.onchange = function () { c.hook.look = sel.value; saveCaps(); drawPreview(); };
    return box;
  }
  function hookCount() { return state.caps.filter(function (c) { return c.hook; }).length; }

  function renderCaps() {
    var box = $('capTable');
    box.innerHTML = '';
    box.style.setProperty('--hl', getVal('hlColor'));
    $('capCount').textContent = state.caps.length ? '(' + state.caps.length + ')' : '';
    var nh = hookCount();
    $('btnClearHooks').style.display = nh ? '' : 'none';
    $('hookCount').textContent = nh ? '(' + nh + ' marked ⚡)' : '(none marked ⚡ in step 3 yet)';
    if (!state.caps.length) {
      box.innerHTML = '<div class="empty">No captions yet.<br>Go to step 2 and press <b>Transcribe</b>.</div>';
      return;
    }
    var frag = document.createDocumentFragment();
    state.caps.forEach(function (c, i) {
      var row = document.createElement('div');
      row.className = 'cap';
      row.innerHTML = '<div class="times"><input class="s" title="Start"><input class="e" title="End"></div><textarea rows="1"></textarea><button class="hookbtn" title="Make this caption a hook title (big animated text)">⚡</button><button class="del" title="Delete this caption">✕</button><div class="words"></div>';
      if (c.hook) row.classList.add('hook');
      row.querySelector('.hookbtn').classList.toggle('on', !!c.hook);
      row.querySelector('.hookbtn').onclick = function () {
        if (c.hook) delete c.hook; else c.hook = { lines: KH.autoLines(c.text), look: 'auto' };
        saveCaps(); renderCaps();
      };
      if (c.hook) row.appendChild(hookEditor(c, i));
      var s = row.querySelector('.s'), e = row.querySelector('.e'), t = row.querySelector('textarea'), wbox = row.querySelector('.words');
      function chips() {
        wbox.innerHTML = '';
        var n = 0;
        ST.parse(c.text).forEach(function (line) {
          line.forEach(function (tok) {
            var idx = n++, sp = document.createElement('span');
            sp.textContent = tok.text;
            if (tok.hl) sp.className = tok.hl === 2 ? 'hl2' : 'hl';
            sp.title = tok.hl === 2 ? 'Strongest word: click to turn off' : tok.hl ? 'Power word: click again to make it the strongest word' : 'Click to make this a power word';
            sp.onclick = function () { c.text = ST.toggleWord(c.text, idx); t.value = ST.plain(c.text); saveCaps(); chips(); };
            wbox.appendChild(sp);
          });
        });
      }
      s.value = fmtTime(c.start); e.value = fmtTime(c.end); t.value = ST.plain(c.text);
      s.onchange = function () { var v = C.parseTime(s.value); if (isFinite(v)) { c.start = v; saveCaps(); } else s.value = fmtTime(c.start); };
      e.onchange = function () { var v = C.parseTime(e.value); if (isFinite(v)) { c.end = v; saveCaps(); } else e.value = fmtTime(c.end); };
      t.oninput = function () {
        // keep the power words that are still in the edited text
        var marked = {};
        ST.parse(c.text).forEach(function (l) { l.forEach(function (tok) { if (tok.hl) marked[tok.text] = tok.hl; }); });
        c.text = t.value.split(/\s+/).filter(Boolean).map(function (w) { return ST.mark(w, marked[w] || 0); }).join(' ');
        saveCaps(); chips();
      };
      row.querySelector('.del').onclick = function () { state.caps.splice(i, 1); saveCaps(); renderCaps(); };
      chips();
      frag.appendChild(row);
    });
    box.appendChild(frag);
  }

  // ------------------------------------------------------------------ SRT

  function srtText() {
    var enc = getVal('srtEncoding');
    return C.toSRT(state.caps, function (c) { return ST.parse(c.text).map(function (l) { return displayText(l.map(function (t) { return t.text; }).join(' '), enc); }).join('\n'); });
  }
  function saveSrtDialog() {
    if (!state.caps.length) return toast('No captions to save yet.', 'err');
    if (!inCEP) { download('captions.srt', srtText()); return; }
    var r = window.cep.fs.showSaveDialogEx('Save SRT', '', ['srt'], 'captions.srt');
    if (r.err || !r.data) return;
    var p = /\.srt$/i.test(r.data) ? r.data : r.data + '.srt';
    api.writeText(p, srtText(), true);
    toast('Saved ' + api.basename(p), 'ok');
  }
  function download(name, text) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/plain' }));
    a.download = name; a.click();
  }
  function addCaptionTrack() {
    if (!state.caps.length) return toast('No captions yet. Transcribe first.', 'err');
    var p = api ? api.join(api.TMP, 'captions-' + Date.now() + '.srt') : 'captions.srt';
    if (api) api.writeText(p, srtText(), true);
    evalHost('SC_importSRT', { path: p, start: 0 }).then(function () {
      toast('Caption track added. Style it in the Essential Graphics panel.', 'ok');
    }).catch(function (e) { toast(e.message, 'err'); });
  }
  function openSrt() {
    if (!inCEP) return;
    var r = window.cep.fs.showOpenDialogEx(false, false, 'Open SRT', '', ['srt']);
    if (r.err || !r.data || !r.data.length) return;
    var caps = C.parseSRT(api.readText(r.data[0]));
    var all = caps.map(function (c) { return c.text; }).join(' ');
    if (!FM.hasSinhala(all) && /[a-zA-Z]/.test(all) && window.confirm('This SRT has no Sinhala Unicode letters. Is it FM font text? (OK = convert it to Unicode)')) {
      caps.forEach(function (x) { x.text = FM.toUnicode(x.text); });
    }
    state.caps = caps;
    saveCaps(); renderCaps(); markDone();
    toast('Opened ' + caps.length + ' captions.', 'ok');
  }

  // ------------------------------------------------------------------ styles

  var SWATCHES = ['#FFCC2E', '#FF4D4D', '#3DDC84', '#38C6F4', '#FF8A1F', '#FF5FCB', '#FFFFFF', '#F2B92E', '#36B9CF', '#EE8FB4'];
  var SAMPLE = 'මම මේ වැඩේ පටන් ගත්තේ | *අවුරුදු* *දහයකට* කලින්';

  // ---- fonts: the user's choice, else the style's own FM font
  function fonts() {
    var pick = getVal('fontSinhala') || '', f = { latin: getVal('fontLatin') || 'Poppins' };
    ST.ORDER.forEach(function (id) { f[id] = pick || ST.STYLES[id].font; });
    return f;
  }
  var fontState = { scanned: null, added: load('addedFonts', []), want: {} };
  function fontOk(fam) { return ST.fontInstalled(document.createElement('canvas').getContext('2d'), fam); }

  /** Load a font file into the panel (works without installing it). */
  function loadFontFile(f) {
    if (!window.FontFace || !api) return Promise.resolve(false);
    var face = new FontFace(f.family, 'url("' + api.fileUrl(f.path) + '")');
    return face.load().then(function (ff) { document.fonts.add(ff); return true; }, function () { return false; });
  }

  /** K-Cap's own free Unicode Sinhala font (fonts/NotoSansSinhala-Bold.ttf): works with no FM font installed. */
  var BUNDLED = { family: ST.BUNDLED_SI, file: 'fonts/NotoSansSinhala-Bold.ttf' };
  var bundledReady = null;
  function loadBundled() {
    if (bundledReady) return bundledReady;
    if (!window.FontFace) return (bundledReady = Promise.resolve(false));
    var face = new FontFace(BUNDLED.family, 'url("' + new URL(BUNDLED.file, location.href).href + '")', { weight: '100 900' });
    bundledReady = face.load().then(function (ff) { document.fonts.add(ff); return true; }, function () { return false; });
    return bundledReady;
  }
  var UNI_SI = /sinhala|iskoola|abhaya|yaldevi|gemunu|kaputa|bhashitha|malithi|dinamina|nirmala/i;

  function fillFonts(rescan) {
    if (api && (rescan || !fontState.scanned)) {
      try { fontState.scanned = api.listFonts(); } catch (e) { fontState.scanned = []; }
    }
    var all = (fontState.scanned || []).slice();
    fontState.added.forEach(function (a) { if (!all.some(function (x) { return x.family === a.family; })) all.push({ family: a.family, file: a.path, added: true }); });
    var isFM = function (x) { return api ? api.isFMFont(x.family, x.file) : /^(fm|apex)/i.test(x.family); };
    var fm = all.filter(isFM), other = all.filter(function (x) { return !isFM(x); });
    var uni = other.filter(function (x) { return UNI_SI.test(x.family) && x.family !== BUNDLED.family; });
    var sSel = $('fontSinhala'), lSel = $('fontLatin');
    var sWant = fontState.want.fontSinhala !== undefined ? fontState.want.fontSinhala : sSel.value;
    var lWant = fontState.want.fontLatin !== undefined ? fontState.want.fontLatin : lSel.value;
    var hsWant = fontState.want.hookFontSi !== undefined ? fontState.want.hookFontSi : $('hookFontSi').value;
    var hlWant = fontState.want.hookFontLatin !== undefined ? fontState.want.hookFontLatin : $('hookFontLatin').value;
    fontState.want = {};
    var defOk = fontOk('FM Ganganee') && fontOk('FM Sandhyanee');
    sSel.innerHTML = '';
    sSel.add(new Option('Style default: FM Ganganee (P04: FM Sandhyanee)' + (defOk ? '' : ' (not installed)'), ''));
    if (fm.length) {
      var g = document.createElement('optgroup'); g.label = 'FM fonts on this computer (' + fm.length + ')';
      fm.forEach(function (x) { g.appendChild(new Option(x.family + (x.added ? ' (added file)' : ''), x.family)); });
      sSel.appendChild(g);
    } else {
      var none = new Option('No FM fonts found. Use "Add a font file…"', '__none'); none.disabled = true; sSel.add(none);
    }
    var ug = document.createElement('optgroup'); ug.label = 'Unicode Sinhala fonts (no FM needed)';
    ug.appendChild(new Option(BUNDLED.family + ' (comes with K-Cap)', BUNDLED.family));
    uni.forEach(function (x) { ug.appendChild(new Option(x.family + (x.added ? ' (added file)' : ''), x.family)); });
    sSel.appendChild(ug);
    lSel.innerHTML = '';
    lSel.add(new Option('Poppins' + (fontOk('Poppins') ? '' : ' (not installed)'), 'Poppins'));
    other.forEach(function (x) { if (x.family !== 'Poppins' && !/^\.|LastResort/.test(x.family)) lSel.add(new Option(x.family + (x.added ? ' (added file)' : ''), x.family)); });
    // keep the choice; if nothing was chosen and the default FM font is missing, use the first FM font found
    if (sWant && Array.prototype.some.call(sSel.options, function (o) { return o.value === sWant; })) sSel.value = sWant;
    else sSel.value = defOk ? '' : fm.length ? fm[0].family : BUNDLED.family;
    lSel.value = Array.prototype.some.call(lSel.options, function (o) { return o.value === lWant; }) ? lWant : 'Poppins';
    // hook titles: the same lists, starting with "Same as the captions"
    [['hookFontSi', sSel, hsWant], ['hookFontLatin', lSel, hlWant]].forEach(function (h) {
      var sel = $(h[0]);
      sel.innerHTML = '';
      sel.add(new Option('Same as the captions', ''));
      Array.prototype.forEach.call(h[1].children, function (node) {
        if (node.tagName === 'OPTGROUP') sel.appendChild(node.cloneNode(true));
        else if (node.value && node.value !== '__none') sel.add(new Option(node.textContent, node.value));
      });
      sel.value = h[2] && Array.prototype.some.call(sel.options, function (o) { return o.value === h[2]; }) ? h[2] : '';
    });
    fillPromoFonts(other, fm);
    fillHookPairs(all);
    syncPickers();
  }

  function addFontFile() {
    if (!inCEP || !api) { toast('Adding fonts only works inside Premiere.', 'err'); return; }
    var r = window.cep.fs.showOpenDialogEx(true, false, 'Choose font files (.ttf, .otf)', '', ['ttf', 'otf', 'ttc', 'TTF', 'OTF']);
    if (r.err || !r.data || !r.data.length) return;
    addFonts(r.data);
  }
  function addFonts(files) {
    var jobs = files.map(function (file) {
      var fam;
      try { fam = api.fontFamilies(file)[0]; } catch (e) { fam = null; }
      if (!fam) return Promise.resolve({ file: file, ok: false });
      var f = { family: fam, path: file };
      return loadFontFile(f).then(function (ok) {
        if (ok) {
          fontState.added = fontState.added.filter(function (a) { return a.family !== fam; }).concat([f]);
          save('addedFonts', fontState.added);
        }
        return { file: file, family: fam, ok: ok, fm: api.isFMFont(fam, file) };
      });
    });
    return Promise.all(jobs).then(function (res) {
      var good = res.filter(function (x) { return x.ok; }), bad = res.length - good.length;
      fillFonts(false);
      var fmNew = good.filter(function (x) { return x.fm; })[0], enNew = good.filter(function (x) { return !x.fm; })[0];
      if (fmNew) setVal('fontSinhala', fmNew.family);
      if (enNew) setVal('fontLatin', enNew.family);
      persistUI(); drawPreview();
      var said = [];
      if (fmNew) said.push(fmNew.family + ' is now the Sinhala font');
      if (enNew) said.push(enNew.family + ' is now the English font');
      if (good.length) toast('Added. ' + said.join('. ') + '.', 'ok');
      if (bad) toast(bad + ' file(s) could not be read as a font.', 'err');
      return res;
    });
  }
  window.__addFonts = addFonts; // used by the test harness

  function renderStyleCards() {
    var box = $('styleCards');
    if (!box.children.length) {
      ST.ORDER.forEach(function (id) {
        var st = ST.STYLES[id], b = document.createElement('button');
        b.setAttribute('data-v', id);
        b.innerHTML = '<span class="code"></span><span><b></b><small></small></span>';
        b.querySelector('.code').textContent = id;
        b.querySelector('b').textContent = st.name;
        b.querySelector('small').textContent = st.use;
        b.onclick = function () {
          var group = function (x) { return x === 'P04' || x === 'P10' || x === 'P11' ? x : x === 'P12' || x === 'P13' ? 'four' : 'normal'; };
          var before = group(getVal('captionStyle'));
          switchColours(getVal('captionStyle'), id);
          setVal('captionStyle', id); persistUI(); renderStyleCards();
          if (before !== group(id)) resplit(); // P04 and P10 need shorter captions
          drawPreview();
        };
        box.appendChild(b);
      });
      makeSwatches('swatches', 'hlColor');
      makeSwatches('spokenSwatches', 'spokenColor');
    }
    Array.prototype.forEach.call(box.children, function (b) { b.classList.toggle('on', b.getAttribute('data-v') === getVal('captionStyle')); });
    syncSwatches('swatches', 'hlColor'); syncSwatches('spokenSwatches', 'spokenColor');
    var stl = ST.STYLES[getVal('captionStyle')], karaoke = !!stl.karaoke, spoken = karaoke || !!getVal('spokenWord');
    var L = colourLabels(stl, karaoke, spoken);
    $('powerBlock').style.display = L.a ? '' : 'none';
    $('powerLabel').textContent = L.a || '';
    $('spokenRow').style.display = karaoke || stl.special ? 'none' : '';
    $('spokenBlock').style.display = L.b ? '' : 'none';
    $('spokenLabel').textContent = L.b || '';
    $('powerHint').textContent = L.hint;
    $('strongRow').style.display = stl.highlight && !stl.special && !karaoke ? '' : 'none';
  }
  function colourLabels(stl, karaoke, spoken) {
    if (stl.special === 'stack') return { a: 'Big line colour', b: 'Big line colour (every other two captions)',
      hint: 'Your power words become the big line (step 3). Words appear as they are spoken.' };
    if (stl.special === 'spot') return { a: 'Light colour', b: null, hint: 'The word being spoken stands in this light; the rest stay dim. Power words are not used.' };
    if (stl.special === 'marker') return { a: 'Marker colour, line 1', b: 'Marker colour, line 2', hint: 'Each word gets a marker as it is spoken. Power words are not used.' };
    if (karaoke) return { a: null, b: 'Word pill (moves to each word as it is spoken)', hint: 'P05 does not use power words.' };
    return { a: 'Power words', b: spoken ? 'Word being spoken' : null,
      hint: 'Choose power words in step 3 by clicking a word.' + (spoken ? ' When a power word is being spoken, it shows the spoken-word colour.' : '') };
  }
  // P11, P12 and P13 keep their own two colours; the other styles share theirs
  var STYLE_COLOURS = { P11: ['#F2B92E', '#36B9CF'], P12: ['#FFB347', '#FFB347'], P13: ['#F5DC4C', '#EE8FB4'] };
  function colourGroup(id) { return STYLE_COLOURS[id] ? id : 'std'; }
  function switchColours(from, to) {
    if (colourGroup(from) === colourGroup(to)) return;
    var saved = load('styleColours', {});
    saved[colourGroup(from)] = [getVal('hlColor'), getVal('spokenColor')];
    save('styleColours', saved);
    var next = saved[colourGroup(to)] || STYLE_COLOURS[to] || ['#FFCC2E', '#3DDC84'];
    setVal('hlColor', next[0]); setVal('spokenColor', next[1]);
  }
  function makeSwatches(boxId, field) {
    var sw = $(boxId);
    SWATCHES.forEach(function (col) {
      var b = document.createElement('button');
      b.style.background = col; b.title = col; b.setAttribute('data-v', col);
      b.onclick = function () { setColor(field, col); };
      sw.appendChild(b);
    });
    var pick = document.createElement('input');
    pick.type = 'color'; pick.className = 'picker'; pick.title = 'Any colour';
    pick.oninput = function () { setColor(field, pick.value.toUpperCase()); };
    sw.appendChild(pick);
  }
  function syncSwatches(boxId, field) {
    var col = getVal(field) || '';
    Array.prototype.forEach.call($(boxId).querySelectorAll('button'), function (b) { b.classList.toggle('on', b.getAttribute('data-v').toUpperCase() === col.toUpperCase()); });
    $(boxId).querySelector('.picker').value = col.length === 7 ? col.toLowerCase() : '#ffffff';
  }
  function setColor(field, col) {
    if (field === 'promoColor') { setVal(field, col); promoChanged(); return; }
    setVal(field, col); persistUI(); renderStyleCards(); if (field === 'latinColor') syncSwatches('latinSwatches', 'latinColor'); renderCaps(); drawPreview(); }

  // ---- position, size, spacing, speed
  var PRESET_Y = { top: 0.2, center: 0.5, bottom: 0.75 };
  function chosenPosY() { // null = the style's own position
    var p = getVal('posPreset');
    return p === 'auto' ? null : PRESET_Y[p] !== undefined ? PRESET_Y[p] : num('posY', 72) / 100;
  }
  function speed() { return num('animSpeed', 100) / 100; }
  function renderOpts(w, h, active, tilt, index) {
    return { width: w, height: h, hlColor: getVal('hlColor'), spokenColor: getVal('spokenColor'), fonts: fonts(), toFM: FM.fromUnicode, active: active, tilt: tilt || 0, index: index || 0,
      posY: chosenPosY(), scale: num('capScale', 100) / 100, lineSpacing: num('lineSpacing', 100) / 100, strongBig: !!getVal('strongBig'),
      latinItalic: !!getVal('latinAccent'), latinColor: getVal('latinAccent') ? getVal('latinColor') : null, altPos: !!getVal('altPos') };
  }
  /** Drawing options of the hook titles (index: the caption number, for the random theme). */
  function hookOpts(index) {
    var th = KH.theme(getVal('hookTheme'), index), f = fonts(), y = num('hookY', 0);
    return { pair: getVal('hookPair') || 'auto', pairs: fontState.pairs || null, fontSi: getVal('hookFontSi') || f[getVal('captionStyle')], fontLatin: getVal('hookFontLatin') || f.latin, italicLatin: !!getVal('hookItalic'), toFM: FM.fromUnicode, accent: th.accent, accent2: th.accent2, red: th.red, text: th.text,
      side: getVal('hookSide'), posY: y > 0 ? y / 100 : null, scale: num('hookScale', 100) / 100, lineSpacing: num('lineSpacing', 100) / 100, speed: speed() };
  }
  // ---- hook font pairings (apex / FM display font on the big line, bold FM font on the others)
  function fillHookPairs(all) {
    var fams = all.map(function (x) { return x.family; });
    var has = function (n) { return fams.indexOf(n) >= 0 || fontOk(n); };
    fontState.pairs = KH.resolvePairs(has, fams);
    var el = $('hookPair'), keep = el.value || (load('ui', {}).hookPair) || 'auto';
    el.innerHTML = '';
    el.add(new Option('Auto: a matching pair for each look', 'auto'));
    KH.PAIRS.forEach(function (P) {
      var miss = fontState.pairs[P.id].missing.length;
      el.add(new Option(P.name + ': ' + P.desc + (miss ? '  (' + miss + ' font' + (miss > 1 ? 's' : '') + ' missing)' : ''), P.id));
    });
    el.add(new Option('Off: use the two fonts below', 'off'));
    setVal('hookPair', keep); hookPairHint();
  }
  function hookPairHint() {
    var id = getVal('hookPair') || 'auto', h = $('hookPairHint'), P = fontState.pairs;
    if (!P) return;
    var name = function (f) { return String(f || '').replace(/^apex-a\.pura-0?/i, 'apex '); };
    if (id === 'off') { h.textContent = 'Hooks use the two fonts below.'; return; }
    if (id === 'auto') {
      var miss = []; KH.PAIRS.forEach(function (p) { P[p.id].missing.forEach(function (m) { if (miss.indexOf(m) < 0) miss.push(m); }); });
      h.textContent = 'Each look gets one of its matching pairs (Stack: Script, Heavy or Brush · Tag: Marker or Italic · Banner: Casual or Bold · Label: Festive or Slab · Steps: Bold or Soft · Big number: Poster or Heavy).' +
        (miss.length ? ' Not installed: ' + miss.map(name).join(', ') + '. Hooks then use the next font on the list.' : '');
      return;
    }
    var r = P[id];
    h.textContent = 'Big line: ' + name(r.si || 'your hook font') + ' · other lines: ' + name(r.si2 || 'your hook font') + '.' + (r.missing.length ? ' Not installed: ' + r.missing.map(name).join(', ') + '.' : '');
  }

  function hooksOn() { return !!getVal('hookOn'); }
  function syncLayoutLabels(center) {
    var p = getVal('posPreset');
    var y = chosenPosY(); if (y === null) y = center;
    if (y !== null && y !== undefined) setVal('posY', String(Math.round(y * 100)));
    $('posYVal').textContent = (p === 'auto' ? 'style default · ' : '') + $('posY').value + '%';
    $('capScaleVal').textContent = $('capScale').value + '%';
    $('lineSpacingVal').textContent = $('lineSpacing').value + '%';
    $('animSpeedVal').textContent = $('animSpeed').value + '%';
    $('hookScaleVal').textContent = $('hookScale').value + '%';
    $('hookYVal').textContent = +$('hookY').value ? $('hookY').value + '%' : 'auto';
  }

  // ---- guides (preview only)
  // rough areas each app covers on a 9:16 video: [x1, y1, x2, y2] as 0-1 of the frame
  var PLATFORM_ZONES = {
    tiktok: { name: 'TikTok', zones: [[0, 0, 1, 0.09, 'top bar'], [0.85, 0.42, 1, 0.86, 'buttons'], [0, 0.8, 0.82, 0.95, 'name & description'], [0, 0.95, 1, 1, '']] },
    reels: { name: 'Reels', zones: [[0, 0, 1, 0.08, 'top bar'], [0.86, 0.55, 1, 0.9, 'buttons'], [0, 0.83, 0.84, 0.95, 'name & description'], [0, 0.95, 1, 1, '']] },
    shorts: { name: 'Shorts', zones: [[0, 0, 1, 0.08, 'top bar'], [0.85, 0.48, 1, 0.88, 'buttons'], [0, 0.81, 0.84, 0.94, 'name & description'], [0, 0.94, 1, 1, '']] }
  };
  /** Box around the drawn caption (0-1 of the frame), from the canvas pixels. */
  function captionBox(ctx, w, h) {
    var d = ctx.getImageData(0, 0, w, h).data, x1 = w, y1 = h, x2 = -1, y2 = -1, step = 2;
    for (var y = 0; y < h; y += step) for (var x = 0; x < w; x += step) {
      if (d[(y * w + x) * 4 + 3] > 60) { if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y; }
    }
    return x2 < 0 ? null : [x1 / w, y1 / h, x2 / w, y2 / h];
  }
  function drawGuides(ctx, w, h, box) {
    var warn = [];
    if (!getVal('showGuides')) return warn;
    ctx.save();
    var vertical = h > w * 1.3, plat = PLATFORM_ZONES[getVal('platform')];
    if (plat && vertical) {
      plat.zones.forEach(function (z) {
        ctx.fillStyle = 'rgba(255,70,70,0.18)'; ctx.fillRect(z[0] * w, z[1] * h, (z[2] - z[0]) * w, (z[3] - z[1]) * h);
        if (z[4]) { ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = '600 ' + Math.round(w * 0.028) + 'px sans-serif'; ctx.fillText(z[4], z[0] * w + 6, z[1] * h + w * 0.04); }
        if (box && z[4] && box[0] < z[2] && box[2] > z[0] && box[1] < z[3] && box[3] > z[1]) warn.push(plat.name + ' ' + z[4]);
      });
    }
    // safe frame (from the style spec: x 70-1010, y 300-1530 on 1080x1920)
    var sx = vertical ? 70 / 1080 : 0.05, sy = vertical ? 300 / 1920 : 0.06, ex = vertical ? 1010 / 1080 : 0.95, ey = vertical ? 1530 / 1920 : 0.94;
    ctx.setLineDash([6, 5]); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(120,200,255,0.85)';
    ctx.strokeRect(sx * w, sy * h, (ex - sx) * w, (ey - sy) * h);
    ctx.restore();
    if (box && (box[0] < sx || box[2] > ex || box[1] < sy || box[3] > ey)) warn.outside = true;
    if (plat && !vertical) warn.notVertical = plat.name;
    return warn;
  }

  var HOOK_SAMPLE = 'මේ විදියට **Hook** *Animations* එක්කම';
  function drawPreview() {
    var cv = $('previewCanvas'), seq = state.seq;
    var w = seq ? seq.width : 1080, h = seq ? seq.height : 1920;
    var scale = 540 / w; // draw at half size: sharp enough for the panel and fast
    cv.width = Math.round(w * scale); cv.height = Math.round(h * scale);
    var ctx = cv.getContext('2d');
    var cap = state.caps.filter(function (c) { return /\*/.test(c.text); })[0] || state.caps[0];
    var text = cap ? cap.text : SAMPLE;
    var style = getVal('captionStyle');
    var sty = ST.STYLES[style], showSpoken = sty.karaoke || getVal('spokenWord');
    // P11 shows the finished stack; P12/P13 show the 2nd word being spoken
    var act = sty.special === 'stack' ? -1 : sty.special || showSpoken ? 1 : -1;
    var L = ST.render(ctx, text, style, renderOpts(cv.width, cv.height, act, ST.tilt(style, 0), 0));
    syncLayoutLabels(L.center);
    if (hooksOn() && getVal('hookPreview')) {
      // a hook as it looks once all its lines are in (the normal caption is hidden then)
      var hi = -1;
      state.caps.some(function (c, k) { if (c.hook) { hi = k; return true; } return false; });
      var hc = hi >= 0 ? state.caps[hi] : { start: 0, end: 3, text: HOOK_SAMPLE, hook: { look: 'auto' } };
      var hk = KH.hookOf(hc, Math.max(0, hi), getVal('hookLook')), T = KH.timeline(hc, hk, speed());
      L = KH.draw(ctx, cv.width, cv.height, Math.max(0, T.out - 0.05), hc, hk, hookOpts(Math.max(0, hi)));
      L.words = [].concat.apply([], L.lines.map(function (l) { return l.toks.map(function (t) { return { sinhala: t.si }; }); }));
      var ho = hookOpts(Math.max(0, hi)); L.fontSi = ho.fontSi; L.fontLatin = ho.fontLatin;
    }
    var g = drawGuides(ctx, cv.width, cv.height, getVal('showGuides') ? captionBox(ctx, cv.width, cv.height) : null), msg = [];
    if (g.length) msg.push('⚠ The caption is under the ' + g.join(', ') + ' area. Move it or make it smaller.');
    if (g.outside) msg.push('⚠ The caption goes outside the safe area (dashed line).');
    if (g.notVertical) msg.push('The ' + g.notVertical + ' overlay only shows on vertical (9:16) sequences.');
    $('guideWarn').style.display = msg.length ? '' : 'none';
    $('guideWarn').textContent = msg.join(' ');
    // font check
    var missing = [];
    var f = fonts(), need = [];
    if (L.words.some(function (t) { return t.sinhala; })) need.push(L.fontSi || f[style]);
    if (L.words.some(function (t) { return !t.sinhala; })) need.push(L.fontLatin || f.latin);
    need.forEach(function (fam) { if (!ST.fontInstalled(ctx, fam)) missing.push(fam); });
    $('latinHint').style.display = L.words.some(function (t) { return !t.sinhala; }) ? 'none' : '';
    var warn = $('fontWarn');
    warn.style.display = missing.length ? '' : 'none';
    warn.textContent = missing.length ? '⚠ Not on this computer: ' + missing.join(', ') + '. Pick another font in Fonts above, or press "Add a font file…".' : '';
  }

  // ------------------------------------------------------------------ add to timeline

  function insertCaptions() {
    $('log2').innerHTML = '';
    if (!state.caps.length) { toast('No captions yet. Go to step 2 and press Transcribe.', 'err'); return; }
    if (!api) { toast('The panel cannot write files (Node.js is off). Reinstall the panel.', 'err'); return; }
    var seq = state.seq;
    if (!seq) { toast('Open a sequence first.', 'err'); return; }
    var style = getVal('captionStyle');
    var caps = state.caps.slice();
    var start = caps[0].start, end = caps[caps.length - 1].end;
    var stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    var safeSeq = seq.name.replace(/[^\w\u0D80-\u0DFF -]+/g, '_').slice(0, 40);
    var dir = api.ensureDir(api.join(api.home, 'Documents', 'K-Cap Renders', safeSeq + ' ' + style + ' ' + stamp));
    busy('btnInsert', true, 'Adding captions…');
    progress(2, 0.02, 'Drawing the captions…');

    // 1. draw every caption image
    var cv = document.createElement('canvas');
    cv.width = seq.width; cv.height = seq.height;
    var ctx = cv.getContext('2d');
    var items = [], n = 0;
    var work = [];
    var pop = ST.popKeys(style, { posY: chosenPosY(), speed: speed() });
    var spoken = !!getVal('spokenWord');
    // a caption that is a hook title is not drawn as a caption: its hook is a short animated clip instead
    var hooks = [];
    caps.forEach(function (c, ci) {
      var hk = hooksOn() && KH.hookOf(c, ci, getVal('hookLook'));
      if (hk) { hooks.push({ cap: c, hook: hk, index: ci }); return; }
      ST.frames(c, style, { spoken: spoken, speed: speed() }).forEach(function (f) { work.push({ cap: c, f: f, tilt: ST.tilt(style, ci), index: ci }); });
    });
    var fd = seq.frameDuration || 1 / 30;
    function drawHooks() {
      // every hook: numbered PNG frames in its own folder, placed as one image-sequence clip
      return hooks.reduce(function (p, h, k) {
        return p.then(function () {
          var hdir = api.ensureDir(api.join(dir, 'hook-' + ('00' + (k + 1)).slice(-3)));
          var n = Math.max(1, Math.round((h.cap.end - h.cap.start) / fd)), o = hookOpts(h.index);
          h.first = api.join(hdir, 'hook_00000.png');
          function some(i) {
            return new Promise(function (resolve) {
              var stop = Math.min(n, i + 6);
              for (; i < stop; i++) {
                KH.draw(ctx, cv.width, cv.height, i * fd, h.cap, h.hook, o);
                api.writeBase64(api.join(hdir, 'hook_' + ('00000' + i).slice(-5) + '.png'), cv.toDataURL('image/png').split(',')[1]);
              }
              progress(2, 0.3 + 0.2 * (k + i / n) / hooks.length, 'Drawing hook title ' + (k + 1) + ' of ' + hooks.length + '…');
              setTimeout(function () { resolve(i); }, 0);
            });
          }
          function all(i) { return i >= n ? Promise.resolve() : some(i).then(all); }
          return all(0);
        });
      }, Promise.resolve());
    }
    var lanes = ST.STYLES[style].crossfade ? 2 : 1;
    function drawSome(i) {
      return new Promise(function (resolve) {
        var stop = Math.min(work.length, i + 10);
        for (; i < stop; i++) {
          var w = work[i];
          ST.render(ctx, w.cap.text, style, renderOpts(cv.width, cv.height, w.f.active, w.tilt, w.index));
          var file = api.join(dir, 'cap-' + ('0000' + (++n)).slice(-4) + '.png');
          api.writeBase64(file, cv.toDataURL('image/png').split(',')[1]);
          items.push({ path: file, start: w.f.start, end: w.f.end, lane: w.f.lane || 0, opacity: ST.fadeKeys(w.f.end - w.f.start, w.f.fadeIn, w.f.fadeOut, w.f.xIn, speed()),
            scale: pop && w.f.first ? pop.scale : null, anchor: pop && w.f.first ? pop.anchor : null }); // P10 pops once per caption, not per word
        }
        progress(2, 0.05 + (hooks.length ? 0.25 : 0.45) * i / work.length, 'Drawing captions… ' + i + ' of ' + work.length);
        setTimeout(function () { resolve(i); }, 0);
      });
    }
    function drawAll(i) { return i >= work.length ? Promise.resolve() : drawSome(i).then(drawAll); }

    drawAll(0).then(drawHooks).then(function () {
      return evalHost('SC_pickTrack', { track: parseInt(getVal('dstTrack'), 10), start: start, end: end, lanes: lanes });
    }).then(function (d) {
      var track = d.track;
      if (!d.free && !getVal('replaceExisting')) throw new Error('Video ' + (track + 1) + (lanes > 1 ? ' or Video ' + (track + 2) : '') + ' already has clips there. Tick "Remove old captions" under Advanced, or pick another track.');
      var BATCH = 12, done = 0, errors = [], batches = [];
      for (var i = 0; i < items.length; i += BATCH) batches.push(items.slice(i, i + BATCH));
      return batches.reduce(function (p, batch, k) {
        return p.then(function () {
          progress(2, 0.5 + 0.5 * k / batches.length, 'Placing on Video ' + (track + 1) + '… ' + Math.min(items.length, (k + 1) * BATCH) + ' of ' + items.length);
          return evalHost('SC_placeImages', {
            track: track, lanes: lanes, bin: safeSeq + ' ' + style + ' ' + stamp, items: batch,
            clearRange: k === 0 && getVal('replaceExisting') ? { start: start, end: end } : null
          }).then(function (r) { done += r.placed; errors = errors.concat(r.errors); });
        });
      }, Promise.resolve()).then(function () {
        // the hooks go on the first caption track, where their captions would have been
        return hooks.reduce(function (p, h, k) {
          return p.then(function () {
            progress(2, 0.95, 'Placing hook title ' + (k + 1) + ' of ' + hooks.length + '…');
            return evalHost('SC_placeSequence', { track: track, first: h.first, start: h.cap.start, dur: h.cap.end - h.cap.start, bin: safeSeq + ' ' + style + ' ' + stamp + ' hook ' + (k + 1),
              clear: !items.length && k === 0 && !!getVal('replaceExisting') ? true : false })
              .then(function (r) { if (r.warning && k === 0) errors.push(r.warning); }, function (e) { errors.push('Hook ' + (k + 1) + ': ' + e.message); });
          });
        }, Promise.resolve());
      }).then(function () {
        var nc = caps.length - hooks.length;
        progress(2, 1, '✓ Added ' + nc + ' captions (' + style + ')' + (hooks.length ? ' and ' + hooks.length + ' hook title' + (hooks.length === 1 ? '' : 's') : '') + ' on Video ' + (track + 1) + (lanes > 1 ? ' and ' + (track + 2) : '') + '. Play the timeline to see them.', errors.length ? '' : 'ok');
        errors.slice(0, 10).forEach(function (e) { log2(e, 'err'); });
        log2('Images saved in ' + dir);
        return refreshSequence().then(function () { setVal('dstTrack', String(track)); persistUI(); });
      });
    }).catch(function (e) { progress(2, null, '✕ ' + e.message, 'err'); })
      .then(function () { busy('btnInsert', false); });
  }

  // ------------------------------------------------------------------ promo end card (Promo tab)

  var PR = window.KPromo;
  var PROMO_FIELDS = ['promoTemplate', 'promoLogo', 'promoLogoScale', 'promoPosY', 'promoAbove', 'promoBelow', 'promoBadge', 'promoPair', 'promoFont', 'promoFontSi', 'promoFont2', 'promoFontSi2', 'promoTopSize',
    'promoSmallCaps', 'promoShadow', 'promoTextSize', 'promoSpacing', 'promoGap', 'promoColor', 'promoTextAnim', 'promoLogoAnim', 'promoBg', 'promoBgImage',
    'promoSpeed', 'promoDur', 'promoWhere', 'promoReplace'];
  var PROMO_LOOK = PROMO_FIELDS.filter(function (f) { return f !== 'promoWhere' && f !== 'promoReplace'; }); // what a preset keeps
  var PROMO_COLOURS = ['#EDE6D6', '#FFFFFF', '#F2C46B', '#D9B26A', '#FFCC2E', '#E8473F', '#38C6F4', '#3DDC84', '#FF5FCB', '#111111'];
  var promo = { assets: { logo: null, bgImage: null, placeholder: true }, playing: false, t: 3, raf: 0 };

  function promoOpts() {
    return {
      above: getVal('promoAbove').trim(), below: getVal('promoBelow').trim(), badge: getVal('promoBadge').trim(),
      font: getVal('promoFont') || 'Baskerville', fontSi: getVal('promoFontSi') || 'FM Ganganee',
      font2: getVal('promoFont2') || '', fontSi2: getVal('promoFontSi2') || '', sizeAbove: num('promoTopSize', 100) / 100,
      smallCaps: !!getVal('promoSmallCaps'), shadow: !!getVal('promoShadow'),
      textSize: num('promoTextSize', 100) / 100, letterSpacing: num('promoSpacing', 6), gap: num('promoGap', 100) / 100,
      color: getVal('promoColor') || '#EDE6D6', logoScale: num('promoLogoScale', 100) / 100, posY: num('promoPosY', 50) / 100,
      textAnim: getVal('promoTextAnim'), logoAnim: getVal('promoLogoAnim'), bg: getVal('promoBg'),
      speed: num('promoSpeed', 100) / 100, dur: num('promoDur', 40) / 10, toFM: FM.fromUnicode
    };
  }
  function savePromo() { save('promo', readFields(PROMO_FIELDS)); }

  /** Read an image file into an <img> through a data: URL (a file: URL would block saving the canvas). */
  function loadImageFile(file) {
    return new Promise(function (resolve, reject) {
      if (!file || !api) { resolve(null); return; }
      var url;
      try { url = api.readDataUrl(file); } catch (e) { reject(new Error('Could not read ' + file)); return; }
      var im = new Image();
      im.onload = function () { resolve(im); };
      im.onerror = function () { reject(new Error('That file is not an image K-Cap can read. Use PNG or JPG.')); };
      im.src = url;
    });
  }
  function baseName(p) { return String(p || '').split(/[\\/]/).pop(); }
  function setLogo(file) {
    return loadImageFile(file).then(function (im) {
      promo.assets.logo = im;
      setVal('promoLogo', im ? file : '');
      $('promoLogoThumb').src = im ? im.src : '';
      $('promoLogoName').textContent = im ? baseName(file) : 'No logo yet';
      savePromo(); drawPromo();
    }, function (e) { toast(e.message, 'err'); });
  }
  function setBgImage(file) {
    return loadImageFile(file).then(function (im) {
      promo.assets.bgImage = im;
      setVal('promoBgImage', im ? file : '');
      $('promoBgName').textContent = im ? baseName(file) : 'No image yet';
      savePromo(); drawPromo();
    }, function (e) { toast(e.message, 'err'); });
  }
  function pickImage(title, cb) {
    if (!inCEP || !api) { toast('Choosing files only works inside Premiere.', 'err'); return; }
    var r = window.cep.fs.showOpenDialogEx(false, false, title, '', ['png', 'jpg', 'jpeg', 'PNG', 'JPG', 'JPEG']);
    if (!r.err && r.data && r.data.length) cb(r.data[0]);
  }

  function promoSize() {
    var seq = state.seq, w = seq ? seq.width : 1080, h = seq ? seq.height : 1920;
    return { w: w, h: h };
  }
  function drawPromo() {
    var cv = $('promoCanvas'), sz = promoSize(), sc = 540 / Math.max(sz.w, sz.h) * (sz.h > sz.w ? 1 : 1);
    var W = Math.round(sz.w * sc), H = Math.round(sz.h * sc);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    var o = promoOpts(), r = PR.draw(cv.getContext('2d'), W, H, promo.t, o, promo.assets);
    var T = r.T, max = Math.round(T.dur * 100);
    $('promoTime').max = String(max);
    if (!promo.playing) $('promoTime').value = String(Math.round(promo.t * 100));
    $('promoTimeVal').textContent = promo.t.toFixed(1) + ' s';
    // labels
    $('promoLogoScaleVal').textContent = $('promoLogoScale').value + '%';
    $('promoPosYVal').textContent = $('promoPosY').value + '%';
    $('promoTextSizeVal').textContent = $('promoTextSize').value + '%';
    $('promoTopSizeVal').textContent = $('promoTopSize').value + '%';
    $('promoSpacingVal').textContent = $('promoSpacing').value;
    $('promoGapVal').textContent = $('promoGap').value + '%';
    $('promoSpeedVal').textContent = $('promoSpeed').value + '%';
    $('promoDurVal').textContent = (num('promoDur', 40) / 10).toFixed(1) + ' s';
    $('promoBgImageRow').style.display = o.bg === 'image' ? '' : 'none';
    $('promoDurHint').textContent = T.dur > o.dur + 0.01
      ? 'The animation needs ' + T.dur.toFixed(1) + ' s, so the promo will be that long. Raise the speed to make it shorter.'
      : o.bg === 'none' ? 'With "None", your video shows behind the text.' : 'Total length ' + T.dur.toFixed(1) + ' s (the last 0.4 s fades out).';
    syncSwatches('promoSwatches', 'promoColor');
  }
  function promoChanged() { savePromo(); drawPromo(); }
  function playPromo() {
    if (promo.playing) { promo.playing = false; promo.paused = true; cancelAnimationFrame(promo.raf); $('promoPlay').textContent = '▶ Play'; return; }
    var T = PR.timeline(promoOpts()), t0 = performance.now() - (promo.paused && promo.t < T.dur - 0.05 ? promo.t * 1000 : 0);
    promo.paused = false;
    promo.playing = true; $('promoPlay').textContent = '❚❚ Pause';
    (function step(now) {
      if (!promo.playing) return;
      promo.t = (now - t0) / 1000;
      if (promo.t >= T.dur) { promo.t = T.dur; promo.playing = false; $('promoPlay').textContent = '▶ Play'; drawPromo(); promo.t = Math.min(T.settled, T.dur); return; }
      $('promoTime').value = String(Math.round(promo.t * 100));
      drawPromo();
      promo.raf = requestAnimationFrame(step);
    })(t0);
  }
  /** Show the finished card (everything in, before the fade out). */
  function showSettled() { promo.paused = false; if (!promo.playing) { var T = PR.timeline(promoOpts()); promo.t = Math.min(T.settled, T.out); } }

  function applyTemplate(id) {
    var tp = PR.TEMPLATES[id];
    if (tp) { setVal('promoAbove', tp.above); setVal('promoBelow', tp.below); setVal('promoBadge', tp.badge); }
    showSettled(); promoChanged();
  }

  function fillPromoFonts(other, fm) {
    var want = load('promo', {}), f = $('promoFont'), si = $('promoFontSi');
    var keepF = f.value || want.promoFont, keepS = si.value || want.promoFontSi;
    f.innerHTML = ''; si.innerHTML = '';
    var serif = ['Baskerville', 'Didot', 'Copperplate', 'Optima', 'Times New Roman', 'Georgia'];
    var have = {};
    serif.forEach(function (n) { if (fontOk(n)) { f.add(new Option(n, n)); have[n] = 1; } });
    if (!f.options.length) f.add(new Option('Baskerville (not installed)', 'Baskerville'));
    other.forEach(function (x) { if (!have[x.family] && !/^\.|LastResort/.test(x.family)) { f.add(new Option(x.family + (x.added ? ' (added file)' : ''), x.family)); have[x.family] = 1; } });
    var ganOk = fontOk('FM Ganganee');
    si.add(new Option('FM Ganganee' + (ganOk ? '' : ' (not installed)'), 'FM Ganganee'));
    fm.forEach(function (x) { if (x.family !== 'FM Ganganee') si.add(new Option(x.family + (x.added ? ' (added file)' : ''), x.family)); });
    si.add(new Option(BUNDLED.family + ' (comes with K-Cap)', BUNDLED.family));
    promo.fm = fm;
    var want2 = { promoFont2: $('promoFont2').value || want.promoFont2, promoFontSi2: $('promoFontSi2').value || want.promoFontSi2 };
    [['promoFont2', f], ['promoFontSi2', si]].forEach(function (q) {
      var el = $(q[0]); el.innerHTML = ''; el.add(new Option('Same as the top line', ''));
      for (var i = 0; i < q[1].options.length; i++) el.add(new Option(q[1].options[i].text, q[1].options[i].value));
      setVal(q[0], want2[q[0]] || '');
    });
    fillPairs(want.promoPair);
    setVal('promoFont', keepF);
    setVal('promoFontSi', keepS && (keepS !== 'FM Ganganee' || ganOk) ? keepS : ganOk ? 'FM Ganganee' : fm.length ? fm[0].family : BUNDLED.family);
  }

  // ---- font pairings: a display FM font on top, a second font below
  function inMenu(n) {
    return ['promoFont', 'promoFontSi'].some(function (id) {
      return Array.prototype.some.call($(id).options, function (o) { return o.value === n && !/not installed/.test(o.text); });
    });
  }
  function pairOf(id) { return PR.pairing(id, inMenu, (promo.fm || []).map(function (x) { return x.family; })); }
  function fillPairs(keep) {
    var el = $('promoPair'), cur = el.value || keep || 'custom';
    el.innerHTML = ''; el.add(new Option('Custom (choose the fonts below)', 'custom'));
    PR.PAIRS.forEach(function (P) {
      var r = pairOf(P.id), miss = r.missing.length;
      el.add(new Option(P.name + ': ' + P.desc + (miss ? '  (' + miss + ' FM font' + (miss > 1 ? 's' : '') + ' missing)' : ''), P.id));
    });
    setVal('promoPair', cur); pairHint();
  }
  function pairHint() {
    var id = getVal('promoPair'), h = $('promoPairHint');
    if (!id || id === 'custom') { h.textContent = 'A pairing uses a display FM font for the top line and a second font for the line below and the badge.'; return; }
    var P = PR.PAIRS.filter(function (x) { return x.id === id; })[0], r = pairOf(id);
    h.textContent = 'Top line: ' + (r.fontSi || P.si[0][0] + ' (not installed)') + ' · below: ' + (r.fontSi2 || P.si[1][0] + ' (not installed)') + '.' +
      (r.missing.length ? ' Install ' + r.missing.join(' and ') + ' (then press "Look for fonts again" in Style), or pick another font below.' : '');
  }
  function applyPair(id) {
    var r = pairOf(id);
    if (!r) { pairHint(); return; }
    if (r.fontSi) setVal('promoFontSi', r.fontSi);
    setVal('promoFontSi2', r.fontSi2 || '');
    if (r.font) setVal('promoFont', r.font);
    setVal('promoFont2', r.font2 || '');
    setVal('promoTopSize', Math.round(r.sizeAbove * 100));
    setVal('promoSmallCaps', r.smallCaps); setVal('promoSpacing', r.letterSpacing);
    setColor('promoColor', r.color);
    pairHint(); showSettled(); promoChanged();
  }

  function promoPresets() { return load('promoPresets', {}); }
  function fillPresets(sel) {
    var p = promoPresets(), box = $('promoPreset');
    box.innerHTML = '<option value="">Choose a preset…</option>';
    Object.keys(p).sort().forEach(function (n) { box.add(new Option(n, n)); });
    if (sel) box.value = sel;
  }

  function initPromo() {
    makeSwatches('promoSwatches', 'promoColor');
    writeFields(load('promo', {}));
    ['promoTemplate', 'promoTextAnim', 'promoLogoAnim', 'promoBg', 'promoWhere'].forEach(syncSeg);
    fillPresets();
    if (getVal('promoLogo')) setLogo(getVal('promoLogo'));
    if (getVal('promoBgImage')) setBgImage(getVal('promoBgImage'));
    $('promoTemplate').addEventListener('change', function () { applyTemplate(getVal('promoTemplate')); });
    ['promoAbove', 'promoBelow', 'promoBadge'].forEach(function (id) {
      $(id).addEventListener('input', function () { setVal('promoTemplate', 'custom'); syncSeg('promoTemplate'); showSettled(); promoChanged(); });
    });
    ['promoLogoScale', 'promoPosY', 'promoTextSize', 'promoTopSize', 'promoSpacing', 'promoGap'].forEach(function (id) {
      $(id).addEventListener('input', function () { showSettled(); drawPromo(); });
      $(id).addEventListener('change', savePromo);
    });
    ['promoSpeed', 'promoDur'].forEach(function (id) { $(id).addEventListener('input', drawPromo); $(id).addEventListener('change', savePromo); });
    $('promoPair').addEventListener('change', function () { applyPair(getVal('promoPair')); });
    ['promoFont', 'promoFontSi', 'promoFont2', 'promoFontSi2'].forEach(function (id) {
      $(id).addEventListener('change', function () { if (getVal('promoPair') !== 'custom') { setVal('promoPair', 'custom'); pairHint(); } });
    });
    ['promoFont', 'promoFontSi', 'promoFont2', 'promoFontSi2', 'promoSmallCaps', 'promoShadow', 'promoBg', 'promoWhere', 'promoReplace'].forEach(function (id) { $(id).addEventListener('change', function () { showSettled(); promoChanged(); }); });
    ['promoTextAnim', 'promoLogoAnim'].forEach(function (id) { $(id).addEventListener('change', function () { savePromo(); promo.playing = false; promo.t = 0; playPromo(); }); });
    $('promoTime').addEventListener('input', function () { if (promo.playing) playPromo(); promo.paused = true; promo.t = num('promoTime', 0) / 100; drawPromo(); });
    $('promoPlay').onclick = playPromo;
    $('promoLogoBtn').onclick = function () { pickImage('Choose your logo (PNG with transparency)', setLogo); };
    $('promoBgBtn').onclick = function () { pickImage('Choose a background image', setBgImage); };
    $('promoSavePreset').onclick = function () {
      var name = $('promoPresetName').value.trim();
      if (!name) { toast('Type a name for the preset first.', 'err'); return; }
      var p = promoPresets(); p[name] = readFields(PROMO_LOOK); save('promoPresets', p);
      fillPresets(name); $('promoPresetName').value = ''; toast('Saved preset "' + name + '"', 'ok');
    };
    $('promoPreset').addEventListener('change', function () {
      var p = promoPresets()[getVal('promoPreset')];
      if (!p) return;
      writeFields(p); ['promoTemplate', 'promoTextAnim', 'promoLogoAnim', 'promoBg'].forEach(syncSeg);
      Promise.all([setLogo(p.promoLogo), setBgImage(p.promoBgImage)]).then(function () { showSettled(); promoChanged(); });
    });
    $('promoDelPreset').onclick = function () {
      var name = getVal('promoPreset'), p = promoPresets();
      if (!name || !p[name]) return;
      delete p[name]; save('promoPresets', p); fillPresets(); toast('Deleted preset "' + name + '"');
    };
    // drag on the preview to move the logo (and the text with it)
    (function () {
      var cv = $('promoCanvas'), dragging = false;
      function move(e) {
        var r = cv.getBoundingClientRect(), y = Math.max(0.15, Math.min(0.85, (e.clientY - r.top) / r.height));
        setVal('promoPosY', String(Math.round(y * 100))); showSettled(); drawPromo();
      }
      cv.addEventListener('pointerdown', function (e) { dragging = true; try { cv.setPointerCapture(e.pointerId); } catch (er) {} move(e); });
      cv.addEventListener('pointermove', function (e) { if (dragging) move(e); });
      cv.addEventListener('pointerup', function () { if (dragging) { dragging = false; savePromo(); } });
    })();
    $('btnPromo').onclick = insertPromo;
    window.__promoSetLogo = setLogo; // used by the automatic tests
    showSettled();
  }

  function insertPromo() {
    $('log3').innerHTML = '';
    if (!api) { toast('The panel cannot write files (Node.js is off). Reinstall the panel.', 'err'); return; }
    var seq = state.seq;
    if (!seq) { toast('Open a sequence first.', 'err'); return; }
    var o = promoOpts();
    if (!o.above && !o.below && !o.badge && !promo.assets.logo) { toast('Add a logo or some text first.', 'err'); return; }
    var T = PR.timeline(o), fd = seq.frameDuration || 1 / 30, frames = Math.max(1, Math.round(T.dur / fd));
    var stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    var safeSeq = seq.name.replace(/[^\w\u0D80-\u0DFF -]+/g, '_').slice(0, 40);
    var name = 'Promo ' + safeSeq + ' ' + stamp;
    var dir = api.ensureDir(api.join(api.home, 'Documents', 'K-Cap Renders', name));
    var cv = document.createElement('canvas'); cv.width = seq.width; cv.height = seq.height;
    var ctx = cv.getContext('2d'), assets = { logo: promo.assets.logo, bgImage: promo.assets.bgImage, placeholder: false };
    var first = null, where = getVal('promoWhere'), start = 0, end = 0, track;
    if (!assets.logo) log3('No logo chosen: the promo has text only.');
    busy('btnPromo', true, 'Making the promo…');
    progress(3, 0.02, 'Drawing frame 1 of ' + frames + '…');
    function drawSome(i) {
      return new Promise(function (resolve) {
        var stop = Math.min(frames, i + 6);
        for (; i < stop; i++) {
          PR.draw(ctx, cv.width, cv.height, i * fd, o, assets);
          var file = api.join(dir, 'promo_' + ('00000' + i).slice(-5) + '.png');
          api.writeBase64(file, cv.toDataURL('image/png').split(',')[1]);
          if (!first) first = file;
        }
        progress(3, 0.02 + 0.8 * i / frames, 'Drawing frame ' + i + ' of ' + frames + '…');
        setTimeout(function () { resolve(i); }, 0);
      });
    }
    function drawAll(i) { return i >= frames ? Promise.resolve() : drawSome(i).then(drawAll); }
    evalHost('SC_seqTimes').then(function (t) {
      var dur = frames * fd;
      start = where === 'playhead' ? t.playhead : Math.max(0, t.end - dur);
      end = start + dur;
      return drawAll(0);
    }).then(function () {
      progress(3, 0.85, 'Placing the promo…');
      return evalHost('SC_pickTrack', { track: parseInt(getVal('promoTrack'), 10), start: start, end: end, lanes: 1 });
    }).then(function (d) {
      track = d.track;
      if (!d.free && !getVal('promoReplace')) throw new Error('Video ' + (track + 1) + ' already has clips there. Tick "Replace what is already on that track there", or pick another track.');
      return evalHost('SC_placeSequence', { track: track, first: first, start: start, dur: end - start, bin: name, clear: !!getVal('promoReplace') });
    }).then(function (r) {
      var at = function (x) { var m = Math.floor(x / 60), s = x - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1); };
      progress(3, 1, '✓ Added the promo on Video ' + (track + 1) + ' from ' + at(r.start) + ' to ' + at(r.end) + '.', 'ok');
      if (r.warning) log3(r.warning, 'err');
      log3(frames + ' frames saved in ' + dir);
      return refreshSequence();
    }).catch(function (e) { progress(3, null, '✕ ' + e.message, 'err'); })
      .then(function () { busy('btnPromo', false); });
  }

  // ------------------------------------------------------------------ power words

  var POWER_HINTS = {
    facts: 'Names, numbers, dates, places and key nouns.',
    emotion: 'Words with feeling: shock, fear, joy, funny words, strong verbs.',
    story: 'The twist, the reveal, the punchline or the contrast.',
    mix: 'Whatever matters most in each line: a fact, a feeling or the turn of the story.'
  };
  function powerHints() {
    var none = getVal('powerAmount') === 'none', fast = getVal('engine') === 'eleven';
    $('powerKindBlock').style.display = none ? 'none' : '';
    $('powerHint2').textContent = none ? 'No power words. You can still click words in step 3.'
      : fast ? 'Fast (ElevenLabs only) does not use Gemini, so no power words are picked. Press "Pick power words again" in step 3 instead (needs a Gemini key).'
      : POWER_HINTS[getVal('powerKind')] + ' The single strongest word in a line gets ★ and is drawn bigger.';
  }

  /** Put new power-word levels on a caption's words, keeping its words and line breaks. */
  function withLevels(text, levels) {
    var n = 0;
    return ST.parse(text).map(function (l) { return l.map(function (t) { return ST.mark(t.text, levels[n++] || 0); }).join(' '); }).join(' | ');
  }
  var lastPick = null;
  function repickPower() {
    if (!state.caps.length) { toast('No captions yet. Go to step 2 and press Transcribe.', 'err'); return; }
    var before = state.caps.map(function (c) { return c.text; });
    if (getVal('powerAmount') === 'none') {
      state.caps.forEach(function (c) { c.text = withLevels(c.text, []); });
      lastPick = before; saveCaps(); renderCaps(); $('btnUndoPick').style.display = '';
      toast('Power words removed ("Power words" is set to None in step 2).', 'ok'); return;
    }
    if (!api) { toast('The panel cannot reach the internet (Node.js is off). Reinstall the panel.', 'err'); return; }
    if (!getVal('geminiKey')) { toast('This needs a Gemini key. Add it in step 1 Setup.', 'err'); return; }
    var o = { apiKey: getVal('geminiKey'), model: getVal('geminiModel'), powerAmount: getVal('powerAmount'), powerKind: getVal('powerKind'), context: getVal('context') };
    var caps = state.caps, chunks = [], changed = 0, kept = 0;
    for (var i = 0; i < caps.length; i += 120) chunks.push(caps.slice(i, i + 120));
    busy('btnRepick', true, 'Gemini is reading the captions…');
    chunks.reduce(function (p, chunk) {
      return p.then(function () {
        return api.geminiPowerWords(chunk.map(function (c) { return ST.plain(c.text); }), o).then(function (res) {
          res.forEach(function (line, j) {
            if (line === null) { kept++; return; }
            var levels = [].concat.apply([], ST.parse(line)).map(function (t) { return t.hl; });
            var next = withLevels(chunk[j].text, levels);
            if (next !== chunk[j].text) changed++;
            chunk[j].text = next;
          });
        });
      });
    }, Promise.resolve()).then(function () {
      lastPick = before; saveCaps(); renderCaps(); $('btnUndoPick').style.display = '';
      toast('✓ New power words in ' + changed + ' caption' + (changed === 1 ? '' : 's') + (kept ? ' (' + kept + ' kept as they were)' : '') + '.', 'ok');
    }).catch(function (e) { toast(friendlyError(e.message), 'err'); })
      .then(function () { busy('btnRepick', false); });
  }
  function undoPick() {
    if (!lastPick || lastPick.length !== state.caps.length) { $('btnUndoPick').style.display = 'none'; return; }
    state.caps.forEach(function (c, i) { c.text = lastPick[i]; });
    lastPick = null; saveCaps(); renderCaps(); $('btnUndoPick').style.display = 'none';
    toast('Power words put back.');
  }

  // ------------------------------------------------------------------ hook titles

  /** Mark hook titles: Gemini when there is a key, else K-Cap's own rules (first line, numbers, questions, calls to action). */
  function pickHooks() {
    if (!state.caps.length) { toast('No captions yet. Go to step 2 and press Transcribe.', 'err'); return; }
    var caps = state.caps;
    function done(n, how) {
      saveCaps(); renderCaps(); drawPreview();
      toast(n ? '✓ ' + n + ' hook title' + (n === 1 ? '' : 's') + ' marked ⚡ (' + how + '). Change or remove any of them below.' : 'No line looked like a hook. Press ⚡ on a caption to make one.', n ? 'ok' : '');
    }
    function local() {
      var idx = KH.autoPick(caps);
      idx.forEach(function (i) { caps[i].hook = { lines: KH.autoLines(caps[i].text), look: 'auto' }; });
      done(idx.length, 'picked by K-Cap');
    }
    caps.forEach(function (c) { delete c.hook; });
    if (!api || !getVal('geminiKey')) { local(); return; }
    busy('btnPickHooks', true, 'Gemini is choosing hooks…');
    var o = { apiKey: getVal('geminiKey'), model: getVal('geminiModel'), context: getVal('context') };
    api.geminiHooks(caps.map(function (c) { return ST.plain(c.text); }), o).then(function (res) {
      res.forEach(function (h) {
        var c = caps[h.n - 1];
        // keep the caption's own power words where Gemini's lines have none
        c.hook = { lines: h.lines || KH.autoLines(c.text), look: KH.LOOKS[h.look] ? h.look : 'auto' };
      });
      done(res.length, 'picked by Gemini');
    }).catch(function (e) { toast(friendlyError(e.message) + ' K-Cap picked them itself.', 'err'); local(); })
      .then(function () { busy('btnPickHooks', false); });
  }
  function clearHooks() {
    state.caps.forEach(function (c) { delete c.hook; });
    saveCaps(); renderCaps(); drawPreview(); toast('Hook titles removed.');
  }
  /** 🎲: a new colour theme for the hooks, and matching colours for the captions. */
  function rollDice() {
    var id = KH.randomTheme(getVal('hookTheme')), th = KH.THEMES[id];
    setVal('hookTheme', id);
    if (!ST.STYLES[getVal('captionStyle')].special) { setVal('hlColor', th.accent); setVal('spokenColor', th.accent2); }
    setVal('latinColor', th.accent);
    persistUI(); renderStyleCards(); syncSwatches('latinSwatches', 'latinColor'); renderCaps(); drawPreview();
    toast('🎲 ' + th.name + ' colours.');
  }
  function syncHookBlock() {
    $('hookBlock').style.display = hooksOn() ? '' : 'none';
    $('latinBlock').style.display = getVal('latinAccent') ? '' : 'none';
  }

  // ------------------------------------------------------------------ wiring

  function init() {
    [['fontSinhala', 'si'], ['fontLatin', 'en'], ['hookFontSi', 'si'], ['hookFontLatin', 'en'], ['promoFont', 'en'], ['promoFontSi', 'si'], ['promoFont2', 'en'], ['promoFontSi2', 'si']].forEach(function (p) { fontPicker(p[0], p[1]); });
    writeFields(load('settings', {}));
    var ui = load('ui', {});
    writeFields(Object.assign({ captionStyle: 'P01', hlColor: '#FFCC2E', spokenColor: '#3DDC84', spokenWord: true }, ui));
    fontState.want = { fontSinhala: ui.fontSinhala, fontLatin: ui.fontLatin, hookFontSi: ui.hookFontSi, hookFontLatin: ui.hookFontLatin };
    if (api) {
      fontState.added = fontState.added.filter(function (f) { return api.exists(f.path); });
      Promise.all(fontState.added.map(loadFontFile).concat([loadBundled()])).then(function () { if ($('tab-style').classList.contains('active')) { fillFonts(false); drawPreview(); } if ($('tab-promo').classList.contains('active')) { fillFonts(false); drawPromo(); } });
    }
    if (ui.powerAmount === undefined && ui.markPowerWords === false) setVal('powerAmount', 'none'); // settings from 1.3 and older
    if (!ST.STYLES[getVal('captionStyle')]) setVal('captionStyle', 'P01');
    ['srcMode', 'language', 'engine', 'srtEncoding', 'posPreset', 'platform', 'powerAmount', 'powerKind'].forEach(syncSeg);
    powerHints();
    ['powerAmount', 'powerKind', 'engine'].forEach(function (id) { $(id).addEventListener('change', powerHints); });
    $('strongBig').addEventListener('change', drawPreview);
    $('btnRepick').onclick = repickPower;
    $('btnPickHooks').onclick = pickHooks;
    $('btnClearHooks').onclick = clearHooks;
    $('btnDice').onclick = rollDice;
    KH.ORDER.forEach(function (id) { var op = document.createElement('option'); op.value = id; op.textContent = KH.LOOKS[id].name + ' — ' + KH.LOOKS[id].use; $('hookLook').appendChild(op); });
    setVal('hookLook', (ui && ui.hookLook) || 'auto');
    makeSwatches('latinSwatches', 'latinColor'); syncSwatches('latinSwatches', 'latinColor');
    syncSeg('hookSide');
    ['hookOn', 'latinAccent'].forEach(function (id) { $(id).addEventListener('change', function () { syncHookBlock(); drawPreview(); }); });
    $('hookPair').addEventListener('change', hookPairHint);
    ['hookPreview', 'hookSide', 'hookTheme', 'hookLook', 'hookPair', 'altPos', 'hookFontSi', 'hookFontLatin', 'hookItalic'].forEach(function (id) { $(id).addEventListener('change', drawPreview); });
    ['hookScale', 'hookY'].forEach(function (id) { $(id).addEventListener('input', function () { if (!getVal('hookPreview')) setVal('hookPreview', true); drawPreview(); }); $(id).addEventListener('change', persistUI); });
    syncHookBlock();
    $('btnUndoPick').onclick = undoPick;
    renderCaps();
    initPromo();
    $('srcTrackRow').style.display = getVal('srcMode') === 'track' ? '' : 'none';

    UI_FIELDS.forEach(function (id) { $(id).addEventListener('change', persistUI); });
    SETTINGS_FIELDS.forEach(function (id) {
      $(id).addEventListener('change', function () { if ($(id).type !== 'checkbox') setVal(id, getVal(id).trim()); persistSettings(); renderChecklist(); markDone(); });
    });
    $('srcMode').addEventListener('change', function () { $('srcTrackRow').style.display = getVal('srcMode') === 'track' ? '' : 'none'; readClips().catch(function () {}); });
    $('srcTrack').addEventListener('change', function () { save('srcTrack:' + state.seqKey, getVal('srcTrack')); readClips().catch(function (e) { $('clipList').textContent = e.message; }); });
    $('inOutOnly').addEventListener('change', function () { readClips().catch(function () {}); });
    $('engine').addEventListener('change', function () {
      var ek = !!getVal('elevenKey'), gk = !!getVal('geminiKey'), v = getVal('engine');
      if ((v !== 'gemini' && !ek) || (v !== 'eleven' && !gk)) toast('This choice needs ' + (v === 'gemini' ? 'a Gemini' : v === 'eleven' ? 'an ElevenLabs' : 'both an ElevenLabs and a Gemini') + ' key (step 1).', 'err');
    });
    ['maxChars', 'maxDur'].forEach(function (id) { $(id).addEventListener('change', resplit); });
    ['fontSinhala', 'fontLatin'].forEach(function (id) { $(id).addEventListener('change', drawPreview); });
    $('spokenWord').addEventListener('change', function () { renderStyleCards(); drawPreview(); });
    // live preview while dragging the sliders
    ['capScale', 'lineSpacing', 'animSpeed'].forEach(function (id) { $(id).addEventListener('input', function () { drawPreview(); }); $(id).addEventListener('change', persistUI); });
    $('posY').addEventListener('input', function () { setVal('posPreset', 'custom'); syncSeg('posPreset'); drawPreview(); });
    $('posY').addEventListener('change', persistUI);
    ['posPreset', 'showGuides', 'platform'].forEach(function (id) { $(id).addEventListener('change', function () { persistUI(); drawPreview(); }); });
    $('btnResetLayout').onclick = function () {
      setVal('posPreset', 'auto'); syncSeg('posPreset'); setVal('capScale', '100'); setVal('lineSpacing', '100'); setVal('animSpeed', '100');
      persistUI(); drawPreview();
    };
    // drag the caption on the preview
    (function () {
      var cv = $('previewCanvas'), dragging = false;
      function move(e) {
        var r = cv.getBoundingClientRect(), y = Math.max(0.05, Math.min(0.95, (e.clientY - r.top) / r.height));
        setVal('posPreset', 'custom'); syncSeg('posPreset'); setVal('posY', String(Math.round(y * 100))); drawPreview();
      }
      cv.addEventListener('pointerdown', function (e) { dragging = true; try { cv.setPointerCapture(e.pointerId); } catch (er) {} move(e); });
      cv.addEventListener('pointermove', function (e) { if (dragging) move(e); });
      cv.addEventListener('pointerup', function () { if (dragging) { dragging = false; persistUI(); } });
    })();
    $('btnAddFont').onclick = addFontFile;
    $('btnRescanFonts').onclick = function () { fillFonts(true); drawPreview(); toast('Found ' + (fontState.scanned || []).length + ' fonts.', 'ok'); };

    $('btnTranscribe').onclick = transcribe;
    $('btnResplit').onclick = resplit;
    $('btnClear').onclick = function () { if (confirm('Delete all captions in the list?')) { state.caps = []; saveCaps(); renderCaps(); markDone(); } };
    $('btnLoadSrt').onclick = openSrt;
    $('btnSaveSrt').onclick = saveSrtDialog;
    $('btnCaptionTrack').onclick = addCaptionTrack;
    $('btnGoStyle').onclick = function () { showTab('style'); };
    $('btnInsert').onclick = function () { persistUI(); insertCaptions(); };

    // tools
    function convPreview() { $('convPreview').textContent = getVal('convFM'); $('convPreview').style.fontFamily = '"' + getVal('convFont') + '", "' + getVal('convFont').replace(/^FM/, 'FM ') + '"'; }
    $('btnToFM').onclick = function () { setVal('convFM', FM.fromUnicode(getVal('convUni'))); convPreview(); };
    $('btnToUni').onclick = function () { setVal('convUni', FM.toUnicode(getVal('convFM'))); convPreview(); };
    $('convUni').addEventListener('input', function () { setVal('convFM', FM.fromUnicode(getVal('convUni'))); convPreview(); });
    $('convFont').addEventListener('change', convPreview);
    $('btnCopyFM').onclick = function () { $('convFM').select(); document.execCommand('copy'); toast('FM text copied.', 'ok'); };

    // setup
    $('btnTestEleven').onclick = function () { testKey('eleven'); };
    $('btnTestGemini').onclick = function () { testKey('gemini'); };
    $('btnClearCache').onclick = function () { var n = api ? api.clearCache() : 0; toast('Forgot ' + n + ' saved file(s).', 'ok'); };
    $('ffmpegPath').addEventListener('change', function () { state.ffmpeg = undefined; renderChecklist(); });
    document.querySelectorAll('a[data-url]').forEach(function (a) {
      a.onclick = function (e) { e.preventDefault(); if (cs) cs.openURLInDefaultBrowser(a.getAttribute('data-url')); else window.open(a.getAttribute('data-url')); };
    });

    if (cs) {
      cs.addEventListener('com.adobe.csxs.events.ApplicationActivate', refreshSequence);
      try { cs.addEventListener('com.adobe.csxs.events.PProActiveSequenceChanged', refreshSequence); } catch (e) {}
    }
    refreshSequence().then(function () {
      if (getVal('srcMode') === 'track') readClips().catch(function () {});
    });
    updateEngineAvailability();
    markDone();
    // first run: start with the keys
    if (!getVal('elevenKey') && !getVal('geminiKey')) showTab('setup');
  }

  // ------------------------------------------------------------------ mock host (browser preview only)

  var MockHost = {
    call: function (fn, args) {
      var seq = { name: 'Demo sequence', fps: 25, frameDuration: 0.04, width: 1080, height: 1920, inPoint: 0, outPoint: 30, end: 30,
        videoTracks: [{ index: 0, name: 'Video 1', clips: 3 }, { index: 1, name: 'Video 2', clips: 0 }], audioTracks: [{ index: 0, name: 'Audio 1', clips: 3 }, { index: 1, name: 'Audio 2', clips: 0 }] };
      var r = { ok: true };
      if (fn === 'SC_insertMogrts') MockHost.hasCaptions = true;
      if (fn === 'SC_getInfo') r.sequence = seq;
      else if (fn === 'SC_ping') r.appPath = '';
      else if (fn === 'SC_getClips') { r.clips = [{ name: 'interview.mp4', mediaPath: '/demo/interview.mp4', start: 0, end: 12.5, inPoint: 3, outPoint: 15.5, speed: 1 }]; r.skipped = []; }
      else if (fn === 'SC_pickTrack') { r.track = 1; r.free = true; }
      else if (fn === 'SC_findCaptionTrack') r.track = MockHost.hasCaptions ? 1 : -1;
      else if (fn === 'SC_readGraphics') { r.items = [{ index: 0, start: 0, end: 2, text: 'x' }]; }
      else if (fn === 'SC_updateGraphics') { r.updated = args.items.length; r.errors = []; }
      else if (fn === 'SC_insertMogrts') { r.inserted = args.items.length; r.errors = []; }
      else if (fn === 'SC_placeImages') { r.placed = args.items.length; r.errors = []; }
      else if (fn === 'SC_inspectGraphic') r.params = [{ name: 'Text', kind: 'text', value: 'x', font: 'FMAbhaya', fontSize: 80 }, { name: 'Fill Color', kind: 'color', value: '#ffffff' }, { name: 'Stroke Width', kind: 'value', value: 4 }];
      else { r.items = []; r.updated = 0; r.errors = []; }
      return JSON.stringify(r);
    }
  };

  function showStartupError(msg) {
    var bar = document.createElement('div');
    bar.style.cssText = 'background:#6b2a26;color:#fff;padding:8px 12px;font-size:12px';
    bar.textContent = 'Panel error: ' + msg + ' — please send this message to the developer.';
    document.body.insertBefore(bar, document.body.firstChild);
  }
  try {
    init();
    if (apiError) showStartupError('Node.js bridge: ' + apiError.message);
  } catch (e) {
    showStartupError(e.message);
  }
})();
