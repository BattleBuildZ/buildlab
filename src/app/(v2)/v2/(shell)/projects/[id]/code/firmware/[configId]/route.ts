import { firmwareResponse } from "@/lib/server/firmware-download";

// The same download as the Classic address, for the 2.0 Code tab.
export async function GET(req: Request, { params }: { params: Promise<{ id: string; configId: string }> }) {
  const { id, configId } = await params;
  return firmwareResponse(req, id, configId);
}
