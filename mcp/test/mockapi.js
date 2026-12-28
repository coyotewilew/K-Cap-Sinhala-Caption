// Test-only local stand-in for ElevenLabs and Gemini (no network, no real keys). Strict about the things the real APIs check.
const http = require('http');
module.exports = function start(log) {
  const words = process.env.WORDSET === '2' ? 'මෙයා අරගෙන එන්නේ . එකකොට මේ travelling bag එක'.split(' ') : 'ආයුබෝවන් ඔබ සැමට . අද අපි කතා කරන්නේ ශ්‍රී ලංකාව ගැන . මේක ඉතා වැදගත් කාර්යයක්'.split(' ');
  const srv = http.createServer((req, res) => {
    const chunks = []; req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks); const send = (s, o, h) => { res.writeHead(s, Object.assign({ 'Content-Type': 'application/json' }, h || {})); res.end(JSON.stringify(o)); };
      const entry = { method: req.method, host: req.headers.host, path: req.url, bytes: body.length }; log.push(entry);
      if (req.url === '/v1/speech-to-text') {
        if (!req.headers['xi-api-key']) return send(401, { detail: { message: 'Missing API key' } });
        if (Number(req.headers['content-length']) !== body.length) return send(400, { detail: 'Content-Length mismatch' });
        const txt = body.toString('latin1'); entry.fields = [...txt.matchAll(/name="([^"]+)"(?:; filename="([^"]*)")?\r\n(?:Content-Type: ([^\r]+)\r\n)?\r\n/g)].map((m) => m[1] + (m[3] ? ':' + m[3] : ''));
        const lang = (txt.match(/name="language_code"\r\n\r\n([^\r]+)/) || [])[1]; entry.language = lang;
        const out = []; let t = 0.4; let first = true;
        for (const w of words) { if (w === '.') { out[out.length - 1].text += '.'; t += 0.6; continue; } if (!first) out.push({ text: ' ', start: t, end: t, type: 'spacing' }); first = false; out.push({ text: w, start: +t.toFixed(2), end: +(t + 0.42).toFixed(2), type: 'word' }); t += 0.5; }
        return send(200, { language_code: 'sin', language_probability: 0.97, text: '', words: out });
      }
      if (req.url === '/v1/models') return req.headers['xi-api-key'] ? send(200, [{ model_id: 'scribe_v2' }]) : send(401, {});
      if (req.url.startsWith('/v1beta/models?')) return send(200, { models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] }] });
      if (req.url.startsWith('/upload/v1beta/files')) return send(200, {}, { 'x-goog-upload-url': 'https://generativelanguage.googleapis.com/upload/session/s1' });
      if (req.url === '/upload/session/s1') return send(200, { file: { name: 'files/f1', uri: 'https://generativelanguage.googleapis.com/v1beta/files/f1', mimeType: 'audio/mpeg', state: 'ACTIVE' } });
      if (req.url.includes(':generateContent')) {
        const r = JSON.parse(body.toString());
        const prompt = r.contents[0].parts.map((p) => p.text || '').join('');
        if (prompt.includes('"hook title"')) {
          const arr = JSON.parse(prompt.slice(prompt.lastIndexOf('\n[') + 1));
          const w = arr[0].text.split(' ');
          return send(200, { candidates: [{ content: { parts: [{ text: JSON.stringify({ hooks: [{ n: 1, lines: [w.slice(0, 1).join(' '), '**' + w.slice(1).join(' ') + '**'], look: 'tag' }, { n: 99, lines: ['x'] }] }) }] } }] });
        }
        if (prompt.includes('Only add power-word marks')) {
          const arr = JSON.parse(prompt.slice(prompt.lastIndexOf('\n[') + 1));
          return send(200, { candidates: [{ content: { parts: [{ text: JSON.stringify({ lines: arr.map((x, i) => { const w = x.text.split(' '); if (i % 2 === 0) w[0] = '**' + w[0] + '**'; else if (w.length > 1) w[1] = '*' + w[1] + '*'; return w.join(' '); }) }) }] } }] });
        }
        if (prompt.includes('numbered subtitle lines')) {
          const arr = JSON.parse(prompt.slice(prompt.lastIndexOf('[')));
          return send(200, { candidates: [{ content: { parts: [{ text: JSON.stringify({ lines: arr.map((x) => prompt.includes("Mark power words") ? x.text.replace(/(ශ්‍රී ලංකාව|වැදගත්)/, "*$1*") : x.text) }) }] } }] });
        }
        return send(200, { candidates: [{ content: { parts: [{ text: JSON.stringify({ segments: [{ start: 0.4, end: 2.2, text: 'ආයුබෝවන් ඔබ සැමට.' }, { start: 2.8, end: 5.5, text: 'අද අපි කතා කරන්නේ ශ්‍රී ලංකාව ගැන.' }] }) }] } }] });
      }
      if (req.method === 'DELETE') return send(200, {});
      send(404, { error: { message: 'not found ' + req.url } });
    });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
};
