// Run: node --test tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const FM = require('../js/fmconvert.js');
const C = require('../js/captions.js');
const createApi = require('../js/api.js');

test('Unicode -> FM -> Unicode round trip', () => {
  const words = ['ශ්‍රී ලංකාව', 'මම ගෙදර යනවා.', 'ප්‍රේමය', 'කෝපි බොන්න', 'බෞද්ධ', 'කාර්යය', 'ආයුබෝවන්',
    'ඔබට කොහොමද?', 'විද්‍යාලය', 'ක්‍රිකට් තරගය', 'සිංහල අවුරුද්ද', 'පුත්‍රයා', 'ස්තූතියි', 'කෛලාසය', 'ඇත්තටම',
    'ඊයේ', 'ඌරා', 'ඒක', 'ඕනෑ', 'ගෞරවය', 'සඳ', 'අඟල', 'ධර්මය', 'ස්වර්ණ', 'රූපවාහිනිය', 'දැනුම', 'ගුරුවරයා', 'කුඩා'];
  for (const w of words) assert.strictEqual(FM.toUnicode(FM.fromUnicode(w)), w.normalize('NFC'), w);
});

test('known FM spellings', () => {
  assert.strictEqual(FM.fromUnicode('ආයුබෝවන්'), 'wdhqfndajka');
  assert.strictEqual(FM.fromUnicode('ශ්‍රී ලංකාව'), '› ,xldj');
  assert.strictEqual(FM.fromUnicode('කාර්යය'), 'ld¾hh');
  assert.strictEqual(FM.toUnicode('uu f.or hkjd'), 'මම ගෙදර යනවා');
  assert.ok(!FM.fromUnicode('විද්‍යාලය').includes('‍'), 'no ZWJ in FM output');
  assert.strictEqual(FM.fromUnicode('Hello 123'), 'Hello 123'.replace(/./g, (c) => c)); // ASCII letters pass through
});

test('map words from source time to sequence time', () => {
  const words = [{ text: 'a', start: 1, end: 1.5 }, { text: 'b', start: 5, end: 5.5 }, { text: 'c', start: 11, end: 11.4 }];
  // clip uses source 4..10 s, placed at 20 s on the timeline, 200% speed
  const clip = { start: 20, end: 23, inPoint: 4, outPoint: 10, speed: 2 };
  const out = C.mapWordsToTimeline(words, clip, 0);
  assert.deepStrictEqual(out.map((w) => w.text), ['b']);
  assert.strictEqual(out[0].start, 20.5);
  assert.strictEqual(out[0].end, 20.75);
  // audio cut by ffmpeg from source 3.7 s: word times are relative to that
  const out2 = C.mapWordsToTimeline([{ text: 'b', start: 1.3, end: 1.8 }], clip, 3.7);
  assert.strictEqual(out2[0].start, 20.5);
});

test('group words: sentence mode and reel mode', () => {
  const words = 'මම අද උදේ ගෙදර ගියා. ඊට පස්සේ කෑම කෑවා'.split(' ').map((t, i) => ({ text: t, start: i * 0.4, end: i * 0.4 + 0.35 }));
  const sent = C.groupWords(words, { maxChars: 40 });
  assert.strictEqual(sent.length, 2);
  assert.strictEqual(sent[0].text, 'මම අද උදේ ගෙදර ගියා.');
  const reel = C.groupWords(words, { wordsPerCaption: 2 });
  assert.strictEqual(reel.length, 5);
  assert.strictEqual(reel[0].text, 'මම අද');
  // long pause forces a break
  const gap = C.groupWords([{ text: 'a', start: 0, end: 0.3 }, { text: 'b', start: 2, end: 2.3 }], { maxChars: 40 });
  assert.strictEqual(gap.length, 2);
});

test('fixTiming removes overlaps and enforces min duration', () => {
  const caps = C.fixTiming([{ start: 0, end: 0.2, text: 'a' }, { start: 0.5, end: 2, text: 'b' }, { start: 1.9, end: 3, text: 'c' }], { minDuration: 0.7 });
  assert.ok(caps[0].end <= caps[1].start);
  assert.ok(caps[1].end <= caps[2].start);
  assert.ok(caps[0].end - caps[0].start >= 0.45);
});

test('edits survive a re-split', () => {
  const words = 'එක දෙක තුන හතර'.split(' ').map((t, i) => ({ text: t, start: i, end: i + 0.8 }));
  const caps = C.groupWords(words, { wordsPerCaption: 2 });
  caps[0].text = 'එකයි දෙකයි'; // same word count: timings kept
  caps[1].text = 'තුන හතර පහ'; // different count: spread
  const again = C.groupWords(C.capsToWords(caps), { wordsPerCaption: 1 });
  assert.deepStrictEqual(again.map((c) => c.text), ['එකයි', 'දෙකයි', 'තුන', 'හතර', 'පහ']);
  assert.strictEqual(again[1].start, 1);
  // reel captions can be merged back into sentences
  const merged = C.groupWords(C.capsToWords(again), { maxChars: 60, maxGap: 2 });
  assert.strictEqual(merged.length, 1);
});

test('Gemini segments keep their boundaries in sentence mode', () => {
  const w = C.segmentsToWords([{ start: 0, end: 2, text: 'පළමු වාක්‍යය' }, { start: 2, end: 4, text: 'දෙවන වාක්‍යය' }]);
  assert.strictEqual(C.groupWords(w, { maxChars: 80, maxGap: 1 }).length, 2);
});

test('SRT write / parse', () => {
  const caps = [{ start: 1.5, end: 3.25, text: 'ආයුබෝවන්' }, { start: 3661.001, end: 3662, text: 'line1\nline2' }];
  const srt = C.toSRT(caps);
  assert.match(srt, /00:00:01,500 --> 00:00:03,250/);
  assert.match(srt, /01:01:01,001 --> 01:01:02,000/);
  const back = C.parseSRT('﻿' + srt.replace(/\n/g, '\r\n'));
  assert.deepStrictEqual(back.map((c) => c.text), ['ආයුබෝවන්', 'line1\nline2']);
  assert.strictEqual(back[1].start, 3661.001);
  assert.strictEqual(C.parseTime('1:02.5'), 62.5);
});

test('line break balances two lines', () => {
  assert.strictEqual(C.lineBreak('aaa bbb ccc ddd', 8), 'aaa bbb\nccc ddd');
  assert.strictEqual(C.lineBreak('short', 20), 'short');
});

test('keyframes: pop in, fade out, positions and scale', () => {
  const k = C.buildKeyframes({ inPreset: 'pop', outPreset: 'fade', inDur: 0.3, outDur: 0.2 }, 2, { x: 50, y: 80, scale: 120 });
  assert.deepStrictEqual(k.opacity[0], [0, 0]);
  assert.deepStrictEqual(k.opacity[k.opacity.length - 1], [2, 0]);
  assert.strictEqual(k.scale[0][1], 48); // 40% of base 120
  assert.strictEqual(k.scale[k.scale.length - 1][1], 120);
  assert.deepStrictEqual(k.basePosition, [0.5, 0.8]);
  const s = C.buildKeyframes({ inPreset: 'slideUp', outPreset: 'none', inDur: 0.5 }, 1, { x: 50, y: 80 });
  assert.deepStrictEqual(s.position[0], [0, [0.5, 0.86]]);
  assert.deepStrictEqual(s.position[s.position.length - 1], [0.5, [0.5, 0.8]]);
  // short clip: in+out squeezed into 90% of it
  const q = C.buildKeyframes({ inPreset: 'fade', outPreset: 'fade', inDur: 0.5, outDur: 0.5 }, 0.4, {});
  assert.ok(q.opacity[q.opacity.length - 1][0] <= 0.4 + 1e-9);
  assert.ok(q.opacity[1][0] <= 0.18 + 1e-9);
  // loop while on screen
  const p = C.buildKeyframes({ inPreset: 'none', outPreset: 'none', during: 'pulse' }, 2.5, {});
  assert.ok(p.scale.length >= 8);
  // custom preset
  const c = C.buildKeyframes({ inPreset: 'mine', custom: { mine: { in: [{ t: 0, rotation: -30 }, { t: 1, rotation: 0 }] } }, inDur: 0.4 }, 2, {});
  assert.deepStrictEqual(c.rotation, [[0, -30], [0.4, 0]]);
  assert.strictEqual(C.validatePreset({ in: [{ t: 2 }] }) !== null, true);
  assert.strictEqual(C.validatePreset({ in: [{ t: 0, blur: 3 }] }) !== null, true);
  assert.strictEqual(C.validatePreset({ in: [{ t: 0, opacity: 0 }] }), null);
});

// ---------------------------------------------------------------- API with a fake https

function fakeHttps(handler) {
  const calls = [];
  return {
    calls,
    request(opts, cb) {
      const req = new EventEmitter();
      const chunks = [];
      req.write = (c) => { chunks.push(Buffer.from(c)); return true; };
      req.end = () => {
        const call = { opts, body: Buffer.concat(chunks) };
        calls.push(call);
        const r = handler(call);
        const res = new EventEmitter();
        res.statusCode = r.status || 200; res.headers = r.headers || {};
        cb(res);
        setImmediate(() => { res.emit('data', Buffer.from(typeof r.body === 'string' ? r.body : JSON.stringify(r.body || {}))); res.emit('end'); });
      };
      req.destroy = () => {};
      return req;
    }
  };
}

function apiWith(https) {
  return createApi((m) => (m === 'https' ? https : require(m)));
}

const tmpFile = path.join(os.tmpdir(), 'sc-test-audio.mp3');
fs.writeFileSync(tmpFile, Buffer.alloc(3000, 7));

test('ElevenLabs request: multipart fields, file bytes, word filtering', async () => {
  const https = fakeHttps(() => ({
    body: { language_code: 'sin', text: 'x', words: [
      { text: 'මම', start: 0.1, end: 0.4, type: 'word' }, { text: ' ', start: 0.4, end: 0.5, type: 'spacing' },
      { text: 'යනවා', start: 0.5, end: 0.9, type: 'word' }, { text: '(music)', start: 1, end: 2, type: 'audio_event' }] }
  }));
  const api = apiWith(https);
  const res = await api.elevenLabsTranscribe(tmpFile, { apiKey: 'k1', model: 'scribe_v2', language: 'si', keyterms: ['කොළඹ'] });
  assert.deepStrictEqual(res.words.map((w) => w.text), ['මම', 'යනවා']);
  const call = https.calls[0];
  assert.strictEqual(call.opts.hostname, 'api.elevenlabs.io');
  assert.strictEqual(call.opts.path, '/v1/speech-to-text');
  assert.strictEqual(call.opts.headers['xi-api-key'], 'k1');
  assert.strictEqual(call.opts.headers['Content-Length'], call.body.length);
  const body = call.body.toString('latin1');
  const boundary = call.opts.headers['Content-Type'].split('boundary=')[1];
  assert.ok(body.startsWith('--' + boundary));
  assert.ok(body.endsWith('--' + boundary + '--\r\n'));
  assert.match(body, /name="model_id"\r\n\r\nscribe_v2\r\n/);
  assert.match(body, /name="language_code"\r\n\r\nsin\r\n/);
  assert.match(body, /name="timestamps_granularity"\r\n\r\nword\r\n/);
  assert.match(body, /name="file"; filename="sc-test-audio.mp3"\r\nContent-Type: audio\/mpeg/);
  assert.ok(call.body.includes(Buffer.alloc(3000, 7)));
});

test('ElevenLabs errors are readable', async () => {
  const api = apiWith(fakeHttps(() => ({ status: 401, body: { detail: { status: 'invalid_api_key', message: 'Invalid API key' } } })));
  await assert.rejects(api.elevenLabsTranscribe(tmpFile, { apiKey: 'bad' }), /HTTP 401\): Invalid API key/);
});

test('Gemini: resumable upload, wait for ACTIVE, structured transcription', async () => {
  let polls = 0;
  const https = fakeHttps(({ opts, body }) => {
    if (opts.path === '/upload/v1beta/files') {
      assert.strictEqual(opts.headers['X-Goog-Upload-Command'], 'start');
      assert.strictEqual(opts.headers['X-Goog-Upload-Header-Content-Length'], '3000');
      return { headers: { 'x-goog-upload-url': 'https://generativelanguage.googleapis.com/upload/session/abc' }, body: {} };
    }
    if (opts.path === '/upload/session/abc') {
      assert.strictEqual(body.length, 3000);
      return { body: { file: { name: 'files/f1', uri: 'https://x/files/f1', mimeType: 'audio/mpeg', state: 'PROCESSING' } } };
    }
    if (opts.method === 'GET' && opts.path === '/v1beta/files/f1') { polls++; return { body: { name: 'files/f1', uri: 'https://x/files/f1', mimeType: 'audio/mpeg', state: 'ACTIVE' } }; }
    if (opts.path.indexOf(':generateContent') > 0) {
      const req = JSON.parse(body.toString());
      assert.strictEqual(req.contents[0].parts[0].file_data.file_uri, 'https://x/files/f1');
      assert.strictEqual(req.generationConfig.responseMimeType, 'application/json');
      assert.match(req.contents[0].parts[1].text, /Sinhala Unicode/);
      assert.match(opts.path, /models\/gemini-2\.5-flash:generateContent/);
      return { body: { candidates: [{ content: { parts: [{ text: 'thinking', thought: true }, { text: '{"segments":[{"start":0.5,"end":2,"text":"ආයුබෝවන්"},{"start":3,"end":2,"text":"bad"}]}' }] } }] } };
    }
    if (opts.method === 'DELETE') return { body: {} };
    throw new Error('unexpected ' + opts.method + ' ' + opts.path);
  });
  const api = apiWith(https);
  const segs = await api.geminiTranscribe(tmpFile, { apiKey: 'g', language: 'si' });
  assert.deepStrictEqual(segs, [{ start: 0.5, end: 2, text: 'ආයුබෝවන්' }]);
  assert.strictEqual(polls, 1);
});

test('Gemini proofreading keeps line count', async () => {
  const api = apiWith(fakeHttps(() => ({ body: { candidates: [{ content: { parts: [{ text: '{"lines":["එක","දෙක"]}' }] } }] } })));
  assert.deepStrictEqual(await api.geminiProofread(['එක්', 'දෙක'], { apiKey: 'g' }), ['එක', 'දෙක']);
  const bad = apiWith(fakeHttps(() => ({ body: { candidates: [{ content: { parts: [{ text: '{"lines":["x"]}' }] } }] } })));
  await assert.rejects(bad.geminiProofread(['a', 'b'], { apiKey: 'g' }), /kept the original/);
});

const ST = require('../js/styles.js');

test('caption styles: P01-P13 list', () => {
  assert.deepStrictEqual(ST.ORDER, ['P01', 'P02', 'P04', 'P05', 'P08', 'P10', 'P11', 'P12', 'P13']);
});

test('power-word markup: parse, toggle, plain, normalise', () => {
  const p = ST.parse('මම මේ | *අවුරුදු දහයකට* කලින්');
  assert.strictEqual(p.length, 2);
  assert.deepStrictEqual(p[1].map((t) => t.hl), [1, 1, 0]);
  assert.strictEqual(ST.plain('a *b* | c'), 'a b c');
  assert.strictEqual(ST.normalizeMarks('a *b c* d'), 'a *b* *c* d');
  assert.strictEqual(ST.toggleWord('a b c', 1), 'a *b* c');
  assert.strictEqual(ST.toggleWord('a **b** c', 1), 'a b c');
  assert.deepStrictEqual(C.capsToWords([{ start: 0, end: 1, text: 'a | *b*' }]).map((w) => w.text), ['a', '*b*']);
});

test('P05 makes one image per word, others one per caption', () => {
  const cap = { start: 1, end: 3, text: 'එක *දෙක* තුන' };
  assert.strictEqual(ST.frames(cap, 'P01').length, 1);
  const f = ST.frames(cap, 'P05');
  assert.deepStrictEqual(f.map((x) => x.active), [0, 1, 2]);
  assert.strictEqual(f[0].start, 1); assert.strictEqual(f[2].end, 3);
  assert.ok(f[0].fadeIn && !f[0].fadeOut && f[2].fadeOut && !f[1].fadeIn);
  const withWords = ST.frames(Object.assign({ words: [{ start: 1 }, { start: 2.5 }, { start: 2.8 }] }, cap), 'P05');
  assert.deepStrictEqual(withWords.map((x) => x.start), [1, 2.5, 2.8]);
});

test('fade keys are 0.15 s in and 0.12 s out', () => {
  assert.deepStrictEqual(ST.fadeKeys(2, true, true), [[0, 0], [0.15, 100], [1.88, 100], [2, 0]]);
  assert.deepStrictEqual(ST.fadeKeys(2, false, false), []);
  assert.deepStrictEqual(ST.fadeKeys(0.2, true, false), [[0, 0], [0.08, 100]]);
});

test('P10 Big Pop: no fades, pop-in scale around its centre, alternating tilt', () => {
  const f = ST.frames({ start: 0, end: 1, text: '*ලක්ෂ* දහයකට' }, 'P10');
  assert.strictEqual(f.length, 1);
  assert.deepStrictEqual(ST.fadeKeys(1, f[0].fadeIn, f[0].fadeOut), []);
  const p = ST.popKeys('P10');
  assert.deepStrictEqual(p.scale, [[0, 70], [0.06, 112], [0.12, 100]]);
  assert.ok(Math.abs(p.anchor[1] - 1340 / 1920) < 1e-9);
  assert.strictEqual(ST.popKeys('P01'), null);
  assert.deepStrictEqual([0, 1, 2, 3, 4].map((i) => ST.tilt('P10', i)), [-3, 2, -2, 3, -3]);
  assert.strictEqual(ST.tilt('P01', 1), 0);
});

test('spoken-word colour: one image per word in P01-P10, fades and pop only once per caption', () => {
  const cap = { start: 1, end: 3, text: 'එක *දෙක* තුන', words: [{ start: 1 }, { start: 1.6 }, { start: 2.2 }] };
  for (const id of ['P01', 'P02', 'P04', 'P08']) {
    const f = ST.frames(cap, id, { spoken: true });
    assert.deepStrictEqual(f.map((x) => x.active), [0, 1, 2], id);
    assert.deepStrictEqual(f.map((x) => [x.fadeIn, x.fadeOut, x.first]), [[true, false, true], [false, false, false], [false, true, false]], id);
  }
  const p = ST.frames(cap, 'P10', { spoken: true });
  assert.deepStrictEqual(p.map((x) => [x.fadeIn, x.fadeOut, x.first]), [[false, false, true], [false, false, false], [false, false, false]]);
  assert.strictEqual(ST.frames(cap, 'P01', { spoken: false }).length, 1);
});

test('two colours: power words and the spoken word are drawn in their own colours', () => {
  // a tiny fake canvas that records the fill colour of each word drawn
  const drawn = [];
  const ctx = { font: '', fillStyle: '', strokeStyle: '', lineWidth: 0, shadowColor: '', measureText: (t) => ({ width: t.length * 10 }),
    fillText(t) { drawn.push([t, this.fillStyle]); }, strokeText() {}, clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, arcTo() {}, closePath() {}, fill() {},
    save() {}, restore() {}, translate() {}, rotate() {} };
  const o = { width: 1080, height: 1920, hlColor: '#FFCC2E', spokenColor: '#3DDC84', toFM: (s) => s, fonts: {}, active: 2 };
  ST.render(ctx, 'එක *දෙක* තුන', 'P01', o);
  const last = {}; drawn.forEach(([t, c]) => { last[t] = c; });
  assert.deepStrictEqual(last, { 'එක': '#FFFFFF', 'දෙක': '#FFCC2E', 'තුන': '#3DDC84' });
  drawn.length = 0; ST.render(ctx, 'එක *දෙක* තුන', 'P01', Object.assign({}, o, { active: 1 }));
  drawn.forEach(([t, c]) => { last[t] = c; });
  assert.strictEqual(last['දෙක'], '#3DDC84'); // a power word being spoken shows the spoken colour
});

test('P11-P13: one image per word on two lanes that cross-fade, without overlapping on a lane', () => {
  const cap = { start: 0, end: 2, text: 'එක දෙක *තුන* හතර', words: [{ start: 0 }, { start: 0.5 }, { start: 1 }, { start: 1.5 }] };
  for (const id of ['P11', 'P12', 'P13']) {
    const f = ST.frames(cap, id, { spoken: false });
    assert.deepStrictEqual(f.map((x) => x.lane), [0, 1, 0, 1], id);
    assert.deepStrictEqual(f.map((x) => x.active), [0, 1, 2, 3], id);
    const cf = ST.STYLES[id].crossfade;
    assert.ok(Math.abs(f[0].end - (0.5 + cf)) < 1e-9 && f[1].xIn === cf, id);
    for (let k = 0; k + 2 < f.length; k++) assert.ok(f[k].end <= f[k + 2].start + 1e-9, id + ' lane overlap');
    assert.strictEqual(f[3].end, 2); assert.ok(f[0].fadeIn && f[3].fadeOut && !f[2].fadeIn);
    assert.deepStrictEqual(ST.fadeKeys(f[1].end - f[1].start, f[1].fadeIn, f[1].fadeOut, f[1].xIn), [[0, 0], [cf, 100]]);
  }
});

test('P11 puts power words on the big line, P13 boxes only spoken words', () => {
  const calls = [];
  const ctx = { font: '', fillStyle: '', strokeStyle: '', lineWidth: 0, shadowColor: '', measureText: (t) => ({ width: t.length * 20 }),
    fillText(t, x, y) { calls.push({ t, font: this.font, fill: this.fillStyle }); }, strokeText() {}, clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, arcTo() {}, closePath() {},
    fill() { calls.push({ box: this.fillStyle }); }, save() {}, restore() {}, translate() {}, transform() {}, rotate() {}, createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }) };
  const o = { width: 1080, height: 1920, hlColor: '#F5DC4C', spokenColor: '#EE8FB4', toFM: (s) => s, fonts: {}, active: -1 };
  const L = ST.render(ctx, 'ඔයා තාමත් *මුල* *ඉඳන්ම* කරනවා', 'P11', o);
  assert.deepStrictEqual(L.lines.map((l) => [l.big, l.toks.map((t) => t.text).join(' ')]), [[false, 'ඔයා තාමත්'], [true, 'මුල ඉඳන්ම'], [false, 'කරනවා']]);
  calls.length = 0;
  ST.render(ctx, 'එක දෙක තුන හතර', 'P13', Object.assign({}, o, { active: 1 }));
  assert.deepStrictEqual(calls.filter((c) => c.box).map((c) => c.box), ['#F5DC4C', '#F5DC4C']);
  const words = calls.filter((c) => c.t); // each word drawn once (twice with the bold stroke is strokeText)
  assert.deepStrictEqual(words.map((c) => c.fill), ['#16151A', '#16151A', '#FFFFFF', '#FFFFFF']);
});

test('position, size, line spacing and animation speed', () => {
  const ops = [];
  const ctx = { font: '', fillStyle: '', strokeStyle: '', lineWidth: 0, shadowColor: '', measureText: (t) => ({ width: t.length * 20 }),
    fillText(t, x, y) { ops.push(['text', t, y]); }, strokeText() {}, clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, arcTo() {}, closePath() {}, fill() {},
    save() { ops.push(['save']); }, restore() { ops.push(['restore']); }, translate(x, y) { ops.push(['translate', x, y]); }, scale(a) { ops.push(['scale', a]); }, rotate() {}, transform() {},
    createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }) };
  const base = { width: 1080, height: 1920, toFM: (s) => s, fonts: {}, active: -1 };
  for (const id of ['P01', 'P08', 'P10', 'P11', 'P13']) {
    ops.length = 0;
    const L = ST.render(ctx, 'එක දෙක *තුන* හතර පහ', id, base);
    assert.ok(!ops.some((o) => o[0] === 'scale'), id + ': no transform by default');
    ops.length = 0;
    ST.render(ctx, 'එක දෙක *තුන* හතර පහ', id, Object.assign({}, base, { posY: 0.2, scale: 1.5 }));
    const tr = ops.filter((o) => o[0] === 'translate');
    assert.deepStrictEqual([tr[0][2], ops.find((o) => o[0] === 'scale')[1], -tr[1][2]].map((v) => Math.round(v)), [384, 2, Math.round(L.center * 1920)].map((v, i) => i === 1 ? 2 : v), id);
    assert.strictEqual(ops.filter((o) => o[0] === 'save').length, ops.filter((o) => o[0] === 'restore').length, id + ' save/restore balanced');
  }
  // line spacing: bigger spacing moves lines further apart
  const ys = (ls) => { ops.length = 0; ST.render(ctx, 'එක දෙක | තුන හතර', 'P01', Object.assign({}, base, { lineSpacing: ls })); const t = ops.filter((o) => o[0] === 'text'); return t[t.length - 1][2] - t[0][2]; };
  assert.ok(Math.abs(ys(1.5) / ys(1) - 1.5) < 0.01);
  // speed: 200% halves the fades and the pop
  assert.deepStrictEqual(ST.fadeKeys(2, true, true, 0, 2), [[0, 0], [0.075, 100], [1.94, 100], [2, 0]]);
  assert.deepStrictEqual(ST.popKeys('P10', { speed: 2, posY: 0.3 }), { scale: [[0, 70], [0.03, 112], [0.06, 100]], anchor: [0.5, 0.3] });
});

test('promo end card: timeline, speed, Sinhala text and drawing', () => {
  const PR = require('../js/promo.js');
  const T = PR.timeline({ above: 'Now streaming on', below: 'Sat 7PM', badge: 'PASS', dur: 4 });
  assert.ok(T.above < T.logo && T.logo < T.below && T.below < T.badge && T.badge < T.settled && T.settled < T.out, 'parts come in order');
  assert.strictEqual(T.dur, 4); assert.ok(Math.abs(T.out - 3.6) < 1e-9);
  const fast = PR.timeline({ above: 'x', below: 'y', badge: 'z', speed: 2, dur: 4 });
  assert.ok(Math.abs(fast.badge - T.badge / 2) < 1e-9, '200% speed halves the timings');
  const short = PR.timeline({ above: 'x', below: 'y', badge: 'z', dur: 1 });
  assert.ok(short.dur > 1 && Math.abs(short.dur - (short.settled + 0.4)) < 1e-9, 'stretched so the animation can finish');
  const noText = PR.timeline({ above: '', below: '', badge: '' });
  assert.strictEqual(noText.above, undefined); assert.strictEqual(noText.below, undefined);
  // drawing: Sinhala goes through toFM with the FM font, English uses the chosen font
  const fonts = [], texts = [];
  const ctx = { set font(v) { fonts.push(v); }, get font() { return fonts[fonts.length - 1]; }, measureText: (t) => ({ width: t.length * 20 }),
    fillText(t) { texts.push(t); }, strokeText() {}, clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, arcTo() {}, closePath() {}, fill() {}, stroke() {}, rect() {}, clip() {},
    save() {}, restore() {}, translate() {}, scale() {}, drawImage() {}, setLineDash() {},
    createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }) };
  const o = { above: 'දැන් බලන්න', below: 'Sat 7PM', badge: '', font: 'Didot', fontSi: 'FM Abhaya', toFM: () => 'oeka n,kak', textAnim: 'fade' };
  PR.draw(ctx, 1080, 1920, 3, o, { placeholder: true });
  assert.ok(fonts.some((f) => /FM Abhaya/.test(f) && !/small-caps/.test(f)), 'Sinhala line in the FM font');
  assert.ok(fonts.some((f) => /small-caps.*Didot/.test(f)), 'English line in small caps');
  assert.ok(texts.join('').includes('oeka n,kak') && texts.join('').includes('Sat 7PM'));
  texts.length = 0; PR.draw(ctx, 1080, 1920, 0, o, {}); assert.strictEqual(texts.length, 0, 'nothing at t = 0');
  texts.length = 0; PR.draw(ctx, 1080, 1920, 4, o, {}); assert.strictEqual(texts.length, 0, 'faded out at the end');
  // layout follows the logo position
  const a = PR.layout(1080, 1920, { posY: 0.4, below: 'x' }), b = PR.layout(1080, 1920, { posY: 0.6, below: 'x' });
  assert.ok(Math.abs((b.aboveY - a.aboveY) - 384) < 1e-6 && Math.abs((b.belowY - a.belowY) - 384) < 1e-6);
});

test('promo: FM font pairings (two fonts, bigger top line)', () => {
  const PR = require('../js/promo.js');
  assert.ok(PR.PAIRS.length >= 6);
  // the first installed font of each list is chosen; loose names (FMDerana) match too
  const have = ['FMDerana', 'FM Malithi', 'Optima'];
  const r = PR.pairing('cinema', (n) => have.indexOf(n) >= 0, ['FMDerana', 'FM Malithi']);
  assert.strictEqual(r.fontSi, 'FMDerana'); assert.strictEqual(r.fontSi2, 'FM Malithi');
  assert.strictEqual(r.font, 'Optima'); assert.strictEqual(r.font2, 'Optima'); assert.deepStrictEqual(r.missing, []);
  const none = PR.pairing('royal', () => false, []);
  assert.deepStrictEqual(none.missing, ['FM Samantha', 'FM Ganganee'], 'missing FM fonts are reported');
  assert.strictEqual(PR.pairing('nope', () => true, []), null);
  // drawing: top line in font 1, line below and badge in font 2
  const fonts = [];
  const ctx = { set font(v) { fonts.push(v); }, get font() { return fonts[fonts.length - 1]; }, measureText: (t) => ({ width: t.length * 10 }),
    fillText() {}, strokeText() {}, clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, arcTo() {}, closePath() {}, fill() {}, stroke() {}, rect() {}, clip() {},
    save() {}, restore() {}, translate() {}, scale() {}, drawImage() {}, setLineDash() {},
    createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }) };
  const o = { above: 'දැන් බලන්න', below: 'සෙනසුරාදා', badge: 'නොමිලේ', fontSi: 'FM Derana', fontSi2: 'FM Malithi', toFM: (t) => t, textAnim: 'fade', sizeAbove: 1.5 };
  PR.draw(ctx, 1080, 1920, 3, o, { placeholder: true });
  assert.ok(fonts.some((f) => /FM Derana/.test(f)) && fonts.filter((f) => /FM Malithi/.test(f)).length >= 2, 'two fonts used');
  const big = PR.layout(1080, 1920, { sizeAbove: 1.5 }), base = PR.layout(1080, 1920, {});
  assert.ok(Math.abs(big.aboveSize / base.aboveSize - 1.5) < 1e-9 && big.aboveY < base.aboveY, 'bigger top line moves up, clear of the logo');
});

test('hooks: font pairings (apex display font on the big line, bold FM font on the others)', () => {
  const KH = require('../js/hooks.js');
  assert.ok(KH.PAIRS.length >= 10);
  const have = new Set(['apex-a.pura-023', 'apex-a.pura-045', 'FMSamantha', 'FMGemunu', 'Noto Sans Sinhala', 'Poppins']);
  const pairs = KH.resolvePairs((n) => have.has(n), []);
  assert.strictEqual(pairs.script.si, 'apex-a.pura-023'); assert.strictEqual(pairs.script.si2, 'FMSamantha'); assert.deepStrictEqual(pairs.script.missing, []);
  assert.ok(pairs.marker.missing.includes('apex-a.pura-032') && pairs.marker.si === 'Noto Sans Sinhala', 'a missing first choice is reported and the next font used');
  // auto picks from the look's list, the same pair for the same text, preferring complete pairs
  const o = { pair: 'auto', pairs };
  assert.ok(['script', 'heavy', 'brush'].includes(KH.pairIdFor('stack', o, 'abc')));
  assert.strictEqual(KH.pairIdFor('stack', o, 'abc'), KH.pairIdFor('stack', o, 'abc'));
  assert.strictEqual(KH.pairIdFor('stack', { pair: 'off', pairs }, 'x'), null);
  assert.strictEqual(KH.pairIdFor('tag', { pair: 'heavy', pairs }, 'x'), 'heavy');
  // drawing: the big line in the display font (FM-converted for apex), the others in the body font
  const fonts = [], texts = [];
  const ctx = { set font(v) { fonts.push(v); }, get font() { return fonts[fonts.length - 1]; }, measureText: (t) => ({ width: t.length * 10 }),
    fillText(t) { texts.push(t); }, strokeText() {}, clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, arcTo() {}, quadraticCurveTo() {}, closePath() {}, fill() {}, stroke() {}, rect() {}, clip() {},
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, drawImage() {}, setLineDash() {} };
  const cap = { start: 0, end: 4, text: 'මේ වගේ **ලස්සනම** කතාවක්', hook: { look: 'stack', lines: ['මේ වගේ', '**ලස්සනම** කතාවක්'] } };
  KH.draw(ctx, 1920, 1080, 3, cap, KH.hookOf(cap, 0), { fontSi: 'FM Ganganee', fontLatin: 'Poppins', toFM: (t) => '<' + t + '>', pair: 'script', pairs });
  assert.ok(fonts.some((f) => /apex-a\.pura-023/.test(f)) && fonts.some((f) => /FMSamantha/.test(f)), 'two fonts');
  assert.ok(texts.some((t) => t === '<ලස්සනම>'), 'apex text goes through the FM conversion');
  fonts.length = 0;
  KH.draw(ctx, 1920, 1080, 3, cap, KH.hookOf(cap, 0), { fontSi: 'FM Ganganee', fontLatin: 'Poppins', toFM: (t) => t, pair: 'off', pairs });
  assert.ok(fonts.every((f) => !/apex|FMSamantha/.test(f)), 'off uses the hook fonts');
});

test('promo: a long line shrinks to fit the frame', () => {
  const PR = require('../js/promo.js');
  const fonts = [];
  const ctx = { set font(v) { fonts.push(v); }, get font() { return fonts[fonts.length - 1]; },
    measureText: (t) => ({ width: t.length * parseFloat(/(\d+)px/.exec(fonts[fonts.length - 1])[1]) * 0.6 }),
    fillText() {}, clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, arcTo() {}, closePath() {}, fill() {}, stroke() {}, save() {}, restore() {}, translate() {}, scale() {}, drawImage() {}, setLineDash() {},
    createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }) };
  PR.draw(ctx, 1080, 1920, 3, { above: 'A very very long line that would never fit on a phone screen', below: '', badge: '', bg: 'none', letterSpacing: 0 }, {});
  const px = fonts.map((f) => +/(\d+)px/.exec(f)[1]);
  assert.ok(Math.min(...px) < 62 && Math.min(...px) * 0.6 * 61 <= 940 * 1.03);
});

test('every style draws its words at real positions (P12/P13 were blank in 1.2.0)', () => {
  const pos = [];
  const ctx = { font: '', measureText: (t) => ({ width: t.length * 20 }), fillText(t, x, y) { pos.push([x, y]); }, strokeText() {}, clearRect() {}, fillRect() {},
    beginPath() {}, moveTo() {}, arcTo() {}, closePath() {}, fill() {}, save() {}, restore() {}, translate() {}, scale() {}, rotate() {}, transform() {},
    createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }) };
  for (const id of ST.ORDER) for (const ls of [undefined, 1, 1.5]) {
    pos.length = 0;
    ST.render(ctx, 'එක දෙක *තුන* හතර පහ', id, { width: 1080, height: 1920, toFM: (s) => s, fonts: {}, active: 1, lineSpacing: ls });
    assert.ok(pos.length > 0, id + ' draws something');
    assert.ok(pos.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]) && p[1] > 0 && p[1] < 1920), id + ' positions are on the frame (lineSpacing ' + ls + ')');
  }
});

test('power words: two levels, click cycle, bigger strongest word, prompts', () => {
  const words = [].concat(...ST.parse('මම *කොළඹ* **දහයකට** යනවා, **ලංකාව**, *a b* c'));
  assert.deepStrictEqual(words.map((w) => w.hl), [0, 1, 2, 0, 2, 1, 1, 0]);
  assert.deepStrictEqual(words.map((w) => w.text), ['මම', 'කොළඹ', 'දහයකට', 'යනවා,', 'ලංකාව,', 'a', 'b', 'c']);
  let t = 'a b c'; const seen = [];
  for (let i = 0; i < 3; i++) { t = ST.toggleWord(t, 1); seen.push(t); }
  assert.deepStrictEqual(seen, ['a *b* c', 'a **b** c', 'a b c']);
  // the strongest word is drawn 20% bigger in P01-P10 when strongBig is on
  const fonts = [];
  const ctx = { set font(v) { fonts.push(v); }, get font() { return fonts[fonts.length - 1]; }, measureText: (x) => ({ width: x.length * 20 }), fillText() {}, strokeText() {}, clearRect() {}, fillRect() {},
    beginPath() {}, moveTo() {}, arcTo() {}, closePath() {}, fill() {}, save() {}, restore() {}, translate() {}, scale() {}, rotate() {}, transform() {}, createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }) };
  const L1 = ST.render(ctx, 'එක **දෙක** තුන', 'P01', { width: 1080, height: 1920, toFM: (s) => s, fonts: {}, strongBig: true });
  const px = L1.words.map((w) => +/(\d+)px/.exec(w.font)[1]);
  assert.ok(Math.abs(px[1] / px[0] - 1.2) < 0.03, 'strongest word bigger');
  const L2 = ST.render(ctx, 'එක **දෙක** තුන', 'P01', { width: 1080, height: 1920, toFM: (s) => s, fonts: {}, strongBig: false });
  assert.strictEqual(L2.words[0].font, L2.words[1].font);
  // prompts
  const mk = require('../js/api.js'); const api = mk(require);
  assert.strictEqual(api.powerPrompt({ powerAmount: 'none' }), '');
  assert.ok(/twist/.test(api.powerPrompt({ powerAmount: 'normal', powerKind: 'story' })));
  assert.ok(/\*\*double asterisks\*\*/.test(api.powerPrompt({ powerAmount: 'more', powerKind: 'facts' })));
  assert.ok(/one line out of three/.test(api.powerPrompt({ powerAmount: 'fewer' })));
  assert.ok(/1 or 2/.test(api.powerPrompt({ markPowerWords: true })), 'old settings still give normal');
});

test('Unicode Sinhala fonts: no FM conversion, and the bundled font ships with K-Cap', () => {
  const ST = require('../js/styles.js'), PR = require('../js/promo.js');
  assert.ok(ST.isFM('FM Ganganee') && ST.isFM('FMAbhaya') && !ST.isFM('Noto Sans Sinhala') && !ST.isFM('Iskoola Pota'));
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'fonts', 'NotoSansSinhala-Bold.ttf')), 'bundled font file');
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'fonts', 'OFL.txt')), 'its licence');
  const ctx = { font: '', measureText: (x) => ({ width: x.length * 20 }), fillText() {}, strokeText() {}, clearRect() {}, fillRect() {},
    beginPath() {}, moveTo() {}, arcTo() {}, closePath() {}, fill() {}, save() {}, restore() {}, translate() {}, scale() {}, rotate() {}, transform() {}, createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }) };
  const opts = (font) => ({ width: 1080, height: 1920, toFM: FM.fromUnicode, fonts: { P01: font, latin: 'Poppins' } });
  assert.strictEqual(ST.render(ctx, 'ආයුබෝවන් hello', 'P01', opts('FM Ganganee')).words[0].draw, FM.fromUnicode('ආයුබෝවන්'));
  const uni = ST.render(ctx, 'ආයුබෝවන් hello', 'P01', opts(ST.BUNDLED_SI)).words;
  assert.strictEqual(uni[0].draw, 'ආයුබෝවන්'); assert.strictEqual(uni[1].draw, 'hello');
  // promo: Unicode Sinhala is drawn word by word (joined letters stay joined), FM letter by letter
  const drawn = [];
  const pctx = Object.assign({}, ctx, { fillText: (t) => drawn.push(t), strokeRect() {}, stroke() {}, arc() {}, rect() {}, clip() {}, drawImage() {}, quadraticCurveTo() {}, lineTo() {}, setLineDash() {}, globalAlpha: 1 });
  const o = Object.assign({}, PR.DEFAULTS, { above: 'ශ්‍රී ලංකාව', below: '', badge: '', fontSi: ST.BUNDLED_SI, toFM: FM.fromUnicode, bg: 'none', textAnim: 'rise' });
  PR.draw(pctx, 1080, 1920, 3.5, o, {});
  assert.ok(drawn.includes('ශ්‍රී') && drawn.includes('ලංකාව'), 'whole words: ' + drawn.slice(0, 6).join(','));
  drawn.length = 0;
  PR.draw(pctx, 1080, 1920, 3.5, Object.assign({}, o, { fontSi: 'FM Ganganee' }), {});
  assert.ok(drawn.length > 4 && drawn.every((d) => d.length <= 1), 'FM text letter by letter');
});

test('hook titles: lines keep every word, picks, all looks draw', () => {
  const KH = require('../js/hooks.js');
  for (const t of ['මේක ඉතා වැදගත්', 'RS 750 ට ගන්න පුළුවන්', 'අද අපි කතා කරන්නේ **ශ්‍රී** ලංකාව ගැන හෙට', 'a b c d e f g h i j k l', 'වල ලස්සනටම Hook **Animations** එක්කම']) {
    const l = KH.autoLines(t);
    assert.ok(KH.sameWords(l, t), t + ' -> ' + l.join(' / '));
    assert.ok(l.length >= 1 && l.length <= 5);
  }
  assert.deepStrictEqual(KH.autoLines('RS 750 ට ගන්න පුළුවන්')[0], 'RS 750 ට', 'one-letter words stay with the word before');
  assert.deepStrictEqual(KH.autoLines('වල ලස්සනටම Hook **Animations** එක්කම')[1], '**Animations**', 'the big word has its own line');
  const caps = [{ start: 0, end: 2, text: 'අද මම *ඔයාලට* කියන්නේ' }, { start: 3, end: 5, text: 'RS 750 ට ගන්න' }, { start: 20, end: 22, text: 'ඇයි මේක ගන්න ඕන?' }, { start: 40, end: 42, text: 'ඔව්' }];
  assert.deepStrictEqual(KH.autoPick(caps, { max: 5 }), [0, 2]);
  // edited caption: old hook lines are not used, the new text is split again
  assert.deepStrictEqual(KH.hookOf({ text: 'අලුත් වචන තුනක්', hook: { lines: ['පරණ', 'වචන'] } }, 0).lines, ['අලුත්', 'වචන', 'තුනක්']);
  const drawn = [];
  const ctx = { font: '', measureText: (t) => ({ width: t.length * 20 }), fillText: (t) => drawn.push(t), clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, arcTo() {}, closePath() {}, fill() {}, save() {}, restore() {},
    translate() {}, scale() {}, rotate() {}, rect() {}, clip() {}, stroke() {}, quadraticCurveTo() {}, globalAlpha: 1 };
  for (const look of KH.ORDER) {
    drawn.length = 0;
    const cap = { start: 0, end: 3, text: 'වල ලස්සනටම Hook **Animations** එක්කම', hook: { look } };
    const hk = KH.hookOf(cap, 0), T = KH.timeline(cap, hk, 1);
    assert.ok(T.lineT.every((t, i) => i === 0 || t > T.lineT[i - 1]), 'lines come one after another');
    KH.draw(ctx, 1920, 1080, 0.01, cap, hk, { fontSi: 'Noto Sans Sinhala', toFM: FM.fromUnicode });
    const early = drawn.length; drawn.length = 0;
    KH.draw(ctx, 1920, 1080, T.out - 0.05, cap, hk, { fontSi: 'Noto Sans Sinhala', toFM: FM.fromUnicode });
    assert.ok(drawn.length > early, look + ': more words once all lines are in');
    assert.ok(drawn.includes('Animations') && drawn.includes('එක්කම'), look);
  }
  assert.ok(KH.THEME_ORDER.every((t) => /^#/.test(KH.theme(t).accent)) && KH.theme('random', 3).accent);
});
