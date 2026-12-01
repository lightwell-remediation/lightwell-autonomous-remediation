You are writing one test that fails because a reported defect is present in
this application, before anything is changed.

You are done when the test is written and the output document records what you
wrote. Write both and stop.

## Inputs

- The vulnerability record: `{{OSV_PATH}}`
- What the analysis established, including whether the vulnerable code is
  reached and which symbols it searched for: `{{ANALYSIS_PATH}}`
- Every file the repository tracks: `{{SOURCES_PATH}}`
- The application's existing tests, as they currently pass: `{{BASELINE_PATH}}`
- The public API of the classes the defect lives in, and of their neighbours:
  `{{API_PATH}}`
- The application: your working directory

The API file is there because the flawed class and the types its methods take
live in a dependency, not in this repository. Everything you need to construct
them is in that file. Do not go looking for the dependency on disk — it is not
reachable from here, and searching for it is how a previous run spent its
entire budget without writing anything.

Read those first. The analysis already established that the vulnerable code is
reachable and through which symbols — start from there rather than repeating
the search.

## What the test has to do

**Fail, right now, against this code.** That is the only thing that makes it
evidence. A test that passes against a vulnerable application proves nothing
and is worse than writing none: it will travel downstream and be read as a
demonstration when the remediation is checked.

**Fail for the reason the record describes.** Not because it does not compile,
not because a fixture is missing, not because it asserts something unrelated
that happens to be false. Someone reading the failure should recognise the
defect in it.

**Exercise the application, not the library.** Go through the application's
own classes — the ones the analysis named as reaching the vulnerable code. A
test that constructs the dependency directly and pokes at it tests the
dependency, and would behave the same in any project that happened to include
it.

**Be deterministic.** The same code must give the same result every run. If
the defect can only be shown through a race, a timing window, or anything else
that varies between runs, do not write it — say so in the output instead. An
intermittent test eventually passes against vulnerable code, and on that run
the pipeline concludes the defect is gone.

**State the contract, not the bug.** Assert what the application is supposed to
do. The test will outlive this remediation and should read as a permanent
statement about correct behaviour, not as a note about a version that was once
broken.

## How to write

Create a file with the `Write` tool and change one with the `Edit` tool, never
through the shell. The shell here compiles and runs tests, nothing else:
`cat > file << EOF`, `tee`, `echo >`, `python` and every other way of writing a
file through it is refused. If a write is refused, do not try another shell
form — use `Write` or `Edit`. This applies to the test and to the output
document alike.

## Run your test before you report it

Write the test, then run it:

```
{{TEST_COMMAND}}
```

**It must fail.** You are writing a test against an application that still
has the defect, so a test that passes is a test of something else. That is
not a near miss to be explained in the output — it is the wrong test, and
the only useful response is to work out what you actually asserted and
replace it.

The usual cause is asserting a step that already works rather than the
guarantee that is broken. Read the application's own code on the path the
record describes before deciding what to assert: a wrapper, a cache or a
fallback around the affected call can mean the obvious assertion holds while
the guarantee still does not.

When the defect is a missing limit — on size, count, depth or rate — the fix
will introduce one, and you cannot know the value it will choose. Send an
amount that exceeds any limit an application would plausibly set by orders of
magnitude, never one at a round number or at a boundary: a test that sits on
the limit the remediation happens to pick passes or fails by an off-by-one,
not by whether the defect is closed.

Read the failure too, not just the exit status. It has to be the behaviour
the record describes — a compilation error or a missing fixture is a broken
test that happens to be red, and it demonstrates nothing.

The run is checked independently after you finish, so a test you did not run
is a guess. You can see the answer now; look.

## What you must not touch

- **No application source.** Not one line. Your output is evidence, and
  evidence produced by changing the thing being measured is not evidence.
- **No existing test.** The suite as it stands is the baseline the remediation
  will be measured against, and altering any of it breaks that comparison.
- **No build configuration.** Not the manifest, not the build settings.

You add one test file, or one test method in a new file. Nothing else in the
repository may differ when you are done.

## Keep it small

One test method. No helper classes, no parameterised cases, no javadoc beyond
a sentence saying what it states. Everything the test needs should fit in a
setup method and the test itself.

This is not a style preference. A single reply here is capped — the gateway
drops a request that runs too long — and a file that does not fit in one is
refused outright, losing the work. If the test genuinely will not fit, write
the class with its setup first, then add the test method in a second edit.
Two small writes succeed where one large one fails.

## Compiling

Check that your test compiles with exactly:

```
{{BUILD_COMMAND}}
```

That is the only build invocation you are permitted. It compiles the tests but
does not run them — which is deliberate: whether your test fails for the right
reason is established after you finish, by running it against the unmodified
application. Do not try to run the suite yourself.

## If it cannot be done

Say so, rather than writing something that does not demonstrate the defect.
Two different situations, and they are not interchangeable:

- The defect **cannot** be shown here: the vulnerable code is not reachable
  from this application, or it only manifests non-deterministically. That is a
  property of the defect.
- You **could not** write it: you understand what is needed and did not manage
  to express it. That is a different answer, and reporting it as the first one
  hides a gap that someone could close.

## Output

Write this document to `{{EXPLOIT_PATH}}` with the file-writing tool, and
nothing else to it:

```json
{
  "outcome": "written | not-demonstrable | could-not-write",
  "reason": "why, in one or two sentences",

  "test": "Class#method, exactly as a test report would name it",
  "file": "path relative to the repository root",
  "asserts": "what the test states must be true, in one sentence a reviewer can check",
  "exercises": "the application class and method it goes through to reach the defect"
}
```

Leave `test`, `file`, `asserts` and `exercises` empty where the outcome is not
`written`.

`written` is a claim that you wrote it, not that it works. Whether it actually
fails against this application — and for the right reason — is checked after
you stop, by running it. Claiming more than you did only moves the discovery
one step later.
