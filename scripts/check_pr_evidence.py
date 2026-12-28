"""Fails a pull request whose description has no S or A tier evidence.

The rule is the `pr` skill's (.agents/skills/pr/SKILL.md, "Evidence"):
screenshots are S tier, command output is A tier, nothing else counts. Only the
`## Evidence` section is read, so a diagram in `## Summary` does not pass it.

  1. there is a `## Evidence` section
  2. it says Before and After
  3. it has a picture, or a ``` block with a command and its output

The description arrives in the PR_BODY environment variable, never in the
script text, so nothing a PR author writes can run here.
"""

import os
import re
import sys

# Code is matched first so a `<!--` shown in code stays text, as GitHub renders it.
CODE_OR_COMMENT = re.compile(
    r"(?P<code>^ {0,3}```.*?^ {0,3}```[^\n]*$|`[^`\n]*`)|<!--.*?(?:-->|\Z)",
    re.MULTILINE | re.DOTALL,
)
EVIDENCE_HEADING = re.compile(r"^ {0,3}##\s+Evidence\s*#*\s*$")
NEXT_SECTION = re.compile(r"^ {0,3}##\s")
FENCE = re.compile(r"^ {0,3}```")
PICTURE = re.compile(r"!\[[^\]]*\]\([^)\s]+[^)]*\)|<img\b", re.IGNORECASE)


def evidence_section(body):
    """The lines under `## Evidence` up to the next `## ` heading, or None.

    A `## ` line inside a ``` block is output, not a heading.
    """
    section = None
    in_fence = False
    for line in body.splitlines():
        heading = not in_fence and NEXT_SECTION.match(line)
        if FENCE.match(line):
            in_fence = not in_fence
        if heading:
            if section is not None:
                break
            if EVIDENCE_HEADING.match(line):
                section = []
            continue
        if section is not None:
            section.append(line)
    return section


def fenced_blocks(lines):
    blocks, current = [], None
    for line in lines:
        if FENCE.match(line):
            if current is None:
                current = []
            else:
                blocks.append(current)
                current = None
        elif current is not None:
            current.append(line)
    return blocks


def has_output_block(lines):
    # A command and its output: at least two non-blank lines.
    return any(
        sum(1 for line in block if line.strip()) >= 2 for block in fenced_blocks(lines)
    )


def strip_comments(body):
    return CODE_OR_COMMENT.sub(lambda m: m.group("code") or "", body)


def missing_rules(body):
    """Which of rules 1-3 the description breaks; empty when it passes."""
    section = evidence_section(strip_comments(body))
    if section is None:
        return ["1"]
    text = "\n".join(section)
    missing = []
    if not (re.search(r"\bBefore\b", text) and re.search(r"\bAfter\b", text)):
        missing.append("2")
    if not (PICTURE.search(text) or has_output_block(section)):
        missing.append("3")
    return missing


MESSAGES = {
    "1": "no '## Evidence' section",
    "2": "the Evidence section does not say both Before and After",
    "3": "the Evidence section has no picture and no ``` block with a command and its output",
}


def main():
    missing = missing_rules(os.environ.get("PR_BODY", ""))
    if not missing:
        print("PR evidence: OK")
        return 0
    rules = " and ".join(missing)
    reasons = "; ".join(MESSAGES[m] for m in missing)
    print(
        f"::error::PR description fails rule {rules}: {reasons}. "
        "See .agents/skills/pr/SKILL.md, Evidence."
    )
    return 1


if __name__ == "__main__":
    sys.exit(main())
