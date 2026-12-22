# Finding edits that could extend published labels

Use **Find edits for Extend** to review corrections where new labels could be written. The left panel highlights changed, unmarked pixels that have neither published supervision nor a published validation flag. Mint indicates draft ink. Orange indicates draft background. The draft stays on the right.

**Next view** steps through 128 × 128 pixel views at 8× zoom. You can switch to the prediction, CT or labels to inspect the same location. **Find edits** also covers changes on existing labels and validation pixels. **Find marks** revisits areas already reviewed. An edit resets the route.

Visiting a location never marks it. **Mark area** reviews a whole rectangle, including unchanged pixels. Only mark what you have checked. **Extend published labels** preserves existing labels. **Reviews only** produces a separate overlay. Where a validation mask is absent, verify the split before training. Keep practice and scripted reviews out of training.

## Try two examples

[Build the editor](../README.md) first. Start with a clean draft and no marks. Exit Trace practice before using **Choose tile**. Coordinates in this table use the full prediction grid. For an exact replay, use the command below.

| Surface | Column, row | Guided click at size 128 | Expected result |
| --- | --- | --- | --- |
| PHerc. 1667 · w029 | 19, 17 | Add ink at X 20048, Y 17904 | 52,487 changes, including 25,581 in validation. The remaining 26,906 candidates fit in four views. |
| PHerc. 139 · w045 | 10, 14 | Remove ink at X 11068, Y 15156, then X 10740, Y 15068 | All changes from the first click already have labels. After both clicks, 5,354 of 79,014 changes are candidates. They fit in two views. |

Run from the repository root with Node.js 24. The live check reads the two public prediction tiles and uses the label planes from the build.

```sh
node Navigation/check.cjs --live
```

If you have the original evidence cache, use `node Navigation/check.cjs --packets packets` offline. Both modes verify [the input, draft and candidate hashes](examples.json), check that every candidate appears in the views and confirm that navigation leaves review marks empty. These are mechanical examples, with no judgment about actual ink.

## What the comparison measured

The [per-history counts](visits.csv) cover 58 patches in the first set and 72 in the second, each with two simulated sessions of up to eight Guided clicks. Clicks used published supervision, excluding available validation. Schedule 2 uses centered clicks and 3 uses displaced clicks. Histories on the same tile are related. Counts across histories can include the same pixel more than once.

| Set | Histories | Candidate pixels | All unmarked edits, views | Filtered views | Direct views |
| --- | ---: | ---: | ---: | ---: | ---: |
| First | 116 | 134,469 | 809 | 62 | 54 |
| Second | 144 | 49,544 | 1,086 | 39 | 30 |
| Combined | 260 | 184,013 | 1,895 | 101 | 84 |

Filtering keeps the order and positions from the full edit tour, skipping any view that adds no unseen candidate. Direct planning runs the [same view planner](../Scroll-Ink-Brush/navigation.js) on the candidate mask. Both covered every candidate. Direct planning used **17 fewer views** (16.8%). Only 44 histories contained candidates. The broader all-edits tour serves a different purpose.

Three second-set sources lack a validation mask. Restricting the comparison to the 188 histories with a validation mask gives 70 filtered and 58 direct views. The second set tests the numerical functions outside the editor's original surface menu. Repeated appearances rose from 3,151 to 3,648 on the first set and fell from 2,336 to zero on the second.

Run `node Navigation/check.cjs` without arguments to check the recorded totals. The two example replays above exercise the actual editor functions. They do not regenerate all 260 histories. These results measure view coverage. Human review speed, annotation quality and effects on training remain untested.

See [data credits and terms](../Scroll-Ink-Brush/README.md#review-and-credit) and the [code license](../LICENSE).
