"""Document formatting provider — delegates to ``cargo rattle fmt --stdin``.

The language server does **not** ship its own formatter.  When the toolchain
formatter is not available, formatting is a no-op (returns an empty edit list)
so the editor simply keeps the file as-is.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess

from lsprotocol.types import Position, Range, TextEdit


def _find_cargo_rattle() -> str | None:
    """Locate ``cargo-rattle`` on PATH (or ``cargo-rattle.exe`` on Windows)."""
    found = shutil.which("cargo-rattle")
    # Windows looks in the current folder first, and that can be a project that somebody else wrote.
    if found is not None and os.path.dirname(os.path.abspath(found)) == os.getcwd():
        return None
    return found


def _format_with_toolchain(text: str) -> str | None:
    """Run ``cargo rattle fmt --stdin`` and return the formatted output.

    Returns None if ``cargo-rattle`` is not available or the command fails.
    The toolchain formatter preserves CRLF line endings and handles all
    Rattle-specific syntax (contracts, AnTT blocks, etc.) correctly.
    """
    cargo_rattle = _find_cargo_rattle()
    if cargo_rattle is None:
        return None

    try:
        result = subprocess.run(  # noqa: S603 — trusted binary from shutil.which
            [cargo_rattle, "fmt", "--stdin"],
            input=text.encode(),  # bytes both ways: text mode would change the line ends
            capture_output=True,
            timeout=10,
        )
        if result.returncode == 0:
            return result.stdout.decode()
    except (subprocess.TimeoutExpired, OSError, UnicodeError):
        pass

    return None


def format_document(text: str) -> list[TextEdit]:
    """Format the full document, returning a list of TextEdit replacing the whole text.

    Delegates to ``cargo rattle fmt --stdin``.  When the toolchain formatter
    is not installed, returns an empty list (no edits).
    """
    formatted = _format_with_toolchain(text)

    if formatted is None or formatted == text:
        return []

    # To the very end: a text that ends with a line end has an empty line after it.
    lines = re.split(r"\r\n|\r|\n", text)
    last_line = len(lines) - 1
    last_char = len(lines[-1].encode("utf-16-le")) // 2  # the protocol counts UTF-16 units

    return [
        TextEdit(
            range=Range(
                start=Position(line=0, character=0),
                end=Position(line=last_line, character=last_char),
            ),
            new_text=formatted,
        )
    ]
