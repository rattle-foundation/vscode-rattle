"""Document highlight provider — highlight all occurrences of a symbol."""

from __future__ import annotations

from lsprotocol.types import DocumentHighlight, DocumentHighlightKind, Position, Range

from rattle_lsp._utils import IDENT_RE, word_at_position


def get_document_highlights(text: str, line: int, character: int) -> list[DocumentHighlight]:
    """Return all highlights for the symbol at *line*:*character*.

    Highlights every occurrence of the identifier in the document.
    """
    word = word_at_position(text, line, character)
    if word is None:
        return []

    highlights: list[DocumentHighlight] = []
    for i, src_line in enumerate(text.splitlines()):
        for m in IDENT_RE.finditer(src_line):
            if m.group("name") == word:
                start_col = m.start("name")
                highlights.append(
                    DocumentHighlight(
                        range=Range(
                            start=Position(line=i, character=start_col),
                            end=Position(line=i, character=start_col + len(word)),
                        ),
                        kind=DocumentHighlightKind.Text,
                    )
                )

    return highlights
