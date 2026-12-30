"""Selection range provider — smart expand/shrink selection."""

from __future__ import annotations

import re

from lsprotocol.types import Position, Range, SelectionRange


def _word_range_at(lines: list[str], line: int, character: int) -> Range | None:
    """Return the Range of the word at the cursor, or None."""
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

    if start == end:
        return None

    return Range(
        start=Position(line=line, character=start),
        end=Position(line=line, character=end),
    )


def _line_range(lines: list[str], line: int) -> Range:
    """Return a Range covering the entire line."""
    char_end = len(lines[line]) if line < len(lines) else 0
    return Range(
        start=Position(line=line, character=0),
        end=Position(line=line, character=char_end),
    )


def _find_enclosing_block(lines: list[str], line: int) -> Range | None:
    """Find the innermost brace-delimited block enclosing *line*.

    Returns the Range from the opening ``{`` line to the closing ``}`` line,
    or None if no enclosing block is found.
    """
    # Walk up to find the opening brace
    depth = 0
    open_line: int | None = None
    for i in range(line, -1, -1):
        for ch in reversed(lines[i]):
            if ch == "}":
                depth += 1
            elif ch == "{":
                if depth == 0:
                    open_line = i
                    break
                depth -= 1
        if open_line is not None:
            break

    if open_line is None:
        return None

    # Walk down from open_line to find matching close brace
    depth = 0
    for i in range(open_line, len(lines)):
        for ch in lines[i]:
            if ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    return Range(
                        start=Position(line=open_line, character=0),
                        end=Position(
                            line=i,
                            character=len(lines[i]),
                        ),
                    )

    return None


_DECL_RE = re.compile(r"^\s*(?:pub\s+)?(?:fn|struct|trait|impl|mod|const|type|enum)\s+")


def _find_enclosing_declaration(lines: list[str], line: int) -> Range | None:
    """Find the declaration (fn, struct, etc.) enclosing *line*."""
    for i in range(line, -1, -1):
        if _DECL_RE.match(lines[i]):
            # Find the end of this declaration's block
            depth = 0
            found_open = False
            for j in range(i, len(lines)):
                for ch in lines[j]:
                    if ch == "{":
                        depth += 1
                        found_open = True
                    elif ch == "}":
                        depth -= 1
                        if found_open and depth == 0:
                            return Range(
                                start=Position(line=i, character=0),
                                end=Position(
                                    line=j,
                                    character=len(lines[j]),
                                ),
                            )
            break
    return None


def _full_document_range(lines: list[str]) -> Range:
    """Return a Range covering the entire document."""
    last_line = max(0, len(lines) - 1)
    last_char = len(lines[last_line]) if lines else 0
    return Range(
        start=Position(line=0, character=0),
        end=Position(line=last_line, character=last_char),
    )


def get_selection_ranges(text: str, positions: list[Position]) -> list[SelectionRange]:
    """Compute selection ranges for each position.

    For each position, builds a hierarchy:
    word -> line -> enclosing block -> enclosing declaration -> full document
    """
    lines = text.splitlines()
    if not lines:
        lines = [""]
    doc_range = _full_document_range(lines)

    results: list[SelectionRange] = []

    for pos in positions:
        line = pos.line
        character = pos.character

        # Build ranges from outermost to innermost, then chain them
        ranges: list[Range] = []

        # 1. Full document (outermost)
        ranges.append(doc_range)

        # 2. Enclosing declaration
        decl = _find_enclosing_declaration(lines, line)
        if decl and decl != doc_range:
            ranges.append(decl)

        # 3. Enclosing block
        block = _find_enclosing_block(lines, line)
        if block and block != decl:
            ranges.append(block)

        # 4. Current line
        if line < len(lines):
            line_rng = _line_range(lines, line)
            ranges.append(line_rng)

        # 5. Word under cursor (innermost)
        word = _word_range_at(lines, line, character)
        if word:
            ranges.append(word)

        # Build the linked list from outermost (parent) to innermost (leaf)
        # SelectionRange is innermost with parent chain going outward
        sel: SelectionRange | None = None
        for rng in ranges:
            sel = SelectionRange(range=rng, parent=sel)

        if sel is None:
            sel = SelectionRange(range=doc_range, parent=None)

        results.append(sel)

    return results
