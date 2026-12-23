# Changelog

## 0.1.0

- Highlighting for `.rt` (Rust, plus `requires`, `ensures`, `ghost`, `prove!`, and AnTT inside the braces of a clause) and for `.antt`.
- Comments, brackets, indentation and snippets for a contract and for `proofs/Lib.antt`.
- `cargo-rattle check` on save, and `cargo-rattle prove` as a command: each open goal at its line, the counterexample first when the compiler names one, and a status item (not proved, proving, proved, refused).
- The AnTT language server (`antt lsp`) for `.antt` files, when `antt` is found.
- Finding the compiler: the setting `rattle.compilerPath`, then `~/.rattle/current`, then `PATH`.
- Format Document for `.rt` files through `cargo-rattle fmt --stdin`, when the package has that command. Never on save by itself.
