// Standalone stdio LSP. Embedded in the extension so no npm install is needed.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { fileURLToPath, pathToFileURL } = require("node:url");
const docs = new Map(),
  index = new Map();
const keywords =
  "namespace pub priv fn struct enum trait impl type const test prop service layer bundle linear dyn requires ensures needs fails where let mut move view is in from catch provide defer errdefer if else match loop while for continue return break try assert fail scope fork all race race_ok with_timeout true false".split(
    " ",
  );
const types =
  "u8 u16 u32 u64 u128 i8 i16 i32 i64 i128 f32 f64 bool char str Vec Map Option Result".split(" ");
const templates = {
  fn: "pub fn ${1:name}(${2:args}) -> ${3:u8} {\n\t$0\n}",
  test: 'test "${1:name}" {\n\tassert ${0:true}\n}',
  struct: "pub struct ${1:Name} {\n\t${2:field}: ${0:str}\n}",
  match: "match ${1:value} {\n\t.Some(${2:x}) => ${3:x}\n\t.None => ${0:return}\n}",
  for: "for ${1:item} in ${2:items} {\n\t$0\n}",
  main: "pub fn main() -> u8 {\n\t${0:0}\n}",
  guard: "let .Some(${1:value}) = ${2:option} else { ${0:return} }",
};

// Strip non-code without moving UTF-16 offsets. Treat interpolation as part
// of the enclosing string, including nested strings in the expression.
function scan(text) {
  const regions = [];
  let i = 0,
    valid = true;
  function quote(depth) {
    if (depth > 64) {
      valid = false;
      i = text.length;
      return;
    }
    const raw = text[i] === "r" && text.slice(i).match(/^r(#*)"/);
    const block = text.startsWith('"""', i);
    if (raw || block) {
      const delim = block ? '"""' : '"' + raw[1];
      const end = text.indexOf(delim, i + (block ? 3 : raw[0].length));
      if (end < 0) {
        valid = false;
        i = text.length;
      } else i = end + delim.length;
      return;
    }
    const q = text[i++];
    while (i < text.length && text[i] !== "\n") {
      if (text[i] === q) {
        i++;
        return;
      }
      if (text[i] === "\\" || text.startsWith("$$", i)) {
        i += 2;
        continue;
      }
      if (q === '"' && text.startsWith("${", i)) {
        i += 2;
        code(depth + 1);
        continue;
      }
      i++;
    }
    valid = false;
  }
  function code(depth) {
    let braces = 0;
    while (i < text.length) {
      const start = i;
      if (text.startsWith("//", i) || (!i && text.startsWith("#!"))) {
        i = text.indexOf("\n", i);
        if (i < 0) i = text.length;
      } else if (
        text[i] === '"' ||
        text[i] === "'" ||
        (text[i] === "r" && /^r#*"/.test(text.slice(i)) && !/\w/.test(text[i - 1] || ""))
      ) {
        quote(depth);
      } else {
        if (text[i] === "{") braces++;
        if (text[i++] === "}" && depth && !braces--) return;
        continue;
      }
      if (!depth) regions.push([start, i]);
    }
    if (depth) valid = false;
  }
  code(0);
  let p = 0,
    mask = "";
  for (const [a, b] of regions) {
    mask += text.slice(p, a) + text.slice(a, b).replace(/[^\r\n]/g, " ");
    p = b;
  }
  return { mask: mask + text.slice(p), regions, valid };
}

function format(text, options = {}) {
  const { mask, regions, valid } = scan(text);
  if (!valid) return text;
  const unit =
    options.insertSpaces === false
      ? "\t"
      : " ".repeat(Math.min(16, Math.max(1, options.tabSize || 4)));
  const stack = [],
    close = { ")": "(", "]": "[", "}": "{" };
  const lines = text.split("\n"),
    masked = mask.split("\n");
  let offset = 0,
    region = 0;
  const result = [];
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n],
      clean = masked[n],
      base = offset;
    offset += line.length + 1;
    while (region < regions.length && regions[region][1] <= base) region++;
    const inside = region < regions.length && regions[region][0] < base;
    let indent = stack.length;
    const first = line.search(/\S/);
    if (first >= 0 && close[clean[first]]) indent--;
    const edits = new Set();
    for (const m of clean.matchAll(
      /\.\.=|<<=|>>=|->|=>|==|!=|>=|<=|[+\-*\/%&|^]=|::|[{}()[\],:=]/g,
    )) {
      const op = m[0],
        k = m.index,
        end = k + op.length;
      if ("([{".includes(op)) stack.push(op);
      if (close[op] && stack.pop() !== close[op]) return text;
      if (op === "..=" || op === "::" || "()[]".includes(op)) continue;
      if (op === "=" && /[<>!=]/.test(clean[k - 1])) continue;
      if (
        !",:".includes(op) &&
        k > 0 &&
        !/[\s([{]/.test(line[k - 1]) &&
        (op !== "{" || /[\w)\]>]/.test(line[k - 1]))
      )
        edits.add(k);
      if (end < line.length && !/[\s,;)}\].?]/.test(line[end]) && op !== "}") edits.add(end);
    }
    if (inside) {
      result.push(line);
      continue;
    }
    let out = line;
    for (const k of [...edits].sort((a, b) => b - a)) out = out.slice(0, k) + " " + out.slice(k);
    // Keep trailing bytes on lines opening multiline literals.
    let last = region;
    while (last + 1 < regions.length && regions[last + 1][0] < offset) last++;
    const multiline = regions[last]?.[0] < offset && regions[last][1] >= offset;
    const cr = line.endsWith("\r") ? "\r" : "";
    out = out.trimStart();
    if (!multiline) out = out.trimEnd() + cr;
    result.push((first < 0 ? "" : unit.repeat(Math.max(0, indent))) + out);
  }
  if (stack.length) return text;
  return result.join("\n");
}

function position(text, offset) {
  const lines = text.slice(0, offset).split("\n");
  return { line: lines.length - 1, character: lines.at(-1).length };
}
function offset(text, p) {
  let i = 0;
  for (let line = 0; line < p.line; line++) {
    i = text.indexOf("\n", i) + 1;
    if (!i) return text.length;
  }
  return Math.min(text.length, i + p.character);
}
function params(args) {
  const parts = [];
  let depth = 0,
    start = 0;
  for (let i = 0; i <= args.length; i++) {
    if (i === args.length || (!depth && args[i] === ",")) {
      const label = args.slice(start, i).trim();
      if (label) parts.push({ label, name: label.match(/(\w+)\s*:/)?.[1] });
      start = i + 1;
    } else if ("<([{".includes(args[i])) depth++;
    else if (">)]}".includes(args[i]) && depth) depth--;
  }
  return parts;
}
function symbols(mask) {
  const ns = mask.match(/^\s*namespace\s+([\w.]+)/m)?.[1] || "";
  const items = [];
  for (const m of mask.matchAll(
    /\b(fn|struct|enum|trait|service|type|const|layer|bundle)\s+((?:r#)?\w+(?:\.(?:r#)?\w+)*)/g,
  )) {
    const names = m[2].split("."),
      label = names.pop(),
      owner = names.join(".");
    const line = mask
      .slice(m.index, m.index + 500)
      .split(/[\n{]/)[0]
      .trim();
    const item = {
      label,
      ns,
      owner,
      kind: { fn: 3, struct: 22, enum: 13, trait: 8, const: 21 }[m[1]] || 7,
      detail: line,
    };
    if (m[1] === "fn") {
      const args = line.match(/\(([^)]*)\)/);
      if (args) item.params = params(args[1]);
    }
    items.push(item);
    if (m[1] === "struct" || m[1] === "enum") {
      const body = mask.slice(m.index + m[0].length).match(/^[^{;]*\{([^{}]*)\}/);
      if (!body) continue;
      const pattern =
        m[1] === "struct"
          ? /(?:^|[,\n])\s*(?:pub\s+|priv\s+)?(\w+)\s*:\s*([^,\n]+)/g
          : /(?:^|[,\n])\s*(\w+)/g;
      for (const field of body[1].matchAll(pattern))
        items.push({
          label: field[1],
          kind: field[2] ? 5 : 20,
          owner: label,
          ns,
          detail: field[0].replace(/^,/, "").trim(),
        });
    }
  }
  return items;
}

function update(uri, text, open = true) {
  const { mask, regions } = scan(text);
  index.set(uri, symbols(mask));
  if (open) docs.set(uri, { text, mask, regions });
}
function disk(uri) {
  if (!uri.startsWith("file:") || docs.has(uri)) return;
  try {
    const file = fileURLToPath(uri);
    const stat = fs.lstatSync(file);
    if (stat.isFile() && stat.size <= 512 * 1024) update(uri, fs.readFileSync(file, "utf8"), false);
  } catch {
    index.delete(uri);
  }
}
async function workspace(root) {
  if (!root?.startsWith("file:")) return;
  const dir = fileURLToPath(root);
  if (dir === path.parse(dir).root || dir === process.env.HOME) return;
  const queue = [dir];
  let files = 0,
    directories = 0;
  while (queue.length && files < 2000 && directories++ < 1500) {
    const folder = queue.shift();
    const entries = await fs.promises.readdir(folder, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      if (e.name.startsWith(".") || ["node_modules", "target", "vendor", "build"].includes(e.name))
        continue;
      const file = path.join(folder, e.name);
      if (e.isDirectory()) queue.push(file);
      if (e.isFile() && file.endsWith(".blood")) {
        disk(pathToFileURL(file).href);
        if (++files >= 2000) return;
        if (files % 16 === 0) await new Promise((resolve) => setImmediate(resolve));
      }
    }
  }
}
// The release ships its public API in share/skill/std.sig. Keep a separate
// lookup by owner so ordinary completions never enumerate the entire SDK.
const library = new Map(),
  libraryCalls = new Map();
function readLibrary(source) {
  function add(owner, item) {
    if (!library.has(owner)) library.set(owner, new Map());
    library.get(owner).set(item.label, item);
  }
  for (const line of source.split("\n")) {
    const m = line
      .replace(/ default [\w.]+\./, ".")
      .match(/^(fn|struct|enum|trait|service|type|const) (std(?:\.\w+)+)/);
    if (!m) continue;
    const names = m[2].split("."),
      label = names.pop(),
      owner = names.join(".");
    for (let i = 1; i < names.length; i++) {
      const parent = names.slice(0, i).join(".");
      if (!library.get(parent)?.has(names[i])) add(parent, { label: names[i], kind: 9 });
    }
    const item = { label, detail: line, kind: m[1] === "fn" ? 3 : 7 };
    const args = m[1] === "fn" && line.match(/\(([^()]*)\)/);
    if (args) {
      item.params = params(args[1]);
      libraryCalls.set(m[2], item);
    }
    add(owner, item);
  }
}
function loadLibrary() {
  const { HOME, BLOOD_HOME, BLOOD_EXECUTABLE, PATH, XDG_DATA_HOME } = process.env;
  const home = HOME || require("node:os").homedir();
  const candidates = [
    BLOOD_EXECUTABLE?.startsWith("~/")
      ? path.join(home, BLOOD_EXECUTABLE.slice(2))
      : BLOOD_EXECUTABLE,
    ...(PATH || "")
      .split(path.delimiter)
      .filter(Boolean)
      .map((d) => path.join(d, "blood")),
    path.join(BLOOD_HOME || path.join(home, ".blood"), "bin/blood"),
    path.join(home, ".blood/default/blood"),
    path.join(home, ".local/blood/blood"),
    path.join(home, ".local/bin/blood"),
  ];
  for (const base of [
    path.join(XDG_DATA_HOME || path.join(home, ".local/share"), "zed"),
    path.join(home, "Library/Application Support/Zed"),
  ]) {
    const dir = path.join(base, "extensions/work/blood");
    try {
      const current = fs.readFileSync(path.join(dir, "active.txt"), "utf8").trim();
      if (/^blood-\d+\.\d+\.\d+$/.test(current)) candidates.push(path.join(dir, current, "blood"));
    } catch {}
  }
  for (const bin of candidates) {
    if (!bin) continue;
    try {
      const file = path.join(path.dirname(fs.realpathSync(bin)), "share/skill/std.sig");
      const stat = fs.statSync(file);
      if (stat.isFile() && stat.size < 4 * 1024 * 1024) {
        readLibrary(fs.readFileSync(file, "utf8"));
        return;
      }
    } catch {}
  }
}

function complete(doc, at, items, snippets) {
  if (
    doc.regions.some(([a, b]) => a < at && (at < b || (at === b && doc.text.startsWith("//", a))))
  )
    return [];
  const before = doc.mask.slice(0, at);
  const match = before.match(/([\w.]+)\.(\w*)$/);
  const prefix = match ? match[2] : before.match(/\w*$/)[0];
  const found = new Map();
  function add(item) {
    if (!item.label.startsWith(prefix) || found.has(item.label)) return;
    const { label, kind, detail, insertText, insertTextFormat } = item;
    found.set(label, { label, kind, detail, insertText, insertTextFormat });
  }
  if (match) {
    const name = match[1];
    let receiver = name;
    for (const m of before.matchAll(/\b(\w+)\s*(?::\s*(?:view\s+)?|=\s*)([A-Z]\w*)/g))
      if (m[1] === name) receiver = m[2];
    for (const item of items) {
      if (item.owner === receiver || (!item.owner && item.ns === name)) add(item);
      if (item.ns.startsWith(name + "."))
        add({ label: item.ns.slice(name.length + 1).split(".")[0], kind: 9 });
    }
    const owner = library.has(receiver) ? receiver : "std." + receiver;
    for (const entry of library.get(owner)?.values() || []) add(entry);
    const std = {
      std: ["sys", "mem", "os", "bytes", "str", "math"],
      "std.sys": ["Stdio", "Fs", "IoError"],
      "std.sys.Stdio": ["write_out", "write_err"],
      "std.os": ["args"],
      "std.mem": ["take", "replace"],
      Vec: ["new"],
      Map: ["new"],
      Option: ["Some", "None"],
      Result: ["Ok", "Err"],
    };
    for (const label of std[name] || []) add({ label, kind: 9, detail: "Blood built-in" });
  } else {
    const scope = before.slice(Math.max(0, before.lastIndexOf("\n}")));
    for (const m of scope.matchAll(/\blet\s+(\w+)|\b(\w+)\s*:\s*[\w[]/g))
      add({ label: m[1] || m[2], kind: 6 });
    for (const item of items) {
      if (!item.owner) add(item);
      if (item.ns) add({ label: item.ns.split(".")[0], kind: 9 });
    }
    add({ label: "std", kind: 9 });
    for (const label of keywords) add({ label, kind: 14 });
    for (const label of types) add({ label, kind: 7 });
    if (snippets)
      for (const [label, insertText] of Object.entries(templates))
        add({
          label: label + " …",
          kind: 15,
          insertText,
          insertTextFormat: 2,
          detail: "Blood snippet",
        });
  }
  return [...found.values()].slice(0, 250);
}

// Only offer call hints when a function has an unambiguous declaration.
function calls(mask, items, limit) {
  const functions = new Map(),
    stack = [],
    hints = [];
  for (const item of items)
    if (item.params) functions.set(item.label, functions.has(item.label) ? null : item);
  for (const token of mask.slice(0, limit).matchAll(/[()[\]{},]|[^\s()[\]{},]+/g)) {
    const part = token[0],
      k = token.index,
      frame = stack.at(-1);
    if (part === ",") {
      if (frame) {
        frame.arg++;
        frame.start = true;
      }
      continue;
    }
    if ([")", "]", "}"].includes(part)) {
      stack.pop();
      continue;
    }
    if (frame?.start) {
      const name = frame.fn?.params[frame.arg]?.name;
      if (name && name !== part && !name.startsWith("_")) hints.push({ at: k, name });
      frame.start = false;
    }
    if (["(", "[", "{"].includes(part)) {
      const prev = mask.slice(Math.max(0, k - 120), k);
      const name =
        part === "(" && !/\bfn\s+[\w.]+\s*$/.test(prev) && prev.match(/([\w.]+)\s*$/)?.[1];
      stack.push({
        fn: libraryCalls.get(name) || (name ? functions.get(name.split(".").at(-1)) : undefined),
        arg: 0,
        start: true,
      });
    }
  }
  return { hints, active: stack.reverse().find((f) => f.fn) };
}
let snippets = false,
  root;
function handle(method, p = {}) {
  if (method === "shutdown") return null;
  if (method === "initialize") {
    root = p.rootUri;
    snippets = !!p.capabilities?.textDocument?.completion?.completionItem?.snippetSupport;
    return {
      capabilities: {
        textDocumentSync: 1,
        completionProvider: { triggerCharacters: ["."] },
        signatureHelpProvider: { triggerCharacters: ["(", ","] },
        inlayHintProvider: true,
        documentFormattingProvider: true,
      },
    };
  }
  if (method === "initialized") {
    loadLibrary();
    if (root) workspace(root).catch(() => {});
    return;
  }
  if (method === "workspace/didChangeWatchedFiles") {
    for (const f of p.changes) if (f.uri.endsWith(".blood")) disk(f.uri);
    return;
  }
  const uri = p.textDocument?.uri;
  if (method === "textDocument/didOpen") return update(uri, p.textDocument.text);
  if (method === "textDocument/didChange") return update(uri, p.contentChanges.at(-1).text);
  if (method === "textDocument/didClose") {
    docs.delete(uri);
    index.delete(uri);
    disk(uri);
    return;
  }
  const doc = docs.get(uri);
  if (!doc) return null;
  const { text, mask } = doc;
  if (method === "textDocument/formatting") {
    const newText = format(text, p.options);
    return text === newText
      ? []
      : [
          {
            range: { start: { line: 0, character: 0 }, end: position(text, text.length) },
            newText,
          },
        ];
  }
  const items = [...index.values()].flat();
  const at = p.position ? offset(text, p.position) : text.length;
  if (method === "textDocument/completion")
    return { isIncomplete: true, items: complete(doc, at, items, snippets) };
  if (method === "textDocument/signatureHelp") {
    const f = calls(mask, items, at).active;
    return f
      ? {
          signatures: [
            { label: f.fn.detail, parameters: f.fn.params.map(({ label }) => ({ label })) },
          ],
          activeSignature: 0,
          activeParameter: Math.min(f.arg, Math.max(0, f.fn.params.length - 1)),
        }
      : null;
  }
  if (method === "textDocument/inlayHint") {
    const start = offset(text, p.range.start),
      end = offset(text, p.range.end);
    return calls(mask, items, end)
      .hints.filter((h) => h.at >= start)
      .map((h) => ({
        position: position(text, h.at),
        label: h.name + ":",
        kind: 2,
        paddingRight: true,
      }));
  }
  return null;
}
function serve() {
  let buffer = Buffer.alloc(0);
  process.stdin.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const split = buffer.indexOf("\r\n\r\n");
      if (split < 0) return;
      const length = Number(
        buffer.toString("ascii", 0, split).match(/Content-Length:\s*(\d+)/i)?.[1],
      );
      if (!Number.isSafeInteger(length)) process.exit(1);
      const end = split + 4 + length;
      if (buffer.length < end) return;
      const { id, method, params } = JSON.parse(buffer.toString("utf8", split + 4, end));
      buffer = buffer.subarray(end);
      if (method === "exit") process.exit(0);
      const response = { jsonrpc: "2.0", id };
      try {
        response.result = handle(method, params) ?? null;
      } catch (e) {
        response.error = { code: -32603, message: String(e) };
      }
      if (id !== undefined) {
        const json = JSON.stringify(response);
        process.stdout.write("Content-Length: " + Buffer.byteLength(json) + "\r\n\r\n" + json);
      }
    }
  });
}
if (!module.parent) serve();
module.exports = { scan, format, handle, position, workspace, readLibrary };
