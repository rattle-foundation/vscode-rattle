"""Tests for the hover documentation provider."""

from __future__ import annotations

from rattle_lsp.hover import HOVER_DOCS, get_hover

# ---------------------------------------------------------------------------
# Contract keywords
# ---------------------------------------------------------------------------


class TestContractKeywords:
    def test_requires_returns_markdown(self):
        result = get_hover("requires")
        assert result is not None
        assert "**requires**" in result

    def test_ensures_returns_markdown(self):
        result = get_hover("ensures")
        assert result is not None
        assert "**ensures**" in result

    def test_ghost_returns_markdown(self):
        result = get_hover("ghost")
        assert result is not None
        assert "ghost" in result.lower()

    def test_invariant_returns_markdown(self):
        result = get_hover("invariant")
        assert result is not None
        assert "invariant" in result.lower()

    def test_assert_returns_markdown(self):
        result = get_hover("assert")
        assert result is not None
        assert "assert" in result.lower()


# ---------------------------------------------------------------------------
# Function and control-flow keywords
# ---------------------------------------------------------------------------


class TestControlKeywords:
    def test_fn_returns_markdown(self):
        result = get_hover("fn")
        assert result is not None
        assert "**fn**" in result

    def test_fn_contains_code_example(self):
        result = get_hover("fn")
        assert result is not None
        assert "```rattle" in result

    def test_let_returns_markdown(self):
        result = get_hover("let")
        assert result is not None
        assert "let" in result.lower()

    def test_while_returns_markdown(self):
        result = get_hover("while")
        assert result is not None
        assert "while" in result.lower()

    def test_return_returns_markdown(self):
        result = get_hover("return")
        assert result is not None
        assert "return" in result.lower()


# ---------------------------------------------------------------------------
# Types
# ---------------------------------------------------------------------------


class TestTypes:
    def test_i32_returns_description(self):
        result = get_hover("i32")
        assert result is not None
        assert "i32" in result
        assert "32" in result

    def test_i64_returns_description(self):
        result = get_hover("i64")
        assert result is not None
        assert "i64" in result

    def test_u32_returns_description(self):
        result = get_hover("u32")
        assert result is not None
        assert "u32" in result

    def test_u64_returns_description(self):
        result = get_hover("u64")
        assert result is not None

    def test_bool_returns_description(self):
        result = get_hover("bool")
        assert result is not None
        assert "bool" in result.lower()

    def test_str_returns_description(self):
        result = get_hover("str")
        assert result is not None

    def test_usize_returns_description(self):
        result = get_hover("usize")
        assert result is not None

    def test_void_returns_description(self):
        result = get_hover("void")
        assert result is not None


# ---------------------------------------------------------------------------
# Unknown / edge cases
# ---------------------------------------------------------------------------


class TestUnknown:
    def test_unknown_word_returns_none(self):
        assert get_hover("foobar") is None

    def test_empty_string_returns_none(self):
        assert get_hover("") is None

    def test_partial_keyword_returns_none(self):
        assert get_hover("req") is None

    def test_case_sensitive_requires(self):
        # Rattle is case-sensitive; "Requires" is not a keyword.
        assert get_hover("Requires") is None


# ---------------------------------------------------------------------------
# Content quality checks
# ---------------------------------------------------------------------------


class TestContentQuality:
    def test_requires_contains_code_example(self):
        result = get_hover("requires")
        assert result is not None
        assert "```rattle" in result

    def test_ensures_contains_result_keyword(self):
        result = get_hover("ensures")
        assert result is not None
        assert "result" in result

    def test_invariant_contains_code_example(self):
        result = get_hover("invariant")
        assert result is not None
        assert "```rattle" in result

    def test_all_docs_in_hover_docs_dict(self):
        # Every entry in HOVER_DOCS must be reachable via get_hover.
        for word, doc in HOVER_DOCS.items():
            assert get_hover(word) == doc
