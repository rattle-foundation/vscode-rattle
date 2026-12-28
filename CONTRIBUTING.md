# Contributing

Build and test: `npm install`, `npm test` (unit tests, no VS Code needed), `npm run build`, `npm run package`. The end-to-end suites in `e2e/` start a real VS Code (`e2e/in-container.sh` for Linux, `e2e/win/` for Windows). The language server has its own tests: in `server/`, `pip install -e ".[dev]"`, then `ruff check .`, `ruff format --check .`, `mypy rattle_lsp/` and `python -m pytest`.

Commits: a subject of `area: summary` up to 72 characters, body lines up to 72, LF line ends. A change that adds a feature adds its test in the same pull request. Input for tests is in `test/cases/` (what each file separates is in its README) and in `test/fixtures/`.

## How the language server comes in

`rattle-lsp` (Python, saadfikri) is the server for `.rt` files: outline, hover, completion, rename, references, signature help, inlay hints, semantic tokens, folding. It comes in as a second client next to `antt lsp`, in these steps, each its own pull request:

1. **A folder `server/`** with the server's source (`rattle_lsp/`), its `pyproject.toml`, `LICENSE` (MIT) and its tests (`pytest`). The history of `saadfikri/rattle-lsp` is joined with `git merge --allow-unrelated-histories` so that every commit and author stays. `server/` has its own tests and its own CI step; nothing in `src/` imports it.
2. **The client.** `src/server.ts` starts `rattle-lsp` for `{ language: "rattle", scheme: "file" }` with `vscode-languageclient`, as `src/extension.ts` does for `antt lsp`. The setting `rattle.lsp.enabled` is **off by default**, `rattle.lspPath` names the program (else PATH and the pipx places). The client ignores the server's diagnostics (`middleware.handleDiagnostics`) and its formatting (`provideDocumentFormattingEdits`): diagnostics come from `cargo-rattle`, formatting from `cargo-rattle fmt`. Both only in a trusted workspace. Test it with a stub server, the way `e2e/suite.ts` tests `antt lsp`.
3. **Regression tests first.** For each of the four points below, add a test with the case from `test/cases/` that fails today, marked as an expected failure (`xfail` in pytest), with the observed wrong result in the message.
4. **Fix them, one by one,** and take off the `xfail` and then switch the default of `rattle.lsp.enabled` to on when all four pass:
   - the formatter call (`rattle-fmt -` does not exist; the server should leave formatting to the client, or call `cargo-rattle fmt --stdin`);
   - changed code: the char literal `'{'`, a multi-line contract, AnTT text and a `{` in an AnTT comment (`multiline.rt`, `strings.rt`, `macros.rt`);
   - text-only scope: braces and keywords in strings, char literals and block comments, rename and definition across `impl` blocks (`strings.rt`, `impls.rt`);
   - the diagnostics format: the compiler prints `error: msg` and ` --> file:line:col` (`test/cases/compiler-output/`).

The extension that exists in the Marketplace, `saadfikri.rattle-mac`, stays available until this extension can do everything it does. Where a setting of it has an equivalent here, the shared extension is meant to read the old one as a fallback for one release.
