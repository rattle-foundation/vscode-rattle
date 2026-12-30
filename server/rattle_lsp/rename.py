"""Rename provider: every place in a file that names the same thing.

It reads the text and knows no types. A member of an ``impl`` or ``trait`` block is told from the
members of the same name in other blocks: ``A::new`` is renamed with its calls, ``B::new`` is not.
Where it finds that the text does not tell which one a call means, it renames nothing, since a
rename that forgets a call leaves a program that does not compile. A name that the file does not
define is refused for the same reason.

It does not know scopes: two variables of one name are renamed together, also in two functions.
It takes ``x.f`` for the field ``f`` of this file unless the type of ``x`` is written and is
another. It does not tell a variant ``Copy`` of this file from the trait of that name, nor see
whether the new name is taken. Other files are not read.
"""

from __future__ import annotations

import re
from bisect import bisect_right
from typing import NamedTuple

from lsprotocol.types import Position, Range, TextEdit, WorkspaceEdit

from rattle_lsp._source import Block, Brackets, Lines, _is_word, blocks, code_only, zones
from rattle_lsp.semantic_tokens import _CONTRACT_KEYWORDS, _KEYWORDS, _TYPES

# Keywords, also those of contracts, built-in types, and the `main` that a program starts with.
_RESERVED: frozenset[str] = (
    _KEYWORDS
    | _CONTRACT_KEYWORDS
    | _TYPES
    | {
        "Self",
        "_",
        "always",
        "asm",
        "crate",
        "dyn",
        "extern",
        "logic",
        "macro_rules",
        "main",
        "panics_only_if",
        "pin",
        "safe",
        "spec",
        "total_if",
        "unsafe",
    }
)

_NAME = r"[A-Za-z_][A-Za-z0-9_]*"

#: What a name belongs to: ("type", X), ("trait", T), ("macro", name), or ("file", "") for the rest.
Owner = tuple[str, str]

_FILE: Owner = ("file", "")


class _UnclearError(Exception):
    """The text does not say which of several things a place means."""


class _Variable(NamedTuple):
    """What a function says of a variable, each with its place."""

    rebound: list[int]  # where a pattern or a closure may bind it
    types: list[tuple[int, str | None]]  # its type by `v: X` or `v = ..`, None for one not known
    written: list[tuple[int, str | None]]  # all of `X` in `v: X`, None for `v = ..`


class _Names:
    """What each occurrence of *word* in *text* belongs to; None is something of another file."""

    def __init__(self, text: str, word: str) -> None:
        self.word = word
        self.text = text
        self.strings, _ = zones(text)
        self.code = code_only(text)
        self.brackets = Brackets(self.code)
        self.blocks = blocks(self.code, self.brackets)
        self.defined = {
            at: block.owner for block in self.blocks for name, at in block.members if name == word
        }
        self.owners = set(self.defined.values())
        self.in_code = set(self._in_code())
        self.field_types = self._field_types()
        self.said: dict[str, bool] = {}
        self.aliases = self._find_aliases()
        self.variables: dict[tuple[str, tuple[int, int]], _Variable] = {}
        self._find_functions()
        self.is_variant = self._is_variant()

    # -- where the word stands ------------------------------------------------------------------

    def _in_code(self) -> list[int]:
        """Its offsets in code, but for attributes and for the `expr` of a macro's `$value:expr`."""
        attributes = [m.span() for m in re.finditer(r"#!?\[[^\]]*\]", self.code)]
        return [
            m.start()
            for m in re.finditer(rf"(?<![\w']){self.word}(?!\w)", self.code)
            if not any(start <= m.start() < end for start, end in attributes)
            and not (self.word == "r" and self.code.startswith("#", m.end()))  # `r#match`
            and not re.search(rf"\$\s*{_NAME}\s*:\s*$", self._before(m.start()))
        ]

    def places(self) -> list[int]:
        """The offsets where the word stands in code, or as an argument in a format string."""
        found = list(self.in_code)
        for start, end in self.strings:
            if self._in_macro(start):
                found += self._format_arguments(start, end)
        return sorted(found)

    def _in_macro(self, start: int) -> bool:
        """Is the string at *start* directly an argument of a macro call?"""
        opening = self.brackets.around(start)
        return (
            opening is not None and re.search(rf"\b{_NAME}!\s*$", self._before(opening)) is not None
        )

    def _format_arguments(self, start: int, end: int) -> list[int]:
        """``{word}``, ``{word:...}`` and the ``word$`` of a width or a precision."""
        found = []
        piece = self.text[start:end]
        if not re.match(r"[bc]?r", piece):
            piece = re.sub(r"\\u\{[0-9A-Fa-f_]*\}", lambda m: " " * len(m[0]), piece)
        piece = piece.replace("{{", "  ").replace("}}", "  ")
        for hole in re.finditer(r"\{([^{}]*)\}", piece):
            name, colon, form = hole[1].partition(":")
            if name.strip() == self.word:
                found.append(start + hole.start(1) + len(name) - len(name.lstrip()))
            at = start + hole.start(1) + len(name) + len(colon)
            found += [at + m.start() for m in re.finditer(rf"(?<!\w){self.word}(?=\$)", form)]
        return found

    def _before(self, at: int) -> str:
        """The code just before *at*; enough of it for a name and what joins it to the next."""
        return self.code[max(0, at - 200) : at]

    # -- what it means there --------------------------------------------------------------------

    def owner(self, at: int) -> Owner | None:
        if at in self.defined:
            return self.defined[at]
        before = self._before(at).rstrip()
        after = self.code[at + len(self.word) : at + len(self.word) + 200].lstrip()
        if before.endswith("macro_rules!") or re.match(r"!(?!=)", after):
            return ("macro", self.word)
        if before.endswith("$"):
            return None  # what a macro is given is not the variable of that name
        if re.search(rf"\$\s*{_NAME}\s*::$", before):
            raise _UnclearError  # `$type::word`
        if self.owners and re.search(r"[<,]$", before) and re.match(r"=(?!=)", after):
            raise _UnclearError  # `T<Item = u8>`
        if before.endswith("::"):
            return self._qualified(before[:-2].rstrip(), at)
        if before.endswith(".") and not before.endswith("..") and after.startswith(("(", "::")):
            return self._method(before[:-1].rstrip(), at)
        if before.endswith(".") and not before.endswith(".."):
            return _FILE if self._is_our_field(before[:-1].rstrip(), at) else None
        if before.endswith("&") and self.word == "raw" and re.match(r"(?:const|mut)\b", after):
            return None
        return _FILE

    def is_same(self, at: int, owner: Owner) -> bool:
        if at not in self.in_code:
            return owner == _FILE  # in a format string
        if owner == _FILE and self._is_method_call(at):
            return False  # whichever method it is, it is no variable and no function
        return self.owner(at) == owner

    def _is_method_call(self, at: int) -> bool:
        after = self.code[at + len(self.word) : at + len(self.word) + 200]
        return re.search(r"(?<!\.)\.\s*$", self._before(at)) is not None and (
            re.match(r"\s*(?:\(|::)", after) is not None
        )

    def _type_here(self, at: int) -> str | None:
        """The type or trait of the ``impl`` or ``trait`` block that *at* is in."""
        inside: list[Block] = [b for b in self.blocks if b.start <= at < b.end]
        return max(inside, key=lambda b: b.start).type_name if inside else None

    def _qualified(self, path: str, at: int) -> Owner | None:
        path = self._without_arguments(path)
        name = re.search(rf"({_NAME})$", path)
        if name is None:  # `<A as T>::new`
            if self.owners or self.is_variant:
                raise _UnclearError
            return None
        if name[1] in ("crate", "self", "super"):
            return _FILE
        type_name = (self._type_here(at) or "") if name[1] == "Self" else name[1]
        owner = self._of_type(type_name)
        if owner is not None:
            return owner
        if self._says(rf"\b(?:enum\s+{type_name}\b|mod\s+{type_name}\s*\{{)"):
            return _FILE
        if self.is_variant and type_name in self.aliases:
            raise _UnclearError
        return None

    @staticmethod
    def _without_arguments(path: str) -> str:
        """``A`` for ``A::<u8>``, and any other path as it is."""
        if not path.endswith(">"):
            return path
        depth = 0
        for i in range(len(path) - 1, -1, -1):
            depth += (path[i] == ">" and path[i - 1 : i] != "-") - (path[i] == "<")
            if depth == 0:
                before = path[:i].rstrip()
                return before[:-2].rstrip() if before.endswith("::") else path
        return path

    def _find_aliases(self) -> set[str]:
        """The names that ``type X =`` and ``use .. as X`` give to something."""
        found = set(re.findall(rf"\btype\s+({_NAME})", self.code))
        for use in re.finditer(r"\buse\s[^;]*;", self.code):
            found.update(re.findall(rf"\bas\s+({_NAME})", use[0]))
        return found

    def _of_type(self, name: str) -> Owner | None:
        """The member of type or trait *name*: its own before one that a trait gives it."""
        for owner in (("type", name), ("trait", name)):
            if owner in self.owners:
                return owner
        given = {
            b.owner
            for b in self.blocks
            if name in (b.type_name, b.label) and b.owner in self.owners
        }
        if len(given) > 1:
            raise _UnclearError
        if given:
            return given.pop()
        if self.owners and (
            any(b.for_any and b.owner in self.owners for b in self.blocks)
            or self._is_pointer(name)
            or name in self.aliases
            or self._says(rf"\b{name}\s*:(?!:)")  # `X: T`, a parameter
        ):
            raise _UnclearError
        return None

    def _method(self, receiver: str, at: int) -> Owner | None:
        if not self.owners:
            return None  # `v.len()` is not the variable `len`
        name = re.search(rf"(?<![\w.)\]?])({_NAME})$", receiver)
        if name is None:
            raise _UnclearError
        type_name = self._type_here(at) if name[1] == "self" else self._type_of(name[1], at)
        if type_name is None:
            raise _UnclearError
        return self._of_type(type_name)

    def _type_of(self, variable: str, at: int) -> str | None:
        """The type of *variable* where the text says it.

        That is ``v: X``, ``v = X { .. };`` or ``v = X::f(..);``, and None if the function says two
        types, or has a pattern or a closure that may give the name another one.
        """
        known = self._variable(variable, at)
        if any(place < at for place in known.rebound):
            return None
        types = {given for place, given in known.types if place < at}
        return types.pop() if len(types) == 1 else None

    def _function(self, at: int) -> tuple[int, int]:
        """Where the innermost function that *at* is in begins and ends; else the whole text."""
        i: int | None = bisect_right(self.functions, (at, len(self.code))) - 1
        while i is not None and i >= 0:
            if self.functions[i][1] >= at:
                return self.functions[i]
            i = self.outer[i]
        return 0, len(self.code)

    def _find_functions(self) -> None:
        self.functions: list[tuple[int, int]] = []
        self.outer: list[int | None] = []
        inside: list[int] = []
        for m in re.finditer(r"\bfn\b", self.code):
            opening = self.brackets.body(self.code, m.end())
            end = m.end() if opening is None else self.brackets.close(opening)
            while inside and self.functions[inside[-1]][1] < m.start():
                inside.pop()
            self.outer.append(inside[-1] if inside else None)
            self.functions.append((m.start(), end))
            inside.append(len(self.functions) - 1)

    def _variable(self, name: str, at: int) -> _Variable:
        """What the function around *at* says of the variable *name*; read once for all its uses."""
        span = self._function(at)
        if (name, span) not in self.variables:
            self.variables[name, span] = self._read_variable(name, *span)
        return self.variables[name, span]

    def _read_variable(self, name: str, first: int, last: int) -> _Variable:
        code = self.code
        alone = re.compile(rf"(?<![\w.']){name}(?!\w)")
        known = _Variable([], [], [])
        for closure in re.finditer(r"\|([^|;{}]*)\|", code[first:last]):
            if alone.search(closure[1]):
                known.rebound.append(first + closure.end() - 1)
        for m in alone.finditer(code, first, last):
            sign = re.compile(r"\s*(:(?!:)|=(?![=>]))\s*").match(code, m.end())
            if sign is None:
                if self._is_bound_by_pattern(m.start(), m.end(), first):
                    known.rebound.append(m.start())
            elif sign[1] == "=":
                known.types.append((m.start(), self._built_type(sign.end())))
                known.written.append((m.start(), None))
            else:
                typed = re.compile(rf"(?:&\s*(?:'\w+\s*)?)?(?:mut\s+)?({_NAME})\s*[,)=;]")
                found = typed.match(code, sign.end())
                known.types.append((m.start(), found[1] if found else None))
                known.written.append((m.start(), self._written_type(sign.end())))
        return known

    def _is_bound_by_pattern(self, start: int, end: int, first: int) -> bool:
        """May the name at *start* be one that a pattern of ``match``, ``let`` or ``for`` binds?"""
        code = self.code
        if re.match(r"\s*(?:=>|@|if\b)", code[end : end + 200]):
            return True
        if re.search(r"\bfor\s*(?:&\s*)?(?:mut\s+)?$", self._before(start)):
            return True
        opening = self.brackets.around(start)
        while opening is not None and opening >= first:
            if code[opening] == "[" and re.search(
                r"[\w)\]](?<!\blet)(?<!\bfor)$", self._before(opening).rstrip()
            ):
                return False  # an index
            close = self.brackets.close(opening) + 1
            tail = code[close : close + 200].lstrip()
            if re.match(r"=(?!=)|\|(?!\|)", tail):
                return True
            if code[opening] != "{" and re.match(r":(?!:)|in\b|if\b", tail):
                return True
            opening = self.brackets.around(opening)
        return False

    def _is_our_field(self, receiver: str, at: int) -> bool:
        """Is ``receiver.word`` a field that this file declares?

        It is taken for one where a type here has a field of this name, unless the receiver is a
        variable whose type is written, names nothing of this file, and is its only one.
        """
        if not self.field_types:
            return False
        name = re.search(rf"(?<![\w.)\]?])({_NAME})$", receiver)
        if name is None or name[1] == "self":
            return True
        known = self._variable(name[1], at)
        written = [text for place, text in known.written if place < at]
        return (
            not written
            or any(place < at for place in known.rebound)
            or any(text is None or self._names_ours(text) for text in written)
        )

    def _written_type(self, at: int) -> str:
        depth = 0
        for i in range(at, len(self.code)):
            ch = self.code[i]
            if depth == 0 and ch in ",)=;|{}":
                return self.code[at:i]
            depth += (ch in "<([") - (ch in ")]" or (ch == ">" and self.code[i - 1] != "-"))
        return self.code[at:]

    def _names_ours(self, written: str) -> bool:
        return any(
            name in self.field_types
            or name == "Self"
            or name in self.aliases
            or self._is_pointer(name)
            for name in re.findall(_NAME, written)
        )

    def _is_pointer(self, name: str) -> bool:
        """Does type *name* give the members of another one, by ``Deref``?"""
        return any(b.trait_name == "Deref" and b.type_name == name for b in self.blocks)

    def _says(self, pattern: str) -> bool:
        """Is *pattern* in the code? Each is looked for once."""
        if pattern not in self.said:
            self.said[pattern] = re.search(pattern, self.code) is not None
        return self.said[pattern]

    def _built_type(self, at: int) -> str | None:
        """The type of the value at *at*, if ``X { .. };`` or ``X::f(..);`` is all of it."""
        value = re.compile(rf"({_NAME})\s*(?:::\s*({_NAME})\s*(?=\()|(?=\{{))").match(self.code, at)
        if value is None or (value[2] and not self._makes(value[1], value[2])):
            return None
        depth = 0
        for i in range(value.end(), len(self.code)):
            depth += (self.code[i] in "([{") - (self.code[i] in ")]}")
            if depth == 0:
                return value[1] if re.match(r"\s*;", self.code[i + 1 :]) else None
        return None

    def _makes(self, type_name: str, function: str) -> bool:
        """Does ``type_name::function`` of this file return that type itself?"""
        returns = re.compile(rf"[^{{;]*->\s*(?:Self|{type_name})\s*(?:[{{;]|\b[a-z])")
        return any(
            returns.match(self.code, start) is not None
            for block in self.blocks
            if block.type_name == type_name
            for name, start in block.members
            if name == function
        )

    # -- whether it is ours to change -----------------------------------------------------------

    def is_defined_here(self, owner: Owner) -> bool:
        """Does this file define the word as what *owner* says?"""
        kind, name = owner
        if kind == "macro":
            return self._says(rf"\bmacro_rules!\s*{self.word}\b")
        if any(name in self.aliases for _, name in self.owners):
            return False  # `impl Q for A` after `use T as Q`: which trait that is, is not read
        if kind == "trait":
            return self._says(rf"\btrait\s+{name}\b")
        if kind == "type":
            return True
        if self._is_item() or self.is_variant:
            return not self._is_in_attribute()
        if self.word[0].isupper() or self._is_imported():
            return False
        # A variable or a field: something has to declare it, or it is a function of elsewhere.
        known = self._read_variable(self.word, 0, len(self.code))
        return bool(known.rebound or known.types) or self._says(
            rf"\b(?:let|mut|ref)\s+{self.word}\b"
        )

    def _is_item(self) -> bool:
        """Is the word the name of an item outside ``impl`` and ``trait``, or a type parameter?"""
        named = rf"(?<!')\b(?:fn|struct|enum|union|trait)\s+({self.word})\b"
        valued = rf"(?<!['*])\b(?:type|const|static)\s+(?:mut\s+)?({self.word})\s*[:=;<]"
        return (
            any(
                m.start(1) not in self.defined
                for item in (named, valued)
                for m in re.finditer(item, self.code)
            )
            or re.search(rf"\bmod\s+{self.word}\s*\{{", self.code) is not None
            or self._is_parameter()
        )

    def _is_parameter(self) -> bool:
        """Is the word declared in the ``<...>`` of an item? Its bounds do not count."""
        opening = rf"\b(?:(?:fn|struct|enum|union|trait|type)\s+{_NAME}|impl)\s*<"
        for m in re.finditer(opening, self.code):
            depth, starts_one = 1, True
            for i in range(m.end(), len(self.code)):
                ch = self.code[i]
                if starts_one and i in self.in_code:
                    return True
                if not ch.isspace():
                    starts_one = depth == 1 and ch == ","
                depth += (ch in "<([") - (ch in ")]" or (ch == ">" and self.code[i - 1] != "-"))
                if depth == 0 or ch in "{;":
                    break
        return False

    def _bodies(self, kinds: str) -> list[tuple[str, int]]:
        """The name of each item of these *kinds*, and where its ``{`` is."""
        found = []
        for m in re.finditer(rf"\b(?:{kinds})\s+\$?({_NAME})", self.code):
            opening = self.brackets.body(self.code, m.end())
            if opening is not None:
                found.append((m[1], opening))
        return found

    def _field_types(self) -> set[str]:
        """The types of this file that have a field of this name."""
        field = re.compile(rf"(?<!\w){self.word}\s*:(?!:)")
        return {
            name
            for name, opening in self._bodies("struct|enum|union")
            if field.search(self.code, opening, self.brackets.close(opening))
        }

    def _is_imported(self) -> bool:
        """Is the word in a ``use``, or a ``mod`` with a file of its own?"""
        found = re.finditer(rf"\buse\s[^;]*;|\bmod\s+{_NAME}\s*;", self.code)
        return any(re.search(rf"\b{self.word}\b", m[0]) for m in found)

    def _is_variant(self) -> bool:
        """Is the word a variant of an ``enum`` of this file?"""
        openings = {opening for _, opening in self._bodies("enum")}
        return any(
            self.brackets.around(at) in openings
            and self._before(at).rstrip()[-1:] in ("{", ",", "]")  # not the `X` of `A = X`
            for at in self.in_code
        )

    def _is_in_attribute(self) -> bool:
        """Does an attribute name the item that the word is, as ``#[keyed_by(Key)]`` does?

        What ``cfg`` and ``repr`` are given is no item, and ``derive`` is given a trait or a macro.
        """
        others = "cfg|repr"
        if not self._says(rf"\b(?:trait\s+|macro_rules!\s*){self.word}\b"):
            others += "|derive"
        return self._says(rf"#!?\[\s*(?!(?:{others})\b)[^\]]*\([^\]]*(?<!\w){self.word}(?!\w)")


def _can_be_a_name(word: str) -> bool:
    vector = re.fullmatch(r"[iuf]\d+x\d+", word)  # `u8x16` is a type of the language too
    return word not in _RESERVED and vector is None and re.fullmatch(_NAME, word) is not None


def _same_name(
    text: str, line: int, character: int
) -> tuple[str, int, list[tuple[int, int]]] | None:
    """The name at *line*:*character*, its column, and the line and column of each place it stands.

    None for a keyword or a built-in type, in a string or a comment, for a name that this file does
    not define, and where the file does not tell which member a call of this name means.
    """
    lines = Lines(text)
    cursor = lines.offset(line, character)
    if cursor is None:
        return None
    while cursor > 0 and _is_word(text[cursor - 1]):  # the cursor can also be just past the name
        cursor -= 1
    end = cursor
    while end < len(text) and _is_word(text[end]):
        end += 1
    word = text[cursor:end]
    if not _can_be_a_name(word):
        return None
    names = _Names(text, word)
    places = names.places()
    if cursor not in places:
        return None
    try:
        owner = names.owner(cursor) if cursor in names.in_code else _FILE
        if owner is None or not names.is_defined_here(owner):
            return None
        same = [at for at in places if names.is_same(at, owner)]
    except _UnclearError:
        return None
    return word, lines.position(cursor)[1], [lines.position(at) for at in same]


def prepare_rename(text: str, line: int, character: int) -> Range | None:
    """The range of the name at *line*:*character*, or None if it cannot be renamed."""
    found = _same_name(text, line, character)
    if found is None:
        return None
    word, column, _ = found
    return Range(
        start=Position(line=line, character=column),
        end=Position(line=line, character=column + len(word)),
    )


def get_rename_edits(
    text: str,
    uri: str,
    line: int,
    character: int,
    new_name: str,
) -> WorkspaceEdit | None:
    """Compute a WorkspaceEdit that renames the name at *line*:*character*.

    Returns None where :func:`prepare_rename` does, and when *new_name* cannot be a name.
    """
    if not _can_be_a_name(new_name):
        return None
    found = _same_name(text, line, character)
    if found is None:
        return None
    word, _, places = found
    edits = [
        TextEdit(
            range=Range(
                start=Position(line=row, character=start),
                end=Position(line=row, character=start + len(word)),
            ),
            new_text=new_name,
        )
        for row, start in places
    ]
    return WorkspaceEdit(changes={uri: edits})
