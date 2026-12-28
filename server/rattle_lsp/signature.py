"""Signature help provider — show function parameters at call sites."""

from __future__ import annotations

import re

from lsprotocol.types import (
    ParameterInformation,
    SignatureHelp,
    SignatureInformation,
)

# Matches function definitions: fn name(params) -> ret
_FN_SIG_RE = re.compile(
    r"(?:pub\s+)?fn\s+(?P<name>[A-Za-z_][A-Za-z0-9_]*)"
    r"\s*\((?P<params>[^)]*)\)"
    r"(?:\s*->\s*(?P<ret>\S+))?"
)


def _parse_signatures(text: str) -> dict[str, SignatureInformation]:
    """Extract function signatures from source *text*."""
    signatures: dict[str, SignatureInformation] = {}

    for m in _FN_SIG_RE.finditer(text):
        name = m.group("name")
        raw_params = m.group("params").strip()
        ret = m.group("ret") or "void"

        params: list[ParameterInformation] = []
        if raw_params:
            for part in raw_params.split(","):
                part = part.strip()
                if part:
                    params.append(ParameterInformation(label=part))

        # Build the label
        param_str = ", ".join(str(p.label) for p in params) if params else ""
        label = f"fn {name}({param_str}) -> {ret}"

        signatures[name] = SignatureInformation(
            label=label,
            parameters=params if params else None,
            documentation=f"Function `{name}` defined in this file.",
        )

    return signatures


def _find_active_call(text: str, line: int, character: int) -> tuple[str | None, int]:
    """Find the function name being called at the cursor and the active parameter index.

    Returns ``(function_name, active_param_index)`` or ``(None, 0)``.
    """
    lines = text.splitlines()
    if line >= len(lines):
        return None, 0

    current_line = lines[line]
    # Walk left from cursor to find the opening paren
    col = min(character, len(current_line))
    depth = 0
    comma_count = 0

    for i in range(col - 1, -1, -1):
        ch = current_line[i]
        if ch == ")":
            depth += 1
        elif ch == "(":
            if depth == 0:
                # Found the opening paren — extract function name before it
                prefix = current_line[:i].rstrip()
                fn_match = re.search(r"([A-Za-z_][A-Za-z0-9_]*)\s*$", prefix)
                if fn_match:
                    return fn_match.group(1), comma_count
                return None, 0
            depth -= 1
        elif ch == "," and depth == 0:
            comma_count += 1

    return None, 0


def get_signature_help(text: str, line: int, character: int) -> SignatureHelp | None:
    """Return signature help for the function call at *line*:*character*.

    Returns None if the cursor is not inside a function call.
    """
    fn_name, active_param = _find_active_call(text, line, character)
    if fn_name is None:
        return None

    signatures = _parse_signatures(text)
    sig = signatures.get(fn_name)
    if sig is None:
        return None

    return SignatureHelp(
        signatures=[sig],
        active_signature=0,
        active_parameter=active_param,
    )
