# Keeping several corrections on the same surface

A labeling session can span many positions on a single, very large prediction image. Separate TIFFs use the same filenames for each position. Extracting them into one directory could replace earlier work. Scroll Ink Brush keeps a compressed draft per tile in the tab and produces one native-grid export per segment. Each exported ZIP also carries a small, reusable record of just the reviewed marks.

## Combine sessions offline

1. In the editor, inspect the model and the source, correct the draft and mark only areas you have checked. Move to another tile if needed. **Export TIFFs** collects the current segment. Save other segments separately.
2. Extract each ZIP to a new directory. Keep its `annotation.json` and source provenance. The review record is `reviews.json`, inside the segment subdirectory.
3. From the source folder, use Node.js 24 with the pinned `labels.json` present. Pass the actual record paths. Use a new ZIP name each time.

```sh
node join.cjs overlay combined.zip path/to/first/reviews.json path/to/second/reviews.json
node join.cjs extend extended.zip path/to/first/reviews.json path/to/second/reviews.json
```

**Choose one purpose.** Overlay writes supervision only at reviewed pixels. Extend starts from the pinned public release. It writes only where original supervision and validation are both zero. Existing ink outside supervision also stays byte-for-byte intact unless an eligible explicit mark replaces it. Always check supervision before using the ink channel. `stats.skippedDisagreements` counts reviewed pixels that differ from already supervised labels left in place by Extend. In either mode the review record keeps all allowed marks.

**Check the split.** Validation is recognized at any nonzero value. Attempts to mark protected pixels in the editor skip them. The writer also independently rejects a record that includes them. A and K have published validation covering all of their originally supervised pixels. On B, E and F no validation was provided in this release. A separate split, spatial buffers between patches, or a designated test scroll still require project-specific exclusion.

**Resolve disagreements deliberately.** Inputs must have the same segment, prediction tag, surface, grid and label release. Two records for the same tile need matching prediction hashes. Agreeing overlaps count once. The first conflicting sign aborts with native X and Y coordinates before writing a file. Check that point in the editor and use a corrected input. There is no last-writer priority. The merge is a union, so an absent mark cannot undo an older mark. Do not combine a superseded snapshot with its replacement. Older, single-tile ZIPs without a review record cannot be merged by this command.

Each review tile is a 1024 × 1024 byte array in row-major order, Deflate with a zlib wrapper and standard base64. Values 0, 1 and 2 encode unknown, checked background and checked ink. Coordinates are native YX. Tile hashes bind the decoded record to its origin, source prediction hash and release metadata. These are integrity checks. They cannot authenticate a reviewer or establish that a mark is correct. Use trusted records only. The CLI accepts at most 64 MiB of input JSON per invocation and preserves a digest for each input. It needs no network. File history lives with the originals.

## Verification on real scrolls

These are mechanical tests on published data. **Never train on the test outputs.** The stress test reverses the center class with one guided stroke and marks the entire tile outside validation. It measures file handling. No one inspected those marks as labels. This test is separate from the brush evaluation.

| Segment and method | ZIPs | Output bytes | Median time, ms | Highest peak RSS, KiB |
|---|---:|---:|---:|---:|
| PHerc. 814 · 46527, separate | 8 | 2,176,089 | 205.74 | 155,872 |
| Same, overlay | 1 | 383,904 | 466.77 | 163,540 |
| Same, extend | 1 | 555,959 | 530.49 | 167,808 |
| PHerc. 139 · w045, separate | 9 | 13,941,089 | 431.01 | 170,552 |
| Same, overlay | 1 | 1,667,009 | 594.28 | 162,384 |
| Same, extend | 1 | 2,500,516 | 648.30 | 171,252 |

The combined overlays occupied 82.4% and 88.0% fewer bytes than the sums of the separate full-grid exports, respectively. Most savings come from writing blank areas once. The price was 261 and 163 ms more processing at the median. Extend includes the original label set and a third TIFF for validation. Comparing these figures to a tool already exporting multiple regions would require a different baseline. No network transfer occurs during export. Preparing the eight-segment release once read 1,637,895 bytes across 42 metadata and shard objects, excluding retries and headers. Embedding the sparse label set adds 3,730,114 bytes to the offline HTML before code.

| Segment | Tested pixels outside validation | Positive | Checked negative | Protected pixels in test tiles | Eligible extensions | Already supervised |
|---|---:|---:|---:|---:|---:|---:|
| PHerc. 814 | 5,995,110 | 1,916,095 | 4,079,015 | 2,393,498 | 839,526 | 5,155,584 |
| PHerc. 139 | 8,799,471 | 1,852,668 | 6,946,803 | 637,713 | 3,273,315 | 5,526,156 |

Every decoded overlay matched the separate exports at all marked coordinates and was empty elsewhere. Each extension preserved the original validation plane, supervised labels and all other unchanged pixels across the entire image. This includes incomplete edge tiles. The two resulting supervision totals were 10,253,951 and 12,044,660. The corresponding public validation totals remained 2,565,130 and 1,149,172. The extension left 653,351 and 1,109,094 disagreements with previously supervised pixels unchanged. Those disagreements are properties of the mechanical fixture.

The independent Python check recomputes the stroke with SciPy and verifies every tile, ZIP CRC, native location and file hash. It joins two overlapping records and verifies that trying to overwrite the result fails. A separate local check loaded all six extended TIFFs through Pillow 13.0.0 and matched full-size histograms. The isolated image discovery functions of [villa 2546c08](https://github.com/ScrollPrize/villa/blob/2546c088cca73607fcbfd2a657177c39524183cf/vesuvius/src/vesuvius/ink_detection/preprocessing/create_label_zarrs.py) recognized all six. The full upstream converter and training were not exercised.

## Reproduce

Use Node.js 24 and Python 3.12 with NumPy and SciPy for the independent cross-check. Run from this directory. Prepare missing `labels.json` using `node get-labels.cjs` and reuse the first [benchmark packet directory](BENCHMARK.md#reproduce). The test directory must be new.

```sh
node check-release.cjs
node review-test.cjs
node batch.cjs ../packets 3 ../test-exports
python verify-batch.py ../packets ../test-exports
```

[Raw observations](batch-results.json) were collected on Windows, Intel Core Ultra 5 125H, Node 24.24.0. Each of the three repetitions rotated method order and started a fresh Node process per method and segment. Time excludes packet reads, constructing the same fixture for each method and saving files to disk. Separate times the original single-tile export for each tile. The multi-tile methods include retaining drafts, encoding portable records, validating them and writing one in-memory ZIP. Peak resident set size covers the whole process including fixture construction. It can vary between runs. Small timing differences should not be interpreted as general speedups. See [the brush study](BENCHMARK.md) for a separate quality comparison and [README](README.md) for credits, usage and limitations.
