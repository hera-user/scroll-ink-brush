# One click, three brushes

[Open the demo file](Compare.html) and choose **Download raw file** in GitHub. Open the downloaded HTML in Chrome. The examples, scoring and original brush code are inside the file. It works offline. There is no setup, recording, upload or training export.

## Try a comparison

1. Choose **PHerc. 139**. A simulated click adds ink where the draft has left a gap. Guided removes 49,726 disagreements after counting new ones against it. Round removes 24,313.
2. Select **Off-center**. The advantage drops from 25,413 pixels to 6,574. Choose **Show published labels** to compare the original reference with each result.
3. Try **Stress test**. Round wins by 9,958 pixels. Switch to **Centered** on that same tile and Guided wins by 1,216. Click any image to try your own location. The three brushes start from the original prediction each time.
4. Select **PHerc. 841**. Guided changes 4,045 pixels where the published labels give no answer. Open **See the pixel counts** for each brush. A reviewer still needs to inspect changes before marking them in the [full editor](../README.md).

Coral means the draft contains extra ink relative to the label. Mint marks missed ink. The yellow ring is the click. Cream and dark blue show agreement on ink and background. Gray hatching means the labels leave that area unscored.

![Four scrolls with starting predictions and matched corrections from Round, Adaptive and Guided. Round wins on PHerc. 1667.](four-scrolls.svg)

## What the first click changed

Each number is the net percentage of initial disagreements removed across labeled pixels in a set. Higher is better. One simulated location and one ink or paper decision are shared by the three tools on each tile.

| Original sample | Click placement | Round | Adaptive | Guided | Guided wins / ties / losses vs Round |
| --- | --- | ---: | ---: | ---: | ---: |
| 58 patches | Centered | 14.95% | 22.58% | 24.88% | 55 / 0 / 3 |
| 58 patches | Off-center | 13.28% | 15.72% | 17.59% | 37 / 0 / 21 |
| 72 further patches | Centered | 14.85% | 22.14% | 25.76% | 61 / 5 / 6 |
| 72 further patches | Off-center | 13.54% | 14.99% | 16.59% | 41 / 4 / 27 |

The original sets started with 6,753,642 and 6,846,867 disagreements. For example, Guided fixed 1,810,549 and introduced 129,938 on the first centered test. That left 5,073,031. Another 49,058 changed pixels lacked supervision and contribute nothing to these percentages. Round changed 9,545 unscored pixels in that test.

This comparison isolates the first action of the [original experiments](../Scroll-Ink-Brush/BENCHMARK.md). Later clicks can land in different places as drafts diverge. The second group includes fragments. Three second-group patches had no disagreement on the simulator’s 8-pixel sampling grid and are counted unchanged for every method. Two had zero disagreements and one had two outside the grid.

### What was held constant

- The [released code](../Scroll-Ink-Brush/brush.js) thresholds the original prediction at 128. Round uses radius 88. Adaptive adjusts radius to the draft with a cap of 128. Guided uses the same base radius, the score field and a connectivity check. Adaptive is a comparison method. The regular editor offers Guided, Round and Trace.
- The [simulator](../Scroll-Ink-Brush/replay.cjs) uses the reference to place a click well inside a disagreement. The off-center version attempts a half-radius displacement, keeping the centered point if necessary. The tools receive no reference pixels. These simulations do not measure human speed or model accuracy.
- All labeled pixels under the published supervision mask count, including any labeled validation pixels. The label release may be model-assisted. The experiment fits no model and generates no training data. The [annotation procedure](https://vesuviuschallenge.org/tutorial5) still requires human judgment.
- Each illustrated row is the lower median tile by initial disagreement for its surface among tiles with a centered click. Ties use the packet filename. No result entered that choice. The fifth interactive example deliberately shows the largest off-center advantage for Round over Guided in the first group. The close-ups are 512 × 512. Counts and masks cover the full 1024 × 1024 tile.

[Every click and output hash](clicks.csv) · [Pooled counts and selected examples](results.json) · [First input manifest](../Scroll-Ink-Brush/manifest.json) · [Second input manifest](../Scroll-Ink-Brush/second-cohort.json)

## Reproduce

Use Node.js 24 from the repository root. Skip the first two commands if the corresponding packet directories already exist from the original experiments. They read selected pieces of the public data and check them against the release hashes. The third command runs offline and expects a new destination directory.

```sh
node Scroll-Ink-Brush/prepare.cjs first
node Scroll-Ink-Brush/second-prepare.cjs second
node Compare/build.cjs first second first-click-rebuild
```

The build recreates the table, JSON, HTML and SVG. It verifies both manifests, all 130 decoded packets and the hashes of both result files. The table contains 780 rows, including no-op cases. File compression can differ across platforms. For a separate implementation check, use Python 3.12 with NumPy and SciPy available.

```sh
python Compare/check.py first second first-click-rebuild
```

This checks all locations, draft hashes and disagreement counts using the existing SciPy implementation. It also checks the aggregate percentages, win counts and example selection. Neither check requires human labels beyond the published reference arrays.

## Credit and terms

Giorgio Angelotti, Stephen Parsons, Sean Johnson, Elian Rafael Dal Prà, Johannes Rudolph, Paul Tafforeau, Alessandro Mirone, Paul Henderson, Hendrik Schilling, Forrest McDonald, David Josey, Youssef Nader, C. Seth Parker, W. Brent Seales. *Vesuvius Challenge – CT Scans of Herculaneum Papyri.* Vesuvius Challenge.

The comparison file repacks five public prediction tiles and combines ink labels with supervision. The plotted data are thresholded, cropped, rescaled, edited by simulation and color-coded. Data and derived images retain the [Vesuvius Challenge terms](https://vesuviuschallenge.org/data#licenses), generally [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) unless an asset states otherwise. See the [source catalog](../Scroll-Ink-Brush/catalog.json) for full identifiers. The [MIT license](../LICENSE) covers code. This independent work used AI assistance for implementation, testing and writing.
