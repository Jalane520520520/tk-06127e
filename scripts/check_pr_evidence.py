"""Fails a pull request whose description has no S or A tier evidence.

The rule is the `pr` skill's (.agents/skills/pr/SKILL.md, "Evidence"):
screenshots are S tier, command output is A tier, nothing else counts. Only the
`## Evidence` section is read, so a diagram in `## Summary` does not pass it.

  1. there is a `## Evidence` section
  2. it has a picture, or a ``` block with a command and its output

This is only the floor. Whether the evidence proves this PR's own change is
a judgement, so the reviewer checks it (CODING_STANDARDS.md, Tests and commits).

The description arrives in the PR_BODY environment variable, never in the
script text, so nothing a PR author writes can run here.
"""

import os
import re
import sys
from dataclasses import dataclass

# The description is read the way GitHub renders it (CommonMark), so what the
# check sees is what the reviewer sees: a `## ` or `<!--` inside code is text,
# and a commented-out picture is not there.
FENCE_OPEN = re.compile(r"^ {0,3}(?P<fence>`{3,}(?=[^`]*$)|~{3,})")
HEADING = re.compile(
    r"^ {0,3}(?P<level>#{1,6})(?:[ \t]+(?P<text>.*?))?(?:[ \t]+#+)?[ \t]*$"
)
# Only a comment that opens a line hides everything up to `-->`, or to the end
# when it never closes; in the middle of a line an unclosed `<!--` is text.
# The rest of the line that closes it is raw HTML, where `<!--` opens a
# comment even without its `-->`.
# A `===` or `---` line under a paragraph makes that paragraph a heading.
UNDERLINE = re.compile(r"^ {0,3}(?:(?P<h1>=+)|-+)[ \t]*$")
# Four spaces or a tab start code, except where they continue a list item.
INDENTED_CODE = re.compile(r"^(?: {4}|\t)")
LIST_ITEM = re.compile(r"^ {0,3}(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$)")
COMMENT_BLOCK = re.compile(r"^ {0,3}<!--")
INLINE = re.compile(r"(?P<ticks>`+)|<!--.*?-->", re.DOTALL)
# `\![..](..)` is an escaped `!` and a link, so `!` must not follow an odd
# run of backslashes.
MARKDOWN_PICTURE = re.compile(r"(?<!\\)(?:\\\\)*!\[[^\]]*\]\([^)\s]+[^)]*\)")
PICTURE = re.compile(rf"{MARKDOWN_PICTURE.pattern}|<img\b", re.IGNORECASE)
HTML_COMMENT = re.compile(r"<!--.*?(?:-->|$)")


@dataclass
class Block:
    """One rendered piece of the description.

    `shown` is all the text a reader sees; `prose` is the part that is not
    code, where a picture syntax is a real picture.
    """

    shown: str
    prose: str = ""
    heading_level: int = 0
    fence: str = ""


def inline(text):
    """(shown, prose) of a paragraph: comments removed, code spans kept as
    shown text but not as prose. A backtick run without its closing run of the
    same length is plain text."""
    shown, prose, pos = [], [], 0
    while m := INLINE.search(text, pos):
        shown.append(text[pos : m.start()])
        prose.append(text[pos : m.start()])
        pos = m.end()
        ticks = m.group("ticks")
        if not ticks:
            continue
        close = re.compile(rf"(?<!`){ticks}(?!`)").search(text, pos)
        if close is None:
            shown.append(ticks)
            prose.append(ticks)
            continue
        shown.append(text[pos : close.start()])
        pos = close.end()
    shown.append(text[pos:])
    prose.append(text[pos:])
    return "".join(shown), "".join(prose)


def blocks(body):
    """The description split into headings, paragraphs and code blocks."""
    lines = body.splitlines()
    out, paragraph, i, in_list = [], [], 0, False

    def end_paragraph():
        if paragraph:
            out.append(Block(*inline("\n".join(paragraph))))
            paragraph.clear()

    while i < len(lines):
        line = lines[i]
        if LIST_ITEM.match(line):
            in_list = True
        elif line.strip() and not line[0].isspace():
            in_list = False
        opened = FENCE_OPEN.match(line)
        heading = HEADING.match(line)
        if opened:
            end_paragraph()
            fence = opened.group("fence")
            close = re.compile(rf"^ {{0,3}}{fence[0]}{{{len(fence)},}}[ \t]*$")
            code = []
            i += 1
            while i < len(lines) and not close.match(lines[i]):
                code.append(lines[i])
                i += 1
            out.append(Block("\n".join(code), fence=fence))
        elif COMMENT_BLOCK.match(line):
            end_paragraph()
            rest = line[line.index("<!--") + 4 :]
            while "-->" not in rest and i + 1 < len(lines):
                i += 1
                rest = lines[i]
            if "-->" in rest:
                # The rest of the closing line is raw HTML: an <img> there is a
                # picture, Markdown is shown as typed.
                html = HTML_COMMENT.sub("", rest.split("-->", 1)[1])
                out.append(Block(html, MARKDOWN_PICTURE.sub("", html)))
        elif heading:
            end_paragraph()
            shown, prose = inline(heading.group("text") or "")
            out.append(Block(shown, prose, heading_level=len(heading.group("level"))))
        elif paragraph and (underline := UNDERLINE.match(line)):
            shown, prose = inline("\n".join(paragraph).strip())
            paragraph.clear()
            level = 1 if underline.group("h1") else 2
            out.append(Block(shown, prose, heading_level=level))
        elif not paragraph and not in_list and INDENTED_CODE.match(line):
            code = [line]
            while i + 1 < len(lines) and (
                INDENTED_CODE.match(lines[i + 1]) or not lines[i + 1].strip()
            ):
                i += 1
                code.append(lines[i])
            out.append(Block("\n".join(code).strip("\n")))
        elif line.strip():
            paragraph.append(line)
        else:
            end_paragraph()
        i += 1
    end_paragraph()
    return out


def evidence_section(body):
    """The blocks under `## Evidence` up to the next `## ` heading, or None."""
    section = None
    for block in blocks(body):
        if block.heading_level == 2:
            if section is not None:
                break
            if block.shown.strip() == "Evidence":
                section = []
            continue
        if section is not None:
            section.append(block)
    return section


def is_output_block(block):
    # A command and its output need two non-blank lines. Only ``` counts, as
    # ticket #16 names it, so a ~~~ or indented block does not.
    lines = [line for line in block.shown.splitlines() if line.strip()]
    return block.fence.startswith("`") and len(lines) >= 2


NO_SECTION = "rule 1: no '## Evidence' section"
NO_EVIDENCE = (
    "rule 2: the Evidence section has no picture "
    "and no ``` block with a command and its output"
)


def broken_rule(body):
    """The first rule the description breaks, or None when it passes."""
    section = evidence_section(body)
    if section is None:
        return NO_SECTION
    if not any(PICTURE.search(b.prose) or is_output_block(b) for b in section):
        return NO_EVIDENCE
    return None


def main():
    broken = broken_rule(os.environ.get("PR_BODY", ""))
    if broken is None:
        print("PR evidence: OK")
        return 0
    print(
        f"::error::PR description fails {broken}. "
        "See .agents/skills/pr/SKILL.md, Evidence."
    )
    return 1


if __name__ == "__main__":
    sys.exit(main())
