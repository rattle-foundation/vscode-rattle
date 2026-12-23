# Rattle for Visual Studio Code

Open a `.rt` file and it looks like a language: colors for Rattle and for the AnTT inside its contracts, errors and open proof goals at their lines, and the AnTT language server for `.antt` files.

Rattle is a Rust-like language whose contracts are proved. This extension runs the programs of your Rattle package on your machine. It sends nothing anywhere.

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

An entry of `PATH` that is empty or relative is never used, so a project that you open cannot put a program of its own in front. `antt` is looked for beside `cargo-rattle` first (the Linux package has it there), then at `rattle.anttPath`, `~/.rattle/current` and `PATH`. If nothing is found, the extension says so once and links to the install page.

## Settings

| Setting | Default | |
|---|---|---|
| `rattle.compilerPath` | empty | The package folder, or `cargo-rattle` |
| `rattle.anttPath` | empty | The `antt` program |
| `rattle.checkOnSave` | on | `cargo-rattle check` when a `.rt` file is saved |
| `rattle.proveOnSave` | off | `cargo-rattle prove` when a `.rt` or `.antt` file of a package is saved |
| `rattle.antt.enable` | on | Start `antt lsp` for `.antt` files |

## Safety

- Programs run only in a trusted workspace. In a workspace that is not trusted, the extension colors code and runs nothing.
- Programs are started with an argument list, never through a shell, in the folder of the package.
- `rattle.compilerPath` and `rattle.anttPath` are machine settings: a workspace cannot set them.
- Nothing is sent anywhere. There is no telemetry.

## What does not work yet

- Goals are placed at the line the compiler names. The compiler prints a line and no column, so a goal marks its whole line.
- `check` has no JSON output, so its errors are read from the text a person gets. A message that the compiler words differently in a later version may not be found; the Output panel *Rattle* always has the raw text.
- `prove` is read as JSON when your `cargo-rattle` has `--message-format json`, and as text otherwise. A proof that runs for an hour is stopped by cargo-rattle, not by the extension.
- Open goals that sit in a dependency are shown only where the compiler names a file of the package.
- Windows: the Rattle package for Windows proves nothing (no model of Windows), so there the status item can show check results only. The language server is only found there if `antt.exe` is on `PATH` or set.
- The loop invariants (`proofs/Invariants.antt`) have no special color or help yet.
- It is not on the marketplace yet.

## License

Apache License 2.0. See `LICENSE` and `NOTICE`.
