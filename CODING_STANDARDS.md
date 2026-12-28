# Coding standards

The review rules for this repo: judgement calls only. Tests on the fake phone,
95% line coverage of `main.js`, lint (`build/lint.js`, ruff), formatting
(prettier, ruff format) and the release checks (`build/check_release.py`) are
enforced by `make -C build check` and CI; leave those to the tools.

The file-size limit (5,000 tokens per file, the course's `check-file-tokens`)
is not in `make -C build check` yet, and `build/main.js` is already over it.
Until the check is wired in, do not fail a change for size; "Splitting big
files" applies once it is.

What the code must do is the spec's job (the issue a PR closes) and the
client's rules (`docs/adr/0001-client-rules.md`), not this file's. These rules
are how the code is written, whatever it does. They are borrowed from the SPM
project and Matt's course (`cohort-005-course`), adapted to an AutoX.js script. Use the words in `GLOSSARY.md`.

Apply every rule below to each hunk of the diff.

## Client wording

1. Every word the driver reads (the **Circle**, dialogs, toasts) is short,
   plain Chinese and says what to do next, not only what went wrong.
2. Keep the client's own words exactly as he set them when the spec quotes
   them.
3. Text only we read (logs, our tools) is out of scope.

## Failing and reading input

1. A failure is never swallowed. An empty `catch` is a finding; a caught
   failure is logged with what failed and why, or thrown on.
2. Parse at the edge, one parser per source: a server reply, a stored value or
   a phone setting is read and checked in one place; inside, trust it. Saved
   values go through `store`.
3. Keep secrets (the server token) and device ids out of any **Log** that
   leaves the phone and out of anything shown.

## Naming and structure

1. A comment says why, not what. A name says what the thing is or returns,
   unabbreviated: no one-letter globals.
2. A boolean reads as a question: `is`, `has`, `can`.
3. State lives once; derive the rest. A value that can be worked out is not
   stored beside its source.
4. A WeChat layout guess or fixed number about the screen (a position, a size,
   an offset, a node id, a wait) lives in one named place and says which WeChat
   version it was measured on.
5. Enumerations (result kinds, step names) live in one place, not as string
   literals repeated across the file.
6. Design deep modules: a lot of behaviour behind a small interface, testable
   through it. A shallow module is a deepening candidate (Matt's
   `codebase-design`).
7. Leave arguments you were handed unmutated.
8. Take the clock as an argument where timing matters, so tests can fix it.
   Everything slow (reading WeChat's screen, file writes, uploads) stays off
   the tap path; do it before the tap or after it.
9. Remove dead code and unreachable branches; git keeps the history.
10. A product or design decision lives in an ADR in `docs/adr/`, not in a
    comment or a changelog comment in the code.

## Splitting big files

1. When the size check forces a split, the split is its own commit and a pure
   move: each line arrives as it left; only the edits the move needs.
2. An old problem in moved code moves as it is and is named in the PR for a
   follow-up ticket.

## Tests and commits

1. A test is named for the behaviour, drives the script through its public
   seam (the fake phone, `build/fake_phone.js`) and keeps its fixture beside
   it. Build and fix test-first with Matt's `tdd` skill.
2. Test our code, not AutoX or Android.
3. A commit does one thing and says why.

## Versions and release

1. Every script change bumps `VERSION` in `build/main.js`, adds its row on top
   of `build/版本.md`, and rebuilds `build/dist` with `make_dist.py`.
2. Nothing is published to the server or sent to a client from a PR: phones
   download the script from our server (`build/loader.js`), so a published
   change reaches every client phone at once. A PR says what was proven on the
   **Fake phone** and what still needs a **Test environment**.
3. A claim that it sends on a phone needs a real **Plate sticker** send on that
   phone (文件传输助手 only), with the log line or screenshot.
