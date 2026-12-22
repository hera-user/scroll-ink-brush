// Build a local editor from the checked public data. No package installation.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const {join} = require("node:path");
const {execFileSync} = require("node:child_process");
const {createHash} = require("node:crypto");
const {inflateSync, zstdDecompressSync} = require("node:zlib");

const src = join(__dirname, "Scroll-Ink-Brush");
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const read = name => fs.readFileSync(join(src, name), "utf8");
const run = name => execFileSync(process.execPath, [name], {cwd: src, stdio:"inherit"});
const args = process.argv.slice(2);
if (args.some(arg => arg !== "--offline")) {
  console.error("Usage: node start.cjs [--offline]");
  process.exit(2);
}

const missing = ["demo", "labels"].filter(name => !fs.existsSync(join(src,name+".json")));
if (missing.length) {
  if (args.includes("--offline")) {
    console.error("Offline build needs cached files: " + missing.map(s=>s+".json").join(", "));
    process.exit(1);
  }
  if (!zstdDecompressSync) throw Error("Use Node.js 24 with Zstandard support.");
  console.log("Reading missing data from the Vesuvius Challenge public S3 bucket.");
  for (const name of missing) run("get-"+name+".cjs");
}

// Pin the decoded bytes, including all CT planes, even on offline builds.
const example = JSON.parse(read("demo.json"));
const pinned = JSON.parse(read("manifest.json")).demo;
const catalog = JSON.parse(read("catalog.json"));
function check(b64, expected, size) {
  const data = inflateSync(Buffer.from(b64,"base64"), {maxOutputLength:size});
  assert.equal(data.length, size);
  assert.equal(sha(data), expected, "Example digest mismatch");
}
assert.equal(example.sha, pinned.p);
check(example.p, pinned.p, 1024*1024);
check(example.ref, pinned.ref, 1024*1024);
assert.deepEqual(Object.keys(example.ct), Object.keys(pinned.ct));
for (const [z,hash] of Object.entries(pinned.ct)) check(example.ct[z], hash, 256*256);
assert.equal(sha(Buffer.from(example.overview,"base64")), catalog.B.overviewSHA256);
for (const script of ["check-release.cjs","selftest.cjs","review-test.cjs","../Trace/smoke.cjs"]) run(script);

assert.equal(sha(read("predictions.json")), "54b3c5255b0f188c9c67201ca614167ce1dbc2177bc32d02c7658e60fbaae70f", "Prediction index differs");
let text = read("view.html.in");
const sources = {
  BRUSH:"../Trace/stroke.js", TRACE:"../Trace/trace.js",
  FILES:"tiles.js", REVIEWS:"reviews.js", RESUME:"resume.js", PREDICTIONS:"predictions.json", CATALOG:"catalog.json",
  DEMO:"demo.json", LABELS:"labels.json", NAVIGATION:"navigation.js", APP:"app.js", RESUME_UI:"resume-ui.js"
};
for (const [tag, file] of Object.entries(sources)) {
  const marker = "/*"+tag+"*/";
  const snippet = read(file).trimEnd();
  assert.equal(text.split(marker).length, 2, "Missing or repeated "+marker);
  if (/<\/script/i.test(snippet)) throw Error("Unexpected closing tag in "+file);
  text = text.replace(marker, () => snippet);
}
fs.writeFileSync(join(__dirname, "Scroll-Ink-Brush.html"), text);
console.log("Open Scroll-Ink-Brush.html in Chrome. SHA-256", sha(text));
