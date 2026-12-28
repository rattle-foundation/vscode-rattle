"""Folding range provider — collapse blocks, comments and contract clauses."""

from __future__ import annotations

from lsprotocol.types import FoldingRange, FoldingRangeKind


def get_folding_ranges(text: str) -> list[FoldingRange]:
    """Compute folding ranges for Rattle source *text*.

    Folds:
    - Brace-delimited blocks ``{ ... }``
    - Consecutive single-line comment runs ``// ...``
    - Import groups ``use ...;``
    """
    lines = text.splitlines()
    ranges: list[FoldingRange] = []

    # --- Brace blocks ---
    # Track opening braces with a stack
    brace_stack: list[int] = []
    for i, line in enumerate(lines):
        for ch in line:
            if ch == "{":
                brace_stack.append(i)
            elif ch == "}" and brace_stack:
                start = brace_stack.pop()
                if i > start:
                    ranges.append(
                        FoldingRange(
                            start_line=start,
                            end_line=i,
                            kind=FoldingRangeKind.Region,
                        )
                    )

    # --- Comment blocks ---
    comment_start: int | None = None
    for i, line in enumerate(lines):
        stripped = line.strip()
        if stripped.startswith("//"):
            if comment_start is None:
                comment_start = i
        else:
            if comment_start is not None and i - 1 > comment_start:
                ranges.append(
                    FoldingRange(
                        start_line=comment_start,
                        end_line=i - 1,
                        kind=FoldingRangeKind.Comment,
                    )
                )
            comment_start = None

    # Flush trailing comment block
    if comment_start is not None and len(lines) - 1 > comment_start:
        ranges.append(
            FoldingRange(
                start_line=comment_start,
                end_line=len(lines) - 1,
                kind=FoldingRangeKind.Comment,
            )
        )

    # --- Import groups ---
    import_start: int | None = None
    for i, line in enumerate(lines):
        stripped = line.strip()
        if stripped.startswith("use "):
            if import_start is None:
                import_start = i
        else:
            if import_start is not None and i - 1 > import_start:
                ranges.append(
                    FoldingRange(
                        start_line=import_start,
                        end_line=i - 1,
                        kind=FoldingRangeKind.Imports,
                    )
                )
            import_start = None

    if import_start is not None and len(lines) - 1 > import_start:
        ranges.append(
            FoldingRange(
                start_line=import_start,
                end_line=len(lines) - 1,
                kind=FoldingRangeKind.Imports,
            )
        )

    return ranges
