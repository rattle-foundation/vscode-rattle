# Changelog

## Unreleased

- **The Rattle language server (`rattle-lsp`) for `.rt` files, off by default.** A second client next to `antt lsp`: outline, hover, completion, go to definition, references, rename, signature help, inlay hints, quick fixes, semantic colors and folding. One start at a time, nothing in a folder that is not trusted, and the program is looked for at `rattle.lsp.path`, then `~/.rattle/current`, then `PATH`, where an entry that is empty or relative is skipped. The client drops the server's diagnostics and its formatting: those come from `cargo-rattle check`, `prove` and `fmt`. The setting `rattle.lsp.enable` turns it on, and stays off until the four points in `CONTRIBUTING.md` are fixed. *Rattle: Restart the Rattle language server* restarts it.

## 0.3.0

- **Prove where you work.** Each function with a contract has a *Prove* action above it. It proves the whole package, and each goal that is left shows at its line.
- **The state of each function, above it.** Proved, open goals, not proved, changed since the last proof, or no contract. *Proved* appears only after a proof in this window ended with it, for the files as they are now.
- **Quick fixes that write the proof file.** On an open goal you can add the compiler's answer, or turn on the default tactic, in `proofs/Lib.antt`. You see the file that was written and can undo the change.
- **Go to definition and hover** on the name of a function, from what `cargo-rattle status` lists. They know names and contracts, not types.
- **On Windows**, *Prove* says that proofs need Linux and whether WSL or Docker is on this PC. It starts nothing.
- A file that changes while a proof runs no longer ends as *proved*.
- *Proved* stays when a file is written again with the same text, or when the word of an earlier write arrives late. 0.2.0 showed *not proved* then.
- The proof files of a package no longer show an error about a missing AnTT project file.

**Which Rattle.** Everything above works with preview 2, and none of it needs preview 3. Two things that the extension already read need preview 3: the values that break a goal in your own names (with a run of the function on them, where `prove` can), and the errors of `check` as data. With preview 2 the values come as the compiler writes them, and the errors of `check` are read from its text.

## 0.2.0

- **Run.** *Rattle: Run the package* builds and runs the package with `cargo-rattle run` in a terminal panel of its own. It is a button in the editor's title bar for `.rt` files, and a *Run* link above `fn main` (next to *Prove*; there is no *Prove* link on Windows, where nothing is proved).
- **A goal shows what is known.** Under the counterexample and the goal, the message lists the facts the compiler gives for it (`args`, `requires`, `ranges`, and the rest), each on its own line.
- **No compiler found: a message every time you ask, and a status item.** Before, the one message of a window was shown once and every later *Check* or *Prove* did nothing. Now each command says it again, with the buttons *Open the install page* and *Set the path*, and the status bar shows *Rattle: not installed* until the compiler is found.
- **A file that is in no package says so.** The status bar shows *Rattle: no package*, and *Check*, *Prove* and *Run* say that this file has no `Rattle.json` above it, instead of doing nothing (*Check*) or talking about "a file of a package" (*Prove*).
- **The error count is right.** One error was shown as `refused (2)`, because the compiler's closing line `could not compile` was counted as an error. It counts only errors that sit at a line.
- **A folder that is not trusted** shows *Rattle: restricted* (click to manage trust) and still starts no program.
- **Windows:** the status item says *Rattle: proofs need Linux* instead of "not proved", and a click checks the code.
- The status item has an accessible name.
- **Rattle preview 3.** *Check* reads `cargo-rattle check --message-format json` when the package offers it (exact places, no reading of text). The new lines of preview 3 (`check-finished`, `proof-state`, `run-finished`, `watch-stopped`) and the new field `broken_by` of a goal are understood. A goal that has `broken_by` shows its sentence first (`Broken by: ... I ran f(0, 1): it returns ...`, in your own names), in place of the `Counterexample:` line. The tactic's new wording ("Take `x` = `0`: the hypotheses hold") still gives a `Counterexample:` line when there is no `broken_by`. Older packages work as before.
- **Safer with a folder that somebody else made.** *Proved* needs the whole answer to agree: one verdict line only, and it is the last line, the process ended with status 0, and no goal or error stands beside it. A line that a package makes the tools print cannot make a run proved; at most it makes it *refused*, with a note. A file that the compiler names outside every folder you opened gets no marker of its own: its message goes to the package's Rattle.json, with the place in its words. A file that is not a plain file of at most 8 MiB (a device, a pipe) is never opened. Sentences of the compiler in a notification lose control characters, reordering marks and the link form `[text](url)`. One run puts at most 500 messages into the editor and keeps at most 20,000 lines of output; a line over 1 MiB is cut. *Proved* ends when a file of the package changes on disk (git, another editor), not only when you edit it in the window. On Windows the process tree is ended with `taskkill` by its full path.
- Tests: a day of work in a real VS Code on Linux and on Windows, in CI (`.github/workflows/ci.yml`): folders with a space and an umlaut, a type error, a borrow error, a wrong contract, an open goal, Run, a file of no package, no compiler, a window that is closed during a proof (no process is left), and a window that is not trusted with a `.vscode/settings.json` that names a compiler (it never counts).

## 0.1.0

- Highlighting for `.rt` (Rust, plus `requires`, `ensures`, `ghost`, `prove!`, and AnTT inside the braces of a clause) and for `.antt`.
- Comments, brackets, indentation and snippets for a contract and for `proofs/Lib.antt`.
- `cargo-rattle check` on save, and `cargo-rattle prove` as a command: each open goal at its line, the counterexample first when the compiler names one, and a status item (not proved, proving, proved, refused).
- The AnTT language server (`antt lsp`) for `.antt` files, when `antt` is found.
- Finding the compiler: the setting `rattle.compilerPath`, then `~/.rattle/current`, then `PATH`.
- Format Document for `.rt` files through `cargo-rattle fmt --stdin`, when the package has that command. Never on save by itself.
