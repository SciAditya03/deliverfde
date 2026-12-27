import { HttpError, route, uuid } from "@/lib/http";
import { caseDetail } from "@/lib/metrics";
export const GET = route(async ({ params }) => {
  const detail = await caseDetail(uuid.parse(params.id));
  if (!detail) throw new HttpError(404, "NDR not found");
  return detail;
}, { auth: "any" });
