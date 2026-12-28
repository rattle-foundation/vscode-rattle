"""Tests for the signature help provider."""

from __future__ import annotations

from rattle_lsp.signature import (
    _find_active_call,
    _parse_signatures,
    get_signature_help,
)

# ---------------------------------------------------------------------------
# _parse_signatures
# ---------------------------------------------------------------------------


class TestParseSignatures:
    def test_simple_function(self):
        src = "fn add(x: i32, y: i32) -> i32 {}"
        sigs = _parse_signatures(src)
        assert "add" in sigs
        assert sigs["add"].parameters is not None
        assert len(sigs["add"].parameters) == 2

    def test_no_params(self):
        src = "fn main() -> void {}"
        sigs = _parse_signatures(src)
        assert "main" in sigs
        assert sigs["main"].parameters is None

    def test_pub_function(self):
        src = "pub fn create(name: str) -> bool {}"
        sigs = _parse_signatures(src)
        assert "create" in sigs

    def test_no_return_type(self):
        src = "fn print(msg: str) {}"
        sigs = _parse_signatures(src)
        assert "print" in sigs
        # Default return is "void"
        assert "void" in sigs["print"].label

    def test_multiple_functions(self):
        src = "fn foo(a: i32) {}\nfn bar(b: str) {}"
        sigs = _parse_signatures(src)
        assert "foo" in sigs
        assert "bar" in sigs

    def test_label_format(self):
        src = "fn add(x: i32, y: i32) -> i32 {}"
        sigs = _parse_signatures(src)
        assert sigs["add"].label == "fn add(x: i32, y: i32) -> i32"


# ---------------------------------------------------------------------------
# _find_active_call
# ---------------------------------------------------------------------------


class TestFindActiveCall:
    def test_cursor_not_in_call(self):
        src = "let x = 42;"
        name, _idx = _find_active_call(src, 0, 5)
        assert name is None

    def test_cursor_in_first_arg(self):
        src = "add(x, y)"
        name, idx = _find_active_call(src, 0, 4)
        assert name == "add"
        assert idx == 0

    def test_cursor_in_second_arg(self):
        src = "add(x, y)"
        name, idx = _find_active_call(src, 0, 7)
        assert name == "add"
        assert idx == 1

    def test_nested_parens(self):
        src = "foo(bar(1), 2)"
        name, idx = _find_active_call(src, 0, 12)
        assert name == "foo"
        assert idx == 1

    def test_empty_parens(self):
        src = "main()"
        name, idx = _find_active_call(src, 0, 5)
        assert name == "main"
        assert idx == 0

    def test_line_out_of_range(self):
        src = "fn main() {}"
        name, _idx = _find_active_call(src, 10, 0)
        assert name is None


# ---------------------------------------------------------------------------
# get_signature_help (integration)
# ---------------------------------------------------------------------------


class TestGetSignatureHelp:
    def test_returns_none_outside_call(self):
        src = "fn add(x: i32, y: i32) -> i32 {}\nlet z = 10;"
        result = get_signature_help(src, 1, 5)
        assert result is None

    def test_returns_help_inside_call(self):
        src = "fn add(x: i32, y: i32) -> i32 {}\nadd(1, 2)"
        result = get_signature_help(src, 1, 4)
        assert result is not None
        assert len(result.signatures) == 1
        assert result.active_signature == 0

    def test_active_parameter_first(self):
        src = "fn add(x: i32, y: i32) -> i32 {}\nadd(1, 2)"
        result = get_signature_help(src, 1, 4)
        assert result is not None
        assert result.active_parameter == 0

    def test_active_parameter_second(self):
        src = "fn add(x: i32, y: i32) -> i32 {}\nadd(1, 2)"
        result = get_signature_help(src, 1, 7)
        assert result is not None
        assert result.active_parameter == 1

    def test_unknown_function_returns_none(self):
        src = "fn add(x: i32) {}\nunknown(1)"
        result = get_signature_help(src, 1, 8)
        assert result is None
