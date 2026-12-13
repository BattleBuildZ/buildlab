// Lift travel from the One-Dial Workbench guide (page 3). All lengths use one unit; the answer comes back in the same unit.
//   raised platform         = work surface wanted − tool base-to-surface
//   highest stored platform = underside of the lowest obstruction − stored tool height − clearance
//   minimum travel          = raised platform − highest stored platform
// With a stroke given, it also says what is left above the stored tool at that stroke.
export type LiftInput = { workSurface: number | null; baseToSurface: number | null; obstruction: number | null; storedHeight: number | null; clearance: number | null; stroke?: number | null };
export type LiftResult = {
  raised: number | null; highestStored: number | null; minTravel: number | null;
  storedAtStroke: number | null; clearanceAboveStored: number | null; strokeEnough: boolean | null;
};
const ok = (n: number | null | undefined): n is number => typeof n === "number" && Number.isFinite(n);
const r = (n: number) => Math.round(n * 10000) / 10000;

export function liftTravel(i: LiftInput): LiftResult {
  const raised = ok(i.workSurface) && ok(i.baseToSurface) ? r(i.workSurface - i.baseToSurface) : null;
  const highestStored = ok(i.obstruction) && ok(i.storedHeight) && ok(i.clearance) ? r(i.obstruction - i.storedHeight - i.clearance) : null;
  const minTravel = raised !== null && highestStored !== null ? r(raised - highestStored) : null;
  const storedAtStroke = raised !== null && ok(i.stroke) ? r(raised - i.stroke) : null;
  // Room left between the top of the stored tool and the obstruction above it.
  const clearanceAboveStored = storedAtStroke !== null && ok(i.obstruction) && ok(i.storedHeight) ? r(i.obstruction - (storedAtStroke + i.storedHeight)) : null;
  return { raised, highestStored, minTravel, storedAtStroke, clearanceAboveStored, strokeEnough: minTravel !== null && ok(i.stroke) ? i.stroke >= minTravel : null };
}
