# From a reviewed brush export to OME-Zarr

**Scroll Ink Brush export guide · 14 December 2026**

The converter takes one segment ZIP from [Scroll Ink Brush](https://github.com/hera-user/scroll-ink-brush/tree/beaf64bf92e17d0e2b172967066f8e2ffe35eef8) and writes the ink, supervision and any included validation mask as separate multiscale label stores. It runs offline with Python 3.12 and the standard library. No network access, GPU, new account or software installation is needed for conversion.

## Convert one export

1. In the editor, mark only areas where you checked ink and background. Choose **Reviews only** for an isolated overlay or **Extend published labels** to preserve the existing release and add eligible new reviews. Export the original ZIP. Keep the source ZIP and the output separate from any existing dataset.
2. Put `ink_pyramid.py` alongside the ZIP. Replace `my-export.zip` in this command with the filename you downloaded. Choose a new output name.

```sh
python ink_pyramid.py my-export.zip new-labels
```

3. Look inside `new-labels`. Its segment folder holds `<segment>_inklabels.zarr`, `<segment>_supervision_mask.zarr` and, when present in the ZIP, `<segment>_validation_mask.zarr`. The adjacent `conversion.json` preserves the source information and records nonzero counts for every level. Compare the reported supervision count with the editor. Review the proposed labels and your data split before use.

Use the original v2 ZIP from the editor or its merge command. The script checks the ZIP members, recorded SHA-256 hashes, TIFF layout, image bounds and supervision total. It writes to a temporary folder before publishing the result. Existing output paths are refused. Use exports from a trusted source. The checksums identify changes to files and cannot authenticate a person or a review.

**Keep validation separate.** Reviews only writes two stores. A validation mask may be absent even when the source release contains one. Extension preserves the validation TIFF when the export includes it. No mask is invented for a segment without one. The tool cannot decide whether your split is independent. Exercise marks and all experiment fixtures are unsuitable for training.

### Relate the labels to a real volume

The converter writes labels only. For the project's [flat loader](https://github.com/ScrollPrize/villa/blob/2546c088cca73607fcbfd2a657177c39524183cf/vesuvius/docs/ink_detection.md), use `new-labels` as `segments_path`. Map the segment name to its corresponding surface volume with `surface_volume_paths`. The original surface URL is recorded in `conversion.json` under `source.surface`. Use your own local copy or approved data source. Select a matching `volume_scale` and check dimensions before training. Explicit surface paths allow the tested loader to discover a flat segment without a separate `x.tif`.

The output follows the [six-level layout](https://github.com/ScrollPrize/villa/blob/2546c088cca73607fcbfd2a657177c39524183cf/vesuvius/src/vesuvius/ink_detection/label_zarr.py) and [nearest-neighbor convention](https://github.com/ScrollPrize/villa/blob/2546c088cca73607fcbfd2a657177c39524183cf/vesuvius/tests/ink_detection/test_label_zarr_preprocessing.py). Level 0 is the native mask. Each subsequent level takes every second row and column starting at the top left. A thin mark can disappear at a coarser level. Each array has 65 depth planes with labels on plane 32, 65 × 128 × 128 chunks, unsigned bytes, C order, slash-separated keys and zero fill. Metadata uses OME-NGFF 0.4 and Zarr v2. The standalone writer uses [zlib](https://github.com/ScrollPrize/villa/blob/2546c088cca73607fcbfd2a657177c39524183cf/vc_reader/src/cpp/codecs.hpp). The upstream converter defaults to Blosc with Zstd, so compressed files differ.

## What the measurements establish

Both implementations in this package read the same ZIP, validate its contents, skip blank tiles and generate the same sparse chunks. The `--plain` control compresses the complete 65-plane chunk with zlib level 6. The default encoder reuses the leading and trailing empty planes as independent DEFLATE blocks, compresses the middle plane and computes the checksum of the complete stream. This avoids repeatedly filling and compressing 1 MiB of identical zeros for each stored chunk.

**Median local conversion time in seconds** from three runs per encoder on each input, with fresh Python processes and new output directories. Windows, Intel Core Ultra 5 125H, Python 3.12.16 and zlib 1.3.2. Measurements cover ZIP reads, checks and disk writes. Timing excludes input generation, independent comparisons and cleanup.

| Fixture | ZIP bytes | Stored chunks | Whole chunk | Reused blocks | Ratio | Output size change |
|---|---:|---:|---:|---:|---:|---:|
| PHerc. 139 w041, Trace overlay | 1,574,818 | 45 | 0.342 | 0.091 | 3.74× | +2.77% |
| PHerc. 814, overlay | 383,904 | 857 | 5.332 | 0.841 | 6.34× | +2.94% |
| PHerc. 814, extension | 555,959 | 1,642 | 10.195 | 1.584 | 6.44× | +3.01% |
| PHerc. 139 w045, overlay | 1,667,009 | 1,087 | 7.134 | 1.095 | 6.52× | +3.00% |
| PHerc. 139 w045, extension | 2,500,516 | 1,768 | 11.534 | 2.073 | 5.57× | +3.02% |

Median peak working sets for the default ranged from 27,092 to 27,644 KiB. Output sizes count file bytes, including metadata, and omit filesystem allocation overhead. The converter transfers no data over the network. Faster zlib level 1 and reusing only the prefix also lost to the default in the follow-up tests. Level 1 increased file bytes by over 325% compared with the level 6 control. See `perf.txt` and `alt.txt` for all timings and `design.md` for the decision criteria.

The speed ratios compare only the two standalone implementations. Native `vc_reader` speed, model accuracy, human annotation time and actual adoption are unmeasured. The converter was added after the original release. Related work includes a [PNG optimization](https://github.com/ScrollPrize/villa/pull/2584), [3D label projection](https://github.com/ScrollPrize/villa/pull/2822) and [TIFF stack conversion](https://github.com/ScrollPrize/villa/pull/2823). The [upstream converter](https://github.com/ScrollPrize/villa/blob/2546c088cca73607fcbfd2a657177c39524183cf/vesuvius/src/vesuvius/ink_detection/preprocessing/create_label_zarrs.py) already streams TIFFs.

### Fidelity and caveats

- Independent NumPy checks compared every active output to original TIFF coordinates, checked all remaining depth planes and verified the exact set of sparse keys. Both encoders matched all 5,399 chunks across 12 masks, each at six levels. Zarrita 0.7.7 read the optimized stores, matched their pixel digests and returned zeros for 72 missing chunks.
- The upstream probe checked file discovery, every level-zero TIFF assignment in three exports and the original flat sampling logic on three real 17 × 128 × 128 CT windows. At level 2, the PHerc. 814 example retained 8,815 training pixels and excluded 7,569 held-out pixels. PHerc. 139 w045 retained 8,047 and excluded 8,337. No overlap remained. The w041 overlay provided 3,057 supervised pixels with no supplied validation mask.
- The probe runs selected Python functions from [villa 2546c08](https://github.com/ScrollPrize/villa/tree/2546c088cca73607fcbfd2a657177c39524183cf), checks the source hashes and substitutes Pillow and NumPy for native storage. It stops at the array boundary before tensor creation. The native reader, complete upstream command, PyTorch loader and training were not run. Use an isolated native environment for final pipeline acceptance.

## Reproduction

Run `python test_export.py` for offline checks of odd dimensions, tile seams, empty ink, integrity checks, a missing validation file and refusal to overwrite. Only conversion and these tests need just the Python standard library.

For the research checks, use Python 3.12 with NumPy and Pillow and Node.js 24. Run the commands from Brush-to-Zarr. The first two commands fetch checked public data into a fresh copy. If you already built the editor and the original evidence viewer, use the third command with those cached inputs. It creates temporary mechanical fixtures and retains the report.

```sh
node ../start.cjs
node ../Scroll-Ink-Brush/prepare.cjs ../packets
python reproduce.py ../Scroll-Ink-Brush ../packets ../results
```

The following options are independent. Use a fresh results directory for each invocation.

- Add `--timings` for the three repetitions and extra encoder controls.
- Add `--villa ../villa` with a Git repository containing revision `2546c088cca73607fcbfd2a657177c39524183cf`. It uses `git show` to read seven pinned files. No checkout changes or upstream installs are needed. The probe fetches 836,202 bytes across three window requests and three metadata objects. Add `--windows PATH` to use an existing cache from `python fetch_windows.py ../Scroll-Ink-Brush PATH`. The full TIFF check uses substantially more RAM than conversion alone.
- Add `--consumer` to check the optimized output with Zarrita. The optional JavaScript reader dependencies are listed under `consumer/package.json`. With npm available, prepare them once inside the independent `consumer` directory using `npm install --ignore-scripts --no-audit --no-fund`. The measured run used the exact module versions and integrity values in `consumer/versions.json`.

The benchmark's G and J ZIPs come from the published `batch.cjs`. The additional w041 case uses the [Trace brush](../Trace/stroke.js). All cases use published predictions and supervision with scripted example edits. None establishes a new reading of the scrolls.

## Credit

This independent AI-assisted tool builds on Scroll Ink Brush. Its MIT code license is separate from the [Vesuvius Challenge data terms](https://vesuviuschallenge.org/data), generally [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) unless a source specifies otherwise. This package contains no CT data, masks, exported annotations or trained weights.

Giorgio Angelotti, Stephen Parsons, Sean Johnson, Elian Rafael Dal Prà, Johannes Rudolph, Paul Tafforeau, Alessandro Mirone, Paul Henderson, Hendrik Schilling, Forrest McDonald, David Josey, Youssef Nader, C. Seth Parker and W. Brent Seales. *Vesuvius Challenge – CT Scans of Herculaneum Papyri.* Vesuvius Challenge.
