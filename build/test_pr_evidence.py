#!/usr/bin/env python3
"""scripts/check_pr_evidence.py 的检查：PR 描述的 ## Evidence 里要有截图或命令输出。
跑法跟 CI 一样：描述放在环境变量 PR_BODY 里交给脚本。
用法：python3 test_pr_evidence.py    退出码 0 = 过
"""

import os, subprocess, sys

CHECK = os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "..", "scripts", "check_pr_evidence.py"
)
FENCE = "`" * 3


def run_check(body):
    env = dict(os.environ, PR_BODY=body)
    r = subprocess.run(
        [sys.executable, "-I", CHECK], env=env, capture_output=True, text=True
    )
    return r.returncode, r.stdout


def expect_pass(name, body):
    code, out = run_check(body)
    assert code == 0 and "::error::" not in out, (name, code, out)


def expect_fail(name, body, rule):
    code, out = run_check(body)
    errors = [line for line in out.splitlines() if line.startswith("::error::")]
    assert code == 1, (name, code, out)
    assert len(errors) == 1, (name, out)
    assert f"rule {rule}" in errors[0], (name, rule, errors[0])


SUMMARY_WITH_DIAGRAM = f"""## Summary

{FENCE}text
tap
  sendSticker
{FENCE}
"""

MERGE_DANGER = """
## Merge Danger

**Door:** two-way
"""

expect_pass(
    "a picture in Evidence passes",
    """## Summary

Circle label shorter.

## Evidence

- **Before:** ![before](/tmp/evidence/before.png)
  **After:** ![after](/tmp/evidence/after.png)
"""
    + MERGE_DANGER,
)

expect_pass(
    "an <img> tag counts as a picture",
    """## Evidence

**Before:** <img src="before.png">
**After:** <img src="after.png">
""",
)

expect_pass(
    "a ``` block with a command and its output in Evidence passes",
    f"""## Evidence

- **Before:** the new test failed
  **After:**

{FENCE}
$ make -C build check
make check: all passed
{FENCE}
"""
    + MERGE_DANGER,
)

expect_fail(
    "a ``` block only in Summary, prose-only Evidence",
    SUMMARY_WITH_DIAGRAM
    + """
## Evidence

- **Before:** it was slow
  **After:** it is fast now
"""
    + MERGE_DANGER,
    2,
)

expect_fail(
    "a ``` block in Merge Danger does not count for Evidence",
    """## Evidence

**Before:** slow. **After:** fast.
"""
    + MERGE_DANGER
    + f"\n{FENCE}\n$ make check\nall passed\n{FENCE}\n",
    2,
)

expect_pass(
    "output without the words Before/After passes: wording is not proof",
    f"""## Evidence

**After:**

{FENCE}
$ make -C build check
make check: all passed
{FENCE}
""",
)

expect_fail(
    "no Evidence section",
    SUMMARY_WITH_DIAGRAM + "\nBefore ![a](a.png) After\n" + MERGE_DANGER,
    1,
)

expect_fail(
    "evidence only inside an HTML comment",
    """## Evidence

**Before:** see below. **After:** see below.

<!-- ![after](/tmp/evidence/after.png) -->
""",
    2,
)

expect_fail(
    "the whole Evidence section inside an HTML comment",
    """## Summary

Shorter label.

<!--
## Evidence

**Before:** ![b](b.png) **After:** ![a](a.png)
-->
""",
    1,
)

expect_fail(
    "a ## Evidence line inside a code block is not a heading",
    f"""## Summary

{FENCE}
## Evidence
**Before:** ![b](b.png) **After:** ![a](a.png)
{FENCE}
""",
    1,
)

expect_pass(
    "a ## line inside the output block does not end the Evidence section",
    f"""## Evidence

**Before:** / **After:**

{FENCE}
$ cat 版本.md | head -2
## 0.32
make check: all passed
{FENCE}
""",
)

expect_fail(
    "an empty ``` block is not command output",
    f"""## Evidence

**Before:** **After:**

{FENCE}
{FENCE}
""",
    2,
)

expect_fail(
    "prose with no picture and no output fails",
    "## Evidence\n\nIt works.\n",
    2,
)

expect_pass(
    "<!-- inside code is shown as text, not a comment",
    f"""## Summary

Strips `<!-- -->` before reading.

{FENCE}html
<!-- a comment in a code sample
{FENCE}

## Evidence

**Before:** ![b](b.png) **After:** ![a](a.png) (comments `-->` ignored)
""",
)

expect_pass(
    "a <!-- in the middle of a line without --> is shown as text",
    """## Summary

We strip <!-- tags now.

## Evidence

**Before:** ![b](b.png) **After:** ![a](a.png)
""",
)

expect_pass(
    "<!-- inside a double-backtick code span is shown as text",
    """## Summary

use ``a <!-- b`` here

## Evidence

**Before:** ![b](b.png) **After:** ![a](a.png)
""",
)

expect_pass(
    "a ``` line inside a ```` block does not close it",
    f"""## Evidence

**Before:** **After:**

`{FENCE}
$ make
{FENCE}
ok
`{FENCE}
""",
)

expect_fail(
    "a line that starts with inline code is not a fence",
    f"""## Evidence

{FENCE}Before{FENCE} After

## Merge Danger

Door two-way
blast small
{FENCE}
""",
    2,
)

expect_pass(
    "an unclosed ``` block runs to the end, <!-- inside it is text",
    f"""## Evidence

**Before:** **After:**

{FENCE}
$ grep -c '<!--' body.md
0
""",
)

expect_fail(
    "a picture shown as code is not a picture",
    """## Evidence

**Before:** `![b](b.png)` **After:** `<img src="a.png">`
""",
    2,
)

expect_fail(
    "a comment after a code span that shows <!-- is still a comment",
    """## Evidence

`<!--` here <!-- **Before:** ![b](b.png) **After:** ![a](a.png) -->
""",
    2,
)

expect_fail(
    "an escaped picture is shown as text",
    "## Evidence\n\n\\![after](a.png)\n",
    2,
)

expect_fail(
    "Markdown on the line that closes a comment is raw HTML, not a picture",
    """## Evidence

<!--
note
--> ![after](a.png)
""",
    2,
)

expect_pass(
    "an <img> on the line that closes a comment is a picture",
    """## Evidence

<!-- note --> <img src="a.png">
""",
)

expect_pass(
    "a picture on the line after a closed comment is a picture",
    """## Evidence

<!-- note -->
![after](a.png)
""",
)

expect_fail(
    "an underlined heading ends the Evidence section",
    """## Evidence

It works.

Summary
-------

![after](a.png)
""",
    2,
)

expect_pass(
    "an underlined Evidence heading opens the section",
    """Evidence
--------

![after](a.png)
""",
)

expect_fail(
    "a picture in an indented code block is not a picture",
    """## Evidence

It works:

    ![after](a.png)
""",
    2,
)

expect_pass(
    "an indented picture in a list item is a picture",
    """## Evidence

- **After:**

    ![after](a.png)
""",
)

expect_fail(
    "a ~~~ block is not a ``` output block",
    """## Evidence

~~~
$ make -C build check
make check: all passed
~~~
""",
    2,
)

expect_fail("an empty description", "", 1)

print("test_pr_evidence: PASS")
