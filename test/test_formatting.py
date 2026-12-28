"""Tests for the document formatting provider.

The formatter now delegates entirely to ``cargo rattle fmt --stdin``.
When the toolchain is not available, it returns no edits (no-op).
These tests verify the integration logic without requiring the binary.
"""

from __future__ import annotations

import os
import subprocess
import sys
from unittest.mock import patch

import pytest

from rattle_lsp.formatting import _find_cargo_rattle, format_document

# ---------------------------------------------------------------------------
# Toolchain formatter available
# ---------------------------------------------------------------------------


class TestFormatDocumentWithToolchain:
    @patch("rattle_lsp.formatting._format_with_toolchain")
    def test_returns_edit_when_formatted_differs(self, mock_fmt):
        src = "fn main() {\nreturn 0;\n}"
        mock_fmt.return_value = "fn main() {\n    return 0;\n}"
        edits = format_document(src)
        assert len(edits) == 1
        assert "    return 0;" in edits[0].new_text

    @patch("rattle_lsp.formatting._format_with_toolchain")
    def test_no_edit_when_already_formatted(self, mock_fmt):
        src = "fn main() {\n    return 0;\n}"
        mock_fmt.return_value = src  # no change
        edits = format_document(src)
        assert edits == []

    @patch("rattle_lsp.formatting._format_with_toolchain")
    def test_edit_covers_whole_document(self, mock_fmt):
        src = "fn main() {\nreturn 0;\n}"
        mock_fmt.return_value = "fn main() {\n    return 0;\n}"
        edits = format_document(src)
        assert edits[0].range.start.line == 0
        assert edits[0].range.start.character == 0


# ---------------------------------------------------------------------------
# Toolchain formatter not available (graceful degradation)
# ---------------------------------------------------------------------------


class TestFormatDocumentWithoutToolchain:
    @patch("rattle_lsp.formatting._format_with_toolchain", return_value=None)
    def test_no_formatter_returns_no_edits(self, mock_fmt):
        src = "fn main() {\nreturn 0;\n}"
        edits = format_document(src)
        assert edits == []

    @patch("rattle_lsp.formatting._format_with_toolchain", return_value=None)
    def test_empty_document_returns_no_edits(self, mock_fmt):
        edits = format_document("")
        assert edits == []


class TestCallOfTheFormatter:
    """With a program in the formatter's place, since the real one only comes with a compiler."""

    @pytest.fixture(autouse=True)
    def formatter(self, tmp_path, monkeypatch):
        script = tmp_path / "formatter.py"
        script.write_text(
            "import sys\n"
            "assert sys.argv[1:] == ['fmt', '--stdin']\n"
            "text = sys.stdin.buffer.read()\n"
            "sys.stdout.buffer.write(text.replace(b'fn  ', b'fn '))\n"
            "sys.exit(b'broken' in text)\n"
        )
        run = subprocess.run
        monkeypatch.setattr("rattle_lsp.formatting._find_cargo_rattle", lambda: "cargo-rattle")
        monkeypatch.setattr(
            "rattle_lsp.formatting.subprocess.run",
            lambda command, **kw: run([sys.executable, str(script), *command[1:]], **kw),
        )

    @pytest.mark.parametrize(
        ("text", "end"),
        [
            ("fn  a() {}\n", (1, 0)),
            ("fn  a() {}\r\nfn b() {}\r\n", (2, 0)),
            ("fn  a() {}", (0, 10)),
            ("fn  a() {} // \u00e9\U0001d4c1", (0, 17)),
        ],
    )
    def test_replaces_the_text_to_its_very_end(self, text, end):
        (edit,) = format_document(text)
        assert (edit.range.start.line, edit.range.start.character) == (0, 0)
        assert (edit.range.end.line, edit.range.end.character) == end
        assert edit.new_text == text.replace("fn  ", "fn ")

    def test_already_laid_out(self):
        assert format_document("fn a() {}\r\n") == []

    def test_a_file_that_it_refuses_stays(self):
        assert format_document("fn  broken\n") == []


class TestWhenItCannotRun:
    def test_looks_for_cargo_rattle(self, monkeypatch, tmp_path):
        asked = []
        monkeypatch.setattr("shutil.which", asked.append)
        assert format_document("fn  a() {}\n") == []
        assert asked == ["cargo-rattle"]

    def test_not_from_the_current_folder(self, monkeypatch, tmp_path):
        monkeypatch.chdir(tmp_path)
        monkeypatch.setattr("shutil.which", lambda name: os.path.join(os.getcwd(), name))
        assert _find_cargo_rattle() is None
        monkeypatch.setattr("shutil.which", lambda name: os.path.join(os.getcwd(), "bin", name))
        assert _find_cargo_rattle() is not None

    @pytest.mark.parametrize(
        "end", [subprocess.TimeoutExpired("cargo-rattle", 10), FileNotFoundError(), b"\xff"]
    )
    def test_the_text_stays(self, monkeypatch, end):
        def run(command, **options):
            assert options["timeout"] == 10
            if isinstance(end, bytes):
                return subprocess.CompletedProcess(command, 0, end, b"")
            raise end

        monkeypatch.setattr("rattle_lsp.formatting._find_cargo_rattle", lambda: "cargo-rattle")
        monkeypatch.setattr("rattle_lsp.formatting.subprocess.run", run)
        assert format_document("fn  a() {}\n") == []
