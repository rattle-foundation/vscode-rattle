import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { IGrammar, INITIAL, Registry, parseRawGrammar } from "vscode-textmate";
import { createOnigScanner, createOnigString, loadWASM } from "vscode-oniguruma";

const project = path.resolve(__dirname, "..", "..");
const SCOPES: Record<string, string> = {
  "source.rattle": path.join(project, "syntaxes", "rattle.tmLanguage.json"),
  "source.antt": path.join(project, "syntaxes", "antt.tmLanguage.json"),
};

let registry: Registry | undefined;
async function grammar(scope: string): Promise<IGrammar> {
  if (!registry) {
    const wasm = fs.readFileSync(require.resolve("vscode-oniguruma/release/onig.wasm"));
    await loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer);
    registry = new Registry({
      onigLib: Promise.resolve({ createOnigScanner, createOnigString }),
      loadGrammar: async (s) => {
        const p = SCOPES[s];
        return p ? parseRawGrammar(fs.readFileSync(p, "utf8"), p) : null;
      },
    });
  }
  const g = await registry.loadGrammar(scope);
  assert.ok(g, scope);
  return g;
}

interface Tok {
  line: number;
  col: number;
  text: string;
  scopes: string[];
}

async function tokenize(file: string, text: string): Promise<{ tokens: Tok[]; depth: number }> {
  const g = await grammar(file.endsWith(".antt") ? "source.antt" : "source.rattle");
  const root = file.endsWith(".antt") ? "source.antt" : "source.rattle";
  let stack = INITIAL;
  const tokens: Tok[] = [];
  text.split("\n").forEach((ln, i) => {
    const r = g.tokenizeLine(ln, stack);
    for (const t of r.tokens) {
      tokens.push({ line: i + 1, col: t.startIndex + 1, text: ln.slice(t.startIndex, t.endIndex), scopes: t.scopes.filter((s) => s !== root) });
    }
    stack = r.ruleStack;
  });
  return { tokens, depth: stack.depth };
}

function snapshot(tokens: Tok[]): string {
  return (
    tokens
      .filter((t) => t.scopes.length > 0 && t.text.trim() !== "")
      .map((t) => `${t.line}:${t.col} ${JSON.stringify(t.text)} ${t.scopes.join(" ")}`)
      .join("\n") + "\n"
  );
}

const fixtures = path.join(project, "test", "fixtures", "src");
const snaps = path.join(project, "test", "fixtures", "snapshots");

for (const name of fs.readdirSync(fixtures).sort()) {
  test(`snapshot of ${name}`, async () => {
    const text = fs.readFileSync(path.join(fixtures, name), "utf8").replace(/\r\n/g, "\n");
    const { tokens, depth } = await tokenize(name, text);
    assert.equal(depth, 1, "a region is still open at the end of the file");
    const got = snapshot(tokens);
    const file = path.join(snaps, name + ".txt");
    if (process.env.UPDATE_SNAPSHOTS === "1") {
      fs.mkdirSync(snaps, { recursive: true });
      fs.writeFileSync(file, got, "utf8");
      return;
    }
    assert.ok(fs.existsSync(file), `no snapshot ${file}: run npm run snapshots`);
    assert.equal(got, fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n"));
  });
}

async function scopesOf(name: string, line: number, text: string): Promise<string[]> {
  const src = fs.readFileSync(path.join(fixtures, name), "utf8").replace(/\r\n/g, "\n");
  const { tokens } = await tokenize(name, src);
  const t = tokens.find((x) => x.line === line && x.text === text);
  assert.ok(t, `${name}:${line} has no token ${JSON.stringify(text)}`);
  return t.scopes;
}

test("a clause keyword, its name and its AnTT body", async () => {
  assert.deepEqual(await scopesOf("clauses.rt", 9, "requires"), ["keyword.other.clause.rattle"]);
  assert.deepEqual(await scopesOf("clauses.rt", 9, "small"), ["entity.name.label.clause.rattle"]);
  const inside = await scopesOf("clauses.rt", 11, "≤");
  assert.ok(inside.includes("meta.embedded.block.antt"), inside.join(" "));
  assert.ok(inside.includes("keyword.operator.antt"), inside.join(" "));
});

test("ghost, with and without a type, and prove!", async () => {
  assert.deepEqual(await scopesOf("clauses.rt", 17, "ghost"), ["keyword.other.ghost.rattle"]);
  assert.ok((await scopesOf("clauses.rt", 17, "ℕ")).includes("meta.embedded.block.antt"));
  const e = await scopesOf("edge.rt", 14, "prove");
  assert.deepEqual(e, ["keyword.other.prove.rattle"]);
  assert.ok((await scopesOf("edge.rt", 14, " specs.larger ")).includes("meta.embedded.block.antt"));
  assert.deepEqual(await scopesOf("edge.rt", 17, "ghost"), ["keyword.other.ghost.rattle"]);
});

test("braces inside a clause belong to AnTT until the matching one", async () => {
  // line 11: requires { forall (λ x. x ≡ record { a = 1 }.a) }  and the next line must be a clause again
  assert.ok((await scopesOf("edge.rt", 11, ".a) ")).includes("meta.embedded.block.antt"));
  assert.deepEqual(await scopesOf("edge.rt", 12, "ensures"), ["keyword.other.clause.rattle"]);
  assert.deepEqual(await scopesOf("edge.rt", 12, "io"), ["storage.modifier.clause.rattle"]);
  const src = fs.readFileSync(path.join(fixtures, "edge.rt"), "utf8");
  const { tokens } = await tokenize("edge.rt", src);
  assert.equal(tokens.filter((x) => x.line === 13).some((x) => x.scopes.includes("meta.embedded.block.antt")), false);
});

test("Rust forms: nested comments, raw strings, lifetimes, numbers, attributes", async () => {
  const src2 = fs.readFileSync(path.join(fixtures, "edge.rt"), "utf8");
  const { tokens: toks } = await tokenize("edge.rt", src2);
  const on = (line: number) => toks.filter((t) => t.line === line).map((t) => t.scopes.join(" ")).join("|");
  assert.match(on(2), /comment\.block\.rattle/);
  assert.doesNotMatch(on(2), /keyword/);
  assert.match(on(5), /string\.quoted\.double\.raw\.rattle/);
  assert.match(on(6), /string\.quoted\.single\.char\.rattle/);
  assert.match(on(7), /constant\.numeric\.integer\.rattle/);
  assert.match(on(4), /storage\.modifier\.lifetime\.rattle/);
  assert.match(on(3), /meta\.attribute\.rattle/);
});

test("AnTT: a comment in a file is a comment, and a keyword is a keyword", async () => {
  const src = fs.readFileSync(path.join(fixtures, "separate-a-proofs.antt"), "utf8");
  const { tokens } = await tokenize("x.antt", src);
  assert.ok(tokens.some((t) => t.scopes.includes("comment.line.double-dash.antt")));
  assert.ok(tokens.some((t) => t.text === "mod" && t.scopes.includes("keyword.control.antt")));
});

// Every .rt and .antt file of the repository: no region may stay open at the end of a file.
// The repository is found from RATTLE_REPO, or two folders above this project.
const repo = process.env.RATTLE_REPO ?? path.resolve(project, "..", "..");
test("corpus: no file of the repository leaves a region open", async (t) => {
  const roots = ["rattle/library", "rattle/tests/programs", "antt/lib"].map((r) => path.join(repo, r));
  if (!roots.every((r) => fs.existsSync(r))) {
    t.skip("the repository is not beside this project");
    return;
  }
  const files: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (e.name !== "node_modules" && e.name !== ".git") {
          walk(p);
        }
      } else if (e.isFile() && /\.(rt|antt)$/.test(e.name)) {
        files.push(p);
      }
    }
  };
  roots.forEach(walk);
  const open: string[] = [];
  let lines = 0;
  for (const f of files) {
    const text = fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n");
    lines += text.split("\n").length;
    const { depth } = await tokenize(f, text);
    if (depth !== 1) {
      open.push(path.relative(repo, f));
    }
  }
  console.log(`corpus: ${files.length} files, ${lines} lines, ${open.length} leave a region open`);
  assert.deepEqual(open.slice(0, 20), []);
});
