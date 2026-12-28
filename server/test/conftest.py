"""Shared fixtures for rattle-lsp tests."""

from __future__ import annotations

import pytest

# ---------------------------------------------------------------------------
# Common Rattle source samples
# ---------------------------------------------------------------------------

SIMPLE_FN = """\
fn add(x: i32, y: i32) -> i32 {
    return x + y;
}
"""

MULTI_FN = """\
fn add(x: i32, y: i32) -> i32 {
    return x + y;
}

fn main() {
    let result = add(1, 2);
    return result;
}
"""

STRUCT_SRC = """\
struct Point {
    x: i32,
    y: i32,
}

fn distance(p: Point) -> i32 {
    return p.x + p.y;
}
"""

CONTRACT_SRC = """\
fn safe_div(a: i32, b: i32) -> i32
    requires b != 0
    ensures result * b == a
{
    return a / b;
}
"""

UNICODE_IDENTS = """\
fn greet(name: str) -> str {
    let caf\u00e9 = "coffee";
    let \u00fcber = true;
    return name;
}
"""

LARGE_FN_TEMPLATE = """\
fn func_{n}(x: i32) -> i32 {{
    let y = x + {n};
    return y;
}}
"""


@pytest.fixture
def simple_fn() -> str:
    return SIMPLE_FN


@pytest.fixture
def multi_fn() -> str:
    return MULTI_FN


@pytest.fixture
def struct_src() -> str:
    return STRUCT_SRC


@pytest.fixture
def contract_src() -> str:
    return CONTRACT_SRC


@pytest.fixture
def unicode_src() -> str:
    return UNICODE_IDENTS


@pytest.fixture
def large_source() -> str:
    """Generate a large Rattle source (~1000 functions)."""
    parts = []
    for i in range(1000):
        parts.append(LARGE_FN_TEMPLATE.format(n=i))
    return "\n".join(parts)


URI = "file:///test.rt"


@pytest.fixture
def uri() -> str:
    return URI
