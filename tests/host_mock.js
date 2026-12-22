// Runs jsx/host.jsx against a minimal mock of Premiere's ExtendScript DOM.
// Run: node tests/host_mock.js
'use strict';
const fs = require('fs'); const vm = require('vm');
const assert0 = require('assert');
const J = (x) => JSON.parse(JSON.stringify(x));
const assert = Object.assign((v, m) => assert0(v, m), assert0, { deepStrictEqual: (a, b, m) => assert0.deepStrictEqual(J(a), J(b), m) });
const TICKS = 254016000000;
function Time() { this.seconds = 0; }
function coll(arr, countName) { arr[countName] = arr.length; return arr; }
function param(name, value) {
  return { displayName: name, value, keys: [], tv: false,
    getValue() { return this.value; }, setValue(v) { this.value = v; },
    isTimeVarying() { return this.tv; }, setTimeVarying(b) { this.tv = b; if (!b) this.keys = []; },
    areKeyframesSupported() { return true; }, addKey(t) { this.keys.push([t, null]); },
    setValueAtKey(t, v) { this.keys.find((k) => k[0] === t)[1] = v; }, setInterpolationTypeAtKey() {},
    setColorValue(a, r, g, b) { this.value = [a, r, g, b]; }, getColorValue() { throw new Error('not colour'); } };
}
function mogrtClip(startSec) {
  const textJSON = JSON.stringify({ textEditValue: 'Title', fontEditValue: ['Arial', 'Arial'], fontSizeEditValue: [60, 40], fontTextRunLength: [3, 2], fontFSBoldValue: [false, true] });
  const mgt = { properties: coll([param('Text', textJSON), param('Stroke Width', 2)], 'numItems') };
  const motion = { matchName: 'AE.ADBE Motion', displayName: 'Motion', properties: coll([param('Position', [0.5, 0.5]), param('Scale', 100), param('Scale Width', 100), param('Uniform Scale', true), param('Rotation', 0)], 'numItems') };
  const opacity = { matchName: 'AE.ADBE Opacity', displayName: 'Opacity', properties: coll([param('Opacity', 100)], 'numItems') };
  const c = { name: 'Graphic', start: { seconds: startSec }, inPoint: { seconds: 0 }, outPoint: { seconds: 5 }, removed: false,
    components: coll([opacity, motion], 'numItems'), getMGTComponent() { return mgt; }, mgt, motion, opacity,
    remove() { this.removed = true; if (this.list) { this.list.splice(this.list.indexOf(this), 1); this.list.numItems = this.list.length; } } };
  let end = { seconds: startSec + 5 };
  Object.defineProperty(c, 'end', { get: () => end, set: (t) => { end = { seconds: t.seconds }; } });
  return c;
}
const old = mogrtClip(1); // existing clip on V2 that should be cleared
const v2clips = coll([old], 'numItems'); old.list = v2clips;
const seq = {
  name: 'S', timebase: String(TICKS / 25), end: String(TICKS * 30), frameSizeHorizontal: 1080, frameSizeVertical: 1920,
  getInPoint() { return '0'; }, getOutPoint() { return '0'; },
  videoTracks: coll([{ name: 'V1', clips: coll([], 'numItems') }, { name: 'V2', clips: v2clips }], 'numTracks'),
  audioTracks: coll([{ name: 'A1', clips: coll([], 'numItems') }], 'numTracks'),
  importMGT(p, ticks, v, a) {
    const c = mogrtClip(Number(ticks) / TICKS);
    const list = this.videoTracks[v].clips; c.list = list; list.push(c); list.numItems = list.length; return c;
  }
};
const ctx = { app: { project: { activeSequence: seq }, version: '25.0' }, Time, File: function (p) { this.exists = true; }, $: { os: 'test' } };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(__dirname + '/../jsx/host.jsx', 'utf8'), ctx);

const info = JSON.parse(ctx.SC_getInfo());
assert.strictEqual(info.sequence.fps, 25);
assert.strictEqual(info.sequence.outPoint, 30);

const pick = JSON.parse(ctx.SC_pickTrack(JSON.stringify({ track: -1, start: 0, end: 4 })));
assert.strictEqual(pick.ok, false, 'V2 is busy and no QE: should fail with a message'); // V1 index 0 is never auto-picked

const args = { mogrt: '/x.mogrt', track: 1, textParam: null, clearRange: { start: 0.5, end: 4 },
  overrides: [{ name: 'Stroke Width', value: 6 }],
  items: [{ index: 0, start: 1.01, end: 2.5, text: 'wdhqfndajka', font: 'FMAbhaya', fontSize: 90,
    keys: { opacity: [[0, 0], [0.3, 100]], scale: [[0, 40], [0.3, 100]], rotation: [], position: [[0, [0.5, 0.86]], [0.3, [0.5, 0.8]]], basePosition: [0.5, 0.8], baseScale: 100 } }] };
const r = JSON.parse(ctx.SC_insertMogrts(JSON.stringify(args)));
assert.strictEqual(r.ok, true, r.error);
assert.strictEqual(r.inserted, 1);
assert.strictEqual(old.removed, true, 'existing clip cleared');
assert.strictEqual(v2clips.length, 1);
const c = v2clips[0];
assert.strictEqual(c.start.seconds, 1.0, 'start snapped to frame');
assert.ok(Math.abs(c.end.seconds - 2.48) < 1e-9 || Math.abs(c.end.seconds - 2.52) < 1e-9, 'end snapped: ' + c.end.seconds);
const t = JSON.parse(c.mgt.properties[0].value);
assert.strictEqual(t.textEditValue, 'wdhqfndajka');
assert.deepStrictEqual(t.fontEditValue, ['FMAbhaya']);
assert.deepStrictEqual(t.fontSizeEditValue, [90]);
assert.deepStrictEqual(t.fontTextRunLength, [11]);
assert.deepStrictEqual(t.fontFSBoldValue, [false]);
assert.strictEqual(c.mgt.properties[1].value, 6, 'override applied');
assert.deepStrictEqual(c.opacity.properties[0].keys, [[0, 0], [0.3, 100]]);
assert.deepStrictEqual(c.motion.properties[0].keys, [[0, [0.5, 0.86]], [0.3, [0.5, 0.8]]]);
assert.strictEqual(c.motion.properties[4].keys.length, 0);

// Sinhala Unicode survives the evalScript escaping used by the panel
const lit = JSON.stringify(JSON.stringify({ track: 1, items: [{ index: 0, text: 'ශ්‍රී ලංකා' }] })).replace(/[\u007f-￿]/g, (ch) => '\\u' + ('0000' + ch.charCodeAt(0).toString(16)).slice(-4));
const u = JSON.parse(vm.runInContext('SC_updateGraphics(' + lit + ')', ctx));
assert.strictEqual(u.updated, 1, u.error);
assert.strictEqual(JSON.parse(c.mgt.properties[0].value).textEditValue, 'ශ්‍රී ලංකා');
const rd = JSON.parse(ctx.SC_readGraphics(JSON.stringify({ track: 1 })));
assert.strictEqual(rd.items.length, 1);
assert.strictEqual(rd.items[0].text, 'ශ්‍රී ලංකා');
const fc = JSON.parse(ctx.SC_findCaptionTrack());
assert.strictEqual(fc.track, 1, 'caption track found on V2');

// ---- nested sequence on A2 is expanded into its own audio clips
function audioItem(name, start, end, inP, outP, pi) {
  return { name, start: { seconds: start }, end: { seconds: end }, inPoint: { seconds: inP }, outPoint: { seconds: outP }, projectItem: pi, getSpeed() { return 1; }, isSpeedReversed() { return false; }, disabled: false };
}
const filePI = (p) => ({ getMediaPath: () => p, isSequence: () => false, nodeId: 'f' + p });
const nestedPI = { getMediaPath: () => '', isSequence: () => true, nodeId: 'nest1' };
const nestedSeq = { projectItem: { nodeId: 'nest1' }, audioTracks: coll([{ isMuted: () => false, clips: coll([
  audioItem('voice.wav', 0, 5, 100, 105, filePI('/a.wav')), audioItem('more.wav', 6, 9, 0, 3, filePI('/b.wav'))], 'numItems') },
  { isMuted: () => true, clips: coll([audioItem('muted.wav', 0, 9, 0, 9, filePI('/m.wav'))], 'numItems') }], 'numTracks') };
ctx.app.project.sequences = coll([nestedSeq], 'numSequences');
seq.audioTracks = coll([{ name: 'A1', clips: coll([], 'numItems') }, { name: 'A2', clips: coll([
  audioItem('Nested Sequence 01', 10, 16, 2, 8, nestedPI),
  audioItem('Graphic', 20, 22, 0, 2, { getMediaPath: () => '', isSequence: () => false })], 'numItems') }], 'numTracks');
const g = JSON.parse(ctx.SC_getClips(JSON.stringify({ mode: 'track', kind: 'audio', track: 1, inOutOnly: false })));
assert.strictEqual(g.ok, true, g.error);
assert.deepStrictEqual(g.clips.map((c) => [c.mediaPath, c.start, c.end, c.inPoint, c.outPoint]), [['/a.wav', 10, 13, 102, 105], ['/b.wav', 14, 16, 0, 2]]);
assert.strictEqual(g.skipped.length, 1);
assert.match(g.skipped[0], /Graphic \(no media file/);
console.log('host mock: all checks passed');
