# Scroll Ink Brush

Correct a released ink prediction beside its published labels or the underlying CT, then export only the areas you reviewed. A connected brush adapts its reach to the prediction and the nearby edge of the requested class. The alternative round brush remains useful near difficult boundaries. Review is a separate step. The tool can combine marked regions across a surface and preserve the published validation mask.

## Try it locally

Use Python 3.12, Node.js 24 and a current desktop Chrome. Extract the full package to a new folder. From the folder containing this README, run

```sh
python run.py
```

The first build reads small, version-checked public data objects and TIFF/CT byte ranges from [Vesuvius Challenge](https://vesuviuschallenge.org/data). It requires no third-party Python or Node packages. It creates a local **Scroll-Ink-Brush.html** file. Open it in Chrome. Nothing is uploaded. To rebuild without fetching data, run `python run.py --offline` after the first successful build.

1. On PHerc. 139 w041, look at the missing diagonal about three quarters across the right panel and one third down. Hover to preview a correction. Try **+ Ink** with **Guided** near X 7956, Y 7508.
2. Use **Undo** and try **Round** in the same spot. Compare each result with the published labels on the left. Check **Prediction** and **CT**. Neither the model nor the label guarantees that a particular mark is ink.
3. For real annotation, mark only areas you have personally checked. Never train on exercise marks. Read the [editing guide](Scroll-Ink-Brush/README.md) and [export instructions](Scroll-Ink-Brush/BATCH.md) before using any results.

## Inspect the evidence

```sh
python run.py --evidence
```

This also retrieves the 58 original benchmark patches and masks if absent, verifies the inputs and builds **Brush-Evidence.html**. Run it with `--offline` after the first build to replay only cached packets. Both commands regenerate their named outputs in place. They do not touch a downloaded review ZIP.

With up to eight reference-guided simulated clicks per patch, Guided removed 68.21% of initial disagreements with the released labels, an adaptive disk removed 63.68% and a fixed disk removed 49.51%. Off-center clicks reduce the advantage. A round brush with an oracle choosing the radius can win. In the viewer, try **Displaced** and **Weakest**. The [study](Scroll-Ink-Brush/BENCHMARK.md) includes the additional 72-patch experiment, alternatives, caveats and failure cases. The experiment does not measure human effort or model training gains.

## Scope and credit

This independent project used AI assistance. It works on eight pinned surfaces. The source package contains code, provenance, methods and measured results. It contains no scan tiles or masks. The scripts retrieve data separately. Please read the [full credit and data terms](Scroll-Ink-Brush/README.md#review-and-credit) for *Vesuvius Challenge – CT Scans of Herculaneum Papyri*. The dataset retains the [organizers' terms](https://vesuviuschallenge.org/data), normally CC BY-NC 4.0. A code license does not relicense the data.
