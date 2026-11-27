// Small stroke icons for the 3D editor. Decorative: every button that uses one also has a text label or aria-label.
const base = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, focusable: false } as const;

export const IconSketch = () => <svg {...base}><path d="M4 20l1-4L16 5l3 3L8 19z" /><path d="M14 7l3 3" /></svg>;
export const IconAdd = () => <svg {...base}><path d="M12 3l7 4v8l-7 4-7-4V7z" /><path d="M5 7l7 4 7-4M12 11v8" /></svg>;
export const IconItems = () => <svg {...base}><path d="M8 6h12M8 12h12M8 18h12" /><circle cx="4" cy="6" r="1" /><circle cx="4" cy="12" r="1" /><circle cx="4" cy="18" r="1" /></svg>;
export const IconMove = () => <svg {...base}><path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" /></svg>;
export const IconResize = () => <svg {...base}><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" /></svg>;
export const IconCopy = () => <svg {...base}><rect x="8" y="8" width="12" height="12" /><path d="M16 8V4H4v12h4" /></svg>;
export const IconTrash = () => <svg {...base}><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" /></svg>;
export const IconEye = () => <svg {...base}><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>;
export const IconEyeOff = () => <svg {...base}><path d="M3 3l18 18M10 6.2A9.6 9.6 0 0112 5c6 0 10 7 10 7a17 17 0 01-3.2 3.9M6.1 7.6A17 17 0 002 12s4 7 10 7a9.6 9.6 0 004-.9" /></svg>;
export const IconUnion = () => <svg {...base}><circle cx="9" cy="12" r="5" /><circle cx="15" cy="12" r="5" /></svg>;
export const IconSubtract = () => <svg {...base}><circle cx="9" cy="12" r="5" /><circle cx="15" cy="12" r="5" strokeDasharray="2 3" /></svg>;
export const IconIntersect = () => <svg {...base}><circle cx="9" cy="12" r="5" /><circle cx="15" cy="12" r="5" /><path d="M12 8.2a5 5 0 010 7.6 5 5 0 010-7.6z" fill="currentColor" stroke="none" /></svg>;
export const IconBack = () => <svg {...base}><path d="M15 5l-7 7 7 7" /></svg>;
export const IconUndo = () => <svg {...base}><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 010 12h-3" /></svg>;
export const IconRedo = () => <svg {...base}><path d="M15 14l5-5-5-5" /><path d="M20 9H10a6 6 0 000 12h3" /></svg>;
export const IconPanel = () => <svg {...base}><rect x="3" y="4" width="18" height="16" /><path d="M15 4v16" /></svg>;
export const IconMulti = () => <svg {...base}><rect x="4" y="4" width="10" height="10" /><rect x="10" y="10" width="10" height="10" /></svg>;
