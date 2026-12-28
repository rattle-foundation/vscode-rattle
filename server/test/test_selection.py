"""Tests for the selection range provider."""

from __future__ import annotations

from lsprotocol.types import Position

from rattle_lsp.selection import (
    _find_enclosing_block,
    _find_enclosing_declaration,
    _full_document_range,
    _line_range,
    _word_range_at,
    get_selection_ranges,
)

SAMPLE = """\
fn add(x: i32, y: i32) -> i32 {
    return x + y;
}

pub fn main() {
    let result = add(1, 2);
    if result > 0 {
        return result;
    }
}
"""


class TestWordRangeAt:
    """Tests for _word_range_at()."""

    def test_word_in_middle(self) -> None:
        lines = ["let foo = 42;"]
        rng = _word_range_at(lines, 0, 5)
        assert rng is not None
        assert rng.start.character == 4
        assert rng.end.character == 7

    def test_word_at_start(self) -> None:
        lines = ["hello world"]
        rng = _word_range_at(lines, 0, 0)
        assert rng is not None
        assert rng.start.character == 0
        assert rng.end.character == 5

    def test_no_word_on_space(self) -> None:
        lines = ["a   b"]
        rng = _word_range_at(lines, 0, 2)
        assert rng is None

    def test_word_with_underscore(self) -> None:
        lines = ["my_var_name = 1;"]
        rng = _word_range_at(lines, 0, 3)
        assert rng is not None
        assert rng.start.character == 0
        assert rng.end.character == 11

    def test_line_out_of_range(self) -> None:
        lines = ["hello"]
        rng = _word_range_at(lines, 5, 0)
        assert rng is None

    def test_cursor_at_end_of_word(self) -> None:
        """Cursor just past the last character should fallback."""
        lines = ["foo bar"]
        rng = _word_range_at(lines, 0, 3)
        # col 3 is space; fallback to col 2 -> 'o' in 'foo'
        assert rng is not None
        assert rng.start.character == 0
        assert rng.end.character == 3


class TestLineRange:
    """Tests for _line_range()."""

    def test_normal_line(self) -> None:
        lines = ["hello", "world"]
        rng = _line_range(lines, 0)
        assert rng.start == Position(line=0, character=0)
        assert rng.end == Position(line=0, character=5)

    def test_empty_line(self) -> None:
        lines = ["hello", "", "world"]
        rng = _line_range(lines, 1)
        assert rng.start.character == 0
        assert rng.end.character == 0


class TestFindEnclosingBlock:
    """Tests for _find_enclosing_block()."""

    def test_simple_block(self) -> None:
        lines = SAMPLE.splitlines()
        # Line 1 (return x + y;) is inside the fn add block
        rng = _find_enclosing_block(lines, 1)
        assert rng is not None
        assert rng.start.line == 0  # opening { on line 0
        assert rng.end.line == 2  # closing } on line 2

    def test_nested_block(self) -> None:
        lines = SAMPLE.splitlines()
        # Line 7 (return result;) is inside the if block
        rng = _find_enclosing_block(lines, 7)
        assert rng is not None
        assert rng.start.line == 6  # if result > 0 {
        assert rng.end.line == 8  # }

    def test_no_enclosing_block(self) -> None:
        lines = ["let x = 1;", "let y = 2;"]
        rng = _find_enclosing_block(lines, 0)
        assert rng is None

    def test_blank_line_between_blocks(self) -> None:
        lines = SAMPLE.splitlines()
        # Line 3 is blank, between the two functions
        rng = _find_enclosing_block(lines, 3)
        assert rng is None


class TestFindEnclosingDeclaration:
    """Tests for _find_enclosing_declaration()."""

    def test_fn_declaration(self) -> None:
        lines = SAMPLE.splitlines()
        rng = _find_enclosing_declaration(lines, 1)
        assert rng is not None
        assert rng.start.line == 0  # fn add(
        assert rng.end.line == 2  # }

    def test_pub_fn_declaration(self) -> None:
        lines = SAMPLE.splitlines()
        rng = _find_enclosing_declaration(lines, 5)
        assert rng is not None
        assert rng.start.line == 4  # pub fn main()
        assert rng.end.line == 9  # }

    def test_struct_declaration(self) -> None:
        lines = ["struct Point {", "    x: i32,", "    y: i32,", "}"]
        rng = _find_enclosing_declaration(lines, 1)
        assert rng is not None
        assert rng.start.line == 0
        assert rng.end.line == 3

    def test_no_declaration(self) -> None:
        lines = ["let x = 1;"]
        rng = _find_enclosing_declaration(lines, 0)
        assert rng is None


class TestFullDocumentRange:
    """Tests for _full_document_range()."""

    def test_normal_document(self) -> None:
        lines = ["hello", "world"]
        rng = _full_document_range(lines)
        assert rng.start == Position(line=0, character=0)
        assert rng.end == Position(line=1, character=5)

    def test_single_line(self) -> None:
        lines = ["hello"]
        rng = _full_document_range(lines)
        assert rng.start == Position(line=0, character=0)
        assert rng.end == Position(line=0, character=5)

    def test_empty_document(self) -> None:
        lines: list[str] = []
        rng = _full_document_range(lines)
        assert rng.start == Position(line=0, character=0)
        assert rng.end == Position(line=0, character=0)


class TestGetSelectionRanges:
    """Tests for get_selection_ranges() integration."""

    def test_single_position(self) -> None:
        positions = [Position(line=1, character=11)]
        results = get_selection_ranges(SAMPLE, positions)
        assert len(results) == 1
        # The innermost level should be a word or line
        sel = results[0]
        assert sel.range is not None

    def test_multiple_positions(self) -> None:
        positions = [
            Position(line=0, character=3),
            Position(line=5, character=8),
        ]
        results = get_selection_ranges(SAMPLE, positions)
        assert len(results) == 2

    def test_hierarchy_depth(self) -> None:
        """Selection range should have at least word -> line -> doc."""
        positions = [Position(line=1, character=11)]  # on "x"
        results = get_selection_ranges(SAMPLE, positions)
        sel = results[0]
        # Count the depth of the parent chain
        depth = 0
        node = sel
        while node is not None:
            depth += 1
            node = node.parent
        # At minimum: word + line + block + declaration + document = 5
        assert depth >= 3  # at least word + line + doc

    def test_innermost_is_word(self) -> None:
        positions = [Position(line=1, character=11)]  # on "x"
        results = get_selection_ranges(SAMPLE, positions)
        sel = results[0]
        # The innermost range should cover just "x"
        assert sel.range.start.line == 1
        assert sel.range.end.line == 1
        end_char = sel.range.end.character
        start_char = sel.range.start.character
        assert end_char - start_char == 1  # single char "x"

    def test_outermost_is_document(self) -> None:
        positions = [Position(line=1, character=11)]
        results = get_selection_ranges(SAMPLE, positions)
        sel = results[0]
        # Walk to outermost
        while sel.parent is not None:
            sel = sel.parent
        assert sel.range.start == Position(line=0, character=0)

    def test_empty_text(self) -> None:
        positions = [Position(line=0, character=0)]
        results = get_selection_ranges("", positions)
        assert len(results) == 1
        # Should at least return a document range
        assert results[0].range is not None

    def test_position_on_blank_line(self) -> None:
        positions = [Position(line=3, character=0)]  # blank line
        results = get_selection_ranges(SAMPLE, positions)
        assert len(results) == 1
        # Should still return at least the document range
        sel = results[0]
        assert sel.range is not None
