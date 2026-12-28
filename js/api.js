/*
 * Network + media helpers that run on the panel's Node.js side (CEP --enable-nodejs).
 *  - ElevenLabs Scribe speech-to-text (word timestamps)
 *  - Gemini: File API upload, timed transcription, transcript proofreading, model list
 *  - optional ffmpeg: cut just the used part of a clip to a small mono MP3 first
 */
(function (root, factory) {
  // always set the page global: CEP's Node context also defines `module`
  root.createApi = factory;
  if (typeof module === 'object' && module && module.exports) module.exports = factory;
})(typeof window !== 'undefined' ? window : this, function createApi(nodeRequire) {
  'use strict';
  var https = nodeRequire('https');
  var fs = nodeRequire('fs');
  var path = nodeRequire('path');
  var os = nodeRequire('os');
  var cp = nodeRequire('child_process');
  var crypto = nodeRequire('crypto');
  var URL = nodeRequire('url').URL;

  var TMP = path.join(os.tmpdir(), 'sinhala-captions');
  try { fs.mkdirSync(TMP, { recursive: true }); } catch (e) { /* exists */ }

  // ------------------------------------------------------------------ HTTP

  /**
   * parts: array of Buffer | string | { file: path } sent in order as the body.
   * Resolves { status, headers, body: Buffer }; never rejects on HTTP errors.
   */
  function request(method, url, headers, parts, onProgress) {
    return new Promise(function (resolve, reject) {
      parts = (parts || []).map(function (p) { return typeof p === 'string' ? Buffer.from(p, 'utf8') : p; });
      var total = 0;
      parts.forEach(function (p) { total += Buffer.isBuffer(p) ? p.length : fs.statSync(p.file).size; });
      var u = new URL(url);
      var h = Object.assign({}, headers || {});
      if (parts.length) h['Content-Length'] = total;
      var req = https.request({ method: method, hostname: u.hostname, path: u.pathname + u.search, headers: h }, function (res) {
        var chunks = [];
        res.on('data', function (c) { chunks.push(c); });
        res.on('end', function () { resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }); });
        res.on('error', reject);
      });
      req.on('error', reject);
      var sent = 0;
      function tick(n) { sent += n; if (onProgress && total) onProgress(sent / total); }
      (function next(i) {
        if (i >= parts.length) { req.end(); return; }
        var p = parts[i];
        if (Buffer.isBuffer(p)) { req.write(p); tick(p.length); next(i + 1); return; }
        var rs = fs.createReadStream(p.file);
        rs.on('data', function (c) { tick(c.length); if (!req.write(c)) { rs.pause(); req.once('drain', function () { rs.resume(); }); } });
        rs.on('end', function () { next(i + 1); });
        rs.on('error', function (e) { req.destroy(e); reject(e); });
      })(0);
    });
  }

  function json(res, what) {
    var text = res.body.toString('utf8');
    var data;
    try { data = JSON.parse(text); } catch (e) { data = null; }
    if (res.status < 200 || res.status >= 300) {
      var msg = data && (data.detail && (data.detail.message || data.detail) || data.error && data.error.message) || text.slice(0, 400);
      throw new Error(what + ' failed (HTTP ' + res.status + '): ' + (typeof msg === 'string' ? msg : JSON.stringify(msg)));
    }
    if (data === null) throw new Error(what + ': response was not JSON');
    return data;
  }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  var MIME = {
    '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac',
    '.ogg': 'audio/ogg', '.aif': 'audio/aiff', '.aiff': 'audio/aiff', '.mp4': 'video/mp4', '.m4v': 'video/mp4',
    '.mov': 'video/quicktime', '.avi': 'video/x-msvideo', '.webm': 'video/webm', '.wmv': 'video/x-ms-wmv',
    '.mpg': 'video/mpeg', '.mpeg': 'video/mpeg', '.3gp': 'video/3gpp', '.flv': 'video/x-flv', '.mkv': 'video/x-matroska',
    '.mts': 'video/mp2t', '.m2ts': 'video/mp2t', '.mxf': 'application/mxf'
  };
  function mimeOf(file) { return MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'; }

  // ------------------------------------------------------------------ ElevenLabs

  /** Returns words [{text,start,end}] in seconds of the file, plus the language. */
  function elevenLabsTranscribe(file, o, onProgress) {
    if (!o.apiKey) return Promise.reject(new Error('Add your ElevenLabs API key in Settings.'));
    var boundary = '----SinhalaCaptions' + crypto.randomBytes(8).toString('hex');
    function field(name, value) {
      return '--' + boundary + '\r\nContent-Disposition: form-data; name="' + name + '"\r\n\r\n' + value + '\r\n';
    }
    var head = field('model_id', o.model || 'scribe_v2') +
      (o.language && o.language !== 'auto' ? field('language_code', ({ si: 'sin', en: 'eng', ta: 'tam' })[o.language] || o.language) : '') +
      field('tag_audio_events', 'false') +
      field('timestamps_granularity', 'word') +
      field('diarize', 'false');
    if (/scribe_v2/.test(o.model || 'scribe_v2')) (o.keyterms || []).slice(0, 100).forEach(function (k) { head += field('keyterms', k); });
    head += '--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="' +
      path.basename(file).replace(/"/g, '') + '"\r\nContent-Type: ' + mimeOf(file) + '\r\n\r\n';
    var tail = '\r\n--' + boundary + '--\r\n';
    return request('POST', 'https://api.elevenlabs.io/v1/speech-to-text', {
      'xi-api-key': o.apiKey,
      'Content-Type': 'multipart/form-data; boundary=' + boundary,
      'Accept': 'application/json'
    }, [head, { file: file }, tail], onProgress).then(function (res) {
      var data = json(res, 'ElevenLabs transcription');
      var words = (data.words || []).filter(function (w) { return (w.type || 'word') === 'word'; })
        .map(function (w) { return { text: w.text, start: +w.start, end: +w.end }; });
      return { words: words, language: data.language_code, text: data.text };
    });
  }

  // ------------------------------------------------------------------ Gemini

  var GEMINI = 'https://generativelanguage.googleapis.com';

  function geminiUpload(file, apiKey, onProgress) {
    var size = fs.statSync(file).size;
    var mime = mimeOf(file);
    return request('POST', GEMINI + '/upload/v1beta/files', {
      'x-goog-api-key': apiKey,
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(size),
      'X-Goog-Upload-Header-Content-Type': mime,
      'Content-Type': 'application/json'
    }, [JSON.stringify({ file: { display_name: path.basename(file) } })]).then(function (res) {
      if (res.status >= 300) json(res, 'Gemini upload start');
      var uploadUrl = res.headers['x-goog-upload-url'];
      if (!uploadUrl) throw new Error('Gemini upload: no upload URL returned');
      return request('POST', uploadUrl, {
        'X-Goog-Upload-Offset': '0',
        'X-Goog-Upload-Command': 'upload, finalize'
      }, [{ file: file }], onProgress);
    }).then(function (res) {
      return json(res, 'Gemini upload').file;
    }).then(function waitActive(f) {
      if (!f || f.state === 'ACTIVE') return f;
      if (f.state === 'FAILED') throw new Error('Gemini could not process this file' + (f.error ? ': ' + f.error.message : ''));
      return sleep(2500).then(function () {
        return request('GET', GEMINI + '/v1beta/' + f.name, { 'x-goog-api-key': apiKey });
      }).then(function (res) { return waitActive(json(res, 'Gemini file status')); });
    });
  }

  function geminiGenerate(apiKey, model, parts, schema, temperature) {
    var body = {
      contents: [{ role: 'user', parts: parts }],
      generationConfig: { temperature: temperature == null ? 0 : temperature, responseMimeType: 'application/json', responseSchema: schema }
    };
    return request('POST', GEMINI + '/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
      'x-goog-api-key': apiKey, 'Content-Type': 'application/json'
    }, [JSON.stringify(body)]).then(function (res) {
      var data = json(res, 'Gemini (' + model + ')');
      var cand = data.candidates && data.candidates[0];
      if (!cand || !cand.content) {
        var why = (data.promptFeedback && data.promptFeedback.blockReason) || (cand && cand.finishReason) || 'no output';
        throw new Error('Gemini returned no text (' + why + ')');
      }
      var text = cand.content.parts.filter(function (p) { return p.text && !p.thought; }).map(function (p) { return p.text; }).join('');
      try { return JSON.parse(text); } catch (e) {
        var m = text.match(/\{[\s\S]*\}/);
        if (m) return JSON.parse(m[0]);
        throw new Error('Gemini output was not valid JSON' + (cand.finishReason === 'MAX_TOKENS' ? ' (cut off: the clip is too long, use ffmpeg or shorter clips)' : ''));
      }
    });
  }

  var SEGMENT_SCHEMA = {
    type: 'OBJECT',
    properties: {
      segments: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: { start: { type: 'NUMBER' }, end: { type: 'NUMBER' }, text: { type: 'STRING' } },
          required: ['start', 'end', 'text'],
          propertyOrdering: ['start', 'end', 'text']
        }
      }
    },
    required: ['segments']
  };

  function languageName(code) {
    return { si: 'Sinhala', sin: 'Sinhala', ta: 'Tamil', en: 'English' }[code] || null;
  }

  var POWER_KIND = {
    facts: 'names, numbers, dates, places and key nouns',
    emotion: 'words that carry the feeling: shock, fear, joy, anger, funny words, strong verbs and adjectives',
    story: 'the words the story turns on: the twist, the reveal, the punchline or the contrast',
    mix: 'the words that matter most, whether a fact (name, number, place), a feeling, or the turning point of the story'
  };
  var POWER_AMOUNT = {
    fewer: 'Mark at most 1 word per line, and only in about one line out of three.',
    normal: 'Mark 1 or 2 words per line. Many lines need no mark.',
    more: 'Mark 2 or 3 words in most lines.'
  };
  /** Instruction for marking power words. o.powerAmount: none/fewer/normal/more, o.powerKind: facts/emotion/story/mix. */
  function powerPrompt(o) {
    var amount = o.powerAmount || (o.markPowerWords === false ? 'none' : 'normal');
    if (amount === 'none' || !POWER_AMOUNT[amount]) return '';
    return 'Mark power words: wrap the most important words of each line in *single asterisks*, like *කොළඹ*. Important means ' +
      (POWER_KIND[o.powerKind] || POWER_KIND.facts) + '. ' + POWER_AMOUNT[amount] +
      ' If one word clearly stands out as the strongest in its line, wrap that one in **double asterisks** instead, like **දහයකට**; at most one per line, and most lines have none.' +
      ' Never mark filler words. Mark each word on its own (*a* *b*, not *a b*).';
  }

  function transcriptionPrompt(o) {
    var lang = languageName(o.language);
    var lines = [
      'Transcribe all speech in this recording verbatim.',
      lang === 'Sinhala' || !lang
        ? 'The speech is mainly Sinhala (සිංහල). Write Sinhala speech in correct Sinhala Unicode script with standard spelling. Do not translate and do not romanise (no Singlish).'
        : 'The speech is mainly ' + lang + '. Do not translate.',
      o.englishWords === 'sinhala'
        ? 'Write English words that the speaker says inside Sinhala sentences in Sinhala letters, as they sound.'
        : 'Write English words that the speaker says in English letters.',
      'Split the transcript into short subtitle segments of at most ' + (o.maxChars || 42) + ' characters, breaking at natural pauses.',
      'For every segment give "start" and "end" in seconds from the beginning of the file (decimals, precise to 0.1 s). Segments must be in order and must not overlap.',
      'Leave out music, noises and sound descriptions. If nobody speaks, return an empty list.'
    ];
    if (o.context) lines.push('Context and names/terms that may be spoken (use these spellings): ' + o.context);
    if (powerPrompt(o)) lines.push(powerPrompt(o));
    return lines.join('\n');
  }

  /** Gemini timed transcription -> segments [{start,end,text}] in seconds of the file. */
  function geminiTranscribe(file, o, onProgress) {
    if (!o.apiKey) return Promise.reject(new Error('Add your Gemini API key in Settings.'));
    return geminiUpload(file, o.apiKey, onProgress).then(function (f) {
      return geminiGenerate(o.apiKey, o.model || 'gemini-2.5-flash', [
        { file_data: { mime_type: f.mimeType, file_uri: f.uri } },
        { text: transcriptionPrompt(o) }
      ], SEGMENT_SCHEMA).then(function (out) {
        // free the upload; it would be deleted after 48 h anyway
        request('DELETE', GEMINI + '/v1beta/' + f.name, { 'x-goog-api-key': o.apiKey }).catch(function () {});
        return (out.segments || []).filter(function (s) { return s && s.text && isFinite(s.start) && isFinite(s.end) && s.end > s.start; });
      });
    });
  }

  /** Text-only proofreading of an ASR transcript; keeps the line count. */
  function geminiProofread(lines, o) {
    if (!o.apiKey) return Promise.reject(new Error('Add your Gemini API key in Settings.'));
    var prompt = [
      'These are numbered subtitle lines produced by speech recognition of Sinhala speech.',
      'Fix spelling mistakes and wrongly recognised words so each line is correct Sinhala Unicode, keeping the same meaning and the spoken wording.',
      'Do not translate, do not summarise, do not merge or split lines, do not add punctuation that is not needed.',
      o.englishWords === 'sinhala' ? 'Write English loan words in Sinhala letters.' : 'Keep English words in English letters.',
      o.context ? 'Names/terms that may appear (use these spellings): ' + o.context : '',
      powerPrompt(o) || 'Do not add any markup.',
      'Return exactly ' + lines.length + ' lines in "lines", in the same order.',
      '',
      JSON.stringify(lines.map(function (t, i) { return { n: i + 1, text: t }; }))
    ].join('\n');
    return geminiGenerate(o.apiKey, o.model || 'gemini-2.5-flash', [{ text: prompt }], {
      type: 'OBJECT', properties: { lines: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['lines']
    }).then(function (out) {
      if (!out.lines || out.lines.length !== lines.length) throw new Error('Gemini returned ' + (out.lines ? out.lines.length : 0) + ' lines for ' + lines.length + '; kept the original text.');
      return out.lines;
    });
  }

  /**
   * Pick the power words again for existing lines, without changing any word.
   * Returns the lines with marks; a line whose words came back changed keeps its old marks (null).
   */
  function geminiPowerWords(lines, o) {
    if (!o.apiKey) return Promise.reject(new Error('Add your Gemini key in step 1 Setup.'));
    var bare = lines.map(function (t) { return t.replace(/\*+/g, '').replace(/\s+/g, ' ').trim(); });
    var prompt = [
      'These are numbered subtitle lines of a video (mainly Sinhala).',
      'Do not change, add, remove or reorder any word. Only add power-word marks.',
      powerPrompt(Object.assign({}, o, { powerAmount: o.powerAmount === 'none' ? 'normal' : o.powerAmount })),
      'Judge importance from the whole text, so the marks follow the story from line to line.',
      o.context ? 'Context: ' + o.context : '',
      'Return exactly ' + lines.length + ' lines in "lines", in the same order.',
      '',
      JSON.stringify(bare.map(function (t, i) { return { n: i + 1, text: t }; }))
    ].join('\n');
    return geminiGenerate(o.apiKey, o.model || 'gemini-2.5-flash', [{ text: prompt }], {
      type: 'OBJECT', properties: { lines: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['lines']
    }).then(function (out) {
      if (!out.lines || out.lines.length !== lines.length) throw new Error('Gemini returned ' + (out.lines ? out.lines.length : 0) + ' lines for ' + lines.length + '; nothing was changed.');
      return out.lines.map(function (l, i) {
        var words = String(l).replace(/\*+/g, ' ').replace(/\s+/g, ' ').trim();
        return words === bare[i] ? String(l).trim() : null;
      });
    });
  }

  /**
   * Choose the lines worth a big hook title (the opening hook, prices, numbers, questions, calls to action)
   * and break each into 2-4 short lines. Returns [{ n (1-based), lines: [...], look }]; words are never changed.
   */
  function geminiHooks(lines, o) {
    if (!o.apiKey) return Promise.reject(new Error('Add your Gemini key in step 1 Setup.'));
    var bare = lines.map(function (t) { return t.replace(/\*+/g, '').replace(/\s+/g, ' ').trim(); });
    var max = o.maxHooks || Math.max(1, Math.min(8, Math.round(lines.length / 6)));
    var prompt = [
      'These are numbered subtitle lines of a video (mainly Sinhala).',
      'Pick at most ' + max + ' lines that deserve a big animated "hook title" on screen: the opening hook, a surprising claim,',
      'a price or number, a question to the viewer, a call to action, a key benefit. Spread them out; the first line is often a good one.',
      'For each picked line give "n" (its number) and "lines": the same words broken into 2 to 4 short display lines',
      '(1 to 3 words each, keep phrases together). Do not change, add, remove or reorder any word.',
      'Put **double stars** around the one most important word (it is drawn huge) and *single stars* around one or two accent words.',
      'Choose "look" from: stack (small / accent / huge word / underline), tag (last line on a tag), banner (tilted, middle line on a band),',
      'label (small pill, huge line, small box), steps (one or two words per line, 4-5 lines), price (number first).',
      o.context ? 'Context: ' + o.context : '',
      '',
      JSON.stringify(bare.map(function (t, i) { return { n: i + 1, text: t }; }))
    ].join('\n');
    return geminiGenerate(o.apiKey, o.model || 'gemini-2.5-flash', [{ text: prompt }], {
      type: 'OBJECT', properties: { hooks: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
        n: { type: 'INTEGER' }, lines: { type: 'ARRAY', items: { type: 'STRING' } }, look: { type: 'STRING' } }, required: ['n', 'lines'] } } }, required: ['hooks']
    }).then(function (out) {
      var seen = {};
      return (out.hooks || []).filter(function (h) {
        var i = h.n - 1;
        if (!(i >= 0 && i < lines.length) || seen[i] || !h.lines || !h.lines.length) return false;
        seen[i] = 1;
        // same words in the same order, or the line is split automatically
        var got = h.lines.join(' ').replace(/\*+/g, ' ').replace(/\s+/g, ' ').trim();
        if (got !== bare[i]) h.lines = null;
        return true;
      }).map(function (h) { return { n: h.n, lines: h.lines, look: h.look }; });
    });
  }

  function geminiModels(apiKey) {
    return request('GET', GEMINI + '/v1beta/models?pageSize=200', { 'x-goog-api-key': apiKey }).then(function (res) {
      return (json(res, 'Gemini model list').models || [])
        .filter(function (m) { return (m.supportedGenerationMethods || []).indexOf('generateContent') >= 0; })
        .map(function (m) { return m.name.replace(/^models\//, ''); })
        .filter(function (n) { return /gemini/.test(n) && !/embedding|image|tts|live|audio/.test(n); });
    });
  }

  // ------------------------------------------------------------------ ffmpeg

  function findFfmpeg(userPath) {
    var candidates = [userPath, 'ffmpeg', '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg',
      'C:\\ffmpeg\\bin\\ffmpeg.exe', 'C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe'].filter(Boolean);
    for (var i = 0; i < candidates.length; i++) {
      try {
        var r = cp.spawnSync(candidates[i], ['-version'], { timeout: 5000, windowsHide: true });
        if (r.status === 0) return candidates[i];
      } catch (e) { /* try next */ }
    }
    return null;
  }

  /** Cut [start, start+dur] of the source to a small mono MP3 (speech quality). */
  function extractAudio(ffmpeg, src, start, dur) {
    var st = fs.statSync(src);
    var key = crypto.createHash('sha1').update([src, st.size, st.mtimeMs, start, dur].join('|')).digest('hex').slice(0, 16);
    var out = path.join(TMP, 'clip-' + key + '.mp3');
    if (fs.existsSync(out) && fs.statSync(out).size > 0) return Promise.resolve(out);
    return new Promise(function (resolve, reject) {
      var args = ['-y', '-hide_banner', '-loglevel', 'error', '-ss', String(Math.max(0, start)), '-i', src,
        '-t', String(dur), '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'libmp3lame', '-b:a', '64k', out];
      var p = cp.spawn(ffmpeg, args, { windowsHide: true });
      var err = '';
      p.stderr.on('data', function (d) { err += d; });
      p.on('error', reject);
      p.on('close', function (code) {
        if (code === 0 && fs.existsSync(out)) resolve(out);
        else reject(new Error('ffmpeg could not read ' + path.basename(src) + ': ' + err.slice(-300)));
      });
    });
  }


  // ------------------------------------------------------------------ key tests

  /** Resolves 'ok' or rejects with a readable message. */
  function testElevenKey(key) {
    if (!key) return Promise.reject(new Error('No key entered.'));
    return request('GET', 'https://api.elevenlabs.io/v1/models', { 'xi-api-key': key }).then(function (res) {
      if (res.status === 200) return 'ok';
      var t = res.body.toString('utf8');
      // a key limited to Speech to Text cannot list models, but it is a valid key
      if (/missing_permission|permission/i.test(t)) return 'ok';
      if (res.status === 401) throw new Error('This key was not accepted. Copy it again from ElevenLabs.');
      throw new Error('ElevenLabs answered HTTP ' + res.status + ': ' + t.slice(0, 150));
    });
  }
  function testGeminiKey(key) {
    if (!key) return Promise.reject(new Error('No key entered.'));
    return geminiModels(key).then(function (list) { return list; }, function (e) {
      if (/HTTP 400|API key not valid|HTTP 403/.test(e.message)) throw new Error('This key was not accepted. Copy it again from Google AI Studio.');
      throw e;
    });
  }

  // ------------------------------------------------------------------ templates

  var SKIP_DIR = /\.(framework|bundle|lproj|plugin|app)$|^(Frameworks|Plug-ins|PlugIns|Dictionaries|node_modules|Lumetri|Required|CEP|Media Core|Optional|Presets|Settings|Support Files|Help|Legal)$/i;

  /** Find .mogrt files under the given folders (bounded walk). */
  function findMogrts(dirs, maxDepth) {
    var found = [], seen = {}, budget = 20000;
    function walk(dir, depth, group) {
      if (budget <= 0 || depth > maxDepth) return;
      var entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
      entries.forEach(function (en) {
        if (--budget <= 0) return;
        var full = path.join(dir, en.name);
        if (en.isDirectory()) { if (!SKIP_DIR.test(en.name) && en.name.charAt(0) !== '.') walk(full, depth + 1, group); }
        else if (/\.mogrt$/i.test(en.name) && !seen[full]) { seen[full] = 1; found.push({ path: full, name: en.name.replace(/\.mogrt$/i, ''), group: group }); }
      });
    }
    dirs.forEach(function (d) { if (d && d.dir) walk(d.dir, 0, d.group); });
    return found;
  }

  function templateDirs(appPath, extra) {
    var home = os.homedir(), win = process.platform === 'win32';
    var appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    var dirs = [
      { dir: path.join(home, 'Documents', 'Sinhala Captions Templates'), group: 'Your designs' },
      { dir: win ? path.join(appData, 'Adobe', 'Common', 'Motion Graphics Templates') : path.join(home, 'Library', 'Application Support', 'Adobe', 'Common', 'Motion Graphics Templates'), group: 'Your designs' }
    ];
    (extra || []).forEach(function (d) { if (d) dirs.push({ dir: d, group: 'Your designs' }); });
    if (appPath) {
      // the Premiere install folder holds its built-in Essential Graphics templates
      var root = appPath.replace(/[\\/]+$/, '');
      var m = root.match(/^(.*?Adobe Premiere Pro[^\\/]*)/);
      dirs.push({ dir: m ? m[1] : root, group: 'Premiere built-in' });
    }
    return dirs;
  }

  function ensureDir(d) { try { fs.mkdirSync(d, { recursive: true }); } catch (e) {} return d; }

  function clearCache() {
    var n = 0;
    try { fs.readdirSync(TMP).forEach(function (f) { if (/^(tx-|clip-)/.test(f)) { fs.unlinkSync(path.join(TMP, f)); n++; } }); } catch (e) {}
    return n;
  }

  // ------------------------------------------------------------------ cache

  function cacheKey(parts) { return crypto.createHash('sha1').update(JSON.stringify(parts)).digest('hex'); }
  function cacheGet(key) {
    try { return JSON.parse(fs.readFileSync(path.join(TMP, 'tx-' + key + '.json'), 'utf8')); } catch (e) { return null; }
  }
  function cachePut(key, value) {
    try { fs.writeFileSync(path.join(TMP, 'tx-' + key + '.json'), JSON.stringify(value)); } catch (e) { /* ignore */ }
  }
  function fileStamp(file) {
    var st = fs.statSync(file);
    return [file, st.size, st.mtimeMs];
  }

  function writeText(file, text, bom) {
    fs.writeFileSync(file, (bom ? '\ufeff' : '') + text, 'utf8');
    return file;
  }


  // ------------------------------------------------------------------ fonts on this computer

  function fontDirs() {
    var h = os.homedir();
    if (process.platform === 'win32') {
      return [path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts'),
        path.join(process.env.LOCALAPPDATA || path.join(h, 'AppData', 'Local'), 'Microsoft', 'Windows', 'Fonts')];
    }
    return [path.join(h, 'Library', 'Fonts'), '/Library/Fonts', '/System/Library/Fonts', '/System/Library/Fonts/Supplemental',
      '/Library/Application Support/Adobe/Fonts', path.join(h, 'Library', 'Application Support', 'Adobe', 'CoreSync', 'plugins', 'livetype', 'r'),
      path.join(h, '.fonts'), path.join(h, '.local', 'share', 'fonts'), '/usr/share/fonts'];
  }

  /** Family names stored in a .ttf / .otf / .ttc file (reads only the name table). */
  function fontFamilies(file) {
    var fd = fs.openSync(file, 'r');
    function read(pos, len) { var b = Buffer.alloc(len); var n = fs.readSync(fd, b, 0, len, pos); return b.slice(0, n); }
    try {
      var head = read(0, 12), offsets = [0];
      if (head.toString('latin1', 0, 4) === 'ttcf') {
        var count = Math.min(head.readUInt32BE(8), 8), list = read(12, count * 4);
        offsets = [];
        for (var k = 0; k < count; k++) offsets.push(list.readUInt32BE(k * 4));
      }
      var names = [];
      offsets.forEach(function (off) {
        var dir = read(off, 12), numTables = dir.readUInt16BE(4), tables = read(off + 12, numTables * 16), nameOff = -1, nameLen = 0;
        for (var t = 0; t < numTables; t++) {
          if (tables.toString('latin1', t * 16, t * 16 + 4) === 'name') { nameOff = tables.readUInt32BE(t * 16 + 8); nameLen = tables.readUInt32BE(t * 16 + 12); }
        }
        if (nameOff < 0) return;
        var nt = read(nameOff, Math.min(nameLen, 1 << 20)), cnt = nt.readUInt16BE(2), strOff = nt.readUInt16BE(4), best = {};
        for (var r = 0; r < cnt; r++) {
          var o = 6 + r * 12, plat = nt.readUInt16BE(o), lang = nt.readUInt16BE(o + 4), id = nt.readUInt16BE(o + 6), len = nt.readUInt16BE(o + 8), so = strOff + nt.readUInt16BE(o + 10);
          if ((id !== 1 && id !== 16) || so + len > nt.length) continue;
          var str;
          if (plat === 3 || plat === 0) { var u = Buffer.from(nt.slice(so, so + len)); u.swap16(); str = u.toString('utf16le'); }
          else if (plat === 1) str = nt.toString('latin1', so, so + len);
          else continue;
          var score = (plat === 3 && (lang === 0x409)) ? 3 : plat === 3 ? 2 : 1;
          if (!best[id] || score > best[id].score) best[id] = { s: str.replace(/\0/g, '').trim(), score: score };
        }
        var fam = (best[16] || best[1] || {}).s;
        if (fam) names.push(fam);
      });
      return names;
    } finally { fs.closeSync(fd); }
  }

  /** [{family, file}] for every font file found (FM fonts first). */
  function listFonts(extraDirs) {
    var seen = {}, out = [];
    function walk(dir, depth) {
      var entries;
      try { entries = fs.readdirSync(dir); } catch (e) { return; }
      entries.forEach(function (n) {
        var p = path.join(dir, n), st;
        try { st = fs.statSync(p); } catch (e) { return; }
        if (st.isDirectory()) { if (depth < 4) walk(p, depth + 1); return; }
        if (!/\.(ttf|otf|ttc)$/i.test(n)) return;
        var fams;
        try { fams = fontFamilies(p); } catch (e) { return; }
        fams.forEach(function (f) { if (!seen[f.toLowerCase()]) { seen[f.toLowerCase()] = 1; out.push({ family: f, file: p }); } });
      });
    }
    fontDirs().concat(extraDirs || []).forEach(function (d) { walk(d, 0); });
    out.sort(function (a, b) { return a.family.localeCompare(b.family); });
    return out;
  }
  function isFMFont(family, file) { return /^(fm\s?[a-z]|apex)/i.test(family) || /^(fm[a-z]|apex)/i.test(path.basename(file || '')); } // FM key layout (FM… and the apex series)

  return {
    TMP: TMP,
    request: request,
    elevenLabsTranscribe: elevenLabsTranscribe,
    geminiTranscribe: geminiTranscribe,
    geminiProofread: geminiProofread,
    geminiModels: geminiModels,
    transcriptionPrompt: transcriptionPrompt,
    findFfmpeg: findFfmpeg,
    extractAudio: extractAudio,
    cacheKey: cacheKey, cacheGet: cacheGet, cachePut: cachePut, fileStamp: fileStamp,
    writeText: writeText,
    geminiPowerWords: geminiPowerWords, powerPrompt: powerPrompt, geminiHooks: geminiHooks,
    readDataUrl: function (file) {
      var ext = path.extname(file).toLowerCase(), mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      return 'data:' + mime + ';base64,' + fs.readFileSync(file).toString('base64');
    },
    writeBase64: function (file, b64) { fs.writeFileSync(file, Buffer.from(b64, 'base64')); return file; },
    testElevenKey: testElevenKey, testGeminiKey: testGeminiKey,
    findMogrts: findMogrts, templateDirs: templateDirs, ensureDir: ensureDir, clearCache: clearCache,
    exists: function (f) { try { return fs.existsSync(f); } catch (e) { return false; } },
    listFonts: listFonts, fontFamilies: fontFamilies, isFMFont: isFMFont, fileUrl: function (f) { return require('url').pathToFileURL(f).href; },
    home: os.homedir(),
    mimeOf: mimeOf,
    exists: function (p) { try { return fs.existsSync(p); } catch (e) { return false; } },
    stat: function (p) { return fs.statSync(p); },
    readText: function (p) { return fs.readFileSync(p, 'utf8'); },
    join: path.join, basename: path.basename, dirname: path.dirname
  };
});
