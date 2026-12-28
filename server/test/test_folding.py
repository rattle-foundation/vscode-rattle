"""Tests for the folding range provider."""

from __future__ import annotations

from lsprotocol.types import FoldingRangeKind

from rattle_lsp.folding import get_folding_ranges

# ---------------------------------------------------------------------------
# Brace blocks
# ---------------------------------------------------------------------------


class TestBraceBlocks:
    def test_empty_input(self):
        assert get_folding_ranges("") == []

    def test_single_function_block(self):
        src = "fn main() {\n    return 0;\n}"
        ranges = get_folding_ranges(src)
        region = [r for r in ranges if r.kind == FoldingRangeKind.Region]
        assert len(region) == 1
        assert region[0].start_line == 0
        assert region[0].end_line == 2

    def test_nested_blocks(self):
        src = "fn main() {\n    if true {\n        x\n    }\n}"
        ranges = get_folding_ranges(src)
        region = [r for r in ranges if r.kind == FoldingRangeKind.Region]
        assert len(region) == 2

    def test_single_line_braces_no_fold(self):
        src = "fn f() {}"
        ranges = get_folding_ranges(src)
        region = [r for r in ranges if r.kind == FoldingRangeKind.Region]
        assert len(region) == 0


# ---------------------------------------------------------------------------
# Comment blocks
# ---------------------------------------------------------------------------


class TestCommentBlocks:
    def test_consecutive_comments(self):
        src = "// line 1\n// line 2\n// line 3\nfn main() {}"
        ranges = get_folding_ranges(src)
        comment = [r for r in ranges if r.kind == FoldingRangeKind.Comment]
        assert len(comment) == 1
        assert comment[0].start_line == 0
        assert comment[0].end_line == 2

    def test_single_comment_no_fold(self):
        src = "// just one line\nfn main() {}"
        ranges = get_folding_ranges(src)
        comment = [r for r in ranges if r.kind == FoldingRangeKind.Comment]
        assert len(comment) == 0

    def test_trailing_comment_block(self):
        src = "fn main() {}\n// a\n// b\n// c"
        ranges = get_folding_ranges(src)
        comment = [r for r in ranges if r.kind == FoldingRangeKind.Comment]
        assert len(comment) == 1
        assert comment[0].end_line == 3

    def test_two_comment_blocks(self):
        src = "// a\n// b\nfn f() {}\n// c\n// d"
        ranges = get_folding_ranges(src)
        comment = [r for r in ranges if r.kind == FoldingRangeKind.Comment]
        assert len(comment) == 2


# ---------------------------------------------------------------------------
# Import groups
# ---------------------------------------------------------------------------


class TestImportGroups:
    def test_consecutive_imports(self):
        src = "use std::io;\nuse std::fmt;\nuse std::vec;\nfn main() {}"
        ranges = get_folding_ranges(src)
        imports = [r for r in ranges if r.kind == FoldingRangeKind.Imports]
        assert len(imports) == 1
        assert imports[0].start_line == 0
        assert imports[0].end_line == 2

    def test_single_import_no_fold(self):
        src = "use std::io;\nfn main() {}"
        ranges = get_folding_ranges(src)
        imports = [r for r in ranges if r.kind == FoldingRangeKind.Imports]
        assert len(imports) == 0

    def test_trailing_import_group(self):
        src = "fn main() {}\nuse a;\nuse b;"
        ranges = get_folding_ranges(src)
        imports = [r for r in ranges if r.kind == FoldingRangeKind.Imports]
        assert len(imports) == 1


# ---------------------------------------------------------------------------
# Mixed content
# ---------------------------------------------------------------------------


class TestMixed:
    def test_all_three_kinds(self):
        src = "// header\n// comment\nuse std::io;\nuse std::fmt;\nfn main() {\n    return 0;\n}"
        ranges = get_folding_ranges(src)
        kinds = {r.kind for r in ranges}
        assert FoldingRangeKind.Comment in kinds
        assert FoldingRangeKind.Imports in kinds
        assert FoldingRangeKind.Region in kinds
