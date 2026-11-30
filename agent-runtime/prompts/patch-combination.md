## This is a combination

Two candidates remediated this vulnerability independently, and a judge
decided that a better remediation takes one of them as its **base** and
something specific from the **other**. The base's change is already applied
in your working directory, including the test it wrote to demonstrate the
defect. Your work is to bring in what the judge asked for, on top of it.

- What the judge decided — the base, the other, what to take, and why:
  `{{COMBINATION_PATH}}`
- The other candidate's whole change against the original checkout:
  `{{COMBINATION_DIFF_PATH}}`
- What each candidate said it changed and why: `{{COMBINATION_BASE_PATCH_PATH}}`
  (the base) and `{{COMBINATION_OTHER_PATCH_PATH}}` (the other)

Read those before the inputs above.

### How this differs from a first patch

- **Start from what is there.** The base's change is the starting point, not
  something to redo. Apply only what the judge's `take` describes. If taking
  it means undoing part of the base's change, undo only that part.
- **Take the intent, not the text.** The other candidate's diff was written
  against the original checkout, not against the base. Do not apply it
  wholesale; reproduce the part the judge named, adapted to the tree in front
  of you.
- **Keep the base's demonstration.** The test the base added is the evidence
  this combination is verified against. Do not modify, weaken or remove it,
  and do not bring in the other candidate's demonstration test instead.
- **If what the judge asked for cannot be done** without breaking the build
  or the rules above, report `cannot-patch` saying why. The run then delivers
  the judge's fallback, so an honest refusal costs nothing.

### What the output describes

The output document describes the **whole** change as it will be delivered,
measured against the original checkout — the base's change plus what you
added — not only your edits. `artifacts_moved` goes from the version in the
original checkout to the one now declared, and `files_changed` lists every
file that differs from the original checkout. In `reason`, say what you took
from the other candidate.
