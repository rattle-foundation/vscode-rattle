// Makes a .vsix the same bytes on every build of the same sources: every entry gets the time 2026-01-01 00:00:00, and the entries
// are put in the order of their names. vsce stamps the files it writes itself (manifest, README, CHANGELOG) with the time of the
// build, and adds the others in whatever order the file system answered. Nothing is compressed again: each entry's bytes are moved.
import { readFileSync, writeFileSync } from "node:fs";

const file = process.argv[2];
const buf = readFileSync(file);
const DOS_TIME = 0;
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;
let end = -1;
for (let i = buf.length - 22; i >= 0; i--) {
  if (buf.readUInt32LE(i) === 0x06054b50) {
    end = i;
    break;
  }
}
if (end < 0) {
  throw new Error("not a zip");
}
const count = buf.readUInt16LE(end + 10);
const cdStart = buf.readUInt32LE(end + 16);
const entries = [];
let at = cdStart;
for (let n = 0; n < count; n++) {
  if (buf.readUInt32LE(at) !== 0x02014b50) {
    throw new Error("central directory is damaged");
  }
  const len = 46 + buf.readUInt16LE(at + 28) + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  entries.push({ central: Buffer.from(buf.subarray(at, at + len)), local: buf.readUInt32LE(at + 42), name: buf.toString("utf8", at + 46, at + 46 + buf.readUInt16LE(at + 28)) });
  at += len;
}
// an entry's bytes run from its local header to the next one's (or to the central directory)
const byOffset = [...entries].sort((a, b) => a.local - b.local);
byOffset.forEach((e, i) => {
  const stop = i + 1 < byOffset.length ? byOffset[i + 1].local : cdStart;
  e.block = Buffer.from(buf.subarray(e.local, stop));
  if (e.block.readUInt32LE(0) !== 0x04034b50) {
    throw new Error("a local header is damaged");
  }
  e.block.writeUInt16LE(DOS_TIME, 10);
  e.block.writeUInt16LE(DOS_DATE, 12);
  e.central.writeUInt16LE(DOS_TIME, 12);
  e.central.writeUInt16LE(DOS_DATE, 14);
});
entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
const parts = [];
let offset = 0;
for (const e of entries) {
  e.central.writeUInt32LE(offset, 42);
  parts.push(e.block);
  offset += e.block.length;
}
const newCd = offset;
for (const e of entries) {
  parts.push(e.central);
  offset += e.central.length;
}
const tail = Buffer.from(buf.subarray(end));
tail.writeUInt32LE(newCd, 16);
tail.writeUInt32LE(offset - newCd, 12);
parts.push(tail);
writeFileSync(file, Buffer.concat(parts));
console.log(`${file}: ${count} entries, same time, sorted by name`);
