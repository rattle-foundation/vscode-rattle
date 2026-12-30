"""Tests for the diagnostics parser."""

from __future__ import annotations

import pytest
from lsprotocol.types import DiagnosticSeverity

from rattle_lsp.diagnostics import parse_rattle_errors

URI = "file:///home/user/project/main.rt"
URI_SUBDIR = "file:///home/user/project/src/lib.rt"


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _diags(stderr: str, uri: str = URI):
    return parse_rattle_errors(stderr, uri)


# ---------------------------------------------------------------------------
# Format 1: cargo-rattle multi-line output (the real compiler)
# ---------------------------------------------------------------------------


class TestCargoRattleFormat:
    """The real compiler prints: ``error: message\n  --> file:line:col``."""

    def test_type_error(self):
        stderr = (
            "    Checking max_proved v0.1.0 (/home/u1/t/te)\n"
            "error: a macro can't handle these tokens yet\n"
            "  --> src/main.rt:12:5\n"
            "   |\n"
            '12 |     println!("max(3, "7") is {}.", max(3, 7));\n'
            "   |     ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^\n"
            "\n"
            "found 1 error\n"
            "error: could not compile `max_proved`\n"
        )
        diags = _diags(stderr, "file:///home/u1/t/te/src/main.rt")
        assert len(diags) == 1
        d = diags[0]
        assert d.message == "a macro can't handle these tokens yet"
        assert d.severity == DiagnosticSeverity.Error
        assert d.range.start.line == 11  # 12 - 1
        assert d.range.start.character == 4  # 5 - 1
        assert d.code is None  # no [CODE] in cargo-rattle format

    def test_syntax_error(self):
        stderr = (
            "   Compiling m1 v0.1.0 (/home/u1/w/m1)\n"
            "error: expected `;`\n"
            "  --> src/main.rt:15:5\n"
            "   |\n"
            "15 |     let y = 1;\n"
            "   |     ^^^\n"
            "\n"
            "found 1 error\n"
            "error: could not compile `m1`\n"
        )
        diags = _diags(stderr, "file:///home/u1/w/m1/src/main.rt")
        assert len(diags) == 1
        assert diags[0].message == "expected `;`"
        assert diags[0].range.start.line == 14
        assert diags[0].range.start.character == 4

    def test_warning_with_code(self):
        stderr = (
            "warning[W0042]: unused variable `x`\n"
            "  --> main.rt:3:9\n"
            "   |\n"
            "3  |     let x = 1;\n"
            "   |         ^\n"
        )
        diags = _diags(stderr)
        assert len(diags) == 1
        assert diags[0].severity == DiagnosticSeverity.Warning
        assert diags[0].code == "W0042"
        assert diags[0].message == "unused variable `x`"

    def test_multiple_cargo_errors(self):
        stderr = (
            "error: first problem\n"
            "  --> main.rt:1:1\n"
            "   |\n"
            "error: second problem\n"
            "  --> main.rt:5:3\n"
            "   |\n"
        )
        diags = _diags(stderr)
        assert len(diags) == 2
        assert diags[0].message == "first problem"
        assert diags[1].message == "second problem"

    def test_could_not_compile_not_matched(self):
        """``error: could not compile`` has no ``-->`` location — not a diagnostic."""
        stderr = "error: could not compile `foo`\n"
        diags = _diags(stderr)
        assert len(diags) == 0

    def test_wrong_file_filtered(self):
        stderr = "error: bad thing\n  --> other.rt:1:1\n"
        diags = _diags(stderr)
        assert len(diags) == 0


# ---------------------------------------------------------------------------
# Format 2: legacy single-line format (backwards compatibility)
# ---------------------------------------------------------------------------


class TestLegacyFormat:
    def test_parse_single_error(self):
        stderr = "main.rt:3:5: error[E0001]: unknown token"
        diags = _diags(stderr)
        assert len(diags) == 1
        d = diags[0]
        assert d.message == "unknown token"
        assert d.code == "E0001"
        assert d.severity == DiagnosticSeverity.Error

    def test_parse_single_warning(self):
        stderr = "main.rt:10:1: warning[W0042]: unused variable"
        diags = _diags(stderr)
        assert len(diags) == 1
        assert diags[0].severity == DiagnosticSeverity.Warning
        assert diags[0].message == "unused variable"

    def test_parse_single_note(self):
        stderr = "main.rt:7:3: note[N0001]: consider adding a type annotation"
        diags = _diags(stderr)
        assert len(diags) == 1
        assert diags[0].severity == DiagnosticSeverity.Information

    def test_error_code_preserved(self):
        stderr = "main.rt:1:1: error[E001]: expected fn"
        diags = _diags(stderr)
        assert diags[0].code == "E001"

    def test_source_is_rattle(self):
        stderr = "main.rt:2:2: error[E0002]: type mismatch"
        diags = _diags(stderr)
        assert diags[0].source == "rattle"


# ---------------------------------------------------------------------------
# 1-based to 0-based conversion
# ---------------------------------------------------------------------------


class TestPositionConversion:
    def test_line_1_becomes_0(self):
        stderr = "main.rt:1:1: error[E0001]: first line"
        diags = _diags(stderr)
        assert diags[0].range.start.line == 0

    def test_col_1_becomes_0(self):
        stderr = "main.rt:1:1: error[E0001]: first col"
        diags = _diags(stderr)
        assert diags[0].range.start.character == 0

    def test_line_5_col_8_conversion(self):
        stderr = "main.rt:5:8: error[E0005]: indented error"
        diags = _diags(stderr)
        assert diags[0].range.start.line == 4
        assert diags[0].range.start.character == 7

    def test_range_end_is_one_past_start(self):
        stderr = "main.rt:3:5: error[E0003]: token"
        diags = _diags(stderr)
        d = diags[0]
        assert d.range.end.line == d.range.start.line
        assert d.range.end.character == d.range.start.character + 1

    def test_line_and_col_at_zero_floored(self):
        # Edge case: compiler emits line 0 (non-standard) — should be clamped.
        stderr = "main.rt:0:0: error[E0000]: edge case"
        diags = _diags(stderr)
        assert diags[0].range.start.line == 0
        assert diags[0].range.start.character == 0


# ---------------------------------------------------------------------------
# Multiple diagnostics
# ---------------------------------------------------------------------------


class TestMultipleDiagnostics:
    def test_parse_multiple_errors(self):
        stderr = (
            "main.rt:1:1: error[E001]: first error\n"
            "main.rt:5:3: error[E002]: second error\n"
            "main.rt:9:7: warning[W001]: a warning\n"
        )
        diags = _diags(stderr)
        assert len(diags) == 3

    def test_mixed_severities(self):
        stderr = (
            "main.rt:2:1: error[E001]: bad\n"
            "main.rt:3:1: warning[W001]: meh\n"
            "main.rt:4:1: note[N001]: hint\n"
        )
        diags = _diags(stderr)
        severities = [d.severity for d in diags]
        assert DiagnosticSeverity.Error in severities
        assert DiagnosticSeverity.Warning in severities
        assert DiagnosticSeverity.Information in severities


# ---------------------------------------------------------------------------
# Empty / non-matching input
# ---------------------------------------------------------------------------


class TestEdgeCases:
    def test_empty_stderr_returns_empty_list(self):
        assert _diags("") == []

    def test_whitespace_only_returns_empty_list(self):
        assert _diags("   \n\t\n  ") == []

    def test_non_matching_lines_ignored(self):
        stderr = "Compiling rattle project...\nBuild finished in 0.42s\n"
        assert _diags(stderr) == []

    def test_partial_match_ignored(self):
        # Missing the [CODE] part — legacy format requires it
        stderr = "main.rt:1:1: error: no code bracket"
        assert _diags(stderr) == []

    def test_wrong_filename_filtered_out(self):
        # Diagnostic is for other.rt, not main.rt
        stderr = "other.rt:3:5: error[E0001]: not our file"
        diags = _diags(stderr)
        assert len(diags) == 0

    def test_correct_filename_included(self):
        stderr = "main.rt:3:5: error[E0001]: our file"
        diags = _diags(stderr)
        assert len(diags) == 1

    def test_subdir_uri_matches_basename(self):
        stderr = "lib.rt:2:1: error[E0001]: from lib"
        diags = _diags(stderr, URI_SUBDIR)
        assert len(diags) == 1

    def test_message_with_colon_inside(self):
        stderr = "main.rt:1:1: error[E0001]: expected `:` after identifier"
        diags = _diags(stderr)
        assert len(diags) == 1
        assert "`:` after identifier" in diags[0].message

    def test_legacy_format_in_full(self):
        stderr = "main.rt:1:1: error[E001]: expected fn"
        diags = _diags(stderr)
        assert len(diags) == 1
        assert diags[0].message == "expected fn"
        assert diags[0].range.start.line == 0
        assert diags[0].range.start.character == 0


class TestPlaces:
    def test_error_without_a_place_does_not_take_the_next_one(self):
        out = "error: no place\nerror: second\n --> src/main.rt:3:5\n"
        assert [d.message for d in parse_rattle_errors(out, "file:///p/src/main.rt")] == ["second"]

    def test_name_with_a_space(self):
        out = "error: a\n --> src/my file.rt:3:5\n"
        assert len(parse_rattle_errors(out, "file:///p/src/my%20file.rt")) == 1

    def test_windows_path(self):
        out = "error: a\n --> C:\\my p\\src\\main.rt:3:5\n"
        assert len(parse_rattle_errors(out, "file:///c%3A/my%20p/src/main.rt")) == 1

    @pytest.mark.parametrize(
        ("written", "document", "same"),
        [
            ("/p/sub/sub.rt", "file:///p/sub.rt", False),
            ("/p/sub/sub.rt", "file:///p/sub/sub.rt", True),
            ("src/a/mod.rt", "file:///p/src/b/mod.rt", False),
            ("src/a/mod.rt", "file:///p/src/a/mod.rt", True),
            ("./main.rt", "file:///p/main.rt", True),
            ("C:\\p\\a\\m.rt", "file:///c%3A/p/b/m.rt", False),
        ],
    )
    def test_file_of_the_same_name(self, written, document, same):
        out = f"error: a\n --> {written}:3:5\n"
        assert bool(parse_rattle_errors(out, document)) is same

    def test_document_behind_a_link(self, tmp_path):
        (tmp_path / "real").mkdir()
        (tmp_path / "link").symlink_to(tmp_path / "real")
        real = (tmp_path / "real").resolve() / "m.rt"
        out = f"error: a\n --> {real}:3:5\n"
        assert len(parse_rattle_errors(out, f"file://{tmp_path}/link/m.rt")) == 1

    @pytest.mark.parametrize(("between", "found"), [(0, 1), (2, 1), (3, 0)])
    def test_how_far_the_place_can_be(self, between, found):
        out = "error: a\n" + "  more\n" * between + " --> src/main.rt:3:5\n"
        assert len(parse_rattle_errors(out, "file:///p/src/main.rt")) == found
