import { describe, expect, it } from "vitest";
import { applyCodeEdits, diffHunks, resolveCodeFile } from "@/lib/ai/code";
import { parseReply, proposalSchema } from "@/lib/ai/proposal";

const SRC = "#include <Arduino.h>\nint score = 0;\nvoid setup() {\n  Serial.begin(115200);\n}\nvoid loop() {\n  delay(10);\n}\n";

describe("applying exact edits", () => {
  it("replaces text that matches once", () => {
    const r = applyCodeEdits(SRC, [{ find: "int score = 0;", replace: "int score = 0;\nint games = 0;" }]);
    expect(r.ok && r.text).toContain("int games = 0;");
  });
  it("applies several edits in order", () => {
    const r = applyCodeEdits(SRC, [{ find: "delay(10);", replace: "delay(20);" }, { find: "delay(20);", replace: "delay(30);" }]);
    expect(r.ok && r.text).toContain("delay(30);");
  });
  it("refuses text that is missing, repeated, empty or unchanged", () => {
    expect(applyCodeEdits(SRC, [{ find: "nope", replace: "x" }])).toMatchObject({ ok: false });
    expect(applyCodeEdits("a\na\n", [{ find: "a", replace: "b" }])).toMatchObject({ ok: false, error: expect.stringContaining("2 places") });
    expect(applyCodeEdits(SRC, [{ find: "", replace: "x" }])).toMatchObject({ ok: false });
    expect(applyCodeEdits(SRC, [{ find: "delay(10);", replace: "delay(10);" }])).toMatchObject({ ok: false, error: expect.stringContaining("not alter") });
  });
  it("keeps one failed edit from changing anything", () => {
    const r = applyCodeEdits(SRC, [{ find: "delay(10);", replace: "delay(1);" }, { find: "missing", replace: "x" }]);
    expect(r.ok).toBe(false); if (!r.ok) expect(r.index).toBe(1);
  });
  it("does not treat dollar signs as patterns", () => {
    const r = applyCodeEdits("a = 1;", [{ find: "a = 1;", replace: "a = '$&$1';" }]);
    expect(r.ok && r.text).toBe("a = '$&$1';");
  });
  it("matches plain line ends in a CRLF file and keeps CRLF", () => {
    const r = applyCodeEdits("a\r\nb\r\nc\r\n", [{ find: "a\nb", replace: "a\nB\nb" }]);
    expect(r.ok && r.text).toBe("a\r\nB\r\nb\r\nc\r\n");
  });
});

describe("finding the file", () => {
  const files = [{ id: "1", title: "main.ino", path: null, currentRevision: 2 }, { id: "2", title: "scoreboard.html", path: "preview/scoreboard.html", currentRevision: 1 }, { id: "3", title: "empty.ino", path: null, currentRevision: 0 }, { id: "4", title: "Dup", path: null, currentRevision: 1 }, { id: "5", title: "dup", path: null, currentRevision: 1 }];
  it("matches by name or path, ignoring case", () => { expect(resolveCodeFile(files, " MAIN.INO ")).toMatchObject({ ok: true, file: { id: "1" } }); });
  it("refuses unknown, duplicate, empty and preview files", () => {
    expect(resolveCodeFile(files, "other.ino").ok).toBe(false);
    expect(resolveCodeFile(files, "dup").ok).toBe(false);
    expect(resolveCodeFile(files, "empty.ino").ok).toBe(false);
    const p = resolveCodeFile(files, "preview/scoreboard.html"); expect(p.ok).toBe(false); if (!p.ok) expect(p.error).toContain("preview proposal");
    expect(resolveCodeFile(files, "").ok).toBe(false);
  });
});

describe("showing the change", () => {
  it("shows only changed lines with a little around them", () => {
    const before = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join("\n");
    const after = before.replace("line 15", "line fifteen");
    const h = diffHunks(before, after);
    expect(h.added).toBe(1); expect(h.removed).toBe(1); expect(h.hunks).toHaveLength(1);
    expect(h.hunks[0].gapBefore).toBe(11); expect(h.hunks[0].lines.length).toBe(8);
  });
});

describe("code change proposals", () => {
  const ok = { kind: "code_change", title: "Add a games counter", file: "main.ino", edits: [{ find: "int score = 0;", replace: "int score = 0;\nint games = 0;" }] };
  it("accepts a well formed change and reads it from an answer", () => {
    expect(proposalSchema.safeParse(ok).success).toBe(true);
    const p = parseReply("Done.\n\n```buildlab-proposal\n" + JSON.stringify(ok) + "\n```");
    expect(p.error).toBeNull(); expect(p.proposal?.kind).toBe("code_change");
  });
  it("refuses extra fields, no edits and too many edits", () => {
    expect(proposalSchema.safeParse({ ...ok, run: true }).success).toBe(false);
    expect(proposalSchema.safeParse({ ...ok, edits: [] }).success).toBe(false);
    expect(proposalSchema.safeParse({ ...ok, edits: Array.from({ length: 21 }, () => ok.edits[0]) }).success).toBe(false);
    expect(proposalSchema.safeParse({ ...ok, edits: [{ find: "a", replace: "b", extra: 1 }] }).success).toBe(false);
  });
});

import { mockProvider } from "@/lib/ai/providers";
describe("test provider code change", () => {
  it("edits the first line of the first code file it is shown, and fits the file", async () => {
    const sys = "PROPOSALS ARE ALLOWED. LEVEL: beginner\nCODE (current versions, may be shortened)\n--- main.ino (version 2)\n#include <Arduino.h>\nint score = 0;\n";
    const r = await mockProvider().complete({ model: "mock-1", system: sys, messages: [{ role: "user", content: "Change the code please" }], maxTokens: 100 });
    const p = parseReply(r.text);
    expect(p.proposal?.kind).toBe("code_change");
    if (p.proposal?.kind === "code_change") {
      expect(p.proposal.file).toBe("main.ino");
      expect(applyCodeEdits("#include <Arduino.h>\nint score = 0;\n", p.proposal.edits ?? []).ok).toBe(true);
    }
  });
});

import { nameTaken, newFileHunks, newFileName } from "@/lib/ai/code";
describe("new code files", () => {
  it("accepts plain names only", () => {
    expect(newFileName("scoreboard.ino")).toBe("scoreboard.ino");
    expect(newFileName(" my sketch.ino ")).toBe("my-sketch.ino");
    expect(newFileName("../../etc/passwd")).toBe("passwd");
    expect(newFileName("preview/x.html")).toBe("x.html");
    for (const bad of ["", ".hidden", "-x", "a/", "name with $.ino", "x".repeat(101)]) expect(newFileName(bad), bad).toBeNull();
  });
  it("sees a taken name by title or path, ignoring case", () => {
    expect(nameTaken([{ title: "Main.ino", path: null }], "main.ino")).toBe(true);
    expect(nameTaken([{ title: "x", path: "src/a.ino" }], "SRC/a.ino")).toBe(true);
    expect(nameTaken([{ title: "x", path: null }], "y")).toBe(false);
  });
  it("shows a new file as all additions and caps what is shown", () => {
    const h = newFileHunks("a\nb\nc\n"); expect(h.added).toBe(3); expect(h.hunks[0].lines.map((l) => l.type)).toEqual(["add", "add", "add"]);
    const big = newFileHunks(Array.from({ length: 1000 }, (_, i) => String(i)).join("\n")); expect(big.added).toBe(1000); expect(big.hunks[0].lines.length).toBe(600);
  });
  it("a code proposal is edits or a body, never both or neither", () => {
    const base = { kind: "code_change", title: "t", file: "a.ino" };
    expect(proposalSchema.safeParse({ ...base, body: "int x;" }).success).toBe(true);
    expect(proposalSchema.safeParse({ ...base, body: "int x;", edits: [{ find: "a", replace: "b" }] }).success).toBe(false);
    expect(proposalSchema.safeParse(base).success).toBe(false);
    expect(proposalSchema.safeParse({ ...base, file: "../a b/.ino", body: "x" }).success).toBe(false);
    expect(proposalSchema.safeParse({ ...base, body: "x".repeat(150_001) }).success).toBe(false);
  });
  it("the test provider offers a first sketch that passes the checks", async () => {
    const r = await mockProvider().complete({ model: "mock-1", system: "PROPOSALS ARE ALLOWED. LEVEL: beginner", messages: [{ role: "user", content: "Create a new sketch file for the display" }], maxTokens: 100 });
    const p = parseReply(r.text); expect(p.error).toBeNull(); expect(p.proposal?.kind).toBe("code_change");
    if (p.proposal?.kind === "code_change") { expect(p.proposal.body).toContain("-1"); expect(p.proposal.file).toBe("scoreboard.ino"); }
  });
});
