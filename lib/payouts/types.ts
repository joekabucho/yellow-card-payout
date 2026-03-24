export type Currency = "NGN" | "KES" | "GHS";

export type PayoutStatus =
  | "accepted"
  | "routing"
  | "submitted"
  | "pending"
  | "succeeded"
  | "failed"
  | "uncertain";

export type PspProvider =
  | "paystack-ng"
  | "flutterwave-ng"
  | "cellulant-ke"
  | "hubtel-gh";

export type WebhookPayoutStatus = Extract<
  PayoutStatus,
  "pending" | "succeeded" | "failed"
>;

export interface RecipientDetails {
  accountNumber: string;
  bankCode: string;
  accountName?: string;
}

export interface CreatePayoutRequest {
  partnerId: string;
  amount: number;
  currency: Currency;
  recipient: RecipientDetails;
  referenceId: string;
}

export interface PayoutHistoryEntry {
  at: string;
  status: PayoutStatus;
  message: string;
}

export interface PayoutRecord extends CreatePayoutRequest {
  id: string;
  countryCode: string;
  provider: PspProvider;
  providerReference: string;
  status: PayoutStatus;
  idempotencyKey: string;
  requestFingerprint: string;
  asyncFlow: boolean;
  createdAt: string;
  updatedAt: string;
  lastError?: string;
  history: PayoutHistoryEntry[];
}

export interface CreatePayoutResult {
  payout: PayoutRecord;
  created: boolean;
  idempotentReplay: boolean;
}

export interface PayoutListResponse {
  payouts: PayoutRecord[];
  summary: {
    total: number;
    pending: number;
    succeeded: number;
    failed: number;
    uncertain: number;
  };
}

export interface PspWebhookEvent {
  provider: PspProvider;
  providerReference: string;
  externalEventId: string;
  status: WebhookPayoutStatus;
  reason?: string;
}
