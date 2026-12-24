"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { homedir } = require("node:os");
const { spawn, spawnSync } = require("node:child_process");
const downloads = ((module) => {
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const base = path.join(require("node:os").homedir(), ".cache", "blood-editors");

// Update the server, its matching store and the trusted release hashes together.
const analyzerVersion = "0.1.3";
const compilerVersion = "0.0.22";
const community = `https://github.com/shardmods/blood-editor-tools/releases/download/analyzer-${analyzerVersion}-1`;
const hashes = {
  "linux-x64":
    "7acd13d805d9529f405efb500dd96134362711606e500fbe353e618bab53b092",
  "darwin-arm64":
    "bca7352688d8a68ed227aba09963451ade3356544113f7fca957f6e8d8097b58",
};
function release(platform, official = false) {
  if (!official && platform === "win32-x64")
    return {
      url: `${community}/blood-analyzer-win32-x64.zip`,
      hash: "d81071901ba6873f6d6109889b024bab5ba13ee29da0a8898cbb07a2945d446d",
      dir: path.join(base, "analyzer", `win64-${analyzerVersion}-1`),
      binary: "blood-analyzer.exe",
      store: "std-store/sysroot.k2",
    };
  if (official && platform === "win32-x64")
    return {
      url: `https://github.com/anomalyco/blood/releases/download/v${compilerVersion}/blood-${compilerVersion}-windows-x86_64.zip`,
      hash: "52292dd17861f8f33edab7b8f395e52487d184c5da01c6e2392d2cb2132cfbff",
      dir: path.join(base, "windows", compilerVersion),
      binary: "bin/blood.exe",
      store: "share/blood/std-store/sysroot.k2",
    };
  if (official) {
    const asset = {
      "linux-x64": [
        "linux-x86_64",
        "f2189452575967f00d754e8a9c67dc6a915f9d8e8110b65514dcf52547e20b7b",
      ],
      "linux-arm64": [
        "linux-arm64",
        "2a40114ff137097ea3910351f8859762712af567d5d4387ccf92ed15071da468",
      ],
      "darwin-arm64": [
        "macos-arm64",
        "c25990eff1787df0a1be04a66173f5f46c32d0c9c90766ec3b28a70d6f17d5c4",
      ],
    }[platform];
    if (!asset) return null;
    return {
      url: `https://github.com/anomalyco/blood/releases/download/v${compilerVersion}/blood-${compilerVersion}-${asset[0]}.tar.gz`,
      hash: asset[1],
      dir: path.join(base, "toolchains", "v" + compilerVersion),
      binary: "blood",
      store: "std-store/sysroot.k2",
    };
  }
  if (!Object.hasOwn(hashes, platform)) return null;
  const patched = platform === "linux-x64";
  return {
    url: patched
      ? `${community}/blood-analyzer-linux-x64.tar.gz`
      : `https://github.com/sharifhsn/blood-analyzer/releases/download/v${analyzerVersion}/blood-analyzer-${platform}.tar.gz`,
    hash: hashes[platform],
    dir: path.join(base, "analyzer", platform, patched ? analyzerVersion + "-1" : analyzerVersion),
    binary: "blood-analyzer",
    store: "std-store/sysroot.k2",
  };
}
function offline() {
  return (
    ["true", "1"].includes(process.env.BLOOD_OFFLINE) ||
    process.env.BLOOD_AUTO_DOWNLOAD === "0"
  );
}
function run(command, args) {
  // Windows searches the current project before PATH for bare executables.
  if (process.platform === "win32")
    command = path.join(process.env.SystemRoot, "System32", command + ".exe");
  const result = spawnSync(command, args, {
    timeout: 150000,
    windowsHide: true,
  });
  if (result.status !== 0)
    throw Error(
      command +
        " failed: " +
        (result.error || result.stderr.toString().slice(-300)),
    );
}
function verify(file, expected) {
  const hash = createHash("sha256"),
    buffer = Buffer.alloc(1024 * 1024);
  const fd = fs.openSync(file, "r");
  try {
    let n;
    while ((n = fs.readSync(fd, buffer))) hash.update(buffer.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  if (hash.digest("hex") !== expected)
    throw Error("Blood download checksum mismatch");
}
function ready(spec, dir = spec.dir) {
  try {
    for (const name of [
      spec.binary,
      spec.store,
      ...(spec.binary === "blood-analyzer" ? ["blood"] : []),
    ]) {
      const file = path.join(dir, name);
      if (!fs.lstatSync(file).isFile()) return null;
      fs.accessSync(
        file,
        name === spec.store ? fs.constants.R_OK : fs.constants.X_OK,
      );
    }
    return path.join(dir, spec.binary);
  } catch {
    return null;
  }
}
// Both editor clients may launch together. Elect a single downloader and
// publish only complete installations via a same-filesystem rename.
function install(spec) {
  if (!spec) throw Error("No prebuilt release for this platform");
  const cached = ready(spec);
  if (cached) return cached;
  if (offline()) throw Error("Downloads disabled and no cached release");
  const parent = path.dirname(spec.dir),
    lock = spec.dir + ".lock";
  fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
  const until = Date.now() + 315000;
  for (;;) {
    try {
      fs.mkdirSync(lock);
      break;
    } catch (e) {
      if (e.code !== "EEXIST" || Date.now() > until) throw e;
      const stat = fs.statSync(lock, { throwIfNoEntry: false });
      if (stat && Date.now() - stat.mtimeMs > 310000) {
        try {
          fs.rmdirSync(lock);
        } catch {}
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150);
    }
  }
  // If the other client just failed, both must fall back together.
  const failed = spec.dir + ".failed";
  let tmp;
  try {
    const existing = ready(spec);
    if (existing) return existing;
    const last = fs.statSync(failed, { throwIfNoEntry: false });
    if (last && Date.now() - last.mtimeMs < 30000)
      throw Error("Download failed recently. Retry in 30 seconds.");
    tmp = fs.mkdtempSync(path.join(parent, ".stage-"));
    const archive = path.join(tmp, path.basename(spec.url)),
      dest = path.join(tmp, "out");
    fs.mkdirSync(dest);
    run("curl", [
      "-q",
      "--proto",
      "=https",
      "-fsSL",
      "--max-time",
      "140",
      "-o",
      archive,
      spec.url,
    ]);
    verify(archive, spec.hash);
    run("tar", ["-xf", archive, "-C", dest]);
    if (!ready(spec, dest)) throw Error("Incomplete Blood archive");
    if (fs.existsSync(spec.dir))
      fs.renameSync(spec.dir, path.join(tmp, "incomplete"));
    fs.renameSync(dest, spec.dir);
    fs.rmSync(failed, { force: true });
    return path.join(spec.dir, spec.binary);
  } catch (error) {
    if (tmp) fs.writeFileSync(failed, "");
    throw error;
  } finally {
    fs.rmdirSync(lock);
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  }
}
module.exports = { release, install, ready, offline, verify, compilerVersion };

return module.exports;})({exports:{}});
const platform = process.platform + "-" + process.arch;
const official = downloads.release(platform, true);
const analyzer = downloads.release(platform);
const optedIn = () =>
  process.env.BLOOD_ANALYZER === "1" || process.argv[2] === "--analyzer";
let warning, managedAnalyzer;
const home = homedir();
const exe = process.platform === "win32" ? "blood.exe" : "blood";
const managed = path.join(home, ".blood", "toolchains");
const cache = path.join(home, ".cache", "blood-editors");

function executable(file) {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}
function versions(base = managed) {
  if (!fs.existsSync(base)) return [];
  return fs
    .readdirSync(base)
    .filter(
      (v) => /^v\d+\.\d+\.\d+$/.test(v) && executable(path.join(base, v, exe)),
    )
    .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))
    .map((v) => v.slice(1));
}
function compiler() {
  const env = process.env;
  if (env.BLOOD_EXECUTABLE)
    return env.BLOOD_EXECUTABLE.replace(/^~\//, home + "/");
  const dirs = [
    ...(env.PATH || "").split(path.delimiter).filter(path.isAbsolute),
    path.join(env.BLOOD_HOME || path.join(home, ".blood"), "bin"),
    ...[".blood/bin", ".blood/default", ".local/bin", ".local/blood"].map((d) =>
      path.join(home, d),
    ),
  ];
  for (const dir of dirs) {
    const file = path.join(dir, exe);
    if (executable(file)) return file;
  }
  if (process.platform === "win32")
    return official && downloads.ready(official);
  const base = path.join(cache, "toolchains");
  const version = versions(base)[0];
  return version ? path.join(base, "v" + version, exe) : null;
}
function serverEnv(bin) {
  if (
    process.platform !== "win32" ||
    bin !== (analyzer && path.join(analyzer.dir, analyzer.binary))
  )
    return process.env;
  return {
    ...process.env,
    BLOOD_STD_STORE: path.join(analyzer.dir, "std-store"),
  };
}
function forkServer() {
  warning = undefined;
  managedAnalyzer = false;
  const file = process.env.BLOOD_SHARIFHSN_LSP;
  if (file && path.isAbsolute(file) && executable(file)) return file;
  if (!optedIn()) return null;
  try {
    const bin = downloads.install(analyzer);
    const probe = spawnSync(bin, ["--version"], {
      env: serverEnv(bin),
      timeout: 5000,
      windowsHide: true,
    });
    if (probe.status !== 0) throw Error("Analyzer could not start");
    managedAnalyzer = true;
    return bin;
  } catch (e) {
    warning = "Blood Analyzer unavailable. Using official Blood. " + e.message;
    console.error(warning);
    return null;
  }
}
function status() {
  return {
    warning,
    version: managedAnalyzer ? downloads.compilerVersion : null,
  };
}
function native() {
  const args = process.argv.slice(2);
  if (args[0] === "--analyzer") args.shift();
  const server = !args.length || (args.length === 1 && args[0] === "lsp");
  const fork = server && forkServer();
  let bin = fork || compiler();
  if (
    !bin &&
    (process.platform === "win32" || typeof require.main === "undefined")
  )
    bin = downloads.install(official);
  if (
    !bin &&
    ["linux", "darwin"].includes(process.platform) &&
    !["true", "1"].includes(process.env.BLOOD_OFFLINE) &&
    process.env.BLOOD_AUTO_DOWNLOAD !== "0"
  ) {
    // Official, checksum-verifying installer in a private cache. Leave user shims intact.
    fs.mkdirSync(cache, { recursive: true });
    const result = spawnSync(
      "/bin/sh",
      [
        path.join(__dirname, "install.sh"),
        "--repo",
        "anomalyco/blood",
        "--root",
        cache,
        "--version",
        "latest",
        "--no-default",
      ],
      { stdio: ["ignore", 2, 2], timeout: 240000 },
    );
    if (result.status !== 0)
      throw new Error(
        "Blood install failed. Set BLOOD_EXECUTABLE to a local compiler.",
      );
    bin = compiler();
  }
  if (!bin) throw new Error("Install Blood or set BLOOD_EXECUTABLE");
  const hints = managedAnalyzer && process.env.BLOOD_OWNERSHIP_HINTS !== "0";
  const child = spawn(bin, args.length ? args : ["lsp"], {
    env: fork ? serverEnv(fork) : process.env,
    stdio: hints ? ["pipe", "pipe", "inherit"] : "inherit",
  });
  if (hints) ((module) => {
"use strict";

// The analyzer uses full document sync. Augment its inlay replies using
// compiler hover data from the same buffer revision, never inferred writes.
function summarize(markdown) {
  if (
    typeof markdown !== "string" ||
    !/^`{3,}blood\r?\n[^\n]*\bfn\s/.test(markdown)
  )
    return "";
  const parts = [];
  for (const row of markdown
    .trimEnd()
    .split(/\r?\n\r?\n/)
    .reverse()) {
    const m =
      /^\*\*(May read|May change|Result may borrow)\*\* ((?:`[^`\n]+`)(?:, `[^`\n]+`)*(?:, …)?)$/.exec(
        row,
      );
    if (!m) break;
    parts.unshift(
      m[1].toLowerCase().replace("result ", "") +
        " " +
        m[2].replaceAll("`", ""),
    );
  }
  return parts.join(" · ");
}
function frames(stream, accept) {
  let data = Buffer.alloc(0);
  stream.on("data", (chunk) => {
    data = Buffer.concat([data, chunk]);
    for (;;) {
      const end = data.indexOf("\r\n\r\n");
      if (end < 0) return;
      const length = Number(
        data.toString("ascii", 0, end).match(/Content-Length:\s*(\d+)/i)?.[1],
      );
      if (!Number.isSafeInteger(length)) throw Error("Invalid LSP frame");
      const next = end + 4 + length;
      if (data.length < next) return;
      accept(JSON.parse(data.toString("utf8", end + 4, next)));
      data = data.subarray(next);
    }
  });
}
function send(stream, message) {
  const json = JSON.stringify(message);
  stream.write(
    "Content-Length: " + Buffer.byteLength(json) + "\r\n\r\n" + json,
  );
}
function bridge(child) {
  const docs = new Map(),
    pending = new Map(),
    lookups = new Map();
  let serial = 0;
  function flush(job) {
    clearTimeout(job.timer);
    pending.delete(job.id);
    for (const id of job.ids) lookups.delete(id);
    if (docs.get(job.uri) === job.doc && Array.isArray(job.reply.result))
      job.reply.result.push(...job.hints);
    send(process.stdout, job.reply);
  }
  frames(process.stdin, (msg) => {
    const { method, params: p, id } = msg,
      doc = p?.textDocument;
    if (
      method === "textDocument/didOpen" ||
      method === "textDocument/didChange"
    ) {
      const text = doc.text ?? p.contentChanges.at(-1)?.text;
      docs.set(doc.uri, text?.split(/\r?\n/));
    }
    if (method === "textDocument/didClose") docs.delete(doc.uri);
    if (method === "textDocument/inlayHint" && docs.get(doc.uri)) {
      pending.set(id, {
        id,
        uri: doc.uri,
        doc: docs.get(doc.uri),
        range: p.range,
        hints: [],
        ids: new Set(),
      });
    }
    if (method === "$/cancelRequest") {
      const job = pending.get(p.id);
      if (job?.reply) flush(job);
      else pending.delete(p.id);
    }
    send(child.stdin, msg);
  });
  process.stdin.on("end", () => child.stdin.end());
  child.stdin.on("error", (err) => {
    if (err.code !== "EPIPE") throw err;
  });
  frames(child.stdout, (msg) => {
    if (
      !msg.method &&
      typeof msg.id === "string" &&
      msg.id.startsWith("blood-ownership:")
    ) {
      const lookup = lookups.get(msg.id);
      if (!lookup) return;
      const { job, position } = lookup;
      const label = summarize(msg.result?.contents?.value);
      if (label)
        job.hints.push({
          position,
          label: label.length > 85 ? label.slice(0, 82) + "…" : label,
          tooltip: label,
          paddingLeft: true,
        });
      lookups.delete(msg.id);
      job.ids.delete(msg.id);
      if (!job.ids.size) flush(job);
      return;
    }
    const job = !msg.method && pending.get(msg.id);
    if (!job) return send(process.stdout, msg);
    job.reply = msg;
    if (msg.error || docs.get(job.uri) !== job.doc) return flush(job);
    msg.result ??= [];
    const { start, end } = job.range;
    for (
      let line = start.line;
      line <= end.line && line < job.doc.length && job.ids.size < 24;
      line++
    ) {
      const source = job.doc[line],
        character = source.length;
      const match = /^\s*(?:(?:pub|priv)\s+)?fn\s+[\w.]+/.exec(source);
      if (
        !match ||
        (line === end.line && character > end.character) ||
        (line === start.line && character < start.character)
      )
        continue;
      const id = "blood-ownership:" + ++serial;
      job.ids.add(id);
      lookups.set(id, { job, position: { line, character } });
      send(child.stdin, {
        jsonrpc: "2.0",
        id,
        method: "textDocument/hover",
        params: {
          textDocument: { uri: job.uri },
          position: { line, character: match[0].length - 1 },
        },
      });
    }
    if (!job.ids.size) flush(job);
    else job.timer = setTimeout(() => flush(job), 1200);
  });
}
module.exports = { bridge, summarize };

return module.exports;})({exports:{}}).bridge(child);
  for (const signal of ["SIGINT", "SIGTERM"])
    process.on(signal, () => child.kill(signal));
  child.on("close", (code) => process.exit(code ?? 1));
}
if (require.main === module || typeof require.main === "undefined") native();
module.exports = { compiler, versions, forkServer, serverEnv, status };
