import { getEbayConfig, listingUrl } from "@/lib/ebay/config";
import { currentAds } from "@/lib/ebay/adRates";
import { publishListing } from "@/lib/ebay/publish";
import { EbayApiError, EbaySellClient } from "@/lib/ebay/sell";
import { adRate } from "@/lib/listing/adRate";
import { ListingDraftSchema } from "@/lib/listing/types";

export async function POST(request: Request) {
  const parsed = ListingDraftSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".") || "draft"}: ${i.message}`);
    return Response.json({ error: "The listing is not complete.", problems }, { status: 400 });
  }

  const config = getEbayConfig();
  const missing = [
    !config.clientId && "EBAY_CLIENT_ID",
    !config.clientSecret && "EBAY_CLIENT_SECRET",
    !config.refreshToken && !config.userToken && "EBAY_REFRESH_TOKEN",
    !config.fulfillmentPolicyId && "EBAY_FULFILLMENT_POLICY_ID",
    !config.paymentPolicyId && "EBAY_PAYMENT_POLICY_ID",
    !config.returnPolicyId && "EBAY_RETURN_POLICY_ID",
    // eBay rejects a ship-from location without a postal code (error 25802).
    !config.location.postalCode && "EBAY_LOCATION_POSTAL_CODE",
  ].filter(Boolean);
  if (missing.length) {
    return Response.json({ error: `Server is missing eBay settings: ${missing.join(", ")}` }, { status: 500 });
  }

  try {
    const client = new EbaySellClient(config);
    const result = await publishListing(client, parsed.data, {
      bestOfferMinPercent: config.bestOfferMinPercent,
    });
    // The listing is live now, so a promotion failure is reported, not thrown.
    // The phone sends the per-listing rate (price, interest, competing copies); without one, the price alone decides.
    const percent = config.promotionOn ? (parsed.data.promotedPercent ?? adRate(parsed.data.price).percent) : 0;
    let promoted: { percent: number; campaignId: string } | null = null;
    let promotionError: string | undefined;
    if (percent >= 2) {
      try {
        promoted = { percent, ...(await client.promoteListing(result.listingId, percent)) };
      } catch (err) {
        // A republish of a listing already promoted at another rate: eBay refuses a second campaign, so the
        // rate is changed in the campaign it is in.
        try {
          const at = (await currentAds(client))[result.listingId];
          if (!at) throw err;
          if (at.percent !== percent) {
            const failed = await client.updateAdRates(at.campaignId, [{ listingId: result.listingId, percent }]);
            if (failed[result.listingId]) throw new Error(failed[result.listingId]);
          }
          promoted = { percent, campaignId: at.campaignId };
        } catch (e) {
          promotionError = `Listed, but not promoted: ${(e as Error).message}`;
        }
      }
    }
    return Response.json({
      ...result,
      env: config.env,
      url: listingUrl(config, result.listingId),
      promoted,
      promotionError,
    });
  } catch (err) {
    if (err instanceof EbayApiError) {
      return Response.json({ error: err.message, step: err.step, details: err.body }, { status: 502 });
    }
    return Response.json({ error: (err as Error).message }, { status: 500 });
  }
}
