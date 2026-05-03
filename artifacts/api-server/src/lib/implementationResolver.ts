import { logger } from "./logger.js";

const EIP1967_IMPLEMENTATION_SLOT =
  "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";

function getRpcUrl(): string {
  const url = process.env["RPC_URL"];
  if (!url) throw new Error("RPC_URL environment variable is not set");
  return url;
}

async function ethCall(method: string, params: unknown[]): Promise<string> {
  const rpcUrl = getRpcUrl();
  const body = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method,
    params,
  });

  const res = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });

  if (!res.ok) {
    throw new Error(`RPC HTTP error ${res.status}: ${await res.text()}`);
  }

  const json = (await res.json()) as { result?: string; error?: { message: string } };
  if (json.error) {
    throw new Error(`RPC error: ${json.error.message}`);
  }
  return json.result ?? "0x";
}

function parseAddress(slot: string): string | null {
  // slot value is 32 bytes hex — address lives in lower 20 bytes
  const hex = slot.replace(/^0x/, "");
  if (hex.length !== 64) return null;
  const addr = "0x" + hex.slice(24);
  if (addr === "0x0000000000000000000000000000000000000000") return null;
  return addr;
}

export async function resolveImplementation(address: string): Promise<string> {
  logger.info({ address }, "Resolving implementation address");

  try {
    const slotValue = await ethCall("eth_getStorageAt", [
      address,
      EIP1967_IMPLEMENTATION_SLOT,
      "latest",
    ]);

    const impl = parseAddress(slotValue);
    if (impl) {
      logger.info({ address, implementation: impl }, "Resolved proxy via EIP-1967 slot");
      return impl.toLowerCase();
    }
  } catch (err) {
    logger.warn({ err, address }, "Failed to read EIP-1967 slot, treating as non-proxy");
  }

  logger.info({ address }, "No EIP-1967 proxy detected, using original address");
  return address.toLowerCase();
}
