"""Robustness tests — Unicode, large files, edge cases across all modules."""

from __future__ import annotations

import time

from lsprotocol.types import Position

from rattle_lsp._utils import word_at_position, word_range_at
from rattle_lsp.completion import get_completion_items
from rattle_lsp.definition import _build_index, get_definition
from rattle_lsp.folding import get_folding_ranges
from rattle_lsp.highlight import get_document_highlights
from rattle_lsp.references import get_references
from rattle_lsp.rename import get_rename_edits, prepare_rename
from rattle_lsp.selection import get_selection_ranges
from rattle_lsp.semantic_tokens import encode_tokens
from rattle_lsp.symbols import get_document_symbols

URI = "file:///test.rt"


# ---------------------------------------------------------------------------
# Unicode robustness
# ---------------------------------------------------------------------------


class TestUnicodeRobustness:
    """Ensure all modules handle Unicode gracefully."""

    UNICODE_SRC = (
        "fn greet(name: str) -> str {\n"
        '    let caf\u00e9 = "coffee";\n'
        "    let \u00fcber = true;\n"
        "    return name;\n"
        "}\n"
    )

    def test_word_at_position_unicode(self):
        result = word_at_position(self.UNICODE_SRC, 1, 8)
        assert result is not None
        assert "caf" in result

    def test_word_range_at_unicode(self):
        result = word_range_at(self.UNICODE_SRC, 1, 8)
        assert result is not None
        word, start, end = result
        assert "caf" in word
        assert end - start == len(word)

    def test_highlight_unicode(self):
        # Should not crash
        result = get_document_highlights(self.UNICODE_SRC, 0, 3)
        assert isinstance(result, list)

    def test_definition_unicode(self):
        result = get_definition(self.UNICODE_SRC, URI, 3, 11)
        # "name" should be found as a parameter
        assert result is None or hasattr(result, "range")

    def test_references_unicode(self):
        result = get_references(self.UNICODE_SRC, URI, 0, 9)  # "name"
        assert isinstance(result, list)
        assert len(result) >= 1

    def test_symbols_unicode(self):
        result = get_document_symbols(self.UNICODE_SRC)
        assert isinstance(result, list)
        assert len(result) >= 1
        assert result[0].name == "greet"

    def test_folding_unicode(self):
        result = get_folding_ranges(self.UNICODE_SRC)
        assert isinstance(result, list)

    def test_semantic_tokens_unicode(self):
        result = encode_tokens(self.UNICODE_SRC)
        assert isinstance(result, list)

    def test_rename_unicode(self):
        result = prepare_rename(self.UNICODE_SRC, 0, 9)  # "name"
        assert result is not None

    def test_rename_edits_unicode(self):
        result = get_rename_edits(self.UNICODE_SRC, URI, 0, 9, "new_name")
        assert result is not None

    def test_selection_range_unicode(self):
        result = get_selection_ranges(self.UNICODE_SRC, [Position(line=0, character=3)])
        assert isinstance(result, list)
        assert len(result) == 1

    def test_build_index_unicode(self):
        index = _build_index(self.UNICODE_SRC)
        assert "greet" in index


# ---------------------------------------------------------------------------
# Large file robustness
# ---------------------------------------------------------------------------


def _make_large_source(n: int = 1000) -> str:
    """Generate a Rattle source with *n* functions."""
    parts = []
    for i in range(n):
        parts.append(f"fn func_{i}(x: i32) -> i32 {{\n    let y = x + {i};\n    return y;\n}}\n")
    return "\n".join(parts)


class TestLargeFileRobustness:
    """Ensure modules perform adequately on large files."""

    SRC = _make_large_source(500)

    def test_symbols_large_file(self):
        result = get_document_symbols(self.SRC)
        assert len(result) >= 500

    def test_definition_large_file(self):
        # Look up func_499 from a usage context
        lines = self.SRC.splitlines()
        # Find the line with "func_499"
        for i, line in enumerate(lines):
            if "fn func_499" in line:
                result = get_definition(self.SRC, URI, i, 3)
                assert result is not None
                break

    def test_references_large_file(self):
        lines = self.SRC.splitlines()
        for i, line in enumerate(lines):
            if "fn func_0(" in line:
                refs = get_references(self.SRC, URI, i, 3)
                assert len(refs) >= 1
                break

    def test_highlight_large_file(self):
        result = get_document_highlights(self.SRC, 0, 3)
        assert isinstance(result, list)

    def test_folding_large_file(self):
        result = get_folding_ranges(self.SRC)
        assert len(result) >= 500

    def test_semantic_tokens_large_file(self):
        result = encode_tokens(self.SRC)
        assert isinstance(result, list)
        assert len(result) > 0

    def test_build_index_large_file(self):
        index = _build_index(self.SRC)
        assert "func_0" in index
        assert "func_499" in index

    def test_rename_large_file(self):
        result = prepare_rename(self.SRC, 0, 3)
        assert result is not None

    def test_selection_ranges_large_file(self):
        result = get_selection_ranges(self.SRC, [Position(line=0, character=3)])
        assert isinstance(result, list)
        assert len(result) == 1

    def test_performance_symbols_under_1s(self):
        """Symbol extraction on 500 functions should complete under 1 second."""
        start = time.monotonic()
        get_document_symbols(self.SRC)
        elapsed = time.monotonic() - start
        assert elapsed < 1.0, f"Took {elapsed:.2f}s"

    def test_performance_tokens_under_2s(self):
        """Semantic tokens on 500 functions should complete under 2 seconds."""
        start = time.monotonic()
        encode_tokens(self.SRC)
        elapsed = time.monotonic() - start
        assert elapsed < 2.0, f"Took {elapsed:.2f}s"


# ---------------------------------------------------------------------------
# Edge cases
# ---------------------------------------------------------------------------


class TestEdgeCases:
    """Miscellaneous edge-case tests."""

    def test_empty_string_all_modules(self):
        """Empty input should never crash any module."""
        assert get_document_symbols("") == []
        assert get_folding_ranges("") == []
        assert encode_tokens("") == []
        assert get_document_highlights("", 0, 0) == []
        assert get_references("", URI, 0, 0) == []
        assert get_definition("", URI, 0, 0) is None
        assert prepare_rename("", 0, 0) is None
        assert get_rename_edits("", URI, 0, 0, "foo") is None
        assert word_at_position("", 0, 0) is None
        assert word_range_at("", 0, 0) is None

    def test_single_newline(self):
        assert get_document_symbols("\n") == []
        assert word_at_position("\n", 0, 0) is None

    def test_very_long_line(self):
        """Line with 10k characters should not crash."""
        long_line = "let x = " + "a" * 10000 + ";"
        result = word_at_position(long_line, 0, 10)
        assert result is not None
        assert len(result) == 10000

    def test_deeply_nested_braces(self):
        """50 levels of nesting should not crash folding."""
        src = "{\n" * 50 + "}\n" * 50
        result = get_folding_ranges(src)
        assert isinstance(result, list)

    def test_no_trailing_newline(self):
        src = "fn foo() {}"
        result = get_document_symbols(src)
        assert isinstance(result, list)

    def test_crlf_line_endings(self):
        src = "fn foo() {\r\n    return 1;\r\n}\r\n"
        result = get_document_symbols(src)
        assert isinstance(result, list)
        assert len(result) >= 1

    def test_tab_indentation(self):
        src = "fn foo() {\n\treturn 1;\n}\n"
        result = word_at_position(src, 1, 1)
        assert result == "return"

    def test_completion_always_returns_items(self):
        """Completion should always return items regardless of context."""
        items = get_completion_items()
        assert len(items) > 0

    def test_selection_range_on_empty(self):
        result = get_selection_ranges("", [Position(line=0, character=0)])
        assert len(result) == 1

    def test_mixed_declarations(self):
        """Multiple declaration types in one file."""
        src = (
            "struct Point { x: i32, y: i32 }\n"
            "fn new_point() -> Point {\n"
            "    let p = Point { x: 0, y: 0 };\n"
            "    return p;\n"
            "}\n"
            "trait Display {\n"
            "    fn show(self) -> str;\n"
            "}\n"
        )
        symbols = get_document_symbols(src)
        names = {s.name for s in symbols}
        assert "Point" in names
        assert "new_point" in names
        assert "Display" in names

    def test_binary_like_content_no_crash(self):
        """Non-text content should not crash modules."""
        binary_like = "\x00\x01\x02\x03 fn main() {}\x00"
        # Should not raise
        result = get_document_symbols(binary_like)
        assert isinstance(result, list)
