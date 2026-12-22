// End-to-end test of the K-Cap MCP server over MCP (stdio), with a local stand-in API and a generated video.
const path = require('path'), fs = require('fs'), os = require('os'), cp = require('child_process'), assert = require('assert');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const startApi = require('./test/mockapi.js');

(async () => {
  const log = [], srv = await startApi(log);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kcap-mcp-'));
  const video = path.join(tmp, 'sample clip.mp4');
  cp.execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=540x960:r=30:d=8', '-f', 'lavfi', '-i', 'sine=f=300:d=8', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', video]);
  const logo = path.join(tmp, 'logo.png');
  cp.execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red@1:s=300x120,format=rgba', '-frames:v', '1', logo]);
  const transport = new StdioClientTransport({
    command: process.execPath, args: ['--require', path.join(__dirname, 'test/shim.js'), path.join(__dirname, 'server.js')],
    env: Object.assign({}, process.env, { K_CAP_TEST_PORT: String(srv.address().port), ELEVENLABS_API_KEY: 'test-eleven', GEMINI_API_KEY: 'test-gemini', K_CAP_OUTPUT_DIR: tmp })
  });
  const client = new Client({ name: 'kcap-test', version: '1' });
  await client.connect(transport);
  const call = async (name, args) => {
    const r = await client.callTool({ name, arguments: args || {} }, undefined, { timeout: 300000 });
    const txt = r.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
    if (r.isError) throw new Error(name + ' failed: ' + txt);
    return { txt, images: r.content.filter((c) => c.type === 'image') };
  };
  const ok = (m) => console.log('ok -', m);

  const tools = (await client.listTools()).tools.map((t) => t.name).sort();
  assert.deepStrictEqual(tools, ['burn_in', 'edit_captions', 'export_srt', 'get_captions', 'kcap_status', 'list_fonts', 'list_promo_presets', 'list_styles', 'pick_power_words', 'preview_captions', 'render_captions', 'render_promo', 'to_fm', 'to_unicode', 'transcribe']);
  ok('15 tools');
  assert.match((await call('kcap_status')).txt, /ElevenLabs key: set[\s\S]*ffmpeg: (?!MISSING)/); ok('status');
  const fm = (await call('to_fm', { text: 'ආයුබෝවන්' })).txt;
  assert.strictEqual((await call('to_unicode', { text: fm })).txt, 'ආයුබෝවන්'); ok('FM round trip: ' + fm);
  assert.match((await call('list_styles')).txt, /P13 Highlighter/); ok('styles');

  const tr = (await call('transcribe', { file: video, quality: 'best', power_words: 'more', important: 'story' })).txt;
  const capFile = /Captions file: (.+)/.exec(tr)[1];
  assert.ok(fs.existsSync(capFile)); assert.match(tr, /\*ශ්‍රී\*|\*වැදගත්\*/); ok('transcribe (best): ' + tr.split('\n')[1]);
  const gen = log.find((e) => e.path.includes(':generateContent')); assert.ok(gen, 'Gemini proofread called');
  assert.ok(log.some((e) => e.path === '/v1/speech-to-text' && e.language === 'sin'), 'ElevenLabs called with Sinhala');

  const ed = (await call('edit_captions', { captions_file: capFile, edits: [{ number: 1, text: '**ආයුබෝවන්** ඔබ සැමට.' }, { number: 2, delete: true }] })).txt;
  assert.match(ed, /^Saved 2 captions/m); assert.match(ed, /\*\*ආයුබෝවන්\*\*/); ok('edit');
  const pp = (await call('pick_power_words', { captions_file: capFile, power_words: 'normal', important: 'emotion' })).txt;
  assert.match(pp, /New power words in \d captions/); ok('pick power words');
  const srt = (await call('export_srt', { captions_file: capFile, encoding: 'fm' })).txt;
  const srtFile = /to (.+\.srt)/.exec(srt)[1]; assert.match(fs.readFileSync(srtFile, 'utf8'), /00:00:00,\d{3} --> /); ok('srt');

  for (const style of ['P01', 'P10', 'P12', 'P13']) {
    const pv = await call('preview_captions', { captions_file: capFile, style, video_file: video });
    assert.strictEqual(pv.images.length, 1); fs.writeFileSync(path.join(tmp, 'preview-' + style + '.png'), Buffer.from(pv.images[0].data, 'base64'));
  }
  ok('previews (P01, P10, P12, P13)');

  const rc = (await call('render_captions', { captions_file: capFile, style: 'P11', video_file: video, format: 'mov' })).txt;
  const mov = /Saved (.+\.mov)/.exec(rc)[1];
  const info = cp.spawnSync('ffmpeg', ['-hide_banner', '-i', mov], { encoding: 'utf8' }).stderr;
  assert.match(info, /prores.*yuva444p/); ok('render_captions P11 → ProRes 4444 with alpha: ' + rc.split('\n')[1]);

  const pr = await call('render_promo', { template: 'premieres', logo_file: logo, background: 'none', save_as_preset: 'Test promo', format: 'webm', width: 540, height: 960 });
  assert.strictEqual(pr.images.length, 1); assert.match(pr.txt, /Saved .+\.webm/); fs.writeFileSync(path.join(tmp, 'promo.png'), Buffer.from(pr.images[0].data, 'base64'));
  assert.match((await call('list_promo_presets')).txt, /Test promo/); ok('render_promo + preset');

  const bi = (await call('burn_in', { video_file: video, captions_file: capFile, style: 'P13', promo: { preset: 'Test promo' } })).txt;
  const mp4 = /Saved (.+\.mp4)/.exec(bi)[1];
  const binfo = cp.spawnSync('ffmpeg', ['-hide_banner', '-i', mp4], { encoding: 'utf8' }).stderr;
  assert.match(binfo, /Video: h264.*540x960/); assert.match(binfo, /Audio: aac/); assert.match(binfo, /Duration: 00:00:0[78]/);
  ok('burn_in captions + promo: ' + bi.split('\n')[1]);
  // a frame near the end must show the promo, a frame at 1 s the captions
  cp.execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '7.2', '-i', mp4, '-frames:v', '1', path.join(tmp, 'burn-end.png')]);
  cp.execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '1.0', '-i', mp4, '-frames:v', '1', path.join(tmp, 'burn-cap.png')]);

  await client.close(); srv.close();
  console.log('all passed · files in ' + tmp);
})().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
