"""Tests for the find references provider."""

from __future__ import annotations

from rattle_lsp.references import get_references

URI = "file:///test.rt"


# ---------------------------------------------------------------------------
# Basic reference finding
# ---------------------------------------------------------------------------


class TestGetReferences:
    def test_empty_source(self):
        assert get_references("", URI, 0, 0) == []

    def test_single_occurrence(self):
        src = "let x = 42;"
        refs = get_references(src, URI, 0, 4)
        assert len(refs) == 1
        assert refs[0].range.start.line == 0

    def test_multiple_occurrences(self):
        src = "let x = 1;\nlet y = x;\nlet z = x;"
        refs = get_references(src, URI, 0, 4)
        assert len(refs) == 3

    def test_function_references(self):
        src = "fn foo() {}\nfoo()\nfoo()"
        refs = get_references(src, URI, 0, 3)
        assert len(refs) == 3

    def test_no_references_for_unknown(self):
        src = "let x = 42;"
        refs = get_references(src, URI, 0, 8)
        assert len(refs) == 0

    def test_all_locations_have_correct_uri(self):
        src = "let x = 1;\nlet y = x;"
        refs = get_references(src, URI, 0, 4)
        for ref in refs:
            assert ref.uri == URI

    def test_reference_range_length(self):
        src = "let hello = 1;\nlet y = hello;"
        refs = get_references(src, URI, 0, 4)
        for ref in refs:
            start = ref.range.start.character
            end = ref.range.end.character
            assert end - start == 5  # len("hello")

    def test_line_out_of_range(self):
        src = "let x = 1;"
        refs = get_references(src, URI, 10, 0)
        assert refs == []

    def test_does_not_match_substrings(self):
        src = "let foo = 1;\nlet foobar = 2;"
        refs = get_references(src, URI, 0, 4)
        # Should match "foo" in "foo" but not in "foobar" because \b word boundary
        names = []
        lines = src.splitlines()
        for ref in refs:
            line = lines[ref.range.start.line]
            names.append(line[ref.range.start.character : ref.range.end.character])
        assert all(n == "foo" for n in names)


# ---------------------------------------------------------------------------
# include_declaration filtering
# ---------------------------------------------------------------------------


class TestIncludeDeclaration:
    """Tests for the include_declaration parameter."""

    def test_include_declaration_true_returns_all(self):
        src = "fn foo() {}\nfoo()"
        refs = get_references(src, URI, 1, 0, include_declaration=True)
        assert len(refs) == 2  # declaration + usage

    def test_include_declaration_false_excludes_fn_decl(self):
        src = "fn foo() {}\nfoo()"
        refs = get_references(src, URI, 1, 0, include_declaration=False)
        # Only the usage on line 1, not the declaration on line 0
        assert len(refs) == 1
        assert refs[0].range.start.line == 1

    def test_include_declaration_false_excludes_let_decl(self):
        src = "let x = 1;\nlet y = x;"
        refs = get_references(src, URI, 1, 8, include_declaration=False)
        # Only the usage on line 1, not the let binding on line 0
        assert len(refs) == 1
        assert refs[0].range.start.line == 1

    def test_include_declaration_false_excludes_struct_decl(self):
        src = "struct Point {}\nlet p: Point;"
        refs = get_references(src, URI, 1, 7, include_declaration=False)
        # Only the usage on line 1, not the struct decl on line 0
        assert len(refs) == 1
        assert refs[0].range.start.line == 1

    def test_include_declaration_default_is_true(self):
        src = "fn foo() {}\nfoo()"
        refs_default = get_references(src, URI, 1, 0)
        refs_true = get_references(src, URI, 1, 0, include_declaration=True)
        assert len(refs_default) == len(refs_true)

    def test_include_declaration_false_multiple_usages(self):
        src = "let x = 1;\nlet y = x;\nlet z = x;"
        refs = get_references(src, URI, 1, 8, include_declaration=False)
        # 2 usages (lines 1 and 2), excluding declaration (line 0)
        assert len(refs) == 2
        lines = {r.range.start.line for r in refs}
        assert 0 not in lines
        assert lines == {1, 2}

    def test_include_declaration_false_no_usages(self):
        """Variable declared but never used — no refs when excluding decl."""
        src = "let x = 1;"
        refs = get_references(src, URI, 0, 4, include_declaration=False)
        assert len(refs) == 0
