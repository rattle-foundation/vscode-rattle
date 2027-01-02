# Rattle for Visual Studio Code

Open a `.rt` file and it looks like a language: colors for Rattle and for the AnTT inside its contracts, errors and open proof goals at their lines, and the AnTT language server for `.antt` files.

Rattle is a Rust-like language whose contracts are proved. This extension runs the programs of your Rattle package on your machine. The extension itself sends nothing anywhere.

**Open only folders you trust.** In a folder that you trust, a package can make `cargo-rattle` download an https dependency that its `Rattle.json` names (the hash in it is checked). A save never does: it runs `check` and `prove` with `--offline`, and says so when a dependency is missing; the commands *Check* and *Prove* in the palette may download. Nothing else of the package runs by itself: `check` and `prove` read the code, and a program starts only with *Run* (or `prove --run-values` in a terminal). A folder that is not trusted starts nothing.

## Another extension with the same name

saadfikri has published an extension of the same name, `saadfikri.rattle-mac`, in the Marketplace. It has a language server, snippets and run buttons. Both extensions color `.rt` files, so install only one of them for now. The two are being brought together in this repository, with saadfikri as the owner of the language server. The existing extension stays available until the shared one can do everything it does. `CONTRIBUTING.md` says how the language server comes in.

## What it does

**Highlighting.** `.rt` files are colored as Rust plus the words of contracts: `requires`, `ensures`, `ghost`, `total_if`, `panics_only_if`, `spec`, `always`, `canceled` and `prove!`. The braces of a clause hold AnTT, and are colored as AnTT. `.antt` files have their own grammar, the one that ships with AnTT. Comments, brackets, indentation and snippets for a contract (`contract`, `requires`, `ensures`, `ghost`, `prove`) and for `proofs/Lib.antt` (`proofs-lib`, `proofs-answer`) are included.

**Errors and open goals.** When you save a `.rt` file, the extension runs `cargo-rattle check`: it reads the code and checks its types, and proves nothing. The command *Rattle: Prove the package* runs `cargo-rattle prove`. Each goal that is not proved appears at its line, with the numbers that break it first when the compiler names them (Rattle 0.1.0 and preview 3 say them in your own names and, where it can, runs the function on them), and then the facts that may be used to prove it:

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
| Proved | A proof in this window went through, and no file of the package changed since. On Windows it reads *Proved for Linux*. |
| Proved up to assumptions | The same, taking the contracts of some foreign functions on trust. Hover names them. |
| 2 open goals | The last proof left goals in this function. They are in Problems. |
| Not proved | No proof covers the contract. |
| Proofs need Linux | macOS: nothing is proved there. |
| Not proved in this window | `cargo-rattle status` finds an earlier verdict for these files. Prove to see it here. |
| Changed since the last proof | A file of the package changed. |
| No contract | The function promises nothing. |

**Go to definition and hover** work on the name of a function, where it is called or defined, from the list that `cargo-rattle status` gives as of the last save. They know no types, and hover says nothing when two functions share a name. A language server for `.rt` will take this over.

**Run.** *Rattle: Run the package* saves your files, then builds and runs the package with `cargo-rattle run` in a terminal panel of its own. It is the play button in the title bar of a `.rt` editor, and the *Run* link above `fn main`. A run proves nothing, and the compiler says so in the panel.

**The status item** in the status bar says what is true of the package you are looking at:

| Status | Meaning |
|---|---|
| not installed | `cargo-rattle` was not found. Click for the install page. |
| no package | The `.rt` file has no `Rattle.json` in its folder or above it, inside the folder you opened. It is colored and nothing more. |
| proof kit needed | Windows, Rattle 0.1.0 without its proof kit. Click to see which file to download and where to unpack it. |
| proofs need Linux | macOS, or a preview of Rattle for Windows: nothing can be proved, so the item does not say "not proved". Click to check the code and its types. |
| restricted | The folder is not trusted, so no program runs. Click to manage trust. |
| not proved | Nothing has been proved yet, or you edited the code since the last proof. A check that passes lands here too: it proves nothing. |
| proving | `cargo-rattle prove` is running. Click to stop it. |
| proved | The last proof run went through for every step, and nothing was edited since. On Windows it reads *proved for Linux*. |
| refused | The compiler refused: open goals or errors. The number is how many. |

"Proved" means what `cargo-rattle prove` says it means: the code meets its contracts, under the assumptions that Rattle's threat model lists. It says nothing about whether the contracts say enough. Read them.

**AnTT.** For `.antt` files the extension starts `antt lsp`: diagnostics, hover, go to definition, semantic colors and formatting, as far as `antt` offers them. `antt` cannot read the `proofs/`, `specs/` and `lemmas/` of a Rattle package on its own, so its message about a missing project file is left out there. *Prove* checks those files.

**Format Document.** With preview 2 or later, Format Document on a `.rt` file runs `cargo-rattle fmt --stdin`: all-LF and all-CRLF files keep their line ends, and a file that does not parse, or has mixed line ends, gets a message and is not changed. It never formats on save by itself. To have that, set `"[rattle]": { "editor.formatOnSave": true }` yourself. With a package that has no such command (a Rattle of preview 1 has no `cargo-rattle` at all), the extension offers no formatter and says nothing.

## Proving on Windows and macOS

**Windows.** Rattle 0.1.0 proves on Windows with its proof kit, a separate download of the same release: `rattle-x86_64-windows-prove.zip` (0.6 GB, 3.3 GB unpacked). Unpack it in the compiler's folder, so that `prove\KIT.json` exists there. Then *Prove*, the quick fixes and the status work as on Linux. The proof is about the program for x86-64 Linux, not about the `.exe`: no proof covers a Windows program. Proving needs memory and disk space: the Rattle release notes give the numbers. Without the kit, *Prove* says which file to download and where to unpack it, offers *Reopen in WSL* when the WSL extension is there, and starts nothing. With a preview of Rattle for Windows, which has no kit, *Prove* says that proofs need Linux.

**macOS.** The Mac package of Rattle 0.1.0 is a first preview, for Apple silicon: `check`, `build`, `run` and `test` work, and `prove` refuses. The extension says that proofs need Linux. Format Document is not in the Mac package.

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

An entry of `PATH` that is empty or relative is never used, so a project that you open cannot put a program of its own in front. `antt` is looked for beside `cargo-rattle` first (the Linux package has it there), then at `rattle.anttPath`, `~/.rattle/current` and `PATH`. If no `cargo-rattle` is found, the status bar says *Rattle: not installed*, and every command you run (Check, Prove, Run) says so again, with the buttons *Open the install page* and *Set the path*; a plain save says it once. If no `antt` is found when you open a `.antt` file, it says once, in one sentence, where to get it and that `rattle.anttPath` takes it. On Windows that means `antt-x86_64-windows.zip` of the release, on macOS `antt-aarch64-macos.tar.gz`.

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
- **The numbers are what the compiler prints** (preview 2 and older) or what `prove` makes of them (0.1.0 and preview 3, `broken_by`), including names it made up on the way (`if-x-y.value`). The arguments come first.
- **A `.rt` file that belongs to no package** (no `Rattle.json` above it, inside the folder you opened) is colored and nothing more: no check and no proof. The status item says *no package*, and each command says why it did nothing. Rattle has no mode for a single file. The extension never looks for a package outside the folder you opened.
- **A hard kill leaves a proof running.** A proof started with *Prove* ends with the window, and ends with *Stop*. If the extension host itself is killed (`kill -9`), the proof, which has its own process group, runs to its end.
- **A fact that spans several lines** is listed as several facts, because the compiler's JSON splits it there.
- **`check` of preview 2 and older has no JSON output**, so its errors are read from the text a person gets. A message that is worded differently may not be found; the Output panel *Rattle* always has the raw text. Rattle 0.1.0 and preview 3 give the errors as data.
- **`prove` is read as JSON** when your `cargo-rattle` has `--message-format json` (preview 2 has), and as text otherwise. The text path was tested against a stand-in that hides the flag, not against a real older package. A Rattle package of preview 1 has no `cargo-rattle` at all, and the extension says so.
- **Open goals in a dependency** are shown only where the compiler names a file of your package.
- **No proof covers a Windows or Mac program.** On Windows a proof is about the program for x86-64 Linux; on macOS nothing is proved (see above).
- **On Windows**, `cargo-rattle.exe` needs Python 3.11 or later: if there is none, its own message says where to get it, and the extension shows it. The AnTT server is not in the Windows package; with `antt.exe` from `antt-x86_64-windows.zip` set as `rattle.anttPath` it starts, and an open goal shows at its `?`.
- **`prove --fill`**, which guesses loop invariants, is not in the Windows package, and the extension does not run it anywhere.
- **The extension was not run on a Mac.** What it does there is covered by unit tests only.
- **The AnTT server** is whatever `antt lsp` offers. Hover, goals at `?` and diagnostics were seen working; go to definition, formatting and semantic colors were not tried.
- **Loop invariants** (`proofs/Invariants.antt`) have no special help yet.
- **A change in a path dependency outside the package folder** ends *Proved* only at the next save or proof.

## Tested

- 92 unit tests (some run only on Windows, with the Windows package): the grammar (snapshots of 11 real files, and all 4455 `.rt` and `.antt` files of the repository leave no region open), the reading of the compiler's messages on recorded output (text and JSON), the text of a goal, and the search for the compiler.
- Every push runs, on Linux and on Windows, a day of work in a real VS Code against the released Rattle 0.1.0 package (checked against its SHA-256 checksum): a new package in a folder named `hello`, `my proj` and `Übung größe`; a type error and a borrow error at their line and column after saving (one error is counted once); on Linux a wrong contract and an open goal with counterexample and known facts; *Run* ends with status 0; a `.rt` file of no package; no compiler (each command says so); on Linux, a window closed during a proof leaves no process; and a window that is not trusted starts no program, while a `.vscode/settings.json` that names a compiler counts in no window, trusted or not.
- Format Document with the real `cargo-rattle fmt` of the package (a messy file is formatted, a second run changes nothing, CRLF stays CRLF, a file that does not parse gets a message) on Linux and on Windows.
- For 0.3.0 once, with the Rattle 0.1.0 packages: on Linux a day of work in a real VS Code, and on Windows *Prove* with the proof kit (a proof that goes through and a wrong contract that is refused) and without it.

## License

Apache License 2.0. See `LICENSE` and `NOTICE`.
