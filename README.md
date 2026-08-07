# Hairline Analyzer

**Live: https://hairline-analyzer.vercel.app**

A browser tool that measures how a plucked lace-front hairline actually reads, and says what
to change and — just as importantly — when to stop.

Everything runs on the device. The photo is never uploaded, and after load the page makes no
network requests at all. First load pulls about 32MB of models and then caches them, so it is
slow once and instant afterwards — that download is the price of the models running on your
phone instead of on a server.

To run it locally instead:

```bash
npm install
npm run setup     # downloads the MediaPipe model + wasm binaries (~55MB, not committed)
npm run dev
```

## The problem

"Wig blindness" bundles two different failures.

The first is ordinary perceptual adaptation. Forty minutes at ten inches in bathroom light and
the visual system stops flagging what it sees — the same mechanism as nose blindness. The
wearer loses access to how a stranger perceives the hairline at conversational distance.

The second is the one this tool is built for: **no reference model.** Plenty of people plucking
their own hairline have never studied what a real one is — how density builds, how irregular
the edge is, how asymmetric. Without a target, the gap is not perceivable, so "it looks fine"
is unfalsifiable. You cannot see a discrepancy you have no standard for.

Both are made expensive by the fact that plucking is subtractive and knot bleaching is
chemically irreversible. There is no undo, so errors compound: over-pluck, notice patchiness,
pluck more to even it out, repeat, until the hairline has walked backwards up the forehead.

An AI has no perceptual fatigue and does not adapt. That is structurally the thing the wearer
lacks, which is why an outside measurement helps here at all.

## What it measures

From one photo, scale-normalised to millimetres so figures are comparable across phones:

| Metric | What it catches |
|---|---|
| **Density gradient** | The hard wall of hair a factory wig ships with; also a front plucked so far it never builds to solid |
| **Edge irregularity** | An edge too uniform to be real, and separately, scalloped bites taken out by over-plucking |
| **Bald patches** | Gaps behind the hairline, located and sized |
| **Symmetry** | One temple taken back further than the other — and, separately, a hairline that mirrors *too* well |
| **Placement** | A hairline that has migrated up the forehead, judged against this face's own proportions |
| **Edge contrast** | How hard the front edge reads against skin |

Advice is directional and carries a stop-loss: *"Density builds over 11.4 mm, which is in the
natural range. This is your target — stop plucking the front."* Vagueness is the thing the tool
exists to remove; the user already knew something was off.

### The distinction the whole thing turns on

Not all roughness is the same roughness. A real hairline is rough at a **fine** scale — single
hairs a millimetre or two out of line, varying every few millimetres. Over-plucking damage is
rough at a **coarse** scale — a bite several millimetres deep and a few centimetres wide.

A single variance figure cannot tell those apart. It reads "3mm of deviation" either way and
will award a chewed-up hairline the same score as a beautifully textured one. So the residual
is split by spatial frequency and the two bands are judged against opposite criteria: fine
variation is required, coarse variation is penalised. `src/test/analysis.test.ts` asserts both
directions, because a metric that only fails in one is not doing the job.

## How it works

1. **Segment** — MediaPipe `selfie_multiclass_256x256` gives per-pixel `hair` and `face-skin`.
2. **Landmark** — MediaPipe's 478-point mesh gives the midline, the facial thirds, and the
   pupils.
3. **Scale** — millimetres per pixel from interpupillary distance (~63mm adult mean), or from a
   reference length you mark by hand when there is no face in shot.
4. **Extract the hairline** — per column, the depth at which hair coverage falls through 50%.
   Nothing is smoothed across columns; the texture *is* the signal.
5. **Measure, score, advise.**

Analysis is deterministic image processing over ML-derived masks — not a generative model — so
every number traces back to something you can point at on the overlay.

## Two capture modes

- **On a head** — full analysis; scale from the pupils, placement enabled.
- **On a stand** — no face, so no landmarks. You mark a reference length for scale, and
  placement and symmetry-about-the-midline are *disabled* rather than computed from a guessed
  axis. A lot of plucking happens on a canvas head, and a tool that only works on-head misses
  half the workflow.

## Honesty constraints, and why they are in the code

**The thresholds are a prior, not data.** Every constant in `src/analysis/reference.ts` was
derived by translating published stylist guidance into numbers a program can check. None has
been fitted to, or validated against, photographs of real hairlines. The UI leads with a band
("reads natural", "close, with specific fixes") and treats the 0-100 figure as secondary,
because the underlying prior does not support more precision than that. **Calibrating these
against a labelled photo set is the highest-value next step for this project.**

**Segmentation quality gets shown, not assumed.** MediaPipe's hair/skin boundary is weakest on
exactly the hard case here — coily hair at a lace edge, and darker skin — and hair-analysis
models have a documented record of underperforming there. This user base is disproportionately
Black women, so a tool that silently mismeasured them would be least reliable precisely where
it is most needed. Therefore: the mask overlay renders *before* any number does, the detected
hairline can be corrected by hand, and low-confidence metrics are **withheld** rather than
reported. `overallScore` returns `null` instead of a number when too much was unmeasurable — a
score built from two working metrics out of six looks exactly as confident as one built from
six, and the user cannot tell the difference from a number alone.

**Hand corrections offset, they do not redraw.** Dragging a handle shifts the detected contour
without smoothing it. If corrections replaced the contour with a spline through the handles,
the irregularity metric would then be measuring the smoothness of the user's own curve and
would call every corrected hairline "too uniform".

**Edge contrast is weighted lightly on purpose.** It cannot separate unbleached knots from
naturally high hair-against-skin contrast. Letting it drive the headline score would penalise
dark hair on dark skin for being itself, so it never does.

## Verification

```bash
npm run test      # 27 tests
npm run build     # typecheck + production bundle
npm run smoke     # real-browser end-to-end (needs a server running)
```

**Unit tests run against synthetic ground truth.** Real photographs cannot be fabricated, but
the analyser does not consume photographs — it consumes masks, and masks can be generated with
a planted ramp depth, irregularity amplitude and frequency, asymmetry and holes
(`src/test/synthetic.ts`). Tests assert each metric recovers what was planted: a step edge
reads as an unplucked wall, a planted ramp is recovered to within tolerance and grows
monotonically, a planted 28mm² hole is found at the planted position, and the same hairline
rendered at two resolutions measures the same in millimetres.

**The smoke check** drives a real browser: the app boots, the wasm and models load from this
origin, a photo runs through segmentation without throwing, and — the claim that matters —
**no request goes to any other host.** That is asserted, not assumed.

### What is *not* verified

**No real photograph has been through this.** Every test uses synthetic masks. That validates
the measurement logic against known answers, and it validates that the MediaPipe pipeline runs,
but it does not tell you whether the numbers are sensible on real hair — that needs real photos
and a human who can say whether the hairline looks right. Two things specifically want checking
against reality before this is trusted:

- whether the frontier tracks a real lace hairline, especially on type 4 hair;
- whether the thresholds in `reference.ts` land where a stylist would put them.

Three bugs were found and fixed by the synthetic tests, all of which would have been invisible
without ground truth: a bald patch capturing the hairline contour and hiding itself from the
metric meant to find it; a noise-dip bias that got *worse* the softer the hairline; and a
matched-filter artefact that reported a 20mm over-plucked ramp as a 2mm hard edge — a
false negative in the most damaging direction. Expect real photos to surface more.

## Not built yet

A pluck simulator (preview the result before removing hair, turning an irreversible operation
into a reversible one), personalised targets derived from the wearer's own natural hairline,
and guided-session coaching with checkpoint photos. The analyser is the foundation all three
would build on.
