"""Tests for the completion provider."""

from __future__ import annotations

import pytest
from lsprotocol.types import CompletionItemKind, InsertTextFormat

from rattle_lsp.completion import get_completion_items


@pytest.fixture(scope="module")
def items():
    return get_completion_items()


@pytest.fixture(scope="module")
def labels(items):
    return {item.label for item in items}


@pytest.fixture(scope="module")
def by_label(items):
    """Dict mapping label -> item. When multiple items share a label (keyword +
    snippet), the keyword-kind item is preferred so kind assertions are stable."""
    result = {}
    for item in items:
        if item.label not in result:
            result[item.label] = item
        elif item.kind == CompletionItemKind.Keyword:
            # Prefer the keyword entry over a snippet with the same label.
            result[item.label] = item
    return result


# ---------------------------------------------------------------------------
# Basic structure
# ---------------------------------------------------------------------------


class TestBasicStructure:
    def test_returns_non_empty_list(self, items):
        assert len(items) > 0

    def test_returns_list_type(self, items):
        assert isinstance(items, list)

    def test_minimum_item_count(self, items):
        # keywords + contract kws + types + snippets — should be at least 30
        assert len(items) >= 30


# ---------------------------------------------------------------------------
# Keywords present
# ---------------------------------------------------------------------------


class TestKeywords:
    def test_fn_keyword_present(self, labels):
        assert "fn" in labels

    def test_let_keyword_present(self, labels):
        assert "let" in labels

    def test_mut_keyword_present(self, labels):
        assert "mut" in labels

    def test_if_keyword_present(self, labels):
        assert "if" in labels

    def test_while_keyword_present(self, labels):
        assert "while" in labels

    def test_return_keyword_present(self, labels):
        assert "return" in labels

    def test_match_keyword_present(self, labels):
        assert "match" in labels


# ---------------------------------------------------------------------------
# Contract keywords present
# ---------------------------------------------------------------------------


class TestContractKeywords:
    def test_requires_present(self, labels):
        assert "requires" in labels

    def test_ensures_present(self, labels):
        assert "ensures" in labels

    def test_ghost_present(self, labels):
        assert "ghost" in labels

    def test_invariant_present(self, labels):
        assert "invariant" in labels

    def test_assert_present(self, labels):
        assert "assert" in labels


# ---------------------------------------------------------------------------
# Types present
# ---------------------------------------------------------------------------


class TestTypes:
    def test_i32_present(self, labels):
        assert "i32" in labels

    def test_i64_present(self, labels):
        assert "i64" in labels

    def test_u32_present(self, labels):
        assert "u32" in labels

    def test_u64_present(self, labels):
        assert "u64" in labels

    def test_bool_present(self, labels):
        assert "bool" in labels

    def test_str_present(self, labels):
        assert "str" in labels

    def test_usize_present(self, labels):
        assert "usize" in labels

    def test_void_present(self, labels):
        assert "void" in labels


# ---------------------------------------------------------------------------
# Snippet items
# ---------------------------------------------------------------------------


class TestSnippets:
    def test_fn_snippet_present(self, items):
        snippet_items = [i for i in items if i.insert_text_format == InsertTextFormat.Snippet]
        assert len(snippet_items) > 0

    def test_requires_snippet_has_insert_text(self, items):
        requires_items = [i for i in items if i.label == "requires"]
        assert any(i.insert_text for i in requires_items)

    def test_ensures_snippet_has_insert_text(self, items):
        ensures_items = [i for i in items if i.label == "ensures"]
        assert any(i.insert_text for i in ensures_items)

    def test_fn_snippet_insert_text_contains_placeholder(self, items):
        snippet_fn = [
            i
            for i in items
            if i.label in ("fn", "fn_verified") and i.insert_text_format == InsertTextFormat.Snippet
        ]
        assert len(snippet_fn) > 0
        assert any("${" in (i.insert_text or "") for i in snippet_fn)

    def test_snippet_kind_is_snippet(self, items):
        snippet_items = [i for i in items if i.insert_text_format == InsertTextFormat.Snippet]
        for item in snippet_items:
            assert item.kind == CompletionItemKind.Snippet


# ---------------------------------------------------------------------------
# Item kind correctness
# ---------------------------------------------------------------------------


class TestItemKinds:
    def test_keyword_items_have_keyword_kind(self, items):
        # For each label, assert that at least one item with Keyword kind exists.
        keyword_labels = {"let", "mut", "if", "else", "while", "for", "return", "match"}
        keyword_item_labels = {i.label for i in items if i.kind == CompletionItemKind.Keyword}
        for label in keyword_labels:
            assert label in keyword_item_labels, f"No Keyword-kind item for label: {label}"

    def test_type_items_have_type_kind(self, items):
        type_labels = {"i32", "i64", "u32", "u64", "bool", "str"}
        type_item_labels = {i.label for i in items if i.kind == CompletionItemKind.TypeParameter}
        for label in type_labels:
            assert label in type_item_labels, f"No TypeParameter-kind item for label: {label}"

    def test_all_items_have_a_kind(self, items):
        for item in items:
            assert item.kind is not None


# ---------------------------------------------------------------------------
# Insert text
# ---------------------------------------------------------------------------


class TestInsertText:
    def test_all_items_have_insert_text(self, items):
        for item in items:
            assert item.insert_text is not None
            assert item.insert_text != ""

    def test_plain_keyword_insert_text_matches_label(self, items):
        # For plain-text keyword items the insertText should equal the label.
        keyword_items = [
            i
            for i in items
            if i.kind == CompletionItemKind.Keyword
            and i.insert_text_format == InsertTextFormat.PlainText
        ]
        for item in keyword_items:
            assert item.insert_text == item.label
