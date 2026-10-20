"use client";

import { useId, useState } from "react";
import SafetyCallout from "./SafetyCallout";
import { Status } from "./StatusIcon";

// Honest device state. "Live" is only ever passed in by code that has actually detected a supported device;
// nothing in BuildLab fakes a connection. Until the automated-test phase exists, this is always Offline.
export type Connection = "offline" | "live" | "simulation";

export default function ConnectionStatus({ state = "offline" }: { state?: Connection }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const word = state === "live" ? "Live over USB" : state === "simulation" ? "Simulation" : "No device connected";
  return (
    <div className="ws-conn">
      <button type="button" className="ws-conn-btn" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        <Status kind={state === "live" ? "live" : "offline"} label={word} />
        <span className="ws-label" aria-hidden="true">{open ? "Hide" : "Details"}</span>
      </button>
      {open && (
        <div id={id} className="ws-conn-panel">
          <SafetyCallout severity="info" title="Device status">
            {state === "live"
              ? "A supported device is connected over USB."
              : state === "simulation"
                ? "Showing a simulation. Nothing here moves real hardware."
                : "No device is connected. This page works on your saved project data only, and nothing on it controls hardware. A live status appears here only when a supported device is really detected."}
          </SafetyCallout>
        </div>
      )}
    </div>
  );
}
