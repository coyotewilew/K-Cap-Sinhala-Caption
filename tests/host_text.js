// MOGRT text setting against the template behaviours seen in different Premiere versions.
// Run: node tests/host_text.js
'use strict';
const fs = require('fs'); const vm = require('vm'); const assert = require('assert');
const TICKS = 254016000000;
const coll = (a, n) => { a[n] = a.length; return a; };
function param(name, value, accept) {
  return { displayName: name, value, getValue() { return this.value; },
    setValue(v) { if (!accept || accept(v)) this.value = v; }, setTimeVarying() {}, isTimeVarying() { return false; }, areKeyframesSupported() { return true; }, addKey() {}, setValueAtKey() {}, setInterpolationTypeAtKey() {} };
}
function run(params) {
  const mgt = { properties: coll(params, 'numItems') };
  const list = coll([], 'numItems');
  const seq = { timebase: String(TICKS / 30), end: String(TICKS * 30), getInPoint: () => '0', getOutPoint: () => '0',
    videoTracks: coll([{ clips: coll([], 'numItems') }, { clips: list }], 'numTracks'), audioTracks: coll([], 'numTracks'),
    importMGT(p, t) { const c = { name: 'G', start: { seconds: Number(t) / TICKS }, inPoint: { seconds: 0 }, outPoint: { seconds: 5 }, end: { seconds: 5 }, components: coll([], 'numItems'), getMGTComponent: () => mgt,
      remove() { list.splice(list.indexOf(c), 1); list.numItems = list.length; } }; list.push(c); list.numItems = list.length; return c; } };
  const ctx = { app: { project: { activeSequence: seq } }, Time: function () { this.seconds = 0; }, File: function () { this.exists = true; }, $: {} };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(__dirname + '/../jsx/host.jsx', 'utf8'), ctx);
  const r = JSON.parse(ctx.SC_insertMogrts(JSON.stringify({ mogrt: '/x.mogrt', track: 1, items: [{ index: 0, start: 1, end: 2, text: 'ආයුබෝවන් ලංකා' }], stopOnTextError: true })));
  return { r, list, params };
}
const T = 'ආයුබෝවන් ලංකා';

// A: classic Premiere JSON
let x = run([param('Text', JSON.stringify({ textEditValue: 'Your Title Here', fontTextRunLength: [15], fontEditValue: ['Arial'] }))]);
assert.strictEqual(x.r.inserted, 1); assert.strictEqual(JSON.parse(x.params[0].value).textEditValue, T);

// B: nested format with "mText"
x = run([param('Text', JSON.stringify({ mTextParam: { mStyleSheet: { mFontName: 'Arial', mRunLengths: [15] }, mText: 'Your Title Here' } }))]);
assert.strictEqual(x.r.inserted, 1); assert.strictEqual(JSON.parse(x.params[0].value).mTextParam.mText, T);
assert.deepStrictEqual(JSON.parse(x.params[0].value).mTextParam.mStyleSheet.mRunLengths, [T.length]);

// C: JSON param that ignores JSON writes but accepts plain text
x = run([param('Text', JSON.stringify({ textEditValue: 'Your Title Here' }), (v) => v.charAt(0) !== '{')]);
assert.strictEqual(x.r.inserted, 1); assert.strictEqual(x.params[0].value, T);

// D: After Effects template: a font menu before the source text; the font must stay untouched
x = run([param('Font', 'Arial'), param('Source Text', 'Your Title Here')]);
assert.strictEqual(x.r.inserted, 1); assert.strictEqual(x.params[0].value, 'Arial'); assert.strictEqual(x.params[1].value, T);

// E: nothing works: stop, remove the test clip, explain why
x = run([param('Text', JSON.stringify({ textEditValue: 'Your Title Here' }), () => false)]);
assert.strictEqual(x.r.ok, false); assert.match(x.r.error, /^TEXT_NOT_SET: .*"Text" = \{"textEditValue"/); assert.strictEqual(x.list.length, 0);
console.log('host text: all 5 template behaviours pass');
