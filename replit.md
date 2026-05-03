# Ethereum Bridge Security Orchestrator

## Overview

A backend API that scans Ethereum smart contracts for security vulnerabilities using Slither static analysis.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)
- **Python**: 3.11 (via `.pythonlibs/`)
- **Python tools**: `slither-analyzer`, `solc-select`

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

## API Endpoints

### `POST /api/scan`
Scans an Ethereum contract address for security vulnerabilities.

**Request:** `{ "address": "0x..." }`

**Response:**
```json
{
  "address": "0x...",
  "implementation": "0x...",
  "network": "ethereum-mainnet",
  "slither_raw": { "results": { "detectors": [ /* High/Medium only */ ] } },
  "high_risk_snippets": [ /* delegatecall, ecrecover, admin, upgrade functions */ ]
}
```

### `GET /api/healthz`
Returns `{ "status": "ok" }`.

## Architecture

Key source files in `artifacts/api-server/src/`:

| File | Purpose |
|---|---|
| `lib/implementationResolver.ts` | EIP-1967 proxy detection via `eth_getStorageAt` |
| `lib/sourceFetcher.ts` | Fetches verified Solidity from Etherscan V2 API, writes to `/tmp/scan-<uuid>/` |
| `lib/slitherRunner.ts` | Spawns `run_slither.py`, filters High/Medium findings |
| `lib/snippetExtractor.ts` | Extracts `delegatecall`, `ecrecover`, `admin`, `upgrade` function snippets |
| `routes/scan.ts` | `POST /api/scan` orchestration |
| `../run_slither.py` | Python script: detects pragma, runs `solc-select`, runs `slither` |

## Environment Variables

| Variable | Description |
|---|---|
| `ETHERSCAN_API_KEY` | Etherscan API key (V2 endpoint used) |
| `RPC_URL` | Ethereum mainnet JSON-RPC endpoint |
| `PORT` | Assigned automatically by Replit |
| `PYTHON_BIN` | (Optional) Override Python binary path |

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.
