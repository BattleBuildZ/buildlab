import { describe, expect, it } from "vitest";
import { onAutoSend, sendToAssistant, takeAutoSend } from "@/lib/workspace-store";

const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222";

describe("first message handoff to the Assistant", () => {
  it("waits for the Assistant of the right project and is read once", () => {
    sendToAssistant({ text: "two toddler stools", mode: "suggest", projectId: A });
    expect(takeAutoSend(null)).toBeNull();      // the Assistant on /projects/new has no project and must not eat it
    expect(takeAutoSend(B)).toBeNull();         // another project's Assistant must not either
    expect(takeAutoSend(A)?.text).toBe("two toddler stools");
    expect(takeAutoSend(A)).toBeNull();
  });
  it("reaches an Assistant that is already open for that project, and none other", () => {
    const got: string[] = [];
    const offA = onAutoSend(A, (m) => got.push("A:" + m.text));
    const offNone = onAutoSend(null, (m) => got.push("none:" + m.text));
    sendToAssistant({ text: "hello", mode: "suggest", projectId: A });
    offA(); offNone();
    expect(got).toEqual(["A:hello"]);
  });
});
