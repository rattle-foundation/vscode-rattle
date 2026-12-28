"""Tests for the inlay hints provider."""

from __future__ import annotations

from lsprotocol.types import InlayHintKind, Position, Range

from rattle_lsp.inlay_hints import get_inlay_hints


def _full_range(text: str) -> Range:
    """Create a Range covering all of *text*."""
    lines = text.splitlines()
    return Range(
        start=Position(line=0, character=0),
        end=Position(line=max(0, len(lines) - 1), character=len(lines[-1]) if lines else 0),
    )


# ---------------------------------------------------------------------------
# Type hints
# ---------------------------------------------------------------------------


class TestTypeHints:
    def test_integer_literal(self):
        src = "let x = 42;"
        hints = get_inlay_hints(src, _full_range(src))
        type_hints = [h for h in hints if h.kind == InlayHintKind.Type]
        assert len(type_hints) == 1
        assert ": i32" in type_hints[0].label

    def test_float_literal(self):
        src = "let x = 3.14;"
        hints = get_inlay_hints(src, _full_range(src))
        type_hints = [h for h in hints if h.kind == InlayHintKind.Type]
        assert len(type_hints) == 1
        assert ": f64" in type_hints[0].label

    def test_string_literal(self):
        src = 'let x = "hello";'
        hints = get_inlay_hints(src, _full_range(src))
        type_hints = [h for h in hints if h.kind == InlayHintKind.Type]
        assert len(type_hints) == 1
        assert ": str" in type_hints[0].label

    def test_bool_literal_true(self):
        src = "let x = true;"
        hints = get_inlay_hints(src, _full_range(src))
        type_hints = [h for h in hints if h.kind == InlayHintKind.Type]
        assert len(type_hints) == 1
        assert ": bool" in type_hints[0].label

    def test_bool_literal_false(self):
        src = "let x = false;"
        hints = get_inlay_hints(src, _full_range(src))
        type_hints = [h for h in hints if h.kind == InlayHintKind.Type]
        assert len(type_hints) == 1
        assert ": bool" in type_hints[0].label

    def test_no_hint_when_type_annotated(self):
        src = "let x: i32 = 42;"
        hints = get_inlay_hints(src, _full_range(src))
        type_hints = [h for h in hints if h.kind == InlayHintKind.Type]
        assert len(type_hints) == 0

    def test_no_hint_for_complex_expr(self):
        src = "let x = foo();"
        hints = get_inlay_hints(src, _full_range(src))
        type_hints = [h for h in hints if h.kind == InlayHintKind.Type]
        assert len(type_hints) == 0

    def test_mut_binding(self):
        src = "let mut x = 42;"
        hints = get_inlay_hints(src, _full_range(src))
        type_hints = [h for h in hints if h.kind == InlayHintKind.Type]
        assert len(type_hints) == 1


# ---------------------------------------------------------------------------
# Parameter name hints
# ---------------------------------------------------------------------------


class TestParameterHints:
    def test_function_call_params(self):
        src = "fn add(x: i32, y: i32) -> i32 {}\nadd(1, 2)"
        hints = get_inlay_hints(src, _full_range(src))
        param_hints = [h for h in hints if h.kind == InlayHintKind.Parameter]
        # The fn definition line also matches the call pattern for add(
        # so we get hints on both lines (line 0 and line 1)
        call_hints = [h for h in param_hints if h.position.line == 1]
        assert len(call_hints) == 2
        labels = [h.label for h in call_hints]
        assert "x:" in labels
        assert "y:" in labels

    def test_no_params_no_hints(self):
        src = "fn main() {}\nmain()"
        hints = get_inlay_hints(src, _full_range(src))
        param_hints = [h for h in hints if h.kind == InlayHintKind.Parameter]
        assert len(param_hints) == 0

    def test_keyword_call_no_hints(self):
        src = "if(true) {}"
        hints = get_inlay_hints(src, _full_range(src))
        param_hints = [h for h in hints if h.kind == InlayHintKind.Parameter]
        assert len(param_hints) == 0


# ---------------------------------------------------------------------------
# Empty / edge cases
# ---------------------------------------------------------------------------


class TestEdgeCases:
    def test_empty_input(self):
        hints = get_inlay_hints(
            "",
            Range(
                start=Position(line=0, character=0),
                end=Position(line=0, character=0),
            ),
        )
        assert hints == []

    def test_range_subset(self):
        src = "let a = 1;\nlet b = 2;\nlet c = 3;"
        # Only request range for line 1
        hints = get_inlay_hints(
            src,
            Range(
                start=Position(line=1, character=0),
                end=Position(line=1, character=10),
            ),
        )
        type_hints = [h for h in hints if h.kind == InlayHintKind.Type]
        assert len(type_hints) == 1
        assert type_hints[0].position.line == 1
