import type { Metadata } from "next";
import BuyerMessagesScreen from "./BuyerMessagesScreen";

export const metadata: Metadata = { title: "Buyer messages · eBay Lister" };

export default function BuyerMessagesPage() {
  return <BuyerMessagesScreen />;
}
