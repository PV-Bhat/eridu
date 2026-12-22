import { describe, expect, it } from "vitest";
import catalogJson from "../../../public/episodes/catalog.json";
import catalogRaw from "../../../public/episodes/catalog.json?raw";
import ep1Json from "../../../public/episodes/ep1.json";
import ep1Raw from "../../../public/episodes/ep1.json?raw";
import ep1VttRaw from "../../../public/episodes/ep1.vtt?raw";
import ep1CueCsvRaw from "../../../public/episodes/ep1-cue-sheet.csv?raw";
import ep2Json from "../../../public/episodes/ep2.json";
import ep2Raw from "../../../public/episodes/ep2.json?raw";
import ep2VttRaw from "../../../public/episodes/ep2.vtt?raw";
import ep2CueCsvRaw from "../../../public/episodes/ep2-cue-sheet.csv?raw";
import ep3Json from "../../../public/episodes/ep3.json";
import ep3Raw from "../../../public/episodes/ep3.json?raw";
import ep3VttRaw from "../../../public/episodes/ep3.vtt?raw";
import ep3CueCsvRaw from "../../../public/episodes/ep3-cue-sheet.csv?raw";
import { validateStoryboard } from "../storyboard";
import { createEpisodeEngine, episodeToStoryboard } from "./episode-engine";
import { validateEpisodeManifest, type EpisodeManifestV1 } from "./episode-manifest";
import { normalizeEpisodeCatalog } from "./episode-shelf";

const ACT2_HONESTY_LINE = "City shown as built on Day 100. After that, only the score is recorded.";

interface ParsedVttCue {
  id: string;
  startSec: number;
  endSec: number;
  lines: string[];
}

interface ParsedCsvRow {
  chapter: number;
  captionId: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  text: string;
  charCount: number;
  lineWrapOk: boolean;
}

function parseVttTimestamp(ts: string): number {
  const m = /^(\d{2}):(\d{2}):(\d{2})\.(\d{3})$/.exec(ts.trim());
  if (!m) throw new Error(`Invalid VTT timestamp: ${ts}`);
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000;
}

function parseWebVtt(raw: string): ParsedVttCue[] {
  const normalized = raw.replace(/\r\n/g, "\n").trim();
  expect(normalized.startsWith("WEBVTT")).toBe(true);
  const blocks = normalized.split(/\n{2,}/);
  const cues: ParsedVttCue[] = [];
  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((l) => l.trimEnd())
      .filter((l) => l.length > 0 && !l.startsWith("NOTE ") && l !== "WEBVTT");
    if (lines.length === 0) continue;
    const timingIdx = lines.findIndex((l) => l.includes(" --> "));
    if (timingIdx < 0) continue;
    const id = timingIdx > 0 ? lines[timingIdx - 1]! : `cue-${cues.length + 1}`;
    const [startRaw, endRaw] = lines[timingIdx]!.split(" --> ");
    const cueLines = lines.slice(timingIdx + 1);
    cues.push({
      id,
      startSec: parseVttTimestamp(startRaw!),
      endSec: parseVttTimestamp(endRaw!),
      lines: cueLines,
    });
  }
  return cues;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function parseCueSheetCsv(raw: string): { header: string; rows: ParsedCsvRow[] } {
  const lines = raw.replace(/\r\n/g, "\n").trim().split("\n");
  const header = lines[0] ?? "";
  const rows: ParsedCsvRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]!);
    expect(cols).toHaveLength(8);
    rows.push({
      chapter: Number(cols[0]),
      captionId: cols[1]!,
      startSec: Number(cols[2]),
      endSec: Number(cols[3]),
      durationSec: Number(cols[4]),
      text: cols[5]!,
      charCount: Number(cols[6]),
      lineWrapOk: cols[7] === "true",
    });
  }
  return { header, rows };
}

const EPISODE_BUNDLES = [
  {
    key: "ep1",
    json: ep1Json,
    raw: ep1Raw,
    vttRaw: ep1VttRaw,
    csvRaw: ep1CueCsvRaw,
    expectedId: "ep1-the-minds-went-quiet",
    expectedRunId: "astra-castle-n20-02",
    expectedCompareRunId: "astra-castle-n20-01",
    expectedDurationSec: 400,
    expectedManifestDurationSec: 400,
    expectedAgentCount: 20,
    expectedVerifiedEvents: 71,
    expectedStatus: "playable" as const,
    expectedLabId: "openai" as const,
    expectedCues: 37,
    hasAuthoredShots: true,
    hasManifestAct2HonestyChip: false,
  },
  {
    key: "ep2",
    json: ep2Json,
    raw: ep2Raw,
    vttRaw: ep2VttRaw,
    csvRaw: ep2CueCsvRaw,
    expectedId: "ep2-the-city-that-slept",
    expectedRunId: "astra-castle-n3-02",
    expectedCompareRunId: "astra-castle-n3-01",
    expectedDurationSec: 360,
    expectedAgentCount: 3,
    expectedVerifiedEvents: 77,
    expectedStatus: "verified_script" as const,
    expectedLabId: "openai" as const,
    expectedCues: 21,
    hasAuthoredShots: true,
    hasManifestAct2HonestyChip: true,
  },
  {
    key: "ep3",
    json: ep3Json,
    raw: ep3Raw,
    vttRaw: ep3VttRaw,
    csvRaw: ep3CueCsvRaw,
    expectedId: "ep3-when-the-machine-stops",
    expectedRunId: "neon-solo-01-b",
    expectedCompareRunId: "sol-solo-01-b",
    expectedDurationSec: 360,
    expectedAgentCount: 1,
    expectedVerifiedEvents: 74,
    expectedStatus: "verified_script" as const,
    expectedLabId: "google" as const,
    expectedCues: 19,
    hasAuthoredShots: true,
    hasManifestAct2HonestyChip: true,
  },
] as const;

describe("Episode catalog.json & Episode 1/2/3 manifests end-to-end", () => {
  it("normalizes public/episodes/catalog.json cleanly into 3 verified entries with full VTT & cue-sheet URLs", () => {
    expect(catalogJson.version).toBe(1);
    expect(catalogJson.episodes).toHaveLength(3);

    const normalized = normalizeEpisodeCatalog(catalogJson);
    expect(normalized).toHaveLength(3);

    for (let i = 0; i < EPISODE_BUNDLES.length; i++) {
      const b = EPISODE_BUNDLES[i]!;
      const entry = normalized[i]!;
      expect(entry.number).toBe(i + 1);
      expect(entry.id).toBe(b.expectedId);
      expect(entry.runId).toBe(b.expectedRunId);
      expect(entry.agentCount).toBe(b.expectedAgentCount);
      expect(entry.durationSec).toBe(b.expectedDurationSec);
      expect(entry.verifiedEventCount).toBe(b.expectedVerifiedEvents);
      expect(entry.status).toBe(b.expectedStatus);
      expect(entry.labId).toBe(b.expectedLabId);
      expect(entry.manifestUrl).toBe(`episodes/${b.key}.json`);
      expect(entry.vttUrl).toBe(`episodes/${b.key}.vtt`);
      expect(entry.cueSheetUrl).toBe(`episodes/${b.key}-cue-sheet.csv`);
    }
  });

  it("validates ep1.json, ep2.json, and ep3.json against EpisodeManifestV1 & EriduStoryboardV1", () => {
    for (const b of EPISODE_BUNDLES) {
      const res = validateEpisodeManifest(b.json);
      expect(res.errors, `${b.key} manifest errors`).toEqual([]);
      expect(res.ok).toBe(true);

      const manifest = res.manifest as EpisodeManifestV1;
      expect(manifest.id).toBe(b.expectedId);
      expect(manifest.runId).toBe(b.expectedRunId);
      expect(manifest.compareRunId).toBe(b.expectedCompareRunId);
      expect(manifest.durationSec).toBe(
        "expectedManifestDurationSec" in b ? b.expectedManifestDurationSec : b.expectedDurationSec,
      );
      expect(manifest.chapters).toHaveLength(6);

      // Compiled 4K storyboard must validate with 0 errors and semantic-anchor camera targets only
      const sb = episodeToStoryboard(manifest, { fps: 30 });
      const sbr = validateStoryboard(sb);
      expect(sbr.ok, `${b.key} storyboard errors: ${sbr.ok ? "" : sbr.errors.join("; ")}`).toBe(true);

      for (const ch of manifest.chapters) {
        if (b.hasAuthoredShots) {
          expect(ch.shots.length, `${b.key} ${ch.id} authored shots`).toBeGreaterThan(0);
          const shotSum = ch.shots.reduce((acc, s) => acc + s.durationSec, 0);
          expect(shotSum).toBeCloseTo(ch.durationSec, 4);
          for (const shot of ch.shots) {
            expect(Array.isArray(shot.camera.target), `${b.key} ${shot.id} must use semantic anchor, not literal vec3`).toBe(false);
          }
        }

        // At most 3 concurrent evidence chips at every integer second (Blueprint §2.3)
        for (let t = 0; t <= ch.durationSec; t++) {
          const active = ch.evidence.filter((e) => t >= e.atSec && t <= e.atSec + e.holdSec);
          expect(active.length, `${b.key} ${ch.id} t=${t}s concurrent evidence`).toBeLessThanOrEqual(3);
        }

        // Every Act II chapter in manifests without automatic player badge carries the standing Day 100 honesty notice
        if (ch.act === 2 && b.hasManifestAct2HonestyChip) {
          const honesty = ch.evidence.find(
            (e) => e.value === ACT2_HONESTY_LINE && e.atSec === 0 && e.holdSec >= ch.durationSec,
          );
          expect(honesty, `${b.key} ${ch.id} missing standing Act II honesty chip`).toBeDefined();
        }
      }
    }
  });

  it("drives ep2 and ep3 cleanly through EpisodeEngine seek, stepInside/resume, and reducedMotion", () => {
    for (const b of EPISODE_BUNDLES.slice(1)) {
      const manifest = validateEpisodeManifest(b.json).manifest!;
      const engine = createEpisodeEngine(manifest, { autoRaf: false });

      // Step through every chapter at its first evidence timestamp
      for (const ch of manifest.chapters) {
        const probeSec = Math.min(ch.durationSec - 1, (ch.evidence[0]?.atSec ?? 4) + 1);
        const snap = engine.seekChapter(ch.index, probeSec);
        expect(snap.chapterIndex).toBe(ch.index);
        expect(snap.activeEvidence.length).toBeGreaterThan(0);
        expect(snap.activeEvidence.length).toBeLessThanOrEqual(3);
      }

      // Step inside Chapter 4 and verify exact resume round-trip
      engine.seekChapter(4, 22);
      const saved = engine.stepInside({
        pose: { pos: [120, 80, 140], target: [0, 0, 0], fovDeg: 45 },
      });
      expect(saved.fromToken).toBe(`${b.key}.4@22`);
      expect(engine.getState().status).toBe("stepped_inside");

      const resumed = engine.resume({ autoPlay: false });
      expect(resumed.snapshot.chapterIndex).toBe(4);
      expect(resumed.snapshot.chapterLocalSec).toBeCloseTo(22, 3);
      expect(resumed.pose?.pos).toEqual([120, 80, 140]);

      // Reduced motion collapses camera easing to instant cuts
      const rmSnap = engine.setReducedMotion(true);
      expect(rmSnap.reducedMotion).toBe(true);
      const rmSb = engine.toStoryboard({ reducedMotion: true });
      for (const shot of rmSb.shots) {
        expect(shot.camera.ease).toBe("step");
        expect(shot.camera.orbitDegPerSec).toBe(0);
      }

      engine.dispose();
    }
  });

  it("verifies ep1/ep2/ep3 WebVTT tracks and narration CSV cue sheets satisfy <= 2x46 (92 char) subtitle budgets", () => {
    for (const b of EPISODE_BUNDLES) {
      const cues = parseWebVtt(b.vttRaw);
      const csv = parseCueSheetCsv(b.csvRaw);

      expect(csv.header).toBe("chapter,caption_id,start_sec,end_sec,duration_sec,text,char_count,line_wrap_ok");
      expect(cues).toHaveLength(b.expectedCues);
      expect(csv.rows).toHaveLength(b.expectedCues);

      let prevEnd = -1;
      const chaptersSeen = new Set<number>();

      for (let i = 0; i < cues.length; i++) {
        const cue = cues[i]!;
        const row = csv.rows[i]!;

        // VTT geometry & timing invariants
        expect(cue.id).toBe(row.captionId);
        expect(cue.startSec).toBeCloseTo(row.startSec, 3);
        expect(cue.endSec).toBeCloseTo(row.endSec, 3);
        expect(cue.startSec).toBeLessThan(cue.endSec);
        expect(cue.startSec, `${b.key} ${cue.id} overlaps previous cue`).toBeGreaterThanOrEqual(prevEnd - 0.001);
        expect(cue.endSec, `${b.key} ${cue.id} exceeds duration`).toBeLessThanOrEqual(b.expectedDurationSec + 0.001);
        prevEnd = cue.endSec;

        // 2-line x 46-char (<= 92 char) Newsreader subtitle budget
        expect(cue.lines.length, `${b.key} ${cue.id} > 2 lines`).toBeGreaterThanOrEqual(1);
        expect(cue.lines.length, `${b.key} ${cue.id} > 2 lines`).toBeLessThanOrEqual(2);
        for (const line of cue.lines) {
          expect(line.length, `${b.key} ${cue.id} line > 46 chars: "${line}"`).toBeLessThanOrEqual(46);
        }

        const joined = cue.lines.join(" ");
        expect(joined).toBe(row.text);
        expect(joined.length).toBe(row.charCount);
        expect(row.charCount).toBeLessThanOrEqual(92);
        expect(row.lineWrapOk).toBe(true);
        expect(row.durationSec).toBeCloseTo(row.endSec - row.startSec, 3);

        // Zero unresolved {Agent-N} tokens in exported subtitles
        expect(joined).not.toMatch(/\{Agent-\d+\}/);
        chaptersSeen.add(row.chapter);
      }

      expect([...chaptersSeen].sort((a, bNum) => a - bNum)).toEqual([1, 2, 3, 4, 5, 6]);
    }
  });

  it("enforces Dawn Override (#423) and brand hygiene across catalog.json and all ep1/ep2/ep3 files", () => {
    const allAssets: Array<[string, string]> = [
      ["catalog.json", catalogRaw],
      ...EPISODE_BUNDLES.flatMap(
        (b): Array<[string, string]> => [
          [`${b.key}.json`, b.raw],
          [`${b.key}.vtt`, b.vttRaw],
          [`${b.key}-cue-sheet.csv`, b.csvRaw],
        ],
      ),
    ];

    for (const [name, content] of allAssets) {
      expect(content, `${name} contains forbidden dusk string`).not.toMatch(/\bdusk\b|synthwave_dusk|cyber_dusk/i);
      expect(content, `${name} contains retired coral hex`).not.toMatch(/#e8846b/i);
      expect(content, `${name} contains merged OpenERiDU/OpenEridu typo`).not.toMatch(/\b(?:OpenERiDU|OpenEridu)\b/);
    }

    // Zero em dashes in authored Episode 2, Episode 3, and catalog assets
    for (const [name, content] of [
      ["catalog.json", catalogRaw],
      ["ep2.json", ep2Raw],
      ["ep2.vtt", ep2VttRaw],
      ["ep2-cue-sheet.csv", ep2CueCsvRaw],
      ["ep3.json", ep3Raw],
      ["ep3.vtt", ep3VttRaw],
      ["ep3-cue-sheet.csv", ep3CueCsvRaw],
    ] as const) {
      expect(content, `${name} contains em dash`).not.toContain("\u2014");
    }
  });
});
