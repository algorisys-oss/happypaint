# Brush samples

Test files for the brush importer (`frontend/src/storage/brush-import/`,
spec: `docs/brush-import-spec.md`). Import them in-app via
**Brush Library → Import**.

**License rule for this folder: only public-domain / CC0 files.** Never add a
brush pack whose license doesn't explicitly allow redistribution — this repo
is mirrored publicly.

| File | Format | Contents | Source / license |
| --- | --- | --- | --- |
| `mercator-settlement.abr` | ABR v6.2 | 238 sampled tips with names in the `desc` block | [K. M. Alexander](https://kmalexander.com/free-stuff/fantasy-map-brushes/), CC0 (see `mercator-settlement-README.txt`) |
| `synthetic-ring.abr` | ABR v6.2 | 1 RLE-compressed 32² ring tip ("Ring Stamp"), 1 grayscale pattern ("Synth Tooth") | generated (scratchpad `make-test-files.ts`), public domain |
| `synthetic-diamond.brushset` | Procreate brushset | 1 brush ("Wet Ink" via NSKeyedArchiver name) with Shape.png + Grain.png, plus QuickLook noise | generated, public domain |

The synthetic files exercise format corners the real pack doesn't (RLE rows,
`patt` block, bplist name lookup, thumbnail-folder skipping). More real packs
(other ABR versions, Procreate sets, computed v1/v2 brushes) are welcome —
same license rule.

## `fairy/` — Fairy brush pack (our own `.happybrush` format)

The 17 **Fairy** brushes (`fairy/*.happybrush`) shipped as a built-in category
through v0.147.4; from **v0.147.5** they're import-only samples instead. Each is
a self-contained `.happybrush` (a stored zip of `manifest.json` + an embedded
128² `tip.png`) — import via **Brush Library → Import**, one file at a time.
They double as the reference fixtures for our own open format
(`frontend/src/storage/happybrush.ts`).

Regenerate them (and re-strip Fairy from the baked presets) with
`node frontend/scripts/generate-brush-samples.mjs`.

> **License note:** unlike the rest of this folder, these are derived from a
> downloaded Procreate pack of unverified license — but they were already
> published in the OSS mirror as baked built-in presets before this move, so
> extracting them to sample files doesn't change what's redistributed. If the
> pack's license is ever confirmed non-redistributable, remove `fairy/`.
