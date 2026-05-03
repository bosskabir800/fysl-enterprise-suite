export type SupportedNetwork = "ethereum-mainnet" | "base-mainnet" | "polygon-mainnet";

export const SUPPORTED_NETWORKS: SupportedNetwork[] = [
  "ethereum-mainnet",
  "base-mainnet",
  "polygon-mainnet",
];

interface ChainConfig {
  chainId: string;
  name: string;
  rpcUrl: string;
}

const CHAIN_CONFIGS: Record<SupportedNetwork, ChainConfig> = {
  "ethereum-mainnet": {
    chainId: "1",
    name: "Ethereum Mainnet",
    rpcUrl: process.env["RPC_URL"] ?? "",
  },
  "base-mainnet": {
    chainId: "8453",
    name: "Base Mainnet",
    rpcUrl: process.env["BASE_RPC_URL"] ?? "https://mainnet.base.org",
  },
  "polygon-mainnet": {
    chainId: "137",
    name: "Polygon Mainnet",
    rpcUrl: process.env["POLYGON_RPC_URL"] ?? "https://polygon-rpc.com",
  },
};

export function getChainConfig(network: SupportedNetwork): ChainConfig {
  const cfg = CHAIN_CONFIGS[network];
  if (network === "ethereum-mainnet" && !cfg.rpcUrl) {
    throw new Error("RPC_URL environment variable is not set");
  }
  return cfg;
}

export function isValidNetwork(network: string): network is SupportedNetwork {
  return SUPPORTED_NETWORKS.includes(network as SupportedNetwork);
}
