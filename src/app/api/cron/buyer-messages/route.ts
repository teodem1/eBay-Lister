/**
 * GET or POST /api/cron/buyer-messages with "Authorization: Bearer <CRON_SECRET>": the scheduled check for new
 * one-CD orders (Vercel Cron once a day, the GitHub Actions schedule every 30 minutes in the day).
 */
import { hasCronAccess } from "@/lib/auth/access";
import { sellClient } from "@/app/api/listing/refresh/shared";
import { checkBuyerMessages } from "@/lib/buyerMessages/run";
import { checkError, messageStore } from "../../buyer-messages/shared";

export const maxDuration = 60;

async function run(request: Request): Promise<Response> {
  if (!(await hasCronAccess(process.env.CRON_SECRET, request.headers.get("authorization")))) {
    return Response.json({ error: "Not allowed." }, { status: 401 });
  }
  const b = messageStore();
  if (b instanceof Response) return b;
  const ebay = sellClient();
  if (ebay instanceof Response) return ebay;
  try {
    const result = await checkBuyerMessages(ebay.client, b);
    // Counts only: the cron log never needs buyer names.
    return Response.json({ on: result.on, checked: result.checked, sent: result.sent.length, failed: result.failed.length });
  } catch (err) {
    return checkError(err);
  }
}

export const GET = run;
export const POST = run;
