import { describe, expect, it } from "vitest";
import { contentTypeFor } from "@/lib/upload";

const f = (name: string, type: string) => ({ name, type }) as File;

describe("contentTypeFor (document uploads)", () => {
  it("keeps the types the storage bucket accepts", () => {
    expect(contentTypeFor(f("a.png", "image/png"), "document")).toBe("image/png");
    expect(contentTypeFor(f("kit.zip", "application/zip"), "document")).toBe("application/zip");
    expect(contentTypeFor(f("notes.txt", "text/plain"), "document")).toBe("text/plain");
  });
  it("stores anything else as a plain binary so the upload is not refused", () => {
    expect(contentTypeFor(f("parts.csv", "text/csv"), "document")).toBe("application/octet-stream");
    expect(contentTypeFor(f("guide.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"), "document")).toBe("application/octet-stream");
    expect(contentTypeFor(f("kit.zip", "application/x-zip-compressed"), "document")).toBe("application/octet-stream");
    expect(contentTypeFor(f("sketch.ino", ""), "document")).toBe("application/octet-stream");
  });
  it("recognises a PDF with no type by its name", () => { expect(contentTypeFor(f("plan.PDF", ""), "document")).toBe("application/pdf"); });
});
