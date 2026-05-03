# Ethereum Bridge Security Orchestrator

## Overview

A full-stack smart contract security auditor. Backend scans Ethereum contracts via EIP-1967 proxy resolution, Etherscan source fetching, Slither static analysis, high-risk snippet extraction, and AI-generated audit reports. Frontend is a dark terminal-themed React app with scan input, animated loading, and a full results dashboard.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec in `lib/api-spec/openapi.yaml`)
- **Build**: esbuild
- **Python**: 3.11 (via `.pythonlibs/`)
- **Python tools**: `slither-analyzer`, `solc-select`
- **Frontend**: React 19 + Vite + Tailwind v4 + shadcn/ui + framer-motion + react-markdown

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)

## Artifacts

| Artifact | Path | Port |
|---|---|---|
| `api-server` | `/api` | 3000 |
| `auditor-ui` | `/` | 24996 |

## API Endpoints

### `POST /api/scan`
Scans an Ethereum contract address for vulnerabilities. Checks DB cache first (24h TTL). Takes ~30-60s on cache miss.

**Request:** `{ "address": "0x..." }`

**Response:**
```json
{
  "address": "0x...",
  "implementation": "0x...",
  "network": "ethereum-mainnet",
  "cached": false,
  "slither_raw": { "results": { "detectors": [...] } },
  "high_risk_snippets": [ /* delegatecall, ecrecover, admin, upgrade functions */ ],
  "security_report": "## AI-generated markdown audit report...",
  "created_at": "2026-05-03T02:44:10.000Z"
}
```

### `GET /api/recent?limit=5`
Returns the last N scans (max 20) with pre-computed finding counts. Used for the Recent Audits gallery.

### `GET /api/healthz`
Returns `{ "status": "ok" }`.

## Architecture

### Backend (`artifacts/api-server/src/`)

| File | Purpose |
|---|---|
| `lib/implementationResolver.ts` | EIP-1967 proxy detection via `eth_getStorageAt` |
| `lib/sourceFetcher.ts` | Fetches verified Solidity from Etherscan V2 API, writes to `/tmp/scan-<uuid>/` |
| `lib/slitherRunner.ts` | Spawns `run_slither.py`, filters High/Medium findings |
| `lib/snippetExtractor.ts` | Extracts `delegatecall`, `ecrecover`, `admin`, `upgrade` function snippets |
| `services/reportService.ts` | Anthropic AI report generation via Replit-managed API |
| `routes/scan.ts` | `POST /api/scan` orchestration |
| `../run_slither.py` | Python script: detects pragma, runs `solc-select`, runs `slither` |

### Frontend (`artifacts/auditor-ui/src/`)

Single-page app (`App.tsx`). States: idle → loading (animated progress) → results dashboard.
- **Permalink support**: `?addr=0x...` on load auto-triggers a scan.
- **Recent Audits gallery**: shows last 5 scans from DB (color-coded by severity). Click to re-scan.
- **Results bar**: shows cache/live status, timestamp, and a "Copy permalink" button.
- Results dashboard: contract metadata, risk summary counts, Slither findings accordion, high-risk code snippets, AI markdown report.

### Shared Libraries

- `lib/api-spec/openapi.yaml` — OpenAPI contract (source of truth)
- `lib/api-client-react/` — Orval-generated React Query hooks (`useScanContract`, `useHealthCheck`)
- `lib/api-zod/` — Orval-generated Zod schemas
- `lib/integrations-anthropic-ai/` — Replit-managed Anthropic client

## Environment Variables

| Variable | Description |
|---|---|
| `ETHERSCAN_API_KEY` | Etherscan API key (V2 endpoint) |
| `RPC_URL` | Ethereum mainnet JSON-RPC endpoint |
| `SESSION_SECRET` | Session secret |
| `PORT` | Assigned automatically by Replit |

## Known Quirks

- Vite `resolve.dedupe` includes `@tanstack/react-query` to prevent duplicate React instances across workspace packages.
- Etherscan V2 endpoint: `https://api.etherscan.io/v2/api?chainid=1&...`
- Python binaries at `.pythonlibs/bin/python3`; script resolved relative to `dist/` at runtime.
