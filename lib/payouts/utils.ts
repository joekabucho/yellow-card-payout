import crypto from "node:crypto";

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }

  const entries = Object.entries(value as Record<string, unknown>).sort(
    ([left], [right]) => left.localeCompare(right),
  );

  return `{${entries
    .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
    .join(",")}}`;
}

export function fingerprint(value: unknown): string {
  return crypto.createHash("sha256").update(stableStringify(value)).digest("hex");
}

export function deterministicBucket(seed: string, modulo = 100): number {
  const digest = crypto.createHash("sha256").update(seed).digest();
  return digest.readUInt32BE(0) % modulo;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function createPayoutId(): string {
  return `po_${crypto.randomUUID().replaceAll("-", "")}`;
}

export function createProviderReference(provider: string, payoutId: string): string {
  const suffix = fingerprint(`${provider}:${payoutId}`).slice(0, 14);
  return `${provider}-${suffix}`;
}
