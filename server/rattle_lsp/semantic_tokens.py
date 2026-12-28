"""Semantic token provider — rich syntax highlighting for Rattle source."""

from __future__ import annotations

import re

# ---------------------------------------------------------------------------
# Token type legend (order matters — indices used in LSP protocol)
# ---------------------------------------------------------------------------

TOKEN_TYPES: list[str] = [
    "keyword",  # 0 — fn, let, mut, if, else, while, for, in, return, match
    "type",  # 1 — i32, u64, bool, str, void, usize, etc.
    "function",  # 2 — function names in definitions
    "variable",  # 3 — variable names
    "parameter",  # 4 — function parameters
    "number",  # 5 — numeric literals
    "string",  # 6 — string literals
    "comment",  # 7 — // comments
    "operator",  # 8 — +, -, *, /, ==, !=, etc.
    "macro",  # 9 — contract keywords: requires, ensures, invariant, ghost, assert
    "property",  # 10 — struct fields
]

TOKEN_MODIFIERS: list[str] = [
    "declaration",  # 0
    "definition",  # 1
    "readonly",  # 2
]

# ---------------------------------------------------------------------------
# Token patterns
# ---------------------------------------------------------------------------

_KEYWORDS = frozenset(
    {
        "fn",
        "let",
        "mut",
        "if",
        "else",
        "while",
        "for",
        "in",
        "return",
        "match",
        "struct",
        "trait",
        "impl",
        "mod",
        "const",
        "type",
        "enum",
        "pub",
        "use",
        "true",
        "false",
        "break",
        "continue",
        "loop",
        "as",
        "self",
        "super",
        "where",
        "async",
        "await",
        "move",
        "ref",
        "static",
    }
)

_CONTRACT_KEYWORDS = frozenset(
    {
        "requires",
        "ensures",
        "invariant",
        "ghost",
        "assert",
    }
)

_TYPES = frozenset(
    {
        "i8",
        "i16",
        "i32",
        "i64",
        "i128",
        "u8",
        "u16",
        "u32",
        "u64",
        "u128",
        "usize",
        "isize",
        "bool",
        "str",
        "void",
        "f32",
        "f64",
        "char",
        "String",
    }
)

# Token regex: match in priority order
_TOKEN_RE = re.compile(
    r"(?P<comment>//[^\n]*)"
    r"|(?P<string>\"(?:[^\"\\]|\\.)*\")"
    r"|(?P<number>\b\d[\d_]*(?:\.\d[\d_]*)?\b)"
    r"|(?P<ident>\b[A-Za-z_][A-Za-z0-9_]*\b)"
    r"|(?P<operator>[+\-*/%=!<>&|^~?]+)"
)

# Detect function definitions: fn <name>
_FN_DEF_RE = re.compile(r"\bfn\s+([A-Za-z_][A-Za-z0-9_]*)")


def _classify_ident(word: str) -> int | None:
    """Return the token type index for an identifier, or None to skip."""
    if word in _KEYWORDS:
        return 0  # keyword
    if word in _CONTRACT_KEYWORDS:
        return 9  # macro (contract keyword)
    if word in _TYPES:
        return 1  # type
    # We could classify more here but without semantic info, skip plain idents
    return None


def encode_tokens(text: str) -> list[int]:
    """Encode semantic tokens for *text* in the LSP delta format.

    Returns a flat list of integers: for each token, 5 values:
    ``[deltaLine, deltaStartChar, length, tokenType, tokenModifiers]``
    """
    lines = text.splitlines()
    raw_tokens: list[tuple[int, int, int, int, int]] = []

    # First pass: find function definition names
    fn_defs: set[tuple[int, int]] = set()
    for i, line in enumerate(lines):
        for m in _FN_DEF_RE.finditer(line):
            fn_defs.add((i, m.start(1)))

    # Second pass: tokenize
    for i, line in enumerate(lines):
        for m in _TOKEN_RE.finditer(line):
            start = m.start()
            length = m.end() - m.start()

            if m.group("comment") is not None:
                raw_tokens.append((i, start, length, 7, 0))  # comment
            elif m.group("string") is not None:
                raw_tokens.append((i, start, length, 6, 0))  # string
            elif m.group("number") is not None:
                raw_tokens.append((i, start, length, 5, 0))  # number
            elif m.group("ident") is not None:
                word = m.group("ident")
                # Check if this is a function definition name
                if (i, start) in fn_defs:
                    # function + declaration + definition
                    raw_tokens.append((i, start, length, 2, 0b011))
                else:
                    token_type = _classify_ident(word)
                    if token_type is not None:
                        raw_tokens.append((i, start, length, token_type, 0))
            # Skip operators for now — they don't add much value

    # Sort by position
    raw_tokens.sort(key=lambda t: (t[0], t[1]))

    # Encode as deltas
    result: list[int] = []
    prev_line = 0
    prev_char = 0
    for line_no, char, length, token_type, modifiers in raw_tokens:
        delta_line = line_no - prev_line
        delta_char = char - prev_char if delta_line == 0 else char
        result.extend([delta_line, delta_char, length, token_type, modifiers])
        prev_line = line_no
        prev_char = char

    return result
