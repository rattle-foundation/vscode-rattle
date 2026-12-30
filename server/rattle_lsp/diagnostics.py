"""Parse rattle compiler output into LSP Diagnostic objects.

Supports two formats:

1. **cargo-rattle format** (what the compiler writes)::

       error: a macro can't handle these tokens yet
         --> src/main.rt:12:5
          |
       12 |     println!("...");
          |     ^^^^^^^^^^^^^^^

2. **Legacy single-line format**::

       main.rt:3:5: error[E0001]: unknown token

Format 1 is the primary format; format 2 is kept for backwards compatibility
and testing convenience.
"""

from __future__ import annotations

import os
import re
from urllib.parse import unquote

from lsprotocol.types import (
    Diagnostic,
    DiagnosticSeverity,
    Position,
    Range,
)

# --- Format 1: cargo-rattle output -------------------------------------------
# "error: message" or "warning: message" (the severity line, no location)
_CARGO_SEVERITY_RE = re.compile(r"^\s*(error|warning|note)(?:\[([^\]]+)\])?:\s+(.+)$")
# " --> file:line:col" (the location line, indented)
_CARGO_LOCATION_RE = re.compile(r"^\s*-->\s+(.+?):(\d+):(\d+)\s*$")

# --- Format 2: legacy single-line format -------------------------------------
_LEGACY_RE = re.compile(r"^(.+?):(\d+):(\d+):\s+(error|warning|note)\[([^\]]+)\]:\s+(.+)$")

_SEVERITY_MAP: dict[str, DiagnosticSeverity] = {
    "error": DiagnosticSeverity.Error,
    "warning": DiagnosticSeverity.Warning,
    "note": DiagnosticSeverity.Information,
}


def _parts(path: str) -> list[str]:
    """The parts of a path, with either slash; a Windows drive in lower case, as in a URI."""
    parts = [part for part in re.split(r"[/\\]", path) if part not in ("", ".", "..")]
    if parts and re.fullmatch(r"[A-Za-z]:", parts[0]):
        parts[0] = parts[0].lower()
    return parts


def _is_document(filename: str, document: str) -> bool:
    """Does *filename*, as the compiler wrote it, name the file at *document*?

    A whole path has to be that of the document, which the server gives the compiler with its links
    resolved. A relative one has to be the end of it.
    """
    name = _parts(filename)
    if re.match(r"[/\\]|[A-Za-z]:", filename):
        return name in (_parts(document), _parts(os.path.realpath(document)))
    return bool(name) and _parts(document)[-len(name) :] == name


def parse_rattle_errors(stderr: str, uri: str) -> list[Diagnostic]:
    """Parse rattle build stderr into LSP Diagnostic objects.

    Args:
        stderr: Raw stderr text from the rattle compiler.
        uri:    The document URI (used to filter diagnostics by filename).

    Returns:
        A list of Diagnostic objects whose ranges use 0-based line/character
        offsets as required by the LSP specification.
    """
    diagnostics: list[Diagnostic] = []

    document = uri
    if document.startswith("file://"):
        document = unquote(document[7:])

    lines = stderr.splitlines()
    i = 0
    while i < len(lines):
        line = lines[i]

        # --- Try format 1: cargo-rattle multi-line -------------------------
        sev_m = _CARGO_SEVERITY_RE.match(line)
        if sev_m is not None:
            severity_str, code, message = sev_m.groups()
            # Look for the " --> file:line:col" on one of the next few lines.
            loc_m = None
            for j in range(i + 1, min(i + 4, len(lines))):
                if _CARGO_SEVERITY_RE.match(lines[j]):
                    break  # the next message: this one has no place
                loc_m = _CARGO_LOCATION_RE.match(lines[j])
                if loc_m is not None:
                    break

            if loc_m is not None:
                filename, raw_line, raw_col = loc_m.groups()
                if _is_document(filename, document):
                    line_0 = max(0, int(raw_line) - 1)
                    col_0 = max(0, int(raw_col) - 1)
                    severity = _SEVERITY_MAP.get(severity_str, DiagnosticSeverity.Error)
                    diagnostics.append(
                        Diagnostic(
                            range=Range(
                                start=Position(line=line_0, character=col_0),
                                end=Position(line=line_0, character=col_0 + 1),
                            ),
                            message=message.strip(),
                            severity=severity,
                            code=code,  # may be None when no [CODE]
                            source="rattle",
                        )
                    )
                i += 1
                continue

        # --- Try format 2: legacy single-line ------------------------------
        leg_m = _LEGACY_RE.match(line.strip())
        if leg_m is not None:
            filename, raw_line, raw_col, severity_str, code, message = leg_m.groups()
            if _is_document(filename, document):
                line_0 = max(0, int(raw_line) - 1)
                col_0 = max(0, int(raw_col) - 1)
                severity = _SEVERITY_MAP.get(severity_str, DiagnosticSeverity.Error)
                diagnostics.append(
                    Diagnostic(
                        range=Range(
                            start=Position(line=line_0, character=col_0),
                            end=Position(line=line_0, character=col_0 + 1),
                        ),
                        message=message.strip(),
                        severity=severity,
                        code=code,
                        source="rattle",
                    )
                )

        i += 1

    return diagnostics
