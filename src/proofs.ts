// Putting a text that the compiler prints into proofs/Lib.antt. No dependency on VS Code.
//
// AnTT wants every `from` line above every declaration, and an answer needs the header `mod proofs ... where`. So an answer is
// taken apart: what belongs to the top of the file goes to the top, the rest goes to the end.

const MOD = /^mod proofs\b.*\bwhere\s*$/;
const FROM = /^(pub\s+)?from\s/;

function isTop(line: string): boolean {
  return line.trim() === "" || /^\s*--/.test(line) || FROM.test(line) || MOD.test(line);
}

/** The name that an answer defines: `pub NAME ...` */
export function answerName(answer: string): string | undefined {
  return /^pub\s+(?!from\s|mod\s)(\S+)/m.exec(answer)?.[1];
}

/** `existing` with the answer in it, or undefined when the file already has an answer of that name */
export function addAnswer(existing: string, answer: string): string | undefined {
  const name = answerName(answer);
  const text = answer.replace(/\r\n/g, "\n").replace(/\n*$/, "\n");
  const old = existing.replace(/\r\n/g, "\n");
  const eol = existing.includes("\r\n") ? "\r\n" : "\n";
  if (name !== undefined && old.split("\n").some((l) => l.startsWith(`pub ${name} `))) {
    return undefined;
  }
  if (old.trim() === "") {
    return text;
  }
  const lines = old.replace(/\n*$/, "").split("\n");
  let cut = lines.findIndex((l) => !isTop(l));
  cut = cut < 0 ? lines.length : cut;
  const head = lines.slice(0, cut);
  const rest = lines.slice(cut);
  while (head.length > 0 && head[head.length - 1].trim() === "") {
    head.pop();
  }
  // the comments right above the first declaration stay with it
  let from = head.length;
  while (from > 0 && /^\s*--/.test(head[from - 1])) {
    from--;
  }
  const comments = head.splice(from);
  const hasMod = head.some((l) => MOD.test(l));
  const body: string[] = [];
  for (const l of text.replace(/\n$/, "").split("\n")) {
    if (MOD.test(l)) {
      if (!hasMod) {
        head.push(l);
      }
    } else if (FROM.test(l)) {
      if (!head.includes(l)) {
        head.push(l);
      }
    } else {
      body.push(l);
    }
  }
  const all = [...head, ...comments, ...rest];
  return [...all, "", ...body].join(eol) + eol;
}

/** `existing` with the line that turns on the default tactic, or undefined when it is there */
export function addTactic(existing: string, line: string): string | undefined {
  const want = line.trim();
  const eol = existing.includes("\r\n") ? "\r\n" : "\n";
  if (existing.split(/\r?\n/).some((l) => l.trim() === want)) {
    return undefined;
  }
  return want + eol + existing;
}
