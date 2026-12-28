# Rattle for Visual Studio Code

Open a `.rt` file and it looks like a language: colors for Rattle and for the AnTT inside its contracts, errors and open proof goals at their lines, and the AnTT language server for `.antt` files.

Rattle is a Rust-like language whose contracts are proved. This extension runs the programs of your Rattle package on your machine. The extension itself sends nothing anywhere.

**Open only folders you trust.** In a folder that you trust, a package can make `cargo-rattle` download an https dependency that its `Rattle.json` names (the hash in it is checked). A save never does: it runs `check` and `prove` with `--offline`, and says so when a dependency is missing; the commands *Check* and *Prove* in the palette may download. Nothing else of the package runs by itself: `check` and `prove` read the code, and a program starts only with *Run* (or `prove --run-values` in a terminal). A folder that is not trusted starts nothing.

## Another extension with the same name

saadfikri has published an extension of the same name, `saadfikri.rattle-mac`, in the Marketplace. It has a language server, snippets and run buttons. Both extensions color `.rt` files, so install only one of them for now. The two are being brought together in this repository, with saadfikri as the owner of the language server. The existing extension stays available until the shared one can do everything it does. `CONTRIBUTING.md` says how the language server comes in.

## What it does

**Highlighting.** `.rt` files are colored as Rust plus the words of contracts: `requires`, `ensures`, `ghost`, `total_if`, `panics_only_if`, `spec`, `always`, `canceled` and `prove!`. The braces of a clause hold AnTT, and are colored as AnTT. `.antt` files have their own grammar, the one that ships with AnTT. Comments, brackets, indentation and snippets for a contract (`contract`, `requires`, `ensures`, `ghost`, `prove`) and for `proofs/Lib.antt` (`proofs-lib`, `proofs-answer`) are included.

**Errors and open goals.** When you save a `.rt` file, the extension runs `cargo-rattle check`: it reads the code and checks its types, and proves nothing. The command *Rattle: Prove the package* runs `cargo-rattle prove`. Each goal that is not proved appears at its line, with the numbers that break it first when the compiler names them (preview 3 says them in your own names and, where it can, runs the function on them), and then the facts that may be used to prove it:

```
Values at this goal: in `double` (src/main.rt:8), the `ensures` does not follow. x = 0 fit everything that is known here. Either the code is wrong there, or an invariant or a `requires` is missing.
Refused goal `returns` of `double`: ⟦result ≡ x + x + 1⟧ where x = args.x, result = args.x + args.x
change the statement, or bring in a hypothesis that rules out the values shown — `grind_qf`: the goal does not follow.
Known facts:
  this-call: ThisCall
  args: { x : ℕ; }
  requires: ⟦x < 128⟧ where x = args.x
  ranges: { x : args.x < (2 ^ 8); }
```

The quick fixes on a goal add the text that answers it, or the line that turns on the default tactic, to `proofs/Lib.antt`, and copy either one. In a package with more than one crate they only copy.

**Prove from the code.** Above each function with a contract there is *Prove*. Rattle has no way to prove one function alone, so it proves the whole package. Beside it stands the state of that function:

| Above the function | Meaning |
|---|---|
| Proved | A proof in this window went through, and no file of the package changed since. |
| Proved up to assumptions | The same, taking the contracts of some foreign functions on trust. Hover names them. |
| 2 open goals | The last proof left goals in this function. They are in Problems. |
| Not proved | No proof covers the contract. |
| Not proved in this window | `cargo-rattle status` finds an earlier verdict for these files. Prove to see it here. |
| Changed since the last proof | A file of the package changed. |
| No contract | The function promises nothing. |

**Go to definition and hover** work on the name of a function, where it is called or defined, from the list that `cargo-rattle status` gives as of the last save. They know no types, and hover says nothing when two functions share a name. With the Rattle language server on (below), go to definition still answers alone for these functions and asks the server for any other name; the server's hover is shown beside this one.

**Run.** *Rattle: Run the package* saves your files, then builds and runs the package with `cargo-rattle run` in a terminal panel of its own. It is the play button in the title bar of a `.rt` editor, and the *Run* link above `fn main`. A run proves nothing, and the compiler says so in the panel.

**The status item** in the status bar says what is true of the package you are looking at:

| Status | Meaning |
|---|---|
| not installed | `cargo-rattle` was not found. Click for the install page. |
| no package | The `.rt` file has no `Rattle.json` in its folder or above it, inside the folder you opened. It is colored and nothing more. |
| proofs need Linux | Windows only. The Windows package proves nothing, so the item does not say "not proved". Click to check the code and its types. |
| restricted | The folder is not trusted, so no program runs. Click to manage trust. |
| not proved | Nothing has been proved yet, or you edited the code since the last proof. A check that passes lands here too: it proves nothing. |
| proving | `cargo-rattle prove` is running. Click to stop it. |
| proved | The last proof run went through for every step, and nothing was edited since. |
| refused | The compiler refused: open goals or errors. The number is how many. |

"Proved" means what `cargo-rattle prove` says it means: the code meets its contracts, under the assumptions that Rattle's threat model lists. It says nothing about whether the contracts say enough. Read them.

**AnTT.** For `.antt` files the extension starts `antt lsp`: diagnostics, hover, go to definition, semantic colors and formatting, as far as `antt` offers them. `antt` cannot read the `proofs/`, `specs/` and `lemmas/` of a Rattle package on its own, so its message about a missing project file is left out there. *Prove* checks those files.

**Rattle, off by default.** For `.rt` files the extension can start `rattle-lsp`, the Python server: outline, hover, completion, go to definition, references, rename, signature help, inlay hints, quick fixes, semantic colors and folding. Turn on `rattle.lsp.enable` to have it. Its own diagnostics and its own formatting are dropped in the client: errors and goals come from `cargo-rattle check` and `prove`, formatting from `cargo-rattle fmt`. It is off until the four things listed under *What does not work yet* are fixed. Install it with `pipx install rattle-lsp`, or name the program in `rattle.lsp.path`.

**Format Document.** With preview 2 or later, Format Document on a `.rt` file runs `cargo-rattle fmt --stdin`: all-LF and all-CRLF files keep their line ends, and a file that does not parse, or has mixed line ends, gets a message and is not changed. It never formats on save by itself. To have that, set `"[rattle]": { "editor.formatOnSave": true }` yourself. With a package that has no such command (a Rattle of preview 1 has no `cargo-rattle` at all), the extension offers no formatter and says nothing.

## Install

Install "Rattle and AnTT" from the Marketplace, or a `.vsix` by hand:

```console
code --install-extension rattle-0.3.0.vsix
```

You also need Rattle itself: https://rattle-foundation.github.io/install/

## Where the compiler is

The extension needs `cargo-rattle`, which is in the Rattle package. It looks, in this order, at

1. the setting `rattle.compilerPath`: the folder of the package, or the `cargo-rattle` program,
2. `~/.rattle/current`,
3. `PATH`.

An entry of `PATH` that is empty or relative is never used, so a project that you open cannot put a program of its own in front. `antt` is looked for beside `cargo-rattle` first (the Linux package has it there), then at `rattle.anttPath`, `~/.rattle/current` and `PATH`. If no `cargo-rattle` is found, the status bar says *Rattle: not installed*, and every command you run (Check, Prove, Run) says so again, with the buttons *Open the install page* and *Set the path*; a plain save says it once. If no `antt` is found when you open a `.antt` file, it says once, in one sentence, where to get it and that `rattle.anttPath` takes it. On Windows that means `antt-x86_64-windows.zip` of the release. `rattle-lsp` is looked for at `rattle.lsp.path`, then `~/.rattle/current`, then `PATH`, by the same rules; it is not in the Rattle package, and when it is not found the Output panel says so at each start and nothing else changes.

## Settings

| Setting | Default | |
|---|---|---|
| `rattle.compilerPath` | empty | The package folder, or `cargo-rattle` |
| `rattle.anttPath` | empty | The `antt` program. On Windows the Rattle package has none: unpack `antt-x86_64-windows.zip` from the same release and put the path of its `antt.exe` here |
| `rattle.checkOnSave` | on | `cargo-rattle check` when a `.rt` file is saved |
| `rattle.proveOnSave` | off | `cargo-rattle prove` when a `.rt` or `.antt` file of a package is saved |
| `rattle.antt.enable` | on | Start `antt lsp` for `.antt` files |
| `rattle.format.enable` | on | Offer `cargo-rattle fmt` for Format Document, when the package has it |
| `rattle.lsp.enable` | off | Start `rattle-lsp` for `.rt` files. Off until the four points below are fixed |
| `rattle.lsp.path` | empty | The `rattle-lsp` program. Empty: `~/.rattle/current`, then `PATH` |

## Safety

- Programs run only in a trusted workspace. In a workspace that is not trusted, the extension colors code and runs nothing.
- Programs are started with an argument list, never through a shell, in the folder of the package.
- `rattle.compilerPath`, `rattle.anttPath` and `rattle.lsp.path` are machine settings: a workspace cannot set them.
- Nothing is sent anywhere. There is no telemetry.

## What does not work yet

- **A goal marks its whole line.** The compiler prints a line and no column for a goal. The errors of `check` come with a column.
- **The numbers are what the compiler prints** (preview 2 and older) or what `prove` makes of them (preview 3, `broken_by`), including names it made up on the way (`if-x-y.value`). The arguments come first.
- **A `.rt` file that belongs to no package** (no `Rattle.json` above it, inside the folder you opened) is colored and nothing more: no check and no proof. The status item says *no package*, and each command says why it did nothing. Rattle has no mode for a single file. The extension never looks for a package outside the folder you opened.
- **A hard kill leaves a proof running.** A proof started with *Prove* ends with the window, and ends with *Stop*. If the extension host itself is killed (`kill -9`), the proof, which has its own process group, runs to its end.
- **A fact that spans several lines** is listed as several facts, because the compiler's JSON splits it there.
- **`check` has no JSON output**, so its errors are read from the text a person gets. A message that a later compiler words differently may not be found; the Output panel *Rattle* always has the raw text.
- **`prove` is read as JSON** when your `cargo-rattle` has `--message-format json` (preview 2 has), and as text otherwise. The text path was tested against a stand-in that hides the flag, not against a real older package. A Rattle package of preview 1 has no `cargo-rattle` at all, and the extension says so.
- **Open goals in a dependency** are shown only where the compiler names a file of your package.
- **Windows proves nothing, and says so.** The Windows package has no proofs (nothing models Windows): the status item says *proofs need Linux*. *Prove* starts nothing: it says that proofs need Linux and whether WSL or Docker is installed on this PC, and offers *Reopen in WSL* when the WSL extension is there. A save with *proveOnSave* runs `prove`, which answers that it is for Linux only, and that sentence is shown instead of calling the code refused. Saving still checks the code and its types, with errors at the right line. `cargo-rattle.exe` needs Python 3.11 or later: if there is none, its own message says where to get it, and the extension shows it. The AnTT server is not in the Windows package; with `antt.exe` from `antt-x86_64-windows.zip` set as `rattle.anttPath` it starts, and an open goal shows at its `?` (tried on Windows 11).
- **macOS is untested.** There is no Rattle package for it yet.
- **The AnTT server** is whatever `antt lsp` offers. Hover, goals at `?` and diagnostics were seen working; go to definition, formatting and semantic colors were not tried.
- **The Rattle server is off by default,** because `rattle-lsp` 0.2.0 still gets four things wrong: its formatter changes code around a char literal `'{'`, a multi-line contract and a `{` in an AnTT comment; braces and keywords inside strings, char literals and block comments count as code, so a rename or a go to definition can cross an `impl` block and hit the wrong `new`; that formatter calls `rattle-fmt -`, which does not exist; and it reads a diagnostics format the compiler does not print. The client takes neither its diagnostics nor its formatting, so of these only the second can reach you: a wrong outline, folding, rename or definition. One more can: its quick fixes *Add ensures clause* and *Add requires clause* put the clause above `fn` when the `{` is on the same line. `CONTRIBUTING.md` has the order in which they are being fixed, and the setting turns on when all four pass.
- **Loop invariants** (`proofs/Invariants.antt`) have no special help yet.
- **A change in a path dependency outside the package folder** ends *Proved* only at the next save or proof.

## Tested

- 84 unit tests (9 of them run only on Windows, with the Windows package): the grammar (snapshots of 11 real files, and all 4455 `.rt` and `.antt` files of the repository leave no region open), the reading of the compiler's messages on recorded output (text and JSON), the text of a goal, and the search for `cargo-rattle`, `antt` and `rattle-lsp`.
- Every push runs, on Linux and on Windows, a day of work in a real VS Code against the released Rattle package of preview 2 (checked against its `SHA256SUMS`): a new package in a folder named `hello`, `my proj` and `Übung größe`; a type error and a borrow error at their line and column after saving (one error is counted once); on Linux a wrong contract and an open goal with counterexample and known facts; *Run* ends with status 0; a `.rt` file of no package; no compiler (each command says so); on Linux, a window closed during a proof leaves no process; and a window that is not trusted starts no program, while a `.vscode/settings.json` that names a compiler counts in no window, trusted or not.
- Format Document with the real `cargo-rattle fmt` of the package (a messy file is formatted, a second run changes nothing, CRLF stays CRLF, a file that does not parse gets a message) on Linux and on Windows.
- The Rattle language server, played by a stand-in, in a real VS Code on Linux on every push: it does not start until `rattle.lsp.enable` is on, its diagnostics do not show, Format Document stays `cargo-rattle fmt`, a definition is offered once, two restarts at once leave one process, and turning the setting off leaves none, also when the server never answered or had crashed. A window that is not trusted does not start it.
- By hand, with the `.vsix` installed into an ordinary VS Code: the two pictures above.

## License

Apache License 2.0. See `LICENSE` and `NOTICE`.
