// Read one observer `day-XXX.jsonl` and keep only the events the frame builder uses, the same filter as the dev
// server's (vite.config.ts). The file is read in 1 MiB chunks, one line at a time: a mega-city day is 60-140 MB, and
// reading it whole held the full text plus every split line in memory at once.
import fs from "node:fs";

const NON_TRANSFER_RE =
  /"cause"\s*:\s*"(?:production|consumption|upkeep|tax|processing|cost|refund|escrow_out|settled_escrow)"/;
const PROD_RE = /"cause"\s*:\s*"production"/;
const BLDG_RE = /"building"\s*:\s*"([^"]+)"/;
const POS_QTY_RE = /"qty"\s*:\s*([1-9]\d*(?:\.\d+)?|0\.[0-9]*[1-9]\d*)/;

const NEWLINE = 0x0a;

// Yields each line of a file without its "\n", like text.split("\n") but without an empty last line after a final
// newline. A "\n" byte never occurs inside a multi-byte UTF-8 character, so splitting the bytes there is safe.
export function* readLines(filePath, chunkBytes = 1 << 20) {
  const fd = fs.openSync(filePath, "r");
  const buf = Buffer.allocUnsafe(chunkBytes);
  let carry = null;
  try {
    let n;
    while ((n = fs.readSync(fd, buf, 0, chunkBytes, null)) > 0) {
      let start = 0;
      for (let nl = buf.indexOf(NEWLINE, 0); nl !== -1 && nl < n; nl = buf.indexOf(NEWLINE, start)) {
        const part = buf.subarray(start, nl);
        yield (carry ? Buffer.concat([carry, part]) : part).toString("utf8");
        carry = null;
        start = nl + 1;
      }
      if (start < n) {
        const rest = buf.subarray(start, n);
        carry = carry ? Buffer.concat([carry, rest]) : Buffer.from(rest);
      }
    }
    if (carry) yield carry.toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
}

export function filterDayEvents(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const events = [];
  const produced = new Set();
  let hasProd = false;
  for (const line of readLines(filePath)) {
    if (line.length <= 10 || line.includes('"channel_delivery_checked"')) continue;
    if (line.includes('"resource_flow"')) {
      if (PROD_RE.test(line)) {
        hasProd = true;
        if (POS_QTY_RE.test(line)) {
          const m = BLDG_RE.exec(line);
          if (m) produced.add(m[1]);
        }
        continue;
      }
      if (NON_TRANSFER_RE.test(line)) continue;
    }
    try {
      const ev = JSON.parse(line);
      if (ev && typeof ev.type === "string") events.push(ev);
    } catch {
      // ignore a truncated line
    }
  }
  if (hasProd) events.push({ type: "_eridu_produced_buildings", data: { ids: [...produced] } });
  return events;
}
