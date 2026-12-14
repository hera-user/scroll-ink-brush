# How much can eight simulated corrections change an ink mask?

**Result.** The default guided brush removed 68.21% of the initial disagreements with released annotations, compared with 49.51% for a fixed 88-pixel disk and 63.68% for an adaptive disk. When clicks were displaced, the figures fell to 52.96%, 47.15% and 48.55%. A stronger control with perfect knowledge of which round radius to use can outperform Guided under displacement. Keep the round brush available.

[Build the editor and inspect every patch and step](../README.md) · [Locked design](protocol.md) · [Complete aggregate results](results.txt)

## What the experiment measures

The [ink detection tutorial](https://vesuviuschallenge.org/tutorial5) describes extending labels and the supervision mask together. A thresholded model output often needs both additions and removals. Can a signed click adapt to the local stroke and avoid changing background on the far side of an existing boundary?

This is an experiment in interactive mask correction. The simulation knows the released labels when choosing clicks. A person does not have such perfect information. Benefit to human speed, gains after retraining, independent evidence of ink and new readings have not been established.

### Inputs and separation

All source keys, scan IDs, sizes, version tags and native coordinates are in [catalog.json](catalog.json) and [manifest.json](manifest.json). The prediction is the April 17, 2026 tile256-stride128 grayscale TIFF. The references are the September 18, 2026 inklabels, supervision and validation Zarr arrays on the same grid. Sources are in the [Vesuvius public dataset](https://vesuviuschallenge.org/data). The human-guided labels can depend on model predictions. Upstream training overlap is unknown.

Development used 23 downsampled fields from PHerc. 139 w041, w035 and w043 and PHerc. 841 w00. PHerc. 139 w041 was also inspected at native resolution. The [protocol](protocol.md) was recorded before testing different segments at native resolution. Local SHA-256 of that file was `fd9c746b1f8c5b89503d3da72a6a0b29803e825485a1aa61a84e1ff9b7325fb8`. This is a local record without an external timestamp.

For each test segment take **all** complete grid-aligned 1024 × 1024 tiles with at least 50% supervision. There is no selection on ink prevalence, base accuracy or observed gains. G and H are new scrolls. J and K are different segments of development scrolls. Physical overlap with other surfaces has not been ruled out. Neighboring tiles can be correlated.

| ID | Scroll and segment | Tiles | Starting errors | Fixed disk removed | Adaptive disk removed | Guided removed |
|---|---|---:|---:|---:|---:|---:|
| G | PHerc. 814 · 46527 | 8 | 734,439 | 33.03% | 51.76% | 56.50% |
| H | PHerc. 1667 · w029 | 24 | 2,860,826 | 51.50% | 62.65% | 67.86% |
| J | PHerc. 139 · w045 | 9 | 926,537 | 55.24% | 74.93% | 76.41% |
| K | PHerc. 841 · auto_grown_20260220144552896 | 17 | 2,231,840 | 49.99% | 64.27% | 69.10% |
| Pooled | Centered policy | 58 | 6,753,642 | 49.51% | 63.68% | 68.21% |

### Brush and simulated annotator

Initial ink is prediction intensity P ≥ 128. At click c with target class t, set s = +1 to add ink or −1 to remove it. Measure distance d to the nearest pixel already assigned to t. If absent, use infinity. For default Guided, the base radius is min(128, 1.4d + 8). For each candidate pixel x multiply this radius by clamp(1 + 0.6s(P(x) − P(c))/128, 0.28, 1.85) and cap the result at 224. Only the 4-connected component touching c, within that distance and still opposite to t, changes. Adaptive uses the base radius alone. Neither receives labels or a supervision mask. The operation is in [brush.js](brush.js).

The simulated annotator in [replay.cjs](replay.cjs) samples each mask every eight pixels at offset four. For each error polarity it computes the largest inscribed disk against the sampled nonerror pixels and exterior. Select the largest, with ties favoring missed ink, then row-major order. Recompute independently after each tool's edit. The displaced control shifts half that radius at a fixed rotating angle, retaining the original center if the shifted point is invalid. The simulation stops when no sampled errors remain and carries scores forward. There are 928 trajectories and 7,392 executed clicks.

The primary statistic is one minus total final supervised errors divided by total original supervised errors. Counts are at native resolution, across 45,703,968 supervised pixels including 14,931,454 ink pixels. Micro Dice is twice total true positives divided by total predicted positives plus total reference positives under supervision. No per-pixel independence assumption is needed for these descriptive counts.

### Results and failure cases

| Tool | Initial Dice | Removed at 1 | Removed at 4 | Removed at 8 | Errors at 8 | Dice at 8 | Tiles halved |
|---|---:|---:|---:|---:|---:|---:|---:|
| Round, r88 | .7837 | 14.95% | 38.19% | 49.51% | 3,410,197 | .8877 | 25 |
| Adaptive radius alone | .7837 | 22.58% | 50.70% | 63.68% | 2,452,620 | .9187 | 46 |
| Guided | .7837 | 24.88% | 55.10% | 68.21% | 2,147,302 | .9288 | 51 |

The guided result with centered clicks corrected 5,121,216 originally wrong pixels and introduced 514,876 errors. Another 149,784 changes were outside supervision and could not be scored. The corresponding round brush counts were 4,301,135, 957,690 and 105,813. The editor requires a separate review action before export. The simulation never marks pixels for training.

Guided beat the fixed disk on 56 of 58 centered trajectories and 44 of 58 displaced trajectories. In the largest displaced loss, PHerc. 841 at X 10240, Y 4096, Guided left 91,234 disagreements and Round left 66,723. In the viewer select **Displaced → Weakest** to inspect this case. Reducing the edit radius or switching tools can matter near a boundary.

The intersection of supervision and the public validation mask contains 21,714,963 pixels across 29 patches. Centered errors there decreased 69.32% with Guided and 50.77% with Round. Clicks still use all supervised pixels, including the validation region. This is a descriptive subset and cannot establish generalization to hidden labels.

### Additional controls

- [Frozen comparisons](results.txt) include fixed disks of radii 56, 72, 88 and 112, a connected wand, and a disk inscribed using the simulated annotator's error distance. Guided has more compute cost. Its median stamp took 0.28 ms and p95 1.90 ms, compared with 0.04 ms and 0.08 ms for r88. These timings exclude locating clicks, drawing, network and human time.
- [Flexible size test](radius-results.json) was added after viewing results. Let an oracle use labels to select the highest net gain at each click among radii 16, 32, 56, 88, 128, 176 and 224 for each tool. Centered results are 71.89% Guided and 68.09% Round. **Displaced results reverse the ordering**, with 59.58% Guided and 64.74% Round. This is a greedy, label-informed comparison. A user dragging a continuous stroke may also behave differently from a succession of clicks.
- [Threshold fill test](flood-results.txt) is exploratory. Related work includes [manual annotation and prediction overlays](https://github.com/ScrollPrize/villa/pull/2532) and [a VC3D proposal with assist, editing history and recovery](https://github.com/ScrollPrize/villa/pull/2926). The independently implemented control is a four-neighbor flood in a 225-pixel square, with intensity at least the seed minus a slack for additions or at most the seed plus a slack for removals. The best fixed slack in hindsight removed 51.03% centered and 50.55% displaced. Allowing the oracle to pick a slack at each click reached 58.13% and 57.91%. These figures describe this control only. They do not benchmark the native VC3D application or establish priority over all editing software.

## Second test on six more segments

We used the first 58 patches as development data for an experimental edit that shifts the brush center toward nearby pixels of the requested class. To avoid testing the change on those same patches, the [follow-up design](second-protocol.md) specified a new cohort and decision rule before acquiring its pixel data. The default brush, V1, was unchanged. The shifted V2 is separate research code, excluded from the editor.

For each of six sources with unused matching data, choose the lexicographically first unused segment. The sources are PHerc. 9B, 500P2, Paris 4, 139, 1667 and 841. Of 272 eligible patches across the six segments, select twelve per segment by the lowest SHA-256 of the sample ID, segment and coordinates. The [source manifest](second-cohort.json) pins each input. There is no validation-mask subset. The [full results](second-results.txt) include all six sources and the subgroups.

**Correction to the recorded design.** The plan mistakenly called all three new samples scrolls. The official catalog classifies [PHerc. 9B](https://scrollprize.org/data_browser/PHerc0009B) and [PHerc. 500P2](https://scrollprize.org/data_browser/PHerc0500P2) as fragments. Paris 4 is the only new rolled scroll. The planned minimum of two new scrolls was therefore missed. All samples remain included, with an additional breakdown by type. The original design is preserved unchanged.

| Tool | Centered, 72 patches | Displaced, 72 patches | Displaced, 36 new-sample patches | New errors under displacement |
|---|---:|---:|---:|---:|
| Fixed disk, r88 | 48.53% | 45.91% | 38.35% | 836,226 |
| Radius alone | 61.19% | 44.98% | 39.79% | 624,453 |
| Guided V1 | 66.26% | 49.88% | 43.71% | 606,787 |
| Shifted V2 | 67.25% | 56.95% | 50.88% | 615,807 |

Percentages are net removal of disagreements after up to eight simulated clicks. V2 left 484,282 fewer displaced errors overall than V1. It also turned **9,020 more initially correct pixels into errors**. The predefined rule included a requirement to avoid this increase, so the editor keeps V1. On the 48 rolled-scroll patches, Guided V1 removed 67.81% centered and 51.17% displaced, versus 50.23% and 47.41% for the fixed disk. V2 introduced 8,417 fewer displaced errors on scrolls and 17,437 more on fragments. This split was examined after testing and cannot by itself justify a different default by sample type.

The V2 code in [shift.cjs](shift.cjs) preserves the function from the exploratory script named in the design. File hashes in that design describe the original local scripts. The shipped script omits the exploratory driver.

To reproduce the second test separately, run the following in the source folder. The download was 10,971,911 bytes across all six segments. The packets each have three uint8 planes for prediction, ink and supervision. The report verifies all 576 trajectories after removing hardware timings. A successful run ends with `Keep V1`.

```sh
node second-prepare.cjs ../second-packets
node second-replay.cjs ../second-packets > ../second.jsonl
python second-report.py ../second.jsonl
```

## Reproduce

Use Node.js 24 and Python 3.12 in the source folder. Use a fresh scratch directory outside it. The main commands need only the standard libraries. In Windows PowerShell use version 7.4+ for UTF-8 native redirection. The example below writes scratch files one directory up.

```sh
node prepare.cjs ../packets
node replay.cjs ../packets > ../replay.jsonl
python report.py ../replay.jsonl
node evidence.cjs ../packets ../replay.jsonl ../Brush-Evidence.html
node radius.cjs ../packets > ../radius.jsonl
node flood.cjs ../packets
```

The first command reads only the pinned release. It verifies SHA-256, shard CRC32C, shape and codec assumptions. It selects coordinates using supervision counts, before reading predictions. Packets are zlib-compressed arrays of four concatenated 1024² uint8 planes in row-major order, named by segment ID, Y and X. Each contains intensity 0–255 followed by binary ink, supervision and validation. Unexpected input versions fail closed. The narrow decoder targets this one Zarr layout.

An optional independent cross-check uses NumPy 2.3.5 and SciPy 1.18.1. It reconstructs click locations with a Euclidean distance transform and paints with array operations and connected components. Remove `--full` to replay just Guided with this second implementation. Timings are excluded from the canonical log hash. See [cross-check results](crosscheck-results.txt).

```sh
python crosscheck.py ../packets ../replay.jsonl --full
```

### Bounded comparison with full downloads

An optional check with Pillow 13.0.0 reads two complete, version-pinned prediction files once each, about 34.7 MB in total, plus two selected tiles. Run `python check_ranges.py ../packets`. This does not download the full scroll volume.

Each fresh Node process fetches either the full TIFF or the header and one tile, then uses the same tile parser and Deflate decoder. This isolates the cost of retrieving one patch with two access strategies. Full download runs first on K and second on G. Process peak RSS and elapsed time cover the request through decoding, before the independent Pillow test. Network figures are individual observations. [Raw measurements](range-results.txt) include the hashes.

| Segment and origin | Method | Payload bytes | Seconds | Peak RSS, KiB |
|---|---|---:|---:|---:|
| G · X 1024 Y 5120 | Full file | 9,025,247 | 2.56 | 107,116 |
| G · X 1024 Y 5120 | Two ranges | 138,417 | 1.94 | 96,416 |
| K · X 8192 Y 3072 | Full file | 25,665,160 | 3.30 | 155,192 |
| K · X 8192 Y 3072 | Two ranges | 148,543 | 1.14 | 96,700 |

The direct pairs had identical decoded SHA-256 hashes. A separate unmodified whole-image Pillow/libtiff decode agreed pixel for pixel with all 25 prepared tiles from these two segments. Neither technique measures the performance of a native range-capable viewer.

### Verification scope

The single-tile export below is the original baseline. The editor now supports multiple tiles and optional extension of published labels. See [the two-segment export test](BATCH.md#verification-on-real-scrolls) for pixel parity and costs.

- Measured on Windows, Core Ultra 5 125H, 23.4 GiB system RAM, Node 24.24.0. A clean network reconstruction took 21.87 s, peak process RSS 172,600 KiB. Replaying the 58 packets took 35.36 s, peak 378,792 KiB. The initial timed replay was 37.06 s and 389,568 KiB. Machine load and network vary. These are whole-process benchmark costs.
- The benchmark read 8,079,904 prediction bytes with one 16 KiB header per file plus 899,806 bytes of label metadata and shards. The four complete TIFFs total 225,052,318 bytes. The editor reads the header per tile, which would bring the same 58 prediction reads to 8,964,640 bytes. These figures exclude HTTP overhead, retries, CT and optional JPEG overviews. Byte ranges are an existing TIFF capability.
- The staged Blosc chunks matched the JavaScript numcodecs 0.3.2 decoder. Every reconstructed packet matched the frozen hashes. The second replay matched every click and score after excluding timing. The independent SciPy implementation matched 7,392 click locations, changed counts and resulting error counts.
- A programmatic export test selected a 237 × 209 rectangle at native X 7816, Y 7390. The exported pair contained 49,533 supervised pixels and 42,548 positives. All other pixels had zero supervision. [verify_export.py](verify_export.py) checks ZIP CRC, hashes, offsets and TIFF contents. Pillow 13.0.0 also decoded both full 31,200 × 24,080 files. Isolated, unmodified file discovery functions from [villa 2546c08](https://github.com/ScrollPrize/villa/tree/2546c088cca73607fcbfd2a657177c39524183cf) identified both files. The native application, full label conversion and training have not been run.
- Chrome tab checks covered preview, actual painting, undo/redo, the review gate, CT selection, source streaming, overview picking and replay controls. The test inputs were generated by software. No human annotation or adoption is implied.

[Data credits, usage and limitations](README.md#review-and-credit)
