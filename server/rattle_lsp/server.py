"""Rattle Language Server — entry point and feature handlers."""

from __future__ import annotations

import os
import shutil
import subprocess
import threading
import urllib.parse
from pathlib import Path

from lsprotocol.types import (
    TEXT_DOCUMENT_CODE_ACTION,
    TEXT_DOCUMENT_COMPLETION,
    TEXT_DOCUMENT_DEFINITION,
    TEXT_DOCUMENT_DID_CHANGE,
    TEXT_DOCUMENT_DID_OPEN,
    TEXT_DOCUMENT_DID_SAVE,
    TEXT_DOCUMENT_DOCUMENT_HIGHLIGHT,
    TEXT_DOCUMENT_DOCUMENT_SYMBOL,
    TEXT_DOCUMENT_FOLDING_RANGE,
    TEXT_DOCUMENT_FORMATTING,
    TEXT_DOCUMENT_HOVER,
    TEXT_DOCUMENT_INLAY_HINT,
    TEXT_DOCUMENT_PREPARE_RENAME,
    TEXT_DOCUMENT_REFERENCES,
    TEXT_DOCUMENT_RENAME,
    TEXT_DOCUMENT_SELECTION_RANGE,
    TEXT_DOCUMENT_SEMANTIC_TOKENS_FULL,
    TEXT_DOCUMENT_SIGNATURE_HELP,
    WORKSPACE_SYMBOL,
    CodeAction,
    CodeActionParams,
    CompletionList,
    CompletionParams,
    DefinitionParams,
    DidChangeTextDocumentParams,
    DidOpenTextDocumentParams,
    DidSaveTextDocumentParams,
    DocumentFormattingParams,
    DocumentHighlight,
    DocumentHighlightParams,
    DocumentSymbol,
    DocumentSymbolParams,
    FoldingRange,
    FoldingRangeParams,
    Hover,
    HoverParams,
    InlayHint,
    InlayHintParams,
    Location,
    MarkupContent,
    MarkupKind,
    PrepareRenameParams,
    PublishDiagnosticsParams,
    Range,
    ReferenceParams,
    RenameParams,
    SelectionRange,
    SelectionRangeParams,
    SemanticTokens,
    SemanticTokensLegend,
    SemanticTokensParams,
    SemanticTokensRegistrationOptions,
    SignatureHelp,
    SignatureHelpParams,
    SymbolInformation,
    TextEdit,
    WorkspaceEdit,
    WorkspaceSymbolParams,
)
from pygls.lsp.server import LanguageServer

from rattle_lsp._utils import word_at_position
from rattle_lsp._version import __version__
from rattle_lsp.actions import get_code_actions
from rattle_lsp.completion import get_completion_items
from rattle_lsp.definition import get_definition
from rattle_lsp.diagnostics import parse_rattle_errors
from rattle_lsp.folding import get_folding_ranges
from rattle_lsp.formatting import format_document
from rattle_lsp.highlight import get_document_highlights
from rattle_lsp.hover import get_hover
from rattle_lsp.inlay_hints import get_inlay_hints
from rattle_lsp.references import get_references
from rattle_lsp.rename import get_rename_edits, prepare_rename
from rattle_lsp.selection import get_selection_ranges
from rattle_lsp.semantic_tokens import TOKEN_MODIFIERS, TOKEN_TYPES, encode_tokens
from rattle_lsp.signature import get_signature_help
from rattle_lsp.symbols import get_document_symbols

# ---------------------------------------------------------------------------
# Server instance
# ---------------------------------------------------------------------------

server = LanguageServer("rattle-lsp", f"v{__version__}")


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _find_rattle_binary() -> str | None:
    """Locate the rattle compiler binary (cross-platform).

    Resolution order:
    1. ``RATTLE_BINARY`` environment variable.
    2. ``~/.rattle-mac/bin/rattle`` (rattle-mac default install path).
    3. PATH lookup via ``shutil.which`` (handles ``.exe`` on Windows).
    """
    env_bin = os.environ.get("RATTLE_BINARY")
    if env_bin and Path(env_bin).is_file():
        return env_bin

    # Default install directory (works on all platforms via Path.home())
    default_bin = Path.home() / ".rattle-mac" / "bin" / "rattle"
    if default_bin.is_file():
        return str(default_bin)

    # On Windows, also check for rattle.exe in the default location
    if os.name == "nt":
        default_exe = default_bin.with_suffix(".exe")
        if default_exe.is_file():
            return str(default_exe)

    # shutil.which handles .exe/.cmd extensions automatically on Windows
    return shutil.which("rattle")


def _uri_to_path(uri: str) -> str:
    """Convert a file:// URI to a canonicalized filesystem path."""
    if uri.startswith("file://"):
        raw = urllib.parse.unquote(uri[7:])
        return str(Path(raw).resolve())
    return uri


def _get_text(ls: LanguageServer, uri: str) -> str:
    """Get the current text for *uri* from the workspace."""
    doc = ls.workspace.get_text_document(uri)
    return doc.source if doc else ""


def _publish_diagnostics(ls: LanguageServer, uri: str, diagnostics: list) -> None:  # type: ignore[type-arg]
    """Publish diagnostics using the pygls 2.x API."""
    ls.text_document_publish_diagnostics(PublishDiagnosticsParams(uri=uri, diagnostics=diagnostics))


def _run_diagnostics(ls: LanguageServer, uri: str) -> None:
    """Run rattle build on *uri* and publish resulting diagnostics.

    Executed in a background thread to avoid blocking the LSP event loop.
    """
    rattle = _find_rattle_binary()
    if rattle is None:
        # Cannot run diagnostics without a compiler; clear any stale ones.
        _publish_diagnostics(ls, uri, [])
        return

    file_path = _uri_to_path(uri)
    if not Path(file_path).is_file():
        _publish_diagnostics(ls, uri, [])
        return

    try:
        result = subprocess.run(  # noqa: S603 — trusted binary from _find_rattle_binary
            [rattle, "build", "--unproved", file_path],
            capture_output=True,
            text=True,
            timeout=15,
        )
        stderr = result.stderr or ""
    except (subprocess.TimeoutExpired, FileNotFoundError, OSError):
        _publish_diagnostics(ls, uri, [])
        return

    diagnostics = parse_rattle_errors(stderr, uri)
    _publish_diagnostics(ls, uri, diagnostics)


# Debounce timers: one per URI, cancels previous pending diagnostic run
_diagnostic_timers: dict[str, threading.Timer] = {}
_diagnostic_lock = threading.Lock()

_DEBOUNCE_DELAY = 0.3  # seconds


def _schedule_diagnostics(ls: LanguageServer, uri: str) -> None:
    """Schedule diagnostics with debouncing to prevent thread flooding.

    If a diagnostic is already pending for *uri*, it is cancelled and
    replaced with a new one. This ensures rapid saves don't spawn
    unbounded threads.
    """
    with _diagnostic_lock:
        existing = _diagnostic_timers.get(uri)
        if existing is not None:
            existing.cancel()

        timer = threading.Timer(
            _DEBOUNCE_DELAY,
            _run_diagnostics,
            args=(ls, uri),
        )
        timer.daemon = True
        _diagnostic_timers[uri] = timer
        timer.start()


# ---------------------------------------------------------------------------
# Document sync
# ---------------------------------------------------------------------------


@server.feature(TEXT_DOCUMENT_DID_OPEN)
def did_open(ls: LanguageServer, params: DidOpenTextDocumentParams) -> None:
    """Trigger diagnostics when a Rattle file is opened."""
    uri = params.text_document.uri
    if uri.endswith(".rt"):
        _schedule_diagnostics(ls, uri)


@server.feature(TEXT_DOCUMENT_DID_CHANGE)
def did_change(ls: LanguageServer, params: DidChangeTextDocumentParams) -> None:
    """No-op; we run diagnostics on save only to avoid excess subprocess calls."""


@server.feature(TEXT_DOCUMENT_DID_SAVE)
def did_save(ls: LanguageServer, params: DidSaveTextDocumentParams) -> None:
    """Trigger diagnostics when a Rattle file is saved."""
    uri = params.text_document.uri
    if uri.endswith(".rt"):
        _schedule_diagnostics(ls, uri)


# ---------------------------------------------------------------------------
# Hover
# ---------------------------------------------------------------------------


@server.feature(TEXT_DOCUMENT_HOVER)
def hover(ls: LanguageServer, params: HoverParams) -> Hover | None:
    """Return markdown documentation for the word under the cursor."""
    uri = params.text_document.uri
    text = _get_text(ls, uri)

    word = word_at_position(text, params.position.line, params.position.character)
    if not word:
        return None

    documentation = get_hover(word)
    if documentation is None:
        return None

    return Hover(contents=MarkupContent(kind=MarkupKind.Markdown, value=documentation))


# ---------------------------------------------------------------------------
# Completion
# ---------------------------------------------------------------------------


@server.feature(TEXT_DOCUMENT_COMPLETION)
def completion(ls: LanguageServer, params: CompletionParams) -> CompletionList:
    """Return keyword, type, and snippet completion items."""
    return CompletionList(
        is_incomplete=False,
        items=get_completion_items(),
    )


# ---------------------------------------------------------------------------
# Document Symbols
# ---------------------------------------------------------------------------


@server.feature(TEXT_DOCUMENT_DOCUMENT_SYMBOL)
def document_symbol(ls: LanguageServer, params: DocumentSymbolParams) -> list[DocumentSymbol]:
    """Return the document symbol tree (outline view)."""
    text = _get_text(ls, params.text_document.uri)
    return get_document_symbols(text)


# ---------------------------------------------------------------------------
# Folding Ranges
# ---------------------------------------------------------------------------


@server.feature(TEXT_DOCUMENT_FOLDING_RANGE)
def folding_range(ls: LanguageServer, params: FoldingRangeParams) -> list[FoldingRange]:
    """Return folding ranges for collapsible blocks."""
    text = _get_text(ls, params.text_document.uri)
    return get_folding_ranges(text)


# ---------------------------------------------------------------------------
# Semantic Tokens
# ---------------------------------------------------------------------------


@server.feature(
    TEXT_DOCUMENT_SEMANTIC_TOKENS_FULL,
    SemanticTokensRegistrationOptions(
        legend=SemanticTokensLegend(
            token_types=TOKEN_TYPES,
            token_modifiers=TOKEN_MODIFIERS,
        ),
        full=True,
    ),
)
def semantic_tokens_full(ls: LanguageServer, params: SemanticTokensParams) -> SemanticTokens:
    """Return full semantic tokens for the document."""
    text = _get_text(ls, params.text_document.uri)
    data = encode_tokens(text)
    return SemanticTokens(data=data)


# ---------------------------------------------------------------------------
# Signature Help
# ---------------------------------------------------------------------------


@server.feature(TEXT_DOCUMENT_SIGNATURE_HELP)
def signature_help(ls: LanguageServer, params: SignatureHelpParams) -> SignatureHelp | None:
    """Return signature help at the cursor position."""
    text = _get_text(ls, params.text_document.uri)
    return get_signature_help(text, params.position.line, params.position.character)


# ---------------------------------------------------------------------------
# Document Formatting
# ---------------------------------------------------------------------------


@server.feature(TEXT_DOCUMENT_FORMATTING)
def formatting(ls: LanguageServer, params: DocumentFormattingParams) -> list[TextEdit]:
    """Format the full document."""
    text = _get_text(ls, params.text_document.uri)
    return format_document(text)


# ---------------------------------------------------------------------------
# Code Actions
# ---------------------------------------------------------------------------


@server.feature(TEXT_DOCUMENT_CODE_ACTION)
def code_action(ls: LanguageServer, params: CodeActionParams) -> list[CodeAction]:
    """Return code actions (quick-fixes and refactors)."""
    uri = params.text_document.uri
    text = _get_text(ls, uri)
    return get_code_actions(text, uri, params.range, list(params.context.diagnostics))


# ---------------------------------------------------------------------------
# Go to Definition
# ---------------------------------------------------------------------------


@server.feature(TEXT_DOCUMENT_DEFINITION)
def definition(ls: LanguageServer, params: DefinitionParams) -> Location | None:
    """Go to the definition of the symbol under the cursor."""
    uri = params.text_document.uri
    text = _get_text(ls, uri)
    return get_definition(text, uri, params.position.line, params.position.character)


# ---------------------------------------------------------------------------
# Find References
# ---------------------------------------------------------------------------


@server.feature(TEXT_DOCUMENT_REFERENCES)
def references(ls: LanguageServer, params: ReferenceParams) -> list[Location]:
    """Find all references to the symbol under the cursor."""
    uri = params.text_document.uri
    text = _get_text(ls, uri)
    include_decl = params.context.include_declaration
    return get_references(text, uri, params.position.line, params.position.character, include_decl)


# ---------------------------------------------------------------------------
# Rename
# ---------------------------------------------------------------------------


@server.feature(TEXT_DOCUMENT_PREPARE_RENAME)
def prepare_rename_handler(ls: LanguageServer, params: PrepareRenameParams) -> Range | None:
    """Check if the symbol under the cursor can be renamed."""
    text = _get_text(ls, params.text_document.uri)
    return prepare_rename(text, params.position.line, params.position.character)


@server.feature(TEXT_DOCUMENT_RENAME)
def rename(ls: LanguageServer, params: RenameParams) -> WorkspaceEdit | None:
    """Rename the symbol under the cursor."""
    uri = params.text_document.uri
    text = _get_text(ls, uri)
    return get_rename_edits(
        text, uri, params.position.line, params.position.character, params.new_name
    )


# ---------------------------------------------------------------------------
# Document Highlight
# ---------------------------------------------------------------------------


@server.feature(TEXT_DOCUMENT_DOCUMENT_HIGHLIGHT)
def document_highlight(
    ls: LanguageServer, params: DocumentHighlightParams
) -> list[DocumentHighlight]:
    """Highlight all occurrences of the symbol under the cursor."""
    text = _get_text(ls, params.text_document.uri)
    return get_document_highlights(text, params.position.line, params.position.character)


# ---------------------------------------------------------------------------
# Selection Range
# ---------------------------------------------------------------------------


@server.feature(TEXT_DOCUMENT_SELECTION_RANGE)
def selection_range(ls: LanguageServer, params: SelectionRangeParams) -> list[SelectionRange]:
    """Return smart selection ranges for the given positions."""
    text = _get_text(ls, params.text_document.uri)
    return get_selection_ranges(text, list(params.positions))


# ---------------------------------------------------------------------------
# Inlay Hints
# ---------------------------------------------------------------------------


@server.feature(TEXT_DOCUMENT_INLAY_HINT)
def inlay_hint(ls: LanguageServer, params: InlayHintParams) -> list[InlayHint]:
    """Return inlay hints for the requested range."""
    text = _get_text(ls, params.text_document.uri)
    return get_inlay_hints(text, params.range)


# ---------------------------------------------------------------------------
# Workspace Symbols
# ---------------------------------------------------------------------------


@server.feature(WORKSPACE_SYMBOL)
def workspace_symbol(ls: LanguageServer, params: WorkspaceSymbolParams) -> list[SymbolInformation]:
    """Return symbols matching the query across all open documents."""
    query = (params.query or "").lower()
    results: list[SymbolInformation] = []

    for uri, doc in ls.workspace.text_documents.items():
        text = doc.source if doc else ""
        symbols = get_document_symbols(text)
        for sym in symbols:
            if query and query not in sym.name.lower():
                continue
            results.append(
                SymbolInformation(
                    name=sym.name,
                    kind=sym.kind,
                    location=Location(uri=uri, range=sym.range),
                )
            )
    return results


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------


def main() -> None:
    """Start the LSP server over stdio."""
    server.start_io()


if __name__ == "__main__":
    main()
