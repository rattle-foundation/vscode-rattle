# Rattle for Visual Studio Code

Open a `.rt` file and it looks like a language: colors for Rattle and for the AnTT inside its contracts, errors and open proof goals at their lines, and the AnTT language server for `.antt` files.

Rattle is a Rust-like language whose contracts are proved. This extension runs the programs of your Rattle package on your machine. It sends nothing anywhere.

![A function whose branches are swapped: the refused goals sit at their line, with the counterexample first](media/shots/refused-dark.png)

![The same function with its branches right: the status item says proved](media/shots/proved-light.png)

![An AnTT file with an open goal: the server shows the goal at the question mark](media/shots/antt-goal-dark.png)

The pictures are real output of a Rattle package of preview 2, in VS Code 1.151 on Linux, with the `.vsix` installed the way you would install it (`code --install-extension`). The first shows `max` with its branches swapped, as the compiler refuses it.

## Another extension with the same name

saadfikri has published an extension of the same name, `saadfikri.rattle-mac`, in the Marketplace. It has a language server, snippets and run buttons. Both extensions color `.rt` files, so install only one of them for now. The two are being brought together in this repository, with saadfikri as the owner of the language server. The existing extension stays available until the shared one can do everything it does. `CONTRIBUTING.md` says how the language server comes in.

## What it does

**Highlighting.** `.rt` files are colored as Rust plus the words of contracts: `requires`, `ensures`, `ghost`, `total_if`, `panics_only_if`, `spec`, `always`, `canceled` and `prove!`. The braces of a clause hold AnTT, and are colored as AnTT. `.antt` files have their own grammar, the one that ships with AnTT. Comments, brackets, indentation and snippets for a contract (`contract`, `requires`, `ensures`, `ghost`, `prove`) and for `proofs/Lib.antt` (`proofs-lib`, `proofs-answer`) are included.

**Errors and open goals.** When you save a `.rt` file, the extension runs `cargo-rattle check`: it reads the code and checks its types, and proves nothing. The command *Rattle: Prove the package* runs `cargo-rattle prove`. Each goal that is not proved appears at its line, with the counterexample first when the compiler names one:

```
Counterexample: args.x = 0
Refused goal `returns` of `double`: ⟦result ≡ x + x + 1⟧ where x = args.x, result = args.x + args.x
```

The quick fix on a goal copies the text that answers it, ready to paste into `proofs/`.

**The status item** in the status bar says what is true of the package you are looking at:

| Status | Meaning |
|---|---|
| not proved | Nothing has been proved yet, or you edited the code since the last proof. A check that passes lands here too: it proves nothing. |
| proving | `cargo-rattle prove` is running. Click to stop it. |
| proved | The last proof run went through for every step, and nothing was edited since. |
| refused | The compiler refused: open goals or errors. The number is how many. |

"Proved" means what `cargo-rattle prove` says it means: the code meets its contracts, under the assumptions that Rattle's threat model lists. It says nothing about whether the contracts say enough. Read them.

**AnTT.** For `.antt` files the extension starts `antt lsp`: diagnostics, hover, go to definition, semantic colors and formatting, as far as `antt` offers them.

**Format Document.** When the Rattle package has `cargo-rattle fmt` (packages after preview 2), Format Document on a `.rt` file runs `cargo-rattle fmt --stdin`: all-LF and all-CRLF files keep their line ends, and a file that does not parse, or has mixed line ends, gets a message and is not changed. It never formats on save by itself. To have that, set `"[rattle]": { "editor.formatOnSave": true }` yourself. With a package that has no such command (preview 1 and 2), the extension offers no formatter and says nothing.

## Install

This is version 0.1.0 and it is installed by hand:

```console
code --install-extension rattle-0.1.0.vsix
```

You also need Rattle itself: https://rattle-foundation.github.io/install/

## Where the compiler is

The extension needs `cargo-rattle`, which is in the Rattle package. It looks, in this order, at

1. the setting `rattle.compilerPath`: the folder of the package, or the `cargo-rattle` program,
2. `~/.rattle/current`,
3. `PATH`.

An entry of `PATH` that is empty or relative is never used, so a project that you open cannot put a program of its own in front. `antt` is looked for beside `cargo-rattle` first (the Linux package has it there), then at `rattle.anttPath`, `~/.rattle/current` and `PATH`. If no `cargo-rattle` is found, the extension says so once and links to the install page. If no `antt` is found when you open a `.antt` file, it says once, in one sentence, where to get it and that `rattle.anttPath` takes it. On Windows that means `antt-x86_64-windows.zip` of the release.

## Settings

| Setting | Default | |
|---|---|---|
| `rattle.compilerPath` | empty | The package folder, or `cargo-rattle` |
| `rattle.anttPath` | empty | The `antt` program. On Windows the Rattle package has none: unpack `antt-x86_64-windows.zip` from the same release and put the path of its `antt.exe` here |
| `rattle.checkOnSave` | on | `cargo-rattle check` when a `.rt` file is saved |
| `rattle.proveOnSave` | off | `cargo-rattle prove` when a `.rt` or `.antt` file of a package is saved |
| `rattle.antt.enable` | on | Start `antt lsp` for `.antt` files |
| `rattle.format.enable` | on | Offer `cargo-rattle fmt` for Format Document, when the package has it |

## Safety

- Programs run only in a trusted workspace. In a workspace that is not trusted, the extension colors code and runs nothing.
- Programs are started with an argument list, never through a shell, in the folder of the package.
- `rattle.compilerPath` and `rattle.anttPath` are machine settings: a workspace cannot set them.
- Nothing is sent anywhere. There is no telemetry.

## What does not work yet

- **A goal marks its whole line.** The compiler prints a line and no column for a goal. The errors of `check` come with a column.
- **The counterexample is what the compiler prints**, including names it made up on the way (`if-x-y.value`). The arguments come first.
- **A `.rt` file that belongs to no package** (no `Rattle.json` above it) is colored and nothing more: no check, no proof, and no message. The same holds for an empty folder.
- **`check` has no JSON output**, so its errors are read from the text a person gets. A message that a later compiler words differently may not be found; the Output panel *Rattle* always has the raw text.
- **`prove` is read as JSON** when your `cargo-rattle` has `--message-format json` (preview 2 has), and as text otherwise. The text path was tested against a stand-in that hides the flag, not against a real older package. A Rattle package of preview 1 has no `cargo-rattle` at all, and the extension says so.
- **Open goals in a dependency** are shown only where the compiler names a file of your package.
- **Windows proves nothing, and says so.** The Windows package has no proofs (nothing models Windows): `prove` answers that it is for Linux only, and the extension shows that sentence once, in the status item's tooltip and as a message, instead of calling the code refused. Saving still checks the code and its types, with errors at the right line. `cargo-rattle.exe` needs Python 3.11 or later: if there is none, its own message says where to get it, and the extension shows it. The AnTT server is not in the Windows package; with `antt.exe` from `antt-x86_64-windows.zip` set as `rattle.anttPath` it starts, and an open goal shows at its `?` (tried on Windows 11).
- **macOS is untested.** There is no Rattle package for it yet.
- **The AnTT server** is whatever `antt lsp` offers. Hover, goals at `?` and diagnostics were seen working; go to definition, formatting and semantic colors were not tried.
- **Loop invariants** (`proofs/Invariants.antt`) have no special help yet.
- **Not on the marketplace yet.**

## Tested

- 47 unit tests (7 of them run only on Windows): the grammar (snapshots of 11 real files, and all 4455 `.rt` and `.antt` files of the repository leave no region open), the reading of the compiler's messages on recorded output (text and JSON), and the search for the compiler.
- On Windows 11, with the Windows package of preview 2 and the extension from source: the unit tests; finding `cargo-rattle.exe` through the setting, through `%USERPROFILE%\.rattle\current` (a junction) and through `PATH`; a check in a folder with spaces (`ws dir\max proj`) that reports its error at line 14, column 48; the sentence for `prove`; and a stopped process tree (`taskkill /T`) that leaves no process behind. The whole end-to-end run for a Windows package also passed there, and a second run with `antt.exe` from the AnTT zip: the one sentence without the setting, then `antt lsp` starts and the goal shows at line 17, in a folder with spaces. Not run on Windows: the stop of a real `cargo-rattle` run (a proof cannot start there), and a packaged `.vsix` installed into Windows VS Code.
- An end-to-end run in a real VS Code on a virtual screen, against the Rattle package of preview 2: a package is opened, a check on save finds an error at its line, a refused proof shows its goals and counterexample, a proved one shows `proved`, an edit makes `proved` become `not proved`, and the AnTT server answers. The first minute of a newcomer: an empty folder, a file of no package, no compiler installed, a package without `cargo-rattle`, a `cargo-rattle` without JSON, an unsaved change (the proof command saves first), a proof of more than a minute (a second save during it starts no second proof and ends none; stopping it leaves no process running), and a window that is not trusted starts no program, while the same window trusted does.

## License

Apache License 2.0. See `LICENSE` and `NOTICE`.
