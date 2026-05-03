import { createHash } from "node:crypto";

export interface CertificateAttribute {
  trait_type: string;
  value: string | number;
  display_type?: "number" | "date" | "boost_percentage";
}

export interface CertificateMetadata {
  name: string;
  description: string;
  image: string;
  external_url: string;
  background_color: string;
  attributes: CertificateAttribute[];
  sentinel_version: string;
  audit_id: string;
}

export interface CertificateInput {
  address: string;
  network: string;
  implementation: string;
  codeHash: string | null;
  quantumScore: number | null;
  trustScore: number | null;
  highFindings: number;
  mediumFindings: number;
  micaReport: string | null;
  pocVerified: boolean | null;
  formalSpecs: boolean;
  auditDate: string;
}

function deriveMicaStatus(report: string | null): string {
  if (!report) return "Not Assessed";
  const lower = report.toLowerCase();
  if (lower.includes("🔴") || lower.includes("high risk")) return "HIGH RISK";
  if (lower.includes("🟡") || lower.includes("medium risk")) return "MEDIUM RISK";
  if (lower.includes("🟢") || lower.includes("low risk")) return "LOW RISK";
  return "Assessed";
}

function deriveOverallRating(input: CertificateInput): string {
  if (input.highFindings > 0 && !input.pocVerified) return "UNVERIFIED RISK";
  if (input.highFindings === 0 && (input.trustScore ?? 0) >= 85) return "GOLD";
  if ((input.trustScore ?? 0) >= 70) return "SILVER";
  if ((input.trustScore ?? 0) >= 50) return "BRONZE";
  return "REVIEW REQUIRED";
}

/** Generate a compact SVG badge encoded as a data URI */
function generateSvgBadge(input: CertificateInput, rating: string): string {
  const ratingColor = {
    GOLD: "#f59e0b",
    SILVER: "#94a3b8",
    BRONZE: "#92400e",
    "UNVERIFIED RISK": "#ef4444",
    "REVIEW REQUIRED": "#f97316",
  }[rating] ?? "#22c55e";

  const shortAddr = `${input.address.slice(0, 6)}...${input.address.slice(-4)}`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 600 400">
  <rect width="600" height="400" fill="#0a0a0a"/>
  <rect x="20" y="20" width="560" height="360" fill="none" stroke="${ratingColor}" stroke-width="2"/>
  <text x="300" y="70" font-family="monospace" font-size="14" fill="${ratingColor}" text-anchor="middle" letter-spacing="4">THE SENTINEL</text>
  <text x="300" y="95" font-family="monospace" font-size="10" fill="#666" text-anchor="middle">ENTERPRISE SECURITY &amp; COMPLIANCE SUITE</text>
  <circle cx="300" cy="175" r="55" fill="none" stroke="${ratingColor}" stroke-width="3"/>
  <text x="300" y="165" font-family="monospace" font-size="24" fill="${ratingColor}" text-anchor="middle" font-weight="bold">${input.trustScore ?? "—"}</text>
  <text x="300" y="182" font-family="monospace" font-size="8" fill="#888" text-anchor="middle">TRUST SCORE</text>
  <text x="300" y="200" font-family="monospace" font-size="11" fill="${ratingColor}" text-anchor="middle" letter-spacing="2">${rating}</text>
  <text x="300" y="255" font-family="monospace" font-size="10" fill="#aaa" text-anchor="middle">${shortAddr}</text>
  <text x="300" y="275" font-family="monospace" font-size="9" fill="#666" text-anchor="middle">${input.network.toUpperCase()}</text>
  <line x1="80" y1="295" x2="520" y2="295" stroke="#222" stroke-width="1"/>
  <text x="120" y="320" font-family="monospace" font-size="9" fill="#666" text-anchor="middle">QS</text>
  <text x="120" y="335" font-family="monospace" font-size="12" fill="${ratingColor}" text-anchor="middle" font-weight="bold">${input.quantumScore ?? "—"}</text>
  <text x="240" y="320" font-family="monospace" font-size="9" fill="#666" text-anchor="middle">HIGH</text>
  <text x="240" y="335" font-family="monospace" font-size="12" fill="${input.highFindings > 0 ? "#ef4444" : "#22c55e"}" text-anchor="middle" font-weight="bold">${input.highFindings}</text>
  <text x="360" y="320" font-family="monospace" font-size="9" fill="#666" text-anchor="middle">MiCA</text>
  <text x="360" y="335" font-family="monospace" font-size="9" fill="${ratingColor}" text-anchor="middle">${deriveMicaStatus(input.micaReport)}</text>
  <text x="480" y="320" font-family="monospace" font-size="9" fill="#666" text-anchor="middle">CVL</text>
  <text x="480" y="335" font-family="monospace" font-size="9" fill="${input.formalSpecs ? "#22c55e" : "#666"}" text-anchor="middle">${input.formalSpecs ? "✓" : "—"}</text>
  <text x="300" y="370" font-family="monospace" font-size="8" fill="#333" text-anchor="middle">${new Date(input.auditDate).toISOString().split("T")[0]} · SENTINEL v2026</text>
</svg>`;

  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

export function generateCertificate(input: CertificateInput): CertificateMetadata {
  const rating = deriveOverallRating(input);
  const micaStatus = deriveMicaStatus(input.micaReport);
  const auditId = createHash("sha256")
    .update(`${input.address}:${input.network}:${input.auditDate}`)
    .digest("hex")
    .slice(0, 16)
    .toUpperCase();

  const attributes: CertificateAttribute[] = [
    { trait_type: "Contract Address", value: input.address },
    { trait_type: "Implementation", value: input.implementation },
    { trait_type: "Network", value: input.network },
    ...(input.codeHash ? [{ trait_type: "Code Hash (SHA-256)", value: input.codeHash }] : []),
    { trait_type: "Quantum Score", value: input.quantumScore ?? 0, display_type: "number" },
    { trait_type: "Trust Score", value: input.trustScore ?? 0, display_type: "number" },
    { trait_type: "High Severity Findings", value: input.highFindings, display_type: "number" },
    { trait_type: "Medium Severity Findings", value: input.mediumFindings, display_type: "number" },
    { trait_type: "MiCA Compliance Status", value: micaStatus },
    { trait_type: "PoC Verified", value: input.pocVerified === true ? "Confirmed" : input.pocVerified === false ? "Unconfirmed" : "Not Tested" },
    { trait_type: "Formal Proofs (CVL)", value: input.formalSpecs ? "Generated" : "Not Generated" },
    { trait_type: "Overall Rating", value: rating },
    { trait_type: "Audit Date", value: Math.floor(new Date(input.auditDate).getTime() / 1000), display_type: "date" },
    { trait_type: "Auditor", value: "THE SENTINEL v2026" },
    { trait_type: "Audit ID", value: auditId },
  ];

  return {
    name: `SENTINEL Security Certificate #${auditId.slice(0, 8)}`,
    description: `On-chain security certificate for contract ${input.address} on ${input.network}, audited by THE SENTINEL Enterprise Security & Compliance Suite. Rating: ${rating}. Trust Score: ${input.trustScore ?? "N/A"}/100. MiCA Status: ${micaStatus}. Generated ${new Date(input.auditDate).toISOString().split("T")[0]}.`,
    image: generateSvgBadge(input, rating),
    external_url: `https://sentinel.replit.app/?addr=${input.address}&network=${input.network}`,
    background_color: "0a0a0a",
    attributes,
    sentinel_version: "2026.1.0",
    audit_id: auditId,
  };
}
