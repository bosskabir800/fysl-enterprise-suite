import { Router, type IRouter, type Request, type Response } from "express";
import { createHash } from "node:crypto";
import { getChainConfig, isValidNetwork } from "../lib/chainConfig.js";
import { resolveImplementation } from "../lib/implementationResolver.js";

const router: IRouter = Router();

const ETH_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

async function getCodeHash(address: string, rpcUrl: string): Promise<string> {
  const body = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "eth_getCode",
    params: [address, "latest"],
  });

  const res = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });

  if (!res.ok) throw new Error(`RPC error ${res.status}`);
  const json = (await res.json()) as { result?: string; error?: { message: string } };
  if (json.error) throw new Error(json.error.message);

  const bytecode = json.result ?? "0x";
  return createHash("sha256").update(bytecode).digest("hex");
}

router.get("/live-check", async (req: Request, res: Response) => {
  const log = req.log;
  const { addr, network: rawNetwork, stored_impl, stored_hash } = req.query as Record<string, string | undefined>;

  if (!addr || !ETH_ADDRESS_RE.test(addr.trim())) {
    res.status(400).json({ error: "Invalid or missing addr parameter" });
    return;
  }

  if (!rawNetwork || !isValidNetwork(rawNetwork)) {
    res.status(400).json({ error: "Invalid or missing network parameter" });
    return;
  }

  const address = addr.trim().toLowerCase();
  let chainCfg: ReturnType<typeof getChainConfig>;
  try {
    chainCfg = getChainConfig(rawNetwork);
  } catch (err) {
    res.status(503).json({ error: "Server misconfiguration: " + (err instanceof Error ? err.message : String(err)) });
    return;
  }

  try {
    const currentImpl = await resolveImplementation(address, chainCfg.rpcUrl);
    const currentHash = await getCodeHash(currentImpl, chainCfg.rpcUrl);

    const implChanged = stored_impl
      ? stored_impl.toLowerCase() !== currentImpl.toLowerCase()
      : false;
    const codeChanged = stored_hash
      ? stored_hash !== currentHash
      : false;

    const status =
      implChanged ? "upgraded"
      : codeChanged ? "outdated"
      : "live";

    log.info({ address, network: rawNetwork, status }, "Live-check complete");

    res.json({
      address,
      network: rawNetwork,
      current_impl: currentImpl,
      impl_changed: implChanged,
      code_changed: codeChanged,
      current_hash: currentHash,
      stored_impl: stored_impl ?? null,
      stored_hash: stored_hash ?? null,
      status,
      checked_at: new Date().toISOString(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.error({ err, address }, "Live-check failed");
    res.status(500).json({ error: message });
  }
});

export default router;
