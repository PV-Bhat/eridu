import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { allowedFile } from "../data-guard.js";

let dir, roots;

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "eridu-guard-"));
  const run = path.join(dir, "runs", "game");
  for (const sub of ["observer", "private"]) fs.mkdirSync(path.join(run, sub), { recursive: true });
  fs.writeFileSync(path.join(run, "observer", "run_manifest.json"), "{}");
  fs.writeFileSync(path.join(run, "private", "note.json"), "secret");
  fs.writeFileSync(path.join(run, "run.sqlite"), "journal");
  const outside = path.join(dir, "outside", "observer");
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(outside, "x.json"), "outside");
  fs.symlinkSync(path.join(dir, "outside"), path.join(dir, "runs", "link"), "junction");
  fs.symlinkSync(path.join(run, "private"), path.join(run, "observer", "sneaky"), "junction");
  roots = [path.join(dir, "runs")];
});

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("the dev server's data guard", () => {
  const p = (...parts) => path.join(dir, "runs", ...parts);

  it("serves observer files", () => {
    expect(allowedFile(roots, p("game", "observer", "run_manifest.json"), false)).not.toBeNull();
  });

  it("refuses private files unless private reading is on", () => {
    expect(allowedFile(roots, p("game", "private", "note.json"), false)).toBeNull();
    expect(allowedFile(roots, p("game", "private", "note.json"), true)).not.toBeNull();
  });

  it("refuses the journal and anything outside an observer folder", () => {
    expect(allowedFile(roots, p("game", "run.sqlite"), false)).toBeNull();
    expect(allowedFile(roots, p("game", "run.sqlite"), true)).toBeNull();
  });

  it("refuses another spelling of a private path", () => {
    const upper = p("game", "PRIVATE", "note.json");
    expect(allowedFile(roots, upper, false)).toBeNull();
  });

  it("refuses a link that leads outside the roots or into private", () => {
    expect(allowedFile(roots, p("link", "observer", "x.json"), false)).toBeNull();
    expect(allowedFile(roots, p("game", "observer", "sneaky", "note.json"), false)).toBeNull();
  });

  it("refuses paths that climb out", () => {
    expect(allowedFile(roots, path.join(dir, "runs", "..", "outside", "observer", "x.json"), false)).toBeNull();
  });
});
