# Scroll Ink Brush

A local editor for correcting released Vesuvius Challenge ink predictions. It lets an annotator try a shape-aware correction, inspect the corresponding CT layers and mark exactly which foreground and background pixels to export. The editor uses the original coordinates throughout. It can work on one tile of a large prediction file without loading the entire scan.

[Build the editor and comparison viewer](../README.md) · [Methods and results](BENCHMARK.md)

The [second test](BENCHMARK.md#second-test-on-six-more-segments) checked 72 additional patches. The two tests cover 106 patches from five scrolls and 24 from two fragments. A proposed change reduced the overall disagreement count but introduced more new errors with off-center clicks. The editor retains the original brush.

## Try the included example

For a short drag exercise, click **Try Trace** and follow the numbered guide. **Exit practice** discards the exercise and restores any earlier draft and reviews. See the [Trace study](../Trace/README.md). The following steps use regular editing mode.

Open `Scroll-Ink-Brush.html` in current desktop Chrome. The first example runs offline. The English interface is intended for the scroll annotation community.

1. On PHerc. 139 w041, **Labels** on the left shows the published reference. White denotes ink, dark denotes background and grey denotes unknown. The right panel starts from the April prediction thresholded at 128.
2. Hover over the right image about 77% across and 33% down. The left ring follows your position. The gold area previews exactly which pixels the next click would change. Select **+ Ink** and **Guided**, then click inside the missing diagonal. A click at native X 7956, Y 7508 changes 52,232 pixels and lowers disagreements from 281,887 to 229,655. A nearby click will give a different number.
3. **Undo**, switch to **Round** and click the same position. At exactly the coordinates above, the default round brush changes 24,313 pixels. This is a development example. Use the separate comparison page to see the test cases, including failures.
4. Choose **Prediction** to inspect grayscale scores or **CT** to inspect five registered planes. They are sampled at one quarter the native lateral resolution, then enlarged with a display contrast adjustment. Scroll to zoom, drag the left panel to pan and click the zoom factor to reset. Alt + wheel over the draft changes the radius. Use **− No ink** to remove excess marks. Round supports dragging.
5. Use **Mark area** only after examining both the strokes and the background inside a rectangle. **Unmark** removes uncertain parts. Painting clears existing review flags on edited pixels. Undo and redo restore both masks, with up to 18 undo steps. There is no autosave. Closing or reloading the tab discards unsaved work.

The example is for practicing the controls. A prediction, visual resemblance or lower disagreement count alone cannot establish ink. Do not use practice annotations as training or evaluation data.

## Work on a different area

**Choose tile** shows the wider prediction with a gold locator. Click it or enter a zero-based column and row. For other segments, **Load overview** requests the published JPEG on demand. Edge strips shorter than a full tile are unavailable. The selector clamps clicks in those strips to the last complete tile. **Fetch tile** replaces the draft and reads a 16 KiB header and just one compressed 1024 × 1024 tile.

Eight fixed segments are in [catalog.json](catalog.json). Remote tiles open in Prediction view. Select **Labels** to reveal released labels where they exist. **CT → Load plane** reads four 16 KiB ranges for one plane of the level-2 surface volume. Only depths 46, 50, 54, 58 and 62 are exposed. The byte count below the editor covers the last tile fetch or full import and any subsequent CT reads on the open tile. The chooser reports overview bytes separately.

Your draft and review marks survive tile changes in this tab. The undo stack resets at each switch. A green outline in the overview marks a reviewed tile. **Jump to a reviewed tile** sets the column and row, then **Fetch tile** reopens it. Use **Local example** to reopen the example offline. Reopening any other tile needs its original prediction again. Export before closing or refreshing the tab.

In a fresh tab, use **Resume reviews** with an unchanged export ZIP or `reviews.json`. [Read how this restores checked pixels](../Resume/README.md). Unreviewed changes and the old undo stack cannot be recovered from the review record. If work already exists on the same tile, the editor accepts an identical review and refuses a different one. Use separate tabs for comparisons.

All these requests go directly to the [public data bucket](https://vesuviuschallenge.org/data) without credentials. The editor sends no corrections or annotations. Selecting a remote area reveals the requested public object and byte ranges to the host. A source version change, failed byte range, missing network or browser restriction can block remote loading. Return to **Local example** to work offline.

## Understand the output before training

**Export TIFFs** writes one ZIP covering all reviewed tiles of the active segment. Save each segment separately. The ZIP name includes a digest prefix. Always use an empty extraction directory. The [merge guide](BATCH.md) explains cross-session merging and its limits.

- **Reviews only** makes a separate overlay. Outside your marks, supervision is zero. A checked positive is 255 in both images. A checked negative is 0 in ink and 255 in supervision.
- **Extend published labels** copies the published label set and fills reviewed gaps only. Existing supervision and every protected pixel stay intact. The app reports any reviewed disagreements it skipped. When there is nothing to add, use Reviews only to preserve the separate edits.
- Purple stripes show published validation regions. Both modes exclude new marks there. A, G, H, J and K have validation masks. B, E and F have none in this release. Check your own split, including any held-out surfaces. Do not assume an unlabeled pixel is background.

```text
<segment>/
  <segment>_inklabels.tif
  <segment>_supervision_mask.tif
  <segment>_validation_mask.tif   (extend mode if supplied)
  annotation.json
  reviews.json
```

The TIFFs are single-page, 8-bit grayscale, Deflate-compressed, tiled 1024 × 1024 and aligned to the entire native map. The writer compresses a blank tile once and reuses its bytes. A conventional image reader can still allocate the full raster. For the example this is about 717 MiB per image. The sidecars record source keys and version, shape, tile origins and hashes. Browser exports also include action history. Brush points are local XY. Rectangles use exclusive right and bottom edges. Array shapes and origins use YX.

Before any training, check additional labels and validation exclusions at the matching resolution. Confirm that the prediction and surface refer to the same mesh and scan. A native 2.4 µm label must not simply be paired with a 9.6 µm input on another grid. The exports contain no surface volume.

The names follow the [official iterative labeling tutorial](https://vesuviuschallenge.org/tutorial5) and [villa's image discovery code](https://github.com/ScrollPrize/villa/blob/2546c088cca73607fcbfd2a657177c39524183cf/vesuvius/src/vesuvius/ink_detection/preprocessing/create_label_zarrs.py). In an existing compatible environment the documented conversion command is

```sh
uv run --extra models python -m vesuvius.ink_detection.preprocessing.create_label_zarrs /path/to/isolated/export-root
```

For the optional [OME-Zarr converter](../Brush-to-Zarr/README.md), keep the ZIP intact. It creates six levels for each exported mask. Full native loading and model training remain unverified. See the [original verification scope](BENCHMARK.md#verification-scope).

## Rebuild and verify

Run these commands in this source folder using Node.js 24 and Python 3.12. The main workflow uses their standard libraries. Use fresh output paths. With a code-only copy, run `node get-demo.cjs` and `node get-labels.cjs` once for missing `demo.json` and `labels.json` respectively. They read the public dataset. The [quick start](../README.md) automates both commands.

```sh
python build.py
node selftest.cjs
python verify_export.py
node review-test.cjs
node selftest.cjs --online
```

The first command validates the original masks and writes the standalone editor one directory up. The next two check the unchanged single-tile baseline. The fourth exercises the new review records, conflicts and exclusions. The optional online check compares the embedded example to the original prediction, overview, labels, supervision and all five CT planes. To regenerate the results and comparison page, follow [BENCHMARK.md](BENCHMARK.md#reproduce). For multi-tile checks see [BATCH.md](BATCH.md).

## Review and credit

The editor uses [stroke.js](../Trace/stroke.js) and [trace.js](../Trace/trace.js) for brush strokes, [tiles.js](tiles.js) for reads and file encoding, [reviews.js](reviews.js) for review and merge rules, and [app.js](app.js) for interaction. [brush.js](brush.js) and [replay.cjs](replay.cjs) preserve the exact original click experiment. The [example check](../Trace/smoke.cjs) compares both implementations for Guided and Round. This is an independent AI-assisted research prototype.

Giorgio Angelotti, Stephen Parsons, Sean Johnson, Elian Rafael Dal Prà, Johannes Rudolph, Paul Tafforeau, Alessandro Mirone, Paul Henderson, Hendrik Schilling, Forrest McDonald, David Josey, Youssef Nader, C. Seth Parker, W. Brent Seales. *Vesuvius Challenge – CT Scans of Herculaneum Papyri.* Vesuvius Challenge. See the [data credits](https://vesuviuschallenge.org/data). The examples use published predictions, labels, supervision and CT data. Crops, binary conversions, resampling, color overlays and simulated edits are identified above and in the benchmark. The data retain their [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) terms unless an asset states otherwise.

The code and scroll data have separate terms.
