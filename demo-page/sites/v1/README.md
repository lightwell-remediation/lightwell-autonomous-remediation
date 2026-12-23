# animate-demo — the DemoJam page

The interactive page the 5-minute submission video is recorded off, replacing
slides *in the video* (decided 2026-10-20). Script and act structure:
[`docs/demo-narrative.md`](https://github.com/lightwell-remediation/lightwell-autonomous-remediation/blob/main/docs/demo-narrative.md).

Stack:
Vite 6, React 19, TypeScript 5.8, Tailwind 4, Framer Motion 12. Static build,
no server at demo time.

```bash
make install
make dev        # http://localhost:5173
make budget     # the autoplay budget must come to 300s
```

## How it is put together

12 pages. Page 0 is a full-bleed image; pages 1-11 are the stages.

| Pages | Act | Category / colour |
|---|---|---|
| 0 | Target architecture | — |
| 1 | The problem | `problem` · amber |
| 2 | The sequence | `future` · cyan |
| 3-9 | One page per pipeline phase | `now` · emerald |
| 10 | What a remediation costs | `now` · emerald |
| 11 | Replicable on RHDP | `now` · emerald |
| 12 | What Milestone 2 adds | `next` · slate |

**All content is data.** [`src/data/stages.ts`](src/data/stages.ts) is the only
file to edit for wording, ordering or timing. Nothing in the components needs
touching to change what the page says.

**The pipeline diagram is code, not an image.**
[`src/components/PipelineFlow.tsx`](src/components/PipelineFlow.tsx) draws the
sequence from [`docs/orchestration.md`](https://github.com/lightwell-remediation/lightwell-autonomous-remediation/blob/main/docs/orchestration.md) as SVG, in
two modes:

- `flow: 'full'` — the whole sequence with both gates, their terminal outcomes,
  the retry bounds, and the Milestone 2 overlay (Agent B and the judge) in dashed
  cyan. Used on pages 2 and 10, and it is what `sequence-m2.png` was going to be.
- `flow: 'strip'` — the same row of phases with `phase:` lit and everything
  before it filled. Sits on every step page, so the audience always sees what has
  already happened.

A filled dot means an agent decides there; a ring means a plain command. That
distinction is [ADR-0005](https://github.com/lightwell-remediation/lightwell-autonomous-remediation/blob/main/docs/adr/0005-determinism-boundary.md) on screen.

## Adding the screenshots

Drop a PNG into `public/` under the name the page expects. Until then the page
renders the filename as a to-do rather than a broken image, so a missing capture
is visible instead of silent.

| File | Page | What to capture |
|---|---|---|
| `tpa-advisory.png` | 1 | Trusted Profile Analyzer showing the CVE against the inventory |
| `run-claim.png` | 3 | `claim-application` in the Pipelines console |
| `run-analysis.png` | 4 | The analysis document, or the reachability verdict |
| `run-baseline.png` | 5 | The green baseline suite |
| `run-demonstrate.png` | 6 | **The generated test failing.** The most important frame in the video |
| `run-patch-verify.png` | 7 | Verification passing: the generated test green after the patch |
| `run-pull-request.png` | 8 | The pull request, body included |

`architecture-m2.png` is page 0; `architecture-m2-wide.png`, the same diagram
laid out wide, is the image on page 11 (Next). Page 9 needs no capture:
it draws a per-task table from the `durations` field in `stages.ts`, from
PipelineRun `remediate-8ksnt`. There is no sbom page: the pipeline no longer
has that task, the application's GitHub Action rebuilds the SBOM on the pull
request. Take the run screenshots from
that same run, so the numbers on screen and in the captures agree.

Wide captures work best: the screenshot column is 4 of 7 and caps at 430px tall
on step pages, 560px on pages without the pipeline strip.

## Timing

Autoplay is what holds the five minutes. Each stage carries its own
`autoplaySeconds`; page 0 is `PAGE_0_SECONDS` in
[`src/hooks/useStageNavigation.ts`](src/hooks/useStageNavigation.ts).

```
page 0:  25s
stages:  40 25 10 25 10 30 30 33 25 22 25
total:  300s
```

`make budget` fails if that stops being 300. The header picker switches between
`script` (per-page budgets, 5m00s) and a flat interval for rehearsing.

## Recording it

- **Record at 1920×1080.** That is what the layout is tuned for, and every page
  fits there without a scrollbar. Shorter viewports (900px and below) do scroll
  on the denser step pages — that is expected, not a bug to chase.
- The zoom factor is the `--zoom` token in [`src/index.css`](src/index.css).
  Anything sized off the viewport height must divide by it (`.app-shell`,
  `.slide-img`): a raw `100vh` under `zoom: 1.15` is 15% taller than the
  viewport, which puts a scrollbar in every recorded frame. If you change
  `--zoom`, re-check page 0 and page 7 — the tallest and the densest.
- Arrow keys and space step through; the timeline nodes jump. Any of those stops
  autoplay, so start it from the header when you are ready to roll.
- Autoplay loops back to page 0 after page 12, so it can be left running at a booth.
- `#page-N` in the URL deep-links a page, which is how to re-record one take.

## Conventions worth keeping

- **Rose and emerald mean a failing and a passing test, and nothing else.** The
  whole argument of the demo is red-before-green; spending those colours on
  decoration would blunt it.
- **Monospace is for machine strings only** — coordinates, task names, versions,
  durations, costs. Wrap them in backticks in `stages.ts` and the panel renders
  them in mono.
- **What runs today and what Milestone 2 adds never share a colour.** Anything
  forward-looking goes in the `milestone2` field, which always renders cyan under
  its own label, whatever the stage colour is.
- **Every number traces to [`docs/measurements/`](https://github.com/lightwell-remediation/lightwell-autonomous-remediation/tree/main/docs/measurements).**
  Do not round them up.
- **One line per bullet, at the panel's width.** The type is sized to be read off
  a 1080p video, so a bullet that wraps is a bullet that is too long — cut it
  rather than let it run. Descriptions are two sentences at most; the detail
  belongs in the ADRs, which the bullets point at.
- **Headroom is the test.** The tightest pages leave about 45px above the footer.
  If you add a bullet, re-check pages 1, 2, 7, 8 and 10.

## Continuous integration

[`.github/workflows/demo-page-ci.yaml`](../../../.github/workflows/demo-page-ci.yaml)
runs `npm ci`, `npm run lint`, `npm run build` and `make budget`, so a change
that breaks the page or the 300-second budget goes red.

## Where it lives

Recorded as the DemoJam submission video while it lived in the private
repository `lightwell-remediation/lightwell-demo-page`; moved into
`demo-page/sites/v1/` of
[`lightwell-autonomous-remediation`](../../../README.md) on 2026-12-01, with its
content unchanged. Build, CI and publishing for both sites:
[`demo-page/README.md`](../../README.md).
