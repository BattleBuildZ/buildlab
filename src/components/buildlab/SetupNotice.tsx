import { BUILD_SETUP } from "@/lib/server/build-data";
export default function SetupNotice() {
  return (
    <div className="notice" role="status">
      <strong>BuildLab is waiting for its database update.</strong> {BUILD_SETUP}
    </div>
  );
}
