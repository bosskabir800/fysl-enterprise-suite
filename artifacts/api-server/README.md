# Ethereum Bridge Security Orchestrator

A backend API that scans Ethereum smart contracts for security vulnerabilities using Slither.

## Features

- **Proxy Resolution (EIP-1967)**: Detects proxy contracts and resolves the implementation address via on-chain storage slot inspection.
- **Source Fetching**: Downloads verified Solidity source from Etherscan (handles both plain source and Standard JSON Input multi-file projects).
- **Slither Analysis**: Runs the Slither static analyzer via a Python subprocess, managing `solc` versions automatically with `solc-select`.
- **Filtered Output**: Returns only High/Medium severity findings (drops Informational and Low).
- **High-Risk Snippet Extraction**: Identifies functions using `delegatecall`, `ecrecover`, upgrade hooks, and admin-only patterns.

## Environment Variables

| Variable | Description |
|---|---|
| `ETHERSCAN_API_KEY` | Free API key from [etherscan.io/apis](https://etherscan.io/apis) |
| `RPC_URL` | Ethereum mainnet JSON-RPC endpoint (Alchemy, Infura, etc.) |
| `PORT` | Port to listen on (set automatically in Replit) |
| `PYTHON_BIN` | (Optional) Path to Python binary. Defaults to `python3`. |

## Python Dependencies

Install via pip:

```bash
pip install slither-analyzer solc-select
```

Or using the project's `uv`/`requirements.txt` if present.

## Running Locally

```bash
# Install Node dependencies
pnpm install

# Build and start the server
pnpm --filter @workspace/api-server run dev
```

## API

### `POST /api/scan`

Scan an Ethereum contract address for security vulnerabilities.

**Request body:**
```json
{ "address": "0x1234..." }
```

**Response:**
```json
{
  "address": "0x1234...",
  "implementation": "0xabcd...",
  "network": "ethereum-mainnet",
  "slither_raw": {
    "results": {
      "detectors": [ /* High/Medium findings only, trimmed */ ]
    }
  },
  "high_risk_snippets": [
    {
      "type": "delegatecall",
      "function": "upgradeImplementation",
      "file": "Bridge.sol",
      "line_start": 42,
      "line_end": 68,
      "code": "function upgradeImplementation(...) { ... }"
    }
  ]
}
```

**Error responses:**

| Status | Meaning |
|---|---|
| 400 | Invalid Ethereum address format |
| 404 | No verified source found on Etherscan |
| 500 | Slither failure, RPC error, or unexpected issue |
| 503 | Missing server environment variables |

### `GET /api/healthz`

Returns `{ "status": "ok" }` when the server is healthy.
