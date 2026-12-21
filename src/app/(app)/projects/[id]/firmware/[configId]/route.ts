import { firmwareResponse } from "@/lib/server/firmware-download";

// Classic address, kept as it was. The work is in the shared handler.
export async function GET(req: Request, { params }: { params: Promise<{ id: string; configId: string }> }) {
  const { id, configId } = await params;
  return firmwareResponse(req, id, configId);
}
