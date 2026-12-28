"""Inlay hints provider — show inferred type annotations and parameter names."""

from __future__ import annotations

import re

from lsprotocol.types import (
    InlayHint,
    InlayHintKind,
    Position,
    Range,
)

# Matches let bindings without type annotation: let [mut] name = expr
_LET_NO_TYPE_RE = re.compile(r"\blet\s+(?:mut\s+)?(?P<name>[A-Za-z_][A-Za-z0-9_]*)\s*=")

# Matches function definitions to extract parameter info
_FN_DEF_RE = re.compile(
    r"(?:pub\s+)?fn\s+(?P<fname>[A-Za-z_][A-Za-z0-9_]*)\s*\((?P<params>[^)]*)\)"
)

# Matches function calls: name(args)
_FN_CALL_RE = re.compile(r"\b(?P<fname>[A-Za-z_][A-Za-z0-9_]*)\s*\(")

# Simple type inference from RHS
_TYPE_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"^\s*\d+\s*$"), "i32"),
    (re.compile(r"^\s*\d+\.\d+\s*$"), "f64"),
    (re.compile(r'^\s*"'), "str"),
    (re.compile(r"^\s*true\s*$|^\s*false\s*$"), "bool"),
    (re.compile(r"^\s*\["), "array"),
]


def _infer_type(rhs: str) -> str | None:
    """Try to infer a type from the right-hand side of a let binding."""
    rhs = rhs.strip().rstrip(";").strip()
    for pattern, type_name in _TYPE_PATTERNS:
        if pattern.match(rhs):
            return type_name
    return None


def _build_fn_param_index(text: str) -> dict[str, list[str]]:
    """Build a function name -> parameter names index."""
    index: dict[str, list[str]] = {}
    for m in _FN_DEF_RE.finditer(text):
        fname = m.group("fname")
        raw_params = m.group("params").strip()
        if not raw_params:
            index[fname] = []
            continue
        params: list[str] = []
        for part in raw_params.split(","):
            part = part.strip()
            if ":" in part:
                param_name = part.split(":")[0].strip()
                # Strip leading & or mut
                param_name = re.sub(r"^&?\s*(?:mut\s+)?", "", param_name)
                params.append(param_name)
            elif part:
                params.append(part)
        index[fname] = params
    return index


def get_inlay_hints(text: str, range_: Range) -> list[InlayHint]:
    """Compute inlay hints for the given range of *text*.

    Returns hints for:
    - Inferred types on let bindings without annotations
    - Parameter names at function call sites
    """
    lines = text.splitlines()
    hints: list[InlayHint] = []
    start_line = range_.start.line
    end_line = min(range_.end.line, len(lines) - 1) if lines else 0

    fn_params = _build_fn_param_index(text)

    for i in range(start_line, end_line + 1):
        if i >= len(lines):
            break
        line = lines[i]

        # --- Type hints for let bindings ---
        for m in _LET_NO_TYPE_RE.finditer(line):
            # Only if there's no type annotation before '='
            before_eq = line[: line.index("=", m.start())]
            if ":" in before_eq[m.start() :]:
                continue

            eq_idx = line.index("=", m.start())
            rhs = line[eq_idx + 1 :]

            inferred = _infer_type(rhs)
            if inferred:
                # Place hint after the variable name
                name_end = m.end("name")
                hints.append(
                    InlayHint(
                        position=Position(line=i, character=name_end),
                        label=f": {inferred}",
                        kind=InlayHintKind.Type,
                        padding_left=False,
                        padding_right=True,
                    )
                )

        # --- Parameter name hints for function calls ---
        for m in _FN_CALL_RE.finditer(line):
            fname = m.group("fname")
            # Skip keywords that look like function calls
            if fname in {"if", "while", "for", "match", "return"}:
                continue

            param_names = fn_params.get(fname)
            if not param_names:
                continue

            # Find the arguments inside the parens
            paren_start = m.end() - 1  # position of '('
            depth = 0
            arg_starts: list[int] = [paren_start + 1]

            for j in range(paren_start, len(line)):
                ch = line[j]
                if ch == "(":
                    depth += 1
                elif ch == ")":
                    depth -= 1
                    if depth == 0:
                        break
                elif ch == "," and depth == 1:
                    arg_starts.append(j + 1)

            # Add parameter name hints
            for idx, arg_start in enumerate(arg_starts):
                if idx >= len(param_names):
                    break
                # Skip whitespace to find actual arg start
                actual_start = arg_start
                while actual_start < len(line) and line[actual_start] == " ":
                    actual_start += 1

                if actual_start < len(line) and line[actual_start] != ")":
                    hints.append(
                        InlayHint(
                            position=Position(line=i, character=actual_start),
                            label=f"{param_names[idx]}:",
                            kind=InlayHintKind.Parameter,
                            padding_left=False,
                            padding_right=True,
                        )
                    )

    return hints
