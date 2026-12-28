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
  assert.deepStrictEqual(tools, ['burn_in', 'edit_captions', 'export_srt', 'get_captions', 'import_captions', 'kcap_status', 'list_fonts', 'list_promo_presets', 'list_styles', 'pick_power_words', 'preview_captions', 'render_captions', 'render_promo', 'set_hooks', 'to_fm', 'to_unicode', 'transcribe']);
  ok('17 tools');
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

  // hook titles: Gemini picks caption 1 (a wrong number is dropped), then a hook is set by hand and previewed
  const hk = (await call('set_hooks', { captions_file: capFile, mode: 'auto' })).txt;
  assert.match(hk, /1 hook title \(picked by Gemini\):\n1\. .+ \/ \*\*/); ok('set_hooks auto: ' + hk.split('\n')[1]);
  const hk2 = (await call('set_hooks', { captions_file: capFile, mode: 'set', hooks: [{ number: 2, look: 'banner' }, { number: 1, lines: ['wrong words'] }] })).txt;
  assert.match(hk2, /other words than the caption/); assert.match(hk2, /2 hook titles/); ok('set_hooks set');
  assert.match((await call('get_captions', { captions_file: capFile })).txt, /⚡/); ok('hooks listed');
  const hp = await call('preview_captions', { captions_file: capFile, number: 2, video_file: video, hook_theme: 'lime', english_italic: true });
  assert.strictEqual(hp.images.length, 1); fs.writeFileSync(path.join(tmp, 'preview-hook.png'), Buffer.from(hp.images[0].data, 'base64')); ok('hook preview');
  const hf = await call('preview_captions', { captions_file: capFile, number: 1, video_file: video, hook_font_english: 'DejaVu Serif', hook_font_sinhala: 'No Such Font' });
  assert.match(hf.txt, /Hook font No Such Font is not on this computer; the hooks used Noto Sans Sinhala/); fs.writeFileSync(path.join(tmp, 'preview-hook-fonts.png'), Buffer.from(hf.images[0].data, 'base64'));
  ok('hook fonts (missing one falls back)');
  const rh = (await call('render_captions', { captions_file: capFile, style: 'P01', video_file: video, format: 'webm', hook_side: 'center' })).txt;
  assert.match(rh, /Saved .+\.webm/); ok('render with hooks');
  // a frame inside hook 1 must have hook pixels (alpha) in the top half, where captions never are
  const webm = /Saved (.+\.webm)/.exec(rh)[1], hpng = path.join(tmp, 'hook-frame.png');
  cp.execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-c:v', 'libvpx-vp9', '-ss', '1.6', '-i', webm, '-frames:v', '1', hpng]);
  const { loadImage, createCanvas } = require('@napi-rs/canvas');
  const himg = await loadImage(hpng), cv = createCanvas(himg.width, himg.height), cx = cv.getContext("2d"); cx.drawImage(himg, 0, 0);
  const d = cx.getImageData(0, 0, himg.width, Math.round(himg.height * 0.55)).data; let on = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 128) on++;
  assert.ok(on > 500, 'hook drawn (' + on + ' pixels)'); ok('hook frame has the title: ' + on + ' pixels');
  await call('set_hooks', { captions_file: capFile, mode: 'clear' });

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

  await client.close();

  // ---- a new user: no keys, no FM fonts, empty home folder
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kcap-home-'));
  const fresh = async (keys) => {
    const env = Object.assign({}, process.env, { HOME: home, USERPROFILE: home, K_CAP_TEST_PORT: String(srv.address().port), K_CAP_OUTPUT_DIR: path.join(home, 'out') }, keys);
    delete env.ELEVENLABS_API_KEY; delete env.GEMINI_API_KEY; Object.assign(env, keys);
    const c = new Client({ name: 'kcap-fresh', version: '1' });
    await c.connect(new StdioClientTransport({ command: process.execPath, args: ['--require', path.join(__dirname, 'test/shim.js'), path.join(__dirname, 'server.js')], env }));
    return c;
  };
  const c2 = await fresh({});
  const call2 = async (name, args) => { const r = await c2.callTool({ name, arguments: args || {} }, undefined, { timeout: 300000 }); return { err: !!r.isError, txt: r.content.filter((x) => x.type === 'text').map((x) => x.text).join('\n'), images: r.content.filter((x) => x.type === 'image') }; };
  const st = await call2('kcap_status');
  assert.match(st.txt, /aistudio\.google\.com/); assert.match(st.txt, /Noto Sans Sinhala/); ok('status without keys explains where to get them');
  const t0 = await call2('transcribe', { file: video });
  assert.ok(t0.err); assert.match(t0.txt, /aistudio\.google\.com[\s\S]*elevenlabs\.io[\s\S]*import_captions/); ok('transcribe without keys: clear help');
  assert.match((await call2('list_fonts')).txt, /^Noto Sans Sinhala \(comes with K-Cap/); ok('list_fonts offers the built-in Sinhala font');
  const im = await call2('import_captions', { text: 'ආයුබෝවන් ඔබ සැමට\nඅද අපි *ශ්‍රී ලංකාව* ගැන කතා කරමු\n**පුදුම** වැඩක්', video_file: video, style: 'P10' });
  assert.ok(!im.err, im.txt); const capFile2 = /Captions file: (.+)/.exec(im.txt)[1]; assert.match(im.txt, /spread over 8\.0 s/); ok('import_captions from text, no key: ' + im.txt.split('\n')[1].slice(0, 40));
  const srtIn = await call2('import_captions', { srt_text: '1\n00:00:00,500 --> 00:00:02,000\nHello *everyone*\n\n2\n00:00:02,200 --> 00:00:04,000\nwelcome back\n' });
  assert.ok(!srtIn.err, srtIn.txt); assert.match(srtIn.txt, /2 captions from the SRT timing/); ok('import_captions from SRT');
  const pv2 = await call2('preview_captions', { captions_file: capFile2, style: 'P10', video_file: video });
  assert.ok(!pv2.err, pv2.txt); assert.match(pv2.txt, /drawn with Noto Sans Sinhala/); fs.writeFileSync(path.join(tmp, 'fresh-P10.png'), Buffer.from(pv2.images[0].data, 'base64'));
  const pvEn = await call2('preview_captions', { text: 'Hello *everyone* welcome back', style: 'P01' });
  assert.ok(!/Sinhala/.test(pvEn.txt), 'no Sinhala font note for English captions: ' + pvEn.txt); ok('font notes only for text that needs them');
  const bi2 = await call2('burn_in', { video_file: video, captions_file: capFile2, style: 'P13' });
  assert.ok(!bi2.err, bi2.txt); const mp42 = /Saved (.+\.mp4)/.exec(bi2.txt)[1];
  cp.execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '3.5', '-i', mp42, '-frames:v', '1', path.join(tmp, 'fresh-burn.png')]); ok('burn-in with no keys and no FM font');
  await c2.close();
  // only a Gemini key: "auto" picks Gemini on its own
  const c3 = await fresh({ GEMINI_API_KEY: 'test-gemini' });
  const r3 = await c3.callTool({ name: 'transcribe', arguments: { file: video } }, undefined, { timeout: 300000 });
  assert.ok(!r3.isError, r3.content[0].text); assert.match(r3.content[0].text, /Quality: gemini \(the best the saved keys allow\)/); ok('auto quality with only a Gemini key');
  await c3.close();
  srv.close();
  console.log('all passed · files in ' + tmp);
})().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
