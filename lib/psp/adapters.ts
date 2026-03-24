import type { PSPAdapter, PSPPayoutRequest, PSPOutcome } from "@/lib/psp/types";
import { fingerprint, deterministicBucket } from "@/lib/payouts/utils";

class PaystackAdapter implements PSPAdapter {
  name = "paystack-ng" as const;

  async processPayout(request: PSPPayoutRequest): Promise<PSPOutcome> {
    const bucket = deterministicBucket(`paystack:${request.referenceId}`);

    if (bucket < 30) {
      return {
        status: "success",
        reference: `paystack_${fingerprint(request).slice(0, 16)}`,
      };
    }

    if (bucket < 70) {
      return {
        status: "async",
        reference: `paystack_async_${fingerprint(request).slice(0, 16)}`,
      };
    }

    if (bucket < 80) {
      return { status: "failed", reason: "Insufficient funds" };
    }

    return { status: "error", reason: "PSP unavailable" };
  }

  async getStatus(reference: string): Promise<"success" | "failed" | "pending" | "unknown"> {
    // Mock status lookup
    return "success";
  }
}

class FlutterwaveAdapter implements PSPAdapter {
  name = "flutterwave-ng" as const;

  async processPayout(request: PSPPayoutRequest): Promise<PSPOutcome> {
    const bucket = deterministicBucket(`flutterwave:${request.referenceId}`);

    if (bucket < 35) {
      return {
        status: "success",
        reference: `flw_${fingerprint(request).slice(0, 16)}`,
      };
    }

    if (bucket < 65) {
      return {
        status: "async",
        reference: `flw_async_${fingerprint(request).slice(0, 16)}`,
      };
    }

    if (bucket < 82) {
      return { status: "failed", reason: "Invalid account" };
    }

    return { status: "error", reason: "Service temporarily unavailable" };
  }

  async getStatus(reference: string): Promise<"success" | "failed" | "pending" | "unknown"> {
    return "pending";
  }
}

class CellulantAdapter implements PSPAdapter {
  name = "cellulant-ke" as const;

  async processPayout(request: PSPPayoutRequest): Promise<PSPOutcome> {
    const bucket = deterministicBucket(`cellulant:${request.referenceId}`);

    if (bucket < 25) {
      return {
        status: "success",
        reference: `cell_${fingerprint(request).slice(0, 16)}`,
      };
    }

    if (bucket < 75) {
      return {
        status: "async",
        reference: `cell_async_${fingerprint(request).slice(0, 16)}`,
      };
    }

    return { status: "failed", reason: "Network error" };
  }

  async getStatus(reference: string): Promise<"success" | "failed" | "pending" | "unknown"> {
    return "unknown";
  }
}

class HubtelAdapter implements PSPAdapter {
  name = "hubtel-gh" as const;

  async processPayout(request: PSPPayoutRequest): Promise<PSPOutcome> {
    const bucket = deterministicBucket(`hubtel:${request.referenceId}`);

    if (bucket < 40) {
      return {
        status: "success",
        reference: `hubtel_${fingerprint(request).slice(0, 16)}`,
      };
    }

    if (bucket < 80) {
      return {
        status: "async",
        reference: `hubtel_async_${fingerprint(request).slice(0, 16)}`,
      };
    }

    return { status: "error", reason: "Maintenance window" };
  }

  async getStatus(reference: string): Promise<"success" | "failed" | "pending" | "unknown"> {
    return "pending";
  }
}

const adapters: Record<string, PSPAdapter> = {
  "paystack-ng": new PaystackAdapter(),
  "flutterwave-ng": new FlutterwaveAdapter(),
  "cellulant-ke": new CellulantAdapter(),
  "hubtel-gh": new HubtelAdapter(),
};

export function getPSPAdapter(name: string): PSPAdapter {
  const adapter = adapters[name];
  if (!adapter) {
    throw new Error(`Unknown PSP adapter: ${name}`);
  }

  return adapter;
}

export function getAvailableAdapters(): PSPAdapter[] {
  return Object.values(adapters);
}
