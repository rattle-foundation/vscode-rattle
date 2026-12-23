# Changelog

## 0.2.0

- **Run.** *Rattle: Run the package* builds and runs the package with `cargo-rattle run` in a terminal panel of its own. It is a button in the editor's title bar for `.rt` files, and a *Run* link above `fn main` (next to *Prove*; there is no *Prove* link on Windows, where nothing is proved).
- **A goal shows what is known.** Under the counterexample and the goal, the message lists the facts the compiler gives for it (`args`, `requires`, `ranges`, and the rest), each on its own line.
- **No compiler found: a message every time you ask, and a status item.** Before, the one message of a window was shown once and every later *Check* or *Prove* did nothing. Now each command says it again, with the buttons *Open the install page* and *Set the path*, and the status bar shows *Rattle: not installed* until the compiler is found.
- **A file that is in no package says so.** The status bar shows *Rattle: no package*, and *Check*, *Prove* and *Run* say that this file has no `Rattle.json` above it, instead of doing nothing (*Check*) or talking about "a file of a package" (*Prove*).
- **The error count is right.** One error was shown as `refused (2)`, because the compiler's closing line `could not compile` was counted as an error. It counts only errors that sit at a line.
- **A folder that is not trusted** shows *Rattle: restricted* (click to manage trust) and still starts no program.
- **Windows:** the status item says *Rattle: proofs need Linux* instead of "not proved", and a click checks the code.
- The status item has an accessible name.
- Tests: a day of work in a real VS Code on Linux and on Windows, in CI (`.github/workflows/ci.yml`): folders with a space and an umlaut, a type error, a borrow error, a wrong contract, an open goal, Run, a file of no package, no compiler, a window that is closed during a proof (no process is left), and a window that is not trusted with a `.vscode/settings.json` that names a compiler (it never counts).

## 0.1.0

- Highlighting for `.rt` (Rust, plus `requires`, `ensures`, `ghost`, `prove!`, and AnTT inside the braces of a clause) and for `.antt`.
- Comments, brackets, indentation and snippets for a contract and for `proofs/Lib.antt`.
- `cargo-rattle check` on save, and `cargo-rattle prove` as a command: each open goal at its line, the counterexample first when the compiler names one, and a status item (not proved, proving, proved, refused).
- The AnTT language server (`antt lsp`) for `.antt` files, when `antt` is found.
- Finding the compiler: the setting `rattle.compilerPath`, then `~/.rattle/current`, then `PATH`.
- Format Document for `.rt` files through `cargo-rattle fmt --stdin`, when the package has that command. Never on save by itself.
