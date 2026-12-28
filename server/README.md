# rattle-lsp

Language Server Protocol (LSP) implementation for the [Rattle](https://github.com/rattle-foundation/rattle) programming language.

## Features

| Feature | Description |
|---------|-------------|
| **Diagnostics** | Reads the compiler's errors and warnings. **Shows none yet with the current compiler**: the server still starts it as `rattle build --unproved FILE`, which it refuses |
| **Hover** | Inline documentation for keywords, contract annotations, and types |
| **Completion** | Keyword, contract snippet, and type completions with snippet syntax |
| **Document Symbols** | Outline view for `fn`, `struct`, `trait`, `impl`, `mod`, `enum`, `const`, `type` |
| **Folding Ranges** | Collapsible regions for brace blocks, comment runs, and import groups |
| **Semantic Tokens** | Rich syntax highlighting for keywords, types, functions, strings, numbers, comments, and contract keywords |
| **Signature Help** | Function parameter hints at call sites with active-parameter tracking |
| **Document Formatting** | Runs `cargo rattle fmt --stdin`; changes nothing where `cargo-rattle` or its formatter is missing (`RATTLE_COMPILER` names the compiler package that has it) |
| **Code Actions** | Quick-fixes: add `requires`/`ensures` clauses, make variable mutable, add type annotations |
| **Go to Definition** | Jump to `fn`, `struct`, `trait`, `let` declarations within a file |
| **Find References** | Locate all usages of a symbol within a file |
| **Rename** | Rename variables, functions, types and members in one file; refused where the text does not tell what a call means |
| **Prepare Rename** | Validates symbol can be renamed before showing rename UI |
| **Document Highlight** | Highlight all occurrences of the symbol under the cursor |
| **Selection Range** | Smart expand/shrink selection (word, line, block, declaration, document) |
| **Inlay Hints** | Inferred type annotations on `let` bindings and parameter names at call sites |
| **Workspace Symbols** | Search symbols across all open documents |

## Install

From this folder:

```bash
pipx install .
```

`pipx install rattle-lsp` installs 0.2.0 from PyPI. That one is older than this folder: it formats with `rattle-fmt`, doesn't read the compiler's errors, and its rename also changes other names, strings and comments.

## Usage

The server communicates over stdio (standard LSP transport):

```bash
rattle-lsp
```

Configure your editor to launch `rattle-lsp` for `.rt` files.

### VS Code

The extension in this repository doesn't start the server yet; `CONTRIBUTING.md` has the steps. The [rattle-mac extension](https://marketplace.visualstudio.com/items?itemName=saadfikri.rattle-mac) starts it when `rattle-mac.lsp.enabled` is on. It doesn't contain the server, so install that first.

### Neovim (nvim-lspconfig)

```lua
require('lspconfig').rattle_lsp.setup({
  cmd = { 'rattle-lsp' },
  filetypes = { 'rattle' },
})
```

## Rattle binary

The server resolves the compiler in this order:

1. `RATTLE_BINARY` environment variable
2. `~/.rattle-mac/bin/rattle` (rattle-mac default)
3. `rattle` on PATH

## Development

```bash
python3 -m venv .venv
.venv/bin/pip install -e ".[dev]"
.venv/bin/python -m ruff check .
.venv/bin/python -m ruff format --check .
.venv/bin/python -m mypy rattle_lsp/
.venv/bin/python -m pytest test/
```

## License

MIT
