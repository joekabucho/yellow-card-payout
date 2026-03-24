import type { PayoutRecord } from "@/lib/payouts/types";

interface PayoutStore {
  payouts: Map<string, PayoutRecord>;
  idempotencyIndex: Map<string, string>;
  providerReferenceIndex: Map<string, string>;
  processedWebhookEvents: Set<string>;
}

declare global {
  var __yellowcardPayoutStore: PayoutStore | undefined;
}

export function getPayoutStore(): PayoutStore {
  if (!global.__yellowcardPayoutStore) {
    global.__yellowcardPayoutStore = {
      payouts: new Map<string, PayoutRecord>(),
      idempotencyIndex: new Map<string, string>(),
      providerReferenceIndex: new Map<string, string>(),
      processedWebhookEvents: new Set<string>(),
    };
  }

  return global.__yellowcardPayoutStore;
}
