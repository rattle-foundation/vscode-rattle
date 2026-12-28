"""Hover documentation provider for Rattle keywords and types."""

from __future__ import annotations

HOVER_DOCS: dict[str, str] = {
    # ------------------------------------------------------------------ control
    "fn": (
        "**fn** — function definition\n\n"
        "Defines a named function. Optionally annotated with `requires` and "
        "`ensures` contracts for formal verification.\n\n"
        "```rattle\n"
        "fn add(a: i32, b: i32) -> i32 {\n"
        "    a + b\n"
        "}\n"
        "```"
    ),
    "let": (
        "**let** — immutable variable binding\n\n"
        "Binds a name to a value. The binding is immutable by default.\n\n"
        "```rattle\n"
        "let x: i32 = 42;\n"
        "```"
    ),
    "mut": (
        "**mut** — mutable variable modifier\n\n"
        "Marks a `let` binding as mutable so it can be reassigned.\n\n"
        "```rattle\n"
        "let mut counter: i32 = 0;\n"
        "counter = counter + 1;\n"
        "```"
    ),
    "if": (
        "**if** — conditional expression\n\n"
        "Evaluates one branch when the condition is true, another (optional) "
        "branch when false.\n\n"
        "```rattle\n"
        "if x > 0 {\n"
        "    positive()\n"
        "} else {\n"
        "    non_positive()\n"
        "}\n"
        "```"
    ),
    "else": (
        "**else** — alternative branch of an `if` expression\n\n"
        "```rattle\n"
        "if condition { a } else { b }\n"
        "```"
    ),
    "while": (
        "**while** — loop with a condition\n\n"
        "Repeats its body while the condition remains true. Supports "
        "`invariant` annotations for verification.\n\n"
        "```rattle\n"
        "while i < n\n"
        "    invariant i >= 0\n"
        "{\n"
        "    i = i + 1;\n"
        "}\n"
        "```"
    ),
    "for": (
        "**for** — iteration over a range or collection\n\n"
        "```rattle\n"
        "for i in 0..n {\n"
        "    process(i);\n"
        "}\n"
        "```"
    ),
    "in": (
        "**in** — range/collection specifier used with `for`\n\n"
        "```rattle\n"
        "for x in items { ... }\n"
        "```"
    ),
    "return": (
        "**return** — early return from a function\n\n"
        "```rattle\n"
        "fn abs(x: i32) -> i32 {\n"
        "    if x < 0 { return -x; }\n"
        "    x\n"
        "}\n"
        "```"
    ),
    "match": (
        "**match** — pattern-matching expression\n\n"
        "```rattle\n"
        "match value {\n"
        "    0 => zero(),\n"
        "    _ => other(),\n"
        "}\n"
        "```"
    ),
    # ---------------------------------------------------------------- contracts
    "requires": (
        "**requires** — precondition contract\n\n"
        "Asserts a condition that must hold when the function is called. "
        "Verified by the Rattle prover on the call-site.\n\n"
        "```rattle\n"
        "fn divide(a: i32, b: i32) -> i32\n"
        "    requires b != 0\n"
        "{\n"
        "    a / b\n"
        "}\n"
        "```"
    ),
    "ensures": (
        "**ensures** — postcondition contract\n\n"
        "Asserts a condition that the function guarantees upon return. "
        "The special name `result` refers to the return value.\n\n"
        "```rattle\n"
        "fn abs(x: i32) -> i32\n"
        "    ensures result >= 0\n"
        "{\n"
        "    if x < 0 { -x } else { x }\n"
        "}\n"
        "```"
    ),
    "ghost": (
        "**ghost** — ghost variable / ghost code\n\n"
        "Ghost code exists only for verification purposes and is erased at "
        "compile time. Ghost variables may not influence runtime behaviour.\n\n"
        "```rattle\n"
        "ghost let sum: i32 = 0;\n"
        "```"
    ),
    "invariant": (
        "**invariant** — loop invariant contract\n\n"
        "Specifies a property that holds before and after every iteration of "
        "a `while` loop. Used by the prover to verify loop correctness.\n\n"
        "```rattle\n"
        "while i < n\n"
        "    invariant 0 <= i && i <= n\n"
        "{\n"
        "    i = i + 1;\n"
        "}\n"
        "```"
    ),
    "assert": (
        "**assert** — inline assertion\n\n"
        "Instructs the prover to verify that a condition holds at a specific "
        "program point. Has no runtime cost.\n\n"
        "```rattle\n"
        "assert x >= 0;\n"
        "```"
    ),
    # ------------------------------------------------------------------- types
    "i32": (
        "**i32** — 32-bit signed integer\n\n"
        "Range: -2,147,483,648 to 2,147,483,647.\n\n"
        "```rattle\n"
        "let x: i32 = -100;\n"
        "```"
    ),
    "i64": (
        "**i64** — 64-bit signed integer\n\n"
        "Range: -9,223,372,036,854,775,808 to 9,223,372,036,854,775,807.\n\n"
        "```rattle\n"
        "let big: i64 = 9_000_000_000;\n"
        "```"
    ),
    "u32": (
        "**u32** — 32-bit unsigned integer\n\n"
        "Range: 0 to 4,294,967,295.\n\n"
        "```rattle\n"
        "let n: u32 = 42;\n"
        "```"
    ),
    "u64": (
        "**u64** — 64-bit unsigned integer\n\n"
        "Range: 0 to 18,446,744,073,709,551,615.\n\n"
        "```rattle\n"
        "let n: u64 = 1_000_000_000_000;\n"
        "```"
    ),
    "usize": (
        "**usize** — pointer-sized unsigned integer\n\n"
        "Width depends on the target platform (32 or 64 bits). Commonly used "
        "for array indices and lengths.\n\n"
        "```rattle\n"
        "let len: usize = arr.len();\n"
        "```"
    ),
    "bool": (
        "**bool** — boolean type\n\n"
        "Values: `true` or `false`.\n\n"
        "```rattle\n"
        "let flag: bool = true;\n"
        "```"
    ),
    "str": (
        "**str** — string type\n\n"
        "An immutable UTF-8 string slice.\n\n"
        "```rattle\n"
        'let greeting: str = "hello";\n'
        "```"
    ),
    "void": (
        "**void** — unit / no-value return type\n\n"
        "Used as the return type of functions that do not return a value.\n\n"
        "```rattle\n"
        "fn print_hello() -> void {\n"
        '    print("hello");\n'
        "}\n"
        "```"
    ),
}


def get_hover(word: str) -> str | None:
    """Return markdown documentation for *word*, or None if unknown."""
    return HOVER_DOCS.get(word)
