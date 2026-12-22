/*
 * Sinhala Unicode <-> FM legacy font converter (FM Abhaya, FM Malithi, FM Bindumathi,
 * FM Ganganee, FM Emanee, FM Derana ... every font that uses the "FM" keyboard layout).
 *
 * Adapted from legacy-fonts-to-unicode/src/fmabhaya.ts (c) 2026 Osama Mumtaz, MIT,
 * whose glyph table comes from Pandukabhaya (c) 2024 akuruAI, MIT, a cleaned-up version
 * of the UCSC LTRL converter (npm "sinhala-unicode-coverter", Janaka Chathuranga, MIT).
 *
 *   Permission is hereby granted, free of charge, to any person obtaining a copy of this
 *   software and associated documentation files (the "Software"), to deal in the Software
 *   without restriction, including without limitation the rights to use, copy, modify,
 *   merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
 *   permit persons to whom the Software is furnished to do so, subject to the following
 *   conditions: The above copyright notice and this permission notice shall be included in
 *   all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS",
 *   WITHOUT WARRANTY OF ANY KIND.
 *
 * Changes: plain script (no ES modules) usable from a CEP panel and from Node; the
 * zero-width joiner is removed from FM output, because FM fonts have no glyph for it.
 */
(function (root, factory) {
  var api = factory();
  // always set the page global: CEP's Node context also defines `module`
  root.FMConvert = api;
  if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var ZWJ = '‍';
  var KOMBU = '';   // kombuva typed before its consonant
  var REPAYA = '';  // repaya typed after its consonant
  var SANYAKA = ''; // the ` prefix glyph
  var AL = '්';
  var JOIN = AL + ZWJ;

  function assign(target) {
    for (var i = 1; i < arguments.length; i++) {
      var src = arguments[i];
      for (var k in src) if (Object.prototype.hasOwnProperty.call(src, k)) target[k] = src[k];
    }
    return target;
  }
  function replaceAll(s, find, sub) { return s.split(find).join(sub); }

  var CONSONANTS = {
    l: 'ක', L: 'ඛ', '.': 'ග', '>': 'ඝ', X: 'ඞ', 'Õ': 'ඟ', p: 'ච', P: 'ඡ', c: 'ජ', '®': 'ඣ',
    '[': 'ඤ', 'Ø': 'ඤ', '{': 'ඥ', '×': 'ඥ', g: 'ට', G: 'ඨ', v: 'ඩ', V: 'ඪ', K: 'ණ', '~': 'ඬ',
    ';': 'ත', ':': 'ථ', o: 'ද', O: 'ධ', k: 'න', '|': 'ඳ', m: 'ප', M: 'ඵ', n: 'බ', N: 'භ',
    u: 'ම', U: 'ඹ', h: 'ය', r: 'ර', ',': 'ල', j: 'ව', Y: 'ශ', I: 'ෂ', i: 'ස', y: 'හ',
    '<': 'ළ', '*': 'ෆ'
  };

  var TO_UNICODE = assign({}, CONSONANTS, {
    w: 'අ', b: 'ඉ', B: 'ඊ', W: 'උ', R: 'ඍ', 'Ì': 'ඏ', 'Ï': 'ඐ', t: 'එ', T: 'ඔ', '´': 'ඕ',
    '`': SANYAKA, CO: 'ඣ', '\\': 'ඳ',
    C: 'ක' + JOIN, F: 'ත' + JOIN, J: 'න' + JOIN, 'Ë': 'ක' + JOIN + 'ෂ', '†': 'ත' + JOIN + 'ථ',
    '…': 'ත' + JOIN + 'ව', '‡': 'න' + JOIN + 'ද', '„': 'ද' + JOIN + 'ව', 'Š': 'ද' + JOIN + 'ධ',
    'ø': 'ද' + JOIN + 'ර', 'ˆ': 'න' + JOIN + 'දා', '‹': 'ද' + JOIN + 'ධි', '‰': 'ද' + JOIN + 'වි',
    '“': 'ර' + JOIN + 'ණ', '›': 'ශ' + JOIN + 'රී',
    H: JOIN + 'ය', '%': JOIN + 'ර', _: REPAYA, 'œ': JOIN + 'ය' + REPAYA, '¾': 'ර' + AL,
    f: KOMBU, a: AL, A: AL, d: 'ා', e: 'ැ', E: 'ෑ', s: 'ි', S: 'ී', q: 'ු', '=': 'ු', Q: 'ූ',
    '+': 'ූ', D: 'ෘ', '!': 'ෟ', x: 'ං', '#': 'ඃ', '½': 'ඃ', ' ‘': 'ි', ' ’': 'ී',
    re: 'රු', rE: 'රූ', '/': 'රැ', '?': 'රෑ',
    '¢': 'ඳි', '£': 'ඳී', '§': 'දී', '¨': 'ලු', 'ª': 'ඳූ', '¯': 'ඣි', 'ˉ': 'ඣි', '°': 'ඣී',
    '±': 'දැ', 'À': 'ඨි', 'Á': 'ඨී', 'Â': 'ඡී', 'Ä': 'ඛ්', 'Å': 'ඛි', 'Æ': 'ලූ', 'Ç': 'ඛී',
    'È': 'දි', 'É': 'ච්', 'Ê': 'ජ්', 'Í': 'රී', 'Î': 'ඪි', 'Ð': 'ඪී', 'Ñ': 'චි', 'Ò': 'ථී',
    'Ó': 'ථි', 'Ô': 'ජී', 'Ö': 'චී', 'Ù': 'ඞ්', 'Ú': 'ඵී', 'Ü': 'ට්', 'Ý': 'ඵි', 'Þ': 'දා',
    'ß': 'රි', 'à': 'ටී', 'á': 'ටි', 'â': 'ඩ්', 'ã': 'ඞී', 'ä': 'ඩි', 'å': 'ඬ්', 'ç': 'ඬි',
    'è': 'ධ්', 'é': 'ඬී', 'ê': 'ධි', 'ë': 'ධී', 'ì': 'බි', 'í': 'බ්', 'î': 'බී', 'ï': 'ම්',
    'ð': 'ජි', 'ñ': 'මි', 'ò': 'ඹ්', 'ó': 'මී', 'ô': 'ඹි', 'õ': 'ව්', 'ö': 'ඹී', '÷': 'ඳු',
    'ù': 'වී', 'ú': 'වි', 'û': 'ඤු', 'ü': 'ඤූ', 'ý': 'ඡි', 'þ': 'ඡ්', 'ÿ': 'දු', '¥': 'දූ', 'ƒ': 'ඳැ',
    'Œ': 'ණී', '‚': 'ණි', '¿': 'ළු',
    "'": '.', '"': ',', '$': '/', '&': ')', '(': ':', ')': '*', '@': '?', ']': '%', '^': '(',
    '}': '=', '¦': ';', 'æ': '!', '¬': '+', '«': '×', '∙': '×', '­': '÷', '−': '÷',
    '¡': '•', '²': '•', '¤': '–', '³': '⋆', '˜': '"', '—': '"', '™': '{', 'š': '}', Z: '’',
    z: '‘', '•': 'x', 'µ': 'i', '¶': 'v', '¸': 'I', '¹': 'V', 'º': 'X'
  });

  var KEYS = Object.keys(TO_UNICODE).sort(function (a, b) { return b.length - a.length; });
  var TOKEN = new RegExp(KEYS.map(function (k) { return k.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&'); }).join('|'), 'g');

  var CP1252 = {
    0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡', 0x88: 'ˆ', 0x89: '‰',
    0x8a: 'Š', 0x8b: '‹', 0x8c: 'Œ', 0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•',
    0x96: '–', 0x97: '—', 0x98: '˜', 0x99: '™', 0x9a: 'š', 0x9b: '›', 0x9c: 'œ'
  };

  var CONS = 'ක-ෆ';
  var SIGNS = '්ා-ෟෲෳ';
  var CLUSTER = '[' + CONS + '](?:' + JOIN + '[' + CONS + '])*';
  var PREFIXED = {
    'ග': 'ඟ', 'ජ': 'ඦ', 'ඡ': 'ඦ', 'ඩ': 'ඬ', 'ද': 'ඳ', 'ධ': 'ද' + JOIN + 'ධ', 'ව': 'ද' + JOIN + 'ව', 'ඨ': 'ට' + JOIN + 'ඨ'
  };
  var REORDER = [
    [new RegExp('([' + SIGNS + ']+)(' + JOIN + '[යර])', 'g'), '$2$1'],
    [new RegExp('(' + CLUSTER + ')([' + SIGNS + 'ංඃ]*)' + REPAYA, 'g'), 'ර' + JOIN + '$1$2'],
    [new RegExp(KOMBU + KOMBU + '(' + CLUSTER + ')', 'g'), '$1ෛ'],
    [new RegExp(KOMBU + '(' + CLUSTER + ')', 'g'), '$1ෙ'],
    [new RegExp(KOMBU + 'එ', 'g'), 'ඓ']
  ];
  var COMPOSE = [
    ['ෘෘ', 'ෲ'], ['අා', 'ආ'], ['අැ', 'ඇ'], ['අෑ', 'ඈ'], ['උෟ', 'ඌ'], ['ඍෘ', 'ඎ'],
    ['එ' + AL, 'ඒ'], ['ඔෟ', 'ඖ'], ['ඔ' + AL, 'ඕ']
  ];

  /** FM-family text -> Sinhala Unicode (NFC). */
  function toUnicode(s) {
    var t = String(s).replace(/[\u0080-\u009f]/g, function (c) { return CP1252[c.charCodeAt(0)] || c; });
    t = t.replace(TOKEN, function (k) { return TO_UNICODE[k]; });
    t = t.replace(new RegExp(SANYAKA + '([' + CONS + ']?)', 'g'), function (_, c) { return PREFIXED[c] || ('`' + c); });
    for (var i = 0; i < REORDER.length; i++) t = t.replace(REORDER[i][0], REORDER[i][1]);
    t = replaceAll(replaceAll(t, KOMBU, 'ෙ'), REPAYA, '');
    for (var j = 0; j < COMPOSE.length; j++) t = replaceAll(t, COMPOSE[j][0], COMPOSE[j][1]);
    return t.normalize('NFC');
  }

  function invert(m) {
    var out = {};
    Object.keys(m).forEach(function (k) { if (!(m[k] in out)) out[m[k]] = k; });
    return out;
  }
  var CONS_KEY = assign(invert(CONSONANTS), { 'ඟ': '`.', 'ඦ': '`P', 'ඣ': '®' });
  var VOWEL_KEY = {
    'අ': 'w', 'ආ': 'wd', 'ඇ': 'we', 'ඈ': 'wE', 'ඉ': 'b', 'ඊ': 'B', 'උ': 'W', 'ඌ': 'W!',
    'ඍ': 'R', 'ඎ': 'RD', 'ඏ': 'Ì', 'ඐ': 'Ï', 'එ': 't', 'ඒ': 'ta', 'ඓ': 'ft', 'ඔ': 'T',
    'ඕ': '´', 'ඖ': 'T!'
  };
  var SIGN_KEY = {
    '්': 'a', 'ා': 'd', 'ැ': 'e', 'ෑ': 'E', 'ි': 's', 'ී': 'S', 'ු': 'q', 'ූ': 'Q', 'ෘ': 'D',
    'ෲ': 'DD', 'ෟ': '!', 'ං': 'x', 'ඃ': '#'
  };
  var LIGATURE = {};
  Object.keys(TO_UNICODE).forEach(function (k) {
    var v = TO_UNICODE[k];
    if (k.length === 1 && /^[ක-ෆ][්ැ-ූ]$/.test(v) && 'Þ±ƒˉ¥'.indexOf(k) < 0) LIGATURE[v] = k;
  });
  assign(LIGATURE, {
    'රු': 're', 'රූ': 'rE', 'රැ': '/', 'රෑ': '?',
    'කු': 'l=', 'කූ': 'l+', 'ගු': '.=', 'ගූ': '.+', 'තු': ';=', 'තූ': ';+'
  });
  var CONJUNCT = {};
  CONJUNCT['ක' + JOIN + 'ෂ'] = 'CI'; CONJUNCT['ක' + JOIN + 'ව'] = 'Cj'; CONJUNCT['ත' + JOIN + 'ථ'] = '†';
  CONJUNCT['ත' + JOIN + 'ව'] = '…'; CONJUNCT['න' + JOIN + 'ද'] = '‡'; CONJUNCT['න' + JOIN + 'ධ'] = 'JO';
  CONJUNCT['ද' + JOIN + 'ව'] = '„'; CONJUNCT['ද' + JOIN + 'ධ'] = 'Š'; CONJUNCT['ට' + JOIN + 'ඨ'] = '`G';
  CONJUNCT['ද' + JOIN + 'ර'] = 'ø';
  var HALF = { 'ක': 'C', 'ත': 'F', 'න': 'J' };
  var PUNCT_KEY = {
    '.': "'", ',': '"', '/': '$', ')': '&', ':': '(', '*': ')', '?': '@', '%': ']', '(': '^',
    '=': '}', ';': '¦', '!': 'æ', '+': '¬', '×': '«', '÷': '­', '•': '¡', '–': '¤',
    '⋆': '³', '"': '˜', '“': '˜', '”': '˜', '{': '™', '}': 'š', '‘': 'z', '’': 'Z'
  };

  function isCons(c) { return c !== undefined && c >= 'ක' && c <= 'ෆ'; }
  function endsWith(s, x) { return s.slice(s.length - x.length) === x; }
  function startsAt(s, x, i) { return s.substr(i, x.length) === x; }

  function clusterToFM(cons) {
    var out = CONS_KEY[cons[0]] || cons[0];
    for (var i = 1; i < cons.length; i++) {
      var prev = cons[i - 1], c = cons[i];
      var prevKey = CONS_KEY[prev] || prev;
      var pair = CONJUNCT[prev + JOIN + c];
      if (pair && endsWith(out, prevKey)) out = out.slice(0, out.length - prevKey.length) + pair;
      else if (c === 'ය') out += 'H';
      else if (c === 'ර') out += '%';
      else if (HALF[prev] && endsWith(out, prevKey)) out = out.slice(0, out.length - prevKey.length) + HALF[prev] + CONS_KEY[c];
      else out += 'a' + CONS_KEY[c];
    }
    return out;
  }
  function signsToFM(signs) { return signs.split('').map(function (c) { return SIGN_KEY[c] || c; }).join(''); }

  /** Sinhala Unicode -> FM-family keystrokes (type the result with an FM font). */
  function fromUnicode(s) {
    var t = String(s).normalize('NFD');
    var out = '', i = 0;
    while (i < t.length) {
      var ch = t[i];
      if (startsAt(t, 'ශ' + JOIN + 'රී', i)) { out += '›'; i += 5; continue; }
      if (!isCons(ch)) {
        out += VOWEL_KEY[ch] || SIGN_KEY[ch] || PUNCT_KEY[ch] || (ch === ZWJ ? '' : ch);
        i++; continue;
      }
      var repaya = false;
      if (ch === 'ර' && startsAt(t, JOIN, i + 1) && isCons(t[i + 3]) && t[i + 3] !== 'ය') { repaya = true; i += 3; }
      var cons = [t[i++]];
      while (startsAt(t, JOIN, i) && isCons(t[i + 2])) { cons.push(t[i + 2]); i += 3; }
      var signs = '';
      while (i < t.length && /[්ා-ෟෲෳංඃ]/.test(t[i])) signs += t[i++];
      var base = clusterToFM(cons), syl;
      var kombu = signs[0] === 'ෙ' ? 1 : signs[0] === 'ෛ' ? 2 : 0;
      if (kombu) {
        var rest = signs.slice(1), tail = '';
        if (rest.indexOf('ා්') === 0) { tail = 'da'; rest = rest.slice(2); }
        else if (rest.indexOf('ා') === 0) { tail = 'd'; rest = rest.slice(1); }
        else if (rest.indexOf('ෟ') === 0) { tail = '!'; rest = rest.slice(1); }
        var body = base;
        if (rest.indexOf('්') === 0) {
          rest = rest.slice(1);
          var lig1 = cons.length === 1 ? LIGATURE[cons[0] + '්'] : undefined;
          body = lig1 || base + 'a';
        }
        syl = (kombu === 2 ? 'ff' : 'f') + body + tail + signsToFM(rest);
      } else {
        var lig = cons.length === 1 && signs ? LIGATURE[cons[0] + signs[0]] : undefined;
        syl = lig ? lig + signsToFM(signs.slice(1)) : base + signsToFM(signs);
      }
      out += syl + (repaya ? '_' : '');
    }
    return out.split(ZWJ).join('');
  }

  /** True when the text contains Sinhala Unicode letters. */
  function hasSinhala(s) { return /[඀-෿]/.test(s); }

  return { toUnicode: toUnicode, fromUnicode: fromUnicode, hasSinhala: hasSinhala };
});
