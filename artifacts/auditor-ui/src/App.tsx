import { useState, useEffect, useCallback, useRef } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import {
  useScanContract,
  useGetRecentScans,
  getGetRecentScansQueryKey,
} from "@workspace/api-client-react";
import {
  ScanResult,
  RecentScan,
  OracleAnalysis,
} from "@workspace/api-client-react/src/generated/api.schemas";
import {
  Shield, ShieldAlert, TerminalSquare, AlertTriangle, Clock, Link,
  Database, Zap, Atom, ChevronDown, Download, ShieldCheck, ShieldOff,
  Activity, FileCode2, FlaskConical, CheckCircle2, XCircle, Info,
  Scale, Bot, Sparkles, Radio, RefreshCw, TrendingDown, Eye,
  Award, BarChart3, Cpu, Lock, AlertOctagon,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";

import { Button } from "@/components/ui/button";
import { Form, FormControl, FormField, FormItem, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Toaster } from "@/components/ui/toaster";
import ReactMarkdown from "react-markdown";

const queryClient = new QueryClient();

type SupportedNetwork = "ethereum-mainnet" | "base-mainnet" | "polygon-mainnet";
const NETWORKS: { value: SupportedNetwork; label: string; short: string }[] = [
  { value: "ethereum-mainnet", label: "Ethereum Mainnet", short: "ETH" },
  { value: "base-mainnet", label: "Base Mainnet", short: "BASE" },
  { value: "polygon-mainnet", label: "Polygon Mainnet", short: "POL" },
];

const scanSchema = z.object({
  address: z.string().regex(/^0x[a-fA-F0-9]{40}$/, "Invalid Ethereum-compatible contract address"),
  network: z.enum(["ethereum-mainnet", "base-mainnet", "polygon-mainnet"]),
});

type LiveStatus = "live" | "outdated" | "upgraded" | "error" | "checking" | null;

interface LiveCheckResult {
  address: string;
  network: string;
  current_impl: string;
  impl_changed: boolean;
  code_changed: boolean;
  current_hash: string;
  status: "live" | "outdated" | "upgraded" | "error";
  checked_at: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function shortAddr(a: string) { return `${a.slice(0, 6)}...${a.slice(-4)}`; }
function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return hrs < 24 ? `${hrs}h ago` : `${Math.floor(hrs / 24)}d ago`;
}
function downloadFile(content: string, filename: string) {
  const blob = new Blob([content], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

// ─── Trust Score Widget ───────────────────────────────────────────────────────
function TrustScore({ score, result }: { score: number | null | undefined; result: ScanResult }) {
  if (score == null) return null;
  const s = Math.max(0, Math.min(100, score));
  let color = "#ef4444", label = "MINIMAL", ring = "ring-red-500/40";
  if (s >= 85) { color = "#22c55e"; label = "ELITE"; ring = "ring-emerald-500/40"; }
  else if (s >= 70) { color = "#3b82f6"; label = "STRONG"; ring = "ring-blue-500/40"; }
  else if (s >= 50) { color = "#a855f7"; label = "MODERATE"; ring = "ring-purple-500/40"; }
  else if (s >= 30) { color = "#f97316"; label = "BASIC"; ring = "ring-orange-500/40"; }

  const components = [
    { label: "Exploit PoC", done: !!result.exploit_poc, weight: 10 },
    { label: "PoC Verified", done: result.poc_verified === true, weight: 10 },
    { label: "Formal Proofs", done: !!(result.invariants_result?.formal_specs), weight: 15 },
    { label: "MiCA Compliance", done: !!result.mica_report, weight: 15 },
    { label: "Oracle Analysis", done: !!result.oracle_analysis, weight: 15 },
    { label: "Forta Monitoring", done: !!result.monitoring_bot_code, weight: 10 },
    { label: "PQC Assessed", done: result.quantum_score != null, weight: 15 },
    { label: "Base Scan", done: true, weight: 10 },
  ];

  return (
    <Card className={`border-border bg-card rounded-none ring-1 ${ring}`} data-testid="trust-score">
      <CardContent className="p-6">
        <div className="flex items-center gap-2 mb-5 border-b border-border pb-2">
          <Award className="w-4 h-4" style={{ color }} />
          <h3 className="text-sm text-muted-foreground uppercase tracking-widest">Trust Score</h3>
        </div>
        <div className="flex flex-col items-center gap-3 mb-6">
          <motion.div className="text-5xl font-bold font-mono" style={{ color }} initial={{ opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.5 }}>
            {s}
          </motion.div>
          <Badge variant="outline" className="rounded-none font-mono text-xs uppercase px-3 py-1" style={{ borderColor: color, color, backgroundColor: `${color}22` }}>
            {label} VERIFICATION
          </Badge>
          <div className="w-full h-2 bg-background border border-border overflow-hidden">
            <motion.div className="h-full" style={{ backgroundColor: color }} initial={{ width: 0 }} animate={{ width: `${s}%` }} transition={{ duration: 1, ease: "easeOut" }} />
          </div>
        </div>
        <div className="space-y-1.5">
          {components.map(({ label: lbl, done, weight }) => (
            <div key={lbl} className="flex items-center justify-between text-[11px]">
              <div className="flex items-center gap-1.5">
                {done ? <CheckCircle2 className="w-3 h-3 text-emerald-400" /> : <div className="w-3 h-3 rounded-full border border-border" />}
                <span className={done ? "text-foreground" : "text-muted-foreground"}>{lbl}</span>
              </div>
              <span className={`font-mono font-bold ${done ? "text-emerald-400" : "text-muted-foreground"}`}>+{weight}</span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Live Status Badge ────────────────────────────────────────────────────────
function LiveBadge({ status }: { status: LiveStatus }) {
  if (status === null) return null;
  if (status === "checking") return (
    <div className="flex items-center gap-1.5 px-2 py-1 border border-blue-500/50 bg-blue-500/10 text-blue-400 text-[10px] font-mono font-bold uppercase animate-pulse">
      <RefreshCw className="w-3 h-3 animate-spin" />CHECKING
    </div>
  );
  if (status === "live") return (
    <div className="flex items-center gap-1.5 px-2 py-1 border border-emerald-500/50 bg-emerald-500/10 text-emerald-400 text-[10px] font-mono font-bold uppercase" data-testid="live-badge">
      <Radio className="w-3 h-3" />LIVE
    </div>
  );
  if (status === "upgraded") return (
    <div className="flex items-center gap-1.5 px-2 py-1 border border-destructive/50 bg-destructive/10 text-destructive text-[10px] font-mono font-bold uppercase" data-testid="state-outdated-badge">
      <AlertOctagon className="w-3 h-3" />CONTRACT UPGRADED
    </div>
  );
  if (status === "outdated") return (
    <div className="flex items-center gap-1.5 px-2 py-1 border border-amber-500/50 bg-amber-500/10 text-amber-400 text-[10px] font-mono font-bold uppercase" data-testid="state-outdated-badge">
      <AlertTriangle className="w-3 h-3" />STATE OUTDATED
    </div>
  );
  return null;
}

function StateOutdatedBanner({ liveResult }: { liveResult: LiveCheckResult | null }) {
  if (!liveResult || liveResult.status === "live" || liveResult.status === "error") return null;
  const isUpgraded = liveResult.status === "upgraded";
  return (
    <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}
      className={`flex items-start gap-3 p-4 border ${isUpgraded ? "border-destructive/60 bg-destructive/10" : "border-amber-500/60 bg-amber-500/10"}`}>
      <AlertOctagon className={`w-5 h-5 mt-0.5 shrink-0 ${isUpgraded ? "text-destructive" : "text-amber-500"}`} />
      <div>
        <p className={`text-sm font-bold font-mono uppercase tracking-wide ${isUpgraded ? "text-destructive" : "text-amber-400"}`}>
          {isUpgraded ? "⚠ Contract Has Been Upgraded" : "⚠ On-Chain State Has Changed"}
        </p>
        <p className="text-xs text-muted-foreground mt-1">
          {isUpgraded
            ? `The proxy now points to a different implementation. This audit may no longer reflect the deployed code. Current impl: ${shortAddr(liveResult.current_impl)}`
            : "The bytecode at the implementation address differs from what was scanned. Re-audit is recommended."}
        </p>
        <p className="text-[10px] text-muted-foreground mt-1 font-mono">Checked at {new Date(liveResult.checked_at).toLocaleTimeString()}</p>
      </div>
    </motion.div>
  );
}

// ─── Quantum Gauge ────────────────────────────────────────────────────────────
function QuantumGauge({ score }: { score: number }) {
  const c = Math.max(0, Math.min(100, score));
  const r = 52, circ = 2 * Math.PI * r;
  const offset = circ - (c / 100) * circ;
  let color = "#ef4444", label = "CRITICAL";
  if (c >= 90) { color = "#22c55e"; label = "EXCELLENT"; }
  else if (c >= 75) { color = "#3b82f6"; label = "GOOD"; }
  else if (c >= 51) { color = "#a855f7"; label = "MODERATE"; }
  else if (c >= 26) { color = "#f97316"; label = "POOR"; }
  return (
    <Card className="border-border bg-card rounded-none" data-testid="quantum-gauge">
      <CardContent className="p-6">
        <div className="flex items-center gap-2 mb-5 border-b border-border pb-2">
          <Atom className="w-4 h-4 text-blue-400" />
          <h3 className="text-sm text-muted-foreground uppercase tracking-widest">Quantum Resistance</h3>
        </div>
        <div className="flex flex-col items-center gap-4">
          <div className="relative w-32 h-32">
            <svg className="w-full h-full -rotate-90" viewBox="0 0 120 120">
              <circle cx="60" cy="60" r={r} fill="none" stroke="hsl(var(--border))" strokeWidth="10" />
              <motion.circle cx="60" cy="60" r={r} fill="none" stroke={color} strokeWidth="10" strokeLinecap="round"
                strokeDasharray={circ} initial={{ strokeDashoffset: circ }} animate={{ strokeDashoffset: offset }}
                transition={{ duration: 1.2, ease: "easeOut" }} style={{ filter: `drop-shadow(0 0 6px ${color})` }} />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <motion.span className="text-3xl font-bold font-mono" style={{ color }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 }}>{c}</motion.span>
              <span className="text-[10px] text-muted-foreground uppercase">/100</span>
            </div>
          </div>
          <Badge variant="outline" className="rounded-none font-mono text-xs uppercase px-3 py-1" style={{ borderColor: color, color, backgroundColor: `${color}22` }}>
            PQC {label}
          </Badge>
          <div className="text-[10px] text-muted-foreground font-mono space-y-0.5 text-center">
            <p className="text-blue-400 font-bold">FIPS 203 ML-KEM · FIPS 204 ML-DSA</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Oracle Analysis Tab ──────────────────────────────────────────────────────
function OracleAnalysisTab({ oracle }: { oracle: OracleAnalysis | null | undefined }) {
  if (!oracle) return (
    <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
      <Eye className="w-10 h-10 mb-3 opacity-30" />
      <p className="text-sm">Oracle analysis unavailable for this scan.</p>
    </div>
  );

  const riskColor = {
    critical: "text-destructive border-destructive/50 bg-destructive/10",
    high: "text-orange-500 border-orange-500/50 bg-orange-500/10",
    medium: "text-amber-500 border-amber-500/50 bg-amber-500/10",
    low: "text-emerald-400 border-emerald-500/50 bg-emerald-500/10",
    none: "text-muted-foreground border-border bg-muted/20",
  }[oracle.flashLoanRisk] ?? "text-muted-foreground border-border";

  return (
    <div className="space-y-8">
      {/* Flash Loan Risk Banner */}
      <div className={`flex items-start gap-3 p-4 border ${riskColor}`}>
        <TrendingDown className="w-5 h-5 mt-0.5 shrink-0" />
        <div>
          <p className="text-sm font-bold uppercase tracking-wide">
            Flash Loan Attack Risk: {oracle.flashLoanRisk.toUpperCase()}
          </p>
          <p className="text-xs text-muted-foreground mt-1 font-mono leading-relaxed">
            {oracle.flashLoanScenario}
          </p>
        </div>
      </div>

      {/* Oracle Detection */}
      <div>
        <div className="flex items-center gap-2 mb-4 text-xs text-muted-foreground uppercase tracking-widest">
          <Eye className="w-3.5 h-3.5" />Oracle Mechanisms Detected
        </div>
        <div className="flex gap-2 flex-wrap mb-4">
          {[
            { ok: oracle.usesChainlink, label: "Chainlink AggregatorV3", goodWhen: true },
            { ok: oracle.usesTwap, label: "TWAP Oracle", goodWhen: true },
            { ok: oracle.usesSpotPrice, label: "DEX Spot Price", goodWhen: false },
          ].map(({ ok, label, goodWhen }) => {
            const isGood = ok === goodWhen;
            return (
              <div key={label} className={`flex items-center gap-1.5 px-2 py-1 border text-[10px] font-mono font-bold uppercase ${ok ? (isGood ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-400" : "border-destructive/50 bg-destructive/10 text-destructive") : "border-border text-muted-foreground"}`}>
                {ok ? (isGood ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />) : <div className="w-3 h-3 rounded-full border border-border" />}
                {label}
              </div>
            );
          })}
          {oracle.oraclesDetected.map((o) => (
            <div key={o} className="flex items-center gap-1.5 px-2 py-1 border border-blue-500/30 bg-blue-500/5 text-blue-400 text-[10px] font-mono">
              <Cpu className="w-3 h-3" />{o}
            </div>
          ))}
        </div>
      </div>

      {/* Vulnerable Functions */}
      {oracle.vulnerableFunctions.length > 0 && (
        <div>
          <div className="flex items-center gap-2 mb-3 text-xs text-muted-foreground uppercase tracking-widest">
            <AlertTriangle className="w-3.5 h-3.5 text-destructive" />Vulnerable Functions
          </div>
          <div className="border border-destructive/30 p-4 space-y-1">
            {oracle.vulnerableFunctions.map((fn, i) => (
              <div key={i} className="flex items-center gap-2 text-sm font-mono">
                <span className="text-destructive">→</span>
                <span className="text-foreground">{fn}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recommendations */}
      {oracle.recommendations.length > 0 && (
        <div>
          <div className="flex items-center gap-2 mb-3 text-xs text-muted-foreground uppercase tracking-widest">
            <Lock className="w-3.5 h-3.5 text-emerald-400" />Remediation Steps
          </div>
          <div className="space-y-2">
            {oracle.recommendations.map((rec, i) => (
              <div key={i} className="flex items-start gap-3 p-3 border border-emerald-500/20 bg-emerald-500/5">
                <span className="text-emerald-400 font-mono text-xs font-bold shrink-0">{String(i + 1).padStart(2, "0")}.</span>
                <p className="text-xs text-foreground/80 leading-relaxed">{rec}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Active Defense Tab ───────────────────────────────────────────────────────
type InvResult = NonNullable<ScanResult["invariants_result"]>;
type Inv = NonNullable<InvResult["invariants"]>[number];

function ActiveDefenseTab({ result }: { result: ScanResult }) {
  const inv = result.invariants_result;
  const sevIcon = (s: Inv["severity"]) =>
    s === "critical" || s === "high" ? <XCircle className="w-3.5 h-3.5 text-destructive shrink-0" /> :
      s === "medium" ? <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" /> :
        <Info className="w-3.5 h-3.5 text-blue-400 shrink-0" />;

  if (!inv) return (
    <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
      <Activity className="w-10 h-10 mb-3 opacity-30" /><p className="text-sm">No invariant analysis available.</p>
    </div>
  );

  return (
    <div className="space-y-8">
      <div className={`flex items-center gap-3 p-4 border ${inv.hasCircuitBreaker ? "border-emerald-500/40 bg-emerald-500/5" : "border-destructive/40 bg-destructive/5"}`}>
        {inv.hasCircuitBreaker ? <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" /> : <ShieldOff className="w-5 h-5 text-destructive shrink-0" />}
        <div>
          <p className={`text-sm font-bold ${inv.hasCircuitBreaker ? "text-emerald-400" : "text-destructive"}`}>
            {inv.hasCircuitBreaker ? "Active Defense Detected" : "No Active Defense Mechanisms"}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {inv.erc7265Detected && "ERC-7265 Circuit Breaker detected. "}
            {inv.rateLimitDetected && "Rate-limiting logic detected. "}
            {!inv.hasCircuitBreaker && "No fail-safe detected — high risk for TVL contracts."}
          </p>
        </div>
      </div>

      {inv.invariants?.length > 0 && (
        <div>
          <div className="flex items-center gap-2 mb-3 text-xs text-muted-foreground uppercase tracking-widest">
            <FlaskConical className="w-3.5 h-3.5" />Provable Invariants ({inv.invariants.length})
          </div>
          <div className="space-y-2">
            {inv.invariants.map((item, i) => (
              <div key={i} className="border border-border bg-background">
                <div className="flex items-start gap-3 p-3">
                  {sevIcon(item.severity)}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className="text-sm font-bold text-foreground">{item.name}</span>
                      {item.ai_verified === true && (
                        <div className="flex items-center gap-1 px-1.5 py-0.5 border border-emerald-500/50 bg-emerald-500/10 text-emerald-400 text-[9px] font-mono font-bold uppercase" title="Invariant enforced by contract code — verified by AI property simulation">
                          <CheckCircle2 className="w-2.5 h-2.5" />AI Verified
                        </div>
                      )}
                      {item.ai_verified === false && (
                        <div className="flex items-center gap-1 px-1.5 py-0.5 border border-amber-500/50 bg-amber-500/10 text-amber-400 text-[9px] font-mono font-bold uppercase" title="Should hold but depends on external assumptions">
                          <Info className="w-2.5 h-2.5" />Unconfirmed
                        </div>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground font-mono">"{item.description}"</p>
                  </div>
                </div>
                {item.cvl && (
                  <div className="border-t border-border bg-background/50 p-3 overflow-x-auto">
                    <div className="text-[10px] text-blue-400 font-mono font-bold mb-1 uppercase tracking-widest">CVL Spec</div>
                    <pre className="text-[11px] font-mono text-foreground/80 whitespace-pre">{item.cvl}</pre>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {inv.formal_specs && (
        <div>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-xs text-muted-foreground uppercase tracking-widest">
              <FlaskConical className="w-3.5 h-3.5 text-blue-400" />Certora CVL Formal Specification
            </div>
            <Button variant="outline" size="sm" onClick={() => downloadFile(inv.formal_specs!, `spec_${result.address.slice(0, 8)}.spec`)}
              className="rounded-none font-mono text-xs border-blue-500/50 text-blue-400 hover:bg-blue-500/10 gap-1.5 h-7 px-2">
              <Download className="w-3 h-3" />Download .spec
            </Button>
          </div>
          <div className="border border-blue-500/30">
            <div className="bg-background px-4 py-2 border-b border-border flex justify-between text-[10px] text-muted-foreground">
              <span className="text-blue-400 font-bold">Verification.spec</span><span>Certora Prover / CVL</span>
            </div>
            <div className="bg-background/50 p-4 overflow-x-auto max-h-80 overflow-y-auto">
              <pre className="text-xs font-mono text-foreground/90 whitespace-pre">{inv.formal_specs}</pre>
            </div>
          </div>
        </div>
      )}

      <div>
        <div className="flex items-center gap-2 mb-3 text-xs text-muted-foreground uppercase tracking-widest">
          <Bot className="w-3.5 h-3.5 text-primary" />Runtime Monitoring — Forta Detection Bot
        </div>
        {result.monitoring_bot_code ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">Auto-generated Forta bot monitoring exploit patterns specific to this contract.</p>
              <Button variant="outline" size="sm" onClick={() => downloadFile(result.monitoring_bot_code!, `forta_bot_${result.address.slice(0, 8)}.ts`)}
                className="rounded-none font-mono text-xs border-primary/50 text-primary hover:bg-primary/10 gap-1.5 shrink-0 ml-3 h-7">
                <Download className="w-3.5 h-3.5" />Download .ts
              </Button>
            </div>
            <div className="border border-primary/30">
              <div className="bg-background px-4 py-2 border-b border-border flex justify-between text-[10px] text-muted-foreground">
                <span className="text-primary font-bold">detection-bot.ts</span><span>Forta Network / TypeScript</span>
              </div>
              <div className="bg-background/50 p-4 overflow-x-auto max-h-64 overflow-y-auto">
                <pre className="text-xs font-mono text-foreground/90 whitespace-pre">{result.monitoring_bot_code}</pre>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3 p-4 border border-border text-xs text-muted-foreground">
            <Bot className="w-4 h-4 opacity-40" />No High-severity findings — Forta bot was not generated.
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Exploit PoC Tab ──────────────────────────────────────────────────────────
function ExploitPoCTab({ poc, pocVerified, address }: { poc: string | null | undefined; pocVerified: boolean | null | undefined; address: string }) {
  if (!poc) return (
    <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
      <FileCode2 className="w-10 h-10 mb-3 opacity-30" />
      <p className="text-sm">No High-severity findings — exploit PoC was not generated.</p>
    </div>
  );

  const verificationBadge = pocVerified === true ? (
    <div className="flex items-center gap-1.5 px-3 py-1 border border-emerald-500/50 bg-emerald-500/10 text-emerald-400 text-xs font-mono font-bold uppercase">
      <CheckCircle2 className="w-3.5 h-3.5" />forge test PASSED — Exploit Confirmed
    </div>
  ) : pocVerified === false ? (
    <div className="flex items-center gap-1.5 px-3 py-1 border border-amber-500/50 bg-amber-500/10 text-amber-400 text-xs font-mono font-bold uppercase">
      <XCircle className="w-3.5 h-3.5" />forge test FAILED — PoC Unconfirmed
    </div>
  ) : (
    <div className="flex items-center gap-1.5 px-3 py-1 border border-border text-muted-foreground text-xs font-mono uppercase">
      <Info className="w-3.5 h-3.5" />Forge Sandbox Not Available — AI-Generated PoC
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2 text-xs text-muted-foreground uppercase tracking-widest">
          <FileCode2 className="w-3.5 h-3.5 text-destructive" />Foundry Exploit PoC
        </div>
        {verificationBadge}
        <Button variant="outline" size="sm" onClick={() => downloadFile(poc, `exploit_${address.slice(0, 8)}.t.sol`)}
          className="rounded-none font-mono text-xs border-destructive/50 text-destructive hover:bg-destructive/10 gap-1.5">
          <Download className="w-3.5 h-3.5" />Download .sol
        </Button>
      </div>
      <div className="border border-border">
        <div className="bg-background px-4 py-2 border-b border-border flex justify-between text-[10px] text-muted-foreground">
          <span className="text-primary font-bold">ExploitTest.t.sol</span><span>Foundry / forge-std</span>
        </div>
        <div className="bg-background/50 p-4 overflow-x-auto max-h-[600px] overflow-y-auto">
          <pre className="text-xs font-mono text-foreground/90 whitespace-pre">{poc}</pre>
        </div>
      </div>
    </div>
  );
}

// ─── Compliance Tab ───────────────────────────────────────────────────────────
function ComplianceTab({ report, address }: { report: string | null | undefined; address: string }) {
  if (!report) return (
    <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
      <Scale className="w-10 h-10 mb-3 opacity-30" />
      <p className="text-sm">MiCA compliance report unavailable for this scan.</p>
    </div>
  );
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs text-muted-foreground uppercase tracking-widest">
          <Scale className="w-3.5 h-3.5 text-amber-500" />MiCA Risk Assessment — Article 81 (July 2026)
        </div>
        <Button variant="outline" size="sm" onClick={() => downloadFile(report, `mica_report_${address.slice(0, 8)}.md`)}
          className="rounded-none font-mono text-xs border-amber-500/50 text-amber-500 hover:bg-amber-500/10 gap-1.5">
          <Download className="w-3.5 h-3.5" />Export (.md)
        </Button>
      </div>
      <div className="border border-amber-500/20 p-6 prose prose-invert prose-amber max-w-none font-sans" data-testid="mica-report">
        <ReactMarkdown>{report}</ReactMarkdown>
      </div>
    </div>
  );
}

// ─── Verified Security Proof Tab ──────────────────────────────────────────────
function SecurityProofTab({ report }: { report: string | null | undefined }) {
  if (!report) return <p className="text-sm text-muted-foreground py-4">No report available.</p>;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 p-3 border border-primary/30 bg-primary/5 text-[11px] text-primary font-mono">
        <ShieldCheck className="w-4 h-4 shrink-0" />
        Augmented Verification Engine — Report generated by AI analysis of static analysis results, bytecode patterns, and historical exploit data.
      </div>
      <div className="prose prose-invert prose-emerald max-w-none font-sans" data-testid="security-report">
        <ReactMarkdown>{report}</ReactMarkdown>
      </div>
    </div>
  );
}

// ─── Recent Gallery ───────────────────────────────────────────────────────────
function RecentAuditsGallery({ onSelect }: { onSelect: (addr: string, net: SupportedNetwork) => void }) {
  const { data: recent, isLoading } = useGetRecentScans(
    { limit: 5 },
    { query: { queryKey: getGetRecentScansQueryKey({ limit: 5 }), refetchOnWindowFocus: false } }
  );
  if (isLoading) return (
    <div className="w-full max-w-5xl mt-2">
      <div className="flex items-center gap-2 mb-3"><Clock className="w-4 h-4 text-muted-foreground" /><span className="text-xs text-muted-foreground uppercase tracking-widest">Recent Audits</span></div>
      <div className="grid grid-cols-5 gap-2">{[...Array(5)].map((_, i) => <div key={i} className="h-24 bg-card border border-border animate-pulse" />)}</div>
    </div>
  );
  if (!recent || recent.length === 0) return null;
  return (
    <motion.div className="w-full max-w-5xl mt-2" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
      <div className="flex items-center gap-2 mb-3"><Clock className="w-4 h-4 text-muted-foreground" /><span className="text-xs text-muted-foreground uppercase tracking-widest">Recent Audits</span></div>
      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
        {(recent as RecentScan[]).map((scan) => {
          const hasH = scan.high_finding_count > 0, hasM = scan.medium_finding_count > 0;
          const net = (scan.network ?? "ethereum-mainnet") as SupportedNetwork;
          return (
            <button key={scan.id} onClick={() => onSelect(scan.address, net)}
              className={`group text-left p-3 bg-card border transition-all focus:outline-none focus:ring-1 focus:ring-primary ${hasH ? "border-destructive/50 hover:border-destructive" : hasM ? "border-amber-500/40 hover:border-amber-500" : "border-border hover:border-primary"}`}>
              <div className="flex items-center justify-between mb-1">
                <span className="font-mono text-xs text-primary font-bold group-hover:underline">{shortAddr(scan.address)}</span>
                <span className="text-[9px] text-muted-foreground border border-border px-1">{NETWORKS.find(n => n.value === net)?.short}</span>
              </div>
              <div className="flex gap-1 flex-wrap mb-1">
                {hasH && <span className="text-[10px] text-destructive font-bold">{scan.high_finding_count}H</span>}
                {hasM && <span className="text-[10px] text-amber-500 font-bold">{scan.medium_finding_count}M</span>}
              </div>
              {scan.trust_score != null && <div className="text-[10px] text-primary font-mono">TS: {scan.trust_score}</div>}
              <div className="text-[10px] text-muted-foreground">{timeAgo(scan.created_at)}</div>
            </button>
          );
        })}
      </div>
    </motion.div>
  );
}

// ─── Main App ─────────────────────────────────────────────────────────────────
function AppContent() {
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [selectedNetwork, setSelectedNetwork] = useState<SupportedNetwork>("ethereum-mainnet");
  const [liveStatus, setLiveStatus] = useState<LiveStatus>(null);
  const [liveResult, setLiveResult] = useState<LiveCheckResult | null>(null);
  const liveCheckInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  const scanMutation = useScanContract();

  const form = useForm<z.infer<typeof scanSchema>>({
    resolver: zodResolver(scanSchema),
    defaultValues: { address: "", network: "ethereum-mainnet" },
  });

  const doLiveCheck = useCallback(async (address: string, network: string, impl: string, codeHash: string | null | undefined) => {
    setLiveStatus("checking");
    try {
      const params = new URLSearchParams({ addr: address, network });
      if (impl) params.set("stored_impl", impl);
      if (codeHash) params.set("stored_hash", codeHash);
      const res = await fetch(`/api/live-check?${params.toString()}`);
      if (!res.ok) { setLiveStatus("error"); return; }
      const data = await res.json() as LiveCheckResult;
      setLiveResult(data);
      setLiveStatus(data.status);
    } catch {
      setLiveStatus("error");
    }
  }, []);

  const runScan = useCallback(
    (address: string, network: SupportedNetwork = selectedNetwork) => {
      setScanResult(null);
      setLiveStatus(null);
      setLiveResult(null);
      if (liveCheckInterval.current) clearInterval(liveCheckInterval.current);
      setSelectedNetwork(network);
      form.setValue("address", address);
      form.setValue("network", network);
      scanMutation.mutate(
        { data: { address, network } },
        {
          onSuccess: (data) => {
            setScanResult(data);
            // Trigger live check after result
            doLiveCheck(data.address, data.network ?? network, data.implementation, data.code_hash);
            // Re-check every 60 seconds
            liveCheckInterval.current = setInterval(() => {
              doLiveCheck(data.address, data.network ?? network, data.implementation, data.code_hash);
            }, 60_000);
            const url = new URL(window.location.href);
            url.searchParams.set("addr", address);
            url.searchParams.set("network", network);
            window.history.replaceState({}, "", url.toString());
            queryClient.invalidateQueries({ queryKey: getGetRecentScansQueryKey({ limit: 5 }) });
          },
        }
      );
    },
    [form, scanMutation, selectedNetwork, doLiveCheck]
  );

  // Stop polling on unmount
  useEffect(() => () => { if (liveCheckInterval.current) clearInterval(liveCheckInterval.current); }, []);

  const onSubmit = (values: z.infer<typeof scanSchema>) =>
    runScan(values.address.trim().toLowerCase(), values.network);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const addr = p.get("addr");
    const net = p.get("network") as SupportedNetwork | null;
    if (addr && /^0x[a-fA-F0-9]{40}$/i.test(addr)) {
      const network = net && ["ethereum-mainnet", "base-mainnet", "polygon-mainnet"].includes(net) ? net : "ethereum-mainnet";
      runScan(addr.toLowerCase(), network);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isScanning = scanMutation.isPending;

  return (
    <div className="min-h-screen w-full bg-background text-foreground font-mono flex flex-col items-center p-4 sm:p-8">
      {/* Header */}
      <header className="w-full max-w-5xl mb-10 mt-8 flex flex-col items-center text-center">
        <div className="flex items-center gap-3 mb-3 flex-wrap justify-center">
          <TerminalSquare className="w-8 h-8 text-primary" />
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-primary uppercase">ORACLE_EYE SECURITY PLATFORM</h1>
          <div className="flex items-center gap-1 px-2 py-0.5 border border-amber-500/60 bg-amber-500/10 text-amber-400 text-[10px] font-mono font-bold uppercase tracking-widest" data-testid="elite-badge">
            <Sparkles className="w-3 h-3" />ELITE 2026
          </div>
        </div>
        <p className="text-muted-foreground text-sm max-w-2xl leading-relaxed">
          Augmented Verification Engine · Slither · Foundry PoC · ERC-7265 Invariants · Certora CVL · Oracle Stress-Test · Forta Monitoring · MiCA Art.81 · FIPS PQC · Live State-Sync
        </p>
      </header>

      <main className="w-full max-w-5xl flex flex-col gap-6">
        {/* Scan Form */}
        <Card className="border-border bg-card shadow-lg">
          <CardContent className="p-6">
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col sm:flex-row gap-3 items-start">
                <FormField control={form.control} name="network" render={({ field }) => (
                  <FormItem className="w-full sm:w-48 shrink-0">
                    <Select value={field.value} onValueChange={(v) => { field.onChange(v); setSelectedNetwork(v as SupportedNetwork); }} disabled={isScanning}>
                      <SelectTrigger className="h-12 font-mono bg-background border-border text-foreground rounded-none" data-testid="select-network">
                        <SelectValue /><ChevronDown className="w-4 h-4 opacity-50" />
                      </SelectTrigger>
                      <SelectContent className="font-mono rounded-none">
                        {NETWORKS.map(n => <SelectItem key={n.value} value={n.value} className="rounded-none">{n.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )} />
                <FormField control={form.control} name="address" render={({ field }) => (
                  <FormItem className="flex-1 w-full">
                    <FormControl>
                      <div className="relative">
                        <Shield className="absolute left-3 top-3 w-5 h-5 text-muted-foreground" />
                        <Input placeholder="0x..." className="pl-10 font-mono bg-background border-border h-12 rounded-none" {...field} disabled={isScanning} data-testid="input-address" />
                      </div>
                    </FormControl>
                    <FormMessage className="text-destructive font-mono text-xs mt-2" />
                  </FormItem>
                )} />
                <Button type="submit" disabled={isScanning} className="h-12 px-8 font-bold uppercase tracking-wider bg-primary text-primary-foreground hover:bg-primary/80 w-full sm:w-auto rounded-none" data-testid="button-scan">
                  {isScanning ? "Scanning..." : "Initialize Scan"}
                </Button>
              </form>
            </Form>
          </CardContent>
        </Card>

        {!isScanning && !scanResult && <RecentAuditsGallery onSelect={(addr, net) => runScan(addr, net)} />}

        <AnimatePresence mode="wait">
          {isScanning && (
            <motion.div key="loading" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}
              className="flex flex-col items-center justify-center p-12 border border-border bg-card/50">
              <div className="w-full max-w-md space-y-6">
                <div className="flex justify-between text-xs text-primary uppercase">
                  <span>Oracle-Eye Verification Suite</span>
                  <span className="animate-pulse">Processing</span>
                </div>
                <div className="h-2 w-full bg-background border border-border overflow-hidden">
                  <motion.div className="h-full bg-primary" initial={{ width: "0%" }} animate={{ width: "100%" }} transition={{ duration: 75, ease: "linear" }} />
                </div>
                <div className="space-y-2 text-xs text-muted-foreground font-mono">
                  {([
                    [0.5,  `> Resolving proxy on ${NETWORKS.find(n => n.value === selectedNetwork)?.label}...`],
                    [2,    "> Fetching verified source via Etherscan V2..."],
                    [5,    "> Running Slither static analysis engine..."],
                    [12,   "> Detecting price oracle dependencies (Chainlink/Spot/TWAP)..."],
                    [18,   "> Simulating 90% flash loan price collapse scenario..."],
                    [24,   "> Generating Foundry PoC for High-severity findings..."],
                    [31,   "> Attempting forge test verification sandbox..."],
                    [37,   "> Analyzing ERC-7265 circuit breakers & invariants..."],
                    [43,   "> Generating Certora CVL formal specifications..."],
                    [49,   "> Scripting Forta runtime monitoring bot..."],
                    [55,   "> Comparing bytecode against live chain state..."],
                    [61,   "> Running MiCA Article 81 regulatory assessment..."],
                    [67,   "> Computing FIPS PQC score (ML-DSA / ML-KEM)..."],
                    [73,   "> Computing Trust Score & generating Verified Proof..."],
                  ] as [number, string][]).map(([delay, text]) => (
                    <motion.p key={text} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay }}>{text}</motion.p>
                  ))}
                </div>
              </div>
            </motion.div>
          )}

          {!isScanning && scanMutation.isError && (
            <motion.div key="error" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="p-6 border border-destructive bg-destructive/10 text-destructive text-sm">
              <div className="flex items-center gap-2 font-bold mb-2"><ShieldAlert className="w-5 h-5" />SCAN FAILED</div>
              <p>{(scanMutation.error as { error?: string })?.error ?? "An unknown error occurred."}</p>
            </motion.div>
          )}

          {!isScanning && scanResult && (
            <motion.div key="results" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col gap-6" data-testid="results-dashboard">
              {/* State Outdated Banner */}
              <StateOutdatedBanner liveResult={liveResult} />

              {/* Result Header */}
              <div className="flex items-center justify-between flex-wrap gap-2 border-b border-border pb-3">
                <div className="flex items-center gap-3 flex-wrap">
                  {scanResult.cached
                    ? <><Database className="w-3.5 h-3.5 text-primary" /><span className="text-xs text-primary">Cached</span></>
                    : <><Zap className="w-3.5 h-3.5 text-primary" /><span className="text-xs text-primary">Live scan</span></>
                  }
                  {scanResult.created_at && <span className="text-xs text-muted-foreground">· {timeAgo(scanResult.created_at)}</span>}
                  <LiveBadge status={liveStatus} />
                  {scanResult.poc_verified === true && (
                    <div className="flex items-center gap-1 px-2 py-1 border border-emerald-500/50 bg-emerald-500/10 text-emerald-400 text-[10px] font-mono font-bold uppercase">
                      <CheckCircle2 className="w-3 h-3" />PoC Verified
                    </div>
                  )}
                  {scanResult.invariants_result?.hasCircuitBreaker && (
                    <div className="flex items-center gap-1 px-2 py-1 border border-emerald-500/50 bg-emerald-500/10 text-emerald-400 text-[10px] font-mono font-bold uppercase">
                      <ShieldCheck className="w-3 h-3" />Active Defense
                    </div>
                  )}
                  {(scanResult.oracle_analysis as OracleAnalysis | null)?.flashLoanRisk === "critical" && (
                    <div className="flex items-center gap-1 px-2 py-1 border border-destructive/50 bg-destructive/10 text-destructive text-[10px] font-mono font-bold uppercase">
                      <TrendingDown className="w-3 h-3" />Flash Loan Critical
                    </div>
                  )}
                </div>
                <button onClick={() => {
                  const addr = form.getValues("address"), net = form.getValues("network");
                  if (addr) navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}?addr=${addr}&network=${net}`);
                }} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary transition-colors">
                  <Link className="w-3.5 h-3.5" />Copy permalink
                </button>
              </div>

              {/* Top grid: Metadata + Risk Summary + Trust Score + Quantum Gauge */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card className="border-border bg-card rounded-none">
                  <CardContent className="p-5">
                    <h3 className="text-xs text-muted-foreground uppercase tracking-widest mb-4 border-b border-border pb-2">Target</h3>
                    <div className="space-y-2 text-xs">
                      <div className="flex justify-between"><span className="text-muted-foreground">Network</span><span className="uppercase">{NETWORKS.find(n => n.value === scanResult.network)?.short ?? scanResult.network}</span></div>
                      <div className="flex justify-between items-start gap-1"><span className="text-muted-foreground shrink-0">Proxy</span><span className="break-all font-mono text-[10px]">{shortAddr(scanResult.address)}</span></div>
                      {scanResult.implementation && scanResult.implementation !== scanResult.address && (
                        <div className="flex justify-between items-start gap-1"><span className="text-muted-foreground shrink-0">Impl</span><span className="break-all font-mono text-[10px]">{shortAddr(scanResult.implementation)}</span></div>
                      )}
                      {scanResult.code_hash && (
                        <div className="flex justify-between items-start gap-1"><span className="text-muted-foreground shrink-0">Hash</span><span className="break-all font-mono text-[10px] text-blue-400">{scanResult.code_hash.slice(0, 12)}…</span></div>
                      )}
                    </div>
                  </CardContent>
                </Card>

                <Card className="border-border bg-card rounded-none">
                  <CardContent className="p-5">
                    <h3 className="text-xs text-muted-foreground uppercase tracking-widest mb-4 border-b border-border pb-2">Findings</h3>
                    <div className="space-y-1.5">
                      {(["High", "Medium", "Low", "Informational"] as const).map((impact) => {
                        const count = scanResult.slither_raw?.results?.detectors?.filter(d => d.impact === impact).length ?? 0;
                        if (count === 0 && !["High", "Medium"].includes(impact)) return null;
                        const col = impact === "High" && count > 0 ? "text-destructive" : impact === "Medium" && count > 0 ? "text-amber-500" : "text-muted-foreground";
                        return (
                          <div key={impact} className="flex justify-between text-xs">
                            <span className="text-muted-foreground">{impact}</span>
                            <span className={`font-bold font-mono ${col}`}>{count}</span>
                          </div>
                        );
                      })}
                      <div className="pt-2 border-t border-border space-y-1 mt-2">
                        {scanResult.exploit_poc && <div className="text-[10px] text-destructive font-bold uppercase flex items-center gap-1"><FileCode2 className="w-2.5 h-2.5" />PoC Available</div>}
                        {(scanResult.oracle_analysis as OracleAnalysis | null) && <div className="text-[10px] text-amber-400 font-bold uppercase flex items-center gap-1"><TrendingDown className="w-2.5 h-2.5" />Oracle: {(scanResult.oracle_analysis as OracleAnalysis).flashLoanRisk}</div>}
                        {scanResult.mica_report && <div className="text-[10px] text-amber-400 font-bold uppercase flex items-center gap-1"><Scale className="w-2.5 h-2.5" />MiCA Assessed</div>}
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <TrustScore score={scanResult.trust_score} result={scanResult} />
                {scanResult.quantum_score != null
                  ? <QuantumGauge score={scanResult.quantum_score} />
                  : <Card className="border-border bg-card rounded-none"><CardContent className="p-5 flex items-center justify-center h-full"><span className="text-xs text-muted-foreground">Quantum score N/A</span></CardContent></Card>
                }
              </div>

              {/* 6-Tab panel */}
              <Tabs defaultValue="findings" className="w-full">
                <TabsList className="w-full justify-start rounded-none bg-card border border-border h-auto p-0 gap-0 flex-wrap">
                  {[
                    { value: "findings",       label: "Findings",       icon: AlertTriangle  },
                    { value: "oracle",          label: "Oracle DeFi",    icon: TrendingDown   },
                    { value: "active-defense",  label: "Active Defense", icon: ShieldCheck    },
                    { value: "exploit-poc",     label: "Exploit PoC",    icon: FileCode2      },
                    { value: "audit-report",    label: "Verified Proof", icon: BarChart3      },
                    { value: "compliance",      label: "Compliance",     icon: Scale          },
                  ].map(({ value, label, icon: Icon }) => (
                    <TabsTrigger key={value} value={value}
                      className="rounded-none border-r border-border px-3 py-3 text-xs uppercase tracking-wider font-mono data-[state=active]:bg-primary/10 data-[state=active]:text-primary data-[state=inactive]:text-muted-foreground h-auto">
                      <Icon className="w-3.5 h-3.5 mr-1.5" />{label}
                    </TabsTrigger>
                  ))}
                </TabsList>

                {/* Findings */}
                <TabsContent value="findings" className="mt-0 border border-t-0 border-border p-6 space-y-6">
                  {scanResult.slither_raw?.results?.detectors?.length ? (
                    <div>
                      <div className="flex items-center gap-2 mb-4 text-xs text-muted-foreground uppercase tracking-widest">
                        <AlertTriangle className="w-3.5 h-3.5 text-primary" />Slither — {scanResult.slither_raw.results.detectors.length} findings
                      </div>
                      <Accordion type="multiple" className="w-full">
                        {scanResult.slither_raw.results.detectors.map((det, i) => {
                          const bc = det.impact === "High" ? "bg-destructive/20 text-destructive border-destructive" : det.impact === "Medium" ? "bg-amber-500/20 text-amber-500 border-amber-500" : det.impact === "Low" ? "bg-yellow-500/20 text-yellow-500 border-yellow-500" : "bg-muted text-muted-foreground border-border";
                          return (
                            <AccordionItem value={`f-${i}`} key={i} className="border-border">
                              <AccordionTrigger className="hover:no-underline hover:bg-muted/50 px-2 py-3">
                                <div className="flex items-center gap-4 text-left">
                                  <Badge variant="outline" className={`rounded-none font-mono text-xs uppercase ${bc}`}>{det.impact}</Badge>
                                  <span className="font-bold text-sm">{det.check}</span>
                                </div>
                              </AccordionTrigger>
                              <AccordionContent className="px-2 pt-2 pb-4 text-sm text-muted-foreground">
                                <p className="mb-4 text-foreground/80 leading-relaxed">{det.description}</p>
                                {det.elements?.length > 0 && (
                                  <div className="bg-background p-4 border border-border space-y-1">
                                    <span className="text-xs uppercase text-primary">Affected Elements</span>
                                    {det.elements.map((el, j) => (
                                      <div key={j} className="text-xs font-mono break-all">
                                        <span>- {el.name}</span>
                                        {el.source_mapping?.filename_short && <span className="text-muted-foreground ml-2">({el.source_mapping.filename_short}:{(el.source_mapping.lines as number[] | undefined)?.join(",")})</span>}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </AccordionContent>
                            </AccordionItem>
                          );
                        })}
                      </Accordion>
                    </div>
                  ) : <p className="text-sm text-muted-foreground py-4">No findings from Slither.</p>}

                  {scanResult.high_risk_snippets?.length > 0 && (
                    <div className="border border-destructive/50 relative overflow-hidden">
                      <div className="absolute top-0 left-0 w-1 h-full bg-destructive" />
                      <div className="p-6">
                        <h3 className="text-sm text-destructive uppercase tracking-widest mb-6 border-b border-border pb-2">High Risk Code Snippets</h3>
                        <div className="space-y-6">
                          {scanResult.high_risk_snippets.map((snip, i) => (
                            <div key={i} className="border border-border">
                              <div className="bg-background px-4 py-2 border-b border-border flex justify-between items-center text-xs flex-wrap gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="text-primary font-bold">{snip.type} / {snip.function}</span>
                                  <span className="text-muted-foreground">{snip.file}:{snip.line_start}-{snip.line_end}</span>
                                </div>
                                {scanResult.exploit_poc && (
                                  <Button variant="outline" size="sm" onClick={() => downloadFile(scanResult.exploit_poc!, `exploit_${scanResult.address.slice(0, 8)}.t.sol`)}
                                    className="rounded-none font-mono text-[10px] border-destructive/50 text-destructive hover:bg-destructive/10 gap-1 h-7 px-2">
                                    <Download className="w-3 h-3" />PoC (.sol)
                                  </Button>
                                )}
                              </div>
                              <div className="bg-background/50 p-4 overflow-x-auto">
                                <pre className="text-xs font-mono text-foreground/90 whitespace-pre">{snip.code}</pre>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </TabsContent>

                {/* Oracle DeFi Stress-Test */}
                <TabsContent value="oracle" className="mt-0 border border-t-0 border-border p-6">
                  <OracleAnalysisTab oracle={scanResult.oracle_analysis as OracleAnalysis | null | undefined} />
                </TabsContent>

                {/* Active Defense */}
                <TabsContent value="active-defense" className="mt-0 border border-t-0 border-border p-6">
                  <ActiveDefenseTab result={scanResult} />
                </TabsContent>

                {/* Exploit PoC */}
                <TabsContent value="exploit-poc" className="mt-0 border border-t-0 border-border p-6">
                  <ExploitPoCTab poc={scanResult.exploit_poc} pocVerified={scanResult.poc_verified} address={scanResult.address} />
                </TabsContent>

                {/* Verified Security Proof (was "AI Audit Report") */}
                <TabsContent value="audit-report" className="mt-0 border border-t-0 border-border p-6">
                  <SecurityProofTab report={scanResult.security_report} />
                </TabsContent>

                {/* Compliance */}
                <TabsContent value="compliance" className="mt-0 border border-t-0 border-border p-6">
                  <ComplianceTab report={scanResult.mica_report} address={scanResult.address} />
                </TabsContent>
              </Tabs>

              {/* Legal Disclaimer */}
              <div className="border border-border/50 p-4 text-[10px] text-muted-foreground font-mono leading-relaxed">
                <p className="font-bold text-muted-foreground/70 uppercase tracking-widest mb-1.5">Legal & Compliance Disclaimer</p>
                <p>This platform is an <strong>Augmented Verification Engine</strong> designed for professional security researchers, auditors, and compliance officers. Results are generated through automated static analysis, AI-assisted reasoning, and formal specification tools. This output does not constitute a formal security audit, legal opinion, or regulatory filing. Static analysis tools including Slither may produce false positives or miss runtime vulnerabilities. AI-generated exploit PoCs, invariant proofs, and compliance assessments require expert human review before use in any professional engagement. PoC forge verification requires a Foundry sandbox environment and is marked "unavailable" when the sandbox is not configured. MiCA assessments reference Regulation (EU) 2023/1114 and are informational only — consult qualified EU legal counsel for regulatory filings. Quantum resistance scores are heuristic approximations based on cryptographic primitive detection; they are not a substitute for NIST FIPS 203/204 certification. By using this tool you agree that no reliance should be placed on its outputs without independent professional verification.</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppContent />
      <Toaster />
    </QueryClientProvider>
  );
}
