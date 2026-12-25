# Scroll Ink Brush

Correct an ink prediction with a click or a stroke. Compare the draft with published labels and five CT layers, then export the ink **and** background you actually reviewed. The editor runs locally in Chrome on eight published Vesuvius Challenge surfaces.

## Try the brush without installing anything

[Download the offline comparison](Compare/Compare.html) using GitHub’s **Download raw file** button. Open it in Chrome, select **PHerc. 139** and switch between **Centered** and **Off-center**. Click any image to try the same correction with all three brushes. **Stress test** shows where the round brush does better.

The examples below use the middle tile by starting disagreement on each surface. Coral shows extra ink and mint shows missed ink relative to published labels. Each number under a brush counts how many disagreements it removed after subtracting the ones it introduced.

![Four starting drafts compared with Round, Adaptive and Guided. Guided leads on three illustrated tiles and Round leads on one.](Compare/four-scrolls.svg)

One centered simulated click removed **24.9%** of the initial disagreements across the first 58 patches with Guided, **22.6%** with Adaptive and **15.0%** with Round. The advantage shrank off-center. Click positions used the published labels. [See all 130 patches, limitations, reproduction steps and data credits](Compare/README.md).

## Try one stroke on PHerc. 139

Download the source, unzip it and run this command from the folder containing `start.cjs`. Use [Node.js 24](https://nodejs.org/). No extra packages or GPU are needed.

```sh
node start.cjs
```

This reads selected ranges of [public Vesuvius Challenge data](https://vesuviuschallenge.org/data), checks the decoded pixels and builds **Scroll-Ink-Brush.html**. Open that file in Chrome. The example works offline and the editor does not upload your work. Use `node start.cjs --offline` for a cached rebuild.

1. Click **Try Trace**. The left panel shows released labels. The right panel shows the model's draft. There is a gap in the white diagonal.
2. On the right, drag from **1** down to **2**. Green shows added ink. The count above the panels measures agreement with the released labels. The result depends on your path. A label can be wrong.
3. Click **Undo**. Compare with **Round**, or switch to **CT** to inspect a coarser view of the underlying surface. **Exit practice** discards the exercise and restores your earlier draft and reviews.

## Find edits that could add labels

Choose **Find edits for Extend** to visit changed pixels that still need review and fall outside existing labels and published validation. **Gaps** highlights them on the left. Compare with CT before marking an area. A visit never approves a label. **Find edits** covers all unmarked changes, and **Find marks** revisits reviewed regions.

See [two examples, checks and limits](Navigation/README.md). This update also retries interrupted demo reads and loads the large PHerc. 1667 overview in two bounded requests.

## Make a review

[Guided, Trace and Round](Trace/README.md) change the draft. Only use **Mark area** after checking both ink and background. Unmark uncertain regions. New edits clear the review flag on changed pixels. Published validation pixels are protected. Some surfaces have no published validation mask, so check the split before training.

**Export TIFFs** saves a ZIP per segment. Use **Reviews only** for a separate overlay. **Extend published labels** fills eligible gaps and keeps existing labels. See the [editing guide](Scroll-Ink-Brush/README.md) and [batch and merge instructions](Scroll-Ink-Brush/BATCH.md). Export before closing or reloading the tab.

To continue in a new tab, choose **Resume reviews** and select your ZIP or its `reviews.json`. Preview the counts and choose a starting tile. You can restore the whole segment or just that tile. Only the checked areas return. Keep the original file until you have inspected the result. See the [resume guide and measurements](Resume/README.md).

For six-level OME-Zarr v2 labels, run the following with Python 3.12. Replace `my-export.zip` with your downloaded ZIP and use a fresh destination. The [conversion guide](Brush-to-Zarr/README.md) explains the files and how to match them to the corresponding surface volume.

```sh
python Brush-to-Zarr/ink_pyramid.py my-export.zip new-labels
```

To test the full path without making a review, run `python check_export.py` after building the editor. It makes a temporary scripted edit, verifies the ZIP and 45 decoded chunks, then discards the test labels. Never train on practice or scripted marks.

## Check the results

| Experiment | What was measured | Important limit |
| --- | --- | --- |
| [Guided clicks](Scroll-Ink-Brush/BENCHMARK.md) | After up to eight simulated clicks on 58 patches, Guided removed 68.21% of the initial disagreements, adaptive disk 63.68% and fixed disk 49.51%. | The reference helped choose where to click. Results weaken with displaced clicks. |
| [Trace](Trace/README.md) | On 67 new patches from six further segments, up to eight centered drags removed 67.50% with Trace and 65.83% with adaptive round. Displaced drags removed 64.23% and 62.18%. | Adaptive round led after one and four gestures. A reference-selected radius won after eight. These three scrolls were already represented in calibration. |
| [ZIP to OME-Zarr](Brush-to-Zarr/README.md) | Two extended segments took 1.58 and 2.07 seconds with zero-plane reuse versus 10.20 and 11.53 seconds with whole-chunk compression in the same Python writer. | Output grew about 3%. The native converter was not timed. |

The optional evidence viewer uses the original click experiment. It can show displaced clicks and weak examples. Run the command below with Node.js 24 and Python 3.12, then open **Brush-Evidence.html**.

```sh
python run.py --evidence
```

This checks or fetches the 58 original patches. Add `--offline` to use only the cache. `python run.py` continues to build just the editor. Builds replace their named HTML and result files in place. Keep your review ZIPs separate.

## Scope and credit

The [original release](https://github.com/hera-user/scroll-ink-brush/tree/beaf64bf92e17d0e2b172967066f8e2ffe35eef8) contains Guided clicks and TIFF review export. Trace, practice, navigation, the offline comparison, the independent converter and resume support came later. The measurements use scripted inputs. No human time saving, model improvement or new reading is established.

This independent AI-assisted project supplies [MIT-licensed code](LICENSE), methods and measurements. The editor fetches data separately. The offline comparison contains five repacked public prediction and label examples. See the [credits and usage terms](Scroll-Ink-Brush/README.md#review-and-credit) for *Vesuvius Challenge – CT Scans of Herculaneum Papyri*. The [organizers' data terms](https://vesuviuschallenge.org/data), normally CC BY-NC 4.0, still apply to the data and their derivatives.
