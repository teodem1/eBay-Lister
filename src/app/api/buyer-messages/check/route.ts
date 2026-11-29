/** POST /api/buyer-messages/check (phone only): looks for new one-CD orders now and messages their buyers. */
import { sellClient } from "@/app/api/listing/refresh/shared";
import { checkBuyerMessages } from "@/lib/buyerMessages/run";
import { checkError, messageStore, refuseKeyHeader } from "../shared";

export const maxDuration = 60;

export async function POST(request: Request) {
  const refused = refuseKeyHeader(request);
  if (refused) return refused;
  const b = messageStore();
  if (b instanceof Response) return b;
  const ebay = sellClient();
  if (ebay instanceof Response) return ebay;
  try {
    return Response.json(await checkBuyerMessages(ebay.client, b));
  } catch (err) {
    return checkError(err);
  }
}
