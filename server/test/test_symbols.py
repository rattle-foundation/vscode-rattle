"""Tests for the document symbol provider."""

from __future__ import annotations

from lsprotocol.types import SymbolKind

from rattle_lsp.symbols import _find_block_end, get_document_symbols

# ---------------------------------------------------------------------------
# Basic symbols
# ---------------------------------------------------------------------------


class TestBasicSymbols:
    def test_empty_input(self):
        assert get_document_symbols("") == []

    def test_single_function(self):
        src = "fn main() {\n    return 0;\n}"
        symbols = get_document_symbols(src)
        assert len(symbols) == 1
        assert symbols[0].name == "main"
        assert symbols[0].kind == SymbolKind.Function

    def test_pub_function(self):
        src = "pub fn add(x: i32, y: i32) -> i32 {\n    return x + y;\n}"
        symbols = get_document_symbols(src)
        assert len(symbols) == 1
        assert symbols[0].name == "add"
        assert symbols[0].kind == SymbolKind.Function

    def test_struct(self):
        src = "struct Point {\n    x: i32,\n    y: i32,\n}"
        symbols = get_document_symbols(src)
        assert len(symbols) == 1
        assert symbols[0].name == "Point"
        assert symbols[0].kind == SymbolKind.Struct

    def test_trait(self):
        src = "trait Display {\n    fn show();\n}"
        symbols = get_document_symbols(src)
        assert len(symbols) == 1
        assert symbols[0].name == "Display"
        assert symbols[0].kind == SymbolKind.Interface

    def test_enum(self):
        src = "enum Color {\n    Red,\n    Blue,\n}"
        symbols = get_document_symbols(src)
        assert len(symbols) == 1
        assert symbols[0].name == "Color"
        assert symbols[0].kind == SymbolKind.Enum

    def test_const(self):
        src = "const MAX = 100;"
        symbols = get_document_symbols(src)
        assert len(symbols) == 1
        assert symbols[0].name == "MAX"
        assert symbols[0].kind == SymbolKind.Constant

    def test_type_alias(self):
        src = "type Id = u64;"
        symbols = get_document_symbols(src)
        assert len(symbols) == 1
        assert symbols[0].name == "Id"
        assert symbols[0].kind == SymbolKind.TypeParameter

    def test_mod(self):
        src = "mod utils {\n    fn helper() {}\n}"
        symbols = get_document_symbols(src)
        assert len(symbols) == 1
        assert symbols[0].name == "utils"
        assert symbols[0].kind == SymbolKind.Module


# ---------------------------------------------------------------------------
# Multiple symbols
# ---------------------------------------------------------------------------


class TestMultipleSymbols:
    def test_two_functions(self):
        src = "fn foo() {\n}\nfn bar() {\n}"
        symbols = get_document_symbols(src)
        assert len(symbols) == 2
        assert symbols[0].name == "foo"
        assert symbols[1].name == "bar"

    def test_mixed_declarations(self):
        src = "struct Foo {\n}\nfn bar() {\n}\nconst X = 1;"
        symbols = get_document_symbols(src)
        assert len(symbols) == 3
        names = [s.name for s in symbols]
        assert "Foo" in names
        assert "bar" in names
        assert "X" in names


# ---------------------------------------------------------------------------
# Nested symbols (children)
# ---------------------------------------------------------------------------


class TestNestedSymbols:
    def test_impl_with_methods(self):
        src = "impl Point {\n    fn new() {\n    }\n    fn distance() {\n    }\n}"
        symbols = get_document_symbols(src)
        assert len(symbols) == 1
        assert symbols[0].name == "Point"
        assert symbols[0].children is not None
        assert len(symbols[0].children) == 2
        assert symbols[0].children[0].name == "new"
        assert symbols[0].children[1].name == "distance"

    def test_trait_with_methods(self):
        src = "trait Drawable {\n    fn draw() {\n    }\n}"
        symbols = get_document_symbols(src)
        assert len(symbols) == 1
        assert symbols[0].children is not None
        assert len(symbols[0].children) == 1
        assert symbols[0].children[0].name == "draw"

    def test_no_children_for_function(self):
        src = "fn main() {\n    return 0;\n}"
        symbols = get_document_symbols(src)
        assert symbols[0].children is None


# ---------------------------------------------------------------------------
# Range computation
# ---------------------------------------------------------------------------


class TestRanges:
    def test_selection_range_covers_name(self):
        src = "fn hello() {\n}"
        symbols = get_document_symbols(src)
        sel = symbols[0].selection_range
        assert sel.start.line == 0
        assert sel.start.character == 3  # "fn " -> name starts at 3
        assert sel.end.character == 8  # "hello" = 5 chars

    def test_symbol_range_covers_block(self):
        src = "fn main() {\n    return 0;\n}"
        symbols = get_document_symbols(src)
        rng = symbols[0].range
        assert rng.start.line == 0
        assert rng.end.line == 2  # closing brace on line 2


# ---------------------------------------------------------------------------
# _find_block_end helper
# ---------------------------------------------------------------------------


class TestFindBlockEnd:
    def test_simple_block(self):
        lines = ["fn main() {", "    x", "}"]
        assert _find_block_end(lines, 0) == 2

    def test_nested_blocks(self):
        lines = ["fn main() {", "    if true {", "    }", "}"]
        assert _find_block_end(lines, 0) == 3

    def test_no_brace_returns_last_line(self):
        lines = ["fn main()", "    x"]
        assert _find_block_end(lines, 0) == 1
