"""Find references provider — locate all usages of a symbol in a file."""

from __future__ import annotations

from lsprotocol.types import Location, Position, Range

from rattle_lsp._utils import IDENT_RE, word_at_position
from rattle_lsp.definition import _build_index


def get_references(
    text: str,
    uri: str,
    line: int,
    character: int,
    include_declaration: bool = True,
) -> list[Location]:
    """Return all references to the symbol at *line*:*character*.

    When *include_declaration* is False, declaration sites (fn, struct,
    let bindings, etc.) are excluded from the results.
    """
    word = word_at_position(text, line, character)
    if word is None:
        return []

    # Build a set of declaration positions to exclude if needed
    decl_positions: set[tuple[int, int]] = set()
    if not include_declaration:
        index = _build_index(text)
        for def_line, def_col in index.get(word, []):
            decl_positions.add((def_line, def_col))

    locations: list[Location] = []
    for i, src_line in enumerate(text.splitlines()):
        for m in IDENT_RE.finditer(src_line):
            if m.group("name") == word:
                start_col = m.start("name")
                if not include_declaration and (i, start_col) in decl_positions:
                    continue
                locations.append(
                    Location(
                        uri=uri,
                        range=Range(
                            start=Position(line=i, character=start_col),
                            end=Position(line=i, character=start_col + len(word)),
                        ),
                    )
                )

    return locations
