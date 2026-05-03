import { randomUUID } from "node:crypto";
import { mkdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { logger } from "./logger.js";

const ETHERSCAN_BASE = "https://api.etherscan.io/v2/api";

function getApiKey(): string {
  const key = process.env["ETHERSCAN_API_KEY"];
  if (!key) throw new Error("ETHERSCAN_API_KEY environment variable is not set");
  return key;
}

interface EtherscanSourceResult {
  SourceCode: string;
  ABI: string;
  ContractName: string;
  CompilerVersion: string;
  OptimizationUsed: string;
  Runs: string;
  ConstructorArguments: string;
  EVMVersion: string;
  Library: string;
  LicenseType: string;
  Proxy: string;
  Implementation: string;
  SwarmSource: string;
}

interface EtherscanResponse {
  status: string;
  message: string;
  result: EtherscanSourceResult[] | string;
}

interface StandardJsonInput {
  sources: Record<string, { content: string }>;
  [key: string]: unknown;
}

export interface SourceFetchResult {
  tmpDir: string;
  contractName: string;
}

async function writeSingleFile(tmpDir: string, source: string): Promise<void> {
  await writeFile(path.join(tmpDir, "Contract.sol"), source, "utf-8");
}

async function writeStandardJson(tmpDir: string, raw: string): Promise<void> {
  // Etherscan sometimes wraps the JSON in extra braces: {{...}}
  let cleaned = raw.trim();
  if (cleaned.startsWith("{{")) {
    cleaned = cleaned.slice(1, -1);
  }

  let parsed: StandardJsonInput;
  try {
    parsed = JSON.parse(cleaned) as StandardJsonInput;
  } catch {
    // Fallback: treat as plain source
    await writeSingleFile(tmpDir, raw);
    return;
  }

  const sources = parsed.sources ?? {};
  for (const [filePath, fileData] of Object.entries(sources)) {
    const content = (fileData as { content: string }).content ?? "";
    const targetPath = path.join(tmpDir, filePath);
    const targetDir = path.dirname(targetPath);
    await mkdir(targetDir, { recursive: true });
    await writeFile(targetPath, content, "utf-8");
  }
}

export async function fetchSource(
  implementationAddress: string,
  chainId: string = "1"
): Promise<SourceFetchResult> {
  const apiKey = getApiKey();
  const tmpDir = `/tmp/scan-${randomUUID()}`;
  await mkdir(tmpDir, { recursive: true });

  logger.info({ implementationAddress, tmpDir, chainId }, "Fetching source from Etherscan");

  const url = new URL(ETHERSCAN_BASE);
  url.searchParams.set("chainid", chainId);
  url.searchParams.set("module", "contract");
  url.searchParams.set("action", "getsourcecode");
  url.searchParams.set("address", implementationAddress);
  url.searchParams.set("apikey", apiKey);

  const res = await fetch(url.toString());
  if (!res.ok) {
    throw new Error(`Etherscan HTTP error ${res.status}`);
  }

  const data = (await res.json()) as EtherscanResponse;

  if (data.status !== "1" || !Array.isArray(data.result) || data.result.length === 0) {
    throw new Error(
      `Etherscan returned no verified source: ${JSON.stringify(data.message ?? data.result)}`
    );
  }

  const contractData = data.result[0]!;
  const sourceCode = contractData.SourceCode;

  if (!sourceCode || sourceCode.trim() === "") {
    throw new Error("No verified source code found on Etherscan for this address");
  }

  // Detect Standard JSON Input format
  const trimmed = sourceCode.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("{{")) {
    await writeStandardJson(tmpDir, trimmed);
  } else {
    await writeSingleFile(tmpDir, sourceCode);
  }

  logger.info({ tmpDir, contractName: contractData.ContractName }, "Source written to temp dir");

  return {
    tmpDir,
    contractName: contractData.ContractName,
  };
}

export async function cleanupTmpDir(tmpDir: string): Promise<void> {
  try {
    await rm(tmpDir, { recursive: true, force: true });
    logger.info({ tmpDir }, "Cleaned up temp directory");
  } catch (err) {
    logger.warn({ err, tmpDir }, "Failed to clean up temp directory");
  }
}
