# Demo pages

Two versions of the demo page, side by side. Each is its own Vite app with its
own dependencies; neither imports from the other.

| Site | What it tells | Format | Run it |
|---|---|---|---|
| [`sites/v1/`](sites/v1/) | The single remediation sequence (`remediate`): one agent, one pipeline, one pull request. The page the DemoJam submission video was recorded from | 5-minute video, 300s autoplay budget | `make dev-v1` → http://localhost:5173 |
| [`sites/v2/`](sites/v2/) | The dual-agent pipeline (`remediate-judged`): two candidates in parallel, an LLM judge, a combination when it asks for one, one pull request — from two real runs | Live demo, no time budget | `make dev-v2` → http://localhost:5174 |

v1 is kept as it was recorded, except that the sbom phase is gone from both sites: the pipeline no longer has it (the application's GitHub Action rebuilds the SBOM on the pull request). Its README is
[`sites/v1/README.md`](sites/v1/README.md); v2's is
[`sites/v2/README.md`](sites/v2/README.md), and the numbers behind it are in
[`sites/v2/MEASUREMENTS.md`](sites/v2/MEASUREMENTS.md). What the pipeline does:
[`docs/dual-agent-run.md`](../docs/dual-agent-run.md) and
[`docs/orchestration.md`](../docs/orchestration.md).

Stack, both sites: Vite 6, React 19, TypeScript 5.8, Tailwind 4, Framer
Motion 12. Static builds, no server at demo time.

```bash
make -C demo-page install       # both sites
make -C demo-page dev-v1        # or dev-v2
make -C demo-page lint build    # both sites
make -C demo-page budget-v1     # v1's 300s check
make -C demo-page help
```

## Publishing

GitHub Pages, from this repository:
`https://lightwell-remediation.github.io/lightwell-autonomous-remediation/` —
a landing page ([`pages/index.html`](pages/index.html)) linking `v1/` and
`v2/`.

- [`.github/workflows/demo-page-pages.yaml`](../.github/workflows/demo-page-pages.yaml)
  builds both sites under `/lightwell-autonomous-remediation/v1/` and `/v2/`
  and deploys them on every push to `main` that touches `demo-page/`, or by
  hand from the Actions tab. To publish from a branch other than `main`, add
  it to the `github-pages` environment's deployment branches.
- The same build, locally, served under the same path:

  ```bash
  make -C demo-page pages-preview   # http://localhost:4173/lightwell-autonomous-remediation/
  ```

## Continuous integration

[`.github/workflows/demo-page-ci.yaml`](../.github/workflows/demo-page-ci.yaml)
runs `npm ci`, `npm run lint` and `npm run build` for each site, and v1's
300-second budget check, on pull requests that touch `demo-page/`.

## History

Until 2026-12-01 the pages lived in the private repository
`lightwell-remediation/lightwell-demo-page`, because they show what real runs
produced — Lightwell's remediated versions, advisory identifiers, screenshots
of the runs. With the CVEs public, they moved here as one commit; that
repository keeps the earlier history.
