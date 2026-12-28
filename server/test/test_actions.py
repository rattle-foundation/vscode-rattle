"""Tests for the code actions provider."""

from __future__ import annotations

from lsprotocol.types import (
    CodeActionKind,
    Diagnostic,
    DiagnosticSeverity,
    Position,
    Range,
)

from rattle_lsp.actions import get_code_actions


def _diag(msg: str, line: int = 0) -> Diagnostic:
    """Create a simple diagnostic at the given line."""
    return Diagnostic(
        range=Range(
            start=Position(line=line, character=0),
            end=Position(line=line, character=10),
        ),
        message=msg,
        severity=DiagnosticSeverity.Error,
    )


URI = "file:///test.rt"


# ---------------------------------------------------------------------------
# Diagnostic-driven: requires clause
# ---------------------------------------------------------------------------


class TestRequiresAction:
    def test_add_requires_on_precondition_error(self):
        src = "fn foo(x: i32) {\n    return x;\n}"
        diag = _diag("precondition not satisfied", line=1)
        actions = get_code_actions(
            src,
            URI,
            Range(
                start=Position(line=1, character=0),
                end=Position(line=1, character=0),
            ),
            [diag],
        )
        titles = [a.title for a in actions]
        assert "Add requires clause" in titles

    def test_no_requires_when_already_present(self):
        src = "fn foo(x: i32)\n    requires true\n{\n    return x;\n}"
        diag = _diag("precondition not satisfied", line=3)
        actions = get_code_actions(
            src,
            URI,
            Range(
                start=Position(line=3, character=0),
                end=Position(line=3, character=0),
            ),
            [diag],
        )
        titles = [a.title for a in actions]
        assert "Add requires clause" not in titles

    def test_requires_action_is_quickfix(self):
        src = "fn foo(x: i32) {\n    return x;\n}"
        diag = _diag("requires clause missing", line=1)
        actions = get_code_actions(
            src,
            URI,
            Range(
                start=Position(line=1, character=0),
                end=Position(line=1, character=0),
            ),
            [diag],
        )
        req_actions = [a for a in actions if a.title == "Add requires clause"]
        assert len(req_actions) == 1
        assert req_actions[0].kind == CodeActionKind.QuickFix


# ---------------------------------------------------------------------------
# Diagnostic-driven: make mutable
# ---------------------------------------------------------------------------


class TestMutableAction:
    def test_add_mut_on_immutable_error(self):
        src = "let x = 10;"
        diag = _diag("immutable variable", line=0)
        actions = get_code_actions(
            src,
            URI,
            Range(
                start=Position(line=0, character=0),
                end=Position(line=0, character=0),
            ),
            [diag],
        )
        titles = [a.title for a in actions]
        assert "Make variable mutable" in titles

    def test_no_mut_when_already_mutable(self):
        src = "let mut x = 10;"
        diag = _diag("immutable variable", line=0)
        actions = get_code_actions(
            src,
            URI,
            Range(
                start=Position(line=0, character=0),
                end=Position(line=0, character=0),
            ),
            [diag],
        )
        titles = [a.title for a in actions]
        assert "Make variable mutable" not in titles

    def test_cannot_assign_triggers_mut(self):
        src = "let x = 10;"
        diag = _diag("cannot assign to x", line=0)
        actions = get_code_actions(
            src,
            URI,
            Range(
                start=Position(line=0, character=0),
                end=Position(line=0, character=0),
            ),
            [diag],
        )
        titles = [a.title for a in actions]
        assert "Make variable mutable" in titles


# ---------------------------------------------------------------------------
# Context-driven: ensures clause
# ---------------------------------------------------------------------------


class TestEnsuresAction:
    def test_add_ensures_on_function(self):
        src = "fn foo(x: i32) {\n    return x;\n}"
        actions = get_code_actions(
            src,
            URI,
            Range(
                start=Position(line=0, character=0),
                end=Position(line=0, character=0),
            ),
            [],
        )
        titles = [a.title for a in actions]
        assert "Add ensures clause" in titles

    def test_no_ensures_when_already_present(self):
        src = "fn foo(x: i32)\n    ensures result >= 0\n{\n    return x;\n}"
        actions = get_code_actions(
            src,
            URI,
            Range(
                start=Position(line=0, character=0),
                end=Position(line=0, character=0),
            ),
            [],
        )
        titles = [a.title for a in actions]
        assert "Add ensures clause" not in titles


# ---------------------------------------------------------------------------
# Context-driven: type annotation
# ---------------------------------------------------------------------------


class TestTypeAnnotationAction:
    def test_add_type_to_let(self):
        src = "let x = 42;"
        actions = get_code_actions(
            src,
            URI,
            Range(
                start=Position(line=0, character=0),
                end=Position(line=0, character=0),
            ),
            [],
        )
        titles = [a.title for a in actions]
        assert any("type annotation" in t.lower() for t in titles)

    def test_no_type_action_when_annotated(self):
        src = "let x: i32 = 42;"
        actions = get_code_actions(
            src,
            URI,
            Range(
                start=Position(line=0, character=0),
                end=Position(line=0, character=0),
            ),
            [],
        )
        titles = [a.title for a in actions]
        assert not any("type annotation" in t.lower() for t in titles)


# ---------------------------------------------------------------------------
# No diagnostics, no matching line
# ---------------------------------------------------------------------------


class TestNoActions:
    def test_empty_source(self):
        actions = get_code_actions(
            "",
            URI,
            Range(
                start=Position(line=0, character=0),
                end=Position(line=0, character=0),
            ),
            [],
        )
        assert actions == []

    def test_unrelated_diagnostic(self):
        src = "fn foo() {\n}"
        diag = _diag("some other error", line=0)
        actions = get_code_actions(
            src,
            URI,
            Range(
                start=Position(line=0, character=0),
                end=Position(line=0, character=0),
            ),
            [diag],
        )
        # Should still have context-driven actions but no diagnostic-driven
        diag_actions = [a for a in actions if a.diagnostics]
        assert len(diag_actions) == 0
