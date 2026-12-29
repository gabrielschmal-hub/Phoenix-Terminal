// Finds every text a person reads in the app's scripts, and writes the scripts again in another language.
// Run through i18n/build.py. The English scripts are the source and are never changed by this.
//
// How a text is found: the script is parsed (acorn, which comes with Node). In a template such as `<p>You paid ${x}</p>` the tags are set aside and
// what's between them is one message, "You paid {0}". aria-label, title, placeholder and alt are messages too. A plain "text" counts when it looks
// like something to read: it has a capital first letter or a space, and isn't code, a selector or an address. A small word inside a template's
// text, such as ${n === 1 ? "purchase" : "purchases"}, counts because of where it stands.
const acorn = require("internal/deps/acorn/acorn/dist/acorn"), fs = require("fs"), path = require("path");
const [,, mode = "", web = "web", dictFile, outDir] = process.argv, FILES = ["app.js", "trips.js", "account.js", "pay.js", "guide.js", "offline.js", "landing.js", "site.js", "film.js"];
const ATTR = new Set(["aria-label", "title", "placeholder", "alt", "aria-description", "aria-roledescription", "label"]);
const INLINE = new Set(["b", "strong", "em", "i", "br", "a", "code", "u"]), inline = g => INLINE.has(g.name) || g.name === "button" && (g.close ? g.link : /class="lnk"/.test(g.raw));   // a link-like button is part of its sentence
const SKIP_CALL = /^(querySelector|querySelectorAll|closest|matches|getElementById|addEventListener|removeEventListener|setItem|getItem|removeItem|createElement|createElementNS|setProperty|getPropertyValue|matchMedia|dispatchEvent|hasAttribute|getAttribute|removeAttribute|toggleAttribute|rpc|tpCall|supaAuth|importKey|deriveKey|deriveBits|encrypt|decrypt|digest|generateKey|exportKey|split|RegExp|register|postMessage|getContext|insertAdjacentHTML_|\$)$/;
const SKIP_PROP = /^(d|viewBox|path|svg|className|id|type|key|fn|act|sel|cls|color|fill|method|headers|Authorization|apikey|name_)$/;

function readable(s){                                                              // a plain string that a person might read
  if (!/[A-Za-zÀ-ÿ]{2}/.test(s)) return false;
  if (/^[a-z0-9_.:#\/\-]+$/i.test(s) && !/^[A-Z][a-z]+(-[a-z]+)?$/.test(s)) return false;   // ids, paths, camelCase, versions
  if (/^(https?:|\.\/|\/|#|--|data:|blob:|phoenix\.wealth|image\/|text\/|application\/|var\(|rgb|hsl|M[\d ]|<svg|<path)/.test(s)) return false;
  if (/^[.#\[][\w\-\[\]="' .:#>,()*]+$/.test(s) && !/^\. [A-Z]/.test(s)) return false;                         // selectors
  if (/^-?\d+(px|%)/.test(s)) return false; if (/^[\w-]+(\s*[:=]\s*[^;]+;?)+$/.test(s) && /[;{}]|px|em\b|rem|%/.test(s)) return false;  // styles
  return /^[^a-z]*[A-Z]/.test(s) || /\s/.test(s.trim());
}
/* Turns the pieces of a string or template into a line with \u0001n\u0002 where the values stand, cut into tags and texts. */
function scan(line){
  const segs = []; let i = 0, t = 0, m;                                                // {a, b, kind:"text"|"attr"}
  const re = /<!--[\s\S]*?-->|<\/?([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|\u0001\d+\u0002|[^"'>\u0001])*)>/g; const tags = [];
  while ((m = re.exec(line))) tags.push({ a: m.index, b: re.lastIndex, name: (m[1] || "").toLowerCase(), raw: m[0], close: m[0][1] === "/" });
  { const open = []; for (const g of tags) if (g.name === "button"){ if (g.close) g.link = open.pop(); else open.push(/class="lnk"/.test(g.raw)); } }
  const texts = []; let from = 0, cur = null, off = null;
  const flush = to => { if (from < to) texts.push({ a: from, b: to }); };
  let inStyle = null;
  for (const g of tags){
    if (inStyle){ if (g.close && g.name === inStyle){ inStyle = null; from = g.b; } continue; }
    if (!g.close && (g.name === "style" || g.name === "script")){ flush(g.a); inStyle = g.name; if (/\/>$/.test(g.raw)) { inStyle = null; from = g.b; } continue; }
    if (inline(g)) continue; flush(g.a); from = g.b;
  }
  if (!inStyle) flush(line.length);
  // an unfinished tag at either end: `<div class="${x}` … `">text`
  for (const s of texts) segs.push({ ...s, kind: "text" });
  for (const g of tags){ const ar = /\s([a-zA-Z-]+)=("([^"]*)"|'([^']*)')/g; let q; while ((q = ar.exec(g.raw))) if (ATTR.has(q[1].toLowerCase())){ const v = q[3] ?? q[4], a = g.a + q.index + q[0].length - v.length - 1; segs.push({ a, b: a + v.length, kind: "attr" }); } }
  return { segs, tags };
}
/* The message inside a stretch: outer spaces and outer inline tags stay where they are; inline tags with attributes become <1>…</1>. */
function message(line, seg){
  let { a, b } = seg, moved = true;
  while (moved){ moved = false; let s = line.slice(a, b), m;
    if ((m = /^(\s|&nbsp;|\u00a0)+/.exec(s))){ a += m[0].length; moved = true; s = line.slice(a, b); } if ((m = /(\s|&nbsp;|\u00a0)+$/.exec(s))){ b -= m[0].length; moved = true; s = line.slice(a, b); }
    if ((m = /^<([a-z]+)\b(?:"[^"]*"|'[^']*'|\u0001\d+\u0002|[^"'>])*>/i.exec(s)) && !/^br$/i.test(m[1])){   // <b>all of it</b>
      let depth = 0, end = -1; const re = new RegExp(`<(/?)${m[1]}\\b(?:"[^"]*"|'[^']*'|[^"'>])*>`, "gi"); let q; while ((q = re.exec(s))){ depth += q[1] ? -1 : 1; if (!depth){ end = re.lastIndex; break; } }
      if (end === s.length){ a += m[0].length; b -= m[1].length + 3; moved = true; } }
    if ((m = /^<br\s*\/?>/i.exec(s))){ a += m[0].length; moved = true; } else if ((m = /<br\s*\/?>$/i.exec(s))){ b -= m[0].length; moved = true; }
  }
  const raw = line.slice(a, b), atts = []; const names = [];
  let text = raw.replace(/<(\/?)([a-zA-Z]+)((?:"[^"]*"|'[^']*'|\u0001\d+\u0002|[^"'>])*)>/g, (x, c, n, at) => { if (c){ const k = names.pop(); return k == null ? x : `</${k}>`; } if (n.toLowerCase() === "br") return "<br>"; if (!at.trim()){ names.push(n); return `<${n}>`; } atts.push([n, x]); names.push(String(atts.length)); return `<${atts.length}>`; });
  const ids = []; text = text.replace(/\u0001(\d+)\u0002/g, (x, n) => { let k = ids.indexOf(n); if (k < 0) k = ids.push(n) - 1; return `{${k}}`; });
  return { a, b, text, atts, ids };
}
const words = s => /[A-Za-zÀ-ÿ]{2}/.test(s.replace(/\{\d+\}|<[^>]*>|&\w+;/g, ""));

const source = f => f === "landing.js" ? fs.readFileSync(path.join(web, "../tests/landing_build/landing.src.js"), "utf8").replace("/*FRAGMENTS*/", "{}/*FRAGMENTS*/") : fs.readFileSync(path.join(web, f), "utf8");   // the home page: its app fragments are put in by tests/landing_build/build.py
/* Every text in one script: where it is, the message, and how to write it back. */
function collect(code){
  const ast = acorn.parse(code, { ecmaVersion: "latest", sourceType: "script" }), found = [], seen = new Set();
  const lineOf = n => n.type === "TemplateLiteral" ? n.quasis.map((q, i) => q.value.cooked + (i < n.expressions.length ? `\u0001${i}\u0002` : "")).join("") : n.value;
  function take(n, shown, parent){                                                     // shown: it stands where text is read
    if (seen.has(n)) return; seen.add(n); const line = lineOf(n); if (line == null) return;
    const html = /<\/?[a-zA-Z]/.test(line); if (!html && /\{[\w-]+:[^{}]+\}/.test(line) && /[;:]/.test(line)) return;                // a style sheet
    const { segs, tags } = scan(line), ms = [];
    if (n.type === "Literal" && !html && !shown && !readable(line)) return;
    if (n.type === "TemplateLiteral" && !html && !shown && !readable(line.replace(/\u0001\d+\u0002/g, "X").replace(/^X+$/, ""))) return;
    for (const g of segs){ const m = message(line, g); if (!words(m.text)) continue; ms.push({ ...m, kind: g.kind }); }
    if (ms.length) found.push({ n, line, ms, html, shown });
  }
  const inText = (n, i) => { const line = lineOf(n), at = line.indexOf(`\u0001${i}\u0002`), { segs, tags } = scan(line); if (!/<\/?[a-zA-Z]/.test(line)) return readable(line.replace(/\u0001\d+\u0002/g, "")) || /\s/.test(line) ; return segs.some(g => at >= g.a && at < g.b) && !tags.some(t => at > t.a && at < t.b && !segs.some(g => g.kind === "attr" && at >= g.a && at < g.b)); };
  function down(n, shown){                                                              // the value of an expression that is shown
    if (!n) return; if (n.type === "ConditionalExpression"){ down(n.consequent, shown); down(n.alternate, shown); } else if (n.type === "LogicalExpression"){ if (n.operator !== "&&") down(n.left, shown); down(n.right, shown); } else if (n.type === "BinaryExpression" && n.operator === "+"){ down(n.left, shown); down(n.right, shown); }
    else if (n.type === "Literal" && typeof n.value === "string" && /[a-zA-Z]{2}/.test(n.value)) take(n, true); else if (n.type === "TemplateLiteral") take(n, true);
  }
  (function go(n, parent, key){
    if (!n || typeof n !== "object") return; if (Array.isArray(n)) return n.forEach(x => go(x, parent, key)); if (!n.type) return;
    if (n.type === "TaggedTemplateExpression") return;
    if (n.type === "TemplateLiteral"){ take(n, false, parent); n.expressions.forEach((e, i) => { if (inText(n, i)) down(e, true); }); }
    if (n.type === "CallExpression"){ const c = n.callee, nm = c.type === "Identifier" ? c.name : c.property && c.property.name; if (nm === "toast" || nm === "say") n.arguments.forEach(x => down(x, true)); if (SKIP_CALL.test(nm || "")){ go(c, n, "callee"); n.arguments.forEach(x => { if (x.type !== "Literal" && x.type !== "TemplateLiteral") go(x, n, "arguments"); else if (x.type === "TemplateLiteral") x.expressions.forEach(e => go(e, x)); }); return; } }
    if (n.type === "BinaryExpression" && /^[=!]=/.test(n.operator)){ for (const x of [n.left, n.right]) if (x.type !== "Literal") go(x, n); return; }
    if (n.type === "SwitchCase"){ if (n.test && n.test.type !== "Literal") go(n.test, n); go(n.consequent, n); return; }
    if (n.type === "Property"){ if (n.computed) go(n.key, n); const k = n.key.name || n.key.value; if (n.value.type === "Literal" && SKIP_PROP.test(k)) return; go(n.value, n, "value"); return; }
    if (n.type === "MemberExpression"){ go(n.object, n); if (n.computed && n.property.type !== "Literal") go(n.property, n); return; }
    if (n.type === "Literal"){ if (typeof n.value === "string") take(n, false, parent); return; }
    for (const k in n) if (k !== "type" && k !== "start" && k !== "end") go(n[k], n, k);
  })(ast);
  return found;
}

/* ---------- writing a script in another language ---------- */
const esc = s => s.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
function translate(code, dict, name, report){
  const found = new Map(collect(code).map(x => [x.n, x])), nodes = [...found.keys()].sort((a, b) => a.start - b.start || b.end - a.end);
  const render = (a, b) => { let out = "", at = a; for (const n of nodes){ if (n.start < at || n.end > b) continue; out += code.slice(at, n.start) + write(n); at = n.end; } return out + code.slice(at, b); };
  function pieces(n, line){                                                              // a line back into template source
    return line.split(/(\u0001\d+\u0002)/).map(p => { const m = /^\u0001(\d+)\u0002$/.exec(p); if (!m) return esc(p); const e = n.expressions[m[1]]; return "${" + render(e.start, e.end) + "}"; }).join("");
  }
  function write(n){
    const x = found.get(n); let line = x.line, tpl = n.type === "TemplateLiteral", out = "", at = 0; const lnk = code.split("\n", 0);
    const parts = [];                                                                     // {s: raw line} or {c: finished source}
    for (const m of x.ms.slice().sort((a, b) => a.a - b.a)){
      if (m.a < at) continue; let t = look(dict, m.text, code, n, report, name); if (t == null) continue; parts.push({ s: line.slice(at, m.a) }); at = m.b;
      if (m.kind === "attr" && /"/.test(t)) report("quotes", m.text); if (n.type === "Literal" && /"/.test(t)) report("quotes", m.text);
      // tags with attributes go back, then the values
      t = t.replace(/<(\/?)(\d+)>/g, (q, c, k) => { const T = m.atts[k - 1]; if (!T){ report("tag", m.text); return ""; } return c ? `</${T[0]}>` : T[1]; });
      const re = /\{(?:([a-z]+):)?(\d+)(?:\?((?:[^{}|]|\{(?:[a-z]+:)?\d+\})*)\|((?:[^{}|]|\{(?:[a-z]+:)?\d+\})*))?\}/g; let p = 0, q; const val = (k, s) => { const id = m.ids[k]; if (id == null) report("value {" + k + "}", m.text); return id; };
      const used = new Set(); while ((q = re.exec(t))){ parts.push({ s: t.slice(p, q.index) }); p = re.lastIndex; used.add(q[2]); const id = val(q[2]); if (id == null) continue; const e = n.expressions[id];
        if (q[1]){ parts.push({ c: "${ART(\"" + q[1] + "\", " + render(e.start, e.end) + ")}" }); continue; }
        if (q[3] === undefined){ parts.push({ s: `\u0001${id}\u0002` }); continue; }
        if (e.type !== "ConditionalExpression"){ report("{" + q[2] + "?} isn't a choice", m.text); continue; }
        const side = s => "`" + s.split(/(\{(?:[a-z]+:)?\d+\})/).map(p => { const y = /^\{(?:([a-z]+):)?(\d+)\}$/.exec(p); if (!y) return pieces(n, p); used.add(y[2]); const E = n.expressions[m.ids[y[2]]], src = render(E.start, E.end); return y[1] ? "${ART(\"" + y[1] + "\", " + src + ")}" : "${" + src + "}"; }).join("") + "`"; parts.push({ c: "${" + render(e.test.start, e.test.end) + " ? " + side(q[3]) + " : " + side(q[4]) + "}" }); }
      parts.push({ s: t.slice(p) }); m.ids.forEach((id, k) => { if (!used.has(String(k)) && n.expressions[id].type !== "ConditionalExpression") report("lost {" + k + "}", m.text); });
    }
    parts.push({ s: line.slice(at) });
    if (!tpl) return JSON.stringify(parts.map(p => p.s).join(""));
    return "`" + parts.map(p => p.c || pieces(n, p.s)).join("") + "`";
  }
  return render(0, code.length);
}
/* the list has one line per text; {t, near} gives another wording where the code around it matches */
function look(dict, text, code, n, report, name){
  const d = dict[text]; if (d === undefined){ report("missing", text, name); return null; } if (d === null) return null; if (typeof d === "string") return d;
  const around = code.slice(Math.max(0, n.start - 160), n.end + 60); for (const o of d.near || []) if (new RegExp(o[0]).test(around)) return o[1]; return d.t;
}

module.exports = { collect, source, message, scan };

if (mode === "list"){
  const all = new Map();
  for (const f of FILES){ const code = source(f); for (const x of collect(code)) for (const m of x.ms){ const e = all.get(m.text) || { t: m.text, n: 0, at: [] }; e.n++; e.at.push(f.replace(/\.(js|html)/, "") + ":" + code.slice(0, x.n.start).split("\n").length); all.set(m.text, e); } }
  console.log(JSON.stringify([...all.values()]));
}
if (mode === "make"){                                                                    // tool.js make <web> <list.json> <folder>
  const dict = JSON.parse(fs.readFileSync(dictFile, "utf8")), bad = []; fs.mkdirSync(outDir, { recursive: true }); const used = new Set();
  for (const f of FILES){ const code = source(f), out = translate(code, dict, f, (why, t, w) => bad.push(`${why}: ${t}${w ? "  (" + w + ")" : ""}`)); acorn.parse(out, { ecmaVersion: "latest", sourceType: "script" }); fs.writeFileSync(path.join(outDir, f), out); for (const x of collect(code)) for (const m of x.ms) used.add(m.text); }
  for (const k in dict) if (!used.has(k)) bad.push("no longer used: " + k);
  if (bad.length){ console.log([...new Set(bad)].join("\n")); process.exitCode = 1; }
}
/* ---------- the website pages: one message per stretch of text, first inside the tags (aria-label, alt), then between them ---------- */
const META = /(<meta (?:name="description"|property="og:(?:title|description|image:alt)") content=")([^"]*)"/g, LABEL = /( data-l=")([^"]*)"/g;
function page(html, put){
  const attrs = scan(html).segs.filter(g => g.kind === "attr").sort((a, b) => b.a - a.a); for (const g of attrs){ const t = html.slice(g.a, g.b); if (words(t)) html = html.slice(0, g.a) + put(t) + html.slice(g.b); }
  html = html.replace(META, (x, a, t) => a + put(t) + '"').replace(LABEL, (x, a, t) => a + put(t) + '"');
  for (const g of scan(html).segs.filter(g => g.kind === "text").sort((a, b) => b.a - a.a)){ const m = message(html, g); if (!words(m.text)) continue;
    html = html.slice(0, m.a) + put(m.text).replace(/<(\/?)(\d+)>/g, (q, c, k) => c ? `</${m.atts[k - 1][0]}>` : m.atts[k - 1][1]) + html.slice(m.b); }
  return html;
}
const PAGES = ["what-you-get", "trips", "pricing", "your-data", "about", "t"];
if (mode === "pages"){ const l = new Set(); for (const p of PAGES) page(fs.readFileSync(path.join(web, p + ".html"), "utf8"), t => (l.add(t), t)); console.log(JSON.stringify([...l])); }
if (mode === "makepages"){ const d = JSON.parse(fs.readFileSync(dictFile, "utf8")), miss = new Set(), used = new Set(); fs.mkdirSync(outDir, { recursive: true });
  for (const p of PAGES) fs.writeFileSync(path.join(outDir, p + ".html"), page(fs.readFileSync(path.join(web, p + ".html"), "utf8"), t => { used.add(t); if (d[t] === undefined) miss.add(t); return d[t] ?? t; }));
  for (const t of miss) console.log("missing: " + t); for (const t in d) if (!used.has(t)) console.log("no longer used: " + t); }
