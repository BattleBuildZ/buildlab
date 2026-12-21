import { SETUP_V2 } from "@/lib/server/v2-data";
export default function SetupNotice() {
  return (
    <div className="notice" role="status">
      <strong>BuildLab 2.0 is waiting for its database update.</strong> {SETUP_V2} Your classic BuildLab keeps working in the meantime.
    </div>
  );
}
