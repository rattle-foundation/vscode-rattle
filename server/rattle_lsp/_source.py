"""What is code in a Rattle source text, and which ``impl`` or ``trait`` block a place is in.

This reads characters, not types. Offsets are into the whole text, so line endings do not matter.
"""

from __future__ import annotations

import re
from bisect import bisect_left, bisect_right
from dataclasses import dataclass

_RAW_STRING_RE = re.compile(r'r(#*)"')
_CHAR_RE = re.compile(r"'(?:\\(?:x[0-9A-Fa-f]{2}|u\{[0-9A-Fa-f_]+\}|.)|[^'\\\r\n])'")
_ITEM_RE = re.compile(r"\b(impl|trait)\b")
_MEMBER_RE = re.compile(
    r"\b(?:fn\s+(?P<fn>[A-Za-z_]\w*)|(?:const|type)\s+(?P<other>[A-Za-z_]\w*)\s*[:=;<])"
)


def _nested_end(text: str, start: int, opening: str, closing: str) -> int:
    """The offset after the comment that opens at *start*; comments of this kind nest."""
    depth, i = 0, start
    while i < len(text):
        if text.startswith(opening, i):
            depth += 1
            i += 2
        elif text.startswith(closing, i):
            depth -= 1
            i += 2
            if depth == 0:
                return i
        else:
            i += 1
    return len(text)


def _line_end(text: str, start: int) -> int:
    end = text.find("\n", start)
    return len(text) if end == -1 else end


def _string_end(text: str, start: int) -> int:
    i = start + 1
    while i < len(text) and text[i] != '"':
        i += 2 if text[i] == "\\" else 1
    return min(i + 1, len(text))


def _is_word(ch: str) -> bool:
    return ch.isalnum() or ch == "_"


def zones(text: str) -> tuple[list[tuple[int, int]], list[tuple[int, int]]]:
    """The spans of *text* that are string literals, and those that are comments or char literals.

    Besides ``//`` and ``/* */`` this knows the comments of AnTT, ``-- `` and ``{- -}``, which stand
    in contracts and in ``prove!``. ``'a`` without a closing quote is a lifetime, so it is code.
    """
    strings: list[tuple[int, int]] = []
    others: list[tuple[int, int]] = []
    i, n = 0, len(text)
    while i < n:
        ch = text[i]
        before = text[i - 1] if i else "\n"
        end = i
        if text.startswith("//", i):
            end = _line_end(text, i)
        elif text.startswith("/*", i):
            end = _nested_end(text, i, "/*", "*/")
        elif text.startswith("--", i) and (before.isspace() or before == "{"):
            end = _line_end(text, i) if text[i + 2 : i + 3].strip() == "" else i
        elif text.startswith("{-", i) and text[i + 2 : i + 3].strip() == "" and "-}" in text[i:]:
            end = _nested_end(text, i, "{-", "-}")
        elif ch == "'" and (not _is_word(before) or before == "b"):
            literal = _CHAR_RE.match(text, i)
            end = literal.end() if literal else i
        if end > i:
            if ch == "'" and before == "b":
                i -= 1  # the `b` of `b'x'` is no name
            others.append((i, end))
            i = end
            continue
        raw = (
            _RAW_STRING_RE.match(text, i)
            if ch == "r" and (not _is_word(before) or before in "bc")
            else None
        )
        if raw:
            close = text.find('"' + raw[1], raw.end())
            end = n if close == -1 else close + 1 + len(raw[1])
        elif ch == '"':
            end = _string_end(text, i)
        if end > i:
            if before in "bc" and not _is_word(text[i - 2 : i - 1] or " "):
                i -= 1
            strings.append((i, end))
            i = end
            continue
        i += 1
    return strings, others


def code_only(text: str) -> str:
    """*text* with every string, char literal and comment blanked, so that offsets stay the same."""
    chars = list(text)
    for spans in zones(text):
        for start, end in spans:
            chars[start:end] = [c if c in "\r\n" else " " for c in chars[start:end]]
    return "".join(chars)


@dataclass(frozen=True)
class Block:
    """An ``impl`` or ``trait`` block."""

    start: int  # after the `{`
    end: int  # at the `}`
    type_name: str  # `X` in `impl X` and `impl T for X`, and the trait itself in `trait T`
    trait_name: str | None
    members: tuple[tuple[str, int], ...]  # name and offset of each `fn`, `const` and `type`
    for_any: bool = False  # `impl<X> T for X`, or for what a macro is given
    label: str = ""  # `L` in `impl T for X as L`

    @property
    def owner(self) -> tuple[str, str]:
        """What a member belongs to: a trait and all its impls share their names."""
        return ("trait", self.trait_name) if self.trait_name else ("type", self.type_name)


class Brackets:
    """Which bracket closes which in what :func:`code_only` made, and what is around a place."""

    def __init__(self, code: str) -> None:
        self._end = len(code)
        self._close: dict[int, int] = {}
        self._parent: list[int | None] = []
        self._at: list[int] = []
        stack: list[int] = []
        for m in re.finditer(r"[()\[\]{}]", code):
            if m[0] in "([{":
                stack.append(m.start())
            elif stack and code[stack[-1]] + m[0] in ("()", "[]", "{}"):
                self._close[stack.pop()] = m.start()
            self._at.append(m.start())
            self._parent.append(stack[-1] if stack else None)

    def close(self, opening: int) -> int:
        """The offset of the bracket that closes the one at *opening*, or the end of the text."""
        return self._close.get(opening, self._end)

    def around(self, at: int) -> int | None:
        """The offset of the innermost bracket that is open just before *at*."""
        i = bisect_left(self._at, at) - 1
        return self._parent[i] if i >= 0 else None

    def body(self, code: str, start: int) -> int | None:
        """The ``{`` of the item whose header goes on at *start*; None if it ends without one."""
        while m := re.compile(r"[(\[{;})\]]").search(code, start):
            if m[0] == "{":
                return m.start()
            if m[0] not in "([":
                return None
            start = self.close(m.start()) + 1
        return None


def _drop_generics(header: str) -> str:
    """*header* without what is in ``<...>``; the ``>`` of ``->`` closes nothing."""
    out, depth = [], 0
    for i, ch in enumerate(header):
        if ch == "<":
            depth += 1
        elif ch == ">" and header[i - 1 : i] != "-":
            depth = max(0, depth - 1)
        elif depth == 0:
            out.append(ch)
    return "".join(out)


def _parameters(header: str) -> str:
    """The ``<...>`` that *header* starts with, if it does."""
    header, depth = header.lstrip(), 0
    for i, ch in enumerate(header):
        depth += (ch == "<") - (ch == ">" and header[i - 1 : i] != "-")
        if depth == 0:
            return header[: i + 1] if i else ""
    return ""


def _last_name(path: str) -> str:
    names = re.findall(r"[A-Za-z_][A-Za-z0-9_]*", path)
    return names[-1] if names else ""


def _members(code: str, brackets: Brackets, opening: int) -> tuple[tuple[str, int], ...]:
    found = []
    for m in _MEMBER_RE.finditer(code, opening + 1, brackets.close(opening)):
        # `*const X` and `<const N: usize>` declare no member
        before = code[max(0, m.start() - 200) : m.start()].rstrip()
        generic = m["other"] is not None and before[-1:] in ("*", "<", ",")
        if not generic and brackets.around(m.start()) == opening:
            kind = "fn" if m["fn"] else "other"
            found.append((m[kind], m.start(kind)))
    return tuple(found)


def blocks(code: str, brackets: Brackets) -> list[Block]:
    """The ``impl`` and ``trait`` blocks of *code*, which :func:`code_only` made."""
    found = []
    for m in _ITEM_RE.finditer(code):
        before = code[max(0, m.start() - 200) : m.start()].rstrip()
        # `x: impl T` and `-> impl T` are types, not blocks
        if (
            before
            and before[-1] not in "{};]"
            and not re.search(r"\b(unsafe|pub|default)$|\bpub\([^)]*\)$|\$\($", before)
        ):
            continue
        opening = brackets.body(code, m.end())
        if opening is None:
            continue
        whole = code[m.end() : opening]
        header = re.split(r"\bwhere\b", _drop_generics(whole))[0]
        end = brackets.close(opening)
        members = _members(code, brackets, opening)
        if m[1] == "trait":
            name = _last_name(header.split(":")[0])
            found.append(Block(opening + 1, end, name, name, members))
            continue
        trait, _, target = header.rpartition(" for ")
        target, *label = re.split(r"\bas\b", target, maxsplit=1)
        # an array or a tuple has no name to call it by
        name = "" if re.search(r"[\[(]", target) else _last_name(target)
        parameters = _parameters(whole)
        for_any = "$" in target or (
            name != "" and re.search(rf"[<,]\s*{name}\s*[:,>=]", parameters) is not None
        )
        found.append(
            Block(
                opening + 1,
                end,
                name,
                _last_name(trait) or None,
                members,
                for_any,
                _last_name("".join(label)),
            )
        )
    return found


class Lines:
    """Turns offsets into the protocol's positions: a line, and a column in UTF-16 units."""

    def __init__(self, text: str) -> None:
        self._text = text
        self._starts = [0, *(m.end() for m in re.finditer(r"\r\n|\r|\n", text))]

    def offset(self, line: int, column: int) -> int | None:
        """The offset of a position, or of its line's end if that is shorter; None past the text."""
        if not 0 <= line < len(self._starts):
            return None
        at = self._starts[line]
        while column > 0 and at < len(self._text) and self._text[at] not in "\r\n":
            column -= _units(self._text[at])
            at += 1
        return at

    def position(self, offset: int) -> tuple[int, int]:
        line = bisect_right(self._starts, offset) - 1
        return line, _units(self._text[self._starts[line] : offset])


def _units(text: str) -> int:
    return len(text.encode("utf-16-le", "surrogatepass")) // 2
