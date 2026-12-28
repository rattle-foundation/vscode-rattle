"""Code action provider — quick-fixes for common Rattle patterns."""

from __future__ import annotations

import re

from lsprotocol.types import (
    CodeAction,
    CodeActionKind,
    Diagnostic,
    Position,
    Range,
    TextEdit,
    WorkspaceEdit,
)

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _find_fn_at_line(text: str, line: int) -> tuple[int, str] | None:
    """Find the function definition at or above *line*.

    Returns ``(fn_line_index, fn_line_text)`` or None.
    """
    lines = text.splitlines()
    for i in range(min(line, len(lines) - 1), -1, -1):
        if re.match(r"\s*(?:pub\s+)?fn\s+", lines[i]):
            return i, lines[i]
    return None


def _fn_has_clause(text: str, fn_line: int, clause: str) -> bool:
    """Check if the function at *fn_line* already has a *clause* annotation."""
    lines = text.splitlines()
    # Look at lines between fn signature and the opening brace
    for i in range(fn_line + 1, min(fn_line + 10, len(lines))):
        stripped = lines[i].strip()
        if stripped.startswith(clause):
            return True
        if stripped.startswith("{"):
            break
    return False


def _find_brace_line(text: str, fn_line: int) -> int | None:
    """Find the line with the opening ``{`` for a function at *fn_line*."""
    lines = text.splitlines()
    for i in range(fn_line, min(fn_line + 15, len(lines))):
        if "{" in lines[i]:
            return i
    return None


# ---------------------------------------------------------------------------
# Code actions
# ---------------------------------------------------------------------------


def get_code_actions(
    text: str,
    uri: str,
    range_: Range,
    diagnostics: list[Diagnostic],
) -> list[CodeAction]:
    """Return code actions applicable to the given range and diagnostics."""
    actions: list[CodeAction] = []
    line = range_.start.line
    lines = text.splitlines()

    # --- Diagnostic-driven actions ---
    for diag in diagnostics:
        msg = diag.message.lower() if diag.message else ""

        # Action: Add requires clause
        if "precondition" in msg or "requires" in msg:
            fn_info = _find_fn_at_line(text, diag.range.start.line)
            if fn_info and not _fn_has_clause(text, fn_info[0], "requires"):
                brace_line = _find_brace_line(text, fn_info[0])
                if brace_line is not None:
                    indent = "    "
                    actions.append(
                        CodeAction(
                            title="Add requires clause",
                            kind=CodeActionKind.QuickFix,
                            diagnostics=[diag],
                            edit=WorkspaceEdit(
                                changes={
                                    uri: [
                                        TextEdit(
                                            range=Range(
                                                start=Position(line=brace_line, character=0),
                                                end=Position(line=brace_line, character=0),
                                            ),
                                            new_text=f"{indent}requires true\n",
                                        )
                                    ]
                                }
                            ),
                        )
                    )

        # Action: Make variable mutable
        if (
            "immutable" in msg or "cannot assign" in msg or "mutable" in msg
        ) and diag.range.start.line < len(lines):
            diag_line = lines[diag.range.start.line]
            let_match = re.match(r"(\s*)let\s+(?!mut\b)", diag_line)
            if let_match:
                actions.append(
                    CodeAction(
                        title="Make variable mutable",
                        kind=CodeActionKind.QuickFix,
                        diagnostics=[diag],
                        edit=WorkspaceEdit(
                            changes={
                                uri: [
                                    TextEdit(
                                        range=Range(
                                            start=Position(
                                                line=diag.range.start.line,
                                                character=let_match.start() + 4,
                                            ),
                                            end=Position(
                                                line=diag.range.start.line,
                                                character=let_match.start() + 4,
                                            ),
                                        ),
                                        new_text="mut ",
                                    )
                                ]
                            }
                        ),
                    )
                )

    # --- Context-driven actions (always available) ---
    if line < len(lines):
        current_line = lines[line]

        # Action: Add ensures clause to function
        fn_info = _find_fn_at_line(text, line)
        if fn_info and not _fn_has_clause(text, fn_info[0], "ensures"):
            brace_line = _find_brace_line(text, fn_info[0])
            if brace_line is not None:
                indent = "    "
                actions.append(
                    CodeAction(
                        title="Add ensures clause",
                        kind=CodeActionKind.RefactorExtract,
                        edit=WorkspaceEdit(
                            changes={
                                uri: [
                                    TextEdit(
                                        range=Range(
                                            start=Position(line=brace_line, character=0),
                                            end=Position(line=brace_line, character=0),
                                        ),
                                        new_text=f"{indent}ensures result >= 0\n",
                                    )
                                ]
                            }
                        ),
                    )
                )

        # Action: Add type annotation to let binding
        let_no_type = re.match(r"(\s*)let\s+(?:mut\s+)?([A-Za-z_]\w*)\s*=", current_line)
        if let_no_type and ":" not in current_line.split("=")[0]:
            var_name = let_no_type.group(2)
            eq_pos = current_line.index("=")
            actions.append(
                CodeAction(
                    title=f"Add type annotation to '{var_name}'",
                    kind=CodeActionKind.RefactorRewrite,
                    edit=WorkspaceEdit(
                        changes={
                            uri: [
                                TextEdit(
                                    range=Range(
                                        start=Position(line=line, character=eq_pos),
                                        end=Position(line=line, character=eq_pos),
                                    ),
                                    new_text=": i32 ",
                                )
                            ]
                        }
                    ),
                )
            )

    return actions
