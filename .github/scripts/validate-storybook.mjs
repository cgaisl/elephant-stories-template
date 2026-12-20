#!/usr/bin/env node
// Validates animated storybooks (see CLAUDE.md, "Animated storybooks").
//
//   node .github/scripts/validate-storybook.mjs          # every stories/story-NN.storybook.json
//   node .github/scripts/validate-storybook.mjs 27 28    # just these stories
//
// Checks: the JSON parses and follows the format; its lines are exactly the story's lines
// (same count, same Thai text); every line is covered by exactly one scene; romanization has
// one word per Thai word; speakers, characters, backgrounds and props all exist; and every
// SVG under storybook/ is well-formed, uses only safe shape elements, and (for character
// sheets) has the animation parts the reader drives. Exits 1 on any error.
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = process.cwd();
const errors = [], warnings = [];
const err = (where, msg) => errors.push(`${where}: ${msg}`);
const warn = (where, msg) => warnings.push(`${where}: ${msg}`);
const isNum = x => typeof x === "number" && Number.isFinite(x);
const SLUG = /^[a-z0-9][a-z0-9-]*$/;
const THAI = /[\u0E00-\u0E7F]/;
const POSES = new Set(["stand", "walk", "wave", "hop", "nod"]);
const MOODS = new Set(["neutral", "happy", "sad"]);
const TIMES = new Set(["morning", "day", "evening", "night"]);
const MOVES = new Set(["in", "out", "pan-left", "pan-right", "still"]);
const CUE_KEYS = new Set(["to", "pose", "mood", "facing", "show", "hide"]);
const PROP_KEYS = new Set(["id", "x", "y", "scale", "facing", "flat"]);
const CHAR_KEYS = new Set(["id", "x", "y", "scale", "facing", "pose", "mood", "to", "hidden"]);
const SAFE_TAGS = new Set("svg g path circle ellipse rect line polyline polygon defs linearGradient radialGradient stop clipPath mask use title desc".split(" "));
const REQUIRED_PARTS = ["sb-head", "sb-eye", "sb-leg-a", "sb-leg-b", "sb-mouth-rest", "sb-mouth-open"];
const OPTIONAL_PARTS = ["sb-mouth-smile", "sb-mouth-sad", "sb-wave", "sb-arm"];

const rel = p => relative(ROOT, p);
const read = p => readFileSync(p, "utf8");

// ---- story text, parsed exactly like the reader does ----
function storyLines(md) {
  const out = [];
  for (const raw of md.trim().split("\n").slice(1)) {
    const l = raw.trim();
    if (/^##\s/.test(l)) break;
    if (!l || l.startsWith("<!--")) continue;
    out.push(l);
  }
  return out;
}

// ---- SVG checks (no XML parser in Node: a strict tag scanner is enough for our flat art) ----
function checkSvg(path, kind) {
  const where = rel(path);
  const src = read(path);
  const body = src.replace(/<!--[\s\S]*?-->/g, "").replace(/<\?xml[\s\S]*?\?>/, "").trim();
  if (!body.startsWith("<svg")) return err(where, "must start with an <svg> element");
  if (/<!DOCTYPE|<!ENTITY|<!\[CDATA\[/i.test(body)) err(where, "no DOCTYPE/ENTITY/CDATA");
  const stack = [];
  const tagRe = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<[^>]*>/g;
  let m, classes = new Set(), sawRoot = false, last = 0;
  while ((m = tagRe.exec(body))) {
    const between = body.slice(last, m.index).trim();
    last = tagRe.lastIndex;
    if (between && !["title", "desc"].includes(stack.at(-1))) err(where, `stray text "${between.slice(0, 30)}" (text elements are not allowed)`);
    if (!m[2]) { err(where, `malformed tag ${m[0].slice(0, 40)}`); continue; }
    const [, close, name, attrs, self] = m;
    if (close) {
      if (stack.pop() !== name) { err(where, `mismatched </${name}>`); return; }
      continue;
    }
    if (!sawRoot) { sawRoot = true; if (name !== "svg") err(where, "root element must be <svg>"); }
    else if (!stack.length) err(where, "content after the closing </svg>");
    if (!SAFE_TAGS.has(name)) err(where, `<${name}> is not allowed (shapes, groups and gradients only)`);
    const attrRe = /([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
    let a;
    while ((a = attrRe.exec(attrs))) {
      const an = a[1].toLowerCase(), av = a[3] ?? a[4];
      if (an.startsWith("on")) err(where, `event handler ${an}= is not allowed`);
      if (an === "style") err(where, `style= attributes are stripped by the reader — use presentation attributes (fill=, stroke=…)`);
      if ((an === "href" || an === "xlink:href") && !av.startsWith("#")) err(where, `${an} must point inside the file (#id)`);
      if (/url\(\s*['"]?(?!#)/i.test(av)) err(where, `url(...) must point inside the file (url(#id))`);
      if (an === "class") av.split(/\s+/).forEach(c => c && classes.add(c));
      if (name === "svg" && stack.length === 0 && an === "viewbox") {
        const vb = av.trim().split(/[\s,]+/).map(Number);
        if (vb.length !== 4 || !vb.every(Number.isFinite) || vb[2] <= 0 || vb[3] <= 0) err(where, `bad viewBox "${av}"`);
        if (kind === "background" && (vb[2] !== 1600 || vb[3] !== 900)) err(where, `backgrounds must use viewBox="0 0 1600 900"`);
      }
    }
    if (name === "svg" && stack.length === 0 && !/viewBox\s*=/.test(attrs)) err(where, "the root <svg> needs a viewBox");
    if (!self) stack.push(name);
  }
  const tail = body.slice(last).trim();
  if (tail) err(where, `stray text after the last tag`);
  if (stack.length) err(where, `unclosed <${stack.at(-1)}>`);
  if (kind === "character") {
    for (const p of REQUIRED_PARTS) if (!classes.has(p)) err(where, `character sheet is missing a class="${p}" part`);
    for (const p of OPTIONAL_PARTS) if (!classes.has(p)) warn(where, `no ${p} part (allowed, but that animation won't show)`);
  }
}

// ---- cast ----
const castPath = join(ROOT, "storybook/cast.json");
let cast = { characters: {} };
if (existsSync(castPath)) {
  try { cast = JSON.parse(read(castPath)); } catch (e) { err("storybook/cast.json", `invalid JSON — ${e.message}`); }
  const chars = cast.characters || {};
  if (typeof chars !== "object") err("storybook/cast.json", `"characters" must be an object`);
  for (const [id, c] of Object.entries(chars)) {
    const where = `storybook/cast.json → ${id}`;
    if (!SLUG.test(id)) err(where, "id must be lowercase a-z, 0-9, -");
    if (!c || typeof c.name !== "string" || !THAI.test(c.name)) err(where, `needs "name": the Thai name`);
    const v = (c && c.voice) || {};
    if (!isNum(v.pitch) || v.pitch < 0.1 || v.pitch > 2) err(where, "voice.pitch must be a number 0.1–2");
    if (!isNum(v.rate) || v.rate < 0.5 || v.rate > 1.5) err(where, "voice.rate must be a number 0.5–1.5");
    if (v.gender != null && v.gender !== "male" && v.gender !== "female") err(where, `voice.gender must be "male" or "female" (or left out)`);
    if (!existsSync(join(ROOT, `storybook/characters/${id}.svg`))) err(where, `no sheet storybook/characters/${id}.svg`);
  }
}

// ---- every SVG under storybook/ ----
const KIND = { characters: "character", backgrounds: "background", props: "prop" };
for (const dir of Object.keys(KIND)) {
  const d = join(ROOT, "storybook", dir);
  if (!existsSync(d)) continue;
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (!statSync(p).isFile()) continue;
    if (!/^[a-z0-9][a-z0-9-]*\.svg$/.test(f)) { err(rel(p), "file names must be lowercase-slug.svg"); continue; }
    checkSvg(p, KIND[dir]);
  }
}

// ---- storybooks ----
const wanted = process.argv.slice(2).map(n => parseInt(n, 10)).filter(Number.isFinite);
const storyDir = join(ROOT, "stories");
const files = existsSync(storyDir) ? readdirSync(storyDir).filter(f => /^story-\d+\.storybook\.json$/.test(f)) : [];
const targets = wanted.length
  ? wanted.map(n => `story-${String(n).padStart(2, "0")}.storybook.json`)
  : files;
const castIds = new Set(Object.keys(cast.characters || {}));
const has = (dir, id) => SLUG.test(id || "") && existsSync(join(ROOT, `storybook/${dir}/${id}.svg`));

for (const f of targets) {
  const where = `stories/${f}`;
  const p = join(storyDir, f);
  if (!existsSync(p)) { err(where, "file not found"); continue; }
  const mdPath = p.replace(/\.storybook\.json$/, ".md");
  if (!existsSync(mdPath)) { err(where, `no matching story ${rel(mdPath)}`); continue; }
  let sb;
  try { sb = JSON.parse(read(p)); } catch (e) { err(where, `invalid JSON — ${e.message}`); continue; }
  const lines = storyLines(read(mdPath));
  const n = parseInt(f.match(/\d+/)[0], 10);
  if (sb.version !== 1) err(where, `"version" must be 1`);
  if (sb.story !== n) err(where, `"story" must be ${n}`);
  if (!Array.isArray(sb.lines)) { err(where, `"lines" must be an array`); continue; }
  if (sb.lines.length !== lines.length) err(where, `has ${sb.lines.length} lines, the story has ${lines.length}`);
  sb.lines.forEach((l, i) => {
    const w = `${where} line ${i + 1}`;
    if (!l || typeof l !== "object") return err(w, "must be an object");
    if (lines[i] !== undefined && l.th !== lines[i]) err(w, `"th" must equal the story line exactly: ${lines[i]}`);
    if (typeof l.rom !== "string" || !l.rom.trim()) err(w, `"rom" missing`);
    else {
      if (THAI.test(l.rom)) err(w, `"rom" contains Thai script`);
      const tw = String(lines[i] ?? l.th ?? "").trim().split(/\s+/).length, rw = l.rom.trim().split(/\s+/).length;
      if (tw !== rw) err(w, `"rom" has ${rw} words, the Thai line has ${tw} — one romanized word per spaced Thai word (syllables joined with -)`);
    }
    if (typeof l.en !== "string" || !l.en.trim()) err(w, `"en" missing`);
    else if (THAI.test(l.en)) err(w, `"en" contains Thai script`);
    if (l.speaker !== "narrator" && !castIds.has(l.speaker)) err(w, `speaker "${l.speaker}" is neither "narrator" nor in storybook/cast.json`);
    if (l.speaker === "narrator" && String(l.th).includes('"')) warn(w, "has quoted speech but speaker is narrator");
  });
  if (!Array.isArray(sb.scenes) || !sb.scenes.length) { err(where, `"scenes" must be a non-empty array`); continue; }
  const covered = new Array(lines.length + 1).fill(0);
  let prevEnd = 0;
  sb.scenes.forEach((sc, k) => {
    const w = `${where} scene ${sc && sc.id != null ? sc.id : k + 1}`;
    if (!sc || !Array.isArray(sc.lines) || sc.lines.length !== 2 || !sc.lines.every(Number.isInteger) || sc.lines[0] > sc.lines[1])
      return err(w, `"lines" must be [first, last] (1-based, inclusive)`);
    const [a, b] = sc.lines;
    if (a !== prevEnd + 1) err(w, `starts at line ${a}, expected ${prevEnd + 1} (scenes run in order, no gaps)`);
    prevEnd = b;
    for (let L = a; L <= b; L++) if (L >= 1 && L <= lines.length) covered[L]++; else err(w, `line ${L} is outside the story`);
    if (!has("backgrounds", sc.background)) err(w, `background "${sc.background}" has no storybook/backgrounds/${sc.background}.svg`);
    if (sc.time != null && !TIMES.has(sc.time)) err(w, `time must be one of ${[...TIMES].join(", ")}`);
    if (sc.camera != null) {
      if (sc.camera.move != null && !MOVES.has(sc.camera.move)) err(w, `camera.move must be one of ${[...MOVES].join(", ")}`);
      if (sc.camera.focus != null && !(Array.isArray(sc.camera.focus) && sc.camera.focus.length === 2 && sc.camera.focus.every(isNum)))
        err(w, "camera.focus must be [x, y]");
    }
    const ids = new Set();
    for (const c of sc.characters || []) {
      const cw = `${w} character ${c && c.id}`;
      if (!c || !castIds.has(c.id)) { err(cw, "not in storybook/cast.json"); continue; }
      if (ids.has(c.id)) err(cw, "appears twice in one scene");
      ids.add(c.id);
      if (!has("characters", c.id)) err(cw, `no sheet storybook/characters/${c.id}.svg`);
      for (const k of Object.keys(c)) if (!CHAR_KEYS.has(k)) err(cw, `unknown field "${k}"`);
      for (const k of ["x", "y", "scale", "to"]) if (c[k] != null && !isNum(c[k])) err(cw, `${k} must be a number`);
      if (c.facing != null && !["left", "right"].includes(c.facing)) err(cw, "facing must be left or right");
      if (c.pose != null && !POSES.has(c.pose)) err(cw, `pose must be one of ${[...POSES].join(", ")}`);
      if (c.mood != null && !MOODS.has(c.mood)) err(cw, `mood must be one of ${[...MOODS].join(", ")}`);
    }
    for (const p of sc.props || []) {
      if (!p || !has("props", p.id)) err(w, `prop "${p && p.id}" has no storybook/props/${p && p.id}.svg`);
      else {
        for (const k of ["x", "y", "scale"]) if (p[k] != null && !isNum(p[k])) err(`${w} prop ${p.id}`, `${k} must be a number`);
        for (const k of Object.keys(p)) if (!PROP_KEYS.has(k)) err(`${w} prop ${p.id}`, `unknown field "${k}"`);
      }
    }
    for (const [key, cues] of Object.entries(sc.cues || {})) {
      const L = Number(key);
      if (!Number.isInteger(L) || L < a || L > b) err(w, `cue key "${key}" is not a line of this scene (${a}–${b})`);
      for (const [id, cu] of Object.entries(cues || {})) {
        const cw = `${w} cue ${key} ${id}`;
        if (!ids.has(id)) err(cw, "character is not in this scene");
        for (const k of Object.keys(cu || {})) if (!CUE_KEYS.has(k)) err(cw, `unknown cue field "${k}"`);
        if (cu.to != null && !isNum(cu.to)) err(cw, "to must be a number");
        if (cu.pose != null && !POSES.has(cu.pose)) err(cw, `pose must be one of ${[...POSES].join(", ")}`);
        if (cu.mood != null && !MOODS.has(cu.mood)) err(cw, `mood must be one of ${[...MOODS].join(", ")}`);
        if (cu.facing != null && !["left", "right"].includes(cu.facing)) err(cw, "facing must be left or right");
      }
    }
  });
  for (let L = 1; L <= lines.length; L++)
    if (covered[L] !== 1) err(where, `line ${L} is covered by ${covered[L]} scenes (must be exactly 1)`);
  if (!errors.some(e => e.startsWith(where))) console.log(`✓ ${where}: ${lines.length} lines, ${sb.scenes.length} scenes`);
}

for (const w of warnings) console.log(`⚠ ${w}`);
for (const e of errors) console.log(`✗ ${e}`);
if (errors.length) { console.log(`\n${errors.length} error(s).`); process.exit(1); }
console.log(targets.length ? "Storybook check passed." : "No storybooks to check; shared art is valid.");
