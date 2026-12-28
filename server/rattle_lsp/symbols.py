"""Document symbol provider — outline of fn, struct, trait, impl, mod, const."""

from __future__ import annotations

import re

from lsprotocol.types import (
    DocumentSymbol,
    Position,
    Range,
    SymbolKind,
)

# ---------------------------------------------------------------------------
# Declaration patterns
# ---------------------------------------------------------------------------

# Captures: visibility, keyword, name
_DECL_RE = re.compile(
    r"^(?P<indent>\s*)"
    r"(?:pub\s+)?"
    r"(?P<keyword>fn|struct|trait|impl|mod|const|type|enum)"
    r"\s+(?P<name>[A-Za-z_][A-Za-z0-9_]*)",
)

_KEYWORD_TO_KIND: dict[str, SymbolKind] = {
    "fn": SymbolKind.Function,
    "struct": SymbolKind.Struct,
    "trait": SymbolKind.Interface,
    "impl": SymbolKind.Class,
    "mod": SymbolKind.Module,
    "const": SymbolKind.Constant,
    "type": SymbolKind.TypeParameter,
    "enum": SymbolKind.Enum,
}


def _find_block_end(lines: list[str], start_line: int) -> int:
    """Find the closing brace that matches the opening brace on or after *start_line*.

    Returns the line index of the closing brace, or the last line if no match.
    """
    depth = 0
    found_open = False
    for i in range(start_line, len(lines)):
        for ch in lines[i]:
            if ch == "{":
                depth += 1
                found_open = True
            elif ch == "}":
                depth -= 1
                if found_open and depth == 0:
                    return i
    return len(lines) - 1


def get_document_symbols(text: str) -> list[DocumentSymbol]:
    """Extract document symbols (outline) from Rattle source text.

    Returns a flat list of top-level symbols. Nested symbols (e.g. methods
    inside an impl block) are attached as ``children``.
    """
    lines = text.splitlines()
    symbols: list[DocumentSymbol] = []
    i = 0

    while i < len(lines):
        m = _DECL_RE.match(lines[i])
        if m is None:
            i += 1
            continue

        indent = len(m.group("indent"))
        keyword = m.group("keyword")
        name = m.group("name")
        kind = _KEYWORD_TO_KIND.get(keyword, SymbolKind.Variable)

        # Determine the range of this symbol
        end_line = _find_block_end(lines, i)

        sym_range = Range(
            start=Position(line=i, character=0),
            end=Position(
                line=end_line,
                character=len(lines[end_line]) if end_line < len(lines) else 0,
            ),
        )
        sel_range = Range(
            start=Position(line=i, character=m.start("name")),
            end=Position(line=i, character=m.end("name")),
        )

        # For container types (struct, trait, impl, mod, enum), extract children
        children: list[DocumentSymbol] = []
        if keyword in ("struct", "trait", "impl", "mod", "enum") and end_line > i:
            for j in range(i + 1, end_line):
                cm = _DECL_RE.match(lines[j])
                if cm is None:
                    continue
                child_indent = len(cm.group("indent"))
                # Only direct children (more indented than parent)
                if child_indent <= indent:
                    continue
                child_keyword = cm.group("keyword")
                child_name = cm.group("name")
                child_kind = _KEYWORD_TO_KIND.get(child_keyword, SymbolKind.Variable)
                child_end = _find_block_end(lines, j)
                children.append(
                    DocumentSymbol(
                        name=child_name,
                        kind=child_kind,
                        range=Range(
                            start=Position(line=j, character=0),
                            end=Position(
                                line=child_end,
                                character=len(lines[child_end]) if child_end < len(lines) else 0,
                            ),
                        ),
                        selection_range=Range(
                            start=Position(line=j, character=cm.start("name")),
                            end=Position(line=j, character=cm.end("name")),
                        ),
                    )
                )

        symbols.append(
            DocumentSymbol(
                name=name,
                kind=kind,
                range=sym_range,
                selection_range=sel_range,
                children=children if children else None,
            )
        )

        # Skip past this block to avoid double-counting children
        if keyword in ("struct", "trait", "impl", "mod", "enum"):
            i = end_line + 1
        else:
            i += 1

    return symbols
