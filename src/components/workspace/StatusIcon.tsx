// Status is always an icon plus words. The icon shapes differ so status never depends on colour alone.
export type StatusKind = "done" | "todo" | "warn" | "blocked" | "live" | "offline" | "review" | "info";

export const STATUS_TEXT: Record<StatusKind, string> = {
  done: "Done",
  todo: "To do",
  warn: "Warning",
  blocked: "Blocked",
  live: "Live",
  offline: "Offline",
  review: "Needs review",
  info: "Note",
};

export function StatusIcon({ kind, size = 14 }: { kind: StatusKind; size?: number }) {
  const common = { width: size, height: size, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.6, "aria-hidden": true, focusable: false } as const;
  switch (kind) {
    case "done":
      return (<svg {...common}><circle cx="8" cy="8" r="6.5" fill="currentColor" stroke="none" opacity=".14" /><circle cx="8" cy="8" r="6.5" /><path d="M5 8.2l2.1 2.1L11 6" strokeLinecap="square" /></svg>);
    case "todo":
      return (<svg {...common}><circle cx="8" cy="8" r="6.5" /></svg>);
    case "warn":
      return (<svg {...common}><path d="M8 1.8L14.5 13.5H1.5z" strokeLinejoin="round" /><path d="M8 6.2v3.4M8 11.4v.2" strokeLinecap="square" /></svg>);
    case "blocked":
      return (<svg {...common}><circle cx="8" cy="8" r="6.5" /><path d="M5.2 5.2l5.6 5.6" /></svg>);
    case "live":
      return (<svg {...common}><circle cx="8" cy="8" r="6.5" /><circle cx="8" cy="8" r="3" fill="currentColor" stroke="none" /></svg>);
    case "offline":
      return (<svg {...common}><circle cx="8" cy="8" r="6.5" strokeDasharray="2.2 2" /><path d="M5.5 8h5" /></svg>);
    case "review":
      return (<svg {...common}><path d="M8 1.5L14.5 8 8 14.5 1.5 8z" strokeLinejoin="round" /><path d="M6.6 6.4a1.5 1.5 0 112.2 1.3c-.6.4-.8.7-.8 1.3M8 11.3v.2" strokeLinecap="square" /></svg>);
    case "info":
      return (<svg {...common}><circle cx="8" cy="8" r="6.5" /><path d="M8 7.3v4M8 4.7v.2" strokeLinecap="square" /></svg>);
  }
}

export function Status({ kind, label, className }: { kind: StatusKind; label?: string; className?: string }) {
  return (
    <span className={`ws-status ws-status-${kind}${className ? ` ${className}` : ""}`}>
      <StatusIcon kind={kind} />
      <span>{label ?? STATUS_TEXT[kind]}</span>
    </span>
  );
}
