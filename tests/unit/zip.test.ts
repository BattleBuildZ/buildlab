import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { crc32, zipStore } from "@/lib/model/zip";
import { pieceTriangles, stlBinary } from "@/lib/model/geometry";

describe("zip writer", () => {
  it("computes the standard CRC-32", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });
  it("produces a zip that unzips to the same STL bytes", () => {
    const stl = stlBinary(pieceTriangles({ shape: "box", length: 30, width: 20, thickness: 10, diameter: 20 }));
    const zip = zipStore([{ name: "bracket_30x20x10mm.stl", data: stl }, { name: "post_20x20x50mm.stl", data: new Uint8Array([1, 2, 3]) }]);
    const dir = mkdtempSync(path.join(tmpdir(), "zip-"));
    writeFileSync(path.join(dir, "t.zip"), zip);
    expect(execFileSync("python3", ["-c", "import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip());print(','.join(z.namelist()))", path.join(dir, "t.zip")]).toString().trim().split("\n")).toEqual(["None", "bracket_30x20x10mm.stl,post_20x20x50mm.stl"]);
    execFileSync("python3", ["-c", "import zipfile,sys;zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])", path.join(dir, "t.zip"), dir]);
    expect(new Uint8Array(readFileSync(path.join(dir, "bracket_30x20x10mm.stl")))).toEqual(stl);
  });
});
