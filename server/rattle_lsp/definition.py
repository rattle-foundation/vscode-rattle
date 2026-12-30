"""Go to definition provider — resolve symbol definitions within a file."""

from __future__ import annotations

import re

from lsprotocol.types import Location, Position, Range

from rattle_lsp._utils import word_at_position

# Matches declarations: fn/struct/trait/impl/mod/const/type/enum <name>
_DECL_RE = re.compile(
    r"\b(?:pub\s+)?(?:fn|struct|trait|impl|mod|const|type|enum)\s+"
    r"(?P<name>[A-Za-z_][A-Za-z0-9_]*)"
)

# Matches let bindings: let [mut] <name>
_LET_RE = re.compile(r"\blet\s+(?:mut\s+)?(?P<name>[A-Za-z_][A-Za-z0-9_]*)")


def _build_index(text: str) -> dict[str, list[tuple[int, int]]]:
    """Build a simple name -> [(line, col)] index of all declarations.

    Records function/struct/trait/impl/mod/const/type/enum declarations
    and let bindings.
    """
    index: dict[str, list[tuple[int, int]]] = {}

    for i, line in enumerate(text.splitlines()):
        for m in _DECL_RE.finditer(line):
            name = m.group("name")
            index.setdefault(name, []).append((i, m.start("name")))

        for m in _LET_RE.finditer(line):
            name = m.group("name")
            index.setdefault(name, []).append((i, m.start("name")))

    return index


def get_definition(text: str, uri: str, line: int, character: int) -> Location | None:
    """Return the definition location of the symbol at *line*:*character*.

    Returns None if no definition is found.
    """
    word = word_at_position(text, line, character)
    if word is None:
        return None

    index = _build_index(text)
    locations = index.get(word)
    if not locations:
        return None

    # Return the first definition that is NOT the cursor position itself
    for def_line, def_col in locations:
        if def_line != line or def_col != character:
            return Location(
                uri=uri,
                range=Range(
                    start=Position(line=def_line, character=def_col),
                    end=Position(line=def_line, character=def_col + len(word)),
                ),
            )

    # Fallback: return the first occurrence
    def_line, def_col = locations[0]
    return Location(
        uri=uri,
        range=Range(
            start=Position(line=def_line, character=def_col),
            end=Position(line=def_line, character=def_col + len(word)),
        ),
    )
