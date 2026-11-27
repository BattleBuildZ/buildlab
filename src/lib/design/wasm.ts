"use client";

import type { Api } from "./engine";

// Loads the geometry engine in the browser, once. The engine (public/manifold, copied from node_modules by
// scripts/copy-manifold.mjs) is fetched on first use, so pages that never open the design tool never download it.
let loading: Promise<Api> | null = null;

export function loadManifold(): Promise<Api> {
  loading ??= (async () => {
    const url = "/manifold/manifold.js";
    const mod = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url)) as { default: (o?: { locateFile?: (f: string) => string }) => Promise<Api> };
    const api = await mod.default({ locateFile: (f) => `/manifold/${f}` });
    api.setup();
    return api;
  })().catch((e) => {
    loading = null; // let the next attempt try again
    throw e;
  });
  return loading;
}
