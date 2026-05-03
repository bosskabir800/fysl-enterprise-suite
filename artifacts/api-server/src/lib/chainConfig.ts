export type SupportedNetwork =
  | "ethereum-mainnet"
  | "base-mainnet"
  | "polygon-mainnet"
  | "arbitrum-mainnet"
  | "optimism-mainnet";

export const SUPPORTED_NETWORKS: SupportedNetwork[] = [
  "ethereum-mainnet",
  "base-mainnet",
  "polygon-mainnet",
  "arbitrum-mainnet",
  "optimism-mainnet",
];

interface ChainConfig {
  chainId: string;
  name: string;
  rpcUrl: string;
  /** Etherscan V2 base URL (without query params) */
  etherscanBase: string;
}

const CHAIN_CONFIGS: Record<SupportedNetwork, ChainConfig> = {
  "ethereum-mainnet": {
    chainId: "1",
    name: "Ethereum Mainnet",
    rpcUrl: process.env["RPC_URL"] ?? "",
    etherscanBase: "https://api.etherscan.io/v2/api",
  },
  "base-mainnet": {
    chainId: "8453",
    name: "Base Mainnet",
    rpcUrl: process.env["BASE_RPC_URL"] ?? "https://mainnet.base.org",
    etherscanBase: "https://api.etherscan.io/v2/api",
  },
  "polygon-mainnet": {
    chainId: "137",
    name: "Polygon Mainnet",
    rpcUrl: process.env["POLYGON_RPC_URL"] ?? "https://polygon-rpc.com",
    etherscanBase: "https://api.etherscan.io/v2/api",
  },
  "arbitrum-mainnet": {
    chainId: "42161",
    name: "Arbitrum One",
    rpcUrl: process.env["ARBITRUM_RPC_URL"] ?? "https://arb1.arbitrum.io/rpc",
    etherscanBase: "https://api.etherscan.io/v2/api",
  },
  "optimism-mainnet": {
    chainId: "10",
    name: "Optimism Mainnet",
    rpcUrl: process.env["OPTIMISM_RPC_URL"] ?? "https://mainnet.optimism.io",
    etherscanBase: "https://api.etherscan.io/v2/api",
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
