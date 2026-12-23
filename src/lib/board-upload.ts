"use client";

// Pictures and files for a board go straight from the browser to the private project-files bucket, under
// {your id}/boards/{board id}/. Nothing is public. The board item that points at the file is saved by autosave.
import { MAX_UPLOAD_BYTES, extOf, safeFilename } from "@/lib/files";
import { createClient } from "@/lib/supabase/browser";

export const BOARD_IMAGE_MIME = ["image/jpeg", "image/png", "image/webp"];
const FILE_MIME: Record<string, string> = { pdf: "application/pdf", txt: "text/plain", stl: "model/stl", "3mf": "model/3mf", gcode: "text/x.gcode", step: "application/step", stp: "application/step", zip: "application/zip" };

export type BoardUpload = { path: string; name: string; mime: string; size: number; nw: number | null; nh: number | null };
export const isBoardImage = (f: File) => BOARD_IMAGE_MIME.includes(f.type) || (!f.type && ["jpg", "jpeg", "png", "webp"].includes(extOf(f.name)));

export async function uploadToBoard(boardId: string, file: File, as: "image" | "file"): Promise<{ ok: true; upload: BoardUpload } | { ok: false; error: string }> {
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, error: `${file.name} is larger than 50 MB.` };
  if (file.size === 0) return { ok: false, error: `${file.name} is empty.` };
  if (as === "image" && !isBoardImage(file)) return { ok: false, error: `${file.name}: pictures can be JPG, PNG or WebP. Attach other kinds of file with the File button.` };
  const supabase = createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "You are signed out. Sign in again and retry." };
  const mime = as === "image" ? (file.type || `image/${extOf(file.name) === "jpg" ? "jpeg" : extOf(file.name)}`) : FILE_MIME[extOf(file.name)] ?? "application/octet-stream";
  const path = `${auth.user.id}/boards/${boardId}/${crypto.randomUUID()}-${safeFilename(file.name)}`;
  const up = await supabase.storage.from("project-files").upload(path, file, { contentType: mime, upsert: false });
  if (up.error) return { ok: false, error: `Upload failed: ${up.error.message}` };
  let nw: number | null = null, nh: number | null = null;
  if (as === "image") { try { const b = await createImageBitmap(file); nw = b.width; nh = b.height; b.close(); } catch { /* shown at a default shape */ } }
  return { ok: true, upload: { path, name: file.name, mime, size: file.size, nw, nh } };
}

// Used when the board item could not be saved, so the stored file does not sit there with nothing pointing at it.
export async function discardBoardUpload(path: string) { await createClient().storage.from("project-files").remove([path]); }
