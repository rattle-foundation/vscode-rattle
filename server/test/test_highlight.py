"""Tests for the document highlight provider."""

from __future__ import annotations

from lsprotocol.types import DocumentHighlightKind

from rattle_lsp.highlight import get_document_highlights

SAMPLE = """\
fn add(x: i32, y: i32) -> i32 {
    return x + y;
}

fn main() {
    let result = add(1, 2);
    return result;
}
"""


class TestGetDocumentHighlights:
    """Tests for get_document_highlights()."""

    def test_empty_text(self) -> None:
        result = get_document_highlights("", 0, 0)
        assert result == []

    def test_no_word_at_position(self) -> None:
        result = get_document_highlights("  // comment", 0, 0)
        assert result == []

    def test_single_occurrence(self) -> None:
        text = "let unique_var = 42;"
        result = get_document_highlights(text, 0, 4)
        assert len(result) == 1
        assert result[0].range.start.character == 4
        assert result[0].range.end.character == 14
        assert result[0].kind == DocumentHighlightKind.Text

    def test_multiple_occurrences(self) -> None:
        result = get_document_highlights(SAMPLE, 0, 7)  # "x" in fn add(x:
        assert len(result) == 2  # x in param + x in body
        lines = [h.range.start.line for h in result]
        assert 0 in lines
        assert 1 in lines

    def test_function_name_highlights(self) -> None:
        result = get_document_highlights(SAMPLE, 0, 3)  # "add" in fn add(
        assert len(result) == 2  # declaration + call
        chars = [(h.range.start.line, h.range.start.character) for h in result]
        assert (0, 3) in chars  # fn add
        assert (5, 17) in chars  # add(1, 2)

    def test_keyword_still_highlights(self) -> None:
        """Keywords are valid identifiers for highlight purposes."""
        result = get_document_highlights(SAMPLE, 0, 0)  # "fn"
        # fn appears twice (line 0 and line 4)
        assert len(result) >= 2

    def test_result_variable(self) -> None:
        result = get_document_highlights(SAMPLE, 5, 8)  # "result"
        assert len(result) == 2  # let result = ... + return result
        lines = [h.range.start.line for h in result]
        assert 5 in lines
        assert 6 in lines

    def test_all_highlights_have_text_kind(self) -> None:
        result = get_document_highlights(SAMPLE, 0, 3)  # "add"
        for h in result:
            assert h.kind == DocumentHighlightKind.Text

    def test_no_partial_matches(self) -> None:
        """Ensure 'add' doesn't match 'address' or 'added'."""
        text = "let add = 1;\nlet added = 2;\nlet address = add;"
        result = get_document_highlights(text, 0, 4)  # "add"
        assert len(result) == 2  # line 0 + line 2 only
        for h in result:
            end = h.range.end.character
            start = h.range.start.character
            assert end - start == 3  # exactly "add"

    def test_line_out_of_range(self) -> None:
        result = get_document_highlights("let x = 1;", 99, 0)
        assert result == []

    def test_cursor_at_end_of_word(self) -> None:
        """Cursor just after a word should still highlight it."""
        text = "let foo = 1;"
        # col 7 is right after "foo" (f=4, o=5, o=6, space=7)
        # The function should handle col-1 fallback
        result = get_document_highlights(text, 0, 7)
        # At col 7 (space), fallback checks col-1 (col 6 is 'o') -> "foo"
        assert len(result) == 1
        assert result[0].range.start.character == 4
