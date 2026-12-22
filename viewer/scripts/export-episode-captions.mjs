#!/usr/bin/env node
/**
 * Project ERiDU — Episode WebVTT & VO Cue-Sheet Exporter (Sprint 7 v12.3.0)
 *
 * Usage:
 *   node scripts/export-episode-captions.mjs [public/episodes/ep1.json]
 *
 * Reads an EpisodeManifestV1 JSON file, resolves `{Agent-N}` tokens to canonical
 * house display names (matching `src/prototype/agent-palette.ts`), wraps & subdivides
 * captions cleanly to the Blueprint §2.3 2-line × 46-char (<= 92 char) subtitle budget,
 * and writes:
 *   - `<dir>/<stem>.vtt`           (valid WebVTT subtitle track)
 *   - `<dir>/<stem>-cue-sheet.csv` (VO & caption cue sheet with validation columns)
 *
 * Exits 0 only when 100% of emitted cues pass `char_count <= 92` and `<= 2 lines × 46 chars`.
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const MAX_CHARS_PER_LINE = 46;
const MAX_LINES = 2;
const MAX_CUE_CHARS = MAX_CHARS_PER_LINE * MAX_LINES; // 92

/** Canonical house display names matching `src/prototype/agent-palette.ts` `COLOR_SWATCHES`. */
const HOUSE_NAMES = [
  "Cobalt",
  "Vermilion",
  "Sage",
  "Amber",
  "Plum",
  "Teal",
  "Coral",
  "Indigo",
  "Ochre",
  "Jade",
  "Crimson",
  "Cerulean",
  "Orchid",
  "Copper",
  "Moss",
  "Slate",
  "Ruby",
  "Azure",
  "Berry",
  "Pine",
  "Terracotta",
  "Saffron",
  "Cyan",
  "Rose",
];

function seatDisplayName(seat) {
  const m = /(\d+)/.exec(String(seat));
  if (!m) return String(seat);
  const rawNum = Number.parseInt(m[1], 10);
  if (!Number.isFinite(rawNum)) return String(seat);
  const oneBased =
    rawNum === 0 && /^S00$/i.test(seat)
      ? 1
      : seat.startsWith("S")
        ? rawNum + 1
        : rawNum;
  const idx = Math.max(0, oneBased - 1);
  const base = HOUSE_NAMES[idx % HOUSE_NAMES.length];
  const tier = Math.floor(idx / HOUSE_NAMES.length);
  return tier === 0 ? base : `${base} ${tier + 1}`;
}

function resolveAgentTokens(text) {
  return String(text).replace(/\{(Agent-\d+|S\d+)\}/g, (_match, seat) => seatDisplayName(seat));
}

/**
 * Wrap `text` into balanced lines each `<= maxLineChars` characters.
 * Returns `{ ok, lines }` where `ok` is true iff `lines.length <= maxLines` and every line `<= maxLineChars`.
 */
function wrapBalanced(text, maxLineChars = MAX_CHARS_PER_LINE, maxLines = MAX_LINES) {
  const clean = text.trim().replace(/\s+/g, " ");
  if (!clean) return { ok: true, lines: [] };
  if (clean.length <= maxLineChars) return { ok: true, lines: [clean] };

  const words = clean.split(" ");
  // Greedy check first; if it fits in 2 lines, choose the most visually balanced split.
  if (maxLines === 2) {
    let best = null;
    for (let i = 1; i < words.length; i++) {
      const l1 = words.slice(0, i).join(" ");
      const l2 = words.slice(i).join(" ");
      if (l1.length <= maxLineChars && l2.length <= maxLineChars) {
        const diff = Math.abs(l1.length - l2.length);
        if (!best || diff < best.diff) {
          best = { diff, lines: [l1, l2] };
        }
      }
    }
    if (best) return { ok: true, lines: best.lines };
  }

  // Fallback greedy line break (for diagnostic reporting or >2 lines detection)
  const lines = [];
  let cur = "";
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= maxLineChars) {
      cur += ` ${w}`;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  const ok = lines.length <= maxLines && lines.every((l) => l.length <= maxLineChars);
  return { ok, lines };
}

/**
 * Split a single sentence/clause that cannot wrap into `<= 2 × 46` chars at a natural
 * phrase/word boundary near the midpoint so every emitted piece fits cleanly.
 */
function splitOversizedClause(clause) {
  const words = clause.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return [clause.trim()];

  const PREFERRED_BREAK_WORDS = new Set(["for", "with", "from", "into", "while", "where", "when", "that", "and", "but", "or", "on", "in", "to"]);
  let bestIdx = -1;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let i = 1; i < words.length; i++) {
    const left = words.slice(0, i).join(" ");
    const right = words.slice(i).join(" ");
    if (left.length <= MAX_CUE_CHARS && right.length <= MAX_CUE_CHARS && wrapBalanced(left).ok && wrapBalanced(right).ok) {
      const balance = Math.abs(left.length - right.length);
      const bonus = PREFERRED_BREAK_WORDS.has(words[i].toLowerCase()) ? -12 : 0;
      const score = balance + bonus;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
  }

  if (bestIdx > 0) {
    return [words.slice(0, bestIdx).join(" "), words.slice(bestIdx).join(" ")];
  }

  // Recursive fallback for very long unpunctuated spans
  const mid = Math.max(1, Math.floor(words.length / 2));
  return [
    ...splitOversizedClause(words.slice(0, mid).join(" ")),
    ...splitOversizedClause(words.slice(mid).join(" ")),
  ];
}

/**
 * Split text longer than 2 lines × 46 chars at natural sentence (or clause/phrase) boundaries
 * so every resulting segment satisfies `char_count <= 92` and `<= 2 lines × 46 chars`.
 */
function splitIntoCompliantChunks(text) {
  const clean = text.trim().replace(/\s+/g, " ");
  const initial = wrapBalanced(clean);
  if (initial.ok && clean.length <= MAX_CUE_CHARS) {
    return [{ text: clean, lines: initial.lines }];
  }

  // Split at sentence boundaries first (never split inside decimals like 6.2 or 851.68)
  const sentences = clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length === 0) sentences.push(clean);

  // If any individual sentence still exceeds 2 × 46, break at clause or phrase/word boundaries
  const atoms = [];
  for (const s of sentences) {
    const w = wrapBalanced(s);
    if (w.ok && s.length <= MAX_CUE_CHARS) {
      atoms.push(s);
      continue;
    }
    const clauses = s.split(/(?<=[,;:])\s+/).filter(Boolean);
    const clausePacked = [];
    let cBuf = "";
    for (const cl of clauses) {
      const cand = cBuf ? `${cBuf} ${cl}` : cl;
      if (cand.length <= MAX_CUE_CHARS && wrapBalanced(cand).ok) {
        cBuf = cand;
      } else {
        if (cBuf) clausePacked.push(cBuf);
        cBuf = cl;
      }
    }
    if (cBuf) clausePacked.push(cBuf);

    for (const cp of clausePacked) {
      if (cp.length <= MAX_CUE_CHARS && wrapBalanced(cp).ok) {
        atoms.push(cp);
      } else {
        atoms.push(...splitOversizedClause(cp));
      }
    }
  }

  // Greedily pack adjacent sentences/atoms that still fit inside 2 × 46
  const packed = [];
  let buf = "";
  for (const atom of atoms) {
    const cand = buf ? `${buf} ${atom}` : atom;
    if (cand.length <= MAX_CUE_CHARS && wrapBalanced(cand).ok) {
      buf = cand;
    } else {
      if (buf) packed.push(buf);
      buf = atom;
    }
  }
  if (buf) packed.push(buf);

  return packed.map((chunk) => ({
    text: chunk,
    lines: wrapBalanced(chunk).lines,
  }));
}

function formatVttTime(seconds) {
  const msTotal = Math.max(0, Math.round(seconds * 1000));
  const hrs = Math.floor(msTotal / 3_600_000);
  const mins = Math.floor((msTotal % 3_600_000) / 60_000);
  const secs = Math.floor((msTotal % 60_000) / 1000);
  const ms = msTotal % 1000;
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

function csvEscape(val) {
  const s = String(val);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

function main() {
  const strictRaw = process.argv.includes("--strict-raw");
  const positional = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const inputArg = positional[0] || "public/episodes/ep1.json";
  const manifestPath = path.resolve(process.cwd(), inputArg);

  if (!fs.existsSync(manifestPath)) {
    console.error(`ERROR: Episode manifest not found: ${manifestPath}`);
    process.exit(1);
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (!Array.isArray(manifest.chapters) || manifest.chapters.length === 0) {
    console.error("ERROR: Episode manifest has no chapters.");
    process.exit(1);
  }

  const outDir = path.dirname(manifestPath);
  const stem = path.basename(manifestPath, ".json");
  const vttPath = path.join(outDir, `${stem}.vtt`);
  const csvPath = path.join(outDir, `${stem}-cue-sheet.csv`);

  const cues = [];
  const rawOverBudget = [];
  const emittedFailures = [];

  let chapterStartSec = 0;
  for (const chapter of manifest.chapters) {
    const chDuration = Number(chapter.durationSec) || 0;
    const chEndSec = chapterStartSec + chDuration;

    for (const cap of chapter.captions || []) {
      const resolvedText = resolveAgentTokens(cap.text).trim().replace(/\s+/g, " ");
      const rawWrap = wrapBalanced(resolvedText);
      const rawFits = resolvedText.length <= MAX_CUE_CHARS && rawWrap.ok;
      if (!rawFits) {
        rawOverBudget.push({
          id: cap.id,
          charCount: resolvedText.length,
          lines: rawWrap.lines.length,
        });
      }

      const absStart = chapterStartSec + Number(cap.atSec || 0);
      const absEnd = Math.min(chEndSec, absStart + Number(cap.holdSec || 0));
      const totalDur = Math.max(0.1, absEnd - absStart);

      const chunks = strictRaw
        ? [{ text: resolvedText, lines: rawWrap.lines }]
        : splitIntoCompliantChunks(resolvedText);

      const totalChars = Math.max(1, chunks.reduce((acc, c) => acc + c.text.length, 0));
      let cursor = absStart;

      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        const cueId = chunks.length === 1 ? cap.id : `${cap.id}.${i + 1}`;
        const share = i === chunks.length - 1 ? absEnd - cursor : totalDur * (chunk.text.length / totalChars);
        const startSec = round3(cursor);
        const endSec = round3(i === chunks.length - 1 ? absEnd : cursor + share);
        const durationSec = round3(Math.max(0, endSec - startSec));
        cursor = endSec;

        const check = wrapBalanced(chunk.text);
        const charCount = chunk.text.length;
        const lineWrapOk =
          charCount <= MAX_CUE_CHARS &&
          check.ok &&
          check.lines.length <= MAX_LINES &&
          check.lines.every((l) => l.length <= MAX_CHARS_PER_LINE);

        if (!lineWrapOk || !(endSec > startSec)) {
          emittedFailures.push({
            cueId,
            charCount,
            lines: check.lines,
            startSec,
            endSec,
          });
        }

        cues.push({
          chapter: chapter.index,
          chapterId: chapter.id,
          chapterTitle: chapter.title,
          captionId: cueId,
          startSec,
          endSec,
          durationSec,
          text: chunk.text,
          lines: check.lines,
          charCount,
          lineWrapOk,
          quote: cap.quote
            ? {
                seat: cap.quote.seat,
                speaker: seatDisplayName(cap.quote.seat),
                day: cap.quote.day,
              }
            : null,
        });
      }
    }

    chapterStartSec = chEndSec;
  }

  // Verify chronological ordering & zero overlap across emitted cues
  for (let i = 1; i < cues.length; i++) {
    const prev = cues[i - 1];
    const cur = cues[i];
    if (cur.startSec < prev.endSec - 0.001) {
      emittedFailures.push({
        cueId: cur.captionId,
        reason: `overlaps previous cue ${prev.captionId} (${prev.endSec}s > ${cur.startSec}s)`,
      });
    }
  }

  // Build WebVTT output
  const vttLines = [
    "WEBVTT",
    `NOTE Episode ${manifest.number}: ${manifest.title} (${manifest.id})`,
    `NOTE Run: ${manifest.runId} | Model: ${manifest.model?.display ?? "unknown"} | Duration: ${manifest.durationSec}s`,
    "",
  ];

  let lastChapter = -1;
  for (const cue of cues) {
    if (cue.chapter !== lastChapter) {
      vttLines.push(`NOTE Chapter ${cue.chapter}: ${cue.chapterTitle}`);
      vttLines.push("");
      lastChapter = cue.chapter;
    }
    if (cue.quote) {
      vttLines.push(`NOTE Quote: ${cue.quote.speaker} (${cue.quote.seat}) · Day ${cue.quote.day}`);
    }
    vttLines.push(cue.captionId);
    vttLines.push(`${formatVttTime(cue.startSec)} --> ${formatVttTime(cue.endSec)}`);
    for (const ln of cue.lines) {
      vttLines.push(ln);
    }
    vttLines.push("");
  }

  // Build CSV cue sheet output
  const csvRows = [
    "chapter,caption_id,start_sec,end_sec,duration_sec,text,char_count,line_wrap_ok",
    ...cues.map((c) =>
      [
        c.chapter,
        csvEscape(c.captionId),
        c.startSec.toFixed(3),
        c.endSec.toFixed(3),
        c.durationSec.toFixed(3),
        csvEscape(c.text),
        c.charCount,
        c.lineWrapOk ? "true" : "false",
      ].join(","),
    ),
  ];

  fs.writeFileSync(vttPath, vttLines.join("\n"), "utf8");
  fs.writeFileSync(csvPath, `${csvRows.join("\n")}\n`, "utf8");

  const maxChars = cues.reduce((m, c) => Math.max(m, c.charCount), 0);
  const maxLineLen = cues.reduce(
    (m, c) => Math.max(m, ...c.lines.map((l) => l.length)),
    0,
  );
  const maxLineCount = cues.reduce((m, c) => Math.max(m, c.lines.length), 0);

  console.log(`Exported Episode ${manifest.number} captions from ${path.relative(process.cwd(), manifestPath)}:`);
  console.log(`  WebVTT:    ${path.relative(process.cwd(), vttPath)} (${cues.length} cues)`);
  console.log(`  Cue Sheet: ${path.relative(process.cwd(), csvPath)} (${cues.length} rows)`);
  console.log(`  Budget:    max_chars=${maxChars}/${MAX_CUE_CHARS}, max_line=${maxLineLen}/${MAX_CHARS_PER_LINE}, max_lines=${maxLineCount}/${MAX_LINES}`);
  if (rawOverBudget.length > 0 && !strictRaw) {
    console.log(
      `  Auto-split ${rawOverBudget.length} multi-sentence manifest caption(s) into <=${MAX_CUE_CHARS}-char 2-line sub-cues: ${rawOverBudget.map((r) => `${r.id}(${r.charCount})`).join(", ")}`,
    );
  }

  if (emittedFailures.length > 0) {
    console.error(`\nCAPTION VALIDATION FAILED (${emittedFailures.length} issue(s)):`);
    for (const f of emittedFailures) {
      console.error(`  - ${f.cueId}: ${f.reason || `chars=${f.charCount}, lines=${JSON.stringify(f.lines)}`}`);
    }
    process.exit(1);
  }

  console.log(`PASS: All ${cues.length}/${cues.length} cues satisfy <= ${MAX_CUE_CHARS} chars (${MAX_LINES} lines × ${MAX_CHARS_PER_LINE} chars).`);
}

main();
