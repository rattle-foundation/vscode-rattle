"""Shared utilities for rattle-lsp feature modules."""

from __future__ import annotations

import re

# ---------------------------------------------------------------------------
# Shared compiled patterns
# ---------------------------------------------------------------------------

#: Matches any valid identifier (word-boundary delimited).
IDENT_RE = re.compile(r"\b(?P<name>[A-Za-z_][A-Za-z0-9_]*)\b")


# ---------------------------------------------------------------------------
# Word extraction
# ---------------------------------------------------------------------------


def word_at_position(text: str, line: int, character: int) -> str | None:
    """Extract the identifier at the given *line*:*character* position.

    Returns the word string, or None if the cursor is not on an identifier.
    Handles the common case where the cursor is just past the end of a word
    (e.g. after a click at column ``len(word)``) by falling back one character.
    """
    lines = text.splitlines()
    if line >= len(lines):
        return None
    ln = lines[line]
    col = min(character, len(ln))

    if col >= len(ln) or not (ln[col].isalnum() or ln[col] == "_"):
        # Fallback: try one character to the left
        if col > 0 and (ln[col - 1].isalnum() or ln[col - 1] == "_"):
            col -= 1
        else:
            return None

    start = col
    while start > 0 and (ln[start - 1].isalnum() or ln[start - 1] == "_"):
        start -= 1
    end = col
    while end < len(ln) and (ln[end].isalnum() or ln[end] == "_"):
        end += 1

    word = ln[start:end]
    return word if word else None


def word_range_at(text: str, line: int, character: int) -> tuple[str, int, int] | None:
    """Extract the identifier and its column span at the given position.

    Returns ``(word, start_col, end_col)`` or None if not on an identifier.
    This is useful when both the word and its location are needed (e.g.
    for prepareRename or document highlight).
    """
    lines = text.splitlines()
    if line >= len(lines):
        return None
    ln = lines[line]
    col = min(character, len(ln))

    if col >= len(ln) or not (ln[col].isalnum() or ln[col] == "_"):
        if col > 0 and (ln[col - 1].isalnum() or ln[col - 1] == "_"):
            col -= 1
        else:
            return None

    start = col
    while start > 0 and (ln[start - 1].isalnum() or ln[start - 1] == "_"):
        start -= 1
    end = col
    while end < len(ln) and (ln[end].isalnum() or ln[end] == "_"):
        end += 1

    word = ln[start:end]
    if not word:
        return None
    return word, start, end
