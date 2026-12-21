import { describe, expect, it } from "vitest";
import { isFromV2, isWriteRequest } from "@/lib/v2/guard";

const base = "https://abc.supabase.co";

describe("2.0 write guard: which requests count as a data change", () => {
  it("lets reads through", () => {
    expect(isWriteRequest("GET", `${base}/rest/v1/projects?select=id`)).toBe(false);
    expect(isWriteRequest("HEAD", `${base}/rest/v1/projects`)).toBe(false);
    expect(isWriteRequest("GET", `${base}/storage/v1/object/project-files/a/b.png`)).toBe(false);
  });
  it("refuses table writes and deletes", () => {
    for (const m of ["POST", "PATCH", "PUT", "DELETE"]) expect(isWriteRequest(m, `${base}/rest/v1/hardware_items?id=eq.1`)).toBe(true);
  });
  it("refuses uploads, removes, moves and copies in storage", () => {
    expect(isWriteRequest("POST", `${base}/storage/v1/object/project-files/u/p/f.stl`)).toBe(true);
    expect(isWriteRequest("PUT", `${base}/storage/v1/object/project-files/u/p/f.stl`)).toBe(true);
    expect(isWriteRequest("DELETE", `${base}/storage/v1/object/project-files`)).toBe(true);
    expect(isWriteRequest("POST", `${base}/storage/v1/object/move`)).toBe(true);
    expect(isWriteRequest("POST", `${base}/storage/v1/object/copy`)).toBe(true);
    expect(isWriteRequest("POST", `${base}/storage/v1/object/upload/sign/project-files/x`)).toBe(true);
  });
  it("allows download links, listings and read-only functions", () => {
    expect(isWriteRequest("POST", `${base}/storage/v1/object/sign/project-files/u/p/f.png`)).toBe(false);
    expect(isWriteRequest("POST", `${base}/storage/v1/object/sign/project-files`)).toBe(false);
    expect(isWriteRequest("POST", `${base}/storage/v1/object/list/project-files`)).toBe(false);
    expect(isWriteRequest("POST", `${base}/rest/v1/rpc/ai_month_spend_micros`)).toBe(false);
  });
  it("treats every other function as a write", () => {
    expect(isWriteRequest("POST", `${base}/rest/v1/rpc/v2_complete_step`)).toBe(true);
    expect(isWriteRequest("POST", `${base}/rest/v1/rpc/add_firmware_version`)).toBe(true);
  });
  it("never blocks signing in or refreshing the session", () => {
    expect(isWriteRequest("POST", `${base}/auth/v1/token?grant_type=refresh_token`)).toBe(false);
    expect(isWriteRequest("POST", `${base}/auth/v1/logout`)).toBe(false);
  });
});

describe("2.0 write guard: which pages count as 2.0", () => {
  it("recognises 2.0 pages", () => {
    expect(isFromV2("https://x.vercel.app/v2/projects/1/components")).toBe(true);
    expect(isFromV2("https://x.vercel.app/v2")).toBe(true);
  });
  it("leaves Classic pages alone", () => {
    expect(isFromV2("https://x.vercel.app/projects/1")).toBe(false);
    expect(isFromV2("https://x.vercel.app/v20/oops")).toBe(false);
  });
  it("fails closed when the page is unknown", () => {
    expect(isFromV2(null)).toBe(true);
    expect(isFromV2("not a url")).toBe(true);
  });
});
