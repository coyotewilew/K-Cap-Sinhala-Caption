#!/usr/bin/env node
/*
 * Adds the K-Cap MCP server to Claude Desktop's settings (claude_desktop_config.json),
 * keeping every other server. Keys come from the environment (K_CAP_SET_ELEVEN, K_CAP_SET_GEMINI);
 * an empty key keeps the one already saved.
 */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');

const server = path.join(__dirname, 'server.js');

/** Where Claude Desktop keeps its settings on this computer (more than one on Windows with the Store app). */
function configDirs() {
  if (process.env.K_CAP_CLAUDE_CONFIG_DIR) return [process.env.K_CAP_CLAUDE_CONFIG_DIR];
  if (process.platform === 'darwin') return [path.join(os.homedir(), 'Library', 'Application Support', 'Claude')];
  if (process.platform !== 'win32') return [path.join(os.homedir(), '.config', 'Claude')];
  const dirs = [path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Claude')];
  // Claude Desktop from the Microsoft Store keeps its settings inside its package folder
  const pk = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Packages');
  try {
    fs.readdirSync(pk).filter((n) => /^Claude_/i.test(n)).forEach((n) => {
      const d = path.join(pk, n, 'LocalCache', 'Roaming', 'Claude');
      if (fs.existsSync(d)) dirs.push(d);
    });
  } catch (e) { /* no Store apps */ }
  return dirs;
}

function writeTo(dir) {
  const file = path.join(dir, 'claude_desktop_config.json');
  let cfg = {};
  if (fs.existsSync(file)) {
    const raw = fs.readFileSync(file, 'utf8');
    try { cfg = raw.trim() ? JSON.parse(raw) : {}; } catch (e) {
      console.error('Your Claude settings file is not valid JSON, so it was left as it is:\n  ' + file + '\nFix or delete it, then run the installer again.');
      return false;
    }
    fs.writeFileSync(file + '.before-k-cap', raw); // backup
  }
  cfg.mcpServers = cfg.mcpServers || {};
  const old = (cfg.mcpServers['k-cap'] && cfg.mcpServers['k-cap'].env) || {};
  const env = {};
  const eleven = process.env.K_CAP_SET_ELEVEN || old.ELEVENLABS_API_KEY;
  const gemini = process.env.K_CAP_SET_GEMINI || old.GEMINI_API_KEY;
  if (eleven) env.ELEVENLABS_API_KEY = eleven;
  if (gemini) env.GEMINI_API_KEY = gemini;
  if (process.env.K_CAP_SET_FFMPEG) env.K_CAP_FFMPEG = process.env.K_CAP_SET_FFMPEG;
  else if (old.K_CAP_FFMPEG) env.K_CAP_FFMPEG = old.K_CAP_FFMPEG;
  cfg.mcpServers['k-cap'] = { command: process.execPath, args: [server], env };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  try { fs.chmodSync(file, 0o600); } catch (e) { /* Windows */ }
  console.log('Added K-Cap to Claude Desktop: ' + file);
  console.log('  ElevenLabs key: ' + (eleven ? 'saved' : 'not set') + ' · Gemini key: ' + (gemini ? 'saved' : 'not set'));
  if (!eleven && !gemini) console.log('  Without a key you can still make captions from an SRT file or your own text, render them and burn them in.');
  return true;
}

const results = configDirs().map(writeTo);
if (!results.some(Boolean)) process.exit(1);
