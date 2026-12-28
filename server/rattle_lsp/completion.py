"""Completion provider for Rattle keywords, types and snippets."""

from __future__ import annotations

from lsprotocol.types import (
    CompletionItem,
    CompletionItemKind,
    InsertTextFormat,
)

# ---------------------------------------------------------------------------
# Plain keyword completions
# ---------------------------------------------------------------------------

_KEYWORDS: list[tuple[str, str]] = [
    ("fn", "Define a function"),
    ("let", "Immutable variable binding"),
    ("mut", "Mutable modifier for let"),
    ("if", "Conditional branch"),
    ("else", "Alternative branch"),
    ("while", "Loop with condition"),
    ("for", "Iteration over range/collection"),
    ("in", "Range/collection specifier (used with for)"),
    ("return", "Early return from a function"),
    ("match", "Pattern-matching expression"),
]

_CONTRACT_KEYWORDS: list[tuple[str, str]] = [
    ("requires", "Precondition contract"),
    ("ensures", "Postcondition contract"),
    ("ghost", "Ghost variable / ghost code (erased at compile time)"),
    ("invariant", "Loop invariant contract"),
    ("assert", "Inline assertion for the prover"),
]

_TYPES: list[tuple[str, str]] = [
    ("i32", "32-bit signed integer"),
    ("i64", "64-bit signed integer"),
    ("u32", "32-bit unsigned integer"),
    ("u64", "64-bit unsigned integer"),
    ("usize", "Pointer-sized unsigned integer"),
    ("bool", "Boolean type"),
    ("str", "UTF-8 string slice"),
    ("void", "Unit / no-value return type"),
]

# ---------------------------------------------------------------------------
# Snippet completions — insertText uses VS Code snippet syntax ($1, $2, …)
# ---------------------------------------------------------------------------

_SNIPPETS: list[tuple[str, str, str, str]] = [
    # (label, detail, insertText, documentation)
    (
        "fn",
        "Function definition (snippet)",
        "fn ${1:name}(${2:params}) -> ${3:i32} {\n\t${0}\n}",
        "Insert a complete function skeleton.",
    ),
    (
        "fn_verified",
        "Verified function with contracts (snippet)",
        (
            "fn ${1:name}(${2:params}) -> ${3:i32}\n"
            "    requires ${4:true}\n"
            "    ensures ${5:result >= 0}\n"
            "{\n\t${0}\n}"
        ),
        "Insert a function skeleton with requires/ensures contracts.",
    ),
    (
        "requires",
        "Precondition contract (snippet)",
        "requires ${1:condition}",
        "Insert a requires contract annotation.",
    ),
    (
        "ensures",
        "Postcondition contract (snippet)",
        "ensures ${1:result >= 0}",
        "Insert an ensures contract annotation.",
    ),
    (
        "invariant",
        "Loop invariant (snippet)",
        "invariant ${1:condition}",
        "Insert a loop invariant annotation.",
    ),
    (
        "while_inv",
        "While loop with invariant (snippet)",
        ("while ${1:condition}\n    invariant ${2:true}\n{\n\t${0}\n}"),
        "Insert a while loop with an invariant placeholder.",
    ),
    (
        "assert",
        "Assertion (snippet)",
        "assert ${1:condition};",
        "Insert an inline assertion.",
    ),
    (
        "let",
        "Variable binding (snippet)",
        "let ${1:name}: ${2:i32} = ${3:0};",
        "Insert a typed let binding.",
    ),
    (
        "let_mut",
        "Mutable variable binding (snippet)",
        "let mut ${1:name}: ${2:i32} = ${3:0};",
        "Insert a mutable typed let binding.",
    ),
    (
        "for_range",
        "For-in range loop (snippet)",
        "for ${1:i} in ${2:0}..${3:n} {\n\t${0}\n}",
        "Insert a for-in range loop.",
    ),
]


def get_completion_items() -> list[CompletionItem]:
    """Return all completion items for the Rattle language.

    Snippets are emitted first so that plain keywords/types (emitted last)
    take precedence when callers build a by-label dict (last-wins).
    """
    items: list[CompletionItem] = []

    # Snippets — emitted first so keyword items override duplicates in by-label dicts
    for label, detail, insert_text, documentation in _SNIPPETS:
        items.append(
            CompletionItem(
                label=label,
                kind=CompletionItemKind.Snippet,
                detail=detail,
                documentation=documentation,
                insert_text=insert_text,
                insert_text_format=InsertTextFormat.Snippet,
            )
        )

    # Plain keywords
    for label, detail in _KEYWORDS:
        items.append(
            CompletionItem(
                label=label,
                kind=CompletionItemKind.Keyword,
                detail=detail,
                insert_text=label,
                insert_text_format=InsertTextFormat.PlainText,
            )
        )

    # Contract keywords
    for label, detail in _CONTRACT_KEYWORDS:
        items.append(
            CompletionItem(
                label=label,
                kind=CompletionItemKind.Keyword,
                detail=detail,
                insert_text=label,
                insert_text_format=InsertTextFormat.PlainText,
            )
        )

    # Types
    for label, detail in _TYPES:
        items.append(
            CompletionItem(
                label=label,
                kind=CompletionItemKind.TypeParameter,
                detail=detail,
                insert_text=label,
                insert_text_format=InsertTextFormat.PlainText,
            )
        )

    return items
