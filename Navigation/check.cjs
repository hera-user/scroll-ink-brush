// Run after node start.cjs. Use --live for two bounded public tile reads,
// or --packets DIR with the original 58-patch evidence cache.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const {join} = require("node:path");
const {createHash} = require("node:crypto");
const {inflateSync} = require("node:zlib");
const {ReviewLocations, reviewVisits, uncheckedEdits, gapEdits, reviewTargets} =
  require("../Scroll-Ink-Brush/navigation.js");
const brush = require("../Trace/stroke.js").create(1024, 1024);
const files = require("../Scroll-Ink-Brush/tiles.js");
const review = require("../Scroll-Ink-Brush/reviews.js");
const catalog = require("../Scroll-Ink-Brush/catalog.json");
const examples = require("./examples.json");
const sha = b => createHash("sha256").update(b).digest("hex");
const N = 1024 ** 2;

function totals() {
  const [header, ...lines] = fs.readFileSync(join(__dirname, "visits.csv"), "utf8")
    .trim().split(/\r?\n/);
  const names = header.split(",");
  const rows = lines.map(line => line.split(","));
  const value = (row, key) => Number(row[names.indexOf(key)]);
  const sum = (set, key) => set.reduce((n,r) => n + value(r, key), 0);
  const metrics = set => ["gaps","edits","simple","direct"].map(k => sum(set, k));
  assert.equal(rows.length, 260);
  assert.equal(new Set(rows.map(r => r.slice(0,3).join(","))).size, 260);
  assert.equal(rows.filter(r => value(r,"gaps") > 0).length, 44);
  assert.deepEqual(metrics(rows.filter(r => r[0] === "first")), [134469,809,62,54]);
  assert.deepEqual(metrics(rows.filter(r => r[0] === "second")), [49544,1086,39,30]);
  const held = rows.filter(r => value(r,"validation") === 1);
  assert.equal(held.length, 188);
  assert.deepEqual(metrics(held).slice(2), [70,58]);
  console.log("Recorded histories: 184013 candidate pixels, 101 filtered views, 84 direct.");
}

function verifyViews(p, d, m, l, v, expected) {
  const mask = gapEdits(p,d,m,l,v);
  assert.equal(sha(mask), expected.target);
  assert.equal(ReviewLocations.plan(uncheckedEdits(p,d,m)).windows.length, expected.stops);
  const route = reviewTargets(ReviewLocations,reviewVisits,uncheckedEdits,gapEdits);
  const start = route.start("gaps",p,d,m,l,v);
  assert.equal(start?.views ?? 0, expected.visits);
  const left = mask.slice();
  for (let i = 0; i < expected.visits; i++) {
    const stop = i ? route.move(1) : start;
    assert.equal(stop.index, i);
    assert.equal(stop.total, expected.gaps);
    const {x,y,px,py} = stop.v;
    assert(x >= 0 && x <= 896 && y >= 0 && y <= 896);
    assert(mask[py*1024+px]);
    for (let row=y; row<y+128; row++) left.fill(0, row*1024+x, row*1024+x+128);
  }
  assert(!left.includes(1));
  assert(!m.includes(1));
  route.reset();
  assert.equal(route.move(1), null);
}

async function run() {
  const args = process.argv.slice(2);
  totals();
  if (!args.length) return;
  const cached = args[0] === "--packets" && args.length === 2;
  assert(cached || (args[0] === "--live" && args.length === 1),
    "Use --live or --packets DIR");
  const atlas = require("../Scroll-Ink-Brush/labels.json");
  for (const e of examples) {
    const {key,x,y} = e, s = catalog[key];
    const p = cached
      ? inflateSync(fs.readFileSync(join(args[1],e.name)), {maxOutputLength:4*N}).subarray(0,N)
      : (await files.tile(s,x,y)).p;
    const {labels,held} = await review.reference(s,atlas[key],x,y);
    assert.deepEqual([sha(p),sha(labels),sha(held)], [e.scores,e.labels,e.held]);
    const draft = Uint8Array.from(p, q => Number(q >= 128));
    const marks = new Uint8Array(N);
    for (const step of e.rows) {
      const n = brush.stamp(p,draft,step.x,step.y,step.t,"guided",128,draft);
      assert.equal(n,step.n);
      assert.equal(sha(draft),step.digest);
      verifyViews(p,draft,marks,labels,held,step);
      console.log(s.name, step.gaps, "candidates in", step.visits, "views");
    }
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
