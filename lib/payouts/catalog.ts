import type { CreatePayoutRequest, Currency, PspProvider } from "@/lib/payouts/types";
import { deterministicBucket } from "@/lib/payouts/utils";

export const corridorByCurrency: Record<Currency, string> = {
  NGN: "NG",
  KES: "KE",
  GHS: "GH",
};

const providersByCurrency: Record<Currency, PspProvider[]> = {
  NGN: ["paystack-ng", "flutterwave-ng"],
  KES: ["cellulant-ke"],
  GHS: ["hubtel-gh"],
};

export function pickProvider(request: CreatePayoutRequest): {
  primary: PspProvider;
  fallback?: PspProvider;
  countryCode: string;
} {
  const providers = providersByCurrency[request.currency];
  const seed = `${request.referenceId}:${request.recipient.bankCode}`;
  const primaryIndex = deterministicBucket(seed, providers.length);

  return {
    primary: providers[primaryIndex],
    fallback: providers.find((provider) => provider !== providers[primaryIndex]),
    countryCode: corridorByCurrency[request.currency],
  };
}
