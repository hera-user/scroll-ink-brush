# Reopen checked ink and background

After taking a break, an annotator may want to pick up work on a large segment without redoing the regions already inspected. **Resume reviews** opens an existing Scroll Ink Brush v2 export in a fresh tab. It restores reviewed pixels across tiles and keeps other pixels unreviewed. It works with the [original release](https://github.com/hera-user/scroll-ink-brush/tree/beaf64bf92e17d0e2b172967066f8e2ffe35eef8) ZIPs.

## Continue a review

1. [Build the editor](../README.md) and open **Scroll-Ink-Brush.html** in Chrome. Choose **Resume reviews**.
2. Choose your original export ZIP or its `reviews.json`. The local preview shows the segment, reviewed ink and background counts. A TIFF alone lacks the record used for restoration.
3. Choose a starting tile. The default restores the entire segment in this file. For a smaller download, select **Restore only this tile**. Unselected tiles stay in the original file. Keep that file until you have checked the new export.
4. Select **Restore**. The editor verifies the matching predictions. The PHerc. 139 w041 example at column 7, row 7 is available offline. Other tiles generally need a connection. Only the selected public map ranges are requested. No reviews are uploaded.
5. Compare the draft with **Labels**, **Prediction** and **CT**. Use **Choose tile** to revisit other reviewed areas. Painting clears review on changed pixels. Export again before closing the tab.

**What comes back.** Blue outlines indicate reviewed areas. A reviewed positive returns as ink and a reviewed negative returns as background. Each unreviewed pixel starts from the thresholded prediction. Old unreviewed edits and undo history are absent from the review record. New edits can be undone. Reopening an identical checkpoint in the same tab preserves any additional local draft edits.

**What happens on a conflict.** A different checkpoint on a selected tile, including an edited draft or a deliberately cleared review, blocks the import. Cancel to keep the existing work or use a fresh tab. A failed transfer or a rejected file leaves the earlier session in place. For intentional merging use the [separate join command](../Scroll-Ink-Brush/BATCH.md). Check each export before use and verify the training split yourself.

## Results on real predictions

The examples use actual prediction, supervision and validation data with scripted edits. The test reconstructed **14,887,300 reviewed pixels** from 18 tiles. The 3,987,068 remaining pixels were unreviewed, including all 3,031,211 published validation pixels in the two multi-tile fixtures. No human annotation or training gain is claimed.

| Segment | Tiles | Ink | Background | Unreviewed | Protected within unreviewed |
| --- | ---: | ---: | ---: | ---: | ---: |
| PHerc. 139 w041 | 1 | 26,269 | 66,450 | 955,857 | 0 |
| PHerc. 814 46527 | 8 | 1,916,095 | 4,079,015 | 2,393,498 | 2,393,498 |
| PHerc. 139 w045 | 9 | 1,852,668 | 6,946,803 | 637,713 | 637,713 |

On the w041 example only 12,384 bytes of a 1,574,818-byte ZIP were needed for the local preview. The ZIP reader skips TIFF bodies. The eight-tile and nine-tile previews read 76,491 and 80,115 bytes respectively. The importer checks the JSON members and their binding to the source. It makes no assessment of the skipped TIFF bytes or of the annotator's judgment.

All 12 regenerated TIFFs and five review sidecars matched their originals and the unchanged join output byte for byte in the tested environment. Header identity, source hashes and counts matched. The annotation history records the imported file's review digest and tile record digest. It deliberately differs from the original editing history. A separate test cleared one reviewed pixel after import and verified that it stayed unreviewed after the next export and import.

## Source transfer

The same importer was run with two input providers. The separate provider invokes the original editor's unchanged `tile()` once per location. The grouped provider checks one TIFF header per segment. It sorts the selected compressed payloads by file offset, groups only adjacent ranges, and limits each request to 1,200,000 bytes. It never fills gaps with unrelated bytes. Both check the source and decoded pixel hash. The original public release contains the separate reader and has no resume command.

| Segment | Requests, separate → grouped | Body bytes, separate → grouped | Live seconds, separate → grouped | Peak RSS in MiB, separate → grouped |
| --- | ---: | ---: | ---: | ---: |
| PHerc. 814 | 16 → 4 | 1,243,623 → 1,128,935 | 4.41 → 2.60 | 120.07 → 125.46 |
| PHerc. 139 w045 | 18 → 7 | 1,090,559 → 959,487 | 5.11 → 3.69 | 128.52 → 118.98 |

The two samples used 11 range requests instead of 34 and transferred 245,760 fewer body bytes (10.53%). Reusing the two headers saved all of those bytes and 15 requests. Batching already adjacent tiles saved eight further requests. Totals count HTTP response bodies, excluding headers, transport overhead and any browser-specific requests. The local w041 fixture needed zero network reads.

[Live measurements](live.jsonl) show one timed run per provider per segment on Windows, Intel Core Ultra 5 125H and Node.js 24.24.0. The separate provider ran first. The public ranges had been read during development. Content and request counts were verified, but network latency and intermediary caches vary. The timings include file preview and reconstruction, exclude UI painting and export, and do not establish a general speedup.

[Five cached trials](cached.jsonl) per provider and segment used fresh Node processes, the same recorded payloads and alternating order. Median total time was 984 → 929 ms for PHerc. 814 and 839 → 915 ms for PHerc. 139 w045. The grouped method can be slower locally. These cohorts informed the design. Savings vary with map layout and the chosen locations. The contribution is the ability to resume editing while preserving the review mask, with fewer requests for multi-tile imports.

## Reproduce

Use Node.js 24 and Python 3.12. No npm or pip dependencies are needed. Build both this copy and a separate [original source archive](https://github.com/hera-user/scroll-ink-brush/archive/beaf64bf92e17d0e2b172967066f8e2ffe35eef8.zip). For the following commands, put the original project's `run.py` at `../base/run.py` relative to the current project's root. Use fresh cache and log names.

```sh
node start.cjs
python ../base/run.py
node ../base/Scroll-Ink-Brush/prepare.cjs ../packets
python Resume/verify.py ../base/Scroll-Ink-Brush ../packets ../resume-cache --fetch --benchmark ../resume-times.jsonl
```

The last command generates temporary v2 ZIPs from the original sources, reads the two real map inputs, verifies the grouped responses against individual ranges, runs the paired benchmark, checks positive and negative cases, and discards the mechanical labels. The initial comparison uses public network requests. After caching, repeat the functional checks offline with the next command.

```sh
python Resume/verify.py ../base/Scroll-Ink-Brush ../packets ../resume-cache
```

[Functional checks](check.cjs) cover the ZIP and JSON paths, a partial import followed by the whole file, repeat import, a local conflicting draft, a late prediction mismatch, altered releases, duplicate locations, damaged records, a recomputed record covering validation, interruption and cancellation. [The comparison](verify.py) checks each output member against the original files and unchanged join command. Byte identity of compressed representations may depend on the Node version. Use a short local folder path on Windows.

The editor accepts the stored ZIP layout from Scroll Ink Brush, including two JSON members capped at 64 MiB each. For a repacked archive, extract the v2 `reviews.json` locally. It checks digests for consistency. They do not establish authorship. Use your own or trusted reviews. Never train on the scripted tests.

This independent AI-assisted work uses the [original project credits](../Scroll-Ink-Brush/README.md#review-and-credit) and [data terms](https://vesuviuschallenge.org/data) for *Vesuvius Challenge – CT Scans of Herculaneum Papyri*. The code is MIT-licensed. The underlying data retain their own terms. [VC3D's separate ink-label workflow](https://github.com/ScrollPrize/villa/pull/2926) also includes session recovery. This feature concerns this editor's specific review format.
