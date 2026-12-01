var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// scripts/fmt-check.ts
var import_node_fs = __toESM(require("node:fs"));

// src/main/format.ts
var PARA_GAP = 1.1;
var SENT_GAP = 0.5;
var COMMA_GAP = 0.3;
var MERGE_GAP = 0.12;
var MAX_SENT_CHARS = 56;
var MAX_PARA_CHARS = 380;
var MAX_PARA_SENTS = 5;
var MARKERS = [
  "\u7136\u540E",
  "\u6240\u4EE5",
  "\u4F46\u662F",
  "\u4E0D\u8FC7",
  "\u56E0\u4E3A",
  "\u5176\u5B9E",
  "\u53E6\u5916",
  "\u800C\u4E14",
  "\u5982\u679C",
  "\u867D\u7136",
  "\u5F53\u7136",
  "\u9996\u5148",
  "\u5176\u6B21",
  "\u6700\u540E",
  "\u540C\u65F6",
  "\u7ED3\u679C",
  "\u5426\u5219",
  "\u4E8E\u662F",
  "\u5C31\u662F\u8BF4",
  "\u4E5F\u5C31\u662F\u8BF4",
  "\u6362\u53E5\u8BDD\u8BF4",
  "\u5BF9\u5427",
  "\u662F\u5427",
  "\u95EE\u9898\u662F",
  "\u91CD\u70B9\u662F"
];
var PUNCT = /[，。！？；：、,.!?;:]$/;
var TERMINAL = /[。！？.!?]$/;
var CJK = /[\u4e00-\u9fa5]/;
function isLatin(ch) {
  return /[A-Za-z0-9]/.test(ch);
}
function join(a, b) {
  if (!a) return b;
  if (!b) return a;
  const tail = a.slice(-1);
  const head = b.charAt(0);
  if (isLatin(tail) && CJK.test(head) || CJK.test(tail) && isLatin(head)) return `${a} ${b}`;
  if (isLatin(tail) && isLatin(head)) return `${a} ${b}`;
  return `${a}${b}`;
}
function trimFillers(text) {
  return text.replace(/^[嗯呃啊哦唉诶]{1,3}[，,、]?/, "").replace(/^(那个|这个)[，,、]\s*/, "").replace(/\s+/g, " ").trim();
}
function isQuestion(text) {
  const t = text.replace(/[。，、；：\s]+$/, "");
  if (/(吗|呢|吧|对不对|是不是|好不好|行不行|有没有|能不能|可不可以)$/.test(t)) return true;
  if (/^(为什么|怎么|什么|哪儿|哪里|哪个|谁|多少|多久|是不是|有没有|能不能|要不要)/.test(t)) return true;
  if (/(难道|岂不)/.test(t)) return true;
  return false;
}
function addInnerCommas(text) {
  let out = "";
  let sincePunct = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (sincePunct >= 9 && !PUNCT.test(out.slice(-1))) {
      const rest = text.slice(i, i + 6);
      const marker = MARKERS.find((m) => rest.startsWith(m));
      if (marker && out.length > 0) {
        out += "\uFF0C";
        sincePunct = 0;
      }
    }
    out += ch;
    if (PUNCT.test(ch)) sincePunct = 0;
    else sincePunct++;
  }
  return out;
}
var BREAK_AFTER = new Set("\u7684\u4E86\u662F\u5C31\u4E5F\u90FD\u800C\u4F46\u5728\u548C\u4E0E\u628A\u88AB\u7ED9\u5BF9\u4ECE\u5230\u8BF4\u8BB2\u8FD9\u90A3\u5427\u5462\u554A\u561B\u8FC7\u4EEC\u65F6\u540E\u524D\u91CC".split(""));
function naturalCut(window) {
  for (let i = window.length - 1; i >= 12; i--) {
    if (BREAK_AFTER.has(window[i])) return i;
  }
  return -1;
}
function splitLongSentence(text) {
  if (text.length <= MAX_SENT_CHARS) return [text];
  const parts = [];
  let rest = text;
  while (rest.length > MAX_SENT_CHARS) {
    const window = rest.slice(0, MAX_SENT_CHARS);
    let cut = Math.max(window.lastIndexOf("\uFF0C"), window.lastIndexOf("\u3001"), window.lastIndexOf("\uFF1B"), window.lastIndexOf(","));
    if (cut < 12) {
      const wide = rest.slice(0, MAX_SENT_CHARS + 16);
      const w = Math.max(wide.lastIndexOf("\uFF0C"), wide.lastIndexOf("\u3001"), wide.lastIndexOf("\uFF1B"), wide.lastIndexOf(","));
      if (w >= 12) cut = w;
      else {
        const n = naturalCut(window);
        cut = n >= 12 ? n : MAX_SENT_CHARS - 1;
      }
    }
    parts.push(rest.slice(0, cut + 1));
    rest = rest.slice(cut + 1);
  }
  if (rest) parts.push(rest);
  return parts;
}
function fixPunct(text) {
  return text.replace(/([\u4e00-\u9fa5])\.(?!\d)/g, "$1\u3002").replace(/([\u4e00-\u9fa5])\?/g, "$1\uFF1F").replace(/([\u4e00-\u9fa5])!/g, "$1\uFF01").replace(/,([\u4e00-\u9fa5])/g, "\uFF0C$1").replace(/([\u4e00-\u9fa5]),/g, "$1\uFF0C").replace(/;([\u4e00-\u9fa5])/g, "\uFF1B$1").replace(/([\u4e00-\u9fa5]);/g, "$1\uFF1B").replace(/:([\u4e00-\u9fa5])/g, "\uFF1A$1");
}
function formatTranscript(raw) {
  const units = [];
  for (const s of raw) {
    const text = (s.text || "").trim();
    if (!text) continue;
    const start = Math.max(0, Number(s.start) || 0);
    const end = Math.max(start + 0.02, Number(s.end) || start + 0.2);
    const prev = units[units.length - 1];
    if (prev && start - prev.end < MERGE_GAP && (prev.text + text).length < 32) {
      prev.text = join(prev.text, text);
      prev.end = Math.max(prev.end, end);
      continue;
    }
    units.push({ start, end, text });
  }
  const sentences = [];
  let buf = "";
  let sentStart = 0;
  let sentEnd = 0;
  let lastEnd = 0;
  const SOFT_END = /[，,、；;：:]$/;
  const ANY_PUNCT = /[，。！？；：、,.!?;:]/;
  const flushSentence = (endAt) => {
    let body = buf.trim();
    buf = "";
    if (!body) return;
    let terminal = "";
    if (TERMINAL.test(body)) {
      terminal = body.slice(-1);
      body = body.slice(0, -1);
    }
    body = body.replace(/[，,、；;：:]+$/, "");
    if (!body) return;
    if (!ANY_PUNCT.test(body) && body.length > 24) body = addInnerCommas(body);
    const chunks = splitLongSentence(body);
    const totalChars = chunks.reduce((a, c) => a + c.length, 0) || 1;
    const t0 = sentStart;
    const span = Math.max(0.1, (endAt ?? sentEnd) - sentStart);
    let acc = 0;
    for (let i = 0; i < chunks.length; i++) {
      const isLast = i === chunks.length - 1;
      let piece = chunks[i].replace(/^[，,、；;：:]+/, "");
      const share = chunks[i].length / totalChars * span;
      const start = t0 + acc;
      acc += share;
      const end = isLast ? Math.max(start + 0.1, endAt ?? sentEnd) : start + share;
      if (!isLast) {
        piece = piece.replace(/[，,、；;：:]+$/, "");
        sentences.push({ start, end, text: fixPunct(`${piece}\uFF0C`) });
        continue;
      }
      piece = piece.replace(/[，,、；;：:]+$/, "");
      if (!piece) continue;
      const tail = terminal || (isQuestion(piece) ? "\uFF1F" : "\u3002");
      sentences.push({ start, end, text: fixPunct(`${piece}${tail}`) });
    }
  };
  for (const u of units) {
    const gap = u.start - lastEnd;
    if (!buf) {
      sentStart = u.start;
      sentEnd = u.end;
      buf = trimFillers(u.text);
      lastEnd = u.end;
      continue;
    }
    if (TERMINAL.test(buf)) {
      flushSentence(lastEnd);
      sentStart = u.start;
      sentEnd = u.end;
      buf = trimFillers(u.text);
      lastEnd = u.end;
      continue;
    }
    const soft = SOFT_END.test(buf);
    if (gap >= SENT_GAP && !(soft && gap < 0.9)) {
      flushSentence(lastEnd);
      sentStart = u.start;
      sentEnd = u.end;
      buf = trimFillers(u.text);
    } else if (gap >= COMMA_GAP && !soft) {
      buf = `${buf}\uFF0C${trimFillers(u.text)}`;
      sentEnd = u.end;
    } else {
      buf = join(buf, trimFillers(u.text));
      sentEnd = u.end;
    }
    lastEnd = u.end;
  }
  flushSentence(lastEnd);
  const paragraphs = [];
  let pStart = 0;
  let pEnd = 0;
  let pText = "";
  let pCount = 0;
  const flushPara = () => {
    if (!pText.trim()) return;
    paragraphs.push({ start: pStart, end: pEnd, text: pText.trim() });
    pText = "";
    pCount = 0;
  };
  for (const s of sentences) {
    const gap = pText ? s.start - pEnd : 0;
    if (pText && (gap >= PARA_GAP || pCount >= MAX_PARA_SENTS || pText.length + s.text.length > MAX_PARA_CHARS)) {
      flushPara();
    }
    if (!pText) {
      pStart = s.start;
      pText = s.text;
    } else {
      pText = join(pText, s.text);
    }
    pEnd = s.end;
    pCount++;
  }
  flushPara();
  return { sentences, paragraphs, text: paragraphs.map((p) => p.text).join("\n\n") };
}

// scripts/fmt-check.ts
function tokensOf(file) {
  const d = JSON.parse(import_node_fs.default.readFileSync(file, "utf-8"));
  const out = [];
  for (const seg of d.transcription || []) {
    for (const t of seg.tokens || []) {
      const text = String(t.text || "");
      if (!text || /^\[_/.test(text)) continue;
      const a = Number(t.offsets?.from ?? 0) / 1e3;
      const b = Number(t.offsets?.to ?? 0) / 1e3;
      if (!a && !b) continue;
      out.push({ start: a, end: Math.max(a + 0.04, b), text });
    }
  }
  return out;
}
for (const [label, file] of [
  ["\u771F\u5B9E\u505C\u987F\u97F3\u9891\uFF08\u542B 1.2s / 0.5s \u9759\u97F3\uFF09", "/tmp/real-tok.json"],
  ["\u8FDE\u7EED\u64AD\u62A5\uFF08\u65E0\u505C\u987F\uFF09", "/tmp/fmt-tok.json"]
]) {
  const f = formatTranscript(tokensOf(file));
  console.log(`
===== ${label} \xB7 ${f.paragraphs.length} \u6BB5 / ${f.sentences.length} \u53E5 =====`);
  for (const p of f.paragraphs) console.log(`[${p.start.toFixed(1)}s] ${p.text}`);
  console.log("--- \u9010\u53E5 ---");
  for (const s of f.sentences) console.log(`${s.start.toFixed(1)}s ${s.text}`);
}
