"""Tests for the go-to-definition provider."""

from __future__ import annotations

from rattle_lsp._utils import word_at_position
from rattle_lsp.definition import (
    _build_index,
    get_definition,
)

URI = "file:///test.rt"


# ---------------------------------------------------------------------------
# _word_at_position
# ---------------------------------------------------------------------------


class TestWordAtPosition:
    def test_simple_word(self):
        assert word_at_position("let foo = 1;", 0, 4) == "foo"

    def test_start_of_word(self):
        assert word_at_position("let foo = 1;", 0, 4) == "foo"

    def test_end_of_word(self):
        assert word_at_position("let foo = 1;", 0, 6) == "foo"

    def test_not_on_identifier(self):
        assert word_at_position("let foo = 1;", 0, 8) is None

    def test_line_out_of_range(self):
        assert word_at_position("hello", 5, 0) is None

    def test_col_at_end_of_word(self):
        # Cursor just past word end — should still find word (col-1 fallback)
        result = word_at_position("foo bar", 0, 3)
        # col=3 is space, but col-1=2 is 'o'
        assert result == "foo"


# ---------------------------------------------------------------------------
# _build_index
# ---------------------------------------------------------------------------


class TestBuildIndex:
    def test_function_indexed(self):
        src = "fn main() {}"
        index = _build_index(src)
        assert "main" in index
        assert index["main"] == [(0, 3)]

    def test_struct_indexed(self):
        src = "struct Point {}"
        index = _build_index(src)
        assert "Point" in index

    def test_let_binding_indexed(self):
        src = "let x = 42;"
        index = _build_index(src)
        assert "x" in index

    def test_let_mut_indexed(self):
        src = "let mut y = 10;"
        index = _build_index(src)
        assert "y" in index

    def test_multiple_declarations(self):
        src = "fn foo() {}\nfn bar() {}"
        index = _build_index(src)
        assert "foo" in index
        assert "bar" in index


# ---------------------------------------------------------------------------
# get_definition
# ---------------------------------------------------------------------------


class TestGetDefinition:
    def test_find_function_definition(self):
        src = "fn foo() {}\nfoo()"
        result = get_definition(src, URI, 1, 0)
        assert result is not None
        assert result.range.start.line == 0

    def test_find_let_definition(self):
        src = "let x = 42;\nlet y = x;"
        result = get_definition(src, URI, 1, 8)
        assert result is not None
        assert result.range.start.line == 0

    def test_returns_none_for_unknown(self):
        src = "let x = 42;"
        result = get_definition(src, URI, 0, 10)
        assert result is None

    def test_definition_uri_matches(self):
        src = "fn foo() {}\nfoo()"
        result = get_definition(src, URI, 1, 0)
        assert result is not None
        assert result.uri == URI

    def test_definition_range_covers_name(self):
        src = "fn hello() {}\nhello()"
        result = get_definition(src, URI, 1, 0)
        assert result is not None
        assert result.range.start.character == 3  # after "fn "
        assert result.range.end.character == 8  # 3 + len("hello")

    def test_cursor_on_definition_itself(self):
        # When cursor is on the definition, should still return a location
        src = "fn main() {}"
        result = get_definition(src, URI, 0, 3)
        assert result is not None

    def test_empty_source(self):
        result = get_definition("", URI, 0, 0)
        assert result is None
