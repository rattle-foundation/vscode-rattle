"""Tests for the semantic token provider."""

from __future__ import annotations

from rattle_lsp.semantic_tokens import (
    TOKEN_MODIFIERS,
    TOKEN_TYPES,
    _classify_ident,
    encode_tokens,
)

# ---------------------------------------------------------------------------
# Token legend
# ---------------------------------------------------------------------------


class TestTokenLegend:
    def test_token_types_non_empty(self):
        assert len(TOKEN_TYPES) > 0

    def test_token_modifiers_non_empty(self):
        assert len(TOKEN_MODIFIERS) > 0

    def test_keyword_index_zero(self):
        assert TOKEN_TYPES[0] == "keyword"

    def test_function_index_two(self):
        assert TOKEN_TYPES[2] == "function"

    def test_comment_index_seven(self):
        assert TOKEN_TYPES[7] == "comment"


# ---------------------------------------------------------------------------
# _classify_ident
# ---------------------------------------------------------------------------


class TestClassifyIdent:
    def test_keyword_returns_zero(self):
        assert _classify_ident("fn") == 0
        assert _classify_ident("let") == 0
        assert _classify_ident("if") == 0

    def test_contract_keyword_returns_nine(self):
        assert _classify_ident("requires") == 9
        assert _classify_ident("ensures") == 9
        assert _classify_ident("invariant") == 9

    def test_type_returns_one(self):
        assert _classify_ident("i32") == 1
        assert _classify_ident("bool") == 1
        assert _classify_ident("str") == 1

    def test_unknown_returns_none(self):
        assert _classify_ident("my_var") is None
        assert _classify_ident("foo") is None


# ---------------------------------------------------------------------------
# encode_tokens
# ---------------------------------------------------------------------------


class TestEncodeTokens:
    def test_empty_input(self):
        assert encode_tokens("") == []

    def test_single_keyword(self):
        data = encode_tokens("fn")
        # [deltaLine, deltaStartChar, length, tokenType, tokenModifiers]
        assert len(data) == 5
        assert data[0] == 0  # deltaLine
        assert data[1] == 0  # deltaStartChar
        assert data[2] == 2  # length of "fn"
        assert data[3] == 0  # keyword type

    def test_function_definition(self):
        data = encode_tokens("fn main() {}")
        # Should have at least: fn (keyword) + main (function def)
        assert len(data) >= 10  # at least 2 tokens

    def test_fn_def_name_has_modifiers(self):
        data = encode_tokens("fn main() {}")
        # Find the function name token (type index 2)
        tokens = [data[i : i + 5] for i in range(0, len(data), 5)]
        fn_name_tokens = [t for t in tokens if t[3] == 2]
        assert len(fn_name_tokens) == 1
        assert fn_name_tokens[0][4] == 0b011  # declaration + definition

    def test_comment_token(self):
        data = encode_tokens("// hello")
        tokens = [data[i : i + 5] for i in range(0, len(data), 5)]
        comment_tokens = [t for t in tokens if t[3] == 7]
        assert len(comment_tokens) == 1

    def test_string_token(self):
        data = encode_tokens('"hello"')
        tokens = [data[i : i + 5] for i in range(0, len(data), 5)]
        string_tokens = [t for t in tokens if t[3] == 6]
        assert len(string_tokens) == 1

    def test_number_token(self):
        data = encode_tokens("let x = 42;")
        tokens = [data[i : i + 5] for i in range(0, len(data), 5)]
        number_tokens = [t for t in tokens if t[3] == 5]
        assert len(number_tokens) == 1

    def test_contract_keyword_token(self):
        data = encode_tokens("requires true")
        tokens = [data[i : i + 5] for i in range(0, len(data), 5)]
        macro_tokens = [t for t in tokens if t[3] == 9]
        assert len(macro_tokens) == 1

    def test_delta_encoding_multiline(self):
        data = encode_tokens("fn\nlet")
        tokens = [data[i : i + 5] for i in range(0, len(data), 5)]
        assert len(tokens) == 2
        # Second token should have deltaLine=1
        assert tokens[1][0] == 1

    def test_delta_encoding_same_line(self):
        data = encode_tokens("fn let")
        tokens = [data[i : i + 5] for i in range(0, len(data), 5)]
        assert len(tokens) == 2
        # Both on line 0, second has deltaLine=0
        assert tokens[1][0] == 0
        # deltaStartChar should be > 0
        assert tokens[1][1] > 0

    def test_type_in_source(self):
        data = encode_tokens("let x: i32 = 0;")
        tokens = [data[i : i + 5] for i in range(0, len(data), 5)]
        type_tokens = [t for t in tokens if t[3] == 1]
        assert len(type_tokens) == 1
