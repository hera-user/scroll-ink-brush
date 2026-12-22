# Trace for Scroll Ink Brush

**Guided strokes · 14 December 2026**

Trace adds guided dragging to the [submitted editor](https://github.com/hera-user/scroll-ink-brush/tree/beaf64bf92e17d0e2b172967066f8e2ffe35eef8). The strongest case for Trace is a long gap where painting outside the intended area is costly. The original Guided click remains the default.

## Try one stroke

[Build the editor](../README.md), then open **Scroll-Ink-Brush.html** in Chrome. The PHerc. 139 example opens with released labels on the left and a draft on the right.

1. Choose **Try Trace** to work on a temporary copy. It selects **+ Ink** and **Trace** with a starting cap of 56 native pixels. Yellow previews the first dab.
2. Drag from marker **1** near X 7956, Y 7508 down and left to **2**. Compare the green area with the white diagonal on the left.
3. Try **Undo**, then **Redo**. Undo again before comparing with **Round**. For the fixed-size comparison, set Round to 48 px. The experimental adaptive round brush is an evaluation control.
4. Compare **Prediction**, **Labels** and **CT**. Use **Exit practice** to discard the strokes. This returns you to your previous draft, reviews and history. For ordinary editing outside practice, choose **Trace** in the tools. Only mark regions where you have checked ink and background.

The deterministic test in [smoke.cjs](smoke.cjs) changes disagreement from 281,887 to 238,354 pixels by sending just the two endpoints to the sampler. In an automated Chrome drag, the practice display went from 281,887 to 237,541. Actual counts depend on the path and pointer events. Practice disabled review and export. Exiting restored a pre-existing test draft with 51,256 changed pixels and 73,392 marked pixels. The two original undo steps restored the initial state. These were disposable test marks.

## What changed

Each dab uses the local model prediction and distances in a copy of the binary draft taken at pointer-down. A dab can extend to 1.75 times the radius cap. Taking the union of these connected dabs prevents the beginning of a stroke from shrinking later dabs. For the same set of centers and same target, their order cannot change the final mask. The sampled centers themselves can differ with pointer events, speed and direction. One stroke is one undo step. Hover shows the first dab only. At the default cap, Trace spaces samples roughly 16 native pixels apart, fills large jumps and includes the endpoint. Narrow features may still need separate clicks. The existing review, validation exclusion and TIFF export code is unchanged.

## How much it helped

The test used 67 native 1024 × 1024 patches from six previously unused segments of PHerc. 139, PHerc. 1667 and PHerc. Paris 4. All three scrolls appeared during calibration. The simulator uses released labels to choose a target, a starting point and a short straight line. Starts are centered on a disagreement or displaced roughly halfway to its edge. Each tool receives up to eight gestures on its own evolving draft. Only the round oracle also sees the answers when choosing a brush radius for a gesture.

The percentages below are the **net reduction in the initial 8,333,830 disagreements** inside supervision. New errors are initially correct supervised pixels that disagree with the reference at the end. A blank or unlabeled pixel outside supervision contributes to neither number.

| Tool and radius cap in pixels | Centered | Off-center | New errors centered | New errors off-center |
|---|---:|---:|---:|---:|
| Guided click 128 | 65.86% | 51.06% | 612,273 | 732,626 |
| Fixed round drag 48 | 59.65% | 57.74% | 717,080 | 722,281 |
| Adaptive round drag 88 | 65.83% | 62.18% | 969,732 | 939,460 |
| **Trace 56** | **67.50%** | **64.23%** | **540,468** | **578,038** |
| Trace 80 | 69.32% | 65.99% | 816,844 | 869,252 |
| Round with reference-selected radius or skip | 74.19% | 70.65% | 675,442 | 776,635 |

Trace 56 left 139,513 fewer disagreements than adaptive round after eight centered gestures and 170,855 fewer off-center. It also changed 58,272 and 62,137 pixels outside supervision, where the outcome is unknown. The 80-pixel cap cleared more disagreements overall and introduced more new errors. Both passed the criteria set before the follow-up. The preselected tie-break favored the conservative 56-pixel cap.

**Where the comparison reverses.** Adaptive round left fewer pooled errors after one or four gestures in both settings. At eight, Trace won on 46 of 67 patches when centered and 45 when displaced. One patch tied in each comparison. Adaptive round won on centered segment U by 0.63 percentage points. The reference-informed round control won the pooled eight-gesture comparison. We did not measure human speed, true ink, training quality or generalization to new scrolls. A drag requires more input than a click. Related segments may overlap, and the labels are an evolving reference.

## Same starting mask, same input

A separate descriptive check reused the drafts immediately before each gesture in both runs. Alternative brushes saw the same target and path on each draft. A harmful gesture made more supervised pixels wrong than it corrected. Only paths with at least two sample centers appear here. Different opportunities can cover the same pixels.

| Source of starting drafts | Brush applied | Harmful drags | Mean net corrections per drag | Correct among changed supervised pixels |
|---|---|---:|---:|---:|
| Trace | Trace | 3 of 1,017 | 10,814 | 90.36% |
| Trace | Adaptive round | 32 of 1,017 | 11,287 | 82.88% |
| Adaptive round | Trace | 5 of 1,015 | 10,210 | 89.52% |
| Adaptive round | Adaptive round | 35 of 1,015 | 10,572 | 82.13% |

Adaptive round covered more ground per recorded drag. Trace had fewer harmful drags. Bending the same paths by up to 16 px increased harmful counts on the Trace drafts to 27 for Trace and 103 for adaptive round. See `motion.txt` for both sources, endpoint-only motions, bends, fixed round and single-point gestures. These checks reuse the same observations. They do not provide an independent test set.

## Reproduce the measurements

Use Node.js 24 and Python 3.12 with assertions enabled. Run these commands from the Trace directory. The original brush and replay scripts are included in the adjacent Scroll-Ink-Brush folder. The verifier checks pinned source and data hashes before scoring.

```text
python verify.py ../Scroll-Ink-Brush ../trace-run
```

This reselects patches from the pinned release, checks SHA-256 hashes, runs 1,072 trajectories and checks each default Trace result with the UI sampling code. It repeats the paired analysis and motion sensitivity experiment. Use a fresh destination. The expected digest excluding times is `bc6012aca59df8dcc45278c8ad3d4859ac91cbbb8788d9ef3278096b53dead18`. The optional cross-check needs NumPy and SciPy and reuses the first run's downloaded packets.

```text
python verify.py ../Scroll-Ink-Brush ../trace-check --cached ../trace-run/packets --independent
```

The numerical reimplementation matched 536 calibrated trajectories, 4,182 actions and 29,199 samples including the two Trace caps and the two round comparators. The UI sampler matched 134 default Trace trajectories, 1,047 actions and 7,229 sample centers, including a check with identical centers in reverse order.

The source set matched April 17 predictions to September 18 ink labels and supervision. The first fetch and the independent packet reconstruction each read 12,408,314 bytes of successful public response bodies. This includes labels, headers and ranges. The six complete prediction TIFFs alone total 1,053,045,460 bytes. From 286 eligible patches with at least half of pixels supervised, the protocol ranked coordinates by SHA-256 and used at most 12 per segment. No substitutions. The original replay took 28.17 s with 149,000 KiB peak process RSS on a Core Ultra 5 125H. Trace 56 took a median 1.12 ms per centered gesture versus 0.25 ms for adaptive round. These compute times exclude drawing the interface, path selection and human effort.

## Repeat the earlier calibration

Optional, using a fresh copy of this experiment. Use a shell with UTF-8 redirection such as PowerShell 7.4 or newer. The pinned project's two earlier cohorts include 106 rolled-scroll patches and 24 fragment patches. Only rolled-scroll patches contribute to calibration. In the following commands, `report.py` belongs to this experiment. The base scripts are called by their paths.

```text
node ../Scroll-Ink-Brush/prepare.cjs ../first
node ../Scroll-Ink-Brush/second-prepare.cjs ../second
node ../Scroll-Ink-Brush/replay.cjs ../first > first.jsonl
node ../Scroll-Ink-Brush/second-replay.cjs ../second > second.jsonl
node drag.cjs ../Scroll-Ink-Brush ../first ../second > run.jsonl
python report.py run.jsonl first.jsonl second.jsonl
node verify-union.cjs ../Scroll-Ink-Brush ../first ../second run.jsonl
node scale.cjs ../Scroll-Ink-Brush ../first ../second > scale.jsonl
python choose_radius.py
```

The first comparison verified 520 unchanged click trajectories and 27,549 individual stamps against the submitted brush. Calibration tried 11 radii per dragged method on the 106 prior rolled patches. It reproduced 1,696 overlapping masks. The choices in `choice.json` were fixed before retrieving pixels from the six additional segments. The design documents and local checksums record these decisions. They are not an external preregistration. Use `held-report.txt` for full per-segment results, `paired.txt` for early stopping, and `motion-design.md` for the input perturbations.

## Credit and scope

This is an independent AI-assisted experiment. The source code is based on [Scroll Ink Brush](https://github.com/hera-user/scroll-ink-brush) under the included MIT license. Scroll data retain their own [data terms and credits](https://vesuviuschallenge.org/data), generally [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) unless specified otherwise. The local editor uses cropped predictions, thresholded masks, released labels, downsampled CT layers and simulated edits. Keep the generated HTML and data files outside source distributions.

Giorgio Angelotti, Stephen Parsons, Sean Johnson, Elian Rafael Dal Prà, Johannes Rudolph, Paul Tafforeau, Alessandro Mirone, Paul Henderson, Hendrik Schilling, Forrest McDonald, David Josey, Youssef Nader, C. Seth Parker and W. Brent Seales. *Vesuvius Challenge – CT Scans of Herculaneum Papyri.* Vesuvius Challenge.
