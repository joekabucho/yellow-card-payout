export type PSPName = "paystack-ng" | "flutterwave-ng" | "cellulant-ke" | "hubtel-gh";

export interface PSPPayoutRequest {
  referenceId: string;
  amount: number;
  currency: string;
  recipient: {
    accountNumber: string;
    bankCode: string;
    accountName?: string;
  };
}

export type PSPOutcome =
  | { status: "success"; reference: string }
  | { status: "async"; reference: string }
  | { status: "failed"; reason: string }
  | { status: "error"; reason: string };

export interface PSPAdapter {
  name: PSPName;
  processPayout(request: PSPPayoutRequest): Promise<PSPOutcome>;
  getStatus(reference: string): Promise<"success" | "failed" | "pending" | "unknown">;
}
