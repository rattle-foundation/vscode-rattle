"""Tests for the rename provider."""

from __future__ import annotations

import time

import pytest

from rattle_lsp.rename import get_rename_edits, prepare_rename

URI = "file:///test.rt"


# ---------------------------------------------------------------------------
# prepare_rename
# ---------------------------------------------------------------------------


class TestPrepareRename:
    def test_valid_identifier(self):
        src = "let foo = 42;"
        result = prepare_rename(src, 0, 4)
        assert result is not None
        assert result.start.character == 4
        assert result.end.character == 7

    def test_keyword_not_renamable(self):
        src = "let foo = 42;"
        result = prepare_rename(src, 0, 0)
        assert result is None

    def test_type_not_renamable(self):
        src = "let x: i32 = 0;"
        result = prepare_rename(src, 0, 7)
        assert result is None

    def test_contract_keyword_not_renamable(self):
        src = "requires true"
        result = prepare_rename(src, 0, 0)
        assert result is None

    def test_not_on_identifier(self):
        src = "let x = 42;"
        # Position 8 is '=' sign, position 11 is ';'
        result = prepare_rename(src, 0, 11)
        assert result is None


# ---------------------------------------------------------------------------
# get_rename_edits — basic
# ---------------------------------------------------------------------------


class TestGetRenameEdits:
    def test_rename_variable(self):
        src = "let foo = 1;\nlet bar = foo;"
        result = get_rename_edits(src, URI, 0, 4, "baz")
        assert result is not None
        assert URI in result.changes
        edits = result.changes[URI]
        assert len(edits) == 2
        for edit in edits:
            assert edit.new_text == "baz"

    def test_rename_function(self):
        src = "fn foo() {}\nfoo()"
        result = get_rename_edits(src, URI, 0, 3, "bar")
        assert result is not None
        edits = result.changes[URI]
        assert len(edits) == 2

    def test_cannot_rename_keyword(self):
        src = "let x = 42;"
        result = get_rename_edits(src, URI, 0, 0, "var")
        assert result is None

    def test_invalid_new_name(self):
        src = "let foo = 1;"
        result = get_rename_edits(src, URI, 0, 4, "123bad")
        assert result is None

    def test_invalid_new_name_special_chars(self):
        src = "let foo = 1;"
        result = get_rename_edits(src, URI, 0, 4, "foo bar")
        assert result is None

    def test_rename_preserves_positions(self):
        src = "let x = 1;\nlet y = x;\nlet z = x;"
        result = get_rename_edits(src, URI, 0, 4, "a")
        assert result is not None
        edits = result.changes[URI]
        lines = {e.range.start.line for e in edits}
        assert lines == {0, 1, 2}

    def test_empty_source(self):
        result = get_rename_edits("", URI, 0, 0, "foo")
        assert result is None

    def test_rename_does_not_affect_substrings(self):
        src = "let foo = 1;\nlet foobar = foo;"
        result = get_rename_edits(src, URI, 0, 4, "baz")
        assert result is not None
        edits = result.changes[URI]
        # Only exact "foo" matches, not "foobar"
        for edit in edits:
            assert edit.new_text == "baz"
        # "foobar" at line 1 col 4 should NOT be renamed
        renamed_positions = [(e.range.start.line, e.range.start.character) for e in edits]
        assert (1, 4) not in renamed_positions


# ---------------------------------------------------------------------------
# Scope awareness — strings, comments, char literals
# ---------------------------------------------------------------------------


class TestRenameSkipsNonCode:
    """AlxcBTW bug #4: rename of ``A::new`` must not change strings/comments."""

    def test_skips_string_literal(self):
        src = 'let new = 1;\nlet s = "new";'
        result = get_rename_edits(src, URI, 0, 4, "create")
        assert result is not None
        edits = result.changes[URI]
        # Only the code occurrence on line 0, not the string on line 1
        assert len(edits) == 1
        assert edits[0].range.start.line == 0

    def test_skips_line_comment(self):
        src = "let new = 1;\n// new"
        result = get_rename_edits(src, URI, 0, 4, "create")
        assert result is not None
        edits = result.changes[URI]
        assert len(edits) == 1
        assert edits[0].range.start.line == 0

    def test_skips_block_comment(self):
        src = "let new = 1;\n/* new */"
        result = get_rename_edits(src, URI, 0, 4, "create")
        assert result is not None
        edits = result.changes[URI]
        assert len(edits) == 1

    def test_skips_char_literal(self):
        check("let ^n = 1;\nlet c = 'n';", "let made = 1;\nlet c = 'n';")


# ---------------------------------------------------------------------------
# Scope awareness — impl boundaries
# ---------------------------------------------------------------------------


class TestRenameImplBoundaries:
    """AlxcBTW bug #4: renaming ``A::new`` must not touch ``B::new``."""

    IMPLS_SRC = (
        "struct A { x: u32 }\n"
        "struct B { x: u32 }\n"
        "\n"
        "impl A {\n"
        "    fn new(x: u32) -> A { A { x } }\n"
        "    fn get(&self) -> u32 { self.x }\n"
        "}\n"
        "\n"
        "impl B {\n"
        "    fn new(x: u32) -> B { B { x } }\n"
        "    fn get(&self) -> u32 { self.x + 1 }\n"
        "}\n"
        "\n"
        "fn main() {\n"
        "    let a = A::new(1);\n"
        "    let b = B::new(2);\n"
        '    let s = "new";\n'
        "    // new\n"
        '    println!("{} {}", a.get(), b.get());\n'
        "}\n"
    )

    def test_rename_new_in_one_impl_does_not_touch_the_other(self):
        # Cursor on "new" at line 4 (inside impl A)
        result = get_rename_edits(self.IMPLS_SRC, URI, 4, 7, "create")
        assert result is not None
        edits = result.changes[URI]
        # Should rename "new" in impl A (line 4) but NOT "new" in impl B (line 9)
        renamed_lines = {e.range.start.line for e in edits}
        assert 4 in renamed_lines
        assert 9 not in renamed_lines

    def test_rename_does_not_touch_string_or_comment(self):
        # Cursor on "new" at line 4 (inside impl A)
        result = get_rename_edits(self.IMPLS_SRC, URI, 4, 7, "create")
        assert result is not None
        edits = result.changes[URI]
        renamed_lines = {e.range.start.line for e in edits}
        # Line 16 is the string "new", line 17 is the comment // new
        assert 16 not in renamed_lines
        assert 17 not in renamed_lines


# ---------------------------------------------------------------------------
# The renamed text as a whole
# ---------------------------------------------------------------------------


def renamed(marked: str, new_name: str = "made") -> str | None:
    """*marked* after a rename at the `^`, or None when the rename is refused."""
    at = marked.index("^")
    src = marked.replace("^", "", 1)
    lines = src[:at].splitlines(keepends=True) or [""]
    line, column = (len(lines), 0) if lines[-1].endswith("\n") else (len(lines) - 1, len(lines[-1]))
    result = get_rename_edits(src, URI, line, column, new_name)
    if result is None:
        return None
    rows = src.splitlines(keepends=True)
    for e in sorted(
        result.changes[URI], key=lambda e: (e.range.start.line, -e.range.start.character)
    ):
        row = rows[e.range.start.line]
        rows[e.range.start.line] = (
            row[: e.range.start.character] + e.new_text + row[e.range.end.character :]
        )
    return "".join(rows)


def check(marked: str, expected: str, new_name: str = "made") -> None:
    """The same with LF and with CRLF."""
    assert renamed(marked, new_name) == expected
    assert renamed(marked.replace("\n", "\r\n"), new_name) == expected.replace("\n", "\r\n")


class TestRenameMembers:
    """`impls.rt` of vscode-rattle's `test/cases/`, and what else names a member."""

    TWO = (
        "impl A {{\n    fn {0}(x: u32) -> A {{ A {{ x }} }}\n    fn {1}(&self) -> u32 {{ self.x }}\n}}\n"
        "impl B {{\n    fn {2}(x: u32) -> B {{ B {{ x }} }}\n    fn {3}(&self) -> u32 {{ self.x + 1 }}\n}}\n"
        "fn main() {{\n    let a = A::{4}(1);\n    let b = B::{5}(2);\n"
        '    let s = "new";\n    // new get\n    println!("{{}} {{}}", a.{6}(), b.{7}());\n}}\n'
    )

    @pytest.mark.parametrize("cursor", [0, 4])
    def test_a_function_and_its_calls(self, cursor):
        names = ["new", "get", "new", "get", "new", "new", "get", "get"]
        marked = [("^" if i == cursor else "") + n for i, n in enumerate(names)]
        after = ["made" if i in (0, 4) else n for i, n in enumerate(names)]
        check(self.TWO.format(*marked), self.TWO.format(*after))

    @pytest.mark.parametrize("cursor", [3, 7])
    def test_a_method_and_its_calls(self, cursor):
        names = ["new", "get", "new", "get", "new", "new", "get", "get"]
        marked = [("^" if i == cursor else "") + n for i, n in enumerate(names)]
        after = ["made" if i in (3, 7) else n for i, n in enumerate(names)]
        check(self.TWO.format(*marked), self.TWO.format(*after))

    def test_self(self):
        check(
            "impl A {\n    fn ^get(&self) {}\n    fn all(&self) { self.get(); Self::get(self) }\n}\n",
            "impl A {\n    fn made(&self) {}\n    fn all(&self) { self.made(); Self::made(self) }\n}\n",
        )

    def test_two_blocks_of_one_type(self):
        check(
            "impl A { fn ^f() {} }\nimpl A { fn g() { A::f() } }",
            "impl A { fn made() {} }\nimpl A { fn g() { A::made() } }",
        )

    def test_a_trait_goes_with_its_impls(self):
        check(
            "trait T { fn ^f(&self); }\nimpl T for A { fn f(&self) {} }\nimpl B { fn f(&self) {} }\nfn g(a: &A, b: B) { a.f(); b.f(); A::f(a) }",
            "trait T { fn made(&self); }\nimpl T for A { fn made(&self) {} }\nimpl B { fn f(&self) {} }\nfn g(a: &A, b: B) { a.made(); b.f(); A::made(a) }",
        )

    def test_generics(self):
        check(
            "impl<'a, F: Fn(u8) -> u8> A<'a, F> where F: Copy { fn ^f() {} }\nimpl B<u8> { fn f() {} }\nfn g() { A::f() }",
            "impl<'a, F: Fn(u8) -> u8> A<'a, F> where F: Copy { fn made() {} }\nimpl B<u8> { fn f() {} }\nfn g() { A::made() }",
        )

    def test_a_variable_is_not_the_member(self):
        check(
            "impl A { fn len(&self) {} }\nfn g(a: A) { let ^len = 1; a.len(); len }",
            "impl A { fn len(&self) {} }\nfn g(a: A) { let made = 1; a.len(); made }",
        )

    def test_a_variable_is_not_a_method_of_elsewhere(self):
        check(
            "fn g(v: Vec<u8>) { let ^len = v.len(); Vec::len(len) }",
            "fn g(v: Vec<u8>) { let made = v.len(); Vec::len(made) }",
        )

    @pytest.mark.parametrize(
        "marked",
        [
            "impl A { fn ^get(&self) {} }\nfn g() { find().get() }",
            "impl A { fn ^get(&self) {} }\nfn g(p: P) { p.a.get() }",
            "impl A { fn new() -> Option<A> {} fn ^get(&self) {} }\nfn g() { let a = A::new(); a.get() }",
            "impl A { fn new() -> A {} fn ^get(&self) {} }\nfn g() { let a = A::new().other(); a.get() }",
            "impl A { fn ^get(&self) {} }\nfn g(a: A) { for a in all() { a.get() } }",
            "impl A { fn ^get(&self) {} }\nfn g(a: A) { if let Some(a) = one() { a.get() } }",
            "impl A { fn ^get(&self) {} }\nfn g(a: A) { all(|a| a.get()) }",
            "impl A { fn ^get(&self) {} }\nfn g() { <A as T>::get() }",
            "trait T { fn ^get(); }\nfn g<X: T>() { X::get() }",
        ],
    )
    def test_nothing_is_renamed_when_a_call_is_unclear(self, marked):
        assert renamed(marked) is None

    @pytest.mark.parametrize("marked", ["fn g(v: V) { v.^len() }", "fn g() { Vec::^new() }"])
    def test_a_member_of_elsewhere_is_refused(self, marked):
        assert renamed(marked) is None


class TestRenameText:
    def test_format_arguments(self):
        check(
            'fn g(^n: u8, w: u8) { println!("{n} {n:>3} {{n}} {:n$} n {w}", n); let s = "{n}"; }',
            'fn g(made: u8, w: u8) { println!("{made} {made:>3} {{n}} {:made$} n {w}", made); let s = "{n}"; }',
        )

    def test_from_a_format_argument(self):
        check('fn g(n: u8) { println!("{^n}") }', 'fn g(made: u8) { println!("{made}") }')

    @pytest.mark.parametrize(
        "aside",
        [
            '"a \\" n"', 'r"n\\"', 'r#"n " n"#', "'\"'", "'n'", "b'n'", "'\\''", "'{'",
            "/* n /* n */ n */", "// n \" n", "/* n\n n { */",
        ],
    )  # fmt: skip
    def test_what_is_not_code(self, aside):
        check(f"fn g(^n: u8) {{ f({aside}\n); n }}", f"fn g(made: u8) {{ f({aside}\n); made }}")

    def test_comments_of_antt(self):
        check(
            "fn g(^n: u8)\n    ensures a {\n        -- n { fn n() {\n        {- n {- n -} n -} n\n    }\n{ n - -1; n--1 }",
            "fn g(made: u8)\n    ensures a {\n        -- n { fn n() {\n        {- n {- n -} n -} made\n    }\n{ made - -1; made--1 }",
        )

    def test_a_lifetime_opens_no_literal(self):
        check(
            "fn g<'a, 'b>(^n: &'a u8, m: &'b u8) { n }",
            "fn g<'a, 'b>(made: &'a u8, m: &'b u8) { made }",
        )

    @pytest.mark.parametrize("marked", ['let n = "^n";', "let n = 1; // ^n"])
    def test_a_cursor_outside_code_is_refused(self, marked):
        assert renamed(marked) is None

    def test_braces_outside_code_do_not_end_a_block(self):
        check(
            "impl A {\n    fn f() { '}'; \"}}\"; } // }\n    fn ^g() {}\n}\nimpl B { fn g() {} }",
            "impl A {\n    fn f() { '}'; \"}}\"; } // }\n    fn made() {}\n}\nimpl B { fn g() {} }",
        )


class TestRenameElsewhere:
    """A name that the file does not define stays: the rename would leave a program that does not compile."""

    @pytest.mark.parametrize(
        "marked",
        [
            "fn g() { ^println!(); }",
            "fn g(x: ^Vec<u8>) {}",
            "use std::hint::^black_box;\nfn g() { black_box(1) }",
            "use a::b;\nfn g() { ^b(1); let c = b; }",
            "mod ^shapes;\nfn g() { shapes::f() }",
            "fn g() { ^drop(1) }",
            "fn g<T: ^Ord>(x: T) {}",
            "fn g<I: Iterator<^Item = u8>>(x: I) {}",
            "struct Log(&'static ^Atomic);",
            "impl ^Drop for A { fn drop(&mut self) {} }",
            "impl Drop for A { fn ^drop(&mut self) {} }",
            "#[^total]\nfn g() {}",
            "fn ^main() {}",
            "fn g(x: ^u8x16) {}",
            "macro_rules! m { ($^v:expr) => { $v } }",
            "macro_rules! m { ($v:^expr) => { 1 } }\nfn g(expr: u8) {}",
            "macro_rules! m { ($t:ty) => { $t::f() } }\nimpl A { fn ^f() {} }",
            "trait P { type ^Out; }\nfn g(x: &dyn P<Out = u8>) {}",
            "use std::fmt;\nimpl fmt::Show for A { fn fmt() -> ^fmt::R {} }",
        ],
    )
    def test_refused(self, marked):
        assert renamed(marked) is None
        src = marked.replace("^", "", 1)
        line = marked[: marked.index("^")].count("\n")
        column = marked.index("^") - (marked.rfind("\n", 0, marked.index("^")) + 1)
        assert prepare_rename(src, line, column) is None

    @pytest.mark.parametrize(
        "new_name", ["fn", "u8", "u8x16", "main", "Self", "_", "a b", "1a", "", "a\n"]
    )
    def test_a_new_name_that_is_none(self, new_name):
        assert renamed("fn g(^n: u8) {}", new_name) is None

    @pytest.mark.parametrize(
        ("marked", "expected"),
        [
            (
                "macro_rules! ^m { () => {} }\nfn g(m: u8) { m!(); m != 1 }",
                "macro_rules! made { () => {} }\nfn g(m: u8) { made!(); m != 1 }",
            ),
            (
                "struct ^P { x: u8 }\nfn g(p: P) -> P { P { x: 1 } }",
                "struct made { x: u8 }\nfn g(p: made) -> made { made { x: 1 } }",
            ),
            (
                "enum C { ^Red(u8), Blue }\nfn g() { C::Red(1) }",
                "enum C { made(u8), Blue }\nfn g() { C::made(1) }",
            ),
            (
                "mod m { fn ^f() {} }\nfn g() { m::f(); self::m::f() }",
                "mod m { fn made() {} }\nfn g() { m::made(); self::m::made() }",
            ),
            (
                "fn g<A: Fn(u8) -> u8, ^B: Ord>(x: B) {}",
                "fn g<A: Fn(u8) -> u8, made: Ord>(x: made) {}",
            ),
            (
                "impl T for u8 as K { fn g(^n: u8) { n } }",
                "impl T for u8 as K { fn g(made: u8) { made } }",
            ),
            ("#[total]\nfn g(^total: u8) { total }", "#[total]\nfn g(made: u8) { made }"),
            ("fn g(^b: u8) { f(b'x', b\"b\", b) }", "fn g(made: u8) { f(b'x', b\"b\", made) }"),
        ],
    )
    def test_defined_here(self, marked, expected):
        check(marked, expected)

    @pytest.mark.parametrize(
        ("marked", "expected"),
        [
            # A field of something of another file is not the variable of that name.
            ("fn g(^start: u8, r: R) { r.start; start }", "fn g(made: u8, r: R) { r.start; made }"),
            (
                "struct R { start: u8 }\nfn g(r: R) { r.^start }",
                "struct R { made: u8 }\nfn g(r: R) { r.made }",
            ),
            ("fn g(^raw: u8) { &raw const raw }", "fn g(made: u8) { &raw const made }"),
        ],
    )
    def test_fields(self, marked, expected):
        check(marked, expected)

    def test_field_of_elsewhere(self):
        assert renamed("fn g(start: u8, r: R) { r.^start }") is None


class TestRenamePositions:
    def test_columns_count_utf16_units(self):
        # U+1D4C1 is one character and two units.
        src = 'fn g(n: u8) { f("\U0001d4c1", n) }'
        result = get_rename_edits(src, "u", 0, 5, "made")
        assert [e.range.start.character for e in result.changes["u"]] == [5, 22]
        assert prepare_rename(src, 0, 22).start.character == 22

    def test_only_line_ends_end_a_line(self):
        src = "// a\x0cb\u2028c\nfn g(n: u8) { n }"
        result = get_rename_edits(src, "u", 1, 5, "made")
        starts = [(e.range.start.line, e.range.start.character) for e in result.changes["u"]]
        assert starts == [(1, 5), (1, 14)]

    def test_cursor_just_past_the_name(self):
        assert prepare_rename("fn g(abc: u8) {}", 0, 8).start.character == 5

    def test_past_the_end(self):
        assert prepare_rename("fn g() {}", 7, 0) is None
        assert prepare_rename("", 0, 0) is None

    def test_the_cursor_counts_utf16_units_too(self):
        src = 'fn g(n: u8) { f("\U0001d4c1\U0001d4c1\U0001d4c1", n) }'
        assert prepare_rename(src, 0, 26).start.character == 26


class TestRenameTwoAnswers:
    @pytest.mark.parametrize(
        "marked",
        [
            # Two traits give A an `f`.
            "trait T { fn ^f(); }\ntrait U { fn f(); }\n"
            "impl T for A { fn f() {} }\nimpl U for A { fn f() {} }\nfn g() { A::f() }",
            # Two variables of one name.
            "impl A { fn ^get(&self) {} }\nimpl B { fn get(&self) {} }\n"
            "fn g() { let a: A = x(); let a: B = y(); a.get() }",
        ],
    )
    def test_refused(self, marked):
        assert renamed(marked) is None


A_AND_B = "impl A { fn ^get(&self) {} }\nimpl B { fn get(&self) {} }\n"


class TestRenameHarderText:
    @pytest.mark.parametrize(
        ("marked", "expected"),
        [
            (
                "impl A { pub const fn ^new() -> A { A } }\n"
                "impl B { const fn new() {} }\nfn g() { A::new() }",
                "impl A { pub const fn made() -> A { A } }\n"
                "impl B { const fn new() {} }\nfn g() { A::made() }",
            ),
            (
                "impl A { fn f<const ^N: usize>() -> usize { N } }",
                "impl A { fn f<const made: usize>() -> usize { made } }",
            ),
            (
                "struct ^P; impl A { fn f(p: *const P) {} }",
                "struct made; impl A { fn f(p: *const made) {} }",
            ),
            (
                "enum C { ^Red, Blue }\nimpl C { fn f() -> C { Self::Red } }",
                "enum C { made, Blue }\nimpl C { fn f() -> C { Self::made } }",
            ),
            (
                "enum E<T> { ^V(T) }\nfn g() { E::<u8>::V(1) }",
                "enum E<T> { made(T) }\nfn g() { E::<u8>::made(1) }",
            ),
            (
                "trait T { fn ^f(&self); }\nimpl T for [u8; 4] { fn f(&self) {} }",
                "trait T { fn made(&self); }\nimpl T for [u8; 4] { fn made(&self) {} }",
            ),
            (
                "pub(crate) trait T { fn ^f(&self); }\n"
                "macro_rules! m { ($t:ty) => { $(impl T for $t { fn f(&self) {} })* } }",
                "pub(crate) trait T { fn made(&self); }\n"
                "macro_rules! m { ($t:ty) => { $(impl T for $t { fn made(&self) {} })* } }",
            ),
            (
                "struct S { ^start: u8 }\nfn g(s: S, r: a::Range<u8>) { s.start + r.start }",
                "struct S { made: u8 }\nfn g(s: S, r: a::Range<u8>) { s.made + r.start }",
            ),
            (
                "struct S { ^x: u8 }\nfn g(s: Box<S>, t: u8) { s.x; s.y.x }",
                "struct S { made: u8 }\nfn g(s: Box<S>, t: u8) { s.made; s.y.made }",
            ),
            (
                "struct S { ^x: u8 }\ntype R = S;\nfn g(s: R) { s.x }",
                "struct S { made: u8 }\ntype R = S;\nfn g(s: R) { s.made }",
            ),
            (
                "struct F<G: Fn(u8) -> u8> { ^x: G }\nfn g(a: F<H>) { a.x }",
                "struct F<G: Fn(u8) -> u8> { made: G }\nfn g(a: F<H>) { a.made }",
            ),
            (
                'fn g(^a: u8) { println!("\\u{a} {a}"); println!(r"\\u{a}"); }',
                'fn g(made: u8) { println!("\\u{a} {made}"); println!(r"\\u{made}"); }',
            ),
            ('fn g(^c: u8) { c"hi"; cr"hi"; c }', 'fn g(made: u8) { c"hi"; cr"hi"; made }'),
            ('fn g(^c: u8) { cr"\\"; c }', 'fn g(made: u8) { cr"\\"; made }'),
            (
                "struct S { ^start: usize }\nfn g(s: S, r: Range<usize>) { s.start + r.start; 1 as usize }",
                "struct S { made: usize }\nfn g(s: S, r: Range<usize>) { s.made + r.start; 1 as usize }",
            ),
            *(
                (
                    f"struct S {{ ^x: u8 }}\nfn g(s: u8) {{ {body} }}".replace("@", "x"),
                    f"struct S {{ made: u8 }}\nfn g(s: u8) {{ {body} }}".replace("@", "made"),
                )
                for body in (
                    "h(|s| s.@)",
                    "let s = S { @: s }; s.@",
                    "let s = mk(s); s.@",
                    "for s in q { s.@ }",
                    "match q { Some(s) => s.@ }",
                )
            ),
            (
                "struct S { ^x: u8 }\nimpl Deref for W { fn deref(&self) {} }\nfn g(w: W) { w.x }",
                "struct S { made: u8 }\nimpl Deref for W { fn deref(&self) {} }\nfn g(w: W) { w.made }",
            ),
            (
                A_AND_B + "fn g(a: A) { fn h(b: B) { b.get() } a.get() }",
                A_AND_B.replace("^get", "made") + "fn g(a: A) { fn h(b: B) { b.get() } a.made() }",
            ),
            (
                A_AND_B + "fn f(a: B) {}\nfn g(a: A) { fn h() {} a.get() }",
                A_AND_B.replace("^get", "made")
                + "fn f(a: B) {}\nfn g(a: A) { fn h() {} a.made() }",
            ),
            ("fn g() { for &^n in &a { n } }", "fn g() { for &made in &a { made } }"),
            ("fn g() { for mut ^n in a { n } }", "fn g() { for mut made in a { made } }"),
            ("fn g() { let [^n, _m] = a; n }", "fn g() { let [made, _m] = a; made }"),
            (
                "trait W { const ^BITS: u8; }\nimpl W for u8 as Short { const BITS: u8 = 1; }\n"
                "fn g() { Short::BITS }",
                "trait W { const made: u8; }\nimpl W for u8 as Short { const made: u8 = 1; }\n"
                "fn g() { Short::made }",
            ),
            (
                "#[derive(Clone, Debug)]\nenum T { ^Debug }\nfn g() { T::Debug }",
                "#[derive(Clone, Debug)]\nenum T { made }\nfn g() { T::made }",
            ),
            ("#[cfg(test)]\nmod m {}\nfn ^test() {}", "#[cfg(test)]\nmod m {}\nfn made() {}"),
            ("#[repr(C)]\nstruct S<^C> { x: C }", "#[repr(C)]\nstruct S<made> { x: made }"),
            ("fn g(^r: u8) { r#match(r) }", "fn g(made: u8) { r#match(made) }"),
            (
                "mod shapes;\nfn ^area() {}\nfn g() { shapes::area(); area() }",
                "mod shapes;\nfn made() {}\nfn g() { shapes::area(); made() }",
            ),
            (
                "mod m { fn f(^n: u8) -> u8 { let k = n; k } }",
                "mod m { fn f(made: u8) -> u8 { let k = made; k } }",
            ),
            (
                "macro_rules! m { ($x:expr) => { $x } }\nfn g() { let ^x = 1; m!(x) }",
                "macro_rules! m { ($x:expr) => { $x } }\nfn g() { let made = 1; m!(made) }",
            ),
            (
                "impl A { fn len(&self) {} }\nfn g(v: &[u8]) { let ^len = v.len(); len }",
                "impl A { fn len(&self) {} }\nfn g(v: &[u8]) { let made = v.len(); made }",
            ),
            ("fn g<'a>(^a: &'a u8) { a }", "fn g<'a>(made: &'a u8) { made }"),
            (
                "fn ^f() {}\nmod m { fn g() { super::f(); crate::f() } }",
                "fn made() {}\nmod m { fn g() { super::made(); crate::made() } }",
            ),
            ('fn g(^n: u8) { n; "never closed', 'fn g(made: u8) { made; "never closed'),
        ],
    )
    def test_renamed(self, marked, expected):
        check(marked, expected)

    @pytest.mark.parametrize(
        "marked",
        [
            "fn f(p: *const ^Vec<u8>) {}",
            "fn f()\n    ^spec { x }\n{}",
            "fn g(len: u8) { v.^len(); len }",
            "use std::u8::MAX;\nenum E { A = ^MAX }",
            "trait ^Key {}\n#[keyed_by(Key)]\nstruct S;",
            "use std::mem::*;\nfn g() { Some(1).map(^drop) }",
            "setter!(a, ^b, 1);",
            "trait ^Show {}\n#[derive(Clone, Show)]\nstruct S;",
            A_AND_B + "fn g(a: A) { let [a, b] = h(); a.get() }",
            A_AND_B + "fn g(a: A) { for &a in h() { a.get() } }",
            A_AND_B + "fn g(a: A) { for mut a in h() { a.get() } }",
            "use a::b;\nfn g() { let ^b = 1; b }",
            "use T as Q;\ntrait T { fn ^f(); }\nimpl Q for A { fn f() {} }",
            "trait Tr { fn ^f(&self); }\nimpl<B: Tr, T: Hold<B>> Tr for T { fn f(&self) {} }\n"
            "fn g(a: A) { a.f() }",
            "enum C { ^Red }\nmacro_rules! m { ($t:ty) => { $t::Red } }",
            # each of these calls the method that is renamed, or may
            "trait T { fn ^f(&self); }\nimpl<X> T for X { fn f(&self) {} }\nfn g(a: A) { a.f() }",
            "trait T { fn ^f(&self); }\n"
            "macro_rules! m { ($t:ty) => { impl T for $t { fn f(&self) {} } } }\n"
            "fn g(a: u8) { a.f() }",
            "impl A { fn ^new() {} }\ntype B = A;\nfn g() { B::new() }",
            "impl B { fn ^get(&self) {} }\nimpl Deref for A { fn deref(&self) {} }\n"
            "fn g(a: A) { a.get() }",
            "enum C { ^Red }\nuse C as D;\nfn g() { D::Red }",
            A_AND_B + "fn g(a: A) { match b { a => a.get() } }",
            A_AND_B + "fn g(a: A) { match b { a if x => a.get() } }",
            A_AND_B + "fn g(a: A) { |(a, _b): (B, u8)| a.get() }",
            A_AND_B + "fn g(a: A) { |a| a.get() }",
            A_AND_B + "fn g(a: A) { let (a, b) = h(); a.get() }",
            A_AND_B + "fn g(a: A) { if let Some(a) = h() { a.get() } }",
            A_AND_B + "fn g(a: A) { let S { a } = h(); a.get() }",
            A_AND_B + "fn g(a: A) { for a in h() { a.get() } }",
            A_AND_B + "fn g(a: A) { for (i, a) in h() { a.get() } }",
        ],
    )
    def test_refused(self, marked):
        assert renamed(marked) is None

    def test_a_use_is_no_pattern(self):
        check(
            A_AND_B + "fn g(a: A) { f(a); v[a] = 1; if x || a.get() || y { a.get() } }",
            A_AND_B.replace("^get", "made")
            + "fn g(a: A) { f(a); v[a] = 1; if x || a.made() || y { a.made() } }",
        )

    def test_a_carriage_return_alone_ends_a_line(self):
        result = get_rename_edits("struct A;\rfn g(n: u8) {}", URI, 1, 5, "made")
        assert result is not None
        assert result.changes[URI][0].range.start.line == 1

    @pytest.mark.parametrize(
        "text",
        [
            "const T: &[&str] = &[" + '"a", ' * 16000 + "];",
            "fn f(" + "x: impl T, " * 8000 + ") {}",
            "impl A {\n" * 4000,
            "impl A { fn n(&self) {} }\nfn g(a: A) { " + "a.n(); " * 4000 + "}",
            "enum E { A }\nimpl A { fn n() {} }\nfn g() { " + "X::n(); " * 4000 + "}",
        ],
    )
    def test_long_text_takes_no_long_time(self, text):
        start = time.monotonic()
        get_rename_edits("fn g(n: u8) {}\n" + text, URI, 0, 5, "made")
        assert time.monotonic() - start < 5
